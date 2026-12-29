const path = require('path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Real MongoDB Atlas replica-set integration suite (Phase 21 Stage 4 — Part B).
// Strictly uses a fresh isolated temporary database and NEVER touches production "stockroom".
process.env.NODE_ENV = 'test';

const {
  Notification,
  Product,
  Settings,
  Category,
  StockTransaction,
  Sale,
  Purchase,
  Supplier,
  Counter,
} = require('../models');
const stockController = require('../controllers/stockController');
const saleController = require('../controllers/saleController');
const purchaseController = require('../controllers/purchaseController');
const productController = require('../controllers/productController');
const categoryController = require('../controllers/categoryController');
const notificationController = require('../controllers/notificationController');
const notifications = require('../utils/notifications');
const { createNotificationWorker } = require('../utils/notificationWorker');

const sanitizeErr = (msg) =>
  String(msg || '')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_URI]')
    .slice(0, 300);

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

const planUsesIndex = (plan, expectedIndexName) => {
  if (!plan || typeof plan !== 'object') return false;
  if (plan.stage === 'IXSCAN' && plan.indexName === expectedIndexName) return true;
  if (plan.inputStage && planUsesIndex(plan.inputStage, expectedIndexName)) return true;
  if (Array.isArray(plan.inputStages) && plan.inputStages.some((s) => planUsesIndex(s, expectedIndexName))) return true;
  if (plan.queryPlanner?.winningPlan && planUsesIndex(plan.queryPlanner.winningPlan, expectedIndexName)) return true;
  return false;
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

async function runIntegrationSuite() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is missing in server/.env');
    process.exit(1);
  }

  const suffix = Date.now().toString(36);
  const testDbName = `sr_ni_${suffix}`;
  if (!testDbName.startsWith('sr_ni_') || testDbName === 'stockroom' || testDbName.length > 38) {
    throw new Error('Refusing to run against non-isolated or invalid database name.');
  }

  console.log(`=== Phase 21 Stage 4 — Real MongoDB Integration Suite (db: ${testDbName}) ===\n`);

  const authUser = { _id: new mongoose.Types.ObjectId(), username: 'QA Owner', email: 'qa@example.invalid' };
  let connected = false;

  try {
    await mongoose.connect(process.env.MONGO_URI, {
      dbName: testDbName,
      serverSelectionTimeoutMS: 15000,
    });
    connected = true;

    if (mongoose.connection.name !== testDbName || mongoose.connection.name === 'stockroom') {
      throw new Error(`Safety abort: connected to unexpected DB "${mongoose.connection.name}"`);
    }

    // Build all required indexes on the isolated fresh database
    await Promise.all([
      Notification.createIndexes(),
      Product.createIndexes(),
      Settings.createIndexes(),
      Category.createIndexes(),
      StockTransaction.createIndexes(),
      Sale.createIndexes(),
      Purchase.createIndexes(),
      Supplier.createIndexes(),
      Counter.createIndexes(),
    ]);

    // Seed baseline category & settings
    await Settings.create({
      singletonKey: 'default',
      shopName: 'QA Decor',
      currency: 'INR',
      notificationSettingsRevision: 0,
      notificationFenceNonce: 0,
      notificationSettings: {
        lowStockEnabled: true,
        outOfStockEnabled: true,
        restockEnabled: true,
        retentionDays: 90,
      },
    });
    const baseCategory = await Category.create({ name: 'Home Décor', description: 'QA base category' });

    // -------------------------------------------------------------
    // 1. Real Index Verification
    // -------------------------------------------------------------
    console.log('[1. Real MongoDB Indexes]');
    const notifIndexes = await Notification.collection.indexes();
    const prodIndexes = await Product.collection.indexes();
    assert(
      notifIndexes.some((i) => i.name === 'uniq_active_alert_per_product' && i.unique === true),
      'Notification index uniq_active_alert_per_product exists (unique)'
    );
    assert(
      notifIndexes.some((i) => i.name === 'uniq_notification_event_key' && i.unique === true),
      'Notification index uniq_notification_event_key exists (unique)'
    );
    assert(
      notifIndexes.some((i) => i.name === 'ttl_notif_expires_at' && i.expireAfterSeconds === 0),
      'Notification TTL index ttl_notif_expires_at exists (expireAfterSeconds=0)'
    );
    assert(
      prodIndexes.some(
        (i) =>
          i.name === 'idx_products_notif_pending' &&
          i.key?.notificationReconciliationPending === 1 &&
          i.key?._id === 1 &&
          i.partialFilterExpression?.notificationReconciliationPending === true
      ),
      'Product compound partial index idx_products_notif_pending exists'
    );

    // -------------------------------------------------------------
    // 2. Product Create + Stock Adjustment Lifecycle
    // -------------------------------------------------------------
    console.log('\n[2. Stock Adjustments & Notification Reconciliation]');
    const createRes = createMockRes();
    await productController.createProduct(
      {
        user: authUser,
        body: {
          name: 'Brass Diya',
          category: baseCategory.name,
          sku: 'DIYA-INT-01',
          quantity: 10,
          costPrice: 100,
          sellingPrice: 250,
          lowStockThreshold: 5,
        },
      },
      createRes,
      () => {}
    );
    const p1Id = createRes.responseData?.data?.id;
    let p1 = await Product.findById(p1Id).lean();
    assert(
      createRes.statusCode === 201 &&
        p1.alertRevision === 1 &&
        p1.notificationReconciliationPending === false &&
        (await Notification.countDocuments({ productId: p1._id })) === 0,
      'Create healthy product (qty=10, thresh=5): alertRevision=1, pending cleared, 0 notifications'
    );

    // REMOVE 6 -> qty=4 (LOW_STOCK)
    const rem1 = createMockRes();
    await stockController.adjustStock(
      { params: { id: p1Id }, user: authUser, body: { action: 'REMOVE', amount: 6, reason: 'Damaged goods' } },
      rem1,
      () => {}
    );
    p1 = await Product.findById(p1Id).lean();
    let activeP1 = await Notification.find({ productId: p1._id, isActive: true }).lean();
    assert(
      rem1.statusCode === 200 &&
        p1.quantity === 4 &&
        p1.alertRevision === 2 &&
        p1.notificationReconciliationPending === false &&
        activeP1.length === 1 &&
        activeP1[0].type === 'LOW_STOCK' &&
        activeP1[0].expiresAt === null,
      'REMOVE 10->4 creates active LOW_STOCK alert with expiresAt=null'
    );

    // REMOVE 4 -> qty=0 (OUT_OF_STOCK replaces LOW_STOCK)
    const rem2 = createMockRes();
    await stockController.adjustStock(
      { params: { id: p1Id }, user: authUser, body: { action: 'REMOVE', amount: 4, reason: 'Damaged goods' } },
      rem2,
      () => {}
    );
    activeP1 = await Notification.find({ productId: p1._id, isActive: true }).lean();
    const resolvedLow = await Notification.findOne({ productId: p1._id, type: 'LOW_STOCK' }).lean();
    assert(
      rem2.statusCode === 200 &&
        activeP1.length === 1 &&
        activeP1[0].type === 'OUT_OF_STOCK' &&
        activeP1[0].expiresAt === null &&
        resolvedLow.isActive === false &&
        resolvedLow.resolvedAt instanceof Date &&
        resolvedLow.expiresAt instanceof Date,
      'REMOVE 4->0 resolves LOW_STOCK (with expiresAt) and creates active OUT_OF_STOCK (expiresAt=null)'
    );

    // ADD 10 -> qty=10 (resolves OUT_OF_STOCK + creates 1 RESTOCKED)
    const add1 = createMockRes();
    await stockController.adjustStock(
      { params: { id: p1Id }, user: authUser, body: { action: 'ADD', amount: 10, reason: 'Purchase / New stock' } },
      add1,
      () => {}
    );
    activeP1 = await Notification.find({ productId: p1._id, isActive: true }).lean();
    const restockP1 = await Notification.find({ productId: p1._id, type: 'RESTOCKED' }).lean();
    assert(
      add1.statusCode === 200 &&
        activeP1.length === 0 &&
        restockP1.length === 1 &&
        restockP1[0].isActive === false &&
        restockP1[0].expiresAt instanceof Date &&
        restockP1[0].productSnapshot.previousQuantity === 0 &&
        restockP1[0].productSnapshot.quantity === 10 &&
        restockP1[0].source === 'STOCK_ADJUSTMENT',
      'ADD 0->10 resolves OUT_OF_STOCK and emits 1 RESTOCKED notice with expiresAt and committed snapshot'
    );

    // SET 10->3 (decrease -> LOW_STOCK, no RESTOCKED)
    const setDown = createMockRes();
    await stockController.adjustStock(
      { params: { id: p1Id }, user: authUser, body: { action: 'SET', amount: 3, reason: 'Stock correction' } },
      setDown,
      () => {}
    );
    assert(
      setDown.statusCode === 200 &&
        (await Notification.countDocuments({ productId: p1._id, type: 'LOW_STOCK', isActive: true })) === 1 &&
        (await Notification.countDocuments({ productId: p1._id, type: 'RESTOCKED' })) === 1,
      'SET 10->3 creates LOW_STOCK and does NOT emit RESTOCKED'
    );

    // SET 3->12 (increase -> resolves LOW_STOCK, emits 2nd RESTOCKED)
    const setUp = createMockRes();
    await stockController.adjustStock(
      { params: { id: p1Id }, user: authUser, body: { action: 'SET', amount: 12, reason: 'Stock correction' } },
      setUp,
      () => {}
    );
    assert(
      setUp.statusCode === 200 &&
        (await Notification.countDocuments({ productId: p1._id, isActive: true })) === 0 &&
        (await Notification.countDocuments({ productId: p1._id, type: 'RESTOCKED' })) === 2,
      'SET 3->12 resolves LOW_STOCK and emits RESTOCKED for positive crossing'
    );

    // SET 12->12 (no-op -> 400, revision unchanged)
    const revBeforeNoop = (await Product.findById(p1Id).lean()).alertRevision;
    const setNoop = createMockRes();
    await stockController.adjustStock(
      { params: { id: p1Id }, user: authUser, body: { action: 'SET', amount: 12, reason: 'Stock correction' } },
      setNoop,
      () => {}
    );
    assert(
      setNoop.statusCode === 400 &&
        (await Product.findById(p1Id).lean()).alertRevision === revBeforeNoop,
      'SET no-op returns 400 and does NOT bump alertRevision'
    );

    // -------------------------------------------------------------
    // 3. Sale Deduction & Low/Out-of-Stock Transitions
    // -------------------------------------------------------------
    console.log('\n[3. Sale Deduction & Alerts]');
    const pSaleRes = createMockRes();
    await productController.createProduct(
      {
        user: authUser,
        body: {
          name: 'Clay Lantern',
          category: baseCategory.name,
          sku: 'LNT-INT-01',
          quantity: 8,
          costPrice: 50,
          sellingPrice: 150,
          lowStockThreshold: 5,
        },
      },
      pSaleRes,
      () => {}
    );
    const pSaleId = pSaleRes.responseData.data.id;

    const sale1Res = createMockRes();
    await saleController.createSale(
      { user: authUser, body: { items: [{ productId: pSaleId, quantity: 4 }], paymentMethod: 'CASH' } },
      sale1Res,
      () => {}
    );
    const sale2Res = createMockRes();
    await saleController.createSale(
      { user: authUser, body: { items: [{ productId: pSaleId, quantity: 4 }], paymentMethod: 'UPI' } },
      sale2Res,
      () => {}
    );
    const saleAlerts = await Notification.find({ productId: pSaleId }).lean();
    assert(
      sale1Res.statusCode === 201 &&
        sale2Res.statusCode === 201 &&
        saleAlerts.filter((a) => a.isActive && a.type === 'OUT_OF_STOCK' && a.source === 'SALE').length === 1 &&
        saleAlerts.filter((a) => !a.isActive && a.type === 'LOW_STOCK').length === 1 &&
        saleAlerts.filter((a) => a.type === 'RESTOCKED').length === 0,
      'Sales 8->4->0 transition LOW_STOCK -> OUT_OF_STOCK and emit ZERO RESTOCKED'
    );

    // -------------------------------------------------------------
    // 4. Purchase Receipt & RESTOCKED Idempotency
    // -------------------------------------------------------------
    console.log('\n[4. Purchase Receipt & RESTOCKED Creation]');
    const supplier = await Supplier.create({ name: 'QA Jaipur Crafts', contactPerson: 'Ria' });
    const draftRes = createMockRes();
    await purchaseController.createPurchase(
      {
        user: authUser,
        body: {
          supplierId: String(supplier._id),
          items: [{ productId: pSaleId, quantity: 10, unitCost: 80 }],
        },
      },
      draftRes,
      () => {}
    );
    const poId = draftRes.responseData.data.id;
    assert(
      draftRes.statusCode === 201 &&
        (await Notification.countDocuments({ productId: pSaleId, type: 'RESTOCKED' })) === 0 &&
        (await Product.findById(pSaleId).lean()).quantity === 0,
      'DRAFT purchase does not alter stock or create RESTOCKED'
    );

    const rcvRes = createMockRes();
    await purchaseController.receivePurchase(
      { user: authUser, params: { id: poId }, body: { receiveRequestId: 'int-po-rcv-1' } },
      rcvRes,
      () => {}
    );
    const rcvDupRes = createMockRes();
    await purchaseController.receivePurchase(
      { user: authUser, params: { id: poId }, body: { receiveRequestId: 'int-po-rcv-2' } },
      rcvDupRes,
      () => {}
    );
    const saleProdAfterPo = await Product.findById(pSaleId).lean();
    const poRestock = await Notification.find({ productId: pSaleId, type: 'RESTOCKED' }).lean();
    // Re-emit identical event directly -> unique eventKey skips cleanly
    const dupEmit = await notifications.emitRestockedNotifications([
      {
        committed: true,
        source: 'PURCHASE',
        sourceId: poId,
        referenceId: rcvRes.responseData.data.purchaseNumber,
        productId: pSaleId,
        productName: 'Clay Lantern',
        previousQuantity: 0,
        newQuantity: 10,
        thresholdUsed: 5,
      },
    ]);
    assert(
      rcvRes.statusCode === 200 &&
        rcvDupRes.statusCode === 409 &&
        saleProdAfterPo.quantity === 10 &&
        saleProdAfterPo.costPrice === 80 &&
        (await Notification.countDocuments({ productId: pSaleId, isActive: true })) === 0 &&
        poRestock.length === 1 &&
        poRestock[0].source === 'PURCHASE' &&
        poRestock[0].expiresAt instanceof Date &&
        dupEmit.createdCount === 0 &&
        dupEmit.skippedCount === 1,
      'Purchase receive resolves OUT_OF_STOCK, emits exactly 1 idempotent RESTOCKED, duplicate receive blocked (409)'
    );

    // -------------------------------------------------------------
    // 5. Product Threshold/Name/Category Changes vs Unrelated + Archive/Restore
    // -------------------------------------------------------------
    console.log('\n[5. Product Edits, Archive & Restore]');
    const pEditRes = createMockRes();
    await productController.createProduct(
      {
        user: authUser,
        body: {
          name: 'Orig Vase',
          category: baseCategory.name,
          quantity: 2,
          costPrice: 100,
          sellingPrice: 200,
          lowStockThreshold: 5,
        },
      },
      pEditRes,
      () => {}
    );
    const pEditId = pEditRes.responseData.data.id;
    const origAlert = await Notification.findOne({ productId: pEditId, isActive: true }).lean();
    const markRes = createMockRes();
    await notificationController.markAsRead(
      { user: authUser, params: { id: String(origAlert._id) } },
      markRes,
      () => {}
    );

    const revBeforeUnrel = (await Product.findById(pEditId).lean()).alertRevision;
    await productController.updateProduct(
      { params: { id: pEditId }, body: { sellingPrice: 299, description: 'Polished brass' } },
      createMockRes(),
      () => {}
    );
    const revAfterUnrel = (await Product.findById(pEditId).lean()).alertRevision;

    await productController.updateProduct(
      { params: { id: pEditId }, body: { name: 'Renamed Vase', lowStockThreshold: 7 } },
      createMockRes(),
      () => {}
    );
    const updatedAlert = await Notification.findOne({ productId: pEditId, isActive: true }).lean();
    assert(
      revAfterUnrel === revBeforeUnrel &&
        (await Product.findById(pEditId).lean()).alertRevision === revBeforeUnrel + 1 &&
        updatedAlert.productSnapshot.name === 'Renamed Vase' &&
        updatedAlert.productSnapshot.lowStockThreshold === 7 &&
        updatedAlert.isRead === true,
      'Unrelated edit skips revision bump; relevant rename+threshold updates snapshot in place preserving isRead=true'
    );

    // Archive -> alert resolved
    await productController.deleteProduct({ params: { id: pEditId } }, createMockRes(), () => {});
    assert(
      (await Notification.countDocuments({ productId: pEditId, isActive: true })) === 0 &&
        (await Notification.countDocuments({ productId: pEditId, type: 'LOW_STOCK', isActive: false })) === 1,
      'Archive resolves active LOW_STOCK alert cleanly'
    );

    // Restore -> alert recreated, ZERO RESTOCKED
    await productController.restoreProduct({ params: { id: pEditId } }, createMockRes(), () => {});
    assert(
      (await Notification.countDocuments({ productId: pEditId, isActive: true, type: 'LOW_STOCK' })) === 1 &&
        (await Notification.countDocuments({ productId: pEditId, type: 'RESTOCKED' })) === 0,
      'Restore recreates active LOW_STOCK alert and emits ZERO RESTOCKED'
    );

    // -------------------------------------------------------------
    // 6. Category Rename Affecting > 250 Products (265 products) + IXSCAN
    // -------------------------------------------------------------
    console.log('\n[6. Category Rename > 250 Products & Recovery Worker]');
    const bulkCat = await Category.create({ name: 'Bulk Old', description: 'Large category' });
    const bulkDocs = [];
    for (let i = 0; i < 265; i += 1) {
      // Make last 10 and first 10 low-stock so we verify tail beyond 250 gets reconciled by worker!
      const isLow = i < 10 || i >= 255;
      bulkDocs.push({
        name: `Bulk Item ${String(i).padStart(3, '0')}`,
        category: bulkCat.name,
        quantity: isLow ? 2 : 30,
        costPrice: 10,
        sellingPrice: 25,
        lowStockThreshold: 5,
        isArchived: false,
        alertRevision: 0,
        lastReconciledRevision: 0,
        lastReconciledSettingsRevision: 0,
        notificationReconciliationPending: false,
      });
    }
    await Product.insertMany(bulkDocs);

    const renameRes = createMockRes();
    await categoryController.updateCategory(
      { params: { id: String(bulkCat._id) }, body: { name: 'Bulk New' } },
      renameRes,
      () => {}
    );
    const totalRenamed = await Product.countDocuments({ category: 'Bulk New', alertRevision: 1 });
    const remainingPending = await Product.countDocuments({ category: 'Bulk New', notificationReconciliationPending: true });
    const first250Cleared = await Product.countDocuments({ category: 'Bulk New', notificationReconciliationPending: false });

    // Verify real Atlas execution plan uses IXSCAN on idx_products_notif_pending!
    const explain = await Product.find({ notificationReconciliationPending: true }, { _id: 1 })
      .sort({ _id: 1 })
      .limit(25)
      .explain('executionStats');
    const usesPendingIdx = planUsesIndex(explain, 'idx_products_notif_pending');

    assert(
      renameRes.statusCode === 200 &&
        totalRenamed === 265 &&
        first250Cleared === 250 &&
        remainingPending === 15,
      'Category rename marks all 265 products pending, reconciles first 250 inline, leaves 15 pending for worker'
    );
    assert(usesPendingIdx, 'Worker query uses IXSCAN on idx_products_notif_pending');

    // Run recovery worker to drain remaining 15
    const worker = createNotificationWorker({
      connection: mongoose.connection,
      Product,
      reconcileBatch: notifications.reconcileProductAlertsBatch,
      batchSize: 10,
      maxChunksPerTick: 4,
    });
    const tickRes = await worker.runTick();
    const stillPending = await Product.countDocuments({ notificationReconciliationPending: true });
    const bulkActiveLow = await Notification.countDocuments({
      'productSnapshot.category': 'Bulk New',
      isActive: true,
      type: 'LOW_STOCK',
    });
    const bulkRestocked = await Notification.countDocuments({
      'productSnapshot.category': 'Bulk New',
      type: 'RESTOCKED',
    });
    assert(
      tickRes.skipped === false &&
        stillPending === 0 &&
        bulkActiveLow === 20 &&
        bulkRestocked === 0,
      'Recovery worker drains remaining 15 pending products with 0 lost work, 20 LOW_STOCK alerts, and 0 RESTOCKED'
    );

    // -------------------------------------------------------------
    // 7. Transaction Abort & Rollback
    // -------------------------------------------------------------
    console.log('\n[7. Transaction Abort & Rollback]');
    const beforeAbortProd = await Product.findById(p1Id).lean();
    const beforeAbortNotifCount = await Notification.countDocuments({ productId: p1Id });
    const origTxCreate = StockTransaction.create;
    StockTransaction.create = async () => {
      throw new Error('Simulated ledger failure inside Atlas tx');
    };
    let abortNextErr = null;
    try {
      await stockController.adjustStock(
        { params: { id: p1Id }, user: authUser, body: { action: 'REMOVE', amount: 10, reason: 'Damaged goods' } },
        createMockRes(),
        (err) => { abortNextErr = err; }
      );
    } finally {
      StockTransaction.create = origTxCreate;
    }
    const afterAbortProd = await Product.findById(p1Id).lean();
    assert(
      Boolean(abortNextErr) &&
        afterAbortProd.quantity === beforeAbortProd.quantity &&
        afterAbortProd.alertRevision === beforeAbortProd.alertRevision &&
        afterAbortProd.notificationReconciliationPending === beforeAbortProd.notificationReconciliationPending &&
        (await Notification.countDocuments({ productId: p1Id })) === beforeAbortNotifCount,
      'Aborted transaction rolls back quantity, alertRevision, pending flag, and emits 0 notifications'
    );

    // -------------------------------------------------------------
    // 8. Notification Failure After Commit + Worker Recovery
    // -------------------------------------------------------------
    console.log('\n[8. Notification Failure After Business Commit]');
    const origSafeReconcile = notifications.safeReconcileProductAlerts;
    notifications.safeReconcileProductAlerts = async () => {
      throw new Error('Simulated post-commit notification outage');
    };
    const postFailRes = createMockRes();
    try {
      await stockController.adjustStock(
        { params: { id: p1Id }, user: authUser, body: { action: 'REMOVE', amount: 9, reason: 'Damaged goods' } },
        postFailRes,
        () => {}
      );
    } finally {
      notifications.safeReconcileProductAlerts = origSafeReconcile;
    }
    const stuckProd = await Product.findById(p1Id).lean();
    assert(
      postFailRes.statusCode === 200 &&
        stuckProd.quantity === 3 &&
        stuckProd.notificationReconciliationPending === true,
      'Post-commit notification outage leaves committed qty=3 and pending=true while returning 200'
    );
    await worker.runTick();
    const recoveredProd = await Product.findById(p1Id).lean();
    assert(
      recoveredProd.notificationReconciliationPending === false &&
        (await Notification.countDocuments({ productId: p1Id, isActive: true, type: 'LOW_STOCK' })) === 1,
      'Recovery worker reconciles previously failed post-commit product cleanly'
    );

    // -------------------------------------------------------------
    // 9. Recovery Worker NEVER Creates RESTOCKED on Healthy Stock
    // -------------------------------------------------------------
    console.log('\n[9. Recovery Worker Healthy Stock Guard]');
    const healthyProd = await Product.create({
      name: 'Healthy Lamp',
      category: baseCategory.name,
      quantity: 40,
      costPrice: 100,
      sellingPrice: 300,
      lowStockThreshold: 5,
      alertRevision: 2,
      lastReconciledRevision: 1,
      notificationReconciliationPending: true,
    });
    await Notification.create({
      type: 'LOW_STOCK',
      severity: 'warning',
      title: 'Stale Low',
      message: 'Should resolve without RESTOCKED',
      productId: healthyProd._id,
      source: 'SALE',
      isActive: true,
      expiresAt: null,
    });
    await worker.runTick();
    assert(
      (await Notification.countDocuments({ productId: healthyProd._id, isActive: true })) === 0 &&
        (await Notification.countDocuments({ productId: healthyProd._id, type: 'RESTOCKED' })) === 0 &&
        (await Product.findById(healthyProd._id).lean()).notificationReconciliationPending === false,
      'Recovery worker resolves obsolete alert on healthy product and creates ZERO RESTOCKED notifications'
    );
  } finally {
    if (connected) {
      if (mongoose.connection.name === testDbName && testDbName !== 'stockroom') {
        const models = [Notification, Product, Settings, Category, StockTransaction, Sale, Purchase, Supplier, Counter];
        let droppedAll = true;
        for (const M of models) {
          try {
            await M.collection.drop();
          } catch (dropErr) {
            if (dropErr?.code === 26 || /ns not found/i.test(dropErr?.message || '')) continue;
            droppedAll = false;
            try {
              await M.deleteMany({});
            } catch {
              // ignore secondary cleanup error
            }
          }
        }
        try {
          await mongoose.connection.dropDatabase();
          console.log(`\nDropped isolated test database: ${testDbName}`);
        } catch {
          console.log(
            droppedAll
              ? `\nCleaned and dropped all collections in isolated test database: ${testDbName} (dropDatabase not permitted for Atlas user)`
              : `\nDeleted all test documents in isolated test database: ${testDbName} (dropDatabase/dropCollection restricted)`
          );
        }
      }
      await mongoose.disconnect();
    }
  }

  console.log(`\n=== Real MongoDB Integration Results: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) process.exit(1);
}

runIntegrationSuite().catch((err) => {
  console.error('Integration suite crashed:', sanitizeErr(err?.message));
  process.exit(1);
});
