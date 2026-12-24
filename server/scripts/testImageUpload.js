const http = require('http');
const mongoose = require('mongoose');

// Configure isolated test environment (NO real Cloudinary or MongoDB connections)
process.env.JWT_SECRET = 'test_secret_for_image_upload_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { generateToken, COOKIE_NAME } = require('../utils/token');
const { Product, Category, StockTransaction } = require('../models');
const productController = require('../controllers/productController');
const cloudinaryConfig = require('../config/cloudinary');
const { detectImageFormat, isMimeCompatible, MAX_IMAGE_SIZE_BYTES } = require('../middleware/uploadMiddleware');

console.log('=== Running Phase 9 Product Image Upload Test Suite (Mocked Cloudinary) ===\n');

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

// Valid minimal magic-byte image buffers
const VALID_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 0x11)]);
const VALID_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 0x22),
]);
const VALID_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.alloc(32, 0x33),
]);
const FAKE_IMAGE = Buffer.from('<html><script>alert(1)</script></html>');

function buildMultipartBody(boundary, fieldName, filename, contentType, contentBuffer) {
  const header = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return Buffer.concat([header, contentBuffer, footer]);
}

function makeRequest(server, { method, path, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const reqHeaders = { ...headers };
    if (body && !reqHeaders['Content-Length']) {
      reqHeaders['Content-Length'] = Buffer.byteLength(body);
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
    if (body) req.write(body);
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

async function runImageUploadTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const authToken = generateToken({
    userId: '507f1f77bcf86cd799439001',
    email: 'owner@stockroom.com',
    username: 'Shop Owner',
  });
  const authCookie = `${COOKIE_NAME}=${authToken}`;
  const productId = '507f1f77bcf86cd799439011';

  // Save original env & mocks
  const origEnv = {
    cloud: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
  };
  const origReadyState = mongoose.connection.readyState;
  const origFindById = Product.findById;
  const origFindByIdAndUpdate = Product.findByIdAndUpdate;
  const origFindByIdAndDelete = Product.findByIdAndDelete;
  const origFindOne = Product.findOne;
  const origCountDocuments = Product.countDocuments;
  const origCreate = Product.create;
  const origCategoryFindOne = Category.findOne;
  const origTxDeleteMany = StockTransaction.deleteMany;
  const origUploadBuffer = cloudinaryConfig.uploadImageBuffer;
  const origDeleteAsset = cloudinaryConfig.deleteImageAsset;
  const origGetStatus = cloudinaryConfig.getCloudinaryConfigStatus;
  const origEnsureConfigured = cloudinaryConfig.ensureCloudinaryConfigured;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Authentication Protection]');
    const boundary = '----StockroomTestBoundary123';
    const validMultipart = buildMultipartBody(boundary, 'image', 'vase.jpg', 'image/jpeg', VALID_JPEG);

    const unauthUpload = await makeRequest(server, {
      method: 'POST',
      path: `/api/products/${productId}/image`,
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: validMultipart,
    });
    assert(unauthUpload.statusCode === 401, 'Unauthenticated POST /api/products/:id/image returns 401');

    const unauthDelete = await makeRequest(server, {
      method: 'DELETE',
      path: `/api/products/${productId}/image`,
    });
    assert(unauthDelete.statusCode === 401, 'Unauthenticated DELETE /api/products/:id/image returns 401');

    // -------------------------------------------------------------
    // Test Group 2: Cloudinary Config Validation & Secret Redaction
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Cloudinary Config & Secret Redaction]');
    process.env.CLOUDINARY_CLOUD_NAME = 'your_cloudinary_cloud_name';
    process.env.CLOUDINARY_API_KEY = 'your_cloudinary_api_key';
    process.env.CLOUDINARY_API_SECRET = 'super_secret_value_12345';

    const placeholderStatus = cloudinaryConfig.getCloudinaryConfigStatus();
    assert(
      placeholderStatus.configured === false &&
        placeholderStatus.missing.includes('CLOUDINARY_CLOUD_NAME') &&
        placeholderStatus.missing.includes('CLOUDINARY_API_KEY'),
      'Placeholder Cloudinary env values are detected as unconfigured'
    );

    const redacted = cloudinaryConfig.sanitizeCloudinaryError(
      new Error('Auth failed with key super_secret_value_12345')
    );
    assert(
      !redacted.includes('super_secret_value_12345') && redacted.includes('[REDACTED]'),
      'sanitizeCloudinaryError redacts API secret from error messages'
    );

    // -------------------------------------------------------------
    // Test Group 3: Magic-Byte Validation & Multipart Limits
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: File Content, Type & Size Validation]');
    assert(detectImageFormat(VALID_JPEG) === 'jpeg' && isMimeCompatible('image/jpeg', 'jpeg'), 'Valid JPEG magic bytes accepted');
    assert(detectImageFormat(VALID_PNG) === 'png' && isMimeCompatible('image/png', 'png'), 'Valid PNG magic bytes accepted');
    assert(detectImageFormat(VALID_WEBP) === 'webp' && isMimeCompatible('image/webp', 'webp'), 'Valid WebP magic bytes accepted');
    assert(detectImageFormat(FAKE_IMAGE) === null, 'Spoofed HTML/script buffer rejected by magic-byte check');
    assert(!isMimeCompatible('image/png', 'jpeg'), 'Mismatched MIME vs magic bytes rejected');

    // Unsupported MIME type over real HTTP multipart
    const svgBody = buildMultipartBody(boundary, 'image', 'icon.svg', 'image/svg+xml', Buffer.from('<svg></svg>'));
    const svgRes = await makeRequest(server, {
      method: 'POST',
      path: `/api/products/${productId}/image`,
      headers: {
        Cookie: authCookie,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: svgBody,
    });
    assert(svgRes.statusCode === 400 && svgRes.data.error === 'UnsupportedImageType', 'Unsupported file type (SVG) returns HTTP 400');

    // Spoofed file renamed to .jpg with image/jpeg header
    const spoofBody = buildMultipartBody(boundary, 'image', 'fake.jpg', 'image/jpeg', FAKE_IMAGE);
    const spoofRes = await makeRequest(server, {
      method: 'POST',
      path: `/api/products/${productId}/image`,
      headers: {
        Cookie: authCookie,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: spoofBody,
    });
    assert(spoofRes.statusCode === 400 && spoofRes.data.error === 'InvalidImageContent', 'Spoofed non-image content disguised as .jpg returns HTTP 400');

    // Oversized file (> 5 MB)
    const oversizedBuf = Buffer.concat([VALID_JPEG, Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1024, 0x00)]);
    const oversizedBody = buildMultipartBody(boundary, 'image', 'huge.jpg', 'image/jpeg', oversizedBuf);
    const oversizedRes = await makeRequest(server, {
      method: 'POST',
      path: `/api/products/${productId}/image`,
      headers: {
        Cookie: authCookie,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: oversizedBody,
    });
    assert(oversizedRes.statusCode === 400 && oversizedRes.data.error === 'FileUploadError', 'Oversized file (> 5 MB) returns HTTP 400');

    // Missing file
    const missingFileRes = await makeRequest(server, {
      method: 'POST',
      path: `/api/products/${productId}/image`,
      headers: {
        Cookie: authCookie,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: Buffer.from(`--${boundary}--\r\n`),
    });
    assert(missingFileRes.statusCode === 400 && missingFileRes.data.error === 'MissingImageFile', 'Missing image file returns HTTP 400');

    // -------------------------------------------------------------
    // Test Group 4: Controller Upload, Replacement, Rollback & Deletion
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Upload, Replacement, Rollback & Deletion]');
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    const makeDoc = (overrides = {}) =>
      new Product({
        _id: new mongoose.Types.ObjectId(productId),
        name: 'Brass Diya Stand',
        category: 'Home Décor',
        quantity: 8,
        costPrice: 300,
        sellingPrice: 699,
        lowStockThreshold: 5,
        imageUrl: null,
        imagePublicId: null,
        ...overrides,
      });

    // Missing product returns 404 BEFORE calling Cloudinary
    let uploadCalled = false;
    cloudinaryConfig.ensureCloudinaryConfigured = () => ({ ok: true });
    cloudinaryConfig.getCloudinaryConfigStatus = () => ({ configured: true, missing: [] });
    cloudinaryConfig.uploadImageBuffer = async () => {
      uploadCalled = true;
      return { secureUrl: 'https://res.cloudinary.com/demo/new.jpg', publicId: 'stockroom/products/new_1' };
    };
    Product.findById = async () => null;

    const missingProdRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: '507f1f77bcf86cd799439099' }, file: { buffer: VALID_JPEG } },
      missingProdRes,
      () => {}
    );
    assert(missingProdRes.statusCode === 404 && !uploadCalled, 'Missing product returns 404 without uploading to Cloudinary');

    // Unconfigured Cloudinary returns 503 safely
    cloudinaryConfig.ensureCloudinaryConfigured = () => ({
      ok: false,
      message: 'Cloudinary is not configured.',
    });
    Product.findById = async () => makeDoc();
    const uncfgRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: productId }, file: { buffer: VALID_JPEG } },
      uncfgRes,
      () => {}
    );
    assert(uncfgRes.statusCode === 503 && uncfgRes.responseData.error === 'CloudinaryNotConfigured', 'Unconfigured Cloudinary returns HTTP 503 safely');

    // Successful initial upload
    cloudinaryConfig.ensureCloudinaryConfigured = () => ({ ok: true });
    let deletedIds = [];
    cloudinaryConfig.deleteImageAsset = async (pubId) => {
      deletedIds.push(pubId);
      return { result: 'ok' };
    };
    Product.findById = async () => makeDoc();
    Product.findByIdAndUpdate = async (id, update) =>
      makeDoc({ imageUrl: update.$set.imageUrl, imagePublicId: update.$set.imagePublicId });
    Product.countDocuments = async () => 0;

    const okUploadRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: productId }, file: { buffer: VALID_JPEG } },
      okUploadRes,
      () => {}
    );
    assert(
      okUploadRes.statusCode === 200 &&
        okUploadRes.responseData.data.imageUrl === 'https://res.cloudinary.com/demo/new.jpg' &&
        okUploadRes.responseData.data.imagePublicId === 'stockroom/products/new_1' &&
        okUploadRes.responseData.replacedPreviousImage === false,
      'Successful image upload stores secureUrl and publicId in MongoDB'
    );

    // Image replacement: upload new -> update DB -> delete old asset
    const callOrder = [];
    deletedIds = [];
    Product.findById = async () =>
      makeDoc({
        imageUrl: 'https://res.cloudinary.com/demo/old.jpg',
        imagePublicId: 'stockroom/products/old_1',
      });
    cloudinaryConfig.uploadImageBuffer = async () => {
      callOrder.push('upload_new');
      return { secureUrl: 'https://res.cloudinary.com/demo/v2.jpg', publicId: 'stockroom/products/new_2' };
    };
    Product.findByIdAndUpdate = async (id, update) => {
      callOrder.push('update_db');
      return makeDoc({ imageUrl: update.$set.imageUrl, imagePublicId: update.$set.imagePublicId });
    };
    cloudinaryConfig.deleteImageAsset = async (pubId) => {
      callOrder.push(`delete_${pubId}`);
      deletedIds.push(pubId);
      return { result: 'ok' };
    };

    const replaceRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: productId }, file: { buffer: VALID_PNG } },
      replaceRes,
      () => {}
    );
    assert(
      replaceRes.statusCode === 200 &&
        replaceRes.responseData.replacedPreviousImage === true &&
        replaceRes.responseData.previousImageCleanup === 'deleted' &&
        callOrder.join(',') === 'upload_new,update_db,delete_stockroom/products/old_1',
      'Image replacement executes strictly in order: upload new -> update DB -> delete old'
    );

    // Replacement skips deleting old publicId if shared by another product
    deletedIds = [];
    Product.countDocuments = async () => 1; // Another product shares old_1
    const sharedReplaceRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: productId }, file: { buffer: VALID_WEBP } },
      sharedReplaceRes,
      () => {}
    );
    assert(
      sharedReplaceRes.statusCode === 200 &&
        sharedReplaceRes.responseData.previousImageCleanup === 'skipped-shared' &&
        deletedIds.length === 0,
      'Shared Cloudinary asset is NEVER deleted when replacing image'
    );
    Product.countDocuments = async () => 0;

    // Cloudinary upload failure returns 502 and leaves DB untouched
    let dbTouched = false;
    cloudinaryConfig.uploadImageBuffer = async () => {
      const err = new Error('Cloudinary upstream timeout');
      err.code = 'CLOUDINARY_UPLOAD_ERROR';
      throw err;
    };
    Product.findByIdAndUpdate = async () => {
      dbTouched = true;
      return makeDoc();
    };
    const cloudFailRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: productId }, file: { buffer: VALID_JPEG } },
      cloudFailRes,
      () => {}
    );
    assert(
      cloudFailRes.statusCode === 502 && !dbTouched,
      'Cloudinary upload failure returns HTTP 502 without modifying MongoDB'
    );

    // Database update failure cleans up newly uploaded asset and keeps old image untouched
    deletedIds = [];
    cloudinaryConfig.uploadImageBuffer = async () => ({
      secureUrl: 'https://res.cloudinary.com/demo/orphan.jpg',
      publicId: 'stockroom/products/orphan_9',
    });
    Product.findByIdAndUpdate = async () => {
      throw new Error('Mongo write error');
    };
    let propagatedDbErr = null;
    const dbFailRes = createMockRes();
    await productController.uploadProductImage(
      { params: { id: productId }, file: { buffer: VALID_JPEG } },
      dbFailRes,
      (err) => {
        propagatedDbErr = err;
      }
    );
    assert(
      Boolean(propagatedDbErr) &&
        deletedIds.length === 1 &&
        deletedIds[0] === 'stockroom/products/orphan_9',
      'DB failure rolls back newly uploaded Cloudinary image and never touches old image'
    );

    // Image removal: updates DB first, then deletes Cloudinary asset
    const removeOrder = [];
    Product.findById = async () =>
      makeDoc({
        imageUrl: 'https://res.cloudinary.com/demo/rem.jpg',
        imagePublicId: 'stockroom/products/rem_1',
      });
    Product.findByIdAndUpdate = async (id, update) => {
      removeOrder.push('clear_db');
      return makeDoc({ imageUrl: update.$set.imageUrl, imagePublicId: update.$set.imagePublicId });
    };
    cloudinaryConfig.deleteImageAsset = async (pubId) => {
      removeOrder.push(`delete_${pubId}`);
      return { result: 'ok' };
    };

    const removeRes = createMockRes();
    await productController.deleteProductImage({ params: { id: productId } }, removeRes, () => {});
    assert(
      removeRes.statusCode === 200 &&
        removeRes.responseData.data.imageUrl === null &&
        removeRes.responseData.data.imagePublicId === null &&
        removeRes.responseData.cloudinaryCleanup === 'deleted' &&
        removeOrder.join(',') === 'clear_db,delete_stockroom/products/rem_1',
      'Image removal updates DB first and then deletes Cloudinary asset'
    );

    // Image removal when Cloudinary deletion fails keeps DB consistent
    cloudinaryConfig.deleteImageAsset = async () => {
      throw new Error('Cloudinary delete network error');
    };
    const removeCloudFailRes = createMockRes();
    await productController.deleteProductImage({ params: { id: productId } }, removeCloudFailRes, () => {});
    assert(
      removeCloudFailRes.statusCode === 200 &&
        removeCloudFailRes.responseData.data.imageUrl === null &&
        removeCloudFailRes.responseData.cloudinaryCleanup === 'failed',
      'Cloudinary failure during removal keeps DB cleared and reports cleanup warning'
    );

    // Unauthorized deletion prevention: user cannot inject arbitrary imagePublicId via POST/PUT
    Category.findOne = async () => ({ name: 'Home Décor' });
    Product.findOne = async () => null;
    let createdPayload = null;
    const origStartSess = mongoose.startSession;
    const origTxCreate = StockTransaction.create;
    mongoose.startSession = async () => ({
      startTransaction() {},
      commitTransaction: async () => {},
      abortTransaction: async () => {},
      endSession() {},
    });
    StockTransaction.create = async (docs) => [{ ...docs[0], _id: new mongoose.Types.ObjectId() }];
    Product.create = async (arg) => {
      const payload = Array.isArray(arg) ? arg[0] : arg;
      createdPayload = payload;
      const doc = makeDoc(payload);
      return Array.isArray(arg) ? [doc] : doc;
    };
    const injectCreateRes = createMockRes();
    await productController.createProduct(
      {
        body: {
          name: 'Spoofed Item',
          category: 'Home Décor',
          quantity: 2,
          costPrice: 100,
          sellingPrice: 200,
          imagePublicId: 'stockroom/products/victim_asset_id',
        },
      },
      injectCreateRes,
      () => {}
    );
    mongoose.startSession = origStartSess;
    StockTransaction.create = origTxCreate;
    assert(
      injectCreateRes.statusCode === 201 && createdPayload.imagePublicId === null,
      'POST /api/products ignores user-supplied imagePublicId'
    );

    let updatedDoc = null;
    Product.findById = async () => makeDoc();
    Product.findOneAndUpdate = async (filter, update) => {
      updatedDoc = update;
      return makeDoc({ name: 'Renamed Item' });
    };
    const injectUpdateRes = createMockRes();
    await productController.updateProduct(
      {
        params: { id: productId },
        body: { name: 'Renamed Item', imagePublicId: 'stockroom/products/victim_asset_id' },
      },
      injectUpdateRes,
      () => {}
    );
    assert(
      injectUpdateRes.statusCode === 200 && updatedDoc.$set.imagePublicId === undefined,
      'PUT /api/products/:id ignores user-supplied imagePublicId'
    );

    // Archiving (soft-deleting) a product preserves its Cloudinary image for audit history
    deletedIds = [];
    cloudinaryConfig.deleteImageAsset = async (pubId) => {
      deletedIds.push(pubId);
      return { result: 'ok' };
    };
    const origTxCnt = StockTransaction.countDocuments;
    StockTransaction.countDocuments = async () => 2;
    Product.findById = async () => makeDoc({ imagePublicId: 'stockroom/products/prod_del_1' });
    Product.findByIdAndUpdate = async () => makeDoc({ imagePublicId: 'stockroom/products/prod_del_1', isArchived: true });
    const prodDelRes = createMockRes();
    await productController.deleteProduct({ params: { id: productId } }, prodDelRes, () => {});
    StockTransaction.countDocuments = origTxCnt;
    assert(
      prodDelRes.statusCode === 200 &&
        prodDelRes.responseData.data.isArchived === true &&
        prodDelRes.responseData.data.preservedTransactionsCount === 2 &&
        deletedIds.length === 0,
      'Archiving a product preserves its Cloudinary asset and transaction history'
    );
  } finally {
    process.env.CLOUDINARY_CLOUD_NAME = origEnv.cloud;
    process.env.CLOUDINARY_API_KEY = origEnv.key;
    process.env.CLOUDINARY_API_SECRET = origEnv.secret;
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Product.findById = origFindById;
    Product.findByIdAndUpdate = origFindByIdAndUpdate;
    Product.findByIdAndDelete = origFindByIdAndDelete;
    Product.findOne = origFindOne;
    Product.countDocuments = origCountDocuments;
    Product.create = origCreate;
    Category.findOne = origCategoryFindOne;
    StockTransaction.deleteMany = origTxDeleteMany;
    cloudinaryConfig.uploadImageBuffer = origUploadBuffer;
    cloudinaryConfig.deleteImageAsset = origDeleteAsset;
    cloudinaryConfig.getCloudinaryConfigStatus = origGetStatus;
    cloudinaryConfig.ensureCloudinaryConfigured = origEnsureConfigured;
    server.close();
  }

  console.log(`\n=== Image Upload Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runImageUploadTests().catch((err) => {
  console.error('Image upload test suite crashed:', err);
  process.exit(1);
});
