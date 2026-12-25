const http = require('http');
const mongoose = require('mongoose');

// Isolated test environment (NO live MongoDB calls)
process.env.JWT_SECRET = 'test_secret_for_customers_suite_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { Customer, Sale } = require('../models');
const customerController = require('../controllers/customerController');

const { normalizePhone } = Customer;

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

function createMockRes() {
  const res = {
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
  return res;
}

function request(server, method, path) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const req = http.request({ hostname: '127.0.0.1', port, path, method }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(body); } catch { /* ignore */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function runCustomerTests() {
  console.log('=== Starting Phase 17 Customer Management Test Suite ===\n');

  const server = app.listen(0);
  const origReadyState = mongoose.connection.readyState;
  const origFind = Customer.find;
  const origFindById = Customer.findById;
  const origCreate = Customer.create;
  const origFindByIdAndUpdate = Customer.findByIdAndUpdate;
  const origCount = Customer.countDocuments;
  const origAgg = Customer.aggregate;
  const origSaleAgg = Sale.aggregate;
  const origSaleCount = Sale.countDocuments;
  const origSaleFind = Sale.find;

  try {
    // -------------------------------------------------------------
    // Test Group 1: Auth Protection
    // -------------------------------------------------------------
    console.log('[Test Group 1: Auth Protection]');
    const fakeId = new mongoose.Types.ObjectId();
    const routes = [
      ['GET', '/api/customers'],
      ['GET', '/api/customers/summary'],
      ['GET', '/api/customers/check-phone?phone=9876543210'],
      ['POST', '/api/customers'],
      ['GET', `/api/customers/${fakeId}`],
      ['GET', `/api/customers/${fakeId}/sales`],
      ['PUT', `/api/customers/${fakeId}`],
      ['DELETE', `/api/customers/${fakeId}`],
      ['POST', `/api/customers/${fakeId}/restore`],
    ];
    for (const [m, p] of routes) {
      const r = await request(server, m, p);
      assert(r.status === 401, `Unauthenticated ${m} ${p} returns 401`);
    }

    // -------------------------------------------------------------
    // Test Group 2: Phone Normalization (Indian vs International)
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Indian vs International Phone Normalization]');
    assert(normalizePhone('+91 98765-43210') === '9876543210', 'Normalizes "+91 98765-43210" to "9876543210"');
    assert(normalizePhone('919876543210') === '9876543210', 'Normalizes "919876543210" to "9876543210"');
    assert(normalizePhone('91 98765 43210') === '9876543210', 'Normalizes "91 98765 43210" to "9876543210"');
    assert(normalizePhone('9876543210') === '9876543210', 'Normalizes local "9876543210" to "9876543210"');
    assert(
      normalizePhone('+1 9876543210') === '+19876543210' &&
        normalizePhone('+1 9876543210') !== normalizePhone('9876543210'),
      'International +1 number does NOT collide with Indian local 10-digit number'
    );
    assert(
      normalizePhone('+44 7700 900077') === '+447700900077' &&
        normalizePhone('+44 7700 900077') !== normalizePhone('7700900077'),
      'International +44 number preserves prefix and does NOT truncate to last 10 digits'
    );
    assert(
      normalizePhone('0044 7700 900077') === '00447700900077',
      'Non-Indian 00-prefixed international digits stay intact without truncation'
    );
    assert(normalizePhone('   ') === '' && normalizePhone('') === '', 'Empty/whitespace phone normalizes to empty string');

    // Schema validation test
    const badEmailDoc = new Customer({ name: 'Asha', email: 'not-an-email' });
    const badEmailErr = badEmailDoc.validateSync();
    assert(Boolean(badEmailErr?.errors?.email), 'Customer schema rejects invalid email');

    const shortNameDoc = new Customer({ name: 'A' });
    const shortNameErr = shortNameDoc.validateSync();
    assert(Boolean(shortNameErr?.errors?.name), 'Customer schema rejects 1-character name');

    const goodDoc = new Customer({ name: 'Asha Verma', phone: '+91 98765 43210', email: 'ASHA@TEST.COM' });
    let goodErr = null;
    try {
      await goodDoc.validate();
    } catch (e) {
      goodErr = e;
    }
    assert(!goodErr && goodDoc.phoneNormalized === '9876543210' && goodDoc.email === 'asha@test.com', 'Customer pre-validate normalizes Indian phone and lowercases email');

    // Enable mocked connected DB state
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

    const store = [];
    Customer.find = (filter = {}) => {
      const matchFn = (doc) => {
        if (filter.phoneNormalized && doc.phoneNormalized !== filter.phoneNormalized) return false;
        if (filter._id?.$ne && String(doc._id) === String(filter._id.$ne)) return false;
        if (filter.isArchived === true && doc.isArchived !== true) return false;
        if (filter.isArchived?.$ne === true && doc.isArchived === true) return false;
        return true;
      };
      const matched = store.filter(matchFn);
      return {
        select() { return this; },
        collation() { return this; },
        sort() { return this; },
        skip(n) { this._skip = n; return this; },
        limit(n) { this._limit = n; return this; },
        lean: async () => matched.slice(this._skip || 0, this._limit ? (this._skip || 0) + this._limit : undefined),
        then(resolve, reject) {
          Promise.resolve(matched.slice(this._skip || 0, this._limit ? (this._skip || 0) + this._limit : undefined)).then(resolve, reject);
        },
      };
    };
    Customer.countDocuments = async (filter = {}) => {
      return store.filter((doc) => {
        if (filter.isArchived === true) return doc.isArchived === true;
        if (filter.isArchived?.$ne === true) return doc.isArchived !== true;
        return true;
      }).length;
    };
    Customer.create = async (data) => {
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        ...data,
        phoneNormalized: normalizePhone(data.phone || ''),
        isArchived: false,
        archivedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.push(doc);
      return doc;
    };
    Customer.findById = (id) => {
      const found = store.find((d) => String(d._id) === String(id)) || null;
      return {
        select() { return this; },
        then(resolve, reject) { Promise.resolve(found).then(resolve, reject); },
      };
    };
    Customer.findByIdAndUpdate = async (id, update) => {
      const found = store.find((d) => String(d._id) === String(id));
      if (!found) return null;
      Object.assign(found, update.$set || {}, { updatedAt: new Date() });
      return found;
    };
    Sale.aggregate = async () => [];

    // -------------------------------------------------------------
    // Test Group 3: Create & Duplicate Phone Warning / Override
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Create, Duplicate Phone Warning & Override]');
    const badCreateRes = createMockRes();
    await customerController.createCustomer({ body: { name: 'X' } }, badCreateRes, () => {});
    assert(badCreateRes.statusCode === 400, 'Create rejects customer name shorter than 2 chars');

    const create1Res = createMockRes();
    await customerController.createCustomer(
      { body: { name: 'Priya Nair', phone: '+91 98765-43210', email: 'priya@example.com' } },
      create1Res,
      () => {}
    );
    assert(
      create1Res.statusCode === 201 && create1Res.responseData.data.phoneNormalized === '9876543210',
      'POST /api/customers creates customer with normalized Indian phone'
    );
    const priyaId = create1Res.responseData.data.id;

    // Duplicate using local 10-digit format must return 409
    const dupRes = createMockRes();
    await customerController.createCustomer(
      { body: { name: 'Rohan Nair', phone: '9876543210' } },
      dupRes,
      () => {}
    );
    assert(
      dupRes.statusCode === 409 &&
        dupRes.responseData.error === 'DuplicatePhone' &&
        dupRes.responseData.matches.length === 1 &&
        dupRes.responseData.matches[0].id === priyaId,
      'Local 10-digit phone triggers 409 DuplicatePhone against +91 profile'
    );

    // Explicit check-phone endpoint returns match for "91 98765 43210"
    const chkRes = createMockRes();
    await customerController.checkPhoneDuplicate({ query: { phone: '91 98765 43210' } }, chkRes, () => {});
    assert(
      chkRes.statusCode === 200 && chkRes.responseData.data.hasDuplicates === true,
      'GET /api/customers/check-phone detects 91-prefixed duplicate'
    );

    // International +1 with same last 10 digits must NOT trigger duplicate warning
    const intlRes = createMockRes();
    await customerController.createCustomer(
      { body: { name: 'US Buyer', phone: '+1 9876543210' } },
      intlRes,
      () => {}
    );
    assert(
      intlRes.statusCode === 201 && intlRes.responseData.data.phoneNormalized === '+19876543210',
      'International +1 number with same 10 trailing digits does NOT collide'
    );

    // Shared family phone succeeds with allowDuplicatePhone: true
    const sharedRes = createMockRes();
    await customerController.createCustomer(
      { body: { name: 'Rohan Nair', phone: '9876543210', allowDuplicatePhone: true } },
      sharedRes,
      () => {}
    );
    assert(
      sharedRes.statusCode === 201 && sharedRes.responseData.data.name === 'Rohan Nair',
      'Shared family phone succeeds when allowDuplicatePhone: true'
    );

    // Multiple customers with no phone never conflict
    const noPhone1 = createMockRes();
    const noPhone2 = createMockRes();
    await customerController.createCustomer({ body: { name: 'Walkin Regular 1', phone: '' } }, noPhone1, () => {});
    await customerController.createCustomer({ body: { name: 'Walkin Regular 2', phone: '' } }, noPhone2, () => {});
    assert(noPhone1.statusCode === 201 && noPhone2.statusCode === 201, 'Empty phone numbers never trigger duplicate warnings');

    // -------------------------------------------------------------
    // Test Group 4: Update, Archive, Restore & Stats
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Update, Archive, Restore & Analytics]');
    const updateSelfRes = createMockRes();
    await customerController.updateCustomer(
      { params: { id: priyaId }, body: { name: 'Priya Menon', phone: '9876543210' } },
      updateSelfRes,
      () => {}
    );
    // Should conflict with Rohan Nair who shares 9876543210 unless allowDuplicatePhone is true
    assert(updateSelfRes.statusCode === 409, 'Update detects duplicate against another customer sharing phone');

    const updateOverrideRes = createMockRes();
    await customerController.updateCustomer(
      { params: { id: priyaId }, body: { name: 'Priya Menon', phone: '9876543210', allowDuplicatePhone: true } },
      updateOverrideRes,
      () => {}
    );
    assert(updateOverrideRes.statusCode === 200 && updateOverrideRes.responseData.data.name === 'Priya Menon', 'Update succeeds with allowDuplicatePhone override');

    // Customer stats (completed sales only, zero-division safe)
    const lastSaleDate = new Date('2026-12-20T10:00:00Z');
    let capturedSalePipeline = null;
    Sale.aggregate = async (pipeline) => {
      capturedSalePipeline = pipeline;
      return [{ _id: priyaId, totalOrders: 3, totalSpending: 4500, lastPurchaseDate: lastSaleDate, firstPurchaseDate: new Date('2026-11-01T10:00:00Z') }];
    };
    const detailRes = createMockRes();
    await customerController.getCustomerById({ params: { id: priyaId } }, detailRes, () => {});
    assert(
      detailRes.statusCode === 200 &&
        capturedSalePipeline[0].$match.status === 'COMPLETED' &&
        detailRes.responseData.data.totalOrders === 3 &&
        detailRes.responseData.data.totalSpending === 4500 &&
        detailRes.responseData.data.averageOrderValue === 1500,
      'GET /api/customers/:id computes completed-sales lifetime stats & average order value'
    );

    // Zero-order customer avoids divide-by-zero
    Sale.aggregate = async () => [];
    const zeroRes = createMockRes();
    await customerController.getCustomerById({ params: { id: priyaId } }, zeroRes, () => {});
    assert(
      zeroRes.responseData.data.totalOrders === 0 && zeroRes.responseData.data.averageOrderValue === 0,
      'Zero-order customer returns averageOrderValue === 0 safely'
    );

    // Archive & double archive guard
    const archRes = createMockRes();
    await customerController.archiveCustomer({ params: { id: priyaId } }, archRes, () => {});
    assert(archRes.statusCode === 200 && archRes.responseData.data.isArchived === true, 'DELETE /api/customers/:id soft-archives customer');

    const archAgainRes = createMockRes();
    await customerController.archiveCustomer({ params: { id: priyaId } }, archAgainRes, () => {});
    assert(archAgainRes.statusCode === 409, 'Double archive returns 409 AlreadyArchived');

    // Archived customer purchase history stays accessible
    let capturedHistoryFilter = null;
    Sale.countDocuments = async (f) => { capturedHistoryFilter = f; return 1; };
    Sale.find = () => ({
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      populate: async () => [{
        _id: new mongoose.Types.ObjectId(),
        invoiceNumber: 'INV-20261225-0001',
        items: [{ productId: new mongoose.Types.ObjectId(), name: 'Vase', quantity: 1, unitPrice: 1200, unitCost: 600, lineTotal: 1200, lineCost: 600 }],
        subtotal: 1200,
        discount: 0,
        total: 1200,
        paymentMethod: 'UPI',
        status: 'COMPLETED',
        customerId: priyaId,
        customerSnapshot: { name: 'Priya Nair', phone: '+91 98765-43210' },
        saleDate: lastSaleDate,
      }],
    });
    const histRes = createMockRes();
    await customerController.getCustomerSales({ params: { id: priyaId }, query: { page: '1', limit: '10' } }, histRes, () => {});
    assert(
      histRes.statusCode === 200 &&
        capturedHistoryFilter.status === 'COMPLETED' &&
        histRes.responseData.data[0].customerSnapshot.name === 'Priya Nair',
      'Archived customer purchase history stays intact with frozen snapshot name'
    );

    // Restore & double restore guard
    const restoreRes = createMockRes();
    await customerController.restoreCustomer({ params: { id: priyaId } }, restoreRes, () => {});
    assert(restoreRes.statusCode === 200 && restoreRes.responseData.data.isArchived === false, 'POST /api/customers/:id/restore restores customer');

    const restoreAgainRes = createMockRes();
    await customerController.restoreCustomer({ params: { id: priyaId } }, restoreAgainRes, () => {});
    assert(restoreAgainRes.statusCode === 409, 'Restoring active customer returns 409');

    // Invalid ID & 404 checks
    const invalidIdRes = createMockRes();
    await customerController.getCustomerById({ params: { id: 'bad-id' } }, invalidIdRes, () => {});
    assert(invalidIdRes.statusCode === 400, 'Invalid customer ID returns 400');

    const notFoundRes = createMockRes();
    await customerController.getCustomerById({ params: { id: new mongoose.Types.ObjectId().toString() } }, notFoundRes, () => {});
    assert(notFoundRes.statusCode === 404, 'Missing customer returns 404');

    // Stat-sorted aggregation path check
    let aggUsed = false;
    Customer.aggregate = async () => {
      aggUsed = true;
      return [{ meta: [{ total: 1 }], docs: [store[0]] }];
    };
    const sortRes = createMockRes();
    await customerController.getCustomers({ query: { sort: 'spend_desc', page: '1', limit: '10' } }, sortRes, () => {});
    assert(sortRes.statusCode === 200 && aggUsed && sortRes.responseData.pagination.total === 1, 'GET /api/customers?sort=spend_desc uses global aggregation pipeline');
  } finally {
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    Customer.find = origFind;
    Customer.findById = origFindById;
    Customer.create = origCreate;
    Customer.findByIdAndUpdate = origFindByIdAndUpdate;
    Customer.countDocuments = origCount;
    Customer.aggregate = origAgg;
    Sale.aggregate = origSaleAgg;
    Sale.countDocuments = origSaleCount;
    Sale.find = origSaleFind;
    server.close();
  }

  console.log(`\n=== Customer Management Tests: ${pass} Passed, ${fail} Failed ===`);
  if (fail > 0) process.exit(1);
}

runCustomerTests().catch((err) => {
  console.error('Customer test suite crashed:', err);
  process.exit(1);
});
