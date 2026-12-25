const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_reports_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Product, Sale, Customer, Expense, StockTransaction, Settings } = require('../models');
const reportController = require('../controllers/reportController');
const { buildCsv, escapeCsvField } = require('../utils/csv');

console.log('=== Running Phase 15 Reports & Data Export Test Suite ===\n');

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
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path, method }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, raw }));
    });
    req.on('error', reject);
    req.end();
  });
}

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    responseData: null,
    headers,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.responseData = data;
      return this;
    },
    send(body) {
      this.responseData = body;
      return this;
    },
  };
}

async function runReportTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const origReadyState = mongoose.connection.readyState;
  const origSettingsFindOne = Settings.findOne;
  const origSaleAgg = Sale.aggregate;
  const origSaleFind = Sale.find;
  const origSaleCount = Sale.countDocuments;
  const origProdAgg = Product.aggregate;
  const origProdFind = Product.find;
  const origProdCount = Product.countDocuments;
  const origTxAgg = StockTransaction.aggregate;
  const origTxFind = StockTransaction.find;
  const origTxCount = StockTransaction.countDocuments;
  const origCustCount = Customer.countDocuments;
  const origExpAgg = Expense.aggregate;
  const origExpCount = Expense.countDocuments;
  const origExpFind = Expense.find;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Authentication Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection]');
    for (const ep of [
      '/api/reports/sales',
      '/api/reports/best-sellers',
      '/api/reports/inventory',
      '/api/reports/stock-movements',
      '/api/reports/export/sales',
    ]) {
      const r = await makeRequest(server, { method: 'GET', path: ep });
      assert(r.statusCode === 401, `Unauthenticated GET ${ep} returns 401`);
    }

    // -------------------------------------------------------------
    // Test Group 2: Timezone-Aware Inclusive Date Boundaries & Validation
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Timezone-Aware Date Parsing & Validation]');
    const istRange = reportController.parseDateRange({
      startDate: '2026-12-24',
      endDate: '2026-12-24',
      tzOffset: '-330', // IST UTC+05:30
    });
    assert(
      !istRange.error &&
        istRange.mongoTimezone === '+05:30' &&
        istRange.startUtc.toISOString() === '2026-12-23T18:30:00.000Z' &&
        istRange.endUtc.toISOString() === '2026-12-24T18:29:59.999Z',
      'IST date range covers exact inclusive 24h day (00:00:00.000 to 23:59:59.999 IST)'
    );

    const badCalendar = reportController.parseDateRange({ startDate: '2026-02-31' });
    assert(Boolean(badCalendar.error), 'Invalid calendar date (2026-02-31) rejected');

    const reversedRange = reportController.parseDateRange({ startDate: '2026-12-25', endDate: '2026-12-20' });
    assert(Boolean(reversedRange.error), 'Reversed date range (startDate > endDate) rejected');

    const badTz = reportController.parseDateRange({ tzOffset: '9999' });
    assert(Boolean(badTz.error), 'Out-of-bounds tzOffset rejected');

    // -------------------------------------------------------------
    // Test Group 3: CSV Escaping & Formula-Injection Protection
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Safe CSV Builder & Formula-Injection Protection]');
    assert(escapeCsvField('=SUM(A1:A10)') === "'=SUM(A1:A10)", 'Leading = prefixed with apostrophe');
    assert(escapeCsvField('+1+1') === "'+1+1", 'Leading + string prefixed with apostrophe');
    assert(escapeCsvField('-cmd|calc') === "'-cmd|calc", 'Leading - string prefixed with apostrophe');
    assert(escapeCsvField('@HYPERLINK("x")') === '"\'@HYPERLINK(""x"")"', 'Leading @ with quotes escaped & prefixed');
    assert(escapeCsvField('Home, "Décor"\nLine2') === '"Home, ""Décor""\nLine2"', 'RFC 4180 quotes commas, quotes, newlines, and Unicode');
    assert(escapeCsvField(-12) === '-12', 'Legitimate negative integer number is NOT prefixed with apostrophe');
    assert(escapeCsvField(-45.75) === '-45.75', 'Legitimate negative decimal number is NOT prefixed');
    assert(escapeCsvField(0) === '0', 'Zero number emits plain 0');

    const sampleCsv = buildCsv(
      [{ header: 'Name', key: 'name' }, { header: 'Change', key: 'change' }],
      [{ name: '=1+1', change: -5 }]
    );
    assert(sampleCsv.startsWith('\uFEFFName,Change\r\n\'=1+1,-5'), 'buildCsv emits UTF-8 BOM, CRLF rows, formula guard, and raw negative number');

    // -------------------------------------------------------------
    // Test Group 4: Sales Report, Empty State & Validation
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Sales Report & Grouping]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    Settings.findOne = () => ({ lean: async () => ({ currency: 'USD' }) });

    const badGroupRes = createMockRes();
    await reportController.getSalesReport({ query: { groupBy: 'decade' } }, badGroupRes, () => {});
    assert(badGroupRes.statusCode === 400, 'Invalid groupBy rejected with 400');

    Sale.aggregate = async () => [];
    const emptySalesRes = createMockRes();
    await reportController.getSalesReport({ query: { startDate: '2026-12-01', endDate: '2026-12-24' } }, emptySalesRes, () => {});
    const es = emptySalesRes.responseData.data;
    assert(
      emptySalesRes.statusCode === 200 &&
        es.currency === 'USD' &&
        es.summary.grossRevenue === 0 &&
        es.summary.averageOrderValue === 0 &&
        es.timeSeries.length === 0 &&
        es.paymentBreakdown.length === 4,
      'Empty sales report returns safe zeros, 4 payment buckets, and currency setting'
    );

    const capturedSalesPipelines = [];
    Sale.aggregate = async (pipeline) => {
      capturedSalesPipelines.push(pipeline);
      const groupId = pipeline[1]?.$group?._id;
      if (groupId === null) {
        return [{ grossRevenue: 1500, subtotal: 1600, totalDiscount: 100, salesCount: 3, unitsSold: 7 }];
      }
      if (groupId === '$paymentMethod') {
        return [
          { _id: 'CASH', total: 500, salesCount: 1 },
          { _id: 'UPI', total: 1000, salesCount: 2 },
        ];
      }
      return [{ _id: '2026-12-24', revenue: 1500, discount: 100, salesCount: 3, unitsSold: 7 }];
    };

    const salesRes = createMockRes();
    await reportController.getSalesReport(
      { query: { startDate: '2026-12-24', endDate: '2026-12-24', tzOffset: '-330', groupBy: 'month' } },
      salesRes,
      () => {}
    );
    const sr = salesRes.responseData.data;
    const seriesFmt = capturedSalesPipelines.find((p) => p[1]?.$group?._id?.$dateToString)?.[1]?.$group?._id?.$dateToString;
    assert(
      salesRes.statusCode === 200 &&
        sr.summary.grossRevenue === 1500 &&
        sr.summary.averageOrderValue === 500 &&
        sr.paymentBreakdown.find((p) => p.paymentMethod === 'UPI').sharePct === 66.7 &&
        seriesFmt?.format === '%Y-%m' &&
        seriesFmt?.timezone === '+05:30',
      'Sales report computes revenue, AOV, payment shares, month bucket, and timezone offset'
    );

    // -------------------------------------------------------------
    // Test Group 5: Best Sellers (Snapshot Integrity)
    // -------------------------------------------------------------
    console.log('\n[Test Group 5: Best Sellers Historical Snapshots]');
    Sale.aggregate = async (pipeline) => {
      const hasLookup = pipeline.some((s) => s.$lookup);
      if (hasLookup) {
        return [
          {
            _id: new mongoose.Types.ObjectId(),
            name: 'Archived Brass Bell',
            sku: 'BELL-OLD',
            category: 'Home Décor',
            unitsSold: 12,
            revenue: 6000,
            ordersCount: 4,
            isArchived: true,
            productDeleted: false,
          },
        ];
      }
      return [{ totalLineRevenue: 10000, totalUnitsSold: 20 }];
    };
    const bestRes = createMockRes();
    await reportController.getBestSellersReport({ query: { sortBy: 'revenue', limit: '10' } }, bestRes, () => {});
    const bestItem = bestRes.responseData.data.items[0];
    assert(
      bestRes.statusCode === 200 &&
        bestItem.name === 'Archived Brass Bell' &&
        bestItem.sku === 'BELL-OLD' &&
        bestItem.isArchived === true &&
        bestItem.revenueSharePct === 60,
      'Best sellers preserve historical Sale.items snapshot while surfacing archived flag'
    );

    // -------------------------------------------------------------
    // Test Group 6: Inventory Report (Active vs Archived Separation)
    // -------------------------------------------------------------
    console.log('\n[Test Group 6: Inventory Valuation Separation]');
    let lastProdFilter = null;
    Product.aggregate = async (pipeline) => {
      const match = pipeline[0]?.$match || {};
      if (match.isArchived === true) {
        return [{ archivedProductCount: 2, archivedStockUnits: 5, archivedCostValue: 1000 }];
      }
      if (pipeline[1]?.$group?._id === null) {
        return [{ totalProducts: 4, totalStockUnits: 20, inStockCount: 3, lowStockCount: 1, outOfStockCount: 0, inventoryCostValue: 8000, estimatedSellingValue: 16000 }];
      }
      return [{ _id: 'Candles', productCount: 4, stockUnits: 20, costValue: 8000, sellingValue: 16000 }];
    };
    Product.countDocuments = async (f) => {
      lastProdFilter = f;
      return 6;
    };
    Product.find = () => ({
      sort() { return this; },
      skip() { return this; },
      limit() { return Promise.resolve([]); },
    });

    const invRes = createMockRes();
    await reportController.getInventoryReport({ query: { includeArchived: 'true', category: 'Candles' } }, invRes, () => {});
    const inv = invRes.responseData.data;
    assert(
      invRes.statusCode === 200 &&
        inv.activeSummary.inventoryCostValue === 8000 &&
        inv.archivedSummary.archivedProductCount === 2 &&
        inv.archivedSummary.archivedCostValue === 1000 &&
        lastProdFilter.category === 'Candles' &&
        lastProdFilter.isArchived === undefined,
      'Inventory report keeps active valuation separate from archived totals even when includeArchived=true'
    );

    // -------------------------------------------------------------
    // Test Group 7: Stock Movements Report
    // -------------------------------------------------------------
    console.log('\n[Test Group 7: Stock Movements Report]');
    StockTransaction.aggregate = async () => [
      { _id: 'SALE', count: 3, unitsAdded: 0, unitsRemoved: 5 },
      { _id: 'STOCK_ADDED', count: 1, unitsAdded: 10, unitsRemoved: 0 },
    ];
    StockTransaction.countDocuments = async () => 4;
    StockTransaction.find = () => ({
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      populate() { return this; },
      then(resolve) { resolve([]); },
    });

    const movRes = createMockRes();
    await reportController.getStockMovementsReport({ query: { type: 'SALE', startDate: '2026-12-01', endDate: '2026-12-24' } }, movRes, () => {});
    const mov = movRes.responseData.data;
    assert(
      movRes.statusCode === 200 &&
        mov.byType.length === 6 &&
        mov.totals.totalUnitsAdded === 10 &&
        mov.totals.totalUnitsRemoved === 5,
      'Stock movement report aggregates all 6 transaction types accurately'
    );

    // -------------------------------------------------------------
    // Test Group 8: CSV Exports, Filter Parity & Explicit Row Limit
    // -------------------------------------------------------------
    console.log('\n[Test Group 8: CSV Exports & Row Limit Enforcement]');
    const badDatasetRes = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'secret' }, query: {} }, badDatasetRes, () => {});
    assert(badDatasetRes.statusCode === 400, 'Unknown CSV export dataset rejected with 400');

    // Explicit 413 when > MAX_EXPORT_ROWS (never silently truncates!)
    Sale.countDocuments = async () => reportController.MAX_EXPORT_ROWS + 5;
    const tooLargeRes = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'sales' }, query: {} }, tooLargeRes, () => {});
    assert(
      tooLargeRes.statusCode === 413 && tooLargeRes.responseData.error === 'ExportLimitExceeded',
      'Sales CSV export rejects > 10,000 rows with explicit 413 ExportLimitExceeded (no silent truncation)'
    );

    // Export respects filters and produces safe CSV headers + formula protection + raw numbers
    let exportSaleFilter = null;
    Sale.countDocuments = async (f) => {
      exportSaleFilter = f;
      return 1;
    };
    Sale.find = () => ({
      sort() { return this; },
      populate: async () => [
        {
          invoiceNumber: 'INV-20261224-0001',
          saleDate: new Date('2026-12-24T06:00:00Z'),
          customerName: '=EVIL()',
          customerPhone: '9876543210',
          items: [{ quantity: 2 }],
          subtotal: 500,
          discount: 50,
          total: 450,
          paymentMethod: 'CASH',
          paymentStatus: 'PAID',
          createdBy: { username: 'Owner' },
          note: 'Gift wrap, "urgent"',
        },
      ],
    });

    const csvRes = createMockRes();
    await reportController.exportCsvReport(
      { params: { dataset: 'sales' }, query: { startDate: '2026-12-24', endDate: '2026-12-24', tzOffset: '-330', paymentMethod: 'CASH' } },
      csvRes,
      () => {}
    );
    assert(
      csvRes.statusCode === 200 &&
        exportSaleFilter.paymentMethod === 'CASH' &&
        exportSaleFilter.saleDate.$lte.toISOString() === '2026-12-24T18:29:59.999Z' &&
        csvRes.headers['content-type'] === 'text/csv; charset=utf-8' &&
        csvRes.headers['x-content-type-options'] === 'nosniff' &&
        csvRes.responseData.startsWith('\uFEFF') &&
        csvRes.responseData.includes("'=EVIL()") &&
        csvRes.responseData.includes('"Gift wrap, ""urgent"""'),
      'Sales CSV export respects filters, sets safe headers, escapes quotes, and guards formulas'
    );

    // Transactions CSV preserves legitimate negative numbers
    StockTransaction.countDocuments = async () => 1;
    StockTransaction.find = () => ({
      sort() { return this; },
      populate() { return this; },
      then(resolve) {
        resolve([
          {
            createdAt: new Date('2026-12-24T06:00:00Z'),
            productId: { name: 'Brass Lamp', sku: 'LMP-1', isArchived: false },
            transactionType: 'SALE',
            previousQuantity: 10,
            changeAmount: -3,
            newQuantity: 7,
            invoiceNumber: 'INV-20261224-0001',
            reason: 'Sale',
            note: '',
            performedBy: { username: 'Owner' },
          },
        ]);
      },
    });
    const txCsvRes = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'transactions' }, query: {} }, txCsvRes, () => {});
    assert(
      txCsvRes.statusCode === 200 && txCsvRes.responseData.includes(',10,-3,7,'),
      'Transactions CSV export preserves negative numeric changeAmount (-3) without quote prefix'
    );

    // -------------------------------------------------------------
    // Test Group 6: Customers Report & CSV Export (Phase 17)
    // -------------------------------------------------------------
    console.log('\n[Test Group 6: Customers Report & CSV Export]');
    const custIdA = new mongoose.Types.ObjectId();
    Sale.aggregate = async (pipeline) => {
      const isSplit = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.$cond);
      if (isSplit) {
        return [
          { _id: 'registered', salesCount: 3, salesTotal: 4500 },
          { _id: 'walk_in', salesCount: 2, salesTotal: 900 },
        ];
      }
      return [
        {
          _id: custIdA,
          orderCount: 3,
          unitsPurchased: 7,
          totalSpending: 4500,
          lastPurchaseDate: new Date('2026-12-24T09:00:00Z'),
          snapshotName: '=SUM(A1)',
          name: 'Asha Old',
          phone: '9876543210',
          email: 'asha@example.com',
          isArchived: true,
        },
      ];
    };
    Customer.countDocuments = async () => 2;

    const custRepRes = createMockRes();
    await reportController.getCustomersReport(
      { query: { startDate: '2026-12-01', endDate: '2026-12-31', tzOffset: '-330' } },
      custRepRes,
      () => {}
    );
    const cr = custRepRes.responseData.data;
    assert(
      custRepRes.statusCode === 200 &&
        cr.summary.registeredCustomersInRange === 1 &&
        cr.summary.newCustomersCount === 2 &&
        cr.summary.repeatCustomersCount === 1 &&
        cr.summary.registeredSalesTotal === 4500 &&
        cr.summary.walkInSalesTotal === 900 &&
        cr.topCustomers[0].isArchived === true &&
        cr.topCustomers[0].averageOrderValue === 1500,
      'GET /api/reports/customers returns split summary, archived buyer reconciliation & AOV'
    );

    const custCsvRes = createMockRes();
    await reportController.exportCsvReport(
      { params: { dataset: 'customers' }, query: { startDate: '2026-12-01', endDate: '2026-12-31', tzOffset: '-330' } },
      custCsvRes,
      () => {}
    );
    assert(
      custCsvRes.statusCode === 200 &&
        custCsvRes.responseData.startsWith('\uFEFF') &&
        custCsvRes.responseData.includes("'=SUM(A1)") &&
        custCsvRes.responseData.includes('4500'),
      'Customers CSV export includes UTF-8 BOM and guards formula injection'
    );

    // -------------------------------------------------------------
    // Test Group 7: Profit Report & CSV Exports (Phase 18)
    // -------------------------------------------------------------
    console.log('\n[Test Group 7: Profit Report & CSV Exports]');
    Settings.findOne = () => ({ lean: async () => ({ currency: 'INR' }) });
    Sale.aggregate = async (pipeline) => {
      const isSeries = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.period);
      if (isSeries) {
        return [{ _id: { period: '2026-12', currency: 'INR' }, salesCount: 2, subtotal: 1000, discounts: 100, revenue: 900, cogs: 500 }];
      }
      return [{ _id: 'INR', salesCount: 2, subtotal: 1000, discounts: 100, revenue: 900, cogs: 500 }];
    };
    Expense.aggregate = async (pipeline) => {
      const isSeries = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.period);
      if (isSeries) return [{ _id: { period: '2026-12', currency: 'INR' }, total: 1200, count: 1 }];
      if (pipeline.some((s) => s.$group && s.$group._id && s.$group._id.category)) {
        return [{ _id: { currency: 'INR', category: 'Rent' }, total: 1200, count: 1 }];
      }
      if (pipeline.some((s) => s.$group && s.$group._id && s.$group._id.paymentMethod)) {
        return [{ _id: { currency: 'INR', paymentMethod: 'UPI' }, total: 1200, count: 1 }];
      }
      return [{ _id: 'INR', total: 1200, count: 1 }];
    };

    const profitRes = createMockRes();
    await reportController.getProfitReport(
      { query: { startDate: '2026-12-01', endDate: '2026-12-31', tzOffset: '-330', groupBy: 'month' } },
      profitRes, () => {}
    );
    assert(
      profitRes.statusCode === 200 &&
        profitRes.responseData.data.summary.grossProfit === 400 &&
        profitRes.responseData.data.summary.netOperatingProfit === -800 &&
        profitRes.responseData.data.combinedProfitSafe === true,
      'GET /api/reports/profit calculates Gross Profit (400) and Net Operating Loss (-800)'
    );

    const profitCsvRes = createMockRes();
    await reportController.exportCsvReport(
      { params: { dataset: 'profit-summary' }, query: { startDate: '2026-12-01', endDate: '2026-12-31', tzOffset: '-330', groupBy: 'month' } },
      profitCsvRes, () => {}
    );
    assert(
      profitCsvRes.statusCode === 200 &&
        profitCsvRes.responseData.includes('Net Operating Profit (before tax)') &&
        profitCsvRes.responseData.includes(',-800,'),
      'profit-summary CSV preserves negative net operating profit (-800) without quote prefix'
    );

    // Mixed-currency safety test in profit-summary CSV (store INR + USD expense)
    Expense.aggregate = async (pipeline) => {
      const isSeries = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.period);
      if (isSeries) return [{ _id: { period: '2026-12', currency: 'USD' }, total: 25, count: 1 }];
      if (pipeline.some((s) => s.$group && s.$group._id && s.$group._id.category)) {
        return [{ _id: { currency: 'USD', category: 'Marketing' }, total: 25, count: 1 }];
      }
      if (pipeline.some((s) => s.$group && s.$group._id && s.$group._id.paymentMethod)) {
        return [{ _id: { currency: 'USD', paymentMethod: 'CARD' }, total: 25, count: 1 }];
      }
      return [{ _id: 'USD', total: 25, count: 1 }];
    };
    const mixedCsvRes = createMockRes();
    await reportController.exportCsvReport(
      { params: { dataset: 'profit-summary' }, query: { startDate: '2026-12-01', endDate: '2026-12-31', tzOffset: '-330', groupBy: 'month' } },
      mixedCsvRes, () => {}
    );
    assert(
      mixedCsvRes.statusCode === 200 && mixedCsvRes.responseData.includes('MIXED_CURRENCIES_NOT_COMBINED'),
      'profit-summary CSV refuses to combine mixed INR and USD profit figures'
    );

    // Unclassified legacy sales test in profit-summary CSV
    Sale.aggregate = async (pipeline) => {
      const isSeries = pipeline.some((s) => s.$group && s.$group._id && s.$group._id.period);
      if (isSeries) {
        return [{ _id: { period: '2026-12', currency: 'UNSPECIFIED' }, salesCount: 4, subtotal: 23499, discounts: 99, revenue: 23400, cogs: 12150 }];
      }
      return [{ _id: 'UNSPECIFIED', salesCount: 4, subtotal: 23499, discounts: 99, revenue: 23400, cogs: 12150 }];
    };
    Expense.aggregate = async () => [];
    const unclassCsvRes = createMockRes();
    await reportController.exportCsvReport(
      { params: { dataset: 'profit-summary' }, query: { startDate: '2026-12-01', endDate: '2026-12-31', tzOffset: '-330', groupBy: 'month' } },
      unclassCsvRes, () => {}
    );
    assert(
      unclassCsvRes.statusCode === 200 &&
        unclassCsvRes.responseData.includes('Unclassified Sales Count') &&
        unclassCsvRes.responseData.includes('UNSPECIFIED_SALES_NOT_COMBINED') &&
        unclassCsvRes.responseData.includes('23400'),
      'profit-summary CSV exposes UNSPECIFIED sales separately and suppresses combined profit'
    );

    Expense.countDocuments = async () => 1;
    Expense.find = () => ({
      sort() { return this; },
      populate() { return this; },
      then(resolve) {
        resolve([{
          title: '=HACK()',
          category: 'Rent',
          expenseDate: new Date('2026-12-10T00:00:00Z'),
          currency: 'INR',
          amount: 1200,
          paymentMethod: 'UPI',
          referenceNumber: 'REF-1',
          description: '',
          notes: '',
          isArchived: false,
          editHistory: [],
          createdBy: { username: 'Owner' },
        }]);
      },
    });
    const expCsvRes = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'expenses' }, query: {} }, expCsvRes, () => {});
    assert(
      expCsvRes.statusCode === 200 &&
        expCsvRes.responseData.startsWith('\uFEFF') &&
        expCsvRes.responseData.includes("'=HACK()"),
      'expenses CSV export includes UTF-8 BOM and guards formula injection'
    );
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Settings.findOne = origSettingsFindOne;
    Sale.aggregate = origSaleAgg;
    Sale.find = origSaleFind;
    Sale.countDocuments = origSaleCount;
    Product.aggregate = origProdAgg;
    Product.find = origProdFind;
    Product.countDocuments = origProdCount;
    StockTransaction.aggregate = origTxAgg;
    StockTransaction.find = origTxFind;
    StockTransaction.countDocuments = origTxCount;
    Customer.countDocuments = origCustCount;
    Expense.aggregate = origExpAgg;
    Expense.countDocuments = origExpCount;
    Expense.find = origExpFind;
    server.close();
  }

  console.log(`\n=== Reports & Export Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runReportTests().catch((err) => {
  console.error('Reports test suite crashed:', err);
  process.exit(1);
});
