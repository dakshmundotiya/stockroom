const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_barcodes_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Product, Category, Counter, Settings } = require('../models');
const {
  computeEan13CheckDigit,
  buildInternalEan13,
  buildInternalCode128,
  validateEan13,
  validateCode128,
  detectAndValidateBarcode,
  normalizeScanCode,
  validateBarcodeSettings,
  generateUniqueBarcode,
} = require('../utils/barcode');
const productController = require('../controllers/productController');
const settingsController = require('../controllers/settingsController');
const reportController = require('../controllers/reportController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 20 Barcode & QR Code Management Test Suite ===\n');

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
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.responseData = data; return this; },
    send(body) { this.responseData = body; return this; },
  };
}

async function runBarcodeTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const origReadyState = mongoose.connection.readyState;
  const origProdFind = Product.find;
  const origProdFindOne = Product.findOne;
  const origProdFindById = Product.findById;
  const origProdFindOneAndUpdate = Product.findOneAndUpdate;
  const origProdFindByIdAndUpdate = Product.findByIdAndUpdate;
  const origProdCount = Product.countDocuments;
  const origProdCreate = Product.create;
  const origCatFindOne = Category.findOne;
  const origCounterUpdate = Counter.findOneAndUpdate;
  const origSettingsFindOne = Settings.findOne;
  const origSettingsUpdate = Settings.findOneAndUpdate;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection]');
    const fakeId = new mongoose.Types.ObjectId();
    for (const [m, p] of [
      ['GET', '/api/products/lookup/2000000000015'],
      ['POST', `/api/products/${fakeId}/barcode`],
      ['POST', '/api/products/barcodes/generate-missing'],
    ]) {
      const r = await makeRequest(server, { method: m, path: p });
      assert(r.statusCode === 401, `Unauthenticated ${m} ${p} returns 401`);
    }

    // -------------------------------------------------------------
    // Test Group 2: EAN-13 Checksum & Code 128 Validation
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: EAN-13 Checksum & Code 128 Validation]');
    assert(computeEan13CheckDigit('400638133393') === 1, 'Known GS1 EAN-13 check digit (400638133393 -> 1)');
    assert(computeEan13CheckDigit('001234567890') === 5, 'Leading-zero EAN-13 check digit (001234567890 -> 5)');

    const ean1 = buildInternalEan13(1);
    assert(ean1.startsWith('200') && ean1.length === 13 && !validateEan13(ean1).error, `Internal 200-series EAN-13 generated validly (${ean1})`);
    assert(Boolean(validateEan13('4006381333932').error), 'Invalid EAN-13 check digit rejected');
    assert(Boolean(validateEan13('400638133393').error), '12-digit string rejected as EAN-13');
    assert(Boolean(validateEan13('40063813339312').error), '14-digit string rejected as EAN-13');
    assert(Boolean(validateEan13('400638133393A').error), 'Non-digit EAN-13 rejected');

    const c128 = buildInternalCode128(42);
    assert(c128 === 'STK000042', 'Internal Code 128 formatted as STK000042');
    assert(validateCode128('  gift-box-01  ').value === 'GIFT-BOX-01', 'Code 128 trimmed and uppercased');
    assert(Boolean(validateCode128('A'.repeat(49)).error), 'Code 128 > 48 chars rejected');
    assert(Boolean(validateCode128('BAD\x07CODE').error), 'Code 128 with control char rejected');

    assert(detectAndValidateBarcode('').value === undefined, 'Empty barcode returns undefined (skips unique index)');
    assert(detectAndValidateBarcode(null).value === undefined, 'Null barcode returns undefined');
    assert(Boolean(detectAndValidateBarcode('4006381333939').error), 'Auto-detect catches mistyped 13-digit EAN-13 check digit instead of saving as Code 128');
    assert(detectAndValidateBarcode('0012345678905').format === 'EAN13', 'Leading-zero 13-digit valid EAN-13 detected cleanly');
    assert(detectAndValidateBarcode('VASE-BLUE-99').format === 'CODE128', 'Alphanumeric string detected as CODE128');
    assert(normalizeScanCode(' 2000000000015\r\n ') === '2000000000015', 'Scanner CR/LF control chars stripped cleanly');

    // -------------------------------------------------------------
    // Test Group 3: Schema Validation & Settings Defaults
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Schema & Barcode Settings Validation]');
    const legacyProd = new Product({ name: 'Existing Vase', category: 'Decor', quantity: 3, costPrice: 100, sellingPrice: 200 });
    await legacyProd.validate();
    assert(legacyProd.barcode === undefined && legacyProd.barcodeFormat === null, 'Existing/new products without barcode remain completely valid');

    const emptyBcProd = new Product({ name: 'Empty BC', category: 'Decor', quantity: 1, costPrice: 10, sellingPrice: 20, barcode: '   ' });
    await emptyBcProd.validate();
    assert(emptyBcProd.barcode === undefined, 'Whitespace barcode coerced to undefined for partial unique index safety');

    const idxList = Product.schema.indexes();
    const hasPartialBcIdx = idxList.some(
      ([spec, opts]) => spec.barcode === 1 && opts.unique === true && opts.partialFilterExpression?.barcode?.$type === 'string'
    );
    assert(hasPartialBcIdx, 'Product schema defines partial unique index on barcode ($type: string)');

    const defBcSet = validateBarcodeSettings({});
    assert(
      !defBcSet.error &&
        defBcSet.value.defaultFormat === 'EAN13' &&
        defBcSet.value.defaultLabelSize === 'A4_24' &&
        defBcSet.value.showQrOnLabels === false,
      'Default barcodeSettings: EAN13, A4_24, showQrOnLabels=false'
    );
    assert(Boolean(validateBarcodeSettings({ defaultFormat: 'UPC_FAKE' }).error), 'Rejects unsupported barcode format setting');
    assert(Boolean(validateBarcodeSettings({ defaultLabelSize: 'POSTER_A0' }).error), 'Rejects unsupported label size setting');

    // -------------------------------------------------------------
    // Test Group 4: Collision-Safe Atomic Generator & Controllers
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Atomic Generation, Collision Retry & Concurrent Safety]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    let seq = 0;
    const occupied = new Set([buildInternalEan13(1)]); // Simulate manual collision on seq 1
    Counter.findOneAndUpdate = async () => { seq += 1; return { seq }; };
    Product.findOne = (filter = {}) => {
      const hit = filter.barcode && occupied.has(filter.barcode)
        ? { _id: new mongoose.Types.ObjectId(), barcode: filter.barcode, isArchived: false }
        : null;
      return Promise.resolve(hit);
    };

    const genRes = await generateUniqueBarcode({ format: 'EAN13', Product, Counter });
    assert(
      genRes.barcode === buildInternalEan13(2) && genRes.barcodeFormat === 'EAN13',
      'Generator atomically skips colliding barcode (#1) and assigns valid #2'
    );

    // Controller tests: lookup, generate, bulk confirm guard, duplicate, restore conflict
    const prodActive = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Brass Candle',
      sku: 'CND-10',
      barcode: genRes.barcode,
      barcodeFormat: 'EAN13',
      category: 'Decor',
      quantity: 5,
      costPrice: 100,
      sellingPrice: 250,
      isArchived: false,
      toJSON() { return { ...this, id: String(this._id), stockStatus: 'in-stock' }; },
    };
    const prodOos = {
      ...prodActive,
      _id: new mongoose.Types.ObjectId(),
      name: 'Empty Jar',
      sku: 'JAR-0',
      barcode: 'JAR-CODE-0',
      barcodeFormat: 'CODE128',
      quantity: 0,
      toJSON() { return { ...this, id: String(this._id), stockStatus: 'out-of-stock' }; },
    };
    const prodArch = {
      ...prodActive,
      _id: new mongoose.Types.ObjectId(),
      name: 'Old Lamp',
      sku: 'OLD-1',
      barcode: 'OLD-BC-1',
      barcodeFormat: 'CODE128',
      isArchived: true,
      toJSON() { return { ...this, id: String(this._id), stockStatus: 'in-stock' }; },
    };
    const allProds = [prodActive, prodOos, prodArch];

    Product.findOne = async (filter = {}) => {
      if (filter.barcode) {
        return allProds.find((p) => p.barcode === filter.barcode && (!filter._id?.$ne || String(p._id) !== String(filter._id.$ne))) || null;
      }
      if (filter.sku) {
        return allProds.find((p) => p.sku === filter.sku && (!filter._id?.$ne || String(p._id) !== String(filter._id.$ne))) || null;
      }
      return null;
    };

    const rLookupActive = createMockRes();
    await productController.lookupProductByBarcode({ params: { code: genRes.barcode } }, rLookupActive, (e) => { throw e; });
    assert(rLookupActive.statusCode === 200 && rLookupActive.responseData.scanStatus === 'ACTIVE' && rLookupActive.responseData.matchedBy === 'barcode', 'Lookup returns ACTIVE for in-stock barcode');

    const rLookupOos = createMockRes();
    await productController.lookupProductByBarcode({ params: { code: 'jar-code-0' } }, rLookupOos, (e) => { throw e; });
    assert(rLookupOos.statusCode === 200 && rLookupOos.responseData.scanStatus === 'OUT_OF_STOCK', 'Lookup returns OUT_OF_STOCK for zero-qty barcode (case-insensitive)');

    const rLookupArch = createMockRes();
    await productController.lookupProductByBarcode({ params: { code: 'OLD-BC-1' } }, rLookupArch, (e) => { throw e; });
    assert(rLookupArch.statusCode === 200 && rLookupArch.responseData.scanStatus === 'ARCHIVED', 'Lookup flags ARCHIVED product clearly');

    const rLookupMiss = createMockRes();
    await productController.lookupProductByBarcode({ params: { code: 'UNKNOWN-999' } }, rLookupMiss, (e) => { throw e; });
    assert(rLookupMiss.statusCode === 404 && rLookupMiss.responseData.error === 'BarcodeNotFound', 'Lookup returns 404 BarcodeNotFound for unknown code');

    const rLookupSku = createMockRes();
    await productController.lookupProductByBarcode({ params: { code: 'CND-10' } }, rLookupSku, (e) => { throw e; });
    assert(rLookupSku.statusCode === 200 && rLookupSku.responseData.matchedBy === 'sku', 'Lookup falls back cleanly to exact SKU match');

    // Catalog search includes barcode field
    let capturedSearchFilter = null;
    Product.countDocuments = async (f) => { capturedSearchFilter = f; return 1; };
    Product.find = () => ({ sort() { return this; }, skip() { return this; }, limit: async () => [prodActive] });
    const rListSearch = createMockRes();
    await productController.getProducts({ query: { search: '20000000' } }, rListSearch, (e) => { throw e; });
    assert(
      rListSearch.statusCode === 200 &&
        Array.isArray(capturedSearchFilter?.$or) &&
        capturedSearchFilter.$or.some((clause) => Boolean(clause.barcode)),
      'GET /api/products?search= queries barcode field'
    );

    // Reject barcode generation on archived product & existing barcode without overwrite
    Settings.findOne = () => ({ lean: async () => null });
    Product.findById = async (id) => allProds.find((p) => String(p._id) === String(id)) || null;

    const rGenArch = createMockRes();
    await productController.generateProductBarcode({ params: { id: String(prodArch._id) }, body: {} }, rGenArch, (e) => { throw e; });
    assert(rGenArch.statusCode === 409 && rGenArch.responseData.error === 'ProductArchived', 'Cannot generate barcode for archived product');

    const rGenExists = createMockRes();
    await productController.generateProductBarcode({ params: { id: String(prodActive._id) }, body: {} }, rGenExists, (e) => { throw e; });
    assert(rGenExists.statusCode === 409 && rGenExists.responseData.error === 'BarcodeExists', 'Cannot silently overwrite existing barcode without overwrite=true');

    // Bulk generate requires explicit confirmed: true
    const rBulkNoConfirm = createMockRes();
    await productController.generateMissingBarcodes(
      { body: { productIds: [String(prodActive._id)], format: 'EAN13' } },
      rBulkNoConfirm,
      (e) => { throw e; }
    );
    assert(rBulkNoConfirm.statusCode === 400 && rBulkNoConfirm.responseData.error === 'ConfirmationRequired', 'Bulk barcode generation requires explicit confirmed=true');

    // Bulk generate skips active-with-barcode & archived, assigns only missing
    const prodMissing = { ...prodActive, _id: new mongoose.Types.ObjectId(), name: 'Plain Mug', sku: 'MUG-1', barcode: undefined, barcodeFormat: null };
    allProds.push(prodMissing);
    let updatedPayload = null;
    Product.findOneAndUpdate = async (_filter, update) => {
      updatedPayload = update;
      return { ...prodMissing, barcode: update.$set.barcode, barcodeFormat: update.$set.barcodeFormat, toJSON() { return { ...this, id: String(this._id) }; } };
    };
    const rBulkOk = createMockRes();
    await productController.generateMissingBarcodes(
      { body: { productIds: [String(prodActive._id), String(prodArch._id), String(prodMissing._id)], format: 'EAN13', confirmed: true } },
      rBulkOk,
      (e) => { throw e; }
    );
    assert(
      rBulkOk.statusCode === 200 &&
        rBulkOk.responseData.data.assigned.length === 1 &&
        rBulkOk.responseData.data.skipped.length === 2 &&
        updatedPayload?.$set?.quantity === undefined,
      'Bulk generation assigns only missing active product, skips existing & archived, never touches quantity'
    );

    // Duplicate barcode rejected on create (even when held by archived product)
    Category.findOne = () => ({ collation: async () => ({ name: 'Decor' }) });
    const rDupCreate = createMockRes();
    await productController.createProduct(
      { body: { name: 'Dup Item', category: 'Decor', quantity: 0, costPrice: 10, sellingPrice: 20, barcode: 'OLD-BC-1' } },
      rDupCreate,
      (e) => { throw e; }
    );
    assert(rDupCreate.statusCode === 409 && rDupCreate.responseData.error === 'DuplicateBarcode', 'Create rejects duplicate barcode held by archived product');

    // Restore blocks barcode conflict
    const prodRestoreConflict = { ...prodArch, _id: new mongoose.Types.ObjectId(), sku: 'UNIQ-9', barcode: genRes.barcode };
    Product.findById = async () => prodRestoreConflict;
    const rRestoreConflict = createMockRes();
    await productController.restoreProduct({ params: { id: String(prodRestoreConflict._id) } }, rRestoreConflict, (e) => { throw e; });
    assert(rRestoreConflict.statusCode === 409 && rRestoreConflict.responseData.error === 'DuplicateBarcode', 'Restore blocks archived product whose barcode conflicts with active product');

    // -------------------------------------------------------------
    // Test Group 5: CSV Exact Identifier Preservation & Print Geometry Check
    // -------------------------------------------------------------
    console.log('\n[Test Group 5: CSV Exact Barcode Preservation]');
    Product.countDocuments = async () => 1;
    Product.find = () => ({
      sort: async () => [
        { name: 'Zero Lead Item', sku: 'ZL-1', barcode: '0012345678905', barcodeFormat: 'EAN13', category: 'Decor', costPrice: 50, sellingPrice: 100, quantity: 4, lowStockThreshold: 5, isArchived: false },
      ],
    });
    const rCsvProd = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'products' }, query: {} }, rCsvProd, (e) => { throw e; });
    assert(
      rCsvProd.statusCode === 200 &&
        String(rCsvProd.responseData).includes('Barcode,Barcode Format') &&
        String(rCsvProd.responseData).includes(',0012345678905,EAN13,') &&
        !String(rCsvProd.responseData).includes("'0012345678905"),
      'Products CSV emits exact unaltered leading-zero barcode without prepending apostrophe'
    );

    const rCsvInv = createMockRes();
    await reportController.exportCsvReport({ params: { dataset: 'inventory' }, query: {} }, rCsvInv, (e) => { throw e; });
    assert(
      rCsvInv.statusCode === 200 &&
        String(rCsvInv.responseData).includes('Barcode,Barcode Format') &&
        String(rCsvInv.responseData).includes(',0012345678905,EAN13,') &&
        !String(rCsvInv.responseData).includes("'0012345678905"),
      'Inventory CSV emits exact unaltered leading-zero barcode without prepending apostrophe'
    );

    // Settings persistence endpoint rejects bad barcodeSettings
    const rBadSet = createMockRes();
    await settingsController.updateSettings({ body: { barcodeSettings: { defaultLabelSize: 'INVALID' } } }, rBadSet, (e) => { throw e; });
    assert(rBadSet.statusCode === 400 && rBadSet.responseData.error === 'InvalidBarcodeSettings', 'PUT /api/settings rejects invalid barcodeSettings');
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Product.find = origProdFind;
    Product.findOne = origProdFindOne;
    Product.findById = origProdFindById;
    Product.findOneAndUpdate = origProdFindOneAndUpdate;
    Product.findByIdAndUpdate = origProdFindByIdAndUpdate;
    Product.countDocuments = origProdCount;
    Product.create = origProdCreate;
    Category.findOne = origCatFindOne;
    Counter.findOneAndUpdate = origCounterUpdate;
    Settings.findOne = origSettingsFindOne;
    Settings.findOneAndUpdate = origSettingsUpdate;
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`\n=== Barcode & QR Tests: ${pass} passed, ${fail} failed ===`);
  process.exit(fail > 0 ? 1 : 0);
}

runBarcodeTests().catch((err) => {
  console.error('Unhandled barcode test error:', err);
  process.exit(1);
});
