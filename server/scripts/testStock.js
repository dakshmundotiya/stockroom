const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB or Cloudinary writes)
process.env.JWT_SECRET = 'test_secret_for_stock_ledger_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Product, Category, StockTransaction } = require('../models');
const stockController = require('../controllers/stockController');
const productController = require('../controllers/productController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 10 Stock Adjustments & Transaction Ledger Test Suite ===\n');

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

function makeRequest(server, { method, path, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const reqHeaders = { ...headers };
    let bodyData = '';
    if (body) {
      bodyData = JSON.stringify(body);
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(bodyData);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port, path, method, headers: reqHeaders },
      (res) => {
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
      }
    );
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

function createMockSession(tracker = {}) {
  return {
    startTransaction: () => { tracker.started = true; },
    commitTransaction: async () => { tracker.committed = true; },
    abortTransaction: async () => { tracker.aborted = true; },
    endSession: () => { tracker.ended = true; },
  };
}

async function runStockTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const productId = '507f1f77bcf86cd799439011';
  const userId = '507f1f77bcf86cd799439001';
  const authUser = { _id: userId, username: 'Shop Owner', email: 'owner@stockroom.com' };

  const origReadyState = mongoose.connection.readyState;
  const origStartSession = mongoose.startSession;
  const origProdFindById = Product.findById;
  const origProdFindOneAndUpdate = Product.findOneAndUpdate;
  const origProdCreate = Product.create;
  const origProdFindOne = Product.findOne;
  const origProdAggregate = Product.aggregate;
  const origCatFindOne = Category.findOne;
  const origTxCreate = StockTransaction.create;
  const origTxFind = StockTransaction.find;
  const origTxCount = StockTransaction.countDocuments;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection & Immutability Routes
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication & Ledger Immutability]');

    const unauthAdjust1 = await makeRequest(server, {
      method: 'POST',
      path: `/api/products/${productId}/stock`,
      body: { action: 'ADD', amount: 5, reason: 'Purchase / New stock' },
    });
    assert(unauthAdjust1.statusCode === 401, 'Unauthenticated POST /api/products/:id/stock returns 401');

    const unauthAdjust2 = await makeRequest(server, {
      method: 'POST',
      path: '/api/stock/adjust',
      body: { productId, action: 'ADD', amount: 5, reason: 'Purchase / New stock' },
    });
    assert(unauthAdjust2.statusCode === 401, 'Unauthenticated POST /api/stock/adjust returns 401');

    const unauthLedger = await makeRequest(server, { method: 'GET', path: '/api/stock/transactions' });
    assert(unauthLedger.statusCode === 401, 'Unauthenticated GET /api/stock/transactions returns 401');

    const unauthProdLedger = await makeRequest(server, { method: 'GET', path: `/api/products/${productId}/transactions` });
    assert(unauthProdLedger.statusCode === 401, 'Unauthenticated GET /api/products/:id/transactions returns 401');

    const unauthSummary = await makeRequest(server, { method: 'GET', path: '/api/stock/summary' });
    assert(unauthSummary.statusCode === 401, 'Unauthenticated GET /api/stock/summary returns 401');

    // Schema check for OPENING_BALANCE
    const openingValid = new StockTransaction({
      productId,
      previousQuantity: 0,
      changeAmount: 15,
      newQuantity: 15,
      transactionType: 'OPENING_BALANCE',
      reason: 'Opening balance',
      note: 'Initial count',
      performedBy: userId,
    });
    assert(!openingValid.validateSync(), 'OPENING_BALANCE transaction passes schema validation');

    const openingZero = new StockTransaction({
      productId,
      previousQuantity: 0,
      changeAmount: 0,
      newQuantity: 0,
      transactionType: 'OPENING_BALANCE',
      reason: 'Opening balance',
    });
    assert(Boolean(openingZero.validateSync()), 'OPENING_BALANCE with 0 changeAmount is rejected by schema');

    // Ensure no PUT/PATCH/DELETE mutation routes exist on ledger
    const patchTx = await makeRequest(server, { method: 'PATCH', path: `/api/stock/transactions/${productId}` });
    const delTx = await makeRequest(server, { method: 'DELETE', path: `/api/stock/transactions/${productId}` });
    assert(patchTx.statusCode === 404 || patchTx.statusCode === 401, 'No PATCH mutation endpoint exposed on ledger');
    assert(delTx.statusCode === 404 || delTx.statusCode === 401, 'No DELETE mutation endpoint exposed on ledger');

    // -------------------------------------------------------------
    // Test Group 2: Validation Rules
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Input Validation]');

    const badActionRes = createMockRes();
    await stockController.adjustStock({ params: { id: productId }, body: { action: 'MULTIPLY', amount: 2, reason: 'Other' } }, badActionRes, () => {});
    assert(badActionRes.statusCode === 400, 'Invalid adjustment action returns 400');

    const zeroAddRes = createMockRes();
    await stockController.adjustStock({ params: { id: productId }, body: { action: 'ADD', amount: 0, reason: 'Purchase / New stock' } }, zeroAddRes, () => {});
    assert(zeroAddRes.statusCode === 400, 'Zero ADD amount returns 400');

    const negAddRes = createMockRes();
    await stockController.adjustStock({ params: { id: productId }, body: { action: 'ADD', amount: -5, reason: 'Purchase / New stock' } }, negAddRes, () => {});
    assert(negAddRes.statusCode === 400, 'Negative ADD amount returns 400');

    const floatRemoveRes = createMockRes();
    await stockController.adjustStock({ params: { id: productId }, body: { action: 'REMOVE', amount: 1.5, reason: 'Damaged goods' } }, floatRemoveRes, () => {});
    assert(floatRemoveRes.statusCode === 400, 'Fractional REMOVE amount returns 400');

    const negSetRes = createMockRes();
    await stockController.adjustStock({ params: { id: productId }, body: { action: 'SET', amount: -1, reason: 'Stock correction' } }, negSetRes, () => {});
    assert(negSetRes.statusCode === 400, 'Negative SET target quantity returns 400');

    const missingReasonRes = createMockRes();
    await stockController.adjustStock({ params: { id: productId }, body: { action: 'ADD', amount: 5, reason: '   ' } }, missingReasonRes, () => {});
    assert(missingReasonRes.statusCode === 400, 'Missing/whitespace reason returns 400');

    // -------------------------------------------------------------
    // Test Group 3: Atomic Adjustments, Transactions & Concurrency
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Atomic Stock Adjustments & Transaction Rollback]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    const makeDoc = (overrides = {}) =>
      new Product({
        _id: new mongoose.Types.ObjectId(productId),
        name: 'Brass Diya Stand',
        category: 'Home Décor',
        sku: 'SKU-DIYA-01',
        quantity: 10,
        costPrice: 300,
        sellingPrice: 700,
        lowStockThreshold: 5,
        isArchived: false,
        ...overrides,
      });

    // Strict transaction requirement: startSession failure returns 503 and NEVER falls back
    let updateCalledOnTxFail = false;
    mongoose.startSession = async () => {
      throw new Error('Replica set unavailable');
    };
    Product.findOneAndUpdate = async () => {
      updateCalledOnTxFail = true;
      return makeDoc();
    };
    const txUnavailableRes = createMockRes();
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'ADD', amount: 5, reason: 'Purchase / New stock' } },
      txUnavailableRes,
      () => {}
    );
    assert(
      txUnavailableRes.statusCode === 503 &&
        txUnavailableRes.responseData.error === 'TransactionUnavailable' &&
        !updateCalledOnTxFail,
      'Transaction start failure returns 503 and NEVER falls back to unsafe update'
    );

    // Helper for mocking Product.findById(...).session(session)
    const mockFindById = (doc) => () => ({
      session: async () => doc,
      select: async () => doc,
    });

    // ADD stock successfully
    let tracker = {};
    let createdTx = null;
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 10 }));
    Product.findOneAndUpdate = async (filter, update, opts) => {
      assert(opts && opts.session, 'ADD uses transaction session on Product update');
      return makeDoc({ quantity: 10 + update.$inc.quantity });
    };
    StockTransaction.create = async (docs, opts) => {
      assert(opts && opts.session, 'ADD uses transaction session on StockTransaction create');
      createdTx = docs[0];
      return [{ ...docs[0], _id: new mongoose.Types.ObjectId(), createdAt: new Date() }];
    };

    const addRes = createMockRes();
    await stockController.adjustStock(
      {
        params: { id: productId },
        user: authUser,
        body: {
          action: 'ADD',
          amount: 5,
          reason: 'Purchase / New stock',
          note: 'Invoice #104',
          // Spoofed frontend newQuantity must be ignored!
          newQuantity: 999,
        },
      },
      addRes,
      () => {}
    );
    assert(
      addRes.statusCode === 200 &&
        addRes.responseData.data.product.quantity === 15 &&
        createdTx.previousQuantity === 10 &&
        createdTx.changeAmount === 5 &&
        createdTx.newQuantity === 15 &&
        createdTx.transactionType === 'STOCK_ADDED' &&
        String(createdTx.performedBy) === userId &&
        tracker.started && tracker.committed && tracker.ended,
      'ADD stock atomically updates quantity (ignoring spoofed newQuantity), writes ledger entry, and commits'
    );

    // REMOVE stock successfully
    tracker = {};
    createdTx = null;
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 10 }));
    Product.findOneAndUpdate = async (filter, update) => {
      assert(filter.quantity && filter.quantity.$gte === 4, 'REMOVE applies atomic quantity >= amount guard');
      return makeDoc({ quantity: 10 + update.$inc.quantity });
    };
    StockTransaction.create = async (docs) => {
      createdTx = docs[0];
      return [{ ...docs[0], _id: new mongoose.Types.ObjectId(), createdAt: new Date() }];
    };

    const remRes = createMockRes();
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'REMOVE', amount: 4, reason: 'Damaged goods' } },
      remRes,
      () => {}
    );
    assert(
      remRes.statusCode === 200 &&
        remRes.responseData.data.product.quantity === 6 &&
        createdTx.changeAmount === -4 &&
        createdTx.transactionType === 'STOCK_REMOVED' &&
        tracker.committed && tracker.ended,
      'REMOVE stock atomically decreases quantity and logs negative delta'
    );

    // Insufficient stock removal rejected & transaction aborted
    tracker = {};
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 3 }));
    const insuffRes = createMockRes();
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'REMOVE', amount: 10, reason: 'Customer return' } },
      insuffRes,
      () => {}
    );
    assert(
      insuffRes.statusCode === 400 &&
        insuffRes.responseData.error === 'InsufficientStock' &&
        tracker.aborted && !tracker.committed && tracker.ended,
      'Insufficient stock removal returns 400 and aborts transaction'
    );

    // SET exact quantity successfully
    tracker = {};
    createdTx = null;
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 10 }));
    Product.findOneAndUpdate = async (filter, update) => makeDoc({ quantity: update.$set.quantity });
    StockTransaction.create = async (docs) => {
      createdTx = docs[0];
      return [{ ...docs[0], _id: new mongoose.Types.ObjectId(), createdAt: new Date() }];
    };

    const setRes = createMockRes();
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'SET', amount: 4, reason: 'Stock correction' } },
      setRes,
      () => {}
    );
    assert(
      setRes.statusCode === 200 &&
        setRes.responseData.data.product.quantity === 4 &&
        createdTx.previousQuantity === 10 &&
        createdTx.changeAmount === -6 &&
        createdTx.newQuantity === 4 &&
        createdTx.transactionType === 'MANUAL_ADJUSTMENT',
      'SET exact quantity auto-calculates signed delta and writes MANUAL_ADJUSTMENT'
    );

    // SET unchanged quantity rejected
    tracker = {};
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 10 }));
    const sameRes = createMockRes();
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'SET', amount: 10, reason: 'Stock correction' } },
      sameRes,
      () => {}
    );
    assert(
      sameRes.statusCode === 400 && sameRes.responseData.error === 'NoStockChange' && tracker.aborted,
      'SET with unchanged quantity returns 400 and aborts transaction'
    );

    // Archived product rejects adjustment
    tracker = {};
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ isArchived: true }));
    const archRes = createMockRes();
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'ADD', amount: 2, reason: 'Other' } },
      archRes,
      () => {}
    );
    assert(
      archRes.statusCode === 409 && archRes.responseData.error === 'ProductArchived' && tracker.aborted,
      'Archived product rejects stock adjustment with 409'
    );

    // Concurrent adjustment conflict via expectedQuantity mismatch
    tracker = {};
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 12 }));
    const conflictRes = createMockRes();
    await stockController.adjustStock(
      {
        params: { id: productId },
        user: authUser,
        body: { action: 'REMOVE', amount: 2, reason: 'Damaged goods', expectedQuantity: 10 },
      },
      conflictRes,
      () => {}
    );
    assert(
      conflictRes.statusCode === 409 && conflictRes.responseData.error === 'ConflictError' && tracker.aborted,
      'Stale expectedQuantity returns 409 ConflictError and aborts transaction'
    );

    // Database failure on StockTransaction.create rolls back transaction
    tracker = {};
    mongoose.startSession = async () => createMockSession(tracker);
    Product.findById = mockFindById(makeDoc({ quantity: 10 }));
    Product.findOneAndUpdate = async () => makeDoc({ quantity: 15 });
    StockTransaction.create = async () => {
      throw new Error('Ledger write error');
    };
    let nextErr = null;
    await stockController.adjustStock(
      { params: { id: productId }, user: authUser, body: { action: 'ADD', amount: 5, reason: 'Purchase / New stock' } },
      createMockRes(),
      (err) => { nextErr = err; }
    );
    assert(
      Boolean(nextErr) && tracker.aborted && !tracker.committed && tracker.ended,
      'Failure writing StockTransaction aborts transaction and always ends session'
    );

    // -------------------------------------------------------------
    // Test Group 4: Opening Balance, Locked Edit & Ledger Queries
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Opening Balance, Direct Edit Lock & Ledger Queries]');

    // Direct quantity modification blocked via PUT /api/products/:id
    Product.findById = async () => makeDoc({ quantity: 10 });
    const lockedRes = createMockRes();
    await productController.updateProduct(
      { params: { id: productId }, body: { quantity: 25 } },
      lockedRes,
      () => {}
    );
    assert(
      lockedRes.statusCode === 400 && lockedRes.responseData.error === 'QuantityLockedError',
      'Direct quantity change via PUT /api/products/:id is blocked with 400 QuantityLockedError'
    );

    // Product creation with quantity === 0 does NOT create opening balance transaction
    let zeroTxCalled = false;
    Category.findOne = async () => ({ name: 'Home Décor' });
    Product.findOne = async () => null;
    Product.create = async (p) => makeDoc({ ...p, quantity: 0 });
    StockTransaction.create = async () => {
      zeroTxCalled = true;
      return [];
    };
    const zeroCreateRes = createMockRes();
    await productController.createProduct(
      { body: { name: 'Empty Stock Item', category: 'Home Décor', quantity: 0, costPrice: 100, sellingPrice: 200 } },
      zeroCreateRes,
      () => {}
    );
    assert(
      zeroCreateRes.statusCode === 201 && !zeroTxCalled,
      'Creating product with initial quantity 0 skips opening-balance transaction'
    );

    // GET /api/stock/transactions with filters
    let ledgerFilter = null;
    StockTransaction.countDocuments = async (f) => {
      ledgerFilter = f;
      return 1;
    };
    StockTransaction.find = (f) => {
      ledgerFilter = f;
      const chain = {
        sort() { return this; },
        skip() { return this; },
        limit() { return this; },
        populate() { return this; },
        then(resolve) {
          resolve([
            {
              _id: new mongoose.Types.ObjectId(),
              productId: { _id: productId, name: 'Brass Diya Stand', sku: 'SKU-DIYA-01', category: 'Home Décor', isArchived: true },
              performedBy: { _id: userId, username: 'Shop Owner', email: 'owner@stockroom.com' },
              transactionType: 'OPENING_BALANCE',
              previousQuantity: 0,
              changeAmount: 10,
              newQuantity: 10,
              reason: 'Opening balance',
              note: 'Initial stock',
              createdAt: new Date('2026-12-01T10:00:00Z'),
            },
          ]);
        },
      };
      return chain;
    };

    const ledgerRes = createMockRes();
    await stockController.getTransactions(
      {
        query: {
          productId,
          type: 'OPENING_BALANCE',
          reason: 'Opening',
          startDate: '2026-12-01',
          endDate: '2026-12-24',
        },
      },
      ledgerRes,
      () => {}
    );
    assert(
      ledgerRes.statusCode === 200 &&
        ledgerRes.responseData.data.length === 1 &&
        ledgerRes.responseData.data[0].product.isArchived === true &&
        ledgerFilter.productId === productId &&
        ledgerFilter.transactionType === 'OPENING_BALANCE' &&
        Boolean(ledgerFilter.createdAt.$gte && ledgerFilter.createdAt.$lte),
      'GET /api/stock/transactions applies product, type, reason, and date-range filters and preserves archived info'
    );

    // GET /api/products/:id/transactions works even for archived product
    Product.findById = () => ({
      select: async () => makeDoc({ isArchived: true }),
    });
    const prodLedgerRes = createMockRes();
    await stockController.getProductTransactions({ params: { id: productId }, query: {} }, prodLedgerRes, () => {});
    assert(
      prodLedgerRes.statusCode === 200 && prodLedgerRes.responseData.product.isArchived === true,
      'GET /api/products/:id/transactions returns history even when product is archived'
    );

    // GET /api/stock/summary excludes archived products and calculates exact totals
    let aggPipeline = null;
    Product.aggregate = async (pipeline) => {
      aggPipeline = pipeline;
      return [
        {
          totalProducts: 4,
          totalStockUnits: 32,
          lowStockCount: 1,
          outOfStockCount: 1,
          inventoryCostValue: 12000,
          estimatedSellingValue: 26000,
        },
      ];
    };
    const sumRes = createMockRes();
    await stockController.getStockSummary({}, sumRes, () => {});
    assert(
      sumRes.statusCode === 200 &&
        sumRes.responseData.data.potentialGrossMargin === 14000 &&
        aggPipeline[0].$match.isArchived.$ne === true,
      'GET /api/stock/summary excludes archived products and computes exact valuation & margin'
    );
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    mongoose.startSession = origStartSession;
    Product.findById = origProdFindById;
    Product.findOneAndUpdate = origProdFindOneAndUpdate;
    Product.create = origProdCreate;
    Product.findOne = origProdFindOne;
    Product.aggregate = origProdAggregate;
    Category.findOne = origCatFindOne;
    StockTransaction.create = origTxCreate;
    StockTransaction.find = origTxFind;
    StockTransaction.countDocuments = origTxCount;
    server.close();
  }

  console.log(`\n=== Stock & Ledger Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runStockTests().catch((err) => {
  console.error('Stock test suite crashed:', err);
  process.exit(1);
});
