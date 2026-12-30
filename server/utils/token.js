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
 * Get standard HTTP-only cookie configuration
 */
const getCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieSecure = process.env.COOKIE_SECURE === 'true' || isProduction;
  const cookieSameSite = process.env.COOKIE_SAME_SITE || 'lax';
  const maxAge = parseExpiresInToMs(process.env.JWT_EXPIRES_IN || '7d');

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

module.exports = {
  COOKIE_NAME,
  MIN_JWT_SECRET_LENGTH,
  validateJwtSecret,
  parseExpiresInToMs,
  generateToken,
  setAuthCookie,
  clearAuthCookie,
  verifyToken,
  getCookieOptions,
};
