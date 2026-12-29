const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_sales_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Sale, Counter, Product, Customer, StockTransaction, Settings } = require('../models');
const saleController = require('../controllers/saleController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 14 Sales & Billing (POS) Test Suite ===\n');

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
    const port = server.address().port;
    const headers = {};
    let bodyData = '';
    if (body) {
      bodyData = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyData);
    }
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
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
    if (bodyData) req.write(bodyData);
    req.end();
  });
}

function createMockRes() {
  return {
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
  };
}

function makeMockSession({ committedRef, abortedRef, endedRef }) {
  return {
    startTransaction() {},
    async commitTransaction() {
      committedRef.value = true;
    },
    async abortTransaction() {
      abortedRef.value = true;
    },
    endSession() {
      endedRef.value = true;
    },
  };
}

async function runSalesTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const userId = '507f1f77bcf86cd799439001';
  const prodAId = '507f1f77bcf86cd799439011';
  const prodBId = '507f1f77bcf86cd799439012';
  const archProdId = '507f1f77bcf86cd799439013';

  const origReadyState = mongoose.connection.readyState;
  const origStartSession = mongoose.startSession;
  const origCounterUpdate = Counter.findOneAndUpdate;
  const origProdFindById = Product.findById;
  const origProdFindOneAndUpdate = Product.findOneAndUpdate;
  const origSaleCreate = Sale.create;
  const origSaleFindOne = Sale.findOne;
  const origSaleFindById = Sale.findById;
  const origSaleFind = Sale.find;
  const origSaleCount = Sale.countDocuments;
  const origSaleAgg = Sale.aggregate;
  const origCustFindById = Customer.findById;
  const origSettingsFindOne = Settings.findOne;
  const origTxInsertMany = StockTransaction.insertMany;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection & Schema Validation
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection & Schema Constraints]');
    assert((await makeRequest(server, { method: 'GET', path: '/api/sales' })).statusCode === 401, 'Unauthenticated GET /api/sales returns 401');
    assert((await makeRequest(server, { method: 'GET', path: '/api/sales/summary' })).statusCode === 401, 'Unauthenticated GET /api/sales/summary returns 401');
    assert((await makeRequest(server, { method: 'GET', path: `/api/sales/${prodAId}` })).statusCode === 401, 'Unauthenticated GET /api/sales/:id returns 401');
    assert((await makeRequest(server, { method: 'POST', path: '/api/sales', body: { items: [] } })).statusCode === 401, 'Unauthenticated POST /api/sales returns 401');

    // Schema check for SALE StockTransaction
    const validSaleTx = new StockTransaction({
      productId: prodAId,
      transactionType: 'SALE',
      previousQuantity: 10,
      changeAmount: -3,
      newQuantity: 7,
      reason: 'Sale (INV-20261224-0001)',
      referenceType: 'SALE',
      invoiceNumber: 'INV-20261224-0001',
    });
    assert(!validSaleTx.validateSync(), 'SALE StockTransaction passes schema validation');

    const normalizedSaleTx = new StockTransaction({
      productId: prodAId,
      transactionType: 'SALE',
      previousQuantity: 10,
      changeAmount: 3, // positive magnitude normalized to -3 by pre('validate') hook
      newQuantity: 7,
    });
    let normErr = null;
    try {
      await normalizedSaleTx.validate();
    } catch (e) {
      normErr = e;
    }
    assert(!normErr && normalizedSaleTx.changeAmount === -3, 'SALE transaction normalizes positive magnitude to negative changeAmount');

    const invalidSaleSchema = new Sale({
      invoiceNumber: 'INV-TEST',
      items: [{ productId: prodAId, name: 'Lamp', quantity: 1, unitPrice: 100, unitCost: 50, lineTotal: 100, lineCost: 50 }],
      subtotal: 100,
      discount: 150,
      total: 0,
      paymentMethod: 'CASH',
    });
    assert(Boolean(invalidSaleSchema.validateSync()?.errors?.discount), 'Sale schema rejects discount exceeding subtotal');

    // -------------------------------------------------------------
    // Test Group 2: Input Validation & Immutability
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Request Validation & Immutability]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    let currentMockStoreCurrency = 'INR';
    Settings.findOne = () => ({
      session: async () => ({ currency: currentMockStoreCurrency }),
    });

    const emptyCartRes = createMockRes();
    await saleController.createSale({ body: { items: [], paymentMethod: 'CASH' } }, emptyCartRes, () => {});
    assert(emptyCartRes.statusCode === 400, 'Empty cart rejected with 400');

    const badQtyRes = createMockRes();
    await saleController.createSale({ body: { items: [{ productId: prodAId, quantity: -1 }], paymentMethod: 'CASH' } }, badQtyRes, () => {});
    assert(badQtyRes.statusCode === 400, 'Negative item quantity rejected with 400');

    const badPayRes = createMockRes();
    await saleController.createSale({ body: { items: [{ productId: prodAId, quantity: 1 }], paymentMethod: 'CRYPTO' } }, badPayRes, () => {});
    assert(badPayRes.statusCode === 400, 'Unsupported payment method rejected with 400');

    const negDiscountRes = createMockRes();
    await saleController.createSale({ body: { items: [{ productId: prodAId, quantity: 1 }], paymentMethod: 'CASH', discount: -5 } }, negDiscountRes, () => {});
    assert(negDiscountRes.statusCode === 400 && negDiscountRes.responseData.error === 'InvalidDiscount', 'Negative discount rejected with 400 InvalidDiscount');

    const immutRes = createMockRes();
    saleController.rejectSaleMutation({}, immutRes);
    assert(immutRes.statusCode === 405 && immutRes.responseData.error === 'SaleImmutable', 'PUT/PATCH/DELETE on completed sales returns 405 SaleImmutable');

    // -------------------------------------------------------------
    // Test Group 3: Atomic Multi-Item Sale, Snapshots & Ledger
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Multi-Item Sale Creation, Snapshots & Ledger]');
    let seq = 0;
    const stockState = new Map([
      [prodAId, { _id: new mongoose.Types.ObjectId(prodAId), name: 'Brass Diya', sku: 'DIYA-01', category: 'Home Décor', quantity: 10, costPrice: 120, sellingPrice: 300, isArchived: false }],
      [prodBId, { _id: new mongoose.Types.ObjectId(prodBId), name: 'Clay Vase', sku: 'VASE-02', category: 'Pottery', quantity: 5, costPrice: 200, sellingPrice: 500, isArchived: false }],
      [archProdId, { _id: new mongoose.Types.ObjectId(archProdId), name: 'Old Lamp', sku: 'OLD-01', category: 'Lamps', quantity: 4, costPrice: 100, sellingPrice: 250, isArchived: true }],
    ]);
    let savedSales = [];
    let savedTxs = [];
    let txnFlags = { committed: { value: false }, aborted: { value: false }, ended: { value: false } };

    mongoose.startSession = async () => {
      txnFlags = { committed: { value: false }, aborted: { value: false }, ended: { value: false } };
      return makeMockSession({ committedRef: txnFlags.committed, abortedRef: txnFlags.aborted, endedRef: txnFlags.ended });
    };
    Counter.findOneAndUpdate = async () => {
      seq += 1;
      return { seq };
    };
    Sale.findOne = (query) => ({
      session: async () => savedSales.find((s) => s.clientRequestId && s.clientRequestId === query.clientRequestId) || null,
    });
    Product.findById = (id) => ({
      session: async () => {
        const p = stockState.get(String(id));
        return p ? { ...p } : null;
      },
    });
    Product.findOneAndUpdate = async (filter, update) => {
      const p = stockState.get(String(filter._id));
      if (!p || p.isArchived || p.quantity < filter.quantity.$gte) return null;
      p.quantity += update.$inc.quantity;
      return { ...p };
    };
    Sale.create = async ([payload]) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload, createdAt: new Date() };
      savedSales.push(doc);
      return [doc];
    };
    Sale.findById = (id) => {
      const found = savedSales.find((s) => String(s._id) === String(id)) || null;
      return {
        populate: async () => found,
      };
    };
    StockTransaction.insertMany = async (docs) => {
      savedTxs.push(...docs);
      return docs;
    };

    const multiSaleRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: userId, username: 'Owner' },
        body: {
          items: [
            { productId: prodAId, quantity: 2, unitPrice: 1 }, // spoofed price must be ignored!
            { productId: prodBId, quantity: 1 },
          ],
          discount: 100,
          paymentMethod: 'UPI',
          customerName: 'Meera',
          customerPhone: '9876543210',
          clientRequestId: 'req-unique-1',
        },
      },
      multiSaleRes,
      () => {}
    );

    const sale1 = multiSaleRes.responseData?.data;
    assert(
      multiSaleRes.statusCode === 201 &&
        sale1.invoiceNumber.endsWith('-0001') &&
        sale1.subtotal === 1100 &&
        sale1.discount === 100 &&
        sale1.total === 1000 &&
        sale1.paymentMethod === 'UPI' &&
        sale1.paymentStatus === 'PAID',
      'Multi-item sale uses authoritative DB prices, computes totals, and ignores spoofed frontend price'
    );
    assert(
      sale1.items[0].unitPrice === 300 && sale1.items[0].unitCost === 120 && sale1.items[0].name === 'Brass Diya',
      'Historical price, cost, and name snapshots stored on sale items'
    );
    assert(
      stockState.get(prodAId).quantity === 8 && stockState.get(prodBId).quantity === 4,
      'Inventory quantities deducted accurately across multiple products'
    );
    assert(
      savedTxs.length === 2 &&
        savedTxs.every((tx) => tx.transactionType === 'SALE' && tx.referenceType === 'SALE' && tx.invoiceNumber === sale1.invoiceNumber && tx.changeAmount < 0),
      'Immutable SALE StockTransaction entries created referencing invoiceNumber'
    );
    assert(txnFlags.committed.value && !txnFlags.aborted.value && txnFlags.ended.value, 'Transaction committed and session ended cleanly');

    // Duplicate checkout submission prevention (same clientRequestId)
    const dupSubRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: userId },
        body: { items: [{ productId: prodAId, quantity: 1 }], paymentMethod: 'CASH', clientRequestId: 'req-unique-1' },
      },
      dupSubRes,
      () => {}
    );
    assert(dupSubRes.statusCode === 409 && dupSubRes.responseData.error === 'DuplicateSubmission', 'Duplicate checkout submission blocked with 409 DuplicateSubmission');

    // Test remaining payment methods (CASH, CARD, OTHER)
    for (const method of ['CASH', 'CARD', 'OTHER']) {
      const r = createMockRes();
      await saleController.createSale(
        {
          user: { _id: userId },
          body: { items: [{ productId: prodAId, quantity: 1 }], paymentMethod: method },
        },
        r,
        () => {}
      );
      assert(r.statusCode === 201 && r.responseData.data.paymentMethod === method, `Payment method ${method} accepted`);
    }

    // Concurrent invoice uniqueness
    const [c1, c2] = await Promise.all([
      saleController.getNextInvoiceNumber(new Date('2026-12-24T10:00:00Z'), {}),
      saleController.getNextInvoiceNumber(new Date('2026-12-24T10:00:00Z'), {}),
    ]);
    assert(c1 !== c2, 'Concurrent invoice number requests yield unique sequence numbers');

    // -------------------------------------------------------------
    // Test Group 4: Rejection Guards & Atomic Rollback
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Rejection Guards & Atomic Rollback]');

    const archRes = createMockRes();
    await saleController.createSale(
      { user: { _id: userId }, body: { items: [{ productId: archProdId, quantity: 1 }], paymentMethod: 'CASH' } },
      archRes,
      () => {}
    );
    assert(archRes.statusCode === 400 && archRes.responseData.error === 'ProductArchived' && txnFlags.aborted.value, 'Archived product rejected and transaction aborted');

    const overStockRes = createMockRes();
    await saleController.createSale(
      { user: { _id: userId }, body: { items: [{ productId: prodBId, quantity: 99 }], paymentMethod: 'CASH' } },
      overStockRes,
      () => {}
    );
    assert(overStockRes.statusCode === 409 && overStockRes.responseData.error === 'InsufficientStock' && txnFlags.aborted.value, 'Insufficient stock rejected with 409 and transaction aborted');

    const overDiscountRes = createMockRes();
    await saleController.createSale(
      { user: { _id: userId }, body: { items: [{ productId: prodBId, quantity: 1 }], discount: 9999, paymentMethod: 'CASH' } },
      overDiscountRes,
      () => {}
    );
    assert(overDiscountRes.statusCode === 400 && overDiscountRes.responseData.error === 'InvalidDiscount' && txnFlags.aborted.value, 'Discount exceeding subtotal rejected and transaction aborted');

    // Simulate ledger write failure -> must abort transaction cleanly
    const txCountBeforeFail = savedTxs.length;
    StockTransaction.insertMany = async () => {
      throw new Error('Simulated ledger write failure');
    };
    let nextCalled = false;
    await saleController.createSale(
      { user: { _id: userId }, body: { items: [{ productId: prodBId, quantity: 1 }], paymentMethod: 'CASH' } },
      createMockRes(),
      (err) => { nextCalled = Boolean(err); }
    );
    assert(nextCalled && txnFlags.aborted.value && !txnFlags.committed.value && savedTxs.length === txCountBeforeFail, 'Ledger insert failure aborts entire transaction atomically');
    StockTransaction.insertMany = async (docs) => { savedTxs.push(...docs); return docs; };

    // -------------------------------------------------------------
    // Test Group 5: Sales History, Filtering, Details & Summary
    // -------------------------------------------------------------
    console.log('\n[Test Group 5: Sales History, Filtering, Invoice Details & Summary]');
    let lastFilter = null;
    Sale.countDocuments = async (f) => {
      lastFilter = f;
      return savedSales.length;
    };
    Sale.find = () => ({
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      populate() { return Promise.resolve(savedSales); },
    });

    const listRes = createMockRes();
    await saleController.getSales(
      { query: { search: 'INV-2026', paymentMethod: 'UPI', startDate: '2026-12-01', endDate: '2026-12-31', page: '1', limit: '10' } },
      listRes,
      () => {}
    );
    assert(
      listRes.statusCode === 200 &&
        listRes.data === undefined &&
        listRes.responseData.pagination.total === savedSales.length &&
        lastFilter.paymentMethod === 'UPI' &&
        Array.isArray(lastFilter.$or) &&
        lastFilter.saleDate.$gte &&
        lastFilter.saleDate.$lte,
      'GET /api/sales applies invoice/customer search, payment filter, date range, and pagination'
    );

    const badIdRes = createMockRes();
    await saleController.getSaleById({ params: { id: 'not-an-id' } }, badIdRes, () => {});
    assert(badIdRes.statusCode === 400, 'Invalid sale ID returns 400');

    const detailRes = createMockRes();
    await saleController.getSaleById({ params: { id: String(savedSales[0]._id) } }, detailRes, () => {});
    assert(detailRes.statusCode === 200 && detailRes.responseData.data.invoiceNumber === sale1.invoiceNumber, 'GET /api/sales/:id returns itemized invoice');

    Sale.aggregate = async () => [{ _id: null, todaySalesTotal: 1900, todaySalesCount: 4, todayUnitsSold: 6 }];
    const sumRes = createMockRes();
    await saleController.getSalesSummary({}, sumRes, () => {});
    assert(
      sumRes.statusCode === 200 &&
        sumRes.responseData.data.todaySalesTotal === 1900 &&
        sumRes.responseData.data.todaySalesCount === 4,
      'GET /api/sales/summary returns today revenue and count'
    );

    // -------------------------------------------------------------
    // Test Group 6: Customer Linking & Immutable Snapshot (Phase 17)
    // -------------------------------------------------------------
    console.log('\n[Test Group 6: Customer Linking & Immutable Snapshot]');
    const activeCustId = new mongoose.Types.ObjectId();
    const archivedCustId = new mongoose.Types.ObjectId();
    const activeCust = {
      _id: activeCustId,
      name: 'Meera Kulkarni',
      phone: '+91 98765 43210',
      email: 'meera@example.com',
      address: 'MG Road, Pune',
      isArchived: false,
    };
    const archivedCust = {
      _id: archivedCustId,
      name: 'Old Customer',
      phone: '9000000000',
      isArchived: true,
    };
    Customer.findById = (id) => ({
      session: async () => {
        if (String(id) === String(activeCustId)) return activeCust;
        if (String(id) === String(archivedCustId)) return archivedCust;
        return null;
      },
    });

    const linkedRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: userId },
        body: {
          items: [{ productId: prodBId, quantity: 1 }],
          paymentMethod: 'UPI',
          customerId: String(activeCustId),
          customerSnapshot: { name: 'Spoofed Name' },
        },
      },
      linkedRes,
      () => {}
    );
    assert(
      linkedRes.statusCode === 201 &&
        linkedRes.responseData.data.customerId === String(activeCustId) &&
        linkedRes.responseData.data.customerSnapshot.name === 'Meera Kulkarni' &&
        linkedRes.responseData.data.customerSnapshot.email === 'meera@example.com' &&
        linkedRes.responseData.data.customerName === 'Meera Kulkarni',
      'Linked sale freezes authoritative server-side customerSnapshot & ignores spoofed payload'
    );

    activeCust.name = 'Meera K. Deshmukh';
    assert(
      linkedRes.responseData.data.customerSnapshot.name === 'Meera Kulkarni',
      'Editing customer record leaves previously saved sale snapshot unchanged'
    );

    const archCustRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: userId },
        body: { items: [{ productId: prodBId, quantity: 1 }], paymentMethod: 'CASH', customerId: String(archivedCustId) },
      },
      archCustRes,
      () => {}
    );
    assert(
      archCustRes.statusCode === 400 && archCustRes.responseData.error === 'CustomerArchived',
      'Checkout rejects archived customerId with 400 CustomerArchived'
    );

    const missingCustRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: userId },
        body: { items: [{ productId: prodBId, quantity: 1 }], paymentMethod: 'CASH', customerId: String(new mongoose.Types.ObjectId()) },
      },
      missingCustRes,
      () => {}
    );
    assert(
      missingCustRes.statusCode === 404 && missingCustRes.responseData.error === 'CustomerNotFound',
      'Checkout rejects missing customerId with 404 CustomerNotFound'
    );

    // Phase 18.1: Immutable Sale currency snapshot from Settings inside checkout transaction
    stockState.get(prodBId).quantity += 2;
    currentMockStoreCurrency = 'USD';
    const usdSaleRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: userId },
        body: {
          items: [{ productId: prodBId, quantity: 1 }],
          paymentMethod: 'CARD',
          currency: 'INR', // spoof attempt MUST be ignored
        },
      },
      usdSaleRes,
      () => {}
    );
    assert(
      usdSaleRes.statusCode === 201 && usdSaleRes.responseData.data.currency === 'USD',
      'New sale captures immutable authoritative Settings.currency (USD) inside transaction & ignores spoofed client currency'
    );

    // Legacy sale without currency serializes honestly as null (UNSPECIFIED)
    const legacySerialized = saleController.serializeSale({
      _id: new mongoose.Types.ObjectId(),
      invoiceNumber: 'INV-LEGACY-0001',
      items: [],
      subtotal: 500,
      discount: 0,
      total: 500,
      paymentMethod: 'CASH',
      saleDate: new Date('2026-12-24T00:00:00Z'),
    });
    assert(legacySerialized.currency === null, 'Legacy sale without currency serializes as null (never guessed)');
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    mongoose.startSession = origStartSession;
    Counter.findOneAndUpdate = origCounterUpdate;
    Product.findById = origProdFindById;
    Product.findOneAndUpdate = origProdFindOneAndUpdate;
    Sale.create = origSaleCreate;
    Sale.findOne = origSaleFindOne;
    Sale.findById = origSaleFindById;
    Sale.find = origSaleFind;
    Sale.countDocuments = origSaleCount;
    Sale.aggregate = origSaleAgg;
    Customer.findById = origCustFindById;
    Settings.findOne = origSettingsFindOne;
    StockTransaction.insertMany = origTxInsertMany;
    server.close();
  }

  console.log(`\n=== Sales & POS Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runSalesTests().catch((err) => {
  console.error('Sales test suite crashed:', err);
  process.exit(1);
});
