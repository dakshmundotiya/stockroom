const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_purchases_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Supplier, Purchase, Product, Counter, StockTransaction } = require('../models');
const supplierController = require('../controllers/supplierController');
const purchaseController = require('../controllers/purchaseController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 16 Suppliers & Purchase Management Test Suite ===\n');

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    console.log('  ✅ PASS:', message);
    pass++;
  } else {
    console.error('  ❌ FAIL:', message);
    fail++;
  }
}

function makeRequest(server, { method, path, body = null }) {
  return new Promise((resolve, reject) => {
    const headers = {};
    let bodyData = '';
    if (body) {
      bodyData = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyData);
    }
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path, method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        let data = null;
        try { data = JSON.parse(raw); } catch { data = raw; }
        resolve({ statusCode: res.statusCode, data });
      });
    });
    req.on('error', reject);
    if (bodyData) req.write(bodyData);
    req.end();
  });
}

function createMockRes() {
  return {
    statusCode: 200,
    responseData: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.responseData = data; return this; },
  };
}

function makeMockSession(flags) {
  return {
    startTransaction() {},
    async commitTransaction() { flags.committed = true; },
    async abortTransaction() { flags.aborted = true; },
    endSession() { flags.ended = true; },
  };
}

async function runPurchaseTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const userId = '507f1f77bcf86cd799439001';
  const supId = '507f1f77bcf86cd799439021';
  const archSupId = '507f1f77bcf86cd799439022';
  const prodAId = '507f1f77bcf86cd799439011';
  const prodBId = '507f1f77bcf86cd799439012';
  const archProdId = '507f1f77bcf86cd799439013';

  const origReady = mongoose.connection.readyState;
  const origStartSession = mongoose.startSession;
  const origCounterUpdate = Counter.findOneAndUpdate;
  const origSupFindOne = Supplier.findOne;
  const origSupFindById = Supplier.findById;
  const origSupCreate = Supplier.create;
  const origSupUpdate = Supplier.findByIdAndUpdate;
  const origProdFindById = Product.findById;
  const origProdUpdate = Product.findByIdAndUpdate;
  const origPoCreate = Purchase.create;
  const origPoFindOne = Purchase.findOne;
  const origPoFindById = Purchase.findById;
  const origPoUpdate = Purchase.findOneAndUpdate;
  const origPoUpdateById = Purchase.findByIdAndUpdate;
  const origPoDelete = Purchase.findOneAndDelete;
  const origTxInsertMany = StockTransaction.insertMany;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection & WAC Math
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection & WAC Formula]');
    for (const ep of [
      { method: 'GET', path: '/api/suppliers' },
      { method: 'POST', path: '/api/suppliers', body: { name: 'Vendor' } },
      { method: 'GET', path: '/api/purchases' },
      { method: 'GET', path: '/api/purchases/summary' },
      { method: 'POST', path: '/api/purchases', body: {} },
      { method: 'POST', path: `/api/purchases/${prodAId}/receive` },
    ]) {
      const r = await makeRequest(server, ep);
      assert(r.statusCode === 401, `Unauthenticated ${ep.method} ${ep.path} returns 401`);
    }

    assert(purchaseController.calculateWeightedAverageCost(0, 100, 10, 185.5) === 185.5, 'WAC uses new purchase unit cost directly when existing qty is 0');
    assert(purchaseController.calculateWeightedAverageCost(10, 100, 10, 150) === 125, 'WAC blends (10×100 + 10×150) / 20 = 125');
    assert(purchaseController.calculateWeightedAverageCost(3, 100, 2, 113.33) === 105.33, 'WAC rounds consistently to 2 decimal places');

    // Schema checks for PURCHASE StockTransaction
    const validPoTx = new StockTransaction({
      productId: prodAId,
      transactionType: 'PURCHASE',
      previousQuantity: 10,
      changeAmount: 5,
      newQuantity: 15,
      referenceType: 'PURCHASE',
      purchaseNumber: 'PO-20261225-0001',
    });
    assert(!validPoTx.validateSync(), 'PURCHASE StockTransaction passes schema validation');

    const badPoTx = new StockTransaction({
      productId: prodAId,
      transactionType: 'PURCHASE',
      previousQuantity: 10,
      changeAmount: -5,
      newQuantity: 5,
    });
    assert(Boolean(badPoTx.validateSync()?.errors?.changeAmount), 'PURCHASE transaction rejects negative changeAmount');

    // -------------------------------------------------------------
    // Test Group 2: Supplier Validation, Duplicate Check & Archival
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Supplier Management]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    const badSupEmail = createMockRes();
    await supplierController.createSupplier({ body: { name: 'Good Vendor', email: 'not-an-email' } }, badSupEmail, () => {});
    assert(badSupEmail.statusCode === 400, 'Invalid supplier email rejected with 400');

    Supplier.findOne = () => ({ collation: async () => ({ _id: supId, name: 'Jaipur Brass', isArchived: true }) });
    const dupSup = createMockRes();
    await supplierController.createSupplier({ body: { name: 'jaipur brass' } }, dupSup, () => {});
    assert(
      dupSup.statusCode === 409 && dupSup.responseData.error === 'DuplicateSupplier' && dupSup.responseData.message.includes('Archived Suppliers'),
      'Case-insensitive duplicate archived supplier returns 409 referencing Archived Suppliers'
    );

    Supplier.findOne = () => ({ collation: async () => null });
    Supplier.create = async (data) => ({ _id: new mongoose.Types.ObjectId(supId), ...data, isArchived: false });
    const createdSup = createMockRes();
    await supplierController.createSupplier({ body: { name: 'Jaipur Brass', contactPerson: 'Asha', phone: '9876543210' } }, createdSup, () => {});
    assert(createdSup.statusCode === 201 && createdSup.responseData.data.name === 'Jaipur Brass', 'Creating valid supplier succeeds with 201');

    // Archive & Restore
    Supplier.findById = async () => ({ _id: supId, name: 'Jaipur Brass', isArchived: false });
    Supplier.findByIdAndUpdate = async (id, upd) => ({ _id: id, name: 'Jaipur Brass', ...upd.$set });
    const archSupRes = createMockRes();
    await supplierController.archiveSupplier({ params: { id: supId } }, archSupRes, () => {});
    assert(archSupRes.statusCode === 200 && archSupRes.responseData.data.isArchived === true, 'Archiving supplier sets isArchived=true');

    // -------------------------------------------------------------
    // Test Group 3: Draft Purchase Creation, Duplicate Merging & Guards
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Draft Purchase Creation & Validation]');
    const supStore = new Map([
      [supId, { _id: new mongoose.Types.ObjectId(supId), name: 'Jaipur Brass', contactPerson: 'Asha', phone: '9876543210', email: 'asha@vendor.example', isArchived: false }],
      [archSupId, { _id: new mongoose.Types.ObjectId(archSupId), name: 'Old Vendor', isArchived: true }],
    ]);
    const prodStore = new Map([
      [prodAId, { _id: new mongoose.Types.ObjectId(prodAId), name: 'Brass Diya', sku: 'DIYA-01', category: 'Home Décor', quantity: 10, costPrice: 100, sellingPrice: 300, isArchived: false }],
      [prodBId, { _id: new mongoose.Types.ObjectId(prodBId), name: 'Clay Vase', sku: 'VASE-02', category: 'Pottery', quantity: 0, costPrice: 50, sellingPrice: 200, isArchived: false }],
      [archProdId, { _id: new mongoose.Types.ObjectId(archProdId), name: 'Old Lamp', sku: 'OLD-01', category: 'Lamps', quantity: 4, costPrice: 80, sellingPrice: 220, isArchived: true }],
    ]);
    const poStore = new Map();
    let txStore = [];
    let seq = 0;
    let flags = { committed: false, aborted: false, ended: false };

    mongoose.startSession = async () => {
      flags = { committed: false, aborted: false, ended: false };
      return makeMockSession(flags);
    };
    Counter.findOneAndUpdate = async () => ({ seq: ++seq });
    Supplier.findById = (id) => {
      const s = supStore.get(String(id)) || null;
      return { session: async () => s, then: (res) => res(s) };
    };
    Product.findById = (id) => {
      const p = prodStore.get(String(id)) ? { ...prodStore.get(String(id)) } : null;
      return { session: async () => p, then: (res) => res(p) };
    };
    Product.findByIdAndUpdate = async (id, upd) => {
      const p = prodStore.get(String(id));
      Object.assign(p, upd.$set);
      return { ...p };
    };
    Purchase.create = async ([doc]) => {
      const _id = new mongoose.Types.ObjectId();
      const saved = { _id, ...doc, createdAt: new Date(), updatedAt: new Date() };
      poStore.set(String(_id), saved);
      return [saved];
    };
    Purchase.findOne = (q) => ({
      session: async () => Array.from(poStore.values()).find((p) => q.receiveRequestId && p.receiveRequestId === q.receiveRequestId) || null,
    });
    Purchase.findById = (id) => {
      const doc = poStore.get(String(id)) || null;
      return {
        session: async () => doc,
        populate() { return this; },
        then: (res) => res(doc),
      };
    };
    Purchase.findOneAndUpdate = async (filter, upd) => {
      const doc = poStore.get(String(filter._id));
      if (!doc || (filter.status && doc.status !== filter.status)) return null;
      Object.assign(doc, upd.$set);
      return { ...doc };
    };
    Purchase.findByIdAndUpdate = async (id, upd) => {
      const doc = poStore.get(String(id));
      Object.assign(doc, upd.$set);
      return { ...doc };
    };
    Purchase.findOneAndDelete = async (filter) => {
      const doc = poStore.get(String(filter._id));
      if (!doc || doc.status !== filter.status) return null;
      poStore.delete(String(filter._id));
      return doc;
    };
    StockTransaction.insertMany = async (docs) => {
      txStore.push(...docs);
      return docs;
    };

    // Validation rejections
    const negQtyRes = createMockRes();
    await purchaseController.createPurchase({ body: { supplierId: supId, items: [{ productId: prodAId, quantity: -2, unitCost: 100 }] } }, negQtyRes, () => {});
    assert(negQtyRes.statusCode === 400, 'Negative purchase quantity rejected with 400');

    const negCostRes = createMockRes();
    await purchaseController.createPurchase({ body: { supplierId: supId, items: [{ productId: prodAId, quantity: 2, unitCost: -10 }] } }, negCostRes, () => {});
    assert(negCostRes.statusCode === 400, 'Negative unit cost rejected with 400');

    const archSupPoRes = createMockRes();
    await purchaseController.createPurchase({ body: { supplierId: archSupId, items: [{ productId: prodAId, quantity: 2, unitCost: 100 }] } }, archSupPoRes, () => {});
    assert(archSupPoRes.statusCode === 400 && archSupPoRes.responseData.error === 'SupplierArchived', 'Archived supplier rejected on new draft PO');

    // Create valid multi-item DRAFT PO (ignoring spoofed totalAmount!)
    const poRes = createMockRes();
    await purchaseController.createPurchase(
      {
        user: { _id: userId, username: 'Owner' },
        body: {
          supplierId: supId,
          referenceNumber: 'BILL-001',
          totalAmount: 1, // spoofed — must be ignored!
          items: [
            { productId: prodAId, quantity: 10, unitCost: 150 },
            { productId: prodBId, quantity: 5, unitCost: 120 },
          ],
        },
      },
      poRes,
      () => {}
    );
    const po = poRes.responseData?.data;
    assert(
      poRes.statusCode === 201 &&
        po.status === 'DRAFT' &&
        po.purchaseNumber.startsWith('PO-') &&
        po.totalUnits === 15 &&
        po.totalAmount === 2100 &&
        prodStore.get(prodAId).quantity === 10 &&
        txStore.length === 0,
      'Draft PO computes authoritative server totals without modifying stock or ledger'
    );

    // -------------------------------------------------------------
    // Test Group 4: Atomic Receiving, WAC, Snapshots & Rollback
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Atomic Receive, WAC Cost & Immutability]');
    const rcvRes = createMockRes();
    await purchaseController.receivePurchase(
      { user: { _id: userId }, params: { id: po.id }, body: { receiveRequestId: 'rcv-key-1' } },
      rcvRes,
      () => {}
    );
    const rcv = rcvRes.responseData?.data;
    assert(
      rcvRes.statusCode === 200 &&
        rcv.status === 'RECEIVED' &&
        prodStore.get(prodAId).quantity === 20 &&
        prodStore.get(prodAId).costPrice === 125 && // (10*100 + 10*150)/20 = 125
        prodStore.get(prodBId).quantity === 5 &&
        prodStore.get(prodBId).costPrice === 120, // prevQty 0 -> uses purchase cost 120 directly
      'Receive updates stock atomically and applies Weighted Average Cost (WAC) for both prevQty>0 and prevQty=0'
    );
    assert(
      rcv.items[0].previousCostPrice === 100 &&
        rcv.items[0].newCostPrice === 125 &&
        rcv.items[1].previousCostPrice === 50 &&
        rcv.items[1].newCostPrice === 120,
      'Received purchase stores previousCostPrice and newCostPrice snapshots on every item'
    );
    assert(
      txStore.length === 2 &&
        txStore.every((t) => t.transactionType === 'PURCHASE' && t.referenceType === 'PURCHASE' && t.purchaseNumber === po.purchaseNumber && t.changeAmount > 0),
      'Immutable PURCHASE StockTransaction entries created referencing purchaseNumber'
    );

    // Double receive blocked (409)
    const dupRcv = createMockRes();
    await purchaseController.receivePurchase({ user: { _id: userId }, params: { id: po.id }, body: {} }, dupRcv, () => {});
    assert(dupRcv.statusCode === 409 && dupRcv.responseData.error === 'AlreadyReceived', 'Duplicate receive blocked with 409 AlreadyReceived');

    // Editing or deleting RECEIVED purchase blocked (405)
    const editRcv = createMockRes();
    await purchaseController.updatePurchase({ params: { id: po.id }, body: { notes: 'tamper' } }, editRcv, () => {});
    assert(editRcv.statusCode === 405 && editRcv.responseData.error === 'PurchaseImmutable', 'Editing received purchase returns 405 PurchaseImmutable');

    const delRcv = createMockRes();
    await purchaseController.deletePurchase({ params: { id: po.id } }, delRcv, () => {});
    assert(delRcv.statusCode === 405 && delRcv.responseData.error === 'PurchaseImmutable', 'Deleting received purchase returns 405 PurchaseImmutable');

    // Draft deletion allowed
    const draft2Res = createMockRes();
    await purchaseController.createPurchase(
      { user: { _id: userId }, body: { supplierId: supId, items: [{ productId: prodAId, quantity: 2, unitCost: 110 }] } },
      draft2Res,
      () => {}
    );
    const draft2Id = draft2Res.responseData.data.id;
    const delDraftRes = createMockRes();
    await purchaseController.deletePurchase({ params: { id: draft2Id } }, delDraftRes, () => {});
    assert(delDraftRes.statusCode === 200 && !poStore.has(draft2Id), 'Deleting a DRAFT purchase succeeds');

    // Rollback on ledger insert failure
    const draft3Res = createMockRes();
    await purchaseController.createPurchase(
      { user: { _id: userId }, body: { supplierId: supId, items: [{ productId: prodAId, quantity: 1, unitCost: 110 }] } },
      draft3Res,
      () => {}
    );
    const draft3Id = draft3Res.responseData.data.id;
    const origInsert = StockTransaction.insertMany;
    StockTransaction.insertMany = async () => { throw new Error('Simulated ledger failure'); };
    let nextCalled = false;
    await purchaseController.receivePurchase({ user: { _id: userId }, params: { id: draft3Id }, body: {} }, createMockRes(), (e) => { nextCalled = Boolean(e); });
    StockTransaction.insertMany = origInsert;
    assert(nextCalled && flags.aborted && !flags.committed && flags.ended, 'Ledger failure during receive aborts entire transaction atomically');
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReady, configurable: true });
    mongoose.startSession = origStartSession;
    Counter.findOneAndUpdate = origCounterUpdate;
    Supplier.findOne = origSupFindOne;
    Supplier.findById = origSupFindById;
    Supplier.create = origSupCreate;
    Supplier.findByIdAndUpdate = origSupUpdate;
    Product.findById = origProdFindById;
    Product.findByIdAndUpdate = origProdUpdate;
    Purchase.create = origPoCreate;
    Purchase.findOne = origPoFindOne;
    Purchase.findById = origPoFindById;
    Purchase.findOneAndUpdate = origPoUpdate;
    Purchase.findByIdAndUpdate = origPoUpdateById;
    Purchase.findOneAndDelete = origPoDelete;
    StockTransaction.insertMany = origTxInsertMany;
    server.close();
  }

  console.log(`\n=== Suppliers & Purchases Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runPurchaseTests().catch((err) => {
  console.error('Purchases test suite crashed:', err);
  process.exit(1);
});
