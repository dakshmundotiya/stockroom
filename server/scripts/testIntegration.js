const http = require('http');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_integration_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Settings, User, Product, Category, Sale } = require('../models');
const settingsController = require('../controllers/settingsController');
const productController = require('../controllers/productController');
const notifications = require('../utils/notifications');

// Stub post-commit notification hooks in offline mocked unit suite (real engine tested in testNotifications.js)
notifications.safeReconcileProductAlerts = async () => ({ failed: false, reconciledCount: 0, skippedCount: 0 });
notifications.emitRestockedNotifications = async () => ({ createdCount: 0, skippedCount: 0, failedCount: 0 });

console.log('=== Running Phase 12 Integration Test Suite (Settings, Account, Restore, Global Search) ===\n');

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

async function runIntegrationTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const productId = '507f1f77bcf86cd799439011';
  const userId = '507f1f77bcf86cd799439001';

  const origReadyState = mongoose.connection.readyState;
  const origSettingsFindOne = Settings.findOne;
  const origSettingsFindOneAndUpdate = Settings.findOneAndUpdate;
  const origUserFindById = User.findById;
  const origProdFind = Product.find;
  const origProdFindById = Product.findById;
  const origProdFindOne = Product.findOne;
  const origProdCount = Product.countDocuments;
  const origProdUpdate = Product.findByIdAndUpdate;
  const origCatFindOne = Category.findOne;
  const origSaleCount = Sale.countDocuments;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection]');
    assert((await makeRequest(server, { method: 'GET', path: '/api/settings' })).statusCode === 401, 'Unauthenticated GET /api/settings returns 401');
    assert((await makeRequest(server, { method: 'PUT', path: '/api/settings', body: { shopName: 'Test' } })).statusCode === 401, 'Unauthenticated PUT /api/settings returns 401');
    assert((await makeRequest(server, { method: 'PUT', path: '/api/settings/account', body: { username: 'New' } })).statusCode === 401, 'Unauthenticated PUT /api/settings/account returns 401');
    assert((await makeRequest(server, { method: 'POST', path: `/api/products/${productId}/restore` })).statusCode === 401, 'Unauthenticated POST /api/products/:id/restore returns 401');

    // -------------------------------------------------------------
    // Test Group 2: Store Settings Validation & Persistence
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Store Settings API]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    Settings.findOne = async () => null;
    const defaultRes = createMockRes();
    await settingsController.getSettings({}, defaultRes, () => {});
    assert(
      defaultRes.statusCode === 200 &&
        defaultRes.responseData.data.currency === 'INR' &&
        defaultRes.responseData.data.defaultLowStockThreshold === 5,
      'GET /api/settings returns safe defaults when document does not yet exist'
    );

    const badCurrRes = createMockRes();
    await settingsController.updateSettings({ body: { currency: 'EUR' } }, badCurrRes, () => {});
    assert(badCurrRes.statusCode === 400, 'Unsupported currency rejected with 400');

    const badThreshRes = createMockRes();
    await settingsController.updateSettings({ body: { defaultLowStockThreshold: 0 } }, badThreshRes, () => {});
    assert(badThreshRes.statusCode === 400, 'defaultLowStockThreshold < 1 rejected with 400');

    const badViewRes = createMockRes();
    await settingsController.updateSettings({ body: { defaultProductView: 'kanban' } }, badViewRes, () => {});
    assert(badViewRes.statusCode === 400, 'Invalid defaultProductView rejected with 400');

    let savedSettingsPayload = null;
    Settings.findOneAndUpdate = async (filter, update) => {
      savedSettingsPayload = update.$set;
      return { ...update.$set, updatedAt: new Date() };
    };
    const saveRes = createMockRes();
    await settingsController.updateSettings(
      {
        body: {
          shopName: '  Heritage Decor  ',
          storeAddress: 'MG Road',
          currency: 'INR',
          defaultLowStockThreshold: 8,
          defaultProductView: 'grid',
        },
      },
      saveRes,
      () => {}
    );
    assert(
      saveRes.statusCode === 200 &&
        savedSettingsPayload.shopName === 'Heritage Decor' &&
        savedSettingsPayload.defaultLowStockThreshold === 8 &&
        saveRes.responseData.data.defaultProductView === 'grid',
      'PUT /api/settings persists validated store preferences'
    );

    // Guard against changing Settings.currency while unclassified historical sales exist
    Settings.findOne = async () => ({ currency: 'INR', shopName: 'Heritage Decor' });
    Sale.countDocuments = async () => 4;
    const blockedSwitchRes = createMockRes();
    await settingsController.updateSettings({ body: { currency: 'USD' } }, blockedSwitchRes, () => {});
    assert(
      blockedSwitchRes.statusCode === 409 &&
        blockedSwitchRes.responseData.error === 'UnclassifiedHistoricalSales' &&
        blockedSwitchRes.responseData.unclassifiedSalesCount === 4,
      'Changing Settings.currency INR -> USD blocked with 409 while 4 unclassified historical sales exist'
    );

    // Updating non-currency fields still works even with unclassified historical sales
    const shopOnlyRes = createMockRes();
    await settingsController.updateSettings({ body: { shopName: 'Heritage Gifts' } }, shopOnlyRes, () => {});
    assert(shopOnlyRes.statusCode === 200, 'Updating shopName succeeds even with unclassified historical sales');

    // Changing currency succeeds once all historical sales have recorded currency snapshots
    Sale.countDocuments = async () => 0;
    const allowedSwitchRes = createMockRes();
    await settingsController.updateSettings({ body: { currency: 'USD' } }, allowedSwitchRes, () => {});
    assert(
      allowedSwitchRes.statusCode === 200 && allowedSwitchRes.responseData.data.currency === 'USD',
      'Changing Settings.currency INR -> USD succeeds when zero unclassified historical sales exist'
    );

    // -------------------------------------------------------------
    // Test Group 3: Account Profile & Password Change
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Owner Account & Password Change]');
    const existingHash = await bcrypt.hash('OldPassword!123', 10);
    const makeMockUser = () => ({
      _id: userId,
      email: 'owner@stockroom.com',
      username: 'Shop Owner',
      passwordHash: existingHash,
      save: async function () {},
    });

    const missingCurrPwdRes = createMockRes();
    await settingsController.updateAccount(
      { user: { _id: userId }, body: { newPassword: 'NewPassword!456', confirmPassword: 'NewPassword!456' } },
      missingCurrPwdRes,
      () => {}
    );
    assert(missingCurrPwdRes.statusCode === 400, 'Password change without currentPassword returns 400');

    const mismatchPwdRes = createMockRes();
    await settingsController.updateAccount(
      { user: { _id: userId }, body: { currentPassword: 'OldPassword!123', newPassword: 'NewPassword!456', confirmPassword: 'Different!456' } },
      mismatchPwdRes,
      () => {}
    );
    assert(mismatchPwdRes.statusCode === 400, 'Mismatched password confirmation returns 400');

    User.findById = async () => makeMockUser();
    const wrongPwdRes = createMockRes();
    await settingsController.updateAccount(
      { user: { _id: userId }, body: { currentPassword: 'WrongPassword!', newPassword: 'NewPassword!456', confirmPassword: 'NewPassword!456' } },
      wrongPwdRes,
      () => {}
    );
    assert(wrongPwdRes.statusCode === 401 && wrongPwdRes.responseData.error === 'InvalidPassword', 'Incorrect currentPassword returns 401');

    const validUser = makeMockUser();
    User.findById = async () => validUser;
    const okAcctRes = createMockRes();
    await settingsController.updateAccount(
      {
        user: { _id: userId },
        body: {
          username: '  Aarav Patel  ',
          currentPassword: 'OldPassword!123',
          newPassword: 'NewPassword!456',
          confirmPassword: 'NewPassword!456',
        },
      },
      okAcctRes,
      () => {}
    );
    const newHashValid = await bcrypt.compare('NewPassword!456', validUser.passwordHash);
    assert(
      okAcctRes.statusCode === 200 &&
        okAcctRes.responseData.user.username === 'Aarav Patel' &&
        !okAcctRes.responseData.user.passwordHash &&
        okAcctRes.responseData.passwordChanged === true &&
        newHashValid,
      'Valid account update hashes new password with bcrypt and never leaks passwordHash'
    );

    // -------------------------------------------------------------
    // Test Group 4: Archived Products Filtering & Safe Restore
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Archived Products & Safe Restore]');

    let capturedFilter = null;
    Product.countDocuments = async (f) => { capturedFilter = f; return 0; };
    Product.find = (f) => {
      capturedFilter = f;
      return {
        sort() { return this; },
        skip() { return this; },
        limit() { return Promise.resolve([]); },
      };
    };

    await productController.getProducts({ query: { archivedOnly: 'true', search: 'aroma' } }, createMockRes(), () => {});
    assert(
      capturedFilter.isArchived === true &&
        Array.isArray(capturedFilter.$or) &&
        capturedFilter.$or.length === 4 &&
        ['name', 'sku', 'barcode', 'category'].every((k) => capturedFilter.$or.some((c) => Boolean(c[k]))),
      'GET /api/products?archivedOnly=true filters archived products and searches name/sku/barcode/category'
    );

    const badRestoreId = createMockRes();
    await productController.restoreProduct({ params: { id: 'bad-id' } }, badRestoreId, () => {});
    assert(badRestoreId.statusCode === 400, 'Invalid ID on restore returns 400');

    Product.findById = async () => null;
    const missingRestore = createMockRes();
    await productController.restoreProduct({ params: { id: productId } }, missingRestore, () => {});
    assert(missingRestore.statusCode === 404, 'Restoring missing product returns 404');

    const makeProd = (overrides = {}) =>
      new Product({
        _id: new mongoose.Types.ObjectId(productId),
        name: 'Brass Diya',
        category: 'Home Décor',
        sku: 'SKU-DIYA-99',
        quantity: 6,
        costPrice: 200,
        sellingPrice: 500,
        isArchived: true,
        archivedAt: new Date(),
        ...overrides,
      });

    Product.findById = async () => makeProd({ isArchived: false });
    const activeRestore = createMockRes();
    await productController.restoreProduct({ params: { id: productId } }, activeRestore, () => {});
    assert(activeRestore.statusCode === 409 && activeRestore.responseData.error === 'ProductNotArchived', 'Restoring active product returns 409');

    Product.findById = async () => makeProd();
    Category.findOne = async () => null;
    const missingCatRestore = createMockRes();
    await productController.restoreProduct({ params: { id: productId } }, missingCatRestore, () => {});
    assert(missingCatRestore.statusCode === 409 && missingCatRestore.responseData.error === 'CategoryMissing', 'Restoring product whose category was deleted returns 409 CategoryMissing');

    Category.findOne = async () => ({ name: 'Home Décor' });
    Product.findOne = async () => ({ _id: new mongoose.Types.ObjectId(), sku: 'SKU-DIYA-99' });
    const skuConflictRestore = createMockRes();
    await productController.restoreProduct({ params: { id: productId } }, skuConflictRestore, () => {});
    assert(skuConflictRestore.statusCode === 409 && skuConflictRestore.responseData.error === 'DuplicateSKU', 'Restoring product with conflicting SKU returns 409 DuplicateSKU');

    Product.findOne = async () => null;
    let restoreUpdateDoc = null;
    Product.findByIdAndUpdate = async (id, update) => {
      restoreUpdateDoc = update;
      return makeProd({ isArchived: false, archivedAt: null });
    };
    const okRestore = createMockRes();
    await productController.restoreProduct({ params: { id: productId } }, okRestore, () => {});
    assert(
      okRestore.statusCode === 200 &&
        okRestore.responseData.data.isArchived === false &&
        restoreUpdateDoc.$set.isArchived === false &&
        restoreUpdateDoc.$set.archivedAt === null,
      'Valid restore sets isArchived=false, clears archivedAt, and preserves product data'
    );

    // Regression: creating a product whose SKU matches an archived product returns clear guidance
    Category.findOne = async () => ({ name: 'Home Décor' });
    Product.findOne = async () => ({ _id: new mongoose.Types.ObjectId(), sku: 'SKU-DIYA-99', isArchived: true });
    const archivedSkuCreate = createMockRes();
    await productController.createProduct(
      {
        body: {
          name: 'Another Diya',
          category: 'Home Décor',
          sku: 'SKU-DIYA-99',
          quantity: 1,
          costPrice: 10,
          sellingPrice: 20,
        },
      },
      archivedSkuCreate,
      () => {}
    );
    assert(
      archivedSkuCreate.statusCode === 409 &&
        archivedSkuCreate.responseData.error === 'DuplicateSKU' &&
        archivedSkuCreate.responseData.message.includes('Archived Products'),
      'Duplicate SKU held by archived product returns 409 referencing Archived Products'
    );

    // -------------------------------------------------------------
    // Test Group 5: Settings Persistence Across Logout & Login (Simulated DB Store)
    // -------------------------------------------------------------
    console.log('\n[Test Group 5: Settings Persistence Across Logout & Login]');
    let persistedDoc = null;
    Settings.findOne = async () => persistedDoc;
    Settings.findOneAndUpdate = async (filter, update) => {
      persistedDoc = {
        ...(persistedDoc || {}),
        ...update.$set,
        singletonKey: 'default',
        updatedAt: new Date(),
      };
      return persistedDoc;
    };

    const origUserFindOne = User.findOne;
    const demoPassword = 'DemoOwnerPassword123!';
    const demoHash = await bcrypt.hash(demoPassword, 10);
    const demoUser = {
      _id: new mongoose.Types.ObjectId(userId),
      id: userId,
      email: 'owner@example.com',
      username: 'Shop Owner',
      passwordHash: demoHash,
      role: 'admin',
      isActive: true,
    };
    User.findOne = async () => demoUser;
    User.findById = () => ({
      select: async () => ({
        _id: demoUser._id,
        email: demoUser.email,
        username: demoUser.username,
        role: demoUser.role,
        isActive: demoUser.isActive,
      }),
    });

    const httpWithCookie = (opts) =>
      new Promise((resolve, reject) => {
        const port = server.address().port;
        const headers = { ...(opts.headers || {}) };
        let bodyData = '';
        if (opts.body) {
          bodyData = JSON.stringify(opts.body);
          headers['Content-Type'] = 'application/json';
          headers['Content-Length'] = Buffer.byteLength(bodyData);
        }
        const req = http.request(
          { hostname: '127.0.0.1', port, path: opts.path, method: opts.method, headers },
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
              resolve({ statusCode: res.statusCode, headers: res.headers, data });
            });
          }
        );
        req.on('error', reject);
        if (bodyData) req.write(bodyData);
        req.end();
      });

    try {
      // 1. Login
      const login1 = await httpWithCookie({
        method: 'POST',
        path: '/api/auth/login',
        body: { email: demoUser.email, password: demoPassword },
      });
      const cookie1 = (login1.headers['set-cookie'] || [])[0]?.split(';')[0] || '';
      assert(login1.statusCode === 200 && cookie1.startsWith('stockroom_token='), 'Initial login issues auth cookie');

      // 2. Save settings (USD, grid, threshold 12, custom shopName & address)
      const putRes = await httpWithCookie({
        method: 'PUT',
        path: '/api/settings',
        headers: { Cookie: cookie1 },
        body: {
          shopName: 'Terracotta & Co.',
          storeAddress: '42 MG Road, Bengaluru',
          currency: 'USD',
          defaultLowStockThreshold: 12,
          defaultProductView: 'grid',
        },
      });
      assert(putRes.statusCode === 200 && putRes.data?.data?.currency === 'USD', 'Authenticated PUT /api/settings persists USD + grid + threshold');

      // 3. Logout clears auth cookie
      const logoutRes = await httpWithCookie({
        method: 'POST',
        path: '/api/auth/logout',
        headers: { Cookie: cookie1 },
      });
      const clearedCookie = (logoutRes.headers['set-cookie'] || [])[0] || '';
      assert(logoutRes.statusCode === 200 && clearedCookie.includes('stockroom_token=;'), 'Logout clears auth cookie');

      // 4. Unauthenticated GET after logout is rejected
      const unauthGet = await httpWithCookie({ method: 'GET', path: '/api/settings' });
      assert(unauthGet.statusCode === 401, 'GET /api/settings returns 401 after logout');

      // 5. Re-login and verify settings persist identically
      const login2 = await httpWithCookie({
        method: 'POST',
        path: '/api/auth/login',
        body: { email: demoUser.email, password: demoPassword },
      });
      const cookie2 = (login2.headers['set-cookie'] || [])[0]?.split(';')[0] || '';
      const getAfterLogin = await httpWithCookie({
        method: 'GET',
        path: '/api/settings',
        headers: { Cookie: cookie2 },
      });
      const saved = getAfterLogin.data?.data;
      assert(
        getAfterLogin.statusCode === 200 &&
          saved?.shopName === 'Terracotta & Co.' &&
          saved?.storeAddress === '42 MG Road, Bengaluru' &&
          saved?.currency === 'USD' &&
          saved?.defaultLowStockThreshold === 12 &&
          saved?.defaultProductView === 'grid',
        'Settings persist identically after logout and fresh login'
      );
    } finally {
      User.findOne = origUserFindOne;
    }
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Settings.findOne = origSettingsFindOne;
    Settings.findOneAndUpdate = origSettingsFindOneAndUpdate;
    User.findById = origUserFindById;
    Product.find = origProdFind;
    Product.findById = origProdFindById;
    Product.findOne = origProdFindOne;
    Product.countDocuments = origProdCount;
    Product.findByIdAndUpdate = origProdUpdate;
    Category.findOne = origCatFindOne;
    Sale.countDocuments = origSaleCount;
    server.close();
  }

  console.log(`\n=== Integration Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runIntegrationTests().catch((err) => {
  console.error('Integration test suite crashed:', err);
  process.exit(1);
});
