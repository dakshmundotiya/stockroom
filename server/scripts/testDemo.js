const http = require('http');
const mongoose = require('mongoose');

// Ensure baseline non-production test secrets before loading modules
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'false';
process.env.JWT_SECRET = 'test_owner_secret_key_minimum_32_characters_long_1111';
process.env.DEMO_JWT_SECRET = 'test_demo_secret_key_minimum_32_characters_long_2222';
process.env.DEMO_JWT_EXPIRES_IN = '2h';

const app = require('../app');
const { User } = require('../models');
const {
  validateDemoJwtSecret,
  generateToken,
  generateDemoToken,
  verifyToken,
  verifyDemoToken,
  parseExpiresInToMs,
  COOKIE_NAME,
} = require('../utils/token');
const { getDemoAppUrl } = require('../middleware/demoModeMiddleware');
const { demoLoginRateLimiter } = require('../middleware/rateLimitMiddleware');
const { validateDemoDatabaseTarget } = require('./seedDemo');

console.log('=== Running Stockroom Demo Mode Backend Test Suite ===\n');

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    console.log('  ✅ PASS:', message);
    pass += 1;
  } else {
    console.error('  ❌ FAIL:', message);
    fail += 1;
  }
}

function makeRequest(server, { method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    let payload = null;
    if (body !== null) {
      payload = JSON.stringify(body);
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path: reqPath,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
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
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function runTests() {
  const origReadyState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  const origUserFindOne = User.findOne;
  const origUserFindById = User.findById;
  const origEnv = { ...process.env };

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const mockDemoUserId = new mongoose.Types.ObjectId();
  const mockDemoUser = {
    _id: mockDemoUserId,
    username: 'Demo Viewer',
    email: 'demo@stockroom.example',
  };

  try {
    // -------------------------------------------------------------
    // Group 1: DEMO_MODE OFF (Production Behavior Unchanged)
    // -------------------------------------------------------------
    console.log('[Group 1: DEMO_MODE OFF (Production Safeguards)]');
    process.env.DEMO_MODE = 'false';
    delete process.env.DEMO_APP_URL;

    const cfgOff = await makeRequest(server, { path: '/api/auth/config' });
    assert(
      cfgOff.statusCode === 200 &&
        cfgOff.data?.data?.demoEnabled === false &&
        cfgOff.data?.data?.demoMode === false &&
        cfgOff.data?.data?.demoUrl === null,
      'GET /api/auth/config reports demo disabled when DEMO_MODE=false'
    );

    process.env.DEMO_APP_URL = 'https://stockroom-demo.onrender.com/';
    const cfgUrl = await makeRequest(server, { path: '/api/auth/config' });
    assert(
      cfgUrl.statusCode === 200 && cfgUrl.data?.data?.demoUrl === 'https://stockroom-demo.onrender.com',
      'GET /api/auth/config exposes validated DEMO_APP_URL on production'
    );
    assert(getDemoAppUrl({ DEMO_APP_URL: 'javascript:alert(1)' }) === null, 'getDemoAppUrl rejects non-http(s) URL');

    const demoOffPost = await makeRequest(server, { method: 'POST', path: '/api/auth/demo' });
    assert(demoOffPost.statusCode === 404, 'POST /api/auth/demo returns 404 when DEMO_MODE=false');

    // Demo token MUST NOT authenticate against production (even when secrets match)
    const fakeDemoTokenWithOwnerSecret = require('jsonwebtoken').sign(
      { userId: String(mockDemoUserId), email: mockDemoUser.email, username: mockDemoUser.username, isDemo: true, role: 'demo' },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const prodRejectsDemo = await makeRequest(server, {
      path: '/api/auth/me',
      headers: { Cookie: `${COOKIE_NAME}=${fakeDemoTokenWithOwnerSecret}` },
    });
    assert(
      prodRejectsDemo.statusCode === 401 && prodRejectsDemo.data?.error === 'InvalidToken',
      'Production requireAuth rejects demo-scoped JWT tokens'
    );

    // Owner token works normally when DEMO_MODE=false
    const ownerToken = generateToken({ userId: String(mockDemoUserId), email: 'owner@test.example', username: 'Owner' });
    const prodOwnerMe = await makeRequest(server, {
      path: '/api/auth/me',
      headers: { Cookie: `${COOKIE_NAME}=${ownerToken}` },
    });
    assert(
      prodOwnerMe.statusCode === 200 && prodOwnerMe.data?.user?.isDemo === undefined,
      'Production requireAuth accepts normal owner JWT unchanged'
    );

    // -------------------------------------------------------------
    // Group 2: Separate Demo JWT Secret Validation
    // -------------------------------------------------------------
    console.log('\n[Group 2: Separate Demo JWT Secret Validation]');
    assert(
      validateDemoJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'same_secret_value_minimum_32_characters_long_abc',
        DEMO_JWT_SECRET: 'same_secret_value_minimum_32_characters_long_abc',
      }).valid === false,
      'Rejects DEMO_JWT_SECRET identical to JWT_SECRET'
    );
    assert(
      validateDemoJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'owner_secret_value_minimum_32_characters_long_aaa',
        DEMO_JWT_SECRET: 'too-short',
      }).valid === false,
      'Rejects DEMO_JWT_SECRET shorter than 32 characters'
    );
    assert(
      validateDemoJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'owner_secret_value_minimum_32_characters_long_aaa',
        DEMO_JWT_SECRET: 'replace_with_a_secure_jwt_secret_at_least_32_characters_long',
      }).valid === false,
      'Rejects placeholder DEMO_JWT_SECRET in production'
    );
    assert(
      validateDemoJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'owner_secret_value_minimum_32_characters_long_aaa',
        DEMO_JWT_SECRET: 'distinct_demo_secret_value_min_32_characters_bbb',
      }).valid === true,
      'Accepts strong distinct DEMO_JWT_SECRET in production'
    );

    // Demo token signed with DEMO_JWT_SECRET must fail verifyToken (owner secret)
    const demoTok = generateDemoToken({ userId: String(mockDemoUserId), email: mockDemoUser.email, username: mockDemoUser.username });
    let crossVerifyFailed = false;
    try {
      verifyToken(demoTok);
    } catch {
      crossVerifyFailed = true;
    }
    assert(crossVerifyFailed, 'Demo JWT cannot be verified with owner JWT_SECRET');

    const decodedDemo = verifyDemoToken(demoTok);
    assert(decodedDemo.isDemo === true && decodedDemo.role === 'demo', 'verifyDemoToken confirms isDemo and role claims');

    // -------------------------------------------------------------
    // Group 3: DEMO_MODE=true Auth & Short-Lived HTTP-Only Cookie
    // -------------------------------------------------------------
    console.log('\n[Group 3: DEMO_MODE=true Auth & Cookie]');
    process.env.DEMO_MODE = 'true';
    demoLoginRateLimiter.reset();

    const cfgOn = await makeRequest(server, { path: '/api/auth/config' });
    assert(
      cfgOn.statusCode === 200 &&
        cfgOn.data?.data?.demoEnabled === true &&
        cfgOn.data?.data?.demoMode === true &&
        cfgOn.data?.data?.demoUrl === null,
      'GET /api/auth/config reports demo enabled when DEMO_MODE=true'
    );

    // Fail closed when DB disconnected
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    const demoDbDown = await makeRequest(server, { method: 'POST', path: '/api/auth/demo' });
    assert(
      demoDbDown.statusCode === 503 && demoDbDown.data?.error === 'DatabaseUnavailable',
      'POST /api/auth/demo fails closed with 503 when database is disconnected'
    );

    // Mock connected DB & missing demo user -> 503 DemoNotConfigured
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    User.findOne = () => ({ select: async () => null });
    const demoMissing = await makeRequest(server, { method: 'POST', path: '/api/auth/demo' });
    assert(
      demoMissing.statusCode === 503 && demoMissing.data?.error === 'DemoNotConfigured',
      'POST /api/auth/demo returns 503 DemoNotConfigured when demo user is not seeded'
    );

    // Mock seeded demo user -> 200 + short-lived HttpOnly cookie
    User.findOne = () => ({ select: async () => mockDemoUser });
    User.findById = () => ({ select: async () => mockDemoUser });
    const demoOk = await makeRequest(server, { method: 'POST', path: '/api/auth/demo' });
    const setCookieHeader = (demoOk.headers['set-cookie'] || []).find((c) => c.startsWith(`${COOKIE_NAME}=`)) || '';
    const expectedMaxAgeSeconds = Math.floor(parseExpiresInToMs('2h') / 1000);
    assert(
      demoOk.statusCode === 200 &&
        demoOk.data?.user?.isDemo === true &&
        demoOk.data?.user?.role === 'demo' &&
        !demoOk.data?.user?.passwordHash,
      'POST /api/auth/demo returns demo user payload without passwordHash'
    );
    assert(
      setCookieHeader.includes('HttpOnly') && setCookieHeader.includes(`Max-Age=${expectedMaxAgeSeconds}`),
      'POST /api/auth/demo sets HttpOnly cookie with short-lived Max-Age matching DEMO_JWT_EXPIRES_IN'
    );

    const demoCookiePair = setCookieHeader.split(';')[0];
    const demoMe = await makeRequest(server, {
      path: '/api/auth/me',
      headers: { Cookie: demoCookiePair },
    });
    assert(
      demoMe.statusCode === 200 && demoMe.data?.user?.isDemo === true && demoMe.data?.user?.role === 'demo',
      'GET /api/auth/me authenticates demo cookie and marks isDemo=true'
    );

    // Owner token must NOT be accepted on demo service
    const demoRejectsOwner = await makeRequest(server, {
      path: '/api/auth/me',
      headers: { Cookie: `${COOKIE_NAME}=${ownerToken}` },
    });
    assert(demoRejectsOwner.statusCode === 401, 'Demo requireAuth rejects non-demo owner JWT tokens');

    // -------------------------------------------------------------
    // Group 4: Global Read-Only Enforcement in DEMO_MODE=true
    // -------------------------------------------------------------
    console.log('\n[Group 4: Global 403 DemoReadOnly Protection]');
    const blockedRequests = [
      ['POST', '/api/auth/login'],
      ['POST', '/api/products'],
      ['PUT', `/api/products/${mockDemoUserId}`],
      ['DELETE', `/api/products/${mockDemoUserId}`],
      ['POST', `/api/products/${mockDemoUserId}/image`],
      ['DELETE', `/api/products/${mockDemoUserId}/image`],
      ['POST', '/api/categories'],
      ['POST', '/api/sales'],
      ['POST', '/api/purchases'],
      ['POST', '/api/stock/adjust'],
      ['POST', '/api/customers'],
      ['POST', '/api/suppliers'],
      ['POST', '/api/expenses'],
      ['PATCH', '/api/notifications/read-all'],
      ['PATCH', `/api/notifications/${mockDemoUserId}/read`],
      ['PUT', '/api/settings'],
      ['PUT', '/api/settings/account'],
    ];
    let allBlocked = true;
    for (const [method, reqPath] of blockedRequests) {
      const r = await makeRequest(server, {
        method,
        path: reqPath,
        headers: { Cookie: demoCookiePair },
        body: { name: 'Attempted write' },
      });
      if (r.statusCode !== 403 || r.data?.error !== 'DemoReadOnly') {
        allBlocked = false;
        console.error(`    Not blocked: ${method} ${reqPath} -> ${r.statusCode} ${r.data?.error}`);
      }
    }
    assert(allBlocked, `All ${blockedRequests.length} mutating API routes return 403 DemoReadOnly`);

    // Logout & health stay allowed in demo mode
    const demoLogout = await makeRequest(server, { method: 'POST', path: '/api/auth/logout' });
    assert(demoLogout.statusCode === 200 && demoLogout.data?.success === true, 'POST /api/auth/logout stays allowed in DEMO_MODE');

    const demoHealth = await makeRequest(server, { path: '/api/health' });
    assert(demoHealth.statusCode === 200, 'GET /api/health stays allowed in DEMO_MODE');

    // -------------------------------------------------------------
    // Group 5: Dedicated Demo Login Rate Limiter (counts 200s too)
    // -------------------------------------------------------------
    console.log('\n[Group 5: Demo Login Rate Limiting]');
    demoLoginRateLimiter.reset();
    let hit429 = false;
    let retryAfterHeader = null;
    for (let i = 0; i < 22; i += 1) {
      const r = await makeRequest(server, { method: 'POST', path: '/api/auth/demo' });
      if (r.statusCode === 429) {
        hit429 = true;
        retryAfterHeader = r.headers['retry-after'];
        break;
      }
    }
    assert(
      hit429 && Number(retryAfterHeader) >= 1,
      'POST /api/auth/demo enforces rate limit (429 + Retry-After) including successful 200 calls'
    );

    // -------------------------------------------------------------
    // Group 6: seedDemo.js Production Database Safety Safeguards
    // -------------------------------------------------------------
    console.log('\n[Group 6: Demo Seed Production DB Safeguards]');
    assert(
      validateDemoDatabaseTarget({ MONGO_URI: '', DEMO_MONGO_DB_NAME: 'stockroom_demo' }).ok === false,
      'seedDemo rejects missing URI'
    );
    assert(
      validateDemoDatabaseTarget({ MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/' }).ok === false,
      'seedDemo rejects missing database name (never defaults to stockroom)'
    );
    assert(
      validateDemoDatabaseTarget({
        MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/',
        MONGO_DB_NAME: 'stockroom',
      }).ok === false,
      'seedDemo rejects MONGO_DB_NAME=stockroom'
    );
    assert(
      validateDemoDatabaseTarget({
        MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/stockroom',
        DEMO_MONGO_DB_NAME: 'stockroom_demo',
      }).ok === false,
      'seedDemo rejects URI path targeting stockroom even if DEMO_MONGO_DB_NAME overrides'
    );
    assert(
      validateDemoDatabaseTarget({
        MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/shop_live',
        DEMO_MONGO_DB_NAME: 'shop_live',
      }).ok === false,
      'seedDemo rejects database names that do not contain "demo"'
    );
    assert(
      validateDemoDatabaseTarget({
        NODE_ENV: 'production',
        MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/stockroom_demo',
        DEMO_MONGO_DB_NAME: 'stockroom_demo',
      }).ok === false,
      'seedDemo rejects NODE_ENV=production without ALLOW_DEMO_SEED=true'
    );
    assert(
      validateDemoDatabaseTarget({
        NODE_ENV: 'production',
        ALLOW_DEMO_SEED: 'true',
        MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/stockroom_demo',
        DEMO_MONGO_DB_NAME: 'stockroom_demo',
      }).ok === true,
      'seedDemo accepts explicit stockroom_demo target when ALLOW_DEMO_SEED=true'
    );

    console.log(`\n=== Demo Mode Tests: ${pass} Passed, ${fail} Failed ===`);
    if (fail > 0) process.exit(1);
  } finally {
    demoLoginRateLimiter.reset();
    if (origReadyState) Object.defineProperty(mongoose.connection, 'readyState', origReadyState);
    User.findOne = origUserFindOne;
    User.findById = origUserFindById;
    process.env.DEMO_MODE = origEnv.DEMO_MODE;
    process.env.DEMO_APP_URL = origEnv.DEMO_APP_URL;
    if (origEnv.DEMO_APP_URL === undefined) delete process.env.DEMO_APP_URL;
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Demo test runner crashed:', err);
  process.exit(1);
});
