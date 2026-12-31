/**
 * Demo Mode helpers & global backend read-only guard.
 *
 * When DEMO_MODE=true:
 * - Every POST, PUT, PATCH, and DELETE under /api/* is blocked with HTTP 403 DemoReadOnly,
 *   except POST /api/auth/demo (issues short-lived demo session) and POST /api/auth/logout.
 * - GET, HEAD, and OPTIONS remain allowed so visitors can explore dashboards, catalog,
 *   invoices, reports, CSV exports, and notifications.
 *
 * Defense-in-depth: in deployment, pair DEMO_MODE=true with a dedicated separate database
 * (stockroom_demo) and a MongoDB Atlas user granted the read-only `read` role on that database.
 */

const DEFAULT_DEMO_USER_EMAIL = 'demo@stockroom.example';
const DEFAULT_DEMO_JWT_EXPIRES_IN = '2h';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const isDemoModeEnabled = (env = process.env) =>
  String(env?.DEMO_MODE || '').trim().toLowerCase() === 'true';

const getDemoUserEmail = (env = process.env) => {
  const raw = env?.DEMO_USER_EMAIL;
  return typeof raw === 'string' && raw.trim()
    ? raw.trim().toLowerCase()
    : DEFAULT_DEMO_USER_EMAIL;
};

const getDemoJwtExpiresIn = (env = process.env) => {
  const raw = env?.DEMO_JWT_EXPIRES_IN;
  return typeof raw === 'string' && raw.trim()
    ? raw.trim()
    : DEFAULT_DEMO_JWT_EXPIRES_IN;
};

/**
 * Validate optional DEMO_APP_URL (http/https only) for linking production login -> demo service.
 */
const getDemoAppUrl = (env = process.env) => {
  const raw = env?.DEMO_APP_URL;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
  } catch {
    return null;
  }
};

/**
 * Express middleware mounted at `/api`.
 * Completely inert when DEMO_MODE is not enabled.
 */
const demoReadOnlyGuard = (req, res, next) => {
  if (!isDemoModeEnabled()) {
    return next();
  }

  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Normalize sub-path relative to `/api` mount
  const subPath = String(req.path || '/').replace(/\/+$/, '') || '/';
  if (req.method === 'POST' && (subPath === '/auth/demo' || subPath === '/auth/logout')) {
    return next();
  }

  return res.status(403).json({
    success: false,
    error: 'DemoReadOnly',
    message: 'Demo mode is read-only. Changes cannot be saved.',
  });
};

module.exports = {
  DEFAULT_DEMO_USER_EMAIL,
  DEFAULT_DEMO_JWT_EXPIRES_IN,
  isDemoModeEnabled,
  getDemoUserEmail,
  getDemoJwtExpiresIn,
  getDemoAppUrl,
  demoReadOnlyGuard,
};
