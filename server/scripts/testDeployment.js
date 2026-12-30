const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');

// Simulate single-origin production mode BEFORE requiring app.js
process.env.NODE_ENV = 'production';
process.env.SERVE_CLIENT_DIST = 'true';
process.env.CLIENT_URL = 'https://stockroom-y5y8.onrender.com/';
process.env.JWT_SECRET = 'test_deployment_secret_key_minimum_32_characters_long';
process.env.TRUST_PROXY = '1';

const app = require('../app');
const { notFound, errorHandler } = require('../middleware/errorMiddleware');

console.log('=== Running Phase 22 Stage 4 Deployment & Single-Origin SPA Tests ===\n');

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

function makeRequest(server, { method = 'GET', path: reqPath = '/', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path: reqPath,
        method,
        headers,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk.toString();
        });
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(body);
          } catch {
            json = null;
          }
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body,
            json,
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runTests() {
  const clientDistPath = app.defaultClientDistPath;
  const indexHtmlPath = path.join(clientDistPath, 'index.html');
  const assetsDir = path.join(clientDistPath, 'assets');

  if (!fs.existsSync(indexHtmlPath) || !fs.existsSync(assetsDir)) {
    throw new Error(`Built client/dist not found at "${clientDistPath}". Run client build first.`);
  }

  const assetFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
  const sampleJsAsset = assetFiles.find((f) => f.endsWith('.js'));
  assert(Boolean(sampleJsAsset), `Found hashed JS bundle in client/dist/assets (${sampleJsAsset})`);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    // 1. Root SPA HTML & security headers
    const rootRes = await makeRequest(server, { path: '/' });
    assert(
      rootRes.statusCode === 200 &&
        String(rootRes.headers['content-type']).includes('text/html') &&
        rootRes.body.includes('<div id="root">'),
      'GET / serves React index.html with HTTP 200'
    );
    assert(
      String(rootRes.headers['cache-control']).includes('no-cache'),
      'SPA index.html uses Cache-Control: no-cache'
    );
    assert(!rootRes.headers['x-powered-by'], 'X-Powered-By removed on SPA HTML response');
    assert(rootRes.headers['x-content-type-options'] === 'nosniff', 'nosniff header set on SPA HTML response');
    assert(rootRes.headers['x-frame-options'] === 'DENY', 'X-Frame-Options: DENY set on SPA HTML response');
    assert(
      rootRes.headers['strict-transport-security'] === 'max-age=31536000; includeSubDomains',
      'HSTS header set on production SPA HTML response'
    );

    // 2. Direct navigation / refresh on every frontend route
    const frontendRoutes = [
      '/login',
      '/overview',
      '/pos',
      '/sales',
      '/reports',
      '/customers',
      '/expenses',
      '/suppliers',
      '/purchases',
      '/products',
      '/labels',
      '/categories',
      '/low-stock',
      '/notifications',
      '/transactions',
      '/archived',
      '/settings',
      '/some-unknown-client-route',
    ];
    let routesOk = true;
    for (const route of frontendRoutes) {
      const r = await makeRequest(server, { path: route });
      if (
        r.statusCode !== 200 ||
        !String(r.headers['content-type']).includes('text/html') ||
        !r.body.includes('<div id="root">')
      ) {
        routesOk = false;
        console.error(`    Route failed: ${route} -> ${r.statusCode} ${r.headers['content-type']}`);
      }
    }
    assert(routesOk, `All ${frontendRoutes.length} frontend routes serve index.html on direct load/refresh`);

    // 3. Hashed static asset caching
    const assetRes = await makeRequest(server, { path: `/assets/${sampleJsAsset}` });
    assert(
      assetRes.statusCode === 200 &&
        String(assetRes.headers['cache-control']).includes('immutable') &&
        String(assetRes.headers['cache-control']).includes('max-age=31536000'),
      'Hashed /assets/* bundle served with 1-year immutable Cache-Control'
    );

    // 4. Missing asset file returns JSON 404 (not index.html)
    const missingAssetRes = await makeRequest(server, { path: '/assets/does-not-exist-999999.js' });
    assert(
      missingAssetRes.statusCode === 404 &&
        missingAssetRes.json?.success === false &&
        !missingAssetRes.body.includes('<div id="root">'),
      'Missing /assets/*.js returns JSON 404 instead of SPA index.html'
    );

    // 5. Unknown /api/* routes return JSON 404 (strict API isolation)
    const apiRootRes = await makeRequest(server, { path: '/api' });
    assert(
      apiRootRes.statusCode === 404 &&
        apiRootRes.json?.success === false &&
        String(apiRootRes.headers['content-type']).includes('application/json'),
      'GET /api returns JSON 404 instead of SPA index.html'
    );

    const apiMissingRes = await makeRequest(server, { path: '/api/non-existent-endpoint' });
    assert(
      apiMissingRes.statusCode === 404 &&
        apiMissingRes.json?.success === false &&
        !apiMissingRes.body.includes('<div id="root">'),
      'GET /api/non-existent-endpoint returns JSON 404 instead of SPA index.html'
    );

    const apiPostMissing = await makeRequest(server, { method: 'POST', path: '/api/unknown-action' });
    assert(
      apiPostMissing.statusCode === 404 && apiPostMissing.json?.success === false,
      'POST /api/unknown-action returns JSON 404'
    );

    // 6. Non-GET unknown page route returns JSON 404
    const nonGetPage = await makeRequest(server, { method: 'POST', path: '/products' });
    assert(
      nonGetPage.statusCode === 404 && nonGetPage.json?.success === false,
      'POST /products (non-API non-GET) returns JSON 404 instead of SPA index.html'
    );

    // 7. Dotfiles never served
    const dotfileRes = await makeRequest(server, { path: '/.env' });
    assert(
      dotfileRes.statusCode === 404 && !dotfileRes.body.includes('<div id="root">'),
      'Dotfile /.env is blocked with 404'
    );

    // 8. Health check stays available and redacted in production
    const healthRes = await makeRequest(server, { path: '/api/health' });
    assert(
      healthRes.statusCode === 200 &&
        healthRes.json?.success === true &&
        !('host' in healthRes.json.database) &&
        !('name' in healthRes.json.database),
      'GET /api/health returns 200 JSON with host/name redacted in production'
    );

    // 9. Graceful fallback when client/dist is missing
    const fallbackApp = express();
    fallbackApp.get('/api/ping', (req, res) => res.json({ ok: true }));
    const mounted = app.mountClientDist(fallbackApp, {
      clientDistPath: path.join(clientDistPath, '__missing_dir__'),
    });
    fallbackApp.use(notFound);
    fallbackApp.use(errorHandler);
    assert(mounted === false, 'mountClientDist returns false gracefully when client/dist is missing');

    // 10. TRUST_PROXY=1 parsed accurately for Render/Railway
    assert(app.get('trust proxy') === 1, 'TRUST_PROXY=1 configures Express trust proxy to exactly 1 hop');

    // 11. CORS exact-origin checks & static asset independence
    const prodOrigin = 'https://stockroom-y5y8.onrender.com';
    const corsAllowedRes = await makeRequest(server, {
      path: '/api/health',
      headers: { Origin: prodOrigin },
    });
    assert(
      corsAllowedRes.statusCode === 200 &&
        corsAllowedRes.headers['access-control-allow-origin'] === prodOrigin &&
        corsAllowedRes.headers['access-control-allow-credentials'] === 'true',
      'Production Render origin is allowed on /api/* with exact ACAO echo and credentials (trailing slash normalized)'
    );

    const corsPreflightRes = await makeRequest(server, {
      method: 'OPTIONS',
      path: '/api/auth/login',
      headers: {
        Origin: prodOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    assert(
      corsPreflightRes.statusCode === 204 &&
        corsPreflightRes.headers['access-control-allow-origin'] === prodOrigin &&
        corsPreflightRes.headers['access-control-allow-credentials'] === 'true',
      'CORS preflight OPTIONS succeeds for exact Render production origin'
    );

    const corsDeniedRes = await makeRequest(server, {
      path: '/api/health',
      headers: { Origin: 'https://evil.example.com' },
    });
    assert(
      corsDeniedRes.statusCode === 403 &&
        corsDeniedRes.json?.error === 'CorsError' &&
        !corsDeniedRes.headers['access-control-allow-origin'],
      'Unapproved external origin is rejected with HTTP 403 CorsError and no ACAO header'
    );

    const corsLookalikeRes = await makeRequest(server, {
      path: '/api/health',
      headers: { Origin: 'https://stockroom-y5y8.onrender.com.evil.com' },
    });
    assert(
      corsLookalikeRes.statusCode === 403 &&
        !corsLookalikeRes.headers['access-control-allow-origin'],
      'Lookalike subdomain origin is rejected with HTTP 403'
    );

    const corsLocalInProd = await makeRequest(server, {
      path: '/api/health',
      headers: { Origin: 'http://localhost:5173' },
    });
    assert(
      corsLocalInProd.statusCode === 403 &&
        !corsLocalInProd.headers['access-control-allow-origin'],
      'Localhost dev origin is NOT allowed by default in production'
    );

    // Static assets (JS & CSS) load cleanly even when browser sends Origin on crossorigin tags
    const sampleCssAsset = assetFiles.find((f) => f.endsWith('.css'));
    const jsWithOrigin = await makeRequest(server, {
      path: `/assets/${sampleJsAsset}`,
      headers: { Origin: prodOrigin },
    });
    const cssWithOrigin = sampleCssAsset
      ? await makeRequest(server, {
          path: `/assets/${sampleCssAsset}`,
          headers: { Origin: prodOrigin },
        })
      : { statusCode: 200 };
    assert(
      jsWithOrigin.statusCode === 200 && cssWithOrigin.statusCode === 200,
      'Static JS and CSS assets load with HTTP 200 when browser sends Origin header'
    );

    const jsWithExternalOrigin = await makeRequest(server, {
      path: `/assets/${sampleJsAsset}`,
      headers: { Origin: 'https://external-check.example.com' },
    });
    assert(
      jsWithExternalOrigin.statusCode === 200 &&
        !jsWithExternalOrigin.headers['access-control-allow-origin'],
      'Static assets are not blocked by /api CORS middleware and do not reflect external origins'
    );

    // Allowlist builder unit checks for Render auto env & localhost dev origins
    const renderAutoOrigins = app.buildAllowedOrigins({
      NODE_ENV: 'production',
      RENDER_EXTERNAL_URL: 'https://stockroom-y5y8.onrender.com/',
    });
    assert(
      renderAutoOrigins.has(prodOrigin) &&
        !renderAutoOrigins.has('http://localhost:5173') &&
        !renderAutoOrigins.has('*'),
      'buildAllowedOrigins automatically includes RENDER_EXTERNAL_URL in production without wildcards or localhost'
    );

    const devOrigins = app.buildAllowedOrigins({ NODE_ENV: 'development' });
    assert(
      devOrigins.has('http://localhost:5173') &&
        devOrigins.has('http://127.0.0.1:5173') &&
        !devOrigins.has('*'),
      'buildAllowedOrigins preserves localhost development origins outside production'
    );

    console.log(`\n=== Deployment & SPA Tests: ${pass} Passed, ${fail} Failed ===`);
    if (fail > 0) process.exit(1);
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Deployment test runner crashed:', err);
  process.exit(1);
});
