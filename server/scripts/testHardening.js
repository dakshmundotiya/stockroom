const http = require('http');
const path = require('path');
const { spawnSync } = require('child_process');
const express = require('express');
const mongoose = require('mongoose');

// Ensure predictable non-production baseline before requiring app
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_hardening_secret_key_minimum_32_characters_long';

const app = require('../app');
const connectDB = require('../config/db');
const { errorHandler, sanitizeErrorForLog } = require('../middleware/errorMiddleware');
const { createLoginRateLimiter } = require('../middleware/rateLimitMiddleware');
const {
  validateJwtSecret,
  generateToken,
  verifyToken,
  COOKIE_NAME,
} = require('../utils/token');

console.log('=== Running Phase 22 Stage 1 Security & Stability Hardening Tests ===\n');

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

function makeRequest(server, { method = 'GET', path: reqPath = '/', headers = {}, rawBody = null, body = null }) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const reqHeaders = { ...headers };
    let payload = rawBody;

    if (body !== null && payload === null) {
      payload = JSON.stringify(body);
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (payload !== null) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let rawData = '';
        res.on('data', (chunk) => {
          rawData += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = rawData;
          }
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            data: parsed,
          });
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function runTests() {
  const originalEnv = process.env.NODE_ENV;
  const originalSecret = process.env.JWT_SECRET;
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    // -------------------------------------------------------------
    // Group 1: JWT Secret Validation & Production Fail-Fast
    // -------------------------------------------------------------
    console.log('[Group 1: JWT Secret Validation & Fail-Fast]');
    assert(validateJwtSecret({ NODE_ENV: 'production' }).valid === false, 'Rejects missing JWT_SECRET');
    assert(validateJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '   ' }).valid === false, 'Rejects whitespace JWT_SECRET');
    assert(validateJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'short_secret_123' }).valid === false, 'Rejects JWT_SECRET shorter than 32 chars');
    assert(
      validateJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'dev_secret_fallback_key_min_32_characters_123456',
      }).valid === false,
      'Rejects dev fallback secret in production'
    );
    assert(
      validateJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'replace_with_a_secure_jwt_secret_at_least_32_characters_long',
      }).valid === false,
      'Rejects example placeholder secret in production'
    );
    assert(
      validateJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'a_real_strong_random_secret_value_for_testing_12345',
      }).valid === true,
      'Accepts strong 32+ char secret in production'
    );

    // generateToken / verifyToken must throw in production without valid secret (never use dev fallback)
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    let genThrew = false;
    try {
      generateToken({ userId: 'u1' });
    } catch (err) {
      genThrew = err.name === 'JwtConfigError';
    }
    assert(genThrew, 'generateToken throws JwtConfigError in production when JWT_SECRET is missing');

    let verThrew = false;
    try {
      verifyToken('dummy.token.value');
    } catch (err) {
      verThrew = err.name === 'JwtConfigError';
    }
    assert(verThrew, 'verifyToken throws JwtConfigError in production when JWT_SECRET is missing');

    // Restore for subsequent tests
    process.env.NODE_ENV = originalEnv;
    process.env.JWT_SECRET = originalSecret;

    // Subprocess fail-fast check: server.js must exit non-zero immediately with weak secret in production
    const serverDir = path.resolve(__dirname, '..');
    const shortSecretProc = spawnSync(process.execPath, ['server.js'], {
      cwd: serverDir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        JWT_SECRET: 'too-short',
        PORT: '0',
      },
      timeout: 5000,
      encoding: 'utf8',
    });
    assert(
      shortSecretProc.status !== 0 && !String(shortSecretProc.stdout).includes('Listening on'),
      'server.js fails fast on short JWT_SECRET in production without listening'
    );

    const placeholderProc = spawnSync(process.execPath, ['server.js'], {
      cwd: serverDir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        JWT_SECRET: 'replace_with_a_secure_jwt_secret_at_least_32_characters_long',
        PORT: '0',
      },
      timeout: 5000,
      encoding: 'utf8',
    });
    assert(
      placeholderProc.status !== 0 && !String(placeholderProc.stdout).includes('Listening on'),
      'server.js fails fast on placeholder JWT_SECRET in production without listening'
    );

    // -------------------------------------------------------------
    // Group 2: HTTP Security Headers & /api/health Redaction
    // -------------------------------------------------------------
    console.log('\n[Group 2: HTTP Security Headers & Health Endpoint]');
    process.env.NODE_ENV = 'test';
    const healthDev = await makeRequest(server, { path: '/api/health' });
    assert(healthDev.statusCode === 200, '/api/health returns 200 in non-production');
    assert(!healthDev.headers['x-powered-by'], 'X-Powered-By header is removed');
    assert(healthDev.headers['x-content-type-options'] === 'nosniff', 'X-Content-Type-Options: nosniff is set');
    assert(healthDev.headers['x-frame-options'] === 'DENY', 'X-Frame-Options: DENY is set');
    assert(healthDev.headers['referrer-policy'] === 'strict-origin-when-cross-origin', 'Referrer-Policy is set');
    assert(Boolean(healthDev.headers['permissions-policy']), 'Permissions-Policy is set');
    assert(healthDev.headers['cross-origin-opener-policy'] === 'same-origin', 'Cross-Origin-Opener-Policy is set');
    assert(!healthDev.headers['strict-transport-security'], 'HSTS is omitted outside production');
    assert('host' in healthDev.data.database && 'name' in healthDev.data.database, '/api/health exposes host/name in non-production');

    process.env.NODE_ENV = 'production';
    const healthProd = await makeRequest(server, { path: '/api/health' });
    assert(healthProd.statusCode === 200, '/api/health returns 200 in production');
    assert(
      healthProd.headers['strict-transport-security'] === 'max-age=31536000; includeSubDomains',
      'HSTS header is set in production'
    );
    assert(
      !('host' in healthProd.data.database) && !('name' in healthProd.data.database),
      '/api/health omits database host and name in production'
    );
    assert(
      typeof healthProd.data.database.status === 'string' && 'readyState' in healthProd.data.database,
      '/api/health still returns database status and readyState in production'
    );

    // -------------------------------------------------------------
    // Group 3: requireAuth DB Outage Behavior in Production
    // -------------------------------------------------------------
    console.log('\n[Group 3: Auth DB Outage Protection]');
    assert(mongoose.connection.readyState !== 1, 'Test runs with mongoose disconnected (readyState !== 1)');
    const validProdToken = generateToken({
      userId: '507f1f77bcf86cd799439011',
      email: 'owner@test.com',
      username: 'Owner',
    });
    const prodOutageRes = await makeRequest(server, {
      path: '/api/auth/me',
      headers: { Cookie: `${COOKIE_NAME}=${validProdToken}` },
    });
    assert(
      prodOutageRes.statusCode === 503 && prodOutageRes.data.error === 'DatabaseUnavailable',
      'requireAuth rejects authenticated request with 503 DatabaseUnavailable during DB outage in production'
    );
    assert(
      prodOutageRes.headers['x-content-type-options'] === 'nosniff',
      'Security headers are present on protected /api/auth/me responses'
    );

    process.env.NODE_ENV = 'test';
    const devOfflineRes = await makeRequest(server, {
      path: '/api/auth/me',
      headers: { Cookie: `${COOKIE_NAME}=${validProdToken}` },
    });
    assert(devOfflineRes.statusCode === 200, 'requireAuth preserves non-production offline fallback for unit tests');

    // -------------------------------------------------------------
    // Group 4: TRUST_PROXY Parsing & Login Rate Limiter
    // -------------------------------------------------------------
    console.log('\n[Group 4: TRUST_PROXY & Login Rate Limiter]');
    assert(app.parseTrustProxy(undefined) === false, 'parseTrustProxy defaults undefined to false');
    assert(app.parseTrustProxy('') === false, 'parseTrustProxy maps empty string to false');
    assert(app.parseTrustProxy('false') === false, 'parseTrustProxy maps "false" to false');
    assert(app.parseTrustProxy('0') === false, 'parseTrustProxy maps "0" to false');
    assert(app.parseTrustProxy('true') === true, 'parseTrustProxy maps "true" to true');
    assert(app.parseTrustProxy('1') === 1, 'parseTrustProxy maps "1" to integer 1');
    assert(app.parseTrustProxy('loopback') === 'loopback', 'parseTrustProxy preserves named preset');
    assert(
      JSON.stringify(app.parseTrustProxy('127.0.0.1, 10.0.0.1')) === JSON.stringify(['127.0.0.1', '10.0.0.1']),
      'parseTrustProxy splits comma-separated IP list'
    );

    // Rate limiter functional & window reset checks
    let fakeNow = 1000000;
    const limiter = createLoginRateLimiter({
      windowMs: 60000,
      max: 2,
      maxEntries: 3,
      nowFn: () => fakeNow,
    });
    const rlApp = express();
    rlApp.set('trust proxy', 1);
    rlApp.post('/login-fail', limiter, (req, res) => res.status(401).json({ success: false }));
    rlApp.post('/login-ok', limiter, (req, res) => res.status(200).json({ success: true }));

    const rlServer = rlApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => rlServer.once('listening', resolve));
    try {
      const a1 = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      const a2 = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      const a3 = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      assert(a1.statusCode === 401 && a2.statusCode === 401, 'Allows requests up to configured max attempts');
      assert(
        a3.statusCode === 429 && a3.data.error === 'TooManyRequests' && Number(a3.headers['retry-after']) >= 1,
        'Returns 429 TooManyRequests with Retry-After header after limit exceeded'
      );

      // Distinct proxied IP should NOT be blocked when trust proxy = 1
      const otherIp = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.20' },
      });
      assert(otherIp.statusCode === 401, 'Distinct X-Forwarded-For IP is isolated when trust proxy = 1');

      // Successful login releases its own reservation and clears an empty bucket
      const okIp = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-ok',
        headers: { 'X-Forwarded-For': '203.0.113.20' },
      });
      assert(okIp.statusCode === 200, 'Successful login returns 200');
      const afterOwnRelease = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.20' },
      });
      assert(
        afterOwnRelease.statusCode === 401,
        'Successful login releases only its own reservation without blocking when below max'
      );
      // Prior failure count (1) + new failure count (1) = max (2), so next request MUST be 429
      const preservedFailureBlock = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.20' },
      });
      assert(
        preservedFailureBlock.statusCode === 429,
        'Successful login does not erase prior failed-attempt count in the same window'
      );

      // Normal single-user sequential successful logins never trigger lockout
      const seq1 = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-ok',
        headers: { 'X-Forwarded-For': '203.0.113.30' },
      });
      const seq2 = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-ok',
        headers: { 'X-Forwarded-For': '203.0.113.30' },
      });
      const seq3 = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-ok',
        headers: { 'X-Forwarded-For': '203.0.113.30' },
      });
      assert(
        seq1.statusCode === 200 && seq2.statusCode === 200 && seq3.statusCode === 200,
        'Sequential valid logins release reservations and never trigger lockout'
      );

      // Window expiry allows previously blocked IP
      fakeNow += 61000;
      const afterWindow = await makeRequest(rlServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      assert(afterWindow.statusCode === 401, 'Rate limit resets cleanly after windowMs expires');

      // Capacity cap prevents unbounded memory growth
      await makeRequest(rlServer, { method: 'POST', path: '/login-fail', headers: { 'X-Forwarded-For': '198.51.100.1' } });
      await makeRequest(rlServer, { method: 'POST', path: '/login-fail', headers: { 'X-Forwarded-For': '198.51.100.2' } });
      await makeRequest(rlServer, { method: 'POST', path: '/login-fail', headers: { 'X-Forwarded-For': '198.51.100.3' } });
      await makeRequest(rlServer, { method: 'POST', path: '/login-fail', headers: { 'X-Forwarded-For': '198.51.100.4' } });
      assert(limiter.getStoreSize() <= 3, 'In-memory rate limiter enforces maxEntries cap');
    } finally {
      rlServer.close();
    }

    // -------------------------------------------------------------
    // Group 4b: Rate Limiter Concurrency & Window-Identity Safety
    // -------------------------------------------------------------
    console.log('\n[Group 4b: Rate Limiter Concurrency & Replacement Window]');
    let concNow = 5000000;
    const concLimiter = createLoginRateLimiter({
      windowMs: 60000,
      max: 2,
      nowFn: () => concNow,
    });
    const pendingResponders = new Map();
    const concApp = express();
    concApp.set('trust proxy', 1);
    concApp.post('/attempt', concLimiter, (req, res) => {
      const id = req.headers['x-req-id'];
      pendingResponders.set(id, (status) => {
        res.status(status).json({ id, status });
      });
    });

    const concServer = concApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => concServer.once('listening', resolve));
    const waitForResponder = async (id) => {
      for (let i = 0; i < 100; i += 1) {
        if (pendingResponders.has(id)) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error(`Timed out waiting for responder ${id}`);
    };
    try {
      // Scenario A: Concurrent 200 and 401 from same IP — 200 must NOT wipe 401 count
      const pOk = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.50', 'x-req-id': 'ok1' },
      });
      const pFail = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.50', 'x-req-id': 'fail1' },
      });
      await Promise.all([waitForResponder('ok1'), waitForResponder('fail1')]);

      // Third concurrent request while 2 reservations are active MUST be blocked
      const pBurst = await makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.50', 'x-req-id': 'burst' },
      });
      assert(pBurst.statusCode === 429, 'Concurrent burst exceeding max is rejected with 429');

      // Complete valid login first — should release only its own slot (count: 2 -> 1)
      pendingResponders.get('ok1')(200);
      pendingResponders.get('fail1')(401);
      const [rOk, rFail] = await Promise.all([pOk, pFail]);
      assert(rOk.statusCode === 200 && rFail.statusCode === 401, 'Concurrent 200 and 401 complete with expected statuses');

      // Only 1 slot should remain available because fail1 is still counted (count === 1)
      const pAfter1 = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.50', 'x-req-id': 'after1' },
      });
      await waitForResponder('after1');
      pendingResponders.get('after1')(401);
      const rAfter1 = await pAfter1;
      const rAfter2 = await makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.50', 'x-req-id': 'after2' },
      });
      assert(
        rAfter1.statusCode === 401 && rAfter2.statusCode === 429,
        'Concurrent 200 preserves concurrent 401 failure count and enforces limit afterward'
      );

      // Scenario B: Old request finishing 200 AFTER bucket expired and was replaced
      const pOld = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.60', 'x-req-id': 'old' },
      });
      await waitForResponder('old');

      // Advance clock past window expiry and create a replacement window with 2 failures
      concNow += 61000;
      const pNew1 = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.60', 'x-req-id': 'new1' },
      });
      const pNew2 = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.60', 'x-req-id': 'new2' },
      });
      await Promise.all([waitForResponder('new1'), waitForResponder('new2')]);
      pendingResponders.get('new1')(401);
      pendingResponders.get('new2')(401);
      await Promise.all([pNew1, pNew2]);

      // Now finish the old request with 200 — MUST NOT decrement or delete the replacement window
      pendingResponders.get('old')(200);
      await pOld;

      const blockedNew = await makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.60', 'x-req-id': 'blockedNew' },
      });
      assert(
        blockedNew.statusCode === 429,
        'Stale 200 from expired window cannot decrement or delete replacement window'
      );

      // Scenario C: Multiple simultaneous successful requests release cleanly back to empty store
      concLimiter.reset();
      const pS1 = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.70', 'x-req-id': 's1' },
      });
      const pS2 = makeRequest(concServer, {
        method: 'POST',
        path: '/attempt',
        headers: { 'X-Forwarded-For': '203.0.113.70', 'x-req-id': 's2' },
      });
      await Promise.all([waitForResponder('s1'), waitForResponder('s2')]);
      pendingResponders.get('s1')(200);
      pendingResponders.get('s2')(200);
      const [rS1, rS2] = await Promise.all([pS1, pS2]);
      assert(
        rS1.statusCode === 200 && rS2.statusCode === 200 && concLimiter.getStoreSize() === 0,
        'Multiple simultaneous 200 responses release all reservations and delete empty bucket'
      );
    } finally {
      concServer.close();
    }

    // With trust proxy = false, spoofed X-Forwarded-For headers must share the socket IP bucket
    const noProxyLimiter = createLoginRateLimiter({ windowMs: 60000, max: 1 });
    const noProxyApp = express();
    noProxyApp.set('trust proxy', false);
    noProxyApp.post('/login-fail', noProxyLimiter, (req, res) => res.status(401).json({ success: false }));
    const npServer = noProxyApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => npServer.once('listening', resolve));
    try {
      const n1 = await makeRequest(npServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '1.1.1.1' },
      });
      const n2 = await makeRequest(npServer, {
        method: 'POST',
        path: '/login-fail',
        headers: { 'X-Forwarded-For': '2.2.2.2' },
      });
      assert(
        n1.statusCode === 401 && n2.statusCode === 429,
        'Spoofed X-Forwarded-For cannot bypass rate limiter when trust proxy = false'
      );
    } finally {
      npServer.close();
    }

    // -------------------------------------------------------------
    // Group 5: Body Limits & Centralized Error Handler
    // -------------------------------------------------------------
    console.log('\n[Group 5: Body Limits & Error Middleware]');
    const oversizedPayload = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024 + 512) });
    const tooLargeRes = await makeRequest(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      rawBody: oversizedPayload,
    });
    assert(
      tooLargeRes.statusCode === 413 && tooLargeRes.data.error === 'PayloadTooLarge',
      'JSON body over 2mb is rejected with 413 PayloadTooLarge'
    );

    const badJsonRes = await makeRequest(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      rawBody: '{"email": broken',
    });
    assert(
      badJsonRes.statusCode === 400 && badJsonRes.data.error === 'InvalidJson',
      'Malformed JSON body is rejected with 400 InvalidJson'
    );

    // Direct errorHandler checks for err.statusCode / err.errorType and stack suppression
    let capturedStatus = null;
    let capturedJson = null;
    const fakeRes = {
      statusCode: 200,
      status(code) {
        capturedStatus = code;
        return this;
      },
      json(body) {
        capturedJson = body;
        return this;
      },
    };
    const customErr = new Error('Conflict detected');
    customErr.statusCode = 409;
    customErr.errorType = 'ConflictError';
    process.env.NODE_ENV = 'production';
    errorHandler(customErr, {}, fakeRes, () => {});
    assert(
      capturedStatus === 409 && capturedJson.error === 'ConflictError' && capturedJson.message === 'Conflict detected' && !('stack' in capturedJson),
      'errorHandler preserves safe 4xx err.statusCode / err.errorType / message and suppresses stack in production'
    );

    // Production JwtConfigError must return generic message (no JWT_SECRET / length / placeholder leak)
    const loggedErrors = [];
    const origConsoleError = console.error;
    console.error = (...args) => loggedErrors.push(args.join(' '));
    try {
      const jwtCfgErr = new Error('JWT configuration error: JWT_SECRET must be at least 32 characters long.');
      jwtCfgErr.name = 'JwtConfigError';
      jwtCfgErr.statusCode = 500;
      jwtCfgErr.errorType = 'ServerConfigurationError';
      errorHandler(jwtCfgErr, { method: 'GET', originalUrl: '/api/auth/me' }, fakeRes, () => {});
      assert(
        capturedStatus === 500 &&
          capturedJson.error === 'ServerConfigurationError' &&
          capturedJson.message === 'Authentication service is temporarily unavailable.' &&
          !JSON.stringify(capturedJson).includes('JWT_SECRET') &&
          !JSON.stringify(capturedJson).includes('32 characters') &&
          !('stack' in capturedJson),
        'Production JwtConfigError returns generic 500 without leaking internal config details'
      );

      // Production unexpected 500 must return generic message and redact sensitive details in server logs
      const unexpectedErr = new Error(
        'Crash for mongodb+srv://admin:s3cr3t@cluster.test/stockroom bearer eyJhbGciOiJIUzI1NiJ9.eyJ1IjoxfQ.abcdef123456'
      );
      errorHandler(unexpectedErr, { method: 'POST', originalUrl: '/api/products' }, fakeRes, () => {});
      assert(
        capturedStatus === 500 &&
          capturedJson.error === 'ServerError' &&
          capturedJson.message === 'An unexpected server error occurred. Please try again later.' &&
          !JSON.stringify(capturedJson).includes('s3cr3t') &&
          !JSON.stringify(capturedJson).includes('mongodb+srv') &&
          !('stack' in capturedJson),
        'Production unexpected 500 returns generic message without leaking internal details'
      );
      const joinedLogs = loggedErrors.join('\n');
      assert(
        !joinedLogs.includes('s3cr3t') &&
          !joinedLogs.includes('eyJhbGciOiJIUzI1NiJ9') &&
          joinedLogs.includes('[REDACTED_MONGO_URI]') &&
          joinedLogs.includes('[REDACTED_JWT]'),
        'Server-side error logs redact MongoDB URIs, credentials, and JWT values'
      );

      // End-to-end requireAuth -> errorHandler on JwtConfigError must NOT clear existing cookie
      delete process.env.JWT_SECRET;
      const jwtCfgHttpRes = await makeRequest(server, {
        path: '/api/auth/me',
        headers: { Cookie: `${COOKIE_NAME}=existing_valid_cookie_value` },
      });
      const clearedJwtCfgCookie =
        Array.isArray(jwtCfgHttpRes.headers['set-cookie']) &&
        jwtCfgHttpRes.headers['set-cookie'].some((c) => c.includes(`${COOKIE_NAME}=;`));
      assert(
        jwtCfgHttpRes.statusCode === 500 &&
          jwtCfgHttpRes.data.error === 'ServerConfigurationError' &&
          !JSON.stringify(jwtCfgHttpRes.data).includes('JWT_SECRET') &&
          !clearedJwtCfgCookie,
        'JwtConfigError on /api/auth/me returns generic 500 and does NOT clear auth cookie'
      );

      // Development mode preserves debugging details (err.message and stack)
      process.env.NODE_ENV = 'development';
      errorHandler(unexpectedErr, { method: 'GET', originalUrl: '/api/debug' }, fakeRes, () => {});
      assert(
        capturedStatus === 500 &&
          capturedJson.message.includes('Crash for') &&
          typeof capturedJson.stack === 'string',
        'Development mode preserves error message and stack trace for debugging'
      );
    } finally {
      console.error = origConsoleError;
      process.env.JWT_SECRET = originalSecret;
      process.env.NODE_ENV = 'test';
    }

    const sanitizedLog = sanitizeErrorForLog('secret=mysecretval password=abc123 api_key=xyz');
    assert(
      !sanitizedLog.includes('mysecretval') && !sanitizedLog.includes('abc123') && !sanitizedLog.includes('xyz'),
      'sanitizeErrorForLog redacts secret, password, and api_key assignments'
    );

    // -------------------------------------------------------------
    // Group 6: MongoDB Bounded Retry & Cancellation
    // -------------------------------------------------------------
    console.log('\n[Group 6: Database Retry & Cancellation]');
    assert(connectDB.computeConnectBackoffMs(1, 1000, 10000) === 1000, 'Backoff attempt 1 is 1000ms');
    assert(connectDB.computeConnectBackoffMs(2, 1000, 10000) === 2000, 'Backoff attempt 2 is 2000ms');
    assert(connectDB.computeConnectBackoffMs(3, 1000, 10000) === 4000, 'Backoff attempt 3 is 4000ms');
    assert(connectDB.computeConnectBackoffMs(10, 1000, 10000) === 10000, 'Backoff caps at maxDelayMs (10000ms)');

    const silentLogger = { log() {}, warn() {}, error() {} };
    const recordedDelays = [];
    let attemptCount = 0;
    const retryResult = await connectDB({
      uri: 'mongodb+srv://user:pass@cluster.example.net/stockroom',
      maxRetries: 3,
      baseDelayMs: 500,
      maxDelayMs: 2000,
      exitOnFailure: false,
      registerMongooseListeners: false,
      logger: silentLogger,
      connectFn: async () => {
        attemptCount += 1;
        if (attemptCount < 2) {
          throw new Error('temporary network timeout');
        }
        return { ok: true };
      },
      sleepFn: async (ms) => {
        recordedDelays.push(ms);
        return false;
      },
    });
    assert(
      retryResult?.ok === true && attemptCount === 2 && recordedDelays.length === 1 && recordedDelays[0] === 500,
      'connectDB succeeds on retry with exponential backoff delay'
    );

    let exhaustedAttempts = 0;
    const exhaustedDelays = [];
    const exhaustedResult = await connectDB({
      uri: 'mongodb+srv://user:pass@cluster.example.net/stockroom',
      maxRetries: 2,
      baseDelayMs: 100,
      maxDelayMs: 500,
      exitOnFailure: false,
      registerMongooseListeners: false,
      logger: silentLogger,
      connectFn: async () => {
        exhaustedAttempts += 1;
        throw new Error('ETIMEDOUT');
      },
      sleepFn: async (ms) => {
        exhaustedDelays.push(ms);
        return false;
      },
    });
    assert(
      exhaustedResult === null && exhaustedAttempts === 3 && JSON.stringify(exhaustedDelays) === JSON.stringify([100, 200]),
      'connectDB stops after bounded retries (1 initial + 2 retries)'
    );

    let cancelledAttempts = 0;
    const cancelledResult = await connectDB({
      uri: 'mongodb+srv://user:pass@cluster.example.net/stockroom',
      maxRetries: 5,
      baseDelayMs: 100,
      maxDelayMs: 1000,
      exitOnFailure: false,
      registerMongooseListeners: false,
      logger: silentLogger,
      connectFn: async () => {
        cancelledAttempts += 1;
        throw new Error('transient error');
      },
      sleepFn: async () => {
        connectDB.cancelPendingConnectRetries();
        return true;
      },
    });
    assert(
      cancelledResult === null && cancelledAttempts === 1,
      'cancelPendingConnectRetries aborts remaining startup retries immediately'
    );

    const sanitized = connectDB.sanitizeErrorMessage('failed for mongodb+srv://admin:supersecret@cluster.test/stockroom password=abc');
    assert(
      !sanitized.includes('supersecret') && !sanitized.includes('password=abc'),
      'sanitizeErrorMessage redacts MongoDB URIs and passwords'
    );

    console.log(`\n=== Hardening Tests: ${pass} Passed, ${fail} Failed ===`);
    if (fail > 0) process.exit(1);
  } finally {
    process.env.NODE_ENV = originalEnv;
    process.env.JWT_SECRET = originalSecret;
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Hardening test runner crashed:', err);
  process.exit(1);
});
