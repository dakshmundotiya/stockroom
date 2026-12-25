const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_dashboard_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Product, StockTransaction, Sale, Purchase, Customer, Expense, Settings } = require('../models');
const dashboardController = require('../controllers/dashboardController');
const stockController = require('../controllers/stockController');

console.log('=== Running Phase 11 Dashboard & Inventory Analytics Test Suite ===\n');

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

function makeRequest(server, { method, path }) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request({ hostname: '127.0.0.1', port, path, method }, (res) => {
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

async function runDashboardTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const origReadyState = mongoose.connection.readyState;
  const origProdAggregate = Product.aggregate;
  const origProdFind = Product.find;
  const origTxFind = StockTransaction.find;
  const origSaleAggregate = Sale.aggregate;
  const origSaleFind = Sale.find;
  const origPurchaseAggregate = Purchase.aggregate;
  const origPurchaseCount = Purchase.countDocuments;
  const origPurchaseFind = Purchase.find;
  const origCustomerCount = Customer.countDocuments;
  const origExpenseAgg = Expense.aggregate;
  const origSettingsFindOne = Settings.findOne;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection]');

    const unauthStats = await makeRequest(server, { method: 'GET', path: '/api/dashboard/stats' });
    assert(unauthStats.statusCode === 401, 'Unauthenticated GET /api/dashboard/stats returns 401');

    const unauthOverview = await makeRequest(server, { method: 'GET', path: '/api/dashboard/overview' });
    assert(unauthOverview.statusCode === 401, 'Unauthenticated GET /api/dashboard/overview returns 401');

    // Database unavailable check
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    const dbDownRes = createMockRes();
    await dashboardController.getDashboardOverview({}, dbDownRes, () => {});
    assert(dbDownRes.statusCode === 503 && dbDownRes.responseData.error === 'DatabaseUnavailable', 'Returns 503 when database is unavailable');

    // -------------------------------------------------------------
    // Test Group 2: Summary Calculations & Archived Exclusion
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Inventory Summary & Valuation Accuracy]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    let capturedPipelines = [];
    Product.aggregate = async (pipeline) => {
      capturedPipelines.push(pipeline);
      const groupId = pipeline[1]?.$group?._id;
      if (groupId === null) {
        return [
          {
            totalProducts: 6,
            totalStockUnits: 40,
            inStockCount: 3,
            lowStockCount: 2,
            outOfStockCount: 1,
            inventoryCostValue: 10000,
            estimatedSellingValue: 20000,
          },
        ];
      }
      return [
        {
          _id: 'Home Décor',
          productCount: 4,
          stockUnits: 30,
          costValue: 7500,
          sellingValue: 15000,
        },
        {
          _id: 'Aroma & Fragrance',
          productCount: 2,
          stockUnits: 10,
          costValue: 2500,
          sellingValue: 5000,
        },
      ];
    };

    const statsRes = createMockRes();
    await dashboardController.getDashboardStats({}, statsRes, () => {});
    const stats = statsRes.responseData.data;

    assert(statsRes.statusCode === 200, 'GET /api/dashboard/stats returns HTTP 200');
    assert(
      stats.totalProducts === 6 &&
        stats.totalStockUnits === 40 &&
        stats.inStockCount === 3 &&
        stats.lowStockCount === 2 &&
        stats.outOfStockCount === 1,
      'Summary returns exact active counts across stock statuses'
    );
    assert(
      stats.inventoryCostValue === 10000 &&
        stats.estimatedSellingValue === 20000 &&
        stats.potentialGrossMargin === 10000 &&
        stats.potentialGrossMarginPercent === 50,
      'Valuation & potential gross margin calculated accurately (₹10,000 / 50%)'
    );
    assert(
      capturedPipelines[0][0].$match.isArchived.$ne === true,
      'Summary aggregation strictly excludes archived products'
    );

    // Same calculation reused by GET /api/stock/summary
    const stockSumRes = createMockRes();
    await stockController.getStockSummary({}, stockSumRes, () => {});
    assert(
      JSON.stringify(stockSumRes.responseData.data) === JSON.stringify(stats),
      'GET /api/stock/summary and GET /api/dashboard/stats share identical calculation output'
    );

    // -------------------------------------------------------------
    // Test Group 3: Empty Catalog & Zero-Price Divide-by-Zero Safety
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Empty Catalog & Zero-Division Safety]');
    Product.aggregate = async () => [];
    const emptySummary = await stockController.computeActiveInventorySummary();
    assert(
      emptySummary.totalProducts === 0 &&
        emptySummary.totalStockUnits === 0 &&
        emptySummary.inStockCount === 0 &&
        emptySummary.lowStockCount === 0 &&
        emptySummary.outOfStockCount === 0 &&
        emptySummary.inventoryCostValue === 0 &&
        emptySummary.estimatedSellingValue === 0 &&
        emptySummary.potentialGrossMargin === 0 &&
        emptySummary.potentialGrossMarginPercent === 0,
      'Empty catalog returns zeros safely with no NaN or divide-by-zero'
    );

    const zeroCat = await dashboardController.computeCategoryDistribution(0);
    assert(Array.isArray(zeroCat) && zeroCat.length === 0, 'Empty category distribution returns empty array');

    // Category distribution with zero total units avoids divide-by-zero
    Product.aggregate = async () => [
      { _id: 'Lamps', productCount: 1, stockUnits: 0, costValue: 0, sellingValue: 0 },
    ];
    const zeroUnitCat = await dashboardController.computeCategoryDistribution(0);
    assert(zeroUnitCat[0].sharePct === 0 && zeroUnitCat[0].potentialGrossMargin === 0, 'Category with 0 stock units yields 0% share safely');

    // -------------------------------------------------------------
    // Test Group 4: Full Dashboard Overview Payload
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Full Overview Endpoint & Feeds]');

    const capturedProductFilters = [];
    const makeProductDoc = (attrs) =>
      new Product({
        _id: new mongoose.Types.ObjectId(),
        name: attrs.name,
        category: attrs.category,
        quantity: attrs.quantity,
        costPrice: attrs.costPrice,
        sellingPrice: attrs.sellingPrice,
        lowStockThreshold: attrs.lowStockThreshold || 5,
        isArchived: false,
      });

    const recentDocs = [
      makeProductDoc({ name: 'Brass Ganesha', category: 'Home Décor', quantity: 12, costPrice: 1000, sellingPrice: 2000 }),
    ];
    const alertDocs = [
      makeProductDoc({ name: 'Antique Lantern', category: 'Lamps', quantity: 0, costPrice: 500, sellingPrice: 1200 }),
      makeProductDoc({ name: 'Lotus Diffuser', category: 'Aroma', quantity: 2, costPrice: 300, sellingPrice: 700 }),
    ];

    Product.find = (filter) => {
      capturedProductFilters.push(filter);
      const isAlert = Boolean(filter.$expr);
      return {
        sort() { return this; },
        limit() { return Promise.resolve(isAlert ? alertDocs : recentDocs); },
      };
    };

    StockTransaction.find = () => ({
      sort() { return this; },
      limit() { return this; },
      populate() { return this; },
      then(resolve) {
        resolve([
          {
            _id: new mongoose.Types.ObjectId(),
            productId: { _id: new mongoose.Types.ObjectId(), name: 'Old Candle', sku: 'OLD-1', category: 'Candles', isArchived: true },
            performedBy: { _id: new mongoose.Types.ObjectId(), username: 'Owner', email: 'owner@stockroom.com' },
            transactionType: 'STOCK_REMOVED',
            previousQuantity: 5,
            changeAmount: -5,
            newQuantity: 0,
            reason: 'Damaged goods',
            note: 'Broken jar',
            createdAt: new Date('2026-12-20T10:00:00Z'),
          },
        ]);
      },
    });

    Sale.aggregate = async () => [
      { _id: null, todaySalesTotal: 2400, todaySalesCount: 2, todayUnitsSold: 3 },
    ];
    Sale.find = () => ({
      sort() { return this; },
      limit() { return this; },
      populate() { return this; },
      then(resolve) {
        resolve([
          {
            _id: new mongoose.Types.ObjectId(),
            invoiceNumber: 'INV-20261224-0001',
            items: [{ productId: new mongoose.Types.ObjectId(), name: 'Brass Lamp', quantity: 2, unitPrice: 1200, unitCost: 600, lineTotal: 2400, lineCost: 1200 }],
            subtotal: 2400,
            discount: 0,
            total: 2400,
            paymentMethod: 'UPI',
            paymentStatus: 'PAID',
            status: 'COMPLETED',
            customerName: 'Asha',
            saleDate: new Date('2026-12-24T09:00:00Z'),
            createdAt: new Date('2026-12-24T09:00:00Z'),
          },
        ]);
      },
    });
    Purchase.aggregate = async () => [{ _id: null, monthPurchaseSpend: 5000, monthReceivedCount: 2, monthUnitsReceived: 12 }];
    Purchase.countDocuments = async () => 1;
    Purchase.find = () => ({
      sort() { return this; },
      limit() { return this; },
      populate() { return this; },
      then(resolve) { resolve([]); },
    });
    Customer.countDocuments = async () => 7;
    Expense.aggregate = async () => [];
    Settings.findOne = () => ({ lean: async () => ({ currency: 'INR' }) });

    capturedPipelines = [];
    Product.aggregate = async (pipeline) => {
      capturedPipelines.push(pipeline);
      if (pipeline[1]?.$group?._id === null) {
        return [
          {
            totalProducts: 3,
            totalStockUnits: 14,
            inStockCount: 1,
            lowStockCount: 1,
            outOfStockCount: 1,
            inventoryCostValue: 13100,
            estimatedSellingValue: 26600,
          },
        ];
      }
      return [
        { _id: 'Home Décor', productCount: 1, stockUnits: 12, costValue: 12000, sellingValue: 24000 },
        { _id: 'Aroma', productCount: 1, stockUnits: 2, costValue: 600, sellingValue: 1400 },
        { _id: 'Lamps', productCount: 1, stockUnits: 0, costValue: 500, sellingValue: 1200 },
      ];
    };

    const overviewRes = createMockRes();
    await dashboardController.getDashboardOverview({}, overviewRes, () => {});
    const ov = overviewRes.responseData.data;

    assert(overviewRes.statusCode === 200 && overviewRes.responseData.success === true, 'GET /api/dashboard/overview returns HTTP 200');
    assert(
      ov.stockDistribution.length === 3 &&
        ov.stockDistribution[0].count === 1 &&
        ov.stockDistribution[1].count === 1 &&
        ov.stockDistribution[2].count === 1,
      'stockDistribution includes In Stock, Low Stock, and Out of Stock counts'
    );
    assert(
      ov.categoryDistribution.length === 3 &&
        ov.categoryDistribution[0].category === 'Home Décor' &&
        ov.categoryDistribution[0].potentialGrossMargin === 12000 &&
        ov.categoryDistribution[0].sharePct === 85.7,
      'categoryDistribution calculates per-category valuation, margin, and share %'
    );
    assert(
      capturedProductFilters.every((f) => f.isArchived && f.isArchived.$ne === true),
      'recentProducts and lowStockAlerts strictly exclude archived products'
    );
    assert(
      ov.recentProducts.length === 1 && ov.lowStockAlerts.length === 2,
      'Overview returns recent active products and low/out-of-stock alerts'
    );
    assert(
      ov.recentActivity.length === 1 && ov.recentActivity[0].product.isArchived === true,
      'recentActivity pulls from StockTransaction ledger and preserves archived product indicator'
    );
    assert(
      capturedPipelines.every((p) => p[0].$match.isArchived.$ne === true),
      'Every dashboard aggregation excludes archived products'
    );
    assert(
      ov.salesSummary?.todaySalesTotal === 2400 &&
        ov.salesSummary?.todaySalesCount === 2 &&
        ov.recentSales?.length === 1 &&
        ov.recentSales[0].invoiceNumber === 'INV-20261224-0001',
      'Overview includes today sales revenue summary and recent sales feed'
    );
    assert(
      ov.customerSummary?.totalActiveCustomers === 7 &&
        ov.customerSummary?.newCustomersThisMonth === 7,
      'Overview includes compact customerSummary separate from inventory valuation'
    );
    assert(
      ov.profitSummary?.storeCurrency === 'INR' &&
        ov.profitSummary?.month?.combinedProfitSafe === true &&
        ov.profitSummary?.today !== undefined,
      'Overview includes profitSummary with before-tax operational profit metrics'
    );
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Product.aggregate = origProdAggregate;
    Product.find = origProdFind;
    StockTransaction.find = origTxFind;
    Sale.aggregate = origSaleAggregate;
    Sale.find = origSaleFind;
    Purchase.aggregate = origPurchaseAggregate;
    Purchase.countDocuments = origPurchaseCount;
    Purchase.find = origPurchaseFind;
    Customer.countDocuments = origCustomerCount;
    Expense.aggregate = origExpenseAgg;
    Settings.findOne = origSettingsFindOne;
    server.close();
  }

  console.log(`\n=== Dashboard Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runDashboardTests().catch((err) => {
  console.error('Dashboard test suite crashed:', err);
  process.exit(1);
});
