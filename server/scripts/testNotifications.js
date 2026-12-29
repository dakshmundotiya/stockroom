const http = require('http');
const mongoose = require('mongoose');

// Offline unit & contract suite ONLY — does NOT claim to validate real MongoDB transaction concurrency.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_for_notifications_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const {
  Notification,
  Product,
  Settings,
  StockTransaction,
  Sale,
  Purchase,
  Supplier,
  Customer,
  Counter,
  Category,
  Expense,
} = require('../models');
const notificationController = require('../controllers/notificationController');
const settingsController = require('../controllers/settingsController');
const dashboardController = require('../controllers/dashboardController');
const stockController = require('../controllers/stockController');
const saleController = require('../controllers/saleController');
const purchaseController = require('../controllers/purchaseController');
const productController = require('../controllers/productController');
const categoryController = require('../controllers/categoryController');
const notificationsModule = require('../utils/notifications');
const { runNotificationMigration } = require('./migrateNotifications');
const {
  computeBackoffDelayMs,
  normalizeNotificationSettings,
  validateNotificationSettings,
  computeTargetAlertState,
  buildRestockedEventKey,
  isRestockedEligible,
  createNotificationEngine,
} = require('../utils/notifications');
const { createNotificationWorker } = require('../utils/notificationWorker');

console.log('=== Running Phase 21 Notification Tests (Stage 1 + Stage 2 Offline Suite) ===\n');

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`);
    pass += 1;
  } else {
    console.error(`  FAIL: ${message}`);
    fail += 1;
  }
}

async function runTests() {
  // -------------------------------------------------------------
  // Test Group 1: Schemas & Index Definitions
  // -------------------------------------------------------------
  console.log('[Test Group 1: Schemas & Index Definitions]');
  const notifDoc = new Notification({
    type: 'LOW_STOCK',
    severity: 'warning',
    title: 'Low stock: Vase',
    message: 'Vase has 2 units left.',
    productId: new mongoose.Types.ObjectId(),
    source: 'SALE',
    expiresAt: null,
  });
  await notifDoc.validate();
  assert(notifDoc.isActive === true && notifDoc.expiresAt === null && notifDoc.isRead === false, 'Valid active Notification defaults (isActive=true, expiresAt=null, isRead=false)');

  const badType = new Notification({
    type: 'FAKE_TYPE',
    title: 'Bad',
    message: 'Bad',
    source: 'SALE',
  });
  let badTypeErr = null;
  try { await badType.validate(); } catch (e) { badTypeErr = e; }
  assert(Boolean(badTypeErr?.errors?.type), 'Notification rejects invalid type');

  const notifIndexes = Notification.schema.indexes();
  assert(
    notifIndexes.some(([spec, opts]) => spec.productId === 1 && opts.unique === true && opts.partialFilterExpression?.isActive === true),
    'Notification defines partial unique index on { productId: 1 } where isActive: true'
  );
  assert(
    notifIndexes.some(([spec, opts]) => spec.eventKey === 1 && opts.unique === true && opts.partialFilterExpression?.eventKey?.$type === 'string'),
    'Notification defines partial unique index on { eventKey: 1 }'
  );
  assert(
    notifIndexes.some(([spec, opts]) => spec.expiresAt === 1 && opts.expireAfterSeconds === 0),
    'Notification defines TTL index on { expiresAt: 1 } with expireAfterSeconds: 0'
  );
  assert(
    !notifIndexes.some(([spec, opts]) => Object.keys(spec).length === 1 && spec._id === 1 && opts.partialFilterExpression),
    'Notification has NO invalid _id-only partial index'
  );

  const prodIndexes = Product.schema.indexes();
  assert(
    prodIndexes.some(
      ([spec, opts]) =>
        spec.notificationReconciliationPending === 1 &&
        spec._id === 1 &&
        opts.name === 'idx_products_notif_pending' &&
        opts.partialFilterExpression?.notificationReconciliationPending === true
    ),
    'Product defines valid compound partial index { notificationReconciliationPending: 1, _id: 1 }'
  );
  assert(
    !prodIndexes.some(([spec, opts]) => Object.keys(spec).length === 1 && spec._id === 1 && opts.partialFilterExpression),
    'Product has NO invalid _id-only partial index'
  );

  const prodDoc = new Product({ name: 'Lamp', category: 'Lighting', quantity: 3, costPrice: 10, sellingPrice: 20 });
  await prodDoc.validate();
  assert(
    prodDoc.alertRevision === 0 &&
      prodDoc.lastReconciledRevision === 0 &&
      prodDoc.lastReconciledSettingsRevision === 0 &&
      prodDoc.notificationReconciliationPending === false,
    'Product defaults alertRevision=0, lastReconciledRevision=0, lastReconciledSettingsRevision=0, notificationReconciliationPending=false'
  );

  const settingsDoc = new Settings({});
  await settingsDoc.validate();
  assert(
    settingsDoc.notificationSettingsRevision === 0 &&
      settingsDoc.notificationFenceNonce === 0 &&
      settingsDoc.notificationSettings.lowStockEnabled === true &&
      settingsDoc.notificationSettings.outOfStockEnabled === true &&
      settingsDoc.notificationSettings.restockEnabled === true &&
      settingsDoc.notificationSettings.retentionDays === 90,
    'Settings defaults notification revisions, fence nonce, and alert settings'
  );

  // -------------------------------------------------------------
  // Test Group 2: Pure Target State, Disabled Rules & Settings Validation
  // -------------------------------------------------------------
  console.log('\n[Test Group 2: Target Alert State & Settings Validation]');
  assert(computeTargetAlertState({ quantity: 10, lowStockThreshold: 5, isArchived: false }) === 'NONE', 'Healthy stock -> NONE');
  assert(computeTargetAlertState({ quantity: 5, lowStockThreshold: 5, isArchived: false }) === 'LOW_STOCK', 'Qty == threshold -> LOW_STOCK');
  assert(computeTargetAlertState({ quantity: 0, lowStockThreshold: 5, isArchived: false }) === 'OUT_OF_STOCK', 'Qty == 0 -> OUT_OF_STOCK');
  assert(computeTargetAlertState({ quantity: 0, lowStockThreshold: 5, isArchived: true }) === 'NONE', 'Archived product -> NONE');
  assert(
    computeTargetAlertState(
      { quantity: 0, lowStockThreshold: 5, isArchived: false },
      { outOfStockEnabled: false, lowStockEnabled: true }
    ) === 'NONE',
    'Disabled outOfStockEnabled with lowStockEnabled=true suppresses notification (NO LOW_STOCK fallback)'
  );
  assert(
    computeTargetAlertState(
      { quantity: 2, lowStockThreshold: 5, isArchived: false },
      { lowStockEnabled: false, outOfStockEnabled: true }
    ) === 'NONE',
    'Disabled lowStockEnabled suppresses LOW_STOCK'
  );

  const retOnly = validateNotificationSettings({ retentionDays: 45 }, { lowStockEnabled: true, outOfStockEnabled: true, restockEnabled: true, retentionDays: 90 });
  assert(
    !retOnly.error && retOnly.behaviorChanged === false && retOnly.retentionChanged === true && retOnly.disabledTypes.length === 0,
    'retentionDays-only update sets behaviorChanged=false (will NOT bump notificationSettingsRevision)'
  );

  const disableOos = validateNotificationSettings({ outOfStockEnabled: false }, { lowStockEnabled: true, outOfStockEnabled: true, restockEnabled: true, retentionDays: 90 });
  assert(
    !disableOos.error && disableOos.behaviorChanged === true && disableOos.disabledTypes.includes('OUT_OF_STOCK'),
    'Disabling outOfStockEnabled sets behaviorChanged=true and flags OUT_OF_STOCK for atomic resolution'
  );

  const reEnable = validateNotificationSettings({ outOfStockEnabled: true }, { lowStockEnabled: true, outOfStockEnabled: false, restockEnabled: true, retentionDays: 90 });
  assert(!reEnable.error && reEnable.behaviorChanged === true && reEnable.disabledTypes.length === 0, 'Re-enabling outOfStockEnabled does not add disabledTypes');
  assert(Boolean(validateNotificationSettings({ retentionDays: 6 }).error), 'retentionDays < 7 rejected');
  assert(Boolean(validateNotificationSettings({ retentionDays: 366 }).error), 'retentionDays > 365 rejected');
  assert(Boolean(validateNotificationSettings({ lowStockEnabled: 'yes' }).error), 'Non-boolean toggle rejected');

  // -------------------------------------------------------------
  // Test Group 3: RESTOCKED Eligibility & Backoff Bounds
  // -------------------------------------------------------------
  console.log('\n[Test Group 3: RESTOCKED Eligibility & Backoff Bounds]');
  const baseEvent = {
    committed: true,
    source: 'PURCHASE',
    sourceId: 'po123',
    productId: 'prod123',
    previousQuantity: 0,
    newQuantity: 20,
    thresholdUsed: 5,
  };
  assert(isRestockedEligible(baseEvent, { restockEnabled: true }) === true, 'Committed PURCHASE 0->20 (threshold 5) eligible for RESTOCKED');
  assert(isRestockedEligible({ ...baseEvent, source: 'STOCK_ADJUSTMENT', previousQuantity: 5, newQuantity: 6 }, { restockEnabled: true }) === true, 'Positive STOCK_ADJUSTMENT 5->6 (threshold 5) eligible');
  assert(isRestockedEligible({ ...baseEvent, committed: false }, { restockEnabled: true }) === false, 'Uncommitted event rejected');
  assert(isRestockedEligible({ ...baseEvent, source: 'RECOVERY_WORKER' }, { restockEnabled: true }) === false, 'RECOVERY_WORKER strictly ineligible for RESTOCKED');
  assert(isRestockedEligible({ ...baseEvent, source: 'THRESHOLD_UPDATE' }, { restockEnabled: true }) === false, 'THRESHOLD_UPDATE strictly ineligible for RESTOCKED');
  assert(isRestockedEligible({ ...baseEvent, source: 'SALE' }, { restockEnabled: true }) === false, 'SALE ineligible for RESTOCKED');
  assert(isRestockedEligible({ ...baseEvent, previousQuantity: 6, newQuantity: 20 }, { restockEnabled: true }) === false, 'in-stock -> in-stock ineligible');
  assert(isRestockedEligible({ ...baseEvent, previousQuantity: 1, newQuantity: 4 }, { restockEnabled: true }) === false, 'low-stock -> low-stock ineligible');
  assert(isRestockedEligible(baseEvent, { restockEnabled: false }) === false, 'Disabled restockEnabled suppresses RESTOCKED');
  assert(buildRestockedEventKey({ source: 'purchase', sourceId: 'po1', productId: 'p1' }) === 'RESTOCKED:PURCHASE:po1:p1', 'Deterministic RESTOCKED eventKey format');

  const d1 = computeBackoffDelayMs(1, () => 0);
  const d6 = computeBackoffDelayMs(6, () => 0.99);
  assert(d1 === 30 && d6 <= 1200 && d6 >= 600, `Backoff bounded correctly (attempt 1=${d1}ms, attempt 6=${d6}ms)`);

  // -------------------------------------------------------------
  // Test Group 4: Idempotent Migration Logic (Mocked)
  // -------------------------------------------------------------
  console.log('\n[Test Group 4: Idempotent Migration Logic (Mocked)]');
  const mockProdDocs = [
    { _id: 'p1', name: 'Legacy', quantity: 0 }, // Missing all 4 fields
    { _id: 'p2', name: 'Partial', alertRevision: 4, notificationReconciliationPending: true }, // Partially migrated
  ];
  const mockSetDocs = [{ singletonKey: 'default', notificationSettings: { outOfStockEnabled: false } }];
  let notifCreatedInMigration = 0;

  const matchesMissing = (doc, dotPath) => {
    const parts = dotPath.split('.');
    let cur = doc;
    for (const part of parts) {
      if (cur == null) return true;
      cur = cur[part];
    }
    return cur === undefined || cur === null;
  };
  const setDot = (doc, dotPath, val) => {
    const parts = dotPath.split('.');
    let cur = doc;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (!cur[parts[i]]) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  };

  const migModels = {
    Product: {
      updateMany: async (filter, update, opts) => {
        assert(opts?.timestamps === false, 'Product migration uses timestamps: false');
        const [field, val] = Object.entries(update.$set)[0];
        let modifiedCount = 0;
        for (const d of mockProdDocs) {
          if (matchesMissing(d, field)) {
            setDot(d, field, val);
            modifiedCount += 1;
          }
        }
        return { modifiedCount };
      },
      createIndexes: async () => {},
    },
    Settings: {
      updateOne: async () => ({ upsertedCount: 0 }),
      updateMany: async (_filter, update, opts) => {
        assert(opts?.timestamps === false, 'Settings migration uses timestamps: false');
        const [field, val] = Object.entries(update.$set)[0];
        let modifiedCount = 0;
        for (const d of mockSetDocs) {
          if (matchesMissing(d, field)) {
            setDot(d, field, val);
            modifiedCount += 1;
          }
        }
        return { modifiedCount };
      },
    },
    Notification: {
      createIndexes: async () => {},
      create: async () => { notifCreatedInMigration += 1; },
    },
  };

  const run1 = await runNotificationMigration(migModels);
  const run2 = await runNotificationMigration(migModels);
  assert(
    mockProdDocs[0].alertRevision === 0 &&
      mockProdDocs[0].notificationReconciliationPending === false &&
      mockProdDocs[1].alertRevision === 4 &&
      mockProdDocs[1].notificationReconciliationPending === true,
    'Migration fills missing fields only and preserves non-zero revision & pending flag on partially migrated doc'
  );
  assert(
    mockSetDocs[0].notificationSettings.outOfStockEnabled === false &&
      mockSetDocs[0].notificationSettings.lowStockEnabled === true &&
      mockSetDocs[0].notificationSettings.retentionDays === 90,
    'Migration preserves custom outOfStockEnabled=false while filling missing sibling defaults'
  );
  assert(
    run1.products.alertRevision === 1 &&
      run2.products.alertRevision === 0 &&
      run2.products.notificationReconciliationPending === 0 &&
      run2.settings.retentionDays === 0 &&
      notifCreatedInMigration === 0,
    'Second migration run is a zero-op and creates 0 retroactive notifications'
  );

  // -------------------------------------------------------------
  // Test Group 5: Recovery Worker NEVER Creates RESTOCKED + Cursor Chunking
  // -------------------------------------------------------------
  console.log('\n[Test Group 5: Recovery Worker Separation & Cursor Chunking]');
  const prodHealthyId = new mongoose.Types.ObjectId();
  const createdTypes = [];
  let updatedNotifs = 0;
  let fencedPendingCleared = false;

  const engine = createNotificationEngine({
    connection: { readyState: 1 },
    runInTransaction: async (work) => work({}),
    Product: {
      find: () => ({
        sort() { return this; },
        session: async () => [{
          _id: prodHealthyId,
          name: 'Ceramic Bowl',
          sku: 'CB-1',
          category: 'Kitchen',
          quantity: 20, // Currently ABOVE threshold 5
          lowStockThreshold: 5,
          isArchived: false,
          alertRevision: 2,
          lastReconciledRevision: 1,
          lastReconciledSettingsRevision: 0,
          notificationReconciliationPending: true,
        }],
      }),
      findOneAndUpdate: async (_f, upd) => {
        if (upd.$set?.notificationReconciliationPending === false) fencedPendingCleared = true;
        return {
          _id: prodHealthyId,
          name: 'Ceramic Bowl',
          sku: 'CB-1',
          category: 'Kitchen',
          quantity: 20,
          lowStockThreshold: 5,
          isArchived: false,
          alertRevision: 2,
        };
      },
    },
    Settings: {
      findOneAndUpdate: async () => ({
        singletonKey: 'default',
        notificationSettingsRevision: 0,
        notificationSettings: normalizeNotificationSettings({}),
      }),
    },
    Notification: {
      updateMany: async () => { updatedNotifs += 1; return { modifiedCount: 1 }; },
      findOneAndUpdate: async (_f, upd) => { createdTypes.push(upd?.$set?.type || 'ACTIVE'); return {}; },
      create: async (doc) => { createdTypes.push(doc.type); return doc; },
    },
  });

  const workerForHealthy = createNotificationWorker({
    connection: { readyState: 1 },
    Product: {
      find: () => ({
        sort() { return this; },
        limit() { return this; },
        lean: async () => [{ _id: prodHealthyId }],
      }),
    },
    reconcileBatch: engine.reconcileProductAlertsBatch,
  });

  const healthyTick = await workerForHealthy.runTick();
  assert(
    healthyTick.processedCount === 1 &&
      fencedPendingCleared === true &&
      updatedNotifs === 1 &&
      !createdTypes.includes('RESTOCKED') &&
      createdTypes.length === 0,
    'RECOVERY_WORKER resolves obsolete alert for healthy qty=20 product and creates ZERO RESTOCKED notifications'
  );

  // Cursor chunking: 5 pending docs, batchSize=2, maxChunksPerTick=2 => processes max 4, advances cursor past failed chunk
  const ids = Array.from({ length: 5 }, (_, i) => new mongoose.Types.ObjectId(String(i + 1).padStart(24, '0')));
  const seenChunks = [];
  const chunkWorker = createNotificationWorker({
    connection: { readyState: 1 },
    batchSize: 2,
    maxChunksPerTick: 2,
    logger: { error: () => {} },
    Product: {
      find: (filter) => ({
        sort() { return this; },
        limit(lim) {
          this._lim = lim;
          return this;
        },
        async lean() {
          const filtered = ids.filter((id) => !filter._id?.$gt || String(id) > String(filter._id.$gt));
          return filtered.slice(0, this._lim).map((_id) => ({ _id }));
        },
      }),
    },
    reconcileBatch: async (chunkIds) => {
      seenChunks.push(chunkIds);
      if (seenChunks.length === 1) {
        return { failed: true, reconciledCount: 0, errorMessage: 'Simulated chunk failure' };
      }
      return { failed: false, reconciledCount: chunkIds.length };
    },
  });

  const chunkRes = await chunkWorker.runTick();
  assert(
    chunkRes.chunksRun === 2 &&
      chunkRes.failedChunks === 1 &&
      chunkRes.processedCount === 2 &&
      seenChunks[0].length === 2 &&
      seenChunks[1].length === 2 &&
      seenChunks[0][0] !== seenChunks[1][0],
    'Worker honors batchSize & maxChunksPerTick, advances cursor past failed chunk, and reports actual processedCount'
  );

  // Two independent factory workers have isolated isTickRunning guards (both run simultaneously!)
  let releaseBoth;
  const bothGate = new Promise((resolve) => { releaseBoth = resolve; });
  let enteredCount = 0;
  const makeIsoWorker = () =>
    createNotificationWorker({
      connection: { readyState: 1 },
      Product: {
        find: () => ({
          sort() { return this; },
          limit() { return this; },
          lean: async () => [{ _id: ids[0] }],
        }),
      },
      reconcileBatch: async () => {
        enteredCount += 1;
        if (enteredCount === 2) releaseBoth();
        await bothGate;
        return { failed: false, reconciledCount: 1 };
      },
    });
  const wA = makeIsoWorker();
  const wB = makeIsoWorker();
  const [resA, resB] = await Promise.all([wA.runTick(), wB.runTick()]);
  assert(
    enteredCount === 2 && resA.skipped === false && resB.skipped === false,
    'Two independent factory workers do NOT block each other via a shared isTickRunning guard'
  );

  // Retry exhaustion stops cleanly at maxRetries + 1 attempts and never throws from safeReconcileProductAlerts
  let attemptsSeen = 0;
  const retryEngine = createNotificationEngine({
    connection: { readyState: 1 },
    maxRetries: 2,
    randomFn: () => 0,
    logger: { error: () => {} },
    runInTransaction: async () => {
      attemptsSeen += 1;
      const e = new Error('Simulated conflict');
      e.code = 112;
      throw e;
    },
  });
  const retryRes = await retryEngine.safeReconcileProductAlerts([String(ids[0])], { source: 'SALE', referenceId: 'INV-TEST' });
  assert(retryRes.failed === true && attemptsSeen === 3, 'Retry exhaustion stops at exactly maxRetries+1 (3) attempts and does not throw');

  // emitRestockedNotifications creates one-shot RESTOCKED with expiresAt and ignores 11000 duplicates
  let restockedDocs = [];
  let dupHit = false;
  const restockEngine = createNotificationEngine({
    connection: { readyState: 1 },
    Settings: { findOne: () => ({ lean: async () => ({ notificationSettings: { restockEnabled: true, retentionDays: 30 }, notificationSettingsRevision: 1 }) }) },
    Notification: {
      create: async (doc) => {
        if (restockedDocs.some((d) => d.eventKey === doc.eventKey)) {
          dupHit = true;
          const e = new Error('dup');
          e.code = 11000;
          throw e;
        }
        restockedDocs.push(doc);
        return doc;
      },
    },
  });
  const r1 = await restockEngine.emitRestockedNotifications([{ ...baseEvent, productName: 'Brass Vase' }]);
  const r2 = await restockEngine.emitRestockedNotifications([{ ...baseEvent, productName: 'Brass Vase' }]);
  assert(
    r1.createdCount === 1 &&
      r2.createdCount === 0 &&
      r2.skippedCount === 1 &&
      dupHit === true &&
      restockedDocs[0].isActive === false &&
      restockedDocs[0].expiresAt instanceof Date,
    'emitRestockedNotifications sets isActive=false & expiresAt at creation and ignores duplicate eventKey (11000)'
  );

  // Worker disables cleanly when NODE_ENV=test
  assert(workerForHealthy.start() === false, 'Worker auto-disables when NODE_ENV=test');

  // -------------------------------------------------------------
  // Test Group 8: Stage 2 — Notification APIs, Ownership & Validation
  // -------------------------------------------------------------
  console.log('\n[Test Group 8: Stage 2 Notification APIs, Ownership & Validation]');

  const makeHttpRequest = (srv, { method, path, headers = {}, body = null }) =>
    new Promise((resolve, reject) => {
      const port = srv.address().port;
      const reqHeaders = { ...headers };
      let payload = '';
      if (body !== null) {
        payload = JSON.stringify(body);
        reqHeaders['Content-Type'] = 'application/json';
        reqHeaders['Content-Length'] = Buffer.byteLength(payload);
      }
      const req = http.request({ hostname: '127.0.0.1', port, path, method, headers: reqHeaders }, (res) => {
        let raw = '';
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          let data = null;
          try {
            data = JSON.parse(raw);
          } catch {
            data = raw;
          }
          resolve({ statusCode: res.statusCode, data });
        });
      });
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });

  const createMockRes = () => ({
    statusCode: 200,
    responseData: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.responseData = data;
      return this;
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const origReadyState = mongoose.connection.readyState;
  const origStartSession = mongoose.startSession;
  const origNotifFind = Notification.find;
  const origNotifFindOne = Notification.findOne;
  const origNotifFindOneAndUpdate = Notification.findOneAndUpdate;
  const origNotifUpdateMany = Notification.updateMany;
  const origNotifCountDocuments = Notification.countDocuments;
  const origNotifCreate = Notification.create;
  const origSettingsFindOne = Settings.findOne;
  const origSettingsFindOneAndUpdate = Settings.findOneAndUpdate;
  const origProdFind = Product.find;
  const origProdAggregate = Product.aggregate;
  const origProdUpdateMany = Product.updateMany;
  const origTxFind = StockTransaction.find;
  const origSaleAggregate = Sale.aggregate;
  const origSaleFind = Sale.find;
  const origPurchaseAggregate = Purchase.aggregate;
  const origPurchaseCount = Purchase.countDocuments;
  const origPurchaseFind = Purchase.find;
  const origCustomerCount = Customer.countDocuments;
  const origExpenseAgg = Expense.aggregate;
  const origUserModelFindById = require('../models').User.findById;

  const userAId = new mongoose.Types.ObjectId();
  const userBId = new mongoose.Types.ObjectId();
  const notifAId = new mongoose.Types.ObjectId();
  const notifBId = new mongoose.Types.ObjectId();
  const productSampleId = new mongoose.Types.ObjectId();

  try {
    // 8a. Unauthenticated requests return 401 on all 4 endpoints
    const u1 = await makeHttpRequest(server, { method: 'GET', path: '/api/notifications' });
    const u2 = await makeHttpRequest(server, { method: 'GET', path: '/api/notifications/unread-count' });
    const u3 = await makeHttpRequest(server, { method: 'PATCH', path: `/api/notifications/${notifAId}/read` });
    const u4 = await makeHttpRequest(server, { method: 'PATCH', path: '/api/notifications/read-all' });
    assert(
      u1.statusCode === 401 && u2.statusCode === 401 && u3.statusCode === 401 && u4.statusCode === 401,
      'All 4 /api/notifications endpoints require authentication (401)'
    );

    // 8b. Authenticated HTTP route ordering check (/unread-count & /read-all not shadowed by /:id/read)
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    const jwt = require('jsonwebtoken');
    const authToken = jwt.sign({ userId: String(userAId), email: 'owner@example.com' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const authCookie = { Cookie: `stockroom_token=${authToken}` };
    require('../models').User.findById = () => ({
      select: async () => ({ _id: userAId, email: 'owner@example.com', username: 'Owner', role: 'owner' }),
    });
    Notification.countDocuments = async (f) => (f.isRead === false ? 3 : 2);
    Notification.updateMany = async () => ({ modifiedCount: 3 });

    const routeUnread = await makeHttpRequest(server, { method: 'GET', path: '/api/notifications/unread-count', headers: authCookie });
    const routeReadAll = await makeHttpRequest(server, { method: 'PATCH', path: '/api/notifications/read-all', headers: authCookie });
    assert(
      routeUnread.statusCode === 200 &&
        routeUnread.data?.data?.unreadCount === 3 &&
        routeUnread.data?.data?.activeAlertCount === 2,
      'GET /api/notifications/unread-count returns unreadCount & activeAlertCount without route shadowing'
    );
    assert(
      routeReadAll.statusCode === 200 &&
        routeReadAll.data?.data?.modifiedCount === 3 &&
        routeReadAll.data?.data?.unreadCount === 0,
      'PATCH /api/notifications/read-all returns modifiedCount & unreadCount=0 without route shadowing'
    );

    // 8c. Validation errors on GET /api/notifications and PATCH /:id/read
    const badStatusRes = createMockRes();
    await notificationController.getNotifications({ user: { _id: userAId }, query: { status: 'archived' } }, badStatusRes, () => {});
    const badTypeRes = createMockRes();
    await notificationController.getNotifications({ user: { _id: userAId }, query: { type: 'CUSTOM_TYPE' } }, badTypeRes, () => {});
    const badPageRes = createMockRes();
    await notificationController.getNotifications({ user: { _id: userAId }, query: { page: '0' } }, badPageRes, () => {});
    const badLimitRes = createMockRes();
    await notificationController.getNotifications({ user: { _id: userAId }, query: { limit: 'abc' } }, badLimitRes, () => {});
    const badIdRes = createMockRes();
    await notificationController.markAsRead({ user: { _id: userAId }, params: { id: 'not-an-id' } }, badIdRes, () => {});
    assert(
      badStatusRes.statusCode === 400 &&
        badTypeRes.statusCode === 400 &&
        badPageRes.statusCode === 400 &&
        badLimitRes.statusCode === 400 &&
        badIdRes.statusCode === 400,
      'Invalid status, type, page, limit, and ObjectId return 400 ValidationError/InvalidId'
    );

    // 8d. GET /api/notifications applies ownership filter, filters, limit clamping & safe serialization
    let capturedListFilter = null;
    let capturedListLimit = null;
    let capturedListSkip = null;
    const sampleRawDoc = {
      _id: notifAId,
      recipientUserId: userAId,
      type: 'LOW_STOCK',
      severity: 'warning',
      title: 'Low stock: Lamp',
      message: 'Lamp has 2 units left.',
      productId: productSampleId,
      productSnapshot: {
        name: 'Lamp',
        sku: 'LMP-01',
        category: 'Lighting',
        quantity: 2,
        previousQuantity: 5,
        lowStockThreshold: 4,
        costPrice: 999,
      },
      source: 'SALE',
      referenceId: 'INV-1001',
      actionUrl: '/low-stock',
      isRead: false,
      readAt: null,
      isActive: true,
      resolvedAt: null,
      expiresAt: null,
      productAlertRevision: 7,
      settingsRevision: 3,
      eventKey: 'internal-key',
      __v: 2,
      createdAt: new Date('2026-12-27T10:00:00Z'),
      updatedAt: new Date('2026-12-27T10:00:00Z'),
    };
    Notification.find = (filter) => {
      capturedListFilter = filter;
      return {
        sort() { return this; },
        skip(s) { capturedListSkip = s; return this; },
        limit(l) { capturedListLimit = l; return Promise.resolve([sampleRawDoc]); },
      };
    };
    Notification.countDocuments = async (f) => (f.type === 'LOW_STOCK' ? 1 : 4);

    const listRes = createMockRes();
    await notificationController.getNotifications(
      { user: { _id: userAId }, query: { status: 'unread', type: 'low_stock', page: '2', limit: '500' } },
      listRes,
      () => {}
    );
    const serializedItem = listRes.responseData?.data?.[0] || {};
    assert(
      listRes.statusCode === 200 &&
        capturedListLimit === 100 &&
        capturedListSkip === 100 &&
        capturedListFilter.isRead === false &&
        capturedListFilter.type === 'LOW_STOCK' &&
        Array.isArray(capturedListFilter.$or) &&
        String(capturedListFilter.$or[0].recipientUserId) === String(userAId) &&
        capturedListFilter.$or[1].recipientUserId === null,
      'GET /api/notifications enforces ownership filter, read/type filters, and clamps limit to 100'
    );
    assert(
      serializedItem.id === String(notifAId) &&
        listRes.responseData.unreadCount === 4 &&
        listRes.responseData.pagination.limit === 100 &&
        serializedItem.eventKey === undefined &&
        serializedItem.productAlertRevision === undefined &&
        serializedItem.settingsRevision === undefined &&
        serializedItem.recipientUserId === undefined &&
        serializedItem.__v === undefined &&
        serializedItem.productSnapshot.costPrice === undefined,
      'Serialized notification omits internal fields (eventKey, revisions, recipientUserId, __v) and costPrice'
    );

    // 8e. Ownership isolation on PATCH /:id/read (user A cannot mark user B's notification read)
    const notifStore = [
      { ...sampleRawDoc, _id: notifAId, recipientUserId: userAId, isRead: false, readAt: null },
      { ...sampleRawDoc, _id: notifBId, recipientUserId: userBId, isRead: false, readAt: null },
    ];
    const matchesOwnership = (doc, filter) => {
      if (!filter.$or) return true;
      return filter.$or.some((clause) => {
        if (clause.recipientUserId === null) return doc.recipientUserId === null;
        return String(doc.recipientUserId) === String(clause.recipientUserId);
      });
    };
    Notification.findOneAndUpdate = async (filter, update) => {
      const hit = notifStore.find(
        (d) =>
          String(d._id) === String(filter._id) &&
          matchesOwnership(d, filter) &&
          d.isRead === filter.isRead
      );
      if (!hit) return null;
      Object.assign(hit, update.$set);
      return hit;
    };
    Notification.findOne = async (filter) =>
      notifStore.find((d) => String(d._id) === String(filter._id) && matchesOwnership(d, filter)) || null;
    Notification.countDocuments = async (filter) =>
      notifStore.filter((d) => matchesOwnership(d, filter) && d.isRead === false).length;

    const crossUserRes = createMockRes();
    await notificationController.markAsRead({ user: { _id: userAId }, params: { id: String(notifBId) } }, crossUserRes, () => {});
    assert(
      crossUserRes.statusCode === 404 && notifStore[1].isRead === false,
      'Cross-user PATCH /api/notifications/:id/read returns 404 and leaves other user notification unread'
    );

    const markFirstRes = createMockRes();
    await notificationController.markAsRead({ user: { _id: userAId }, params: { id: String(notifAId) } }, markFirstRes, () => {});
    const firstReadAt = markFirstRes.responseData?.data?.readAt;
    const markSecondRes = createMockRes();
    await notificationController.markAsRead({ user: { _id: userAId }, params: { id: String(notifAId) } }, markSecondRes, () => {});
    assert(
      markFirstRes.statusCode === 200 &&
        markFirstRes.responseData.data.isRead === true &&
        markFirstRes.responseData.unreadCount === 0 &&
        markSecondRes.statusCode === 200 &&
        markSecondRes.responseData.data.readAt === firstReadAt,
      'PATCH /api/notifications/:id/read marks read idempotently and updates unreadCount'
    );

    // -------------------------------------------------------------
    // Test Group 9: Stage 2 — Settings Notification Integration
    // -------------------------------------------------------------
    console.log('\n[Test Group 9: Stage 2 Settings Notification Integration]');

    // Default GET /api/settings includes notificationSettings and omits internal fields
    Settings.findOne = async () => null;
    const getDefSetRes = createMockRes();
    await settingsController.getSettings({}, getDefSetRes, () => {});
    assert(
      getDefSetRes.statusCode === 200 &&
        getDefSetRes.responseData.data.notificationSettings.lowStockEnabled === true &&
        getDefSetRes.responseData.data.notificationSettings.outOfStockEnabled === true &&
        getDefSetRes.responseData.data.notificationSettings.restockEnabled === true &&
        getDefSetRes.responseData.data.notificationSettings.retentionDays === 90 &&
        getDefSetRes.responseData.data.notificationFenceNonce === undefined &&
        getDefSetRes.responseData.data.notificationSettingsRevision === undefined,
      'GET /api/settings returns default notificationSettings and omits internal fence/revision fields'
    );

    // Invalid notificationSettings returns 400
    const badNotifSet1 = createMockRes();
    await settingsController.updateSettings(
      { body: { notificationSettings: { lowStockEnabled: 'yes' } } },
      badNotifSet1,
      () => {}
    );
    const badNotifSet2 = createMockRes();
    await settingsController.updateSettings(
      { body: { notificationSettings: { retentionDays: 3 } } },
      badNotifSet2,
      () => {}
    );
    const badNotifSet3 = createMockRes();
    await settingsController.updateSettings(
      { body: { notificationSettings: [] } },
      badNotifSet3,
      () => {}
    );
    assert(
      badNotifSet1.statusCode === 400 && badNotifSet2.statusCode === 400 && badNotifSet3.statusCode === 400,
      'PUT /api/settings rejects invalid notificationSettings with 400'
    );

    // Mock Mongoose session for real runInTransaction verification
    const mockSession = {
      id: 'tx-session-stage2',
      committed: false,
      aborted: false,
      ended: false,
      startTransaction() {},
      async commitTransaction() { this.committed = true; },
      async abortTransaction() { this.aborted = true; },
      endSession() { this.ended = true; },
    };
    mongoose.startSession = async () => mockSession;

    let currentSettingsState = {
      singletonKey: 'default',
      shopName: 'Stockroom Boutique',
      currency: 'INR',
      notificationSettingsRevision: 4,
      notificationFenceNonce: 9,
      notificationSettings: {
        lowStockEnabled: true,
        outOfStockEnabled: true,
        restockEnabled: true,
        retentionDays: 90,
      },
    };
    let lastSettingsUpdateDoc = null;
    let lastSettingsUpdateOpts = null;
    let notifResolveCalls = [];
    let productMutationsDuringSettings = 0;

    Settings.findOne = () => ({
      ...currentSettingsState,
      session: async () => currentSettingsState,
      then(resolve) { resolve(currentSettingsState); },
    });
    Settings.findOneAndUpdate = async (filter, update, opts) => {
      lastSettingsUpdateDoc = update;
      lastSettingsUpdateOpts = opts;
      currentSettingsState = {
        ...currentSettingsState,
        notificationSettingsRevision:
          currentSettingsState.notificationSettingsRevision + (update.$inc?.notificationSettingsRevision || 0),
        notificationSettings: {
          lowStockEnabled: update.$set['notificationSettings.lowStockEnabled'],
          outOfStockEnabled: update.$set['notificationSettings.outOfStockEnabled'],
          restockEnabled: update.$set['notificationSettings.restockEnabled'],
          retentionDays: update.$set['notificationSettings.retentionDays'],
        },
        updatedAt: new Date(),
      };
      return currentSettingsState;
    };
    Notification.updateMany = async (filter, update, opts) => {
      notifResolveCalls.push({ filter, update, opts });
      return { modifiedCount: 2 };
    };
    Product.updateMany = async () => {
      productMutationsDuringSettings += 1;
      return { modifiedCount: 0 };
    };

    // 9a. Retention-only update MUST NOT increment notificationSettingsRevision or resolve alerts
    notifResolveCalls = [];
    const retRes = createMockRes();
    await settingsController.updateSettings(
      { body: { notificationSettings: { retentionDays: 45 } } },
      retRes,
      () => {}
    );
    assert(
      retRes.statusCode === 200 &&
        retRes.responseData.data.notificationSettings.retentionDays === 45 &&
        !lastSettingsUpdateDoc.$inc &&
        currentSettingsState.notificationSettingsRevision === 4 &&
        notifResolveCalls.length === 0,
      'Retention-only update does NOT increment notificationSettingsRevision or resolve alerts'
    );

    // 9b. Disabling OUT_OF_STOCK increments revision & resolves active OUT_OF_STOCK alerts inside SAME tx session
    mockSession.committed = false;
    notifResolveCalls = [];
    let nextError = null;
    const disableRes = createMockRes();
    await settingsController.updateSettings(
      { body: { notificationSettings: { outOfStockEnabled: false } } },
      disableRes,
      (err) => { nextError = err; }
    );
    assert(
      !nextError &&
        disableRes.statusCode === 200 &&
        lastSettingsUpdateDoc.$inc?.notificationSettingsRevision === 1 &&
        currentSettingsState.notificationSettingsRevision === 5 &&
        mockSession.committed === true &&
        notifResolveCalls.length === 1 &&
        notifResolveCalls[0].opts?.session === mockSession &&
        lastSettingsUpdateOpts?.session === mockSession &&
        notifResolveCalls[0].filter.type.$in.includes('OUT_OF_STOCK') &&
        notifResolveCalls[0].filter.isActive === true &&
        notifResolveCalls[0].update.$set.isActive === false &&
        notifResolveCalls[0].update.$set.resolvedAt instanceof Date &&
        notifResolveCalls[0].update.$set.expiresAt instanceof Date &&
        disableRes.responseData.data.notificationFenceNonce === undefined &&
        disableRes.responseData.data.notificationSettingsRevision === undefined,
      'Disabling OUT_OF_STOCK bumps revision & resolves active OUT_OF_STOCK alerts atomically in same tx session'
    );

    // 9c. Re-enabling OUT_OF_STOCK increments revision but NEVER touches Product or creates retroactive alerts
    notifResolveCalls = [];
    let notifCreates = 0;
    Notification.create = async () => { notifCreates += 1; return {}; };
    productMutationsDuringSettings = 0;
    const reenableRes = createMockRes();
    await settingsController.updateSettings(
      { body: { notificationSettings: { outOfStockEnabled: true } } },
      reenableRes,
      () => {}
    );
    assert(
      reenableRes.statusCode === 200 &&
        lastSettingsUpdateDoc.$inc?.notificationSettingsRevision === 1 &&
        currentSettingsState.notificationSettingsRevision === 6 &&
        notifResolveCalls.length === 0 &&
        notifCreates === 0 &&
        productMutationsDuringSettings === 0,
      'Re-enabling OUT_OF_STOCK bumps revision without touching Product or creating retroactive notifications'
    );

    // -------------------------------------------------------------
    // Test Group 10: Stage 2 — Dashboard Overview Integration
    // -------------------------------------------------------------
    console.log('\n[Test Group 10: Stage 2 Dashboard Overview Integration]');
    Product.aggregate = async (pipeline) => {
      if (pipeline[1]?.$group?._id === null) {
        return [{ totalProducts: 2, totalStockUnits: 10, inStockCount: 1, lowStockCount: 1, outOfStockCount: 0, inventoryCostValue: 1000, estimatedSellingValue: 2000 }];
      }
      return [{ _id: 'Decor', productCount: 2, stockUnits: 10, costValue: 1000, sellingValue: 2000 }];
    };
    Product.find = () => ({ sort() { return this; }, limit() { return Promise.resolve([]); } });
    StockTransaction.find = () => ({ sort() { return this; }, limit() { return this; }, populate() { return this; }, then(r) { r([]); } });
    Sale.aggregate = async () => [];
    Sale.find = () => ({ sort() { return this; }, limit() { return this; }, populate() { return this; }, then(r) { r([]); } });
    Purchase.aggregate = async () => [];
    Purchase.countDocuments = async () => 0;
    Purchase.find = () => ({ sort() { return this; }, limit() { return this; }, populate() { return this; }, then(r) { r([]); } });
    Customer.countDocuments = async () => 0;
    Expense.aggregate = async () => [];
    Settings.findOne = () => ({ lean: async () => ({ currency: 'INR' }) });

    let dashLimitSeen = null;
    let dashFilterSeen = null;
    Notification.find = (filter) => {
      dashFilterSeen = filter;
      return {
        sort() { return this; },
        limit(l) {
          dashLimitSeen = l;
          return Promise.resolve([
            { ...sampleRawDoc, _id: new mongoose.Types.ObjectId(), title: 'Low 1' },
            { ...sampleRawDoc, _id: new mongoose.Types.ObjectId(), title: 'Low 2' },
            { ...sampleRawDoc, _id: new mongoose.Types.ObjectId(), title: 'Low 3' },
            { ...sampleRawDoc, _id: new mongoose.Types.ObjectId(), title: 'Low 4' },
            { ...sampleRawDoc, _id: new mongoose.Types.ObjectId(), title: 'Low 5' },
          ]);
        },
      };
    };
    Notification.countDocuments = async () => 12;

    const dashRes = createMockRes();
    await dashboardController.getDashboardOverview({ user: { _id: userAId }, query: {} }, dashRes, () => {});
    const ov = dashRes.responseData?.data;
    assert(
      dashRes.statusCode === 200 &&
        dashLimitSeen === 5 &&
        dashFilterSeen.isRead === false &&
        Array.isArray(dashFilterSeen.$or) &&
        ov.unreadNotifications.length === 5 &&
        ov.unreadNotificationCount === 12 &&
        ov.unreadNotifications[0].eventKey === undefined &&
        ov.summary?.totalProducts === 2 &&
        ov.salesSummary !== undefined &&
        ov.purchaseSummary !== undefined &&
        ov.customerSummary !== undefined &&
        ov.profitSummary !== undefined &&
        Array.isArray(ov.stockDistribution) &&
        Array.isArray(ov.categoryDistribution),
      'GET /api/dashboard/overview includes max-5 unreadNotifications & unreadNotificationCount and preserves all existing fields'
    );
    // -------------------------------------------------------------
    // Test Group 11: Stage 3 — Post-Commit Hooks & Revision Tracking
    // -------------------------------------------------------------
    console.log('\n[Test Group 11: Stage 3 Post-Commit Hooks & Revision Tracking]');

    const origSafeReconcile = notificationsModule.safeReconcileProductAlerts;
    const origEmitRestocked = notificationsModule.emitRestockedNotifications;
    const origProdFindById = Product.findById;
    const origProdFindOne = Product.findOne;
    const origProdFindOneAndUpdate = Product.findOneAndUpdate;
    const origProdFindByIdAndUpdate = Product.findByIdAndUpdate;
    const origProdCreate = Product.create;
    const origProdCountDocs = Product.countDocuments;
    const origTxCreate = StockTransaction.create;
    const origTxInsertMany = StockTransaction.insertMany;
    const origTxCountDocs = StockTransaction.countDocuments;
    const origCounterUpdate = Counter.findOneAndUpdate;
    const origSaleCreate = Sale.create;
    const origSaleFindById = Sale.findById;
    const origSaleFindOne = Sale.findOne;
    const origPurchaseFindOne = Purchase.findOne;
    const origPurchaseFindById = Purchase.findById;
    const origPurchaseFindOneAndUpdate = Purchase.findOneAndUpdate;
    const origPurchaseFindByIdAndUpdate = Purchase.findByIdAndUpdate;
    const origCatFindById = Category.findById;
    const origCatFindOne = Category.findOne;
    const origClient = mongoose.connection.client;

    const eventLog = [];
    let reconcileCalls = [];
    let restockCalls = [];
    let shouldFailHooks = false;

    const hookRecorder = () => {
      eventLog.length = 0;
      reconcileCalls = [];
      restockCalls = [];
      notificationsModule.safeReconcileProductAlerts = async (ids, meta) => {
        eventLog.push(`reconcile:${meta?.source}`);
        reconcileCalls.push({ ids, meta });
        if (shouldFailHooks) throw new Error('Simulated notification failure');
        return { failed: false, reconciledCount: ids.length, skippedCount: 0 };
      };
      notificationsModule.emitRestockedNotifications = async (events) => {
        eventLog.push('emitRestocked');
        restockCalls.push(...events);
        if (shouldFailHooks) throw new Error('Simulated restock failure');
        return { createdCount: events.length, skippedCount: 0, failedCount: 0 };
      };
    };

    const makeStage3Session = () => ({
      committed: false,
      aborted: false,
      ended: false,
      startTransaction() { eventLog.push('tx:start'); },
      async commitTransaction() { this.committed = true; eventLog.push('tx:commit'); },
      async abortTransaction() { this.aborted = true; eventLog.push('tx:abort'); },
      endSession() { this.ended = true; eventLog.push('tx:end'); },
    });

    try {
      const pId = new mongoose.Types.ObjectId();
      const catId = new mongoose.Types.ObjectId();
      const poId = new mongoose.Types.ObjectId();
      const txMockId = new mongoose.Types.ObjectId();
      const sMockId = new mongoose.Types.ObjectId();
      const origSampleProd = new Product({
        _id: pId,
        name: 'Brass Vase',
        sku: 'VAS-01',
        category: 'Home Décor',
        quantity: 2,
        costPrice: 100,
        sellingPrice: 250,
        lowStockThreshold: 5,
        isArchived: false,
        alertRevision: 2,
        notificationReconciliationPending: false,
      });

      // 11a. Stock ADD: atomic revision/pending inside tx, reconcile & RESTOCKED ONLY after commit
      hookRecorder();
      let stockUpdateDoc = null;
      let activeSess = makeStage3Session();
      mongoose.startSession = async () => activeSess;
      Product.findById = () => ({ session: async () => origSampleProd, select: async () => origSampleProd, then(r) { r(origSampleProd); } });
      Product.findOneAndUpdate = async (filter, update) => {
        stockUpdateDoc = update;
        return new Product({ ...origSampleProd.toObject(), quantity: 10, alertRevision: 3, notificationReconciliationPending: true });
      };
      StockTransaction.create = async ([doc]) => [{ ...doc, _id: txMockId, createdAt: new Date() }];

      const addStockRes = createMockRes();
      await stockController.adjustStock(
        { params: { id: String(pId) }, user: { _id: userAId }, body: { action: 'ADD', amount: 8, reason: 'Purchase / New stock' } },
        addStockRes,
        () => {}
      );
      const commitIdx = eventLog.indexOf('tx:commit');
      const recIdx = eventLog.indexOf('reconcile:STOCK_ADJUSTMENT');
      const restockIdx = eventLog.indexOf('emitRestocked');
      assert(
        addStockRes.statusCode === 200 &&
          stockUpdateDoc.$inc?.alertRevision === 1 &&
          stockUpdateDoc.$set?.notificationReconciliationPending === true &&
          commitIdx !== -1 && recIdx > commitIdx && restockIdx > recIdx &&
          restockCalls.length === 1 &&
          restockCalls[0].previousQuantity === 2 &&
          restockCalls[0].newQuantity === 10 &&
          restockCalls[0].thresholdUsed === 5 &&
          restockCalls[0].source === 'STOCK_ADJUSTMENT' &&
          restockCalls[0].sourceId === String(txMockId),
        'Stock ADD increments alertRevision/pending atomically, reconciles & emits RESTOCKED strictly after commit'
      );

      // 11b. Stock REMOVE: increments revision/pending, reconciles, NEVER emits RESTOCKED
      hookRecorder();
      activeSess = makeStage3Session();
      const remStockRes = createMockRes();
      await stockController.adjustStock(
        { params: { id: String(pId) }, user: { _id: userAId }, body: { action: 'REMOVE', amount: 1, reason: 'Damaged goods' } },
        remStockRes,
        () => {}
      );
      assert(
        remStockRes.statusCode === 200 &&
          reconcileCalls.length === 1 &&
          restockCalls.length === 0,
        'Stock REMOVE reconciles post-commit and NEVER emits RESTOCKED'
      );

      // 11c. Failed stock transaction: ZERO notification side effects
      hookRecorder();
      activeSess = makeStage3Session();
      StockTransaction.create = async () => { throw new Error('DB ledger failure'); };
      const failStockRes = createMockRes();
      await stockController.adjustStock(
        { params: { id: String(pId) }, user: { _id: userAId }, body: { action: 'ADD', amount: 5, reason: 'Stock correction' } },
        failStockRes,
        () => {}
      );
      assert(
        activeSess.aborted === true &&
          reconcileCalls.length === 0 &&
          restockCalls.length === 0,
        'Aborted stock adjustment transaction triggers ZERO notification or RESTOCKED calls'
      );

      // 11d. Notification failure never fails committed stock adjustment
      hookRecorder();
      shouldFailHooks = true;
      activeSess = makeStage3Session();
      StockTransaction.create = async ([doc]) => [{ ...doc, _id: txMockId, createdAt: new Date() }];
      const resilientRes = createMockRes();
      await stockController.adjustStock(
        { params: { id: String(pId) }, user: { _id: userAId }, body: { action: 'ADD', amount: 5, reason: 'Purchase / New stock' } },
        resilientRes,
        () => {}
      );
      shouldFailHooks = false;
      assert(
        resilientRes.statusCode === 200 && activeSess.committed === true && reconcileCalls.length === 1,
        'Notification hook failure NEVER rolls back or fails a committed stock adjustment'
      );

      // 11e. Sale checkout: increments revision/pending, reconciles after commit, NEVER emits RESTOCKED
      hookRecorder();
      activeSess = makeStage3Session();
      let saleProdUpdate = null;
      Counter.findOneAndUpdate = async () => ({ seq: 1 });
      Sale.findOne = () => ({ session: async () => null });
      Settings.findOne = () => ({ session: async () => ({ currency: 'INR', taxSettings: { gstEnabled: false, registrationType: 'NONE' } }) });
      Product.findById = () => ({ session: async () => ({ ...origSampleProd.toObject(), quantity: 10 }) });
      Product.findOneAndUpdate = async (filter, update) => {
        saleProdUpdate = update;
        return { ...origSampleProd.toObject(), quantity: 8, alertRevision: 3 };
      };
      Sale.create = async ([payload]) => [{ _id: sMockId, ...payload, createdAt: new Date() }];
      Sale.findById = () => ({ populate: async () => null });
      StockTransaction.insertMany = async (docs) => docs;

      const saleRes = createMockRes();
      await saleController.createSale(
        { user: { _id: userAId }, body: { items: [{ productId: String(pId), quantity: 2 }], paymentMethod: 'CASH' } },
        saleRes,
        () => {}
      );
      assert(
        saleRes.statusCode === 201 &&
          saleProdUpdate.$inc?.alertRevision === 1 &&
          saleProdUpdate.$set?.notificationReconciliationPending === true &&
          eventLog.indexOf('reconcile:SALE') > eventLog.indexOf('tx:commit') &&
          restockCalls.length === 0,
        'Sale checkout bumps revision/pending atomically, reconciles post-commit, and NEVER emits RESTOCKED'
      );

      // 11f. Aborted sale checkout: ZERO notification calls
      hookRecorder();
      activeSess = makeStage3Session();
      StockTransaction.insertMany = async () => { throw new Error('Ledger write failed'); };
      const abortedSaleRes = createMockRes();
      await saleController.createSale(
        { user: { _id: userAId }, body: { items: [{ productId: String(pId), quantity: 1 }], paymentMethod: 'CASH' } },
        abortedSaleRes,
        () => {}
      );
      assert(
        activeSess.aborted === true && reconcileCalls.length === 0 && restockCalls.length === 0,
        'Aborted sale checkout triggers ZERO notification calls'
      );

      // 11g. Purchase receiving: atomic revision/pending + post-commit reconcile + RESTOCKED w/ committed snapshots
      hookRecorder();
      activeSess = makeStage3Session();
      let poProdUpdate = null;
      const draftPo = {
        _id: poId,
        purchaseNumber: 'PO-20261228-0001',
        supplierId: new mongoose.Types.ObjectId(),
        supplierSnapshot: { name: 'Jaipur Craft' },
        status: 'DRAFT',
        items: [{ productId: pId, name: 'Brass Vase', sku: 'VAS-01', category: 'Home Décor', quantity: 10, unitCost: 110, lineTotal: 1100 }],
        totalUnits: 10,
        totalAmount: 1100,
      };
      Purchase.findOne = () => ({ session: async () => null });
      Purchase.findOneAndUpdate = async () => ({ ...draftPo, status: 'RECEIVED', receivedAt: new Date() });
      Purchase.findByIdAndUpdate = async (id, upd) => ({ ...draftPo, status: 'RECEIVED', ...upd.$set });
      Purchase.findById = () => ({ session: async () => draftPo, populate() { return this; }, then(r) { r(draftPo); } });
      Product.findById = () => ({ session: async () => ({ ...origSampleProd.toObject(), quantity: 2, lowStockThreshold: 5, alertRevision: 4 }) });
      Product.findByIdAndUpdate = async (id, upd) => {
        poProdUpdate = upd;
        return { ...origSampleProd.toObject(), quantity: 12, alertRevision: 5 };
      };
      StockTransaction.insertMany = async (docs) => docs;

      const rcvPoRes = createMockRes();
      await purchaseController.receivePurchase({ user: { _id: userAId }, params: { id: String(poId) }, body: {} }, rcvPoRes, () => {});
      assert(
        rcvPoRes.statusCode === 200 &&
          poProdUpdate.$inc?.alertRevision === 1 &&
          poProdUpdate.$set?.notificationReconciliationPending === true &&
          eventLog.indexOf('reconcile:PURCHASE') > eventLog.indexOf('tx:commit') &&
          eventLog.indexOf('emitRestocked') > eventLog.indexOf('reconcile:PURCHASE') &&
          restockCalls.length === 1 &&
          restockCalls[0].source === 'PURCHASE' &&
          restockCalls[0].sourceId === String(poId) &&
          restockCalls[0].previousQuantity === 2 &&
          restockCalls[0].newQuantity === 12 &&
          restockCalls[0].thresholdUsed === 5,
        'Purchase receiving bumps revision/pending, reconciles post-commit, and emits RESTOCKED with committed values'
      );

      // 11h. Product create / relevant update vs unrelated update / archive / restore
      hookRecorder();
      let createdProdPayload = null;
      Category.findOne = () => ({ collation: async () => ({ name: 'Home Décor' }), then(r) { r({ name: 'Home Décor' }); } });
      Product.findOne = async () => null;
      Product.create = async (payload) => {
        createdProdPayload = payload;
        return new Product({ ...payload, _id: pId });
      };
      const createPRes = createMockRes();
      await productController.createProduct(
        { user: { _id: userAId }, body: { name: 'Mini Lamp', category: 'Home Décor', quantity: 0, costPrice: 50, sellingPrice: 120, lowStockThreshold: 4 } },
        createPRes,
        () => {}
      );
      assert(
        createPRes.statusCode === 201 &&
          createdProdPayload.alertRevision === 1 &&
          createdProdPayload.notificationReconciliationPending === true &&
          reconcileCalls.length === 1 &&
          reconcileCalls[0].meta.source === 'PRODUCT_CREATE' &&
          restockCalls.length === 0,
        'Product create initializes alertRevision=1, pending=true, reconciles post-commit, and never emits RESTOCKED'
      );

      // Unrelated edit (sellingPrice / description only) MUST NOT bump revision or reconcile
      hookRecorder();
      let lastProdUpdateDoc = null;
      Product.findById = async () => origSampleProd;
      Product.findOneAndUpdate = async (f, upd) => {
        lastProdUpdateDoc = upd;
        return origSampleProd;
      };
      const unrelatedRes = createMockRes();
      await productController.updateProduct(
        { params: { id: String(pId) }, body: { sellingPrice: 299, description: 'New polish' } },
        unrelatedRes,
        () => {}
      );
      assert(
        unrelatedRes.statusCode === 200 &&
          !lastProdUpdateDoc.$inc &&
          lastProdUpdateDoc.$set?.notificationReconciliationPending === undefined &&
          reconcileCalls.length === 0,
        'Unrelated product update (price/description) does NOT bump alertRevision or reconcile'
      );

      // Relevant edit (lowStockThreshold) MUST bump revision, set pending, and reconcile
      hookRecorder();
      const relRes = createMockRes();
      await productController.updateProduct(
        { params: { id: String(pId) }, body: { lowStockThreshold: 9 } },
        relRes,
        () => {}
      );
      assert(
        relRes.statusCode === 200 &&
          lastProdUpdateDoc.$inc?.alertRevision === 1 &&
          lastProdUpdateDoc.$set?.notificationReconciliationPending === true &&
          reconcileCalls.length === 1 &&
          reconcileCalls[0].meta.source === 'THRESHOLD_UPDATE' &&
          restockCalls.length === 0,
        'Relevant product update (lowStockThreshold) bumps revision/pending, reconciles, and never emits RESTOCKED'
      );

      // Archive & restore
      hookRecorder();
      let archUpdateDoc = null;
      Product.findById = async () => origSampleProd;
      Product.findByIdAndUpdate = async (id, upd) => {
        archUpdateDoc = upd;
        return new Product({ ...origSampleProd.toObject(), isArchived: true });
      };
      StockTransaction.countDocuments = async () => 3;
      const archRes = createMockRes();
      await productController.deleteProduct({ params: { id: String(pId) } }, archRes, () => {});
      assert(
        archRes.statusCode === 200 &&
          archUpdateDoc.$inc?.alertRevision === 1 &&
          archUpdateDoc.$set?.notificationReconciliationPending === true &&
          reconcileCalls[0]?.meta?.source === 'PRODUCT_ARCHIVE',
        'Product archive bumps revision/pending and reconciles with PRODUCT_ARCHIVE'
      );

      hookRecorder();
      let restUpdateDoc = null;
      Product.findById = async () => new Product({ ...origSampleProd.toObject(), isArchived: true });
      Product.findByIdAndUpdate = async (id, upd) => {
        restUpdateDoc = upd;
        return new Product({ ...origSampleProd.toObject(), isArchived: false });
      };
      const restoreRes = createMockRes();
      await productController.restoreProduct({ params: { id: String(pId) } }, restoreRes, () => {});
      assert(
        restoreRes.statusCode === 200 &&
          restUpdateDoc.$inc?.alertRevision === 1 &&
          restUpdateDoc.$set?.notificationReconciliationPending === true &&
          reconcileCalls[0]?.meta?.source === 'PRODUCT_RESTORE' &&
          restockCalls.length === 0,
        'Product restore bumps revision/pending, reconciles with PRODUCT_RESTORE, and never emits RESTOCKED'
      );

      // 11i. Category rename: caps inline fetch at 250, updates ALL via updateMany w/ rev+pending, reconciles post-commit
      hookRecorder();
      activeSess = makeStage3Session();
      mongoose.connection.client = { startSession: () => {} };
      let catLimitSeen = null;
      let catUpdateManyDoc = null;
      const catDoc = {
        _id: catId,
        name: 'Home Décor',
        description: 'Old desc',
        save: async () => { eventLog.push('cat:save'); },
      };
      Category.findById = async () => catDoc;
      Category.findOne = async () => null;
      Product.countDocuments = async () => 2;
      Product.find = () => ({
        select() { return this; },
        sort() { return this; },
        limit(l) { catLimitSeen = l; return this; },
        session() { return this; },
        lean: async () => [{ _id: pId }],
      });
      Product.updateMany = async (filter, upd, opts) => {
        catUpdateManyDoc = { filter, upd, hasSession: opts?.session === activeSess };
        return { modifiedCount: 1 };
      };
      const catRenameRes = createMockRes();
      await categoryController.updateCategory(
        { params: { id: String(catId) }, body: { name: 'Home Accents' } },
        catRenameRes,
        () => {}
      );
      assert(
        catRenameRes.statusCode === 200 &&
          catLimitSeen === 250 &&
          catUpdateManyDoc.hasSession === true &&
          catUpdateManyDoc.upd.$set.category === 'Home Accents' &&
          catUpdateManyDoc.upd.$set.notificationReconciliationPending === true &&
          catUpdateManyDoc.upd.$inc.alertRevision === 1 &&
          eventLog.indexOf('reconcile:CATEGORY_RENAME') > eventLog.indexOf('tx:commit') &&
          restockCalls.length === 0,
        'Category rename bounds inline fetch (250), updates revision/pending inside tx, reconciles post-commit, never emits RESTOCKED'
      );

      // Description-only category edit MUST NOT update products or reconcile
      hookRecorder();
      activeSess = makeStage3Session();
      let descOnlyUpdateManyCalled = false;
      Product.updateMany = async () => { descOnlyUpdateManyCalled = true; return { modifiedCount: 0 }; };
      const descCatRes = createMockRes();
      await categoryController.updateCategory(
        { params: { id: String(catId) }, body: { description: 'Only description updated' } },
        descCatRes,
        () => {}
      );
      assert(
        descCatRes.statusCode === 200 && !descOnlyUpdateManyCalled && reconcileCalls.length === 0,
        'Category description-only edit does NOT bump product revisions or reconcile'
      );
    } finally {
      notificationsModule.safeReconcileProductAlerts = origSafeReconcile;
      notificationsModule.emitRestockedNotifications = origEmitRestocked;
      Product.findById = origProdFindById;
      Product.findOne = origProdFindOne;
      Product.findOneAndUpdate = origProdFindOneAndUpdate;
      Product.findByIdAndUpdate = origProdFindByIdAndUpdate;
      Product.create = origProdCreate;
      Product.countDocuments = origProdCountDocs;
      StockTransaction.create = origTxCreate;
      StockTransaction.insertMany = origTxInsertMany;
      StockTransaction.countDocuments = origTxCountDocs;
      Counter.findOneAndUpdate = origCounterUpdate;
      Sale.create = origSaleCreate;
      Sale.findById = origSaleFindById;
      Sale.findOne = origSaleFindOne;
      Purchase.findOne = origPurchaseFindOne;
      Purchase.findById = origPurchaseFindById;
      Purchase.findOneAndUpdate = origPurchaseFindOneAndUpdate;
      Purchase.findByIdAndUpdate = origPurchaseFindByIdAndUpdate;
      Category.findById = origCatFindById;
      Category.findOne = origCatFindOne;
      mongoose.connection.client = origClient;
    }
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    mongoose.startSession = origStartSession;
    Notification.find = origNotifFind;
    Notification.findOne = origNotifFindOne;
    Notification.findOneAndUpdate = origNotifFindOneAndUpdate;
    Notification.updateMany = origNotifUpdateMany;
    Notification.countDocuments = origNotifCountDocuments;
    Notification.create = origNotifCreate;
    Settings.findOne = origSettingsFindOne;
    Settings.findOneAndUpdate = origSettingsFindOneAndUpdate;
    Product.find = origProdFind;
    Product.aggregate = origProdAggregate;
    Product.updateMany = origProdUpdateMany;
    StockTransaction.find = origTxFind;
    Sale.aggregate = origSaleAggregate;
    Sale.find = origSaleFind;
    Purchase.aggregate = origPurchaseAggregate;
    Purchase.countDocuments = origPurchaseCount;
    Purchase.find = origPurchaseFind;
    Customer.countDocuments = origCustomerCount;
    Expense.aggregate = origExpenseAgg;
    require('../models').User.findById = origUserModelFindById;
    server.close();
  }

  console.log(`\n=== Phase 21 Notification Tests (Offline Suite): ${pass} passed, ${fail} failed ===`);
  console.log('NOTE: Offline/mocked tests do NOT prove live MongoDB replica-set transaction concurrency (reserved for Stage 4/6).');
  process.exit(fail > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Unhandled notification test error:', err);
  process.exit(1);
});
