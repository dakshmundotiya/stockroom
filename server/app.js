const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const { demoReadOnlyGuard } = require('./middleware/demoModeMiddleware');
const authRoutes = require('./routes/authRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const productRoutes = require('./routes/productRoutes');
const stockRoutes = require('./routes/stockRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const saleRoutes = require('./routes/saleRoutes');
const reportRoutes = require('./routes/reportRoutes');
const supplierRoutes = require('./routes/supplierRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const customerRoutes = require('./routes/customerRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();

/**
 * Parse explicit TRUST_PROXY environment configuration into a safe Express value.
 * Defaults to false so spoofed X-Forwarded-For headers are ignored when not behind a proxy.
 */
const parseTrustProxy = (raw) => {
  if (raw === undefined || raw === null) return false;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'false' || trimmed === '0') return false;
  if (trimmed.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return trimmed;
};

app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
app.disable('x-powered-by');

/**
 * Safe HTTP security headers (zero dependencies).
 * Note: A strict inline-script/style Content-Security-Policy is intentionally omitted so
 * Vite bundles, Google Fonts, Recharts inline SVGs/styles, and Cloudinary
 * (https://res.cloudinary.com) product images continue working without regressions.
 */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

/**
 * Normalize an origin string (e.g. strip trailing slashes/paths) for exact comparison.
 * Returns null for empty or invalid URLs.
 */
const normalizeOrigin = (raw) => {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
};

/**
 * Build the exact-match CORS allowlist from environment configuration.
 * - Supports CLIENT_URL (single origin or comma-separated list)
 * - Automatically includes Render's RENDER_EXTERNAL_URL when deployed on Render
 * - Includes localhost Vite dev origins strictly outside production
 * Never returns a wildcard "*".
 */
const buildAllowedOrigins = (env = process.env) => {
  const candidates = [];
  if (typeof env?.CLIENT_URL === 'string') {
    candidates.push(...env.CLIENT_URL.split(','));
  }
  if (typeof env?.RENDER_EXTERNAL_URL === 'string') {
    candidates.push(env.RENDER_EXTERNAL_URL);
  }
  if (env?.NODE_ENV !== 'production') {
    candidates.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }

  const origins = new Set();
  for (const entry of candidates) {
    const normalized = normalizeOrigin(entry);
    if (normalized) origins.add(normalized);
  }
  return origins;
};

// CORS Configuration — scoped strictly to /api/* so public static assets (/assets/*, JS, CSS,
// favicon, index.html) are never blocked when browsers attach Origin on crossorigin tags.
const allowedOrigins = buildAllowedOrigins(process.env);
const corsMiddleware = cors((req, callback) => {
  const origin = req.headers?.origin;
  const baseOptions = {
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  };

  // Allow requests with no Origin header (curl, mobile, server-to-server)
  if (!origin) {
    return callback(null, { ...baseOptions, origin: false });
  }

  const normalizedOrigin = normalizeOrigin(origin);
  if (normalizedOrigin && allowedOrigins.has(normalizedOrigin)) {
    // Echo the exact matched Origin (never "*") so credentialed cookies remain secure
    return callback(null, { ...baseOptions, origin: normalizedOrigin });
  }

  const corsError = new Error(`Origin "${origin}" is not permitted by CORS policy.`);
  corsError.statusCode = 403;
  corsError.errorType = 'CorsError';
  return callback(corsError);
});

app.use('/api', corsMiddleware);

// Global read-only enforcement when DEMO_MODE=true (exempts POST /api/auth/demo & /api/auth/logout)
app.use('/api', demoReadOnlyGuard);

// Body and Cookie Parsers (image uploads use multipart/form-data via Multer)
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());

// Request Logger (Development)
if (process.env.NODE_ENV !== 'test') {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      console.log(`[API] ${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms`);
    });
    next();
  });
}

// Health Check Endpoint
app.get('/api/health', (req, res) => {
  const dbStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };

  const dbState = mongoose.connection.readyState;
  const isProduction = process.env.NODE_ENV === 'production';

  res.status(200).json({
    success: true,
    service: 'Stockroom API',
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    environment: process.env.NODE_ENV || 'development',
    database: isProduction
      ? {
          status: dbStates[dbState] || 'unknown',
          readyState: dbState,
        }
      : {
          status: dbStates[dbState] || 'unknown',
          readyState: dbState,
          host: mongoose.connection.host || null,
          name: mongoose.connection.name || null,
        },
  });
});

// Root API Probe (registered only when Express is not serving the React production build)
const defaultClientDistPath = path.resolve(__dirname, '../client/dist');
const shouldServeClientDist =
  String(process.env.SERVE_CLIENT_DIST || '').toLowerCase() === 'true' ||
  (process.env.NODE_ENV === 'production' &&
    String(process.env.SERVE_CLIENT_DIST || '').toLowerCase() !== 'false');

/**
 * Mount static asset serving and SPA history fallback for single-origin deployment.
 * Strictly preserves /api/* isolation so unknown API endpoints always return JSON 404.
 */
const mountClientDist = (targetApp, { clientDistPath = defaultClientDistPath } = {}) => {
  const indexHtmlPath = path.join(clientDistPath, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    console.warn(
      `⚠️  [Static Serving] client/dist/index.html not found at "${clientDistPath}". API routes remain active.`
    );
    return false;
  }

  // Ensure unmatched /api/* routes always return JSON 404 before static/SPA handlers run
  targetApp.use('/api', notFound);

  // Serve built static assets with appropriate cache headers and dotfile protection
  targetApp.use(
    express.static(clientDistPath, {
      index: false,
      dotfiles: 'ignore',
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (normalized.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (normalized.endsWith('/index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    })
  );

  // Express 5-safe SPA fallback for GET/HEAD page navigations (excludes /api/* and missing files with extensions)
  targetApp.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();

    // Never serve index.html for dotfiles or missing asset files like /assets/missing.js
    const baseName = path.basename(req.path);
    if (baseName.startsWith('.') || path.extname(req.path)) return next();

    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(indexHtmlPath, (err) => {
      if (err) next(err);
    });
  });

  return true;
};

if (!shouldServeClientDist) {
  app.get('/', (req, res) => {
    res.json({
      service: 'Stockroom API Service',
      version: '1.0.0',
      documentation: '/dev/prd.md',
      healthCheck: '/api/health',
    });
  });
}

// Authentication Routes
app.use('/api/auth', authRoutes);

// Category Management Routes
app.use('/api/categories', categoryRoutes);

// Product Catalog Routes
app.use('/api/products', productRoutes);

// Stock Adjustments & Transaction Ledger Routes
app.use('/api/stock', stockRoutes);

// Dashboard & Inventory Analytics Routes
app.use('/api/dashboard', dashboardRoutes);

// Store & Owner Settings Routes
app.use('/api/settings', settingsRoutes);

// Sales & Billing (POS) Routes
app.use('/api/sales', saleRoutes);

// Reports & Data Export Routes
app.use('/api/reports', reportRoutes);

// Suppliers & Purchase Management Routes
app.use('/api/suppliers', supplierRoutes);
app.use('/api/purchases', purchaseRoutes);

// Customer Management Routes
app.use('/api/customers', customerRoutes);

// Expense Management Routes
app.use('/api/expenses', expenseRoutes);

// Notification & Low-Stock Alert Routes
app.use('/api/notifications', notificationRoutes);

// Ensure unknown /api/* routes always return JSON 404 (never fall through to SPA index.html)
app.use('/api', notFound);

// Single-origin React SPA serving when enabled in production
if (shouldServeClientDist) {
  mountClientDist(app);
}

// Centralized 404 & Error Handling
app.use(notFound);
app.use(errorHandler);

app.parseTrustProxy = parseTrustProxy;
app.buildAllowedOrigins = buildAllowedOrigins;
app.mountClientDist = mountClientDist;
app.defaultClientDistPath = defaultClientDistPath;

module.exports = app;
