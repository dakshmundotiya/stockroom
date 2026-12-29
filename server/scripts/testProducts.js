const http = require('http');
const mongoose = require('mongoose');

// Configure test environment variables
process.env.JWT_SECRET = 'test_secret_for_product_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Product, Category, StockTransaction } = require('../models');
const productController = require('../controllers/productController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 8 Product Catalog Test Suite ===\n');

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
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let rawData = '';
        res.on('data', (chunk) => (rawData += chunk));
        res.on('end', () => {
          let parsedData = null;
          try {
            parsedData = JSON.parse(rawData);
          } catch {
            parsedData = rawData;
          }
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            data: parsedData,
          });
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

async function runProductTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    // -------------------------------------------------------------
    // Test Group 1: Authentication Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Guards]');
    const sampleId = '507f1f77bcf86cd799439011';

    const unauthList = await makeRequest(server, { method: 'GET', path: '/api/products' });
    assert(unauthList.statusCode === 401, 'Unauthenticated GET /api/products returns 401');

    const unauthOne = await makeRequest(server, { method: 'GET', path: `/api/products/${sampleId}` });
    assert(unauthOne.statusCode === 401, 'Unauthenticated GET /api/products/:id returns 401');

    const unauthCreate = await makeRequest(server, {
      method: 'POST',
      path: '/api/products',
      body: { name: 'Brass Vase', category: 'Home Décor', costPrice: 200, sellingPrice: 500 },
    });
    assert(unauthCreate.statusCode === 401, 'Unauthenticated POST /api/products returns 401');

    const unauthUpdate = await makeRequest(server, {
      method: 'PUT',
      path: `/api/products/${sampleId}`,
      body: { name: 'Updated Vase' },
    });
    assert(unauthUpdate.statusCode === 401, 'Unauthenticated PUT /api/products/:id returns 401');

    const unauthDelete = await makeRequest(server, { method: 'DELETE', path: `/api/products/${sampleId}` });
    assert(unauthDelete.statusCode === 401, 'Unauthenticated DELETE /api/products/:id returns 401');

    // -------------------------------------------------------------
    // Test Group 2: Sort Spec & Input Validation (Offline)
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Validation & Invalid Input]');

    assert(productController.getSortSpec('name_asc').name === 1, 'Sort name_asc maps to { name: 1 }');
    assert(productController.getSortSpec('name_desc').name === -1, 'Sort name_desc maps to { name: -1 }');
    assert(productController.getSortSpec('quantity_asc').quantity === 1, 'Sort quantity_asc maps to { quantity: 1 }');
    assert(productController.getSortSpec('price_desc').sellingPrice === -1, 'Sort price_desc maps to { sellingPrice: -1 }');
    assert(productController.getSortSpec('createdAt_asc').createdAt === 1, 'Sort createdAt_asc maps to { createdAt: 1 }');
    assert(productController.getSortSpec('invalid_key').createdAt === -1, 'Unknown sort falls back to newest first');

    const badStatusRes = createMockRes();
    await productController.getProducts({ query: { status: 'archived' } }, badStatusRes, () => {});
    assert(badStatusRes.statusCode === 400 && badStatusRes.responseData.error === 'ValidationError', 'Invalid stock status filter returns 400');

    const missingNameRes = createMockRes();
    await productController.createProduct({ body: { category: 'Home Décor', costPrice: 100, sellingPrice: 200 } }, missingNameRes, () => {});
    assert(missingNameRes.statusCode === 400 && missingNameRes.responseData.error === 'ValidationError', 'Missing product name returns 400');

    const shortNameRes = createMockRes();
    await productController.createProduct({ body: { name: 'A', category: 'Home Décor', costPrice: 100, sellingPrice: 200 } }, shortNameRes, () => {});
    assert(shortNameRes.statusCode === 400, 'Product name < 2 chars returns 400');

    const missingCatRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', costPrice: 100, sellingPrice: 200 } }, missingCatRes, () => {});
    assert(missingCatRes.statusCode === 400, 'Missing category returns 400');

    const negQtyRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', category: 'Home Décor', quantity: -3, costPrice: 100, sellingPrice: 200 } }, negQtyRes, () => {});
    assert(negQtyRes.statusCode === 400, 'Negative quantity returns 400');

    const floatQtyRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', category: 'Home Décor', quantity: 2.5, costPrice: 100, sellingPrice: 200 } }, floatQtyRes, () => {});
    assert(floatQtyRes.statusCode === 400, 'Fractional quantity returns 400');

    const negCostRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', category: 'Home Décor', quantity: 5, costPrice: -10, sellingPrice: 200 } }, negCostRes, () => {});
    assert(negCostRes.statusCode === 400, 'Negative costPrice returns 400');

    const negSellRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', category: 'Home Décor', quantity: 5, costPrice: 100, sellingPrice: -50 } }, negSellRes, () => {});
    assert(negSellRes.statusCode === 400, 'Negative sellingPrice returns 400');

    const badThresholdRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', category: 'Home Décor', quantity: 5, costPrice: 100, sellingPrice: 200, lowStockThreshold: 0 } }, badThresholdRes, () => {});
    assert(badThresholdRes.statusCode === 400, 'lowStockThreshold < 1 returns 400');

    const badImgUrlRes = createMockRes();
    await productController.createProduct({ body: { name: 'Ceramic Mug', category: 'Home Décor', quantity: 5, costPrice: 100, sellingPrice: 200, imageUrl: 'javascript:alert(1)' } }, badImgUrlRes, () => {});
    assert(badImgUrlRes.statusCode === 400, 'Unsafe imageUrl protocol returns 400');

    // Invalid ObjectIds
    const badGetIdRes = createMockRes();
    await productController.getProductById({ params: { id: 'not-an-id' } }, badGetIdRes, () => {});
    assert(badGetIdRes.statusCode === 400 && badGetIdRes.responseData.error === 'InvalidIdError', 'Invalid ID on GET returns 400');

    const badPutIdRes = createMockRes();
    await productController.updateProduct({ params: { id: 'not-an-id' }, body: { name: 'Valid Name' } }, badPutIdRes, () => {});
    assert(badPutIdRes.statusCode === 400 && badPutIdRes.responseData.error === 'InvalidIdError', 'Invalid ID on PUT returns 400');

    const badDelIdRes = createMockRes();
    await productController.deleteProduct({ params: { id: 'not-an-id' } }, badDelIdRes, () => {});
    assert(badDelIdRes.statusCode === 400 && badDelIdRes.responseData.error === 'InvalidIdError', 'Invalid ID on DELETE returns 400');

    // -------------------------------------------------------------
    // Test Group 3: Mocked CRUD, Filtering, Pagination, SKU & Delete
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Mocked CRUD & Query Behavior]');

    const originalReadyState = mongoose.connection.readyState;
    const origCategoryFindOne = Category.findOne;
    const origProductFind = Product.find;
    const origProductFindOne = Product.findOne;
    const origProductFindById = Product.findById;
    const origProductCount = Product.countDocuments;
    const origProductCreate = Product.create;
    const origProductFindOneAndUpdate = Product.findOneAndUpdate;
    const origProductFindByIdAndDelete = Product.findByIdAndDelete;
    const origTxDeleteMany = StockTransaction.deleteMany;
    const origStartSession = mongoose.startSession;
    const origClient = mongoose.connection.client;

    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    try {
      const validCat = { _id: new mongoose.Types.ObjectId(), name: 'Home Décor' };

      // Helper: build real Mongoose Product doc so schema virtuals execute!
      const makeDoc = (attrs) => new Product(attrs);

      const sampleDocs = [
        makeDoc({
          _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
          name: 'Brass Ganesha Idol',
          category: 'Home Décor',
          sku: 'SKU-GAN-01',
          quantity: 12,
          costPrice: 1000,
          sellingPrice: 2200,
          lowStockThreshold: 5,
          description: 'Solid brass',
          createdAt: new Date('2026-11-01T10:00:00Z'),
          updatedAt: new Date('2026-11-02T10:00:00Z'),
        }),
        makeDoc({
          _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439012'),
          name: 'Ceramic Lotus Diffuser',
          category: 'Aroma & Fragrance',
          sku: 'SKU-DIF-02',
          quantity: 3,
          costPrice: 300,
          sellingPrice: 750,
          lowStockThreshold: 5,
          createdAt: new Date('2026-11-03T10:00:00Z'),
          updatedAt: new Date('2026-11-03T10:00:00Z'),
        }),
        makeDoc({
          _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439013'),
          name: 'Antique Glass Lantern',
          category: 'Lamps & Lighting',
          quantity: 0,
          costPrice: 500,
          sellingPrice: 1100,
          lowStockThreshold: 5,
          createdAt: new Date('2026-11-04T10:00:00Z'),
          updatedAt: new Date('2026-11-04T10:00:00Z'),
        }),
      ];

      // Listing + query filter capture
      let lastFilter = null;
      let lastSort = null;
      let lastSkip = null;
      let lastLimit = null;

      Product.countDocuments = async (filter) => {
        lastFilter = filter;
        return 45;
      };
      Product.find = (filter) => {
        lastFilter = filter;
        return {
          sort(s) { lastSort = s; return this; },
          skip(sk) { lastSkip = sk; return this; },
          limit(l) { lastLimit = l; return Promise.resolve(sampleDocs); },
        };
      };

      // Pagination + search + category + low-stock + sort
      const listRes = createMockRes();
      await productController.getProducts(
        {
          query: {
            search: 'gan',
            category: 'Home Décor',
            status: 'low-stock',
            sort: 'price_desc',
            page: '2',
            limit: '150', // should clamp to 100
          },
        },
        listRes,
        () => {}
      );
      assert(listRes.statusCode === 200 && listRes.responseData.success === true, 'GET /api/products returns HTTP 200');
      assert(
        Array.isArray(lastFilter.$or) &&
          lastFilter.$or.length === 4 &&
          ['name', 'sku', 'barcode', 'category'].every((k) => lastFilter.$or.some((c) => Boolean(c[k]))),
        'Search builds $or query on name, sku, barcode, and category'
      );
      assert(Boolean(lastFilter.category), 'Category filter applied to query');
      assert(lastFilter.quantity && lastFilter.quantity.$gt === 0 && Boolean(lastFilter.$expr), 'Low-stock filter applies quantity > 0 and <= lowStockThreshold');
      assert(lastSort && lastSort.sellingPrice === -1, 'Sort price_desc applied correctly');
      assert(lastLimit === 100 && lastSkip === 100, 'Pagination clamps limit to 100 and computes skip properly');
      assert(listRes.responseData.pagination.total === 45 && listRes.responseData.pagination.totalPages === 1, 'Pagination metadata calculated accurately');
      assert(listRes.responseData.data[0].stockStatus === 'in-stock', 'Model virtual computes in-stock status');
      assert(listRes.responseData.data[1].stockStatus === 'low-stock', 'Model virtual computes low-stock status');
      assert(listRes.responseData.data[2].stockStatus === 'out-of-stock', 'Model virtual computes out-of-stock status');
      assert(listRes.responseData.data[0].inventoryCostValue === 12000, 'Model virtual computes inventoryCostValue');
      assert(listRes.responseData.data[0].potentialGrossMargin === 14400, 'Model virtual computes potentialGrossMargin');

      // Out-of-stock & In-stock filters
      const oosRes = createMockRes();
      await productController.getProducts({ query: { status: 'out-of-stock' } }, oosRes, () => {});
      assert(lastFilter.quantity === 0, 'Out-of-stock filter sets quantity === 0');

      const inStockRes = createMockRes();
      await productController.getProducts({ query: { status: 'in-stock' } }, inStockRes, () => {});
      assert(Boolean(lastFilter.$expr && lastFilter.$expr.$gt), 'In-stock filter compares quantity > lowStockThreshold');

      // Category "all" ignored
      const allCatRes = createMockRes();
      await productController.getProducts({ query: { category: 'all' } }, allCatRes, () => {});
      assert(lastFilter.category === undefined, 'Category filter "all" is ignored');

      // Single product retrieval (200 & 404)
      Product.findById = async (id) => sampleDocs.find((d) => String(d._id) === String(id)) || null;
      const getOneRes = createMockRes();
      await productController.getProductById({ params: { id: '507f1f77bcf86cd799439011' } }, getOneRes, () => {});
      assert(getOneRes.statusCode === 200 && getOneRes.responseData.data.sku === 'SKU-GAN-01', 'GET /api/products/:id returns product');

      const missingOneRes = createMockRes();
      await productController.getProductById({ params: { id: '507f1f77bcf86cd799439099' } }, missingOneRes, () => {});
      assert(missingOneRes.statusCode === 404 && missingOneRes.responseData.error === 'ProductNotFound', 'Missing product returns HTTP 404');

      // Create product — invalid category rejected
      Category.findOne = async () => null;
      const invalidCatRes = createMockRes();
      await productController.createProduct(
        { body: { name: 'Marble Bowl', category: 'Unknown Category', quantity: 4, costPrice: 200, sellingPrice: 450 } },
        invalidCatRes,
        () => {}
      );
      assert(invalidCatRes.statusCode === 400 && invalidCatRes.responseData.error === 'InvalidCategory', 'Creating product with nonexistent category returns 400');

      // Create product — duplicate SKU rejected with 409
      Category.findOne = async () => validCat;
      Product.findOne = async () => sampleDocs[0];
      const dupSkuRes = createMockRes();
      await productController.createProduct(
        { body: { name: 'Marble Bowl', category: 'home décor', sku: 'sku-gan-01', quantity: 4, costPrice: 200, sellingPrice: 450 } },
        dupSkuRes,
        () => {}
      );
      assert(dupSkuRes.statusCode === 409 && dupSkuRes.responseData.error === 'DuplicateSKU', 'Duplicate SKU (case-insensitive) returns HTTP 409');

      // Create product — MongoDB 11000 race condition caught as 409 (inside opening-balance transaction)
      Product.findOne = async () => null;
      const origTxSession1 = mongoose.startSession;
      mongoose.startSession = async () => ({
        startTransaction() {},
        commitTransaction: async () => {},
        abortTransaction: async () => {},
        endSession() {},
      });
      Product.create = async () => {
        const err = new Error('E11000 duplicate key error');
        err.code = 11000;
        err.keyPattern = { sku: 1 };
        err.keyValue = { sku: 'SKU-RACE-01' };
        throw err;
      };
      const raceSkuRes = createMockRes();
      await productController.createProduct(
        { body: { name: 'Race Item', category: 'home décor', sku: 'SKU-RACE-01', quantity: 2, costPrice: 100, sellingPrice: 200 } },
        raceSkuRes,
        () => {}
      );
      assert(raceSkuRes.statusCode === 409 && raceSkuRes.responseData.error === 'DuplicateSKU', 'MongoDB 11000 duplicate SKU returns HTTP 409');

      // Create product — valid with blank optional SKU omitted for sparse index safety + opening balance tx
      let createdPayload = null;
      let openingTxCreated = null;
      const origTxCreate = StockTransaction.create;
      Product.create = async (arg) => {
        const payload = Array.isArray(arg) ? arg[0] : arg;
        createdPayload = payload;
        const doc = makeDoc({ ...payload, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() });
        return Array.isArray(arg) ? [doc] : doc;
      };
      StockTransaction.create = async (docs) => {
        openingTxCreated = docs[0];
        return [{ ...docs[0], _id: new mongoose.Types.ObjectId() }];
      };
      const createRes = createMockRes();
      await productController.createProduct(
        {
          body: {
            name: '  Sandstone Diya Set  ',
            category: 'home décor',
            sku: '   ',
            quantity: 10,
            costPrice: 150,
            sellingPrice: 399,
            lowStockThreshold: 4,
            description: 'Set of 4 diyas',
          },
        },
        createRes,
        () => {}
      );
      StockTransaction.create = origTxCreate;
      mongoose.startSession = origTxSession1;
      assert(createRes.statusCode === 201 && createRes.responseData.success === true, 'Valid product creation returns HTTP 201');
      assert(createdPayload.category === 'Home Décor', 'Category normalized to canonical name from Category collection');
      assert(!Object.prototype.hasOwnProperty.call(createdPayload, 'sku'), 'Blank SKU omitted so sparse unique index skips it');
      assert(createRes.responseData.data.stockStatus === 'in-stock', 'Created product includes virtual stockStatus');
      assert(
        openingTxCreated &&
          openingTxCreated.transactionType === 'OPENING_BALANCE' &&
          openingTxCreated.previousQuantity === 0 &&
          openingTxCreated.newQuantity === 10,
        'Opening-balance StockTransaction created atomically when initial quantity > 0'
      );

      // Update product — missing product returns 404
      Product.findById = async () => null;
      const missingPutRes = createMockRes();
      await productController.updateProduct(
        { params: { id: '507f1f77bcf86cd799439099' }, body: { name: 'Updated' } },
        missingPutRes,
        () => {}
      );
      assert(missingPutRes.statusCode === 404, 'Updating missing product returns 404');

      // Update product — stale updatedAt triggers 409 concurrency conflict
      Product.findById = async () => sampleDocs[0];
      const staleRes = createMockRes();
      await productController.updateProduct(
        {
          params: { id: '507f1f77bcf86cd799439011' },
          body: { name: 'Brass Ganesha Idol Large', updatedAt: '2026-01-01T00:00:00Z' },
        },
        staleRes,
        () => {}
      );
      assert(staleRes.statusCode === 409 && staleRes.responseData.error === 'ConflictError', 'Stale updatedAt triggers HTTP 409 conflict');

      // Update product — clearing SKU uses $unset, removeImage sets nulls, preserves omitted fields
      let lastUpdateDoc = null;
      Product.findOne = async () => null;
      Product.findOneAndUpdate = async (filter, update) => {
        lastUpdateDoc = update;
        return makeDoc({
          ...sampleDocs[0].toObject(),
          name: 'Brass Ganesha Idol Updated',
          sku: undefined,
          imageUrl: null,
          imagePublicId: null,
        });
      };
      const updateRes = createMockRes();
      await productController.updateProduct(
        {
          params: { id: '507f1f77bcf86cd799439011' },
          body: {
            name: 'Brass Ganesha Idol Updated',
            sku: '',
            removeImage: true,
          },
        },
        updateRes,
        () => {}
      );
      assert(updateRes.statusCode === 200, 'Updating product returns HTTP 200');
      assert(lastUpdateDoc.$unset && lastUpdateDoc.$unset.sku === 1, 'Clearing optional SKU uses $unset for sparse index safety');
      assert(lastUpdateDoc.$set.imageUrl === null && lastUpdateDoc.$set.imagePublicId === null, 'removeImage clears imageUrl and imagePublicId');
      assert(lastUpdateDoc.$set.costPrice === undefined, 'Omitted costPrice is preserved (not overwritten)');

      // Delete product — missing returns 404
      Product.findById = async () => null;
      const missingDelRes = createMockRes();
      await productController.deleteProduct({ params: { id: '507f1f77bcf86cd799439099' } }, missingDelRes, () => {});
      assert(missingDelRes.statusCode === 404, 'Deleting missing product returns 404');

      // Delete product — soft-deletes (archives) and preserves StockTransaction audit history
      let archiveUpdate = null;
      const origTxCount = StockTransaction.countDocuments;
      const origFindByIdAndUpdate = Product.findByIdAndUpdate;
      Product.findById = async () => sampleDocs[0];
      Product.findByIdAndUpdate = async (id, update) => {
        archiveUpdate = { id, update };
        return makeDoc({ ...sampleDocs[0].toObject(), isArchived: true, archivedAt: update.$set.archivedAt });
      };
      StockTransaction.countDocuments = async () => 3;

      const delRes = createMockRes();
      await productController.deleteProduct({ params: { id: '507f1f77bcf86cd799439011' } }, delRes, () => {});
      Product.findByIdAndUpdate = origFindByIdAndUpdate;
      StockTransaction.countDocuments = origTxCount;
      assert(delRes.statusCode === 200 && delRes.responseData.data.isArchived === true, 'Deleting product archives it safely (soft delete)');
      assert(delRes.responseData.data.preservedTransactionsCount === 3, 'Archiving product preserves historical StockTransaction records');
      assert(archiveUpdate && archiveUpdate.update.$set.isArchived === true && Boolean(archiveUpdate.update.$set.archivedAt), 'Sets isArchived=true and archivedAt timestamp');
    } finally {
      Category.findOne = origCategoryFindOne;
      Product.find = origProductFind;
      Product.findOne = origProductFindOne;
      Product.findById = origProductFindById;
      Product.countDocuments = origProductCount;
      Product.create = origProductCreate;
      Product.findOneAndUpdate = origProductFindOneAndUpdate;
      Product.findByIdAndDelete = origProductFindByIdAndDelete;
      StockTransaction.deleteMany = origTxDeleteMany;
      mongoose.startSession = origStartSession;
      mongoose.connection.client = origClient;
      Object.defineProperty(mongoose.connection, 'readyState', { value: originalReadyState, configurable: true });
    }

    console.log(`\n=== Product Tests: ${pass} Passed, ${fail} Failed ===`);
    if (fail > 0) process.exit(1);
  } finally {
    server.close();
  }
}

runProductTests().catch((err) => {
  console.error('Product test suite crashed:', err);
  process.exit(1);
});
