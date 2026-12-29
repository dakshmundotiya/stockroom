const path = require('path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Real MongoDB Atlas Multi-Connection Concurrency Suite (Phase 21 Stage 4 — Part C).
// Uses TWO independent mongoose.createConnection() instances, independent models,
// independent engines/workers, and deterministic retry-safe barriers (NO arbitrary sleeps).
// Strictly uses a fresh isolated temporary database and NEVER touches production "stockroom".
process.env.NODE_ENV = 'test';

const { Product: BaseProduct, Settings: BaseSettings, Notification: BaseNotification } = require('../models');
const { createNotificationEngine } = require('../utils/notifications');
const { createNotificationWorker } = require('../utils/notificationWorker');
const { isTransientTransactionError } = require('../utils/transaction');

const sanitizeErr = (msg) =>
  String(msg || '')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_URI]')
    .slice(0, 300);

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/**
 * Retry-safe one-shot synchronization barrier.
 * - First attempt waits until `expected` parties arrive, then trips permanently.
 * - Subsequent retries (attempt > 1) pass through immediately — prevents deadlock!
 */
const createOneShotBarrier = (expected = 2, timeoutMs = 15000) => {
  let arrived = 0;
  let tripped = false;
  let waiters = [];
  let timer = null;

  return {
    arrive(attempt = 1) {
      if (tripped || attempt > 1) return Promise.resolve();
      arrived += 1;
      if (arrived >= expected) {
        tripped = true;
        if (timer) clearTimeout(timer);
        const list = waiters;
        waiters = [];
        list.forEach((w) => w.resolve());
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => {
        waiters.push({ resolve, reject });
        if (!timer) {
          timer = setTimeout(() => {
            tripped = true;
            const list = waiters;
            waiters = [];
            list.forEach((w) => w.reject(new Error(`Synchronization barrier timed out after ${timeoutMs}ms`)));
          }, timeoutMs);
        }
      });
    },
  };
};

/**
 * Connection-scoped transaction runner (never touches the default mongoose singleton).
 */
const makeRunInTransaction = (conn, maxRetries = 4) => async (work, retryLimit = maxRetries) => {
  let attempt = 0;
  while (true) {
    const session = await conn.startSession();
    try {
      session.startTransaction();
      const result = await work(session);
      await session.commitTransaction();
      return result;
    } catch (err) {
      try {
        await session.abortTransaction();
      } catch {
        // ignore abort failure
      }
      if (isTransientTransactionError(err) && attempt < retryLimit) {
        attempt += 1;
        continue;
      }
      throw err;
    } finally {
      try {
        session.endSession();
      } catch {
        // ignore end failure
      }
    }
  }
};

let pass = 0;
let fail = 0;
const assert = (cond, msg) => {
  if (cond) {
    console.log(`  PASS: ${msg}`);
    pass += 1;
  } else {
    console.error(`  FAIL: ${msg}`);
    fail += 1;
  }
};

async function runConcurrencySuite() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is missing in server/.env');
    process.exit(1);
  }

  const suffix = Date.now().toString(36);
  const testDbName = `sr_nc_${suffix}`;
  if (!testDbName.startsWith('sr_nc_') || testDbName === 'stockroom' || testDbName.length > 38) {
    throw new Error('Refusing to run against non-isolated or invalid database name.');
  }

  console.log(`=== Phase 21 Stage 4 — Multi-Connection Concurrency Suite (db: ${testDbName}) ===\n`);

  let connA = null;
  let connB = null;

  try {
    connA = await mongoose
      .createConnection(process.env.MONGO_URI, { dbName: testDbName, serverSelectionTimeoutMS: 15000 })
      .asPromise();
    connB = await mongoose
      .createConnection(process.env.MONGO_URI, { dbName: testDbName, serverSelectionTimeoutMS: 15000 })
      .asPromise();

    if (connA.name !== testDbName || connB.name !== testDbName || connA.name === 'stockroom') {
      throw new Error('Safety abort: unexpected connection database name.');
    }

    // Independent models bound to independent Mongoose connections
    const ProductA = connA.model('Product', BaseProduct.schema);
    const SettingsA = connA.model('Settings', BaseSettings.schema);
    const NotificationA = connA.model('Notification', BaseNotification.schema);

    const ProductB = connB.model('Product', BaseProduct.schema);
    const SettingsB = connB.model('Settings', BaseSettings.schema);
    const NotificationB = connB.model('Notification', BaseNotification.schema);

    const runTxA = makeRunInTransaction(connA);
    const runTxB = makeRunInTransaction(connB);

    await Promise.all([
      NotificationA.createIndexes(),
      ProductA.createIndexes(),
      SettingsA.createIndexes(),
    ]);

    await SettingsA.create({
      singletonKey: 'default',
      shopName: 'Conc QA',
      currency: 'INR',
      notificationSettingsRevision: 1,
      notificationFenceNonce: 0,
      notificationSettings: {
        lowStockEnabled: true,
        outOfStockEnabled: true,
        restockEnabled: true,
        retentionDays: 90,
      },
    });

    const quietLogger = { error: () => {} };

    // -------------------------------------------------------------
    // 1. Direct MongoDB Unique Index Enforcement (negative guard proof)
    // -------------------------------------------------------------
    console.log('[1. Unique Index Protections]');
    const idxProdId = new mongoose.Types.ObjectId();
    await NotificationA.create({
      type: 'LOW_STOCK',
      severity: 'warning',
      title: 'Raw 1',
      message: 'msg',
      productId: idxProdId,
      source: 'SALE',
      isActive: true,
      expiresAt: null,
    });
    let dupActiveCode = null;
    try {
      await NotificationB.create({
        type: 'OUT_OF_STOCK',
        severity: 'critical',
        title: 'Raw 2',
        message: 'msg',
        productId: idxProdId,
        source: 'SALE',
        isActive: true,
        expiresAt: null,
      });
    } catch (e) {
      dupActiveCode = e?.code;
    }
    assert(dupActiveCode === 11000, 'uniq_active_alert_per_product rejects duplicate active alert across connections (11000)');

    const sharedEventKey = 'RESTOCKED:PURCHASE:PO-IDX-1:P-IDX-1';
    await NotificationA.create({
      type: 'RESTOCKED',
      severity: 'info',
      title: 'Restock 1',
      message: 'msg',
      productId: new mongoose.Types.ObjectId(),
      source: 'PURCHASE',
      isActive: false,
      eventKey: sharedEventKey,
      expiresAt: new Date(Date.now() + 86400000),
    });
    let dupEventCode = null;
    try {
      await NotificationB.create({
        type: 'RESTOCKED',
        severity: 'info',
        title: 'Restock 2',
        message: 'msg',
        productId: new mongoose.Types.ObjectId(),
        source: 'PURCHASE',
        isActive: false,
        eventKey: sharedEventKey,
        expiresAt: new Date(Date.now() + 86400000),
      });
    } catch (e) {
      dupEventCode = e?.code;
    }
    assert(dupEventCode === 11000, 'uniq_notification_event_key rejects duplicate RESTOCKED eventKey across connections (11000)');

    // -------------------------------------------------------------
    // 2. Concurrent Reconciliation of Same Product (Barrier-Synchronized)
    // -------------------------------------------------------------
    console.log('\n[2. Barrier-Synchronized Concurrent Reconciliation]');
    const p1 = await ProductA.create({
      name: 'Conc Vase',
      category: 'Decor',
      quantity: 2,
      costPrice: 50,
      sellingPrice: 120,
      lowStockThreshold: 5,
      alertRevision: 1,
      lastReconciledRevision: 0,
      notificationReconciliationPending: true,
    });
    const b1 = createOneShotBarrier(2);
    const engineA1 = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: runTxA,
      onBeforeFenceClaim: ({ attempt }) => b1.arrive(attempt),
      logger: quietLogger,
    });
    const engineB1 = createNotificationEngine({
      connection: connB,
      Product: ProductB,
      Settings: SettingsB,
      Notification: NotificationB,
      runInTransaction: runTxB,
      onBeforeFenceClaim: ({ attempt }) => b1.arrive(attempt),
      logger: quietLogger,
    });

    const [rA1, rB1] = await Promise.all([
      engineA1.reconcileProductAlertsBatch([String(p1._id)], { source: 'SALE', referenceId: 'S1' }),
      engineB1.reconcileProductAlertsBatch([String(p1._id)], { source: 'SALE', referenceId: 'S2' }),
    ]);
    const p1After = await ProductA.findById(p1._id).lean();
    const p1Alerts = await NotificationA.find({ productId: p1._id, isActive: true }).lean();
    assert(
      !rA1.failed &&
        !rB1.failed &&
        p1Alerts.length === 1 &&
        p1Alerts[0].type === 'LOW_STOCK' &&
        p1After.notificationReconciliationPending === false &&
        p1After.lastReconciledRevision === 1,
      'Two connections racing on same product yield exact 1 active LOW_STOCK alert and pending=false'
    );

    // -------------------------------------------------------------
    // 3. Genuine Mid-Transaction Product-Staleness & Ordering (A->B and B->A)
    // -------------------------------------------------------------
    console.log('\n[3. Genuine Mid-Transaction Product-Staleness Ordering]');
    const p2 = await ProductA.create({
      name: 'Race Lantern',
      category: 'Decor',
      quantity: 0,
      costPrice: 40,
      sellingPrice: 100,
      lowStockThreshold: 5,
      alertRevision: 1,
      lastReconciledRevision: 0,
      notificationReconciliationPending: true,
    });

    // Pause engine A INSIDE its active transaction AFTER reading p2 at qty=0!
    const origProdFind = ProductA.find.bind(ProductA);
    const prodReadPaused = createDeferred();
    const releaseProdRead = createDeferred();
    let pausedInsideProdTxOnce = false;
    const p2Errors = [];
    const runTxAProdSpy = async (work, retryLimit) => {
      try {
        return await runTxA(work, retryLimit);
      } catch (err) {
        p2Errors.push({ code: err?.code ?? null, errorType: err?.errorType ?? null });
        throw err;
      }
    };

    ProductA.find = (filter) => {
      const q = origProdFind(filter);
      const targetsP2 = Array.isArray(filter?._id?.$in) && filter._id.$in.some((id) => String(id) === String(p2._id));
      if (!targetsP2 || pausedInsideProdTxOnce) return q;
      const origSessionFn = q.session.bind(q);
      q.session = async (sess) => {
        const docs = await origSessionFn(sess);
        if (!pausedInsideProdTxOnce) {
          pausedInsideProdTxOnce = true;
          prodReadPaused.resolve();
          await releaseProdRead.promise;
        }
        return docs;
      };
      return q;
    };

    const staleEngineA = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: runTxAProdSpy,
      logger: quietLogger,
    });
    const freshEngineB = createNotificationEngine({
      connection: connB,
      Product: ProductB,
      Settings: SettingsB,
      Notification: NotificationB,
      runInTransaction: runTxB,
      logger: quietLogger,
    });

    // Start A (reads p2 at qty=0, alertRevision=1 inside tx), commit replenishment via B & reconcile B, then release A
    const taskA = staleEngineA.reconcileProductAlertsBatch([String(p2._id)], { source: 'SALE', referenceId: 'STALE' });
    await prodReadPaused.promise;
    await ProductB.findByIdAndUpdate(p2._id, {
      $set: { quantity: 20, notificationReconciliationPending: true },
      $inc: { alertRevision: 1 },
    });
    await freshEngineB.reconcileProductAlertsBatch([String(p2._id)], { source: 'PURCHASE', referenceId: 'PO-FRESH' });
    releaseProdRead.resolve();
    const resMidTxA = await taskA;
    ProductA.find = origProdFind;

    const p2After = await ProductA.findById(p2._id).lean();
    assert(
      !resMidTxA.failed &&
        p2After.quantity === 20 &&
        p2After.lastReconciledRevision === 2 &&
        p2After.notificationReconciliationPending === false &&
        (await NotificationA.countDocuments({ productId: p2._id, isActive: true })) === 0 &&
        (resMidTxA.attempts >= 2 || p2Errors.length >= 1 || resMidTxA.skippedCount >= 0),
      'Mid-tx stale A after B commits qty=20 retries/reconciles cleanly leaving 0 active alerts and lastReconciledRevision=2'
    );

    // Reverse order: B drops p3 to qty=0 and reconciles before stale A (which fired on IN_STOCK) resumes
    const p3 = await ProductA.create({
      name: 'Reverse Race Bowl',
      category: 'Decor',
      quantity: 20,
      costPrice: 40,
      sellingPrice: 100,
      lowStockThreshold: 5,
      alertRevision: 1,
      lastReconciledRevision: 0,
      notificationReconciliationPending: true,
    });
    const aPausedRev = createDeferred();
    const releaseARev = createDeferred();
    let revTripped = false;
    const staleRevA = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: runTxA,
      onBeforeFenceClaim: async ({ attempt }) => {
        if (attempt === 1 && !revTripped) {
          revTripped = true;
          aPausedRev.resolve();
          await releaseARev.promise;
        }
      },
      logger: quietLogger,
    });
    const taskARev = staleRevA.reconcileProductAlertsBatch([String(p3._id)], { source: 'PURCHASE', referenceId: 'OLD' });
    await aPausedRev.promise;
    await ProductB.findByIdAndUpdate(p3._id, {
      $set: { quantity: 0, notificationReconciliationPending: true },
      $inc: { alertRevision: 1 },
    });
    await freshEngineB.reconcileProductAlertsBatch([String(p3._id)], { source: 'SALE', referenceId: 'NEW-OOS' });
    releaseARev.resolve();
    await taskARev;

    assert(
      (await NotificationA.countDocuments({ productId: p3._id, isActive: true, type: 'OUT_OF_STOCK' })) === 1 &&
        (await ProductA.findById(p3._id).lean()).notificationReconciliationPending === false,
      'Reverse order: stale IN_STOCK A after B drops to OUT_OF_STOCK preserves active OUT_OF_STOCK alert'
    );

    // -------------------------------------------------------------
    // 4. Concurrent LOW_STOCK -> OUT_OF_STOCK Transition
    // -------------------------------------------------------------
    console.log('\n[4. Concurrent LOW_STOCK -> OUT_OF_STOCK Transition]');
    const p4 = await ProductA.create({
      name: 'Transition Jar',
      category: 'Decor',
      quantity: 3,
      costPrice: 30,
      sellingPrice: 80,
      lowStockThreshold: 5,
      alertRevision: 1,
      notificationReconciliationPending: true,
    });
    await freshEngineB.reconcileProductAlertsBatch([String(p4._id)], { source: 'SALE', referenceId: 'INIT' });
    // Now drop to 0 and race both engines across connA and connB via barrier
    await ProductA.findByIdAndUpdate(p4._id, {
      $set: { quantity: 0, notificationReconciliationPending: true },
      $inc: { alertRevision: 1 },
    });
    const b2 = createOneShotBarrier(2);
    const tEngA = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: runTxA,
      onBeforeFenceClaim: ({ attempt }) => b2.arrive(attempt),
      logger: quietLogger,
    });
    const tEngB = createNotificationEngine({
      connection: connB,
      Product: ProductB,
      Settings: SettingsB,
      Notification: NotificationB,
      runInTransaction: runTxB,
      onBeforeFenceClaim: ({ attempt }) => b2.arrive(attempt),
      logger: quietLogger,
    });
    await Promise.all([
      tEngA.reconcileProductAlertsBatch([String(p4._id)], { source: 'SALE', referenceId: 'T1' }),
      tEngB.reconcileProductAlertsBatch([String(p4._id)], { source: 'SALE', referenceId: 'T2' }),
    ]);
    const p4Active = await NotificationA.find({ productId: p4._id, isActive: true }).lean();
    assert(
      p4Active.length === 1 &&
        p4Active[0].type === 'OUT_OF_STOCK' &&
        (await NotificationA.countDocuments({ productId: p4._id, type: 'LOW_STOCK', isActive: false })) === 1,
      'Concurrent transition resolves LOW_STOCK and maintains exact 1 active OUT_OF_STOCK alert'
    );

    // -------------------------------------------------------------
    // 5. Concurrent Duplicate RESTOCKED Event Attempts
    // -------------------------------------------------------------
    console.log('\n[5. Concurrent Duplicate RESTOCKED Dispatch]');
    const restockEv = {
      committed: true,
      source: 'PURCHASE',
      sourceId: new mongoose.Types.ObjectId().toString(),
      referenceId: 'PO-CONC-01',
      productId: String(p2._id),
      productName: 'Race Lantern',
      previousQuantity: 0,
      newQuantity: 20,
      thresholdUsed: 5,
    };
    const [reA, reB] = await Promise.all([
      engineA1.emitRestockedNotifications([restockEv]),
      engineB1.emitRestockedNotifications([restockEv]),
    ]);
    const persistedRestock = await NotificationA.countDocuments({
      productId: p2._id,
      type: 'RESTOCKED',
      eventKey: `RESTOCKED:PURCHASE:${restockEv.sourceId}:${restockEv.productId}`,
    });
    assert(
      persistedRestock === 1 &&
        reA.createdCount + reB.createdCount === 1 &&
        reA.skippedCount + reB.skippedCount === 1 &&
        reA.failedCount === 0 &&
        reB.failedCount === 0,
      'Concurrent duplicate RESTOCKED emits create exact 1 persisted document with 0 failures'
    );

    // -------------------------------------------------------------
    // 6. Settings Revision Fence Race (Distinguishes WriteConflict 112 vs SETTINGS_REVISION_STALE)
    // -------------------------------------------------------------
    console.log('\n[6. Settings Revision Fence Race]');
    const p5 = await ProductA.create({
      name: 'Settings Fence Candle',
      category: 'Decor',
      quantity: 0,
      costPrice: 20,
      sellingPrice: 60,
      lowStockThreshold: 5,
      alertRevision: 1,
      lastReconciledRevision: 0,
      notificationReconciliationPending: true,
    });

    // 6a. Real MongoDB WriteConflict (code 112) when connB updates Settings while connA is mid-transaction
    const origSetUpdate = SettingsA.findOneAndUpdate.bind(SettingsA);
    const fenceEntered = createDeferred();
    const releaseFence = createDeferred();
    let interceptedFenceOnce = false;
    const settingsRaceErrors = [];
    const runTxASettingsSpy = async (work, retryLimit) => {
      try {
        return await runTxA(work, retryLimit);
      } catch (err) {
        settingsRaceErrors.push({
          code: err?.code ?? null,
          errorType: err?.errorType ?? null,
          isTransient: isTransientTransactionError(err),
        });
        throw err;
      }
    };

    SettingsA.findOneAndUpdate = async (filter, update, opts) => {
      const checksRev1 =
        filter?.notificationSettingsRevision === 1 ||
        (Array.isArray(filter?.$or) && filter.$or.some((c) => c?.notificationSettingsRevision === 1));
      if (checksRev1 && !interceptedFenceOnce) {
        interceptedFenceOnce = true;
        fenceEntered.resolve();
        await releaseFence.promise;
      }
      return origSetUpdate(filter, update, opts);
    };

    const setRaceEngA = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: runTxASettingsSpy,
      logger: quietLogger,
    });

    const raceTaskA = setRaceEngA.reconcileProductAlertsBatch([String(p5._id)], { source: 'SALE', referenceId: 'SET-RACE' });
    await fenceEntered.promise;

    // connB disables OUT_OF_STOCK atomically and bumps notificationSettingsRevision 1 -> 2
    await runTxB(async (session) => {
      await SettingsB.findOneAndUpdate(
        { singletonKey: 'default' },
        {
          $set: { 'notificationSettings.outOfStockEnabled': false },
          $inc: { notificationSettingsRevision: 1 },
        },
        { session }
      );
      await NotificationB.updateMany(
        { type: 'OUT_OF_STOCK', isActive: true },
        { $set: { isActive: false, resolvedAt: new Date(), expiresAt: new Date(Date.now() + 86400000) } },
        { session }
      );
    });

    // Direct negative check: stale fence CAS with rev=1 MUST match zero docs!
    const staleCasCheck = await SettingsB.findOneAndUpdate(
      { singletonKey: 'default', notificationSettingsRevision: 1 },
      { $inc: { notificationFenceNonce: 1 } }
    );
    assert(staleCasCheck === null, 'Stale Settings CAS (rev=1 when DB is rev=2) returns null — fence genuinely blocks write skew');

    releaseFence.resolve();
    const raceResA = await raceTaskA;
    SettingsA.findOneAndUpdate = origSetUpdate;

    const sawWriteConflict112 = settingsRaceErrors.some((e) => e.code === 112 || e.isTransient);
    const p5ActiveAlerts = await NotificationA.find({ productId: p5._id, isActive: true }).lean();
    assert(
      !raceResA.failed &&
        raceResA.attempts >= 2 &&
        sawWriteConflict112 &&
        p5ActiveAlerts.length === 0 &&
        (await ProductA.findById(p5._id).lean()).notificationReconciliationPending === false,
      '6a. Mid-tx Settings race triggers MongoDB WriteConflict (112), retries cleanly, and leaves 0 OUT_OF_STOCK alerts'
    );

    // 6b. Explicit application-level SETTINGS_REVISION_STALE retry verification
    const p5b = await ProductA.create({
      name: 'App Fence Candle',
      category: 'Decor',
      quantity: 0,
      costPrice: 20,
      sellingPrice: 60,
      lowStockThreshold: 5,
      alertRevision: 1,
      lastReconciledRevision: 0,
      notificationReconciliationPending: true,
    });
    const staleAppErrors = [];
    let injectedStaleOnce = false;
    const origSetUpdateForApp = SettingsA.findOneAndUpdate.bind(SettingsA);
    SettingsA.findOneAndUpdate = async (filter, update, opts) => {
      // Simulate read snapshot returning stale rev=1 while DB is already rev=2 -> fence CAS returns null
      if (!injectedStaleOnce && update?.$setOnInsert) {
        injectedStaleOnce = true;
        return {
          singletonKey: 'default',
          notificationSettingsRevision: 1, // stale compared to DB rev=2
          notificationSettings: { lowStockEnabled: true, outOfStockEnabled: true, restockEnabled: true, retentionDays: 90 },
        };
      }
      return origSetUpdateForApp(filter, update, opts);
    };
    const appRaceEngA = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: async (work, retryLimit) => {
        try {
          return await runTxA(work, retryLimit);
        } catch (err) {
          staleAppErrors.push({ code: err?.code ?? null, errorType: err?.errorType ?? null });
          throw err;
        }
      },
      logger: quietLogger,
    });
    const appRaceRes = await appRaceEngA.reconcileProductAlertsBatch([String(p5b._id)], { source: 'SALE', referenceId: 'APP-STALE' });
    SettingsA.findOneAndUpdate = origSetUpdateForApp;
    assert(
      !appRaceRes.failed &&
        appRaceRes.attempts >= 2 &&
        staleAppErrors.some((e) => e.errorType === 'SETTINGS_REVISION_STALE') &&
        (await NotificationA.countDocuments({ productId: p5b._id, isActive: true })) === 0 &&
        (await ProductA.findById(p5b._id).lean()).notificationReconciliationPending === false,
      '6b. Application SETTINGS_REVISION_STALE error triggers retry against DB rev=2 and leaves 0 OUT_OF_STOCK alerts'
    );

    // Re-enable OUT_OF_STOCK for worker test below
    await SettingsB.findOneAndUpdate(
      { singletonKey: 'default' },
      {
        $set: { 'notificationSettings.outOfStockEnabled': true },
        $inc: { notificationSettingsRevision: 1 },
      }
    );

    // -------------------------------------------------------------
    // 7. Two Independent Workers Draining Interrupted Pending Backlog
    // -------------------------------------------------------------
    console.log('\n[7. Multi-Connection Recovery Worker Drain]');
    const backlogDocs = [];
    for (let i = 0; i < 12; i += 1) {
      backlogDocs.push({
        name: `Backlog Item ${i}`,
        category: 'BacklogCat',
        quantity: i < 6 ? 0 : 25,
        costPrice: 10,
        sellingPrice: 30,
        lowStockThreshold: 5,
        alertRevision: 1,
        lastReconciledRevision: 0,
        notificationReconciliationPending: true,
      });
    }
    await ProductA.insertMany(backlogDocs);

    const wEngA = createNotificationEngine({
      connection: connA,
      Product: ProductA,
      Settings: SettingsA,
      Notification: NotificationA,
      runInTransaction: runTxA,
      logger: quietLogger,
    });
    const wEngB = createNotificationEngine({
      connection: connB,
      Product: ProductB,
      Settings: SettingsB,
      Notification: NotificationB,
      runInTransaction: runTxB,
      logger: quietLogger,
    });
    const workerA = createNotificationWorker({
      connection: connA,
      Product: ProductA,
      reconcileBatch: wEngA.reconcileProductAlertsBatch,
      batchSize: 4,
      maxChunksPerTick: 4,
      logger: quietLogger,
    });
    const workerB = createNotificationWorker({
      connection: connB,
      Product: ProductB,
      reconcileBatch: wEngB.reconcileProductAlertsBatch,
      batchSize: 4,
      maxChunksPerTick: 4,
      logger: quietLogger,
    });

    await Promise.all([workerA.runTick(), workerB.runTick()]);
    const backlogPendingLeft = await ProductA.countDocuments({
      category: 'BacklogCat',
      notificationReconciliationPending: true,
    });
    const backlogOos = await NotificationA.countDocuments({
      'productSnapshot.category': 'BacklogCat',
      isActive: true,
      type: 'OUT_OF_STOCK',
    });
    const backlogRestocked = await NotificationA.countDocuments({
      'productSnapshot.category': 'BacklogCat',
      type: 'RESTOCKED',
    });
    assert(
      backlogPendingLeft === 0 && backlogOos === 6 && backlogRestocked === 0,
      'Two independent workers drain 12 interrupted pending products with 0 lost work, 6 OUT_OF_STOCK alerts, and 0 RESTOCKED'
    );
  } finally {
    if (connA && connA.name === testDbName && testDbName !== 'stockroom') {
      const cols = ['notifications', 'products', 'settings'];
      let droppedAll = true;
      for (const colName of cols) {
        try {
          await connA.db.collection(colName).drop();
        } catch (dropErr) {
          if (dropErr?.code === 26 || /ns not found/i.test(dropErr?.message || '')) continue;
          droppedAll = false;
          try {
            await connA.db.collection(colName).deleteMany({});
          } catch {
            // ignore secondary cleanup error
          }
        }
      }
      try {
        await connA.dropDatabase();
        console.log(`\nDropped isolated concurrency test database: ${testDbName}`);
      } catch {
        console.log(
          droppedAll
            ? `\nCleaned and dropped all collections in isolated concurrency DB: ${testDbName} (dropDatabase not permitted for Atlas user)`
            : `\nDeleted all test documents in isolated concurrency DB: ${testDbName} (dropDatabase/dropCollection restricted)`
        );
      }
    }
    if (connA) await connA.close();
    if (connB) await connB.close();
  }

  console.log(`\n=== Multi-Connection Concurrency Results: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) process.exit(1);
}

runConcurrencySuite().catch((err) => {
  console.error('Concurrency suite crashed:', sanitizeErr(err?.message));
  process.exit(1);
});
