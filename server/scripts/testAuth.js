const http = require('http');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

// Ensure test environment variables
process.env.JWT_SECRET = 'test_secret_for_auth_verification_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.COOKIE_NAME = 'stockroom_token';

const app = require('../app');
const { generateToken, verifyToken, parseExpiresInToMs, getCookieOptions, COOKIE_NAME } = require('../utils/token');

console.log('=== Running Phase 6 Authentication Test Suite ===\n');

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

async function runAuthTests() {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    // -------------------------------------------------------------
    // Test Group 1: JWT & Token Utility
    // -------------------------------------------------------------
    console.log('[Test Group 1: Token Utility]');
    const testPayload = { userId: 'user-12345', email: 'owner@stockroom.com', username: 'Rajesh Sharma' };
    const token = generateToken(testPayload);
    assert(Boolean(token && typeof token === 'string'), 'generateToken produces valid signed JWT string');

    const decoded = verifyToken(token);
    assert(decoded.userId === 'user-12345' && decoded.email === 'owner@stockroom.com', 'verifyToken correctly decodes payload');

    // Audit verification: Expiration parser and cookie maxAge consistency
    assert(parseExpiresInToMs('7d') === 7 * 24 * 60 * 60 * 1000, 'parseExpiresInToMs converts 7d to 604,800,000ms');
    assert(parseExpiresInToMs('1h') === 3600 * 1000, 'parseExpiresInToMs converts 1h to 3,600,000ms');
    assert(getCookieOptions().maxAge === parseExpiresInToMs(process.env.JWT_EXPIRES_IN), 'Cookie maxAge strictly matches JWT_EXPIRES_IN');

    // -------------------------------------------------------------
    // Test Group 2: Public Registration Absence (Strict Security Rule)
    // -------------------------------------------------------------
    console.log('\n[Test Group 2: Public Registration Guard]');
    const registerAttempt = await makeRequest(server, {
      method: 'POST',
      path: '/api/auth/register',
      body: { email: 'hacker@test.com', password: 'password123' },
    });
    assert(registerAttempt.statusCode === 404, 'Public registration endpoint /api/auth/register returns 404 Not Found');

    // -------------------------------------------------------------
    // Test Group 3: Input Validation on Login
    // -------------------------------------------------------------
    console.log('\n[Test Group 3: Login Input Validation]');
    const missingEmail = await makeRequest(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { password: 'secretpassword' },
    });
    assert(missingEmail.statusCode === 400 && missingEmail.data.error === 'MissingCredentials', 'Missing email returns 400 Bad Request');

    const missingPassword = await makeRequest(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'owner@stockroom.com' },
    });
    assert(missingPassword.statusCode === 400 && missingPassword.data.error === 'MissingCredentials', 'Missing password returns 400 Bad Request');

    // -------------------------------------------------------------
    // Test Group 4: Protected Route /api/auth/me without Token
    // -------------------------------------------------------------
    console.log('\n[Test Group 4: Session Verification (/api/auth/me)]');
    const noTokenRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/auth/me',
    });
    assert(noTokenRes.statusCode === 401 && noTokenRes.data.error === 'AuthenticationRequired', 'Accessing /api/auth/me without cookie returns 401 Unauthorized');

    // -------------------------------------------------------------
    // Test Group 5: Protected Route with Invalid Token
    // -------------------------------------------------------------
    console.log('\n[Test Group 5: Token Tampering & Expiration]');
    const invalidTokenRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: {
        Cookie: `${COOKIE_NAME}=corrupted_or_tampered_token_string`,
      },
    });
    assert(invalidTokenRes.statusCode === 401 && invalidTokenRes.data.error === 'JsonWebTokenError', 'Corrupted token signature returns 401 JsonWebTokenError');
    const invalidCleared = invalidTokenRes.headers['set-cookie'] && invalidTokenRes.headers['set-cookie'].some((c) => c.includes(`${COOKIE_NAME}=;`) || c.includes('Expires=Thu, 01 Jan 1970'));
    assert(invalidCleared, 'Corrupted token triggers Set-Cookie header to clear invalid cookie from browser');

    // Expired token test
    const expiredToken = jwt.sign(testPayload, process.env.JWT_SECRET, { expiresIn: '-1s' });
    const expiredRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: {
        Cookie: `${COOKIE_NAME}=${expiredToken}`,
      },
    });
    assert(expiredRes.statusCode === 401 && expiredRes.data.error === 'TokenExpiredError', 'Expired token returns 401 TokenExpiredError');
    const expiredCleared = expiredRes.headers['set-cookie'] && expiredRes.headers['set-cookie'].some((c) => c.includes(`${COOKIE_NAME}=;`) || c.includes('Expires=Thu, 01 Jan 1970'));
    assert(expiredCleared, 'Expired token triggers Set-Cookie header to clear expired cookie from browser');

    // -------------------------------------------------------------
    // Test Group 6: Protected Route with Valid Cookie
    // -------------------------------------------------------------
    console.log('\n[Test Group 6: Valid Authentication Session]');
    const validToken = generateToken(testPayload);
    const authMeRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: {
        Cookie: `${COOKIE_NAME}=${validToken}`,
      },
    });
    assert(authMeRes.statusCode === 200, 'Valid cookie authenticates request to /api/auth/me with HTTP 200');
    assert(authMeRes.data.user && authMeRes.data.user.email === 'owner@stockroom.com', 'Returns safe user payload with email');
    assert(!authMeRes.data.user.passwordHash, 'Password hash is NEVER exposed in API response');

    // Also verify Bearer header fallback
    const bearerRes = await makeRequest(server, {
      method: 'GET',
      path: '/api/auth/me',
      headers: {
        Authorization: `Bearer ${validToken}`,
      },
    });
    assert(bearerRes.statusCode === 200 && bearerRes.data.user.id === 'user-12345', 'Authorization Bearer header fallback succeeds');

    // -------------------------------------------------------------
    // Test Group 7: Logout Endpoint
    // -------------------------------------------------------------
    console.log('\n[Test Group 7: Logout Action]');
    const logoutRes = await makeRequest(server, {
      method: 'POST',
      path: '/api/auth/logout',
    });
    assert(logoutRes.statusCode === 200 && logoutRes.data.success === true, 'POST /api/auth/logout returns 200 OK');

    const setCookieHeaders = logoutRes.headers['set-cookie'];
    const hasClearedCookie = setCookieHeaders && setCookieHeaders.some((c) => c.includes(`${COOKIE_NAME}=;`) || c.includes('Expires=Thu, 01 Jan 1970'));
    assert(hasClearedCookie, 'Logout response clears the HTTP-only cookie');

    // -------------------------------------------------------------
    // Test Group 8: Password Hashing & Comparison Integrity
    // -------------------------------------------------------------
    console.log('\n[Test Group 8: Bcrypt Security]');
    const rawPassword = 'SecureOwnerPassword!2026';
    const hash = await bcrypt.hash(rawPassword, 10);
    assert(hash !== rawPassword && hash.startsWith('$2'), 'Bcrypt produces salted hash prefix');

    const validMatch = await bcrypt.compare(rawPassword, hash);
    assert(validMatch === true, 'Bcrypt compare verifies valid password');

    const invalidMatch = await bcrypt.compare('WrongPassword!123', hash);
    assert(invalidMatch === false, 'Bcrypt compare rejects incorrect password');

    console.log(`\n=== Authentication Tests: ${pass} Passed, ${fail} Failed ===`);
    if (fail > 0) process.exit(1);
  } finally {
    server.close();
  }
}

runAuthTests().catch((err) => {
  console.error('Test suite runner crashed:', err);
  process.exit(1);
});
