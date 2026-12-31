const jwt = require('jsonwebtoken');

const COOKIE_NAME = process.env.COOKIE_NAME || 'stockroom_token';
const MIN_JWT_SECRET_LENGTH = 32;
const DEV_FALLBACK_SECRET = 'dev_secret_fallback_key_min_32_characters_123456';
const PLACEHOLDER_SECRETS = new Set([
  DEV_FALLBACK_SECRET,
  'replace_with_a_secure_jwt_secret_at_least_32_characters_long',
  'your_jwt_secret_here',
  'changeme',
]);

/**
 * Validate JWT_SECRET strength without ever exposing its value.
 * In production, a missing, placeholder, or short (< 32 char) secret is rejected.
 * @param {Object} env
 * @returns {{ valid: boolean, reason: string|null, secret: string|null }}
 */
const validateJwtSecret = (env = process.env) => {
  const raw = env?.JWT_SECRET;
  if (typeof raw !== 'string' || !raw.trim()) {
    return {
      valid: false,
      reason: 'JWT_SECRET is missing or empty.',
      secret: null,
    };
  }

  const secret = raw.trim();
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    return {
      valid: false,
      reason: `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`,
      secret: null,
    };
  }

  if (env?.NODE_ENV === 'production' && PLACEHOLDER_SECRETS.has(secret)) {
    return {
      valid: false,
      reason: 'JWT_SECRET must not use a development fallback or example placeholder in production.',
      secret: null,
    };
  }

  return { valid: true, reason: null, secret };
};

/**
 * Resolve the signing/verification secret.
 * Never falls back to a default secret when NODE_ENV === 'production'.
 */
const getJwtSecret = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    const check = validateJwtSecret(process.env);
    if (!check.valid) {
      const err = new Error(`JWT configuration error: ${check.reason}`);
      err.name = 'JwtConfigError';
      err.statusCode = 500;
      err.errorType = 'ServerConfigurationError';
      throw err;
    }
    return check.secret;
  }

  const raw = process.env.JWT_SECRET;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : DEV_FALLBACK_SECRET;
};

/**
 * Convert expiration time string (e.g. '7d', '24h', '60m', '3600s') or number to milliseconds
 * @param {string|number} expiresIn
 * @returns {number} Milliseconds
 */
const parseExpiresInToMs = (expiresIn = '7d') => {
  if (typeof expiresIn === 'number') {
    return expiresIn > 0 ? expiresIn : 7 * 24 * 60 * 60 * 1000;
  }
  const str = String(expiresIn).trim();
  const match = str.match(/^(\d+)([smhdwy]?)$/i);
  if (!match) return 7 * 24 * 60 * 60 * 1000;

  const num = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 's': return num * 1000;
    case 'm': return num * 60 * 1000;
    case 'h': return num * 60 * 60 * 1000;
    case 'd': return num * 24 * 60 * 60 * 1000;
    case 'w': return num * 7 * 24 * 60 * 60 * 1000;
    case 'y': return num * 365 * 24 * 60 * 60 * 1000;
    default: return num * 1000;
  }
};

/**
 * Validate optional DEMO_JWT_SECRET separation & strength.
 * - If DEMO_JWT_SECRET is set, it must be >= 32 chars, not a placeholder in production,
 *   and strictly distinct from JWT_SECRET when both are defined.
 * - If DEMO_JWT_SECRET is omitted (e.g. a dedicated demo Render service with its own JWT_SECRET),
 *   falls back to validating JWT_SECRET.
 */
const validateDemoJwtSecret = (env = process.env) => {
  const rawDemo = env?.DEMO_JWT_SECRET;
  const hasDemoSecret = typeof rawDemo === 'string' && rawDemo.trim().length > 0;

  if (hasDemoSecret) {
    const demoSecret = rawDemo.trim();
    if (demoSecret.length < MIN_JWT_SECRET_LENGTH) {
      return {
        valid: false,
        reason: `DEMO_JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`,
        secret: null,
      };
    }
    if (env?.NODE_ENV === 'production' && PLACEHOLDER_SECRETS.has(demoSecret)) {
      return {
        valid: false,
        reason: 'DEMO_JWT_SECRET must not use a development fallback or example placeholder in production.',
        secret: null,
      };
    }
    const rawMain = env?.JWT_SECRET;
    if (typeof rawMain === 'string' && rawMain.trim() && rawMain.trim() === demoSecret) {
      return {
        valid: false,
        reason: 'DEMO_JWT_SECRET must be different from JWT_SECRET.',
        secret: null,
      };
    }
    return { valid: true, reason: null, secret: demoSecret };
  }

  return validateJwtSecret(env);
};

const getDemoJwtSecret = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const rawDemo = process.env.DEMO_JWT_SECRET;
  const hasDemoSecret = typeof rawDemo === 'string' && rawDemo.trim().length > 0;

  if (isProduction) {
    const check = validateDemoJwtSecret(process.env);
    if (!check.valid) {
      const err = new Error(`Demo JWT configuration error: ${check.reason}`);
      err.name = 'JwtConfigError';
      err.statusCode = 500;
      err.errorType = 'ServerConfigurationError';
      throw err;
    }
    return check.secret;
  }

  if (hasDemoSecret) return rawDemo.trim();
  const rawMain = process.env.JWT_SECRET;
  return typeof rawMain === 'string' && rawMain.trim()
    ? rawMain.trim()
    : 'dev_demo_fallback_secret_key_min_32_characters_987654';
};

/**
 * Get standard HTTP-only cookie configuration
 */
const getCookieOptions = (overrides = {}) => {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieSecure = process.env.COOKIE_SECURE === 'true' || isProduction;
  const cookieSameSite = process.env.COOKIE_SAME_SITE || 'lax';
  const expiresIn = overrides.expiresIn || process.env.JWT_EXPIRES_IN || '7d';
  const maxAge = parseExpiresInToMs(expiresIn);

  return {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    maxAge,
    path: '/',
  };
};

/**
 * Sign JWT token for authenticated user
 * @param {Object} payload - { userId, email, username }
 * @returns {string} Signed JWT string
 */
const generateToken = (payload) => {
  const secret = getJwtSecret();
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';

  return jwt.sign(payload, secret, { expiresIn });
};

/**
 * Set HTTP-only JWT authentication cookie on Express response
 * @param {Object} res - Express response object
 * @param {string} token - Signed JWT
 */
const setAuthCookie = (res, token) => {
  res.cookie(COOKIE_NAME, token, getCookieOptions());
};

/**
 * Invalidate and clear authentication cookie
 * @param {Object} res - Express response object
 */
const clearAuthCookie = (res) => {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieSecure = process.env.COOKIE_SECURE === 'true' || isProduction;
  const cookieSameSite = process.env.COOKIE_SAME_SITE || 'lax';

  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/',
  });
};

/**
 * Verify JWT token string
 * @param {string} token - JWT string to verify
 * @returns {Object} Decoded payload
 */
const verifyToken = (token) => {
  const secret = getJwtSecret();
  return jwt.verify(token, secret);
};

/**
 * Sign short-lived JWT exclusively for read-only demo sessions.
 */
const generateDemoToken = (payload, expiresIn = process.env.DEMO_JWT_EXPIRES_IN || '2h') => {
  const secret = getDemoJwtSecret();
  return jwt.sign(
    {
      ...payload,
      isDemo: true,
      role: 'demo',
    },
    secret,
    { expiresIn }
  );
};

/**
 * Set short-lived HTTP-only cookie for demo sessions (maxAge matches JWT expiration).
 */
const setDemoAuthCookie = (res, token, expiresIn = process.env.DEMO_JWT_EXPIRES_IN || '2h') => {
  res.cookie(COOKIE_NAME, token, getCookieOptions({ expiresIn }));
};

/**
 * Verify demo JWT token using the demo signing secret.
 */
const verifyDemoToken = (token) => {
  const secret = getDemoJwtSecret();
  return jwt.verify(token, secret);
};

module.exports = {
  COOKIE_NAME,
  MIN_JWT_SECRET_LENGTH,
  validateJwtSecret,
  validateDemoJwtSecret,
  parseExpiresInToMs,
  generateToken,
  generateDemoToken,
  setAuthCookie,
  setDemoAuthCookie,
  clearAuthCookie,
  verifyToken,
  verifyDemoToken,
  getCookieOptions,
};
