const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

// Configure test environment variables
process.env.JWT_SECRET = 'test_secret_for_category_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { generateToken, COOKIE_NAME } = require('../utils/token');
const { Category, Product } = require('../models');
const categoryController = require('../controllers/categoryController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 7 Category Management Test Suite ===\n');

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

// Helper: Make HTTP request to Express app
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
          } catch (e) {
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

// Mock Response Helper for controller unit tests
function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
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
  return res;
}

async function runCategoryTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    // -------------------------------------------------------------
    // Test Group 1: Route Authentication Guards
    // -------------------------------------------------------------
    console.log('[Test Group 1: Route Protection & Authentication Guards]');
    
    // 1. GET /api/categories unauthenticated returns 401
    const unauthGet = await makeRequest(server, {
      method: 'GET',
      path: '/api/categories',
    });
    assert(unauthGet.statusCode === 401, '1. Unauthenticated GET /api/categories returns HTTP 401');

    // POST /api/categories unauthenticated returns 401
    const unauthPost = await makeRequest(server, {
      method: 'POST',
      path: '/api/categories',
      body: { name: 'Test Category' },
    });
    assert(unauthPost.statusCode === 401, 'Unauthenticated POST /api/categories returns HTTP 401');

    // PUT /api/categories/:id unauthenticated returns 401
    const unauthPut = await makeRequest(server, {
      method: 'PUT',
      path: '/api/categories/507f1f77bcf86cd799439011',
      body: { name: 'Updated Category' },
    });
    assert(unauthPut.statusCode === 401, 'Unauthenticated PUT /api/categories/:id returns HTTP 401');

    // DELETE /api/categories/:id unauthenticated returns 401
    const unauthDelete = await makeRequest(server, {
      method: 'DELETE',
      path: '/api/categories/507f1f77bcf86cd799439011',
    });
    assert(unauthDelete.statusCode === 401, 'Unauthenticated DELETE /api/categories/:id returns HTTP 401');

    // -------------------------------------------------------------
    // Test Group 2: Model & Schema Constraints
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Category Schema Constraints]');
    
    // Valid category validation
    const validCategory = new Category({
      name: 'Showpieces & Idols',
      description: 'Handcrafted idols and showpieces',
    });
    const validErr = validCategory.validateSync();
    assert(!validErr, 'Valid Category instance passes schema validation');

    // Missing category name
    const missingNameCat = new Category({ description: 'No name' });
    const missingErr = missingNameCat.validateSync();
    assert(Boolean(missingErr && missingErr.errors.name), '4. Missing category name is rejected by model validation');

    // Minlength constraint (< 2 chars)
    const shortNameCat = new Category({ name: 'A' });
    const shortErr = shortNameCat.validateSync();
    assert(Boolean(shortErr && shortErr.errors.name), 'Category name shorter than 2 chars is rejected');

    // Maxlength constraint (> 60 chars)
    const longNameCat = new Category({ name: 'X'.repeat(61) });
    const longErr = longNameCat.validateSync();
    assert(Boolean(longErr && longErr.errors.name), 'Category name exceeding 60 chars is rejected');

    // Description maxlength (> 300 chars)
    const longDescCat = new Category({ name: 'Valid Name', description: 'D'.repeat(301) });
    const longDescErr = longDescCat.validateSync();
    assert(Boolean(longDescErr && longDescErr.errors.description), 'Category description exceeding 300 chars is rejected');

    // -------------------------------------------------------------
    // Test Group 3: Controller Logic & API Contract Unit Tests
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Controller Input Validation & Business Rules]');

    // 5. Whitespace-only name rejected
    const wsReq = { body: { name: '    ' } };
    const wsRes = createMockRes();
    await categoryController.createCategory(wsReq, wsRes, () => {});
    assert(wsRes.statusCode === 400 && wsRes.responseData.error === 'ValidationError', '5. Whitespace-only name is rejected with HTTP 400');

    // Missing name on creation
    const noNameReq = { body: {} };
    const noNameRes = createMockRes();
    await categoryController.createCategory(noNameReq, noNameRes, () => {});
    assert(noNameRes.statusCode === 400 && noNameRes.responseData.error === 'ValidationError', 'Missing name in body is rejected with HTTP 400');

    // 9. Invalid category ID handled
    const badIdReq = { params: { id: 'invalid-mongodb-id-123' }, body: {} };
    const badIdRes = createMockRes();
    await categoryController.getCategoryById(badIdReq, badIdRes, () => {});
    assert(badIdRes.statusCode === 400 && badIdRes.responseData.error === 'InvalidIdError', '9. Invalid category ID format returns HTTP 400');

    // Bad ID format on update
    const badIdUpdateRes = createMockRes();
    await categoryController.updateCategory(badIdReq, badIdUpdateRes, () => {});
    assert(badIdUpdateRes.statusCode === 400 && badIdUpdateRes.responseData.error === 'InvalidIdError', 'Invalid category ID format on PUT returns HTTP 400');

    // Bad ID format on delete
    const badIdDeleteRes = createMockRes();
    await categoryController.deleteCategory(badIdReq, badIdDeleteRes, () => {});
    assert(badIdDeleteRes.statusCode === 400 && badIdDeleteRes.responseData.error === 'InvalidIdError', 'Invalid category ID format on DELETE returns HTTP 400');

    // -------------------------------------------------------------
    // Test Group 4: Mock In-Memory Store & Referential Integrity Tests
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Referential Integrity, Duplicate Prevention, and Cascade Renaming]');

    // Mock category and product state
    const mockCategories = [
      {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
        name: 'Home Décor',
        description: 'Vases and frames',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439012'),
        name: 'Aroma & Fragrance',
        description: 'Diffusers and oils',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439013'),
        name: 'Empty Category',
        description: 'No products assigned',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const mockProducts = [
      { _id: new mongoose.Types.ObjectId(), name: 'Ceramic Table Vase', category: 'Home Décor' },
      { _id: new mongoose.Types.ObjectId(), name: 'Brass Mirror Frame', category: 'Home Décor' },
      { _id: new mongoose.Types.ObjectId(), name: 'Lavender Reed Diffuser', category: 'Aroma & Fragrance' },
    ];

    // Preserve original mongoose connection state and model methods
    const originalReadyState = mongoose.connection.readyState;
    const origFind = Category.find;
    const origFindById = Category.findById;
    const origFindOne = Category.findOne;
    const origCreate = Category.create;
    const origFindByIdAndDelete = Category.findByIdAndDelete;
    const origProductCount = Product.countDocuments;
    const origProductAggregate = Product.aggregate;
    const origProductUpdateMany = Product.updateMany;
    const origProductFind = Product.find;

    // Simulate active database connection
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    try {
      // 2. Authenticated Category Listing with Product Counts
      Product.aggregate = async () => [
        { _id: 'Home Décor', count: 2 },
        { _id: 'Aroma & Fragrance', count: 1 },
      ];
      Category.find = () => ({
        sort: () => ({
          lean: async () => mockCategories,
        }),
      });

      const listReq = {};
      const listRes = createMockRes();
      await categoryController.getCategories(listReq, listRes, () => {});
      assert(listRes.statusCode === 200, '2. Authenticated category listing succeeds with HTTP 200');
      assert(listRes.responseData.data.length === 3, 'Returns all categories in data array');
      const homeDecorItem = listRes.responseData.data.find((c) => c.name === 'Home Décor');
      assert(homeDecorItem && homeDecorItem.productCount === 2, 'Accurately calculates product count for each category');

      // 8. Category retrieval works
      Category.findById = (id) => ({
        lean: async () => mockCategories.find((c) => c._id.toString() === id.toString()) || null,
      });
      Product.countDocuments = async (filter) => {
        return mockProducts.filter((p) => p.category === filter.category).length;
      };

      const getOneReq = { params: { id: '507f1f77bcf86cd799439011' } };
      const getOneRes = createMockRes();
      await categoryController.getCategoryById(getOneReq, getOneRes, () => {});
      assert(getOneRes.statusCode === 200, '8. Category retrieval returns HTTP 200');
      assert(getOneRes.responseData.data.name === 'Home Décor' && getOneRes.responseData.data.productCount === 2, 'Category detail includes accurate productCount');

      // 14. Nonexistent category returns 404
      const notFoundReq = { params: { id: '507f1f77bcf86cd799439099' } };
      const notFoundRes = createMockRes();
      await categoryController.getCategoryById(notFoundReq, notFoundRes, () => {});
      assert(notFoundRes.statusCode === 404 && notFoundRes.responseData.error === 'CategoryNotFound', '14. Nonexistent category returns HTTP 404');

      // 6. Duplicate category names are rejected
      Category.findOne = async (query) => {
        return mockCategories.find((c) => c.name.toLowerCase() === 'home décor') || null;
      };
      const dupReq = { body: { name: 'Home Décor' } };
      const dupRes = createMockRes();
      await categoryController.createCategory(dupReq, dupRes, () => {});
      assert(dupRes.statusCode === 400 && dupRes.responseData.error === 'DuplicateCategory', '6. Duplicate category name is rejected with HTTP 400');

      // 7. Case-insensitive duplicate names are rejected ("home décor" matches "Home Décor")
      const caseDupReq = { body: { name: 'home décor' } };
      const caseDupRes = createMockRes();
      await categoryController.createCategory(caseDupReq, caseDupRes, () => {});
      assert(caseDupRes.statusCode === 400 && caseDupRes.responseData.error === 'DuplicateCategory', '7. Case-insensitive duplicate name is rejected with HTTP 400');

      // 3. Creating a valid category succeeds
      Category.findOne = async () => null; // No duplicate
      Category.create = async (doc) => ({
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const createReq = { body: { name: 'Lamps & Lighting', description: 'Ambient lighting' } };
      const createRes = createMockRes();
      await categoryController.createCategory(createReq, createRes, () => {});
      assert(createRes.statusCode === 201 && createRes.responseData.success === true, '3. Creating a valid category succeeds with HTTP 201');
      assert(createRes.responseData.data.name === 'Lamps & Lighting' && createRes.responseData.data.productCount === 0, 'New category created with initial productCount = 0');

      // 10. Updating category details works
      const targetCat = {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
        name: 'Home Décor',
        description: 'Vases and frames',
        save: async function () {},
      };
      Category.findById = async () => targetCat;
      Category.findOne = async () => null;

      let cascadeUpdateCalledWith = null;
      let capturedSortSpec = null;
      Product.find = () => ({
        select() { return this; },
        sort(spec) { capturedSortSpec = spec; return this; },
        limit() { return this; },
        session() { return this; },
        lean: async () => [{ _id: '507f1f77bcf86cd799439021' }, { _id: '507f1f77bcf86cd799439022' }],
      });
      Product.updateMany = async (filter, update) => {
        cascadeUpdateCalledWith = { filter, update };
        return { modifiedCount: 2 };
      };

      const updateReq = {
        params: { id: '507f1f77bcf86cd799439011' },
        body: { name: 'Home Accents & Décor', description: 'Updated description' },
      };
      const updateRes = createMockRes();
      await categoryController.updateCategory(updateReq, updateRes, () => {});
      assert(updateRes.statusCode === 200, '10. Updating category details returns HTTP 200');

      // 11. Renaming a category updates associated products
      assert(
        cascadeUpdateCalledWith &&
          cascadeUpdateCalledWith.filter.category === 'Home Décor' &&
          cascadeUpdateCalledWith.update.$set.category === 'Home Accents & Décor' &&
          capturedSortSpec &&
          capturedSortSpec._id === 1,
        '11. Renaming category cascades to associated products via Product.updateMany with deterministic sort({ _id: 1 })'
      );

      // Audit Verification: Transaction Support & Compensating Rollback Strategy
      // Case A: Transaction Active
      let transactionStarted = false;
      let transactionCommitted = false;
      let transactionAborted = false;
      let sessionEnded = false;

      const mockSession = {
        startTransaction: () => { transactionStarted = true; },
        commitTransaction: async () => { transactionCommitted = true; },
        abortTransaction: async () => { transactionAborted = true; },
        endSession: () => { sessionEnded = true; },
      };

      const origStartSession = mongoose.startSession;
      const origClient = mongoose.connection.client;
      mongoose.connection.client = { startSession: () => {} };
      mongoose.startSession = async () => mockSession;

      const txCat = {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
        name: 'Lamps & Lanterns',
        description: 'Ambient lamps',
        save: async function (opts) {
          assert(opts && opts.session === mockSession, 'category.save executed inside MongoDB transaction session');
        },
      };
      Category.findById = async () => txCat;
      Product.updateMany = async (filter, update, opts) => {
        assert(opts && opts.session === mockSession, 'Product.updateMany executed inside MongoDB transaction session');
        return { modifiedCount: 1 };
      };

      const txReq = {
        params: { id: '507f1f77bcf86cd799439011' },
        body: { name: 'Lighting & Lanterns' },
      };
      const txRes = createMockRes();
      await categoryController.updateCategory(txReq, txRes, () => {});
      assert(transactionStarted && transactionCommitted && sessionEnded, 'MongoDB transaction starts, commits, and closes cleanly on rename');

      // Case B: Non-transactional Compensating Rollback when Product update fails (simulating standalone instance)
      mongoose.startSession = async () => {
        const err = new Error('Transaction numbers are only allowed on a replica set member or mongos');
        err.code = 20;
        throw err;
      };

      let rollbackCalledWith = null;
      Category.findByIdAndUpdate = async (id, update) => {
        rollbackCalledWith = { id, update };
        return true;
      };

      const failCat = {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
        name: 'Vases & Pottery',
        description: 'Ceramics',
        save: async function () {},
      };
      Category.findById = async () => failCat;
      Product.updateMany = async () => {
        throw new Error('Database write failure on Product collection');
      };

      let errorCaught = null;
      const failReq = {
        params: { id: '507f1f77bcf86cd799439011' },
        body: { name: 'Vases & Botanical Planters' },
      };
      const failRes = createMockRes();
      await categoryController.updateCategory(failReq, failRes, (err) => {
        errorCaught = err;
      });

      assert(Boolean(errorCaught), 'Error propagated and success NOT reported when product cascade update fails');
      assert(
        rollbackCalledWith && rollbackCalledWith.update.name === 'Vases & Pottery',
        'Compensating rollback restores original category name when product update fails'
      );

      // Case C: Arbitrary network/database error does NOT fall back
      mongoose.startSession = async () => {
        throw new Error('MongoNetworkTimeoutError: connection timed out');
      };

      let networkErrCaught = null;
      const netReq = {
        params: { id: '507f1f77bcf86cd799439011' },
        body: { name: 'Botanical Planters & Pots' },
      };
      const netRes = createMockRes();
      await categoryController.updateCategory(netReq, netRes, (err) => {
        networkErrCaught = err;
      });
      assert(
        Boolean(networkErrCaught && networkErrCaught.message.includes('MongoNetworkTimeoutError')),
        'Arbitrary database/network errors abort immediately and do NOT trigger non-transactional fallback'
      );

      // Case D: Handling when compensating rollback itself fails
      mongoose.startSession = async () => {
        throw new Error('transactions are not supported on this deployment');
      };
      Category.findByIdAndUpdate = async () => {
        throw new Error('Secondary failure during rollback execution');
      };

      let doubleErrCaught = null;
      const doubleFailReq = {
        params: { id: '507f1f77bcf86cd799439011' },
        body: { name: 'Terracotta & Ceramics' },
      };
      const doubleFailRes = createMockRes();
      await categoryController.updateCategory(doubleFailReq, doubleFailRes, (err) => {
        doubleErrCaught = err;
      });
      assert(
        Boolean(doubleErrCaught && doubleErrCaught.message.includes('compensating rollback failed')),
        'Failure of compensating rollback is explicitly caught, reported, and never succeeds'
      );

      // Case E: Non-transactional fallback rolls back category rename when Product.find fails
      let findFailRollbackWith = null;
      Category.findByIdAndUpdate = async (id, update) => {
        findFailRollbackWith = { id, update };
        return true;
      };
      const origFindBeforeE = Product.find;
      Product.find = () => ({
        select() { return this; },
        sort() { return this; },
        limit() { return this; },
        lean: async () => {
          throw new Error('Product.find failure during standalone fallback');
        },
      });
      const findFailCat = {
        _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
        name: 'Candles Original',
        description: 'Wax candles',
        save: async function () {},
      };
      Category.findById = async () => findFailCat;
      let findFailErr = null;
      await categoryController.updateCategory(
        { params: { id: '507f1f77bcf86cd799439011' }, body: { name: 'Candles Renamed' } },
        createMockRes(),
        (err) => { findFailErr = err; }
      );
      Product.find = origFindBeforeE;
      assert(
        Boolean(findFailErr) &&
          findFailRollbackWith &&
          findFailRollbackWith.update.name === 'Candles Original',
        'Non-transactional fallback rolls back category rename when Product.find fails'
      );

      mongoose.startSession = origStartSession;
      mongoose.connection.client = origClient;

      // 13. Deleting a category used by products returns HTTP 409 Conflict
      Product.countDocuments = async () => 2; // In use
      const deleteUsedReq = { params: { id: '507f1f77bcf86cd799439011' } };
      const deleteUsedRes = createMockRes();
      await categoryController.deleteCategory(deleteUsedReq, deleteUsedRes, () => {});
      assert(deleteUsedRes.statusCode === 409 && deleteUsedRes.responseData.error === 'CategoryInUse', '13. Deleting category used by products returns HTTP 409 Conflict');
      assert(deleteUsedRes.responseData.productCount === 2, 'Conflict response explicitly states active product count');

      // 12. Deleting an unused category succeeds
      Product.countDocuments = async () => 0; // Unused
      let deleteCalled = false;
      Category.findByIdAndDelete = async () => {
        deleteCalled = true;
        return true;
      };
      const deleteUnusedReq = { params: { id: '507f1f77bcf86cd799439013' } };
      const deleteUnusedRes = createMockRes();
      await categoryController.deleteCategory(deleteUnusedReq, deleteUnusedRes, () => {});
      assert(deleteUnusedRes.statusCode === 200, '12. Deleting an unused category returns HTTP 200');
      assert(deleteCalled === true, 'Successfully removes category from collection');

    } finally {
      // Restore original methods and connection state
      Category.find = origFind;
      Category.findById = origFindById;
      Category.findOne = origFindOne;
      Category.create = origCreate;
      Category.findByIdAndDelete = origFindByIdAndDelete;
      Product.countDocuments = origProductCount;
      Product.aggregate = origProductAggregate;
      Product.updateMany = origProductUpdateMany;
      Product.find = origProductFind;
      Object.defineProperty(mongoose.connection, 'readyState', { value: originalReadyState, configurable: true });
    }

    console.log(`\n=== Category Tests: ${pass} Passed, ${fail} Failed ===`);
    if (fail > 0) process.exit(1);
  } finally {
    server.close();
  }
}

runCategoryTests().catch((err) => {
  console.error('Test suite runner crashed:', err);
  process.exit(1);
});
