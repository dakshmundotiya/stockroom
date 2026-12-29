const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_tax_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Sale, Settings, Product, StockTransaction, Customer, Counter, Expense } = require('../models');
const {
  validateGstin,
  validateHsnSac,
  validateGstRate,
  validateTaxSettings,
  calculateSaleTaxes,
} = require('../utils/tax');
const {
  SALE_NET_REVENUE_EXPR,
  SALE_OUTPUT_TAX_EXPR,
  computeProfitReport,
} = require('../utils/profit');
const settingsController = require('../controllers/settingsController');
const saleController = require('../controllers/saleController');
const reportController = require('../controllers/reportController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 19 GST & Tax Management Test Suite ===\n');

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`);
    pass++;
  } else {
    console.error(`  FAIL: ${message}`);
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

function roundMoney(v) {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

async function runTaxTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const origReadyState = mongoose.connection.readyState;
  const origStartSession = mongoose.startSession;
  const origSettingsFindOne = Settings.findOne;
  const origSettingsFindOneAndUpdate = Settings.findOneAndUpdate;
  const origSaleCount = Sale.countDocuments;
  const origSaleFind = Sale.find;
  const origSaleFindById = Sale.findById;
  const origSaleFindOne = Sale.findOne;
  const origSaleCreate = Sale.create;
  const origSaleAgg = Sale.aggregate;
  const origProductFindById = Product.findById;
  const origProductFindOneAndUpdate = Product.findOneAndUpdate;
  const origCustomerFindById = Customer.findById;
  const origCounterFindOneAndUpdate = Counter.findOneAndUpdate;
  const origTxInsertMany = StockTransaction.insertMany;
  const origExpAgg = Expense.aggregate;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Authentication Protection on GST Endpoints
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection]');
    for (const ep of [
      '/api/reports/gst',
      '/api/reports/export/gst-invoices',
      '/api/reports/export/gst-hsn',
    ]) {
      const r = await makeRequest(server, { method: 'GET', path: ep });
      assert(r.statusCode === 401, `Unauthenticated GET ${ep} returns 401`);
    }

    // -------------------------------------------------------------
    // Test Group 2: GSTIN, HSN/SAC, Rate & Pre-Enable Validation
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: GSTIN, HSN/SAC, Rate & Pre-Enable Validation]');
    assert(validateGstin('').value === '', 'Empty GSTIN accepted (optional)');
    assert(
      validateGstin('27abcde1234f1z5').value === '27ABCDE1234F1Z5' &&
        validateGstin('27abcde1234f1z5').stateCode === '27',
      'Lowercase valid GSTIN normalized to uppercase with stateCode 27'
    );
    assert(Boolean(validateGstin('27ABCDE1234F1Z').error), '14-char GSTIN rejected');
    assert(Boolean(validateGstin('99ABCDE1234F1Z5').error), 'Unknown state code prefix 99 rejected');
    assert(Boolean(validateGstin('27ABCDE1234F1X5').error), 'GSTIN missing Z at position 14 rejected');

    assert(validateHsnSac('').value === '', 'Empty HSN/SAC accepted (optional)');
    assert(validateHsnSac('6913').value === '6913', '4-digit HSN accepted');
    assert(validateHsnSac('691310').value === '691310', '6-digit HSN accepted');
    assert(validateHsnSac('69131000').value === '69131000', '8-digit HSN accepted');
    assert(Boolean(validateHsnSac('69131').error), '5-digit HSN rejected');
    assert(Boolean(validateHsnSac('69AB').error), 'Non-numeric HSN rejected');

    assert(validateGstRate(0, { required: true }).value === 0, '0% GST rate allowed');
    assert(validateGstRate(0.25, { required: true }).value === 0.25, '0.25% decimal GST rate allowed');
    assert(validateGstRate(12.5, { required: true }).value === 12.5, '12.5% decimal GST rate allowed');
    assert(validateGstRate(28, { required: true }).value === 28, '28% max GST rate allowed');
    assert(Boolean(validateGstRate(28.01).error), 'Rate > 28 rejected');
    assert(Boolean(validateGstRate(-1).error), 'Negative rate rejected');
    assert(Boolean(validateGstRate(12.345).error), 'Rate with 3 decimals rejected');
    assert(Boolean(validateGstRate(null, { required: true }).error), 'Missing rate rejected when required');

    assert(
      Boolean(validateTaxSettings({ gstEnabled: true, registrationType: 'NONE' }).error),
      'Cannot enable GST with registrationType NONE'
    );
    assert(
      Boolean(validateTaxSettings({ gstEnabled: true, registrationType: 'REGULAR', businessStateCode: '27' }).error),
      'Cannot enable GST without GSTIN'
    );
    assert(
      Boolean(
        validateTaxSettings({
          gstEnabled: true,
          registrationType: 'REGULAR',
          gstin: '27ABCDE1234F1Z5',
          businessStateCode: '29',
        }).error
      ),
      'Cannot enable GST when businessStateCode mismatches GSTIN prefix'
    );
    assert(
      Boolean(
        validateTaxSettings({
          gstEnabled: true,
          registrationType: 'REGULAR',
          gstin: '27ABCDE1234F1Z5',
          businessStateCode: '',
        }).error
      ),
      'Cannot enable GST without businessStateCode'
    );
    const validTaxCfg = validateTaxSettings(
      {
        gstEnabled: true,
        registrationType: 'REGULAR',
        gstin: '27abcde1234f1z5',
        businessStateCode: '27',
        defaultPricingMode: 'INCLUSIVE',
      },
      {},
      'Stockroom Boutique'
    );
    assert(
      !validTaxCfg.error &&
        validTaxCfg.value.gstEnabled === true &&
        validTaxCfg.value.gstin === '27ABCDE1234F1Z5' &&
        validTaxCfg.value.businessStateName === 'Maharashtra' &&
        validTaxCfg.value.legalBusinessName === 'Stockroom Boutique',
      'Valid REGULAR GST settings accepted with fallback legal name and resolved state name'
    );

    // -------------------------------------------------------------
    // Test Group 3: Calculation Engine — Disabled & Composition
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Disabled & Composition Scheme Rules]');
    const disabledRes = calculateSaleTaxes({
      items: [{ productId: 'p1', quantity: 2, unitPrice: 500, taxClassification: 'TAXABLE', gstRate: 18 }],
      discount: 100,
      taxSettings: { gstEnabled: false, registrationType: 'NONE' },
    });
    assert(
      disabledRes.subtotal === 1000 &&
        disabledRes.discount === 100 &&
        disabledRes.total === 900 &&
        disabledRes.taxSnapshot.gstApplied === false &&
        disabledRes.taxSnapshot.totalTax === 0 &&
        disabledRes.taxSnapshot.supplyType === 'NOT_APPLICABLE',
      'Disabled GST charges zero tax and sets gstApplied=false'
    );

    const compRes = calculateSaleTaxes({
      items: [{ productId: 'p1', quantity: 2, unitPrice: 500, taxClassification: 'TAXABLE', gstRate: 18 }],
      discount: 0,
      taxSettings: {
        gstEnabled: true,
        registrationType: 'COMPOSITION',
        gstin: '27ABCDE1234F1Z5',
        businessStateCode: '27',
        defaultPricingMode: 'EXCLUSIVE',
      },
    });
    assert(
      compRes.total === 1000 &&
        compRes.taxSnapshot.gstApplied === false &&
        compRes.taxSnapshot.registrationType === 'COMPOSITION' &&
        compRes.taxSnapshot.totalCgst === 0 &&
        compRes.taxSnapshot.totalSgst === 0 &&
        compRes.taxSnapshot.totalIgst === 0 &&
        compRes.taxSnapshot.totalTax === 0 &&
        compRes.items[0].gstApplicable === false,
      'COMPOSITION scheme NEVER charges separately collected regular GST even on EXCLUSIVE 18% taxable items'
    );

    // -------------------------------------------------------------
    // Test Group 4: Inclusive & Exclusive Intra/Inter-State + Odd Paisa
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Inclusive/Exclusive Intra-State & Inter-State Math]');
    const regSettings = {
      gstEnabled: true,
      registrationType: 'REGULAR',
      gstin: '27ABCDE1234F1Z5',
      businessStateCode: '27',
      defaultPricingMode: 'INCLUSIVE',
    };

    // Inclusive intra-state 18% on 118 -> taxable 100, tax 18 (9+9), grandTotal 118
    const inclIntra = calculateSaleTaxes({
      items: [{ productId: 'p1', quantity: 1, unitPrice: 118, taxClassification: 'TAXABLE', gstRate: 18 }],
      taxSettings: regSettings,
    });
    assert(
      inclIntra.taxSnapshot.gstApplied === true &&
        inclIntra.taxSnapshot.supplyType === 'INTRA_STATE' &&
        inclIntra.taxSnapshot.totalTaxableValue === 100 &&
        inclIntra.taxSnapshot.totalCgst === 9 &&
        inclIntra.taxSnapshot.totalSgst === 9 &&
        inclIntra.taxSnapshot.totalIgst === 0 &&
        inclIntra.taxSnapshot.totalTax === 18 &&
        inclIntra.total === 118,
      'Inclusive intra-state 18% on 118 => taxable 100, CGST 9, SGST 9, payable 118'
    );

    // Exclusive inter-state 18% on 100 -> taxable 100, IGST 18, grandTotal 118
    const exclInter = calculateSaleTaxes({
      items: [
        {
          productId: 'p1',
          quantity: 1,
          unitPrice: 100,
          taxClassification: 'TAXABLE',
          gstRate: 18,
          taxPricingMode: 'EXCLUSIVE',
        },
      ],
      taxSettings: regSettings,
      placeOfSupplyStateCode: '29',
    });
    assert(
      exclInter.taxSnapshot.supplyType === 'INTER_STATE' &&
        exclInter.taxSnapshot.placeOfSupplyStateCode === '29' &&
        exclInter.taxSnapshot.placeOfSupplyStateName === 'Karnataka' &&
        exclInter.taxSnapshot.totalTaxableValue === 100 &&
        exclInter.taxSnapshot.totalCgst === 0 &&
        exclInter.taxSnapshot.totalSgst === 0 &&
        exclInter.taxSnapshot.totalIgst === 18 &&
        exclInter.total === 118,
      'Exclusive inter-state (27->29) 18% on 100 => taxable 100, IGST 18, payable 118'
    );

    // Odd-paisa CGST/SGST split (5% exclusive on 1.00 = 0.05 -> 0.03 + 0.02 = 0.05)
    const oddPaisa = calculateSaleTaxes({
      items: [
        {
          productId: 'p1',
          quantity: 1,
          unitPrice: 1,
          taxClassification: 'TAXABLE',
          gstRate: 5,
          taxPricingMode: 'EXCLUSIVE',
        },
      ],
      taxSettings: regSettings,
    });
    assert(
      oddPaisa.taxSnapshot.totalTax === 0.05 &&
        roundMoney(oddPaisa.taxSnapshot.totalCgst + oddPaisa.taxSnapshot.totalSgst) === 0.05 &&
        oddPaisa.total === 1.05,
      'Odd-paisa CGST/SGST split reconciles exactly (0.03 + 0.02 === 0.05)'
    );

    // Decimal GST rate (0.25% exclusive on 1000 = 2.50 -> 1.25 + 1.25)
    const decRate = calculateSaleTaxes({
      items: [
        {
          productId: 'p1',
          quantity: 1,
          unitPrice: 1000,
          taxClassification: 'TAXABLE',
          gstRate: 0.25,
          taxPricingMode: 'EXCLUSIVE',
        },
      ],
      taxSettings: regSettings,
    });
    assert(
      decRate.taxSnapshot.totalTax === 2.5 &&
        decRate.taxSnapshot.totalCgst === 1.25 &&
        decRate.taxSnapshot.totalSgst === 1.25 &&
        decRate.items[0].cgstRate === 0.13 &&
        decRate.items[0].sgstRate === 0.12 &&
        roundMoney(decRate.items[0].cgstRate + decRate.items[0].sgstRate) === 0.25 &&
        decRate.total === 1002.5,
      'Decimal 0.25% GST rate splits cleanly without losing precision'
    );

    // -------------------------------------------------------------
    // Test Group 5: Mixed-Rate Cart + Proportional Discount Allocation
    // -------------------------------------------------------------
    console.log('\n[Test Group 5: Mixed-Rate Cart & Discount Reconciliation]');
    const mixed = calculateSaleTaxes({
      items: [
        { productId: 'p1', quantity: 1, unitPrice: 333.33, taxClassification: 'TAXABLE', gstRate: 5, taxPricingMode: 'INCLUSIVE', hsnSacCode: '6913' },
        { productId: 'p2', quantity: 1, unitPrice: 333.33, taxClassification: 'TAXABLE', gstRate: 18, taxPricingMode: 'EXCLUSIVE', hsnSacCode: '9405' },
        { productId: 'p3', quantity: 1, unitPrice: 100, taxClassification: 'NIL_RATED', gstRate: 0 },
        { productId: 'p4', quantity: 1, unitPrice: 100, taxClassification: 'EXEMPT', gstRate: null },
        { productId: 'p5', quantity: 1, unitPrice: 100, taxClassification: 'NON_GST', gstRate: null },
      ],
      discount: 100,
      taxSettings: regSettings,
    });
    const sumDisc = roundMoney(mixed.items.reduce((s, i) => s + i.discountAllocated, 0));
    const sumTaxable = roundMoney(mixed.items.reduce((s, i) => s + i.taxableValue, 0));
    const sumTax = roundMoney(mixed.items.reduce((s, i) => s + i.totalTax, 0));
    const allLinesBalanced = mixed.items.every(
      (i) =>
        roundMoney(i.taxableValue + i.totalTax) === i.linePayable &&
        roundMoney(i.cgstAmount + i.sgstAmount + i.igstAmount) === i.totalTax
    );
    assert(sumDisc === 100, `Allocated line discounts sum exactly to 100.00 (got ${sumDisc})`);
    assert(
      roundMoney(sumTaxable + sumTax) === mixed.total &&
        mixed.taxSnapshot.grandTotal === mixed.total &&
        mixed.taxSnapshot.totalTaxableValue === sumTaxable &&
        mixed.taxSnapshot.totalTax === sumTax,
      'Invoice totals reconcile: sum(taxable) + sum(tax) === grandTotal'
    );
    assert(allLinesBalanced, 'Every line item balances: taxable + tax === linePayable and cgst + sgst + igst === lineTax');
    assert(
      mixed.items[2].taxClassification === 'NIL_RATED' &&
        mixed.items[2].gstRate === 0 &&
        mixed.items[2].gstApplicable === false &&
        mixed.items[3].taxClassification === 'EXEMPT' &&
        mixed.items[3].gstRate === null &&
        mixed.items[3].gstApplicable === false &&
        mixed.items[4].taxClassification === 'NON_GST' &&
        mixed.items[4].gstRate === null &&
        mixed.items[4].gstApplicable === false,
      'NIL_RATED, EXEMPT, and NON_GST classifications remain distinct with zero tax'
    );

    const overDisc = calculateSaleTaxes({
      items: [{ productId: 'p1', quantity: 1, unitPrice: 100, taxClassification: 'TAXABLE', gstRate: 18 }],
      discount: 100.01,
      taxSettings: regSettings,
    });
    assert(Boolean(overDisc.error) && overDisc.errorType === 'InvalidDiscount', 'Discount exceeding subtotal rejected');

    // -------------------------------------------------------------
    // Test Group 6: Controller Integration — Settings & POST /api/sales
    // -------------------------------------------------------------
    console.log('\n[Test Group 6: Controller Integration (Settings & Backend-Authoritative POS)]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    mongoose.startSession = async () => ({
      startTransaction() {},
      commitTransaction: async () => {},
      abortTransaction: async () => {},
      endSession: async () => {},
    });

    // Reject enabling GST via PUT /api/settings without valid GSTIN/state
    Settings.findOne = () => {
      const p = Promise.resolve(null);
      p.lean = async () => null;
      p.session = async () => null;
      return p;
    };
    const badSettingsRes = createMockRes();
    await settingsController.updateSettings(
      { body: { taxSettings: { gstEnabled: true, registrationType: 'REGULAR' } } },
      badSettingsRes,
      (e) => { throw e; }
    );
    assert(badSettingsRes.statusCode === 400, 'PUT /api/settings rejects enabling GST without GSTIN and state code');

    // Mock active REGULAR GST settings + B2B customer + product for POST /api/sales
    const prodId = new mongoose.Types.ObjectId();
    const custId = new mongoose.Types.ObjectId();
    let savedSale = null;

    Settings.findOne = () => {
      const doc = {
        shopName: 'Decor Co',
        currency: 'INR',
        taxSettings: regSettings,
      };
      const p = Promise.resolve(doc);
      p.lean = async () => doc;
      p.session = async () => doc;
      return p;
    };
    Product.findById = () => ({
      session: async () => ({
        _id: prodId,
        name: 'Brass Lamp',
        sku: 'LAMP-1',
        category: 'Lighting',
        quantity: 10,
        sellingPrice: 1000,
        costPrice: 500,
        isArchived: false,
        hsnSacCode: '9405',
        taxClassification: 'TAXABLE',
        gstRate: 18,
        taxPricingMode: 'EXCLUSIVE',
      }),
    });
    Product.findOneAndUpdate = async () => ({ _id: prodId, quantity: 9 });
    Customer.findById = () => ({
      session: async () => ({
        _id: custId,
        name: 'Acme Interiors',
        phone: '9876543210',
        email: 'billing@acme.in',
        address: 'Bengaluru',
        gstin: '29ABCDE1234F1Z5',
        stateCode: '29',
        isArchived: false,
      }),
    });
    Counter.findOneAndUpdate = async () => ({ seq: 1 });
    Sale.findOne = () => ({ session: async () => null });
    Sale.findById = () => ({
      populate: async () => (savedSale ? { ...savedSale, _id: savedSale._id || new mongoose.Types.ObjectId(), createdAt: new Date() } : null),
    });
    Sale.create = async (docs) => {
      savedSale = { ...docs[0], _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
      return [savedSale];
    };
    StockTransaction.insertMany = async () => [{}];

    const saleRes = createMockRes();
    await saleController.createSale(
      {
        user: { _id: new mongoose.Types.ObjectId() },
        body: {
          items: [{ productId: String(prodId), quantity: 1 }],
          customerId: String(custId),
          paymentMethod: 'UPI',
          // Attempt to spoof tax values from client — MUST be ignored!
          taxSnapshot: { gstApplied: false, totalTax: 0, grandTotal: 1 },
          gstApplied: false,
          totalTax: 0,
        },
      },
      saleRes,
      (e) => { throw e; }
    );
    assert(saleRes.statusCode === 201 && Boolean(savedSale), 'POST /api/sales creates GST invoice');
    assert(
      savedSale.taxSnapshot.gstApplied === true &&
        savedSale.taxSnapshot.supplyType === 'INTER_STATE' &&
        savedSale.taxSnapshot.customerGstin === '29ABCDE1234F1Z5' &&
        savedSale.taxSnapshot.totalTaxableValue === 1000 &&
        savedSale.taxSnapshot.totalIgst === 180 &&
        savedSale.taxSnapshot.grandTotal === 1180 &&
        savedSale.total === 1180 &&
        savedSale.customerSnapshot.gstin === '29ABCDE1234F1Z5' &&
        savedSale.customerSnapshot.stateCode === '29',
      'Backend ignores spoofed client tax fields and freezes authoritative inter-state B2B taxSnapshot'
    );

    // -------------------------------------------------------------
    // Test Group 7: Profit Ex-GST Expressions & GST Report + CSV
    // -------------------------------------------------------------
    console.log('\n[Test Group 7: Profit Ex-GST Expression, GST Report & CSV Exports]');
    assert(
      SALE_NET_REVENUE_EXPR.$cond[0].$eq[0] === '$taxSnapshot.gstApplied' &&
        SALE_NET_REVENUE_EXPR.$cond[1].$ifNull[0] === '$taxSnapshot.totalTaxableValue' &&
        SALE_OUTPUT_TAX_EXPR.$cond[0].$eq[0] === '$taxSnapshot.gstApplied',
      'profit.js uses taxSnapshot.totalTaxableValue (ex-GST) when gstApplied is true'
    );

    // Verify computeProfitReport passes ex-GST revenue cleanly through pipeline
    let capturedSalePipeline = null;
    Sale.aggregate = async (pipeline) => {
      capturedSalePipeline = pipeline;
      if (pipeline.some((st) => st.$group && st.$group.outputTaxCollected)) {
        return [{ _id: 'INR', salesCount: 1, subtotal: 1000, discounts: 0, revenue: 1000, outputTaxCollected: 180, cogs: 500 }];
      }
      return [];
    };
    Expense.aggregate = async () => [];
    const profitRes = await computeProfitReport({
      range: { startDate: '2026-12-01', endDate: '2026-12-31', dateFilter: { $gte: new Date(), $lte: new Date() }, mongoTimezone: '+05:30' },
      groupBy: 'month',
    });
    assert(
      profitRes.summary.revenue === 1000 &&
        profitRes.summary.grossProfit === 500 &&
        capturedSalePipeline &&
        JSON.stringify(capturedSalePipeline).includes('taxSnapshot.totalTaxableValue'),
      'computeProfitReport uses ex-GST revenue (1000) and excludes 180 output GST liability'
    );

    // Mock GST report aggregations (separating GST, Non-GST/Composition, and Legacy)
    let gstAggCall = 0;
    Sale.aggregate = async () => {
      gstAggCall++;
      if (gstAggCall === 1) {
        return [{ _id: 'INR', invoiceCount: 2, b2bCount: 1, totalTaxableValue: 1500, totalCgst: 45, totalSgst: 45, totalIgst: 180, totalTax: 270, totalInvoiceValue: 1770 }];
      }
      if (gstAggCall === 2) {
        return [{ _id: { currency: 'INR', registrationType: 'COMPOSITION' }, invoiceCount: 1, totalValue: 400 }];
      }
      if (gstAggCall === 3) {
        return [{ _id: 'UNSPECIFIED', invoiceCount: 4, totalValue: 23400 }];
      }
      if (gstAggCall === 4) {
        return [{ _id: { currency: 'INR', taxClassification: 'TAXABLE', gstRate: 18 }, unitsSold: 3, taxableValue: 1500, cgstAmount: 45, sgstAmount: 45, igstAmount: 180, totalTax: 270 }];
      }
      return [{ _id: { currency: 'INR', hsnSacCode: '9405', taxClassification: 'TAXABLE', gstRate: 18 }, unitsSold: 3, taxableValue: 1500, cgstAmount: 45, sgstAmount: 45, igstAmount: 180, totalTax: 270 }];
    };
    const gstRes = createMockRes();
    await reportController.getGstReport({ query: { startDate: '2026-12-01', endDate: '2026-12-31' } }, gstRes, (e) => { throw e; });
    assert(
      gstRes.statusCode === 200 &&
        gstRes.responseData.data.byCurrency[0].totalTax === 270 &&
        gstRes.responseData.data.byCurrency[0].b2bCount === 1 &&
        gstRes.responseData.data.nonGstSales[0].registrationType === 'COMPOSITION' &&
        gstRes.responseData.data.legacyUnspecifiedSales[0].invoiceCount === 4 &&
        /not a statutory filing-ready/i.test(gstRes.responseData.data.disclaimer),
      'GET /api/reports/gst separates GST, Composition/Non-GST, and Legacy sales with operational disclaimer'
    );

    // Invalid supplyType filter rejected
    const badSupplyRes = createMockRes();
    await reportController.getGstReport({ query: { supplyType: 'BOGUS' } }, badSupplyRes, (e) => { throw e; });
    assert(badSupplyRes.statusCode === 400, 'GET /api/reports/gst rejects invalid supplyType');

    // CSV export: gst-invoices (UTF-8 BOM + formula guard)
    Sale.countDocuments = async () => 1;
    Sale.find = () => ({
      sort: async () => [
        {
          invoiceNumber: 'INV-20261225-0001',
          saleDate: new Date('2026-12-25T10:00:00Z'),
          currency: 'INR',
          customerSnapshot: { name: '=HYPERLINK("bad")' },
          taxSnapshot: {
            customerGstin: '29ABCDE1234F1Z5',
            placeOfSupplyStateCode: '29',
            placeOfSupplyStateName: 'Karnataka',
            supplyType: 'INTER_STATE',
            totalTaxableValue: 1000,
            totalCgst: 0,
            totalSgst: 0,
            totalIgst: 180,
            totalTax: 180,
            grandTotal: 1180,
          },
          total: 1180,
        },
      ],
    });
    const invCsvRes = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'gst-invoices' }, query: {} }, invCsvRes, (e) => { throw e; });
    const invCsv = String(invCsvRes.responseData || '');
    assert(
      invCsvRes.statusCode === 200 &&
        invCsv.startsWith('\uFEFF') &&
        invCsv.includes('Customer GSTIN') &&
        invCsv.includes('"\'=HYPERLINK') &&
        invCsv.includes('1180'),
      'CSV export gst-invoices emits UTF-8 BOM, headers, and guards formula injection'
    );

    // CSV export: gst-hsn
    gstAggCall = 0;
    const hsnCsvRes = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'gst-hsn' }, query: {} }, hsnCsvRes, (e) => { throw e; });
    const hsnCsv = String(hsnCsvRes.responseData || '');
    assert(
      hsnCsvRes.statusCode === 200 &&
        hsnCsv.startsWith('\uFEFF') &&
        hsnCsv.includes('HSN/SAC Code') &&
        hsnCsv.includes('9405'),
      'CSV export gst-hsn emits UTF-8 BOM and HSN summary rows'
    );
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    mongoose.startSession = origStartSession;
    Settings.findOne = origSettingsFindOne;
    Settings.findOneAndUpdate = origSettingsFindOneAndUpdate;
    Sale.countDocuments = origSaleCount;
    Sale.find = origSaleFind;
    Sale.findById = origSaleFindById;
    Sale.findOne = origSaleFindOne;
    Sale.create = origSaleCreate;
    Sale.aggregate = origSaleAgg;
    Product.findById = origProductFindById;
    Product.findOneAndUpdate = origProductFindOneAndUpdate;
    Customer.findById = origCustomerFindById;
    Counter.findOneAndUpdate = origCounterFindOneAndUpdate;
    StockTransaction.insertMany = origTxInsertMany;
    Expense.aggregate = origExpAgg;
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`\n=== Results: ${pass} passed, ${fail} failed ===`);
  process.exit(fail > 0 ? 1 : 0);
}

runTaxTests().catch((err) => {
  console.error('Unhandled test error:', err);
  process.exit(1);
});
