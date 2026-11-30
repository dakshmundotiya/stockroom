const jwt = require('jsonwebtoken');

const COOKIE_NAME = process.env.COOKIE_NAME || 'stockroom_token';

/**
 * Get standard HTTP-only cookie configuration
 */
const getCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieSecure = process.env.COOKIE_SECURE === 'true' || isProduction;
  const cookieSameSite = process.env.COOKIE_SAME_SITE || 'lax';

  return {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in milliseconds
    path: '/',
  };
};

/**
 * Sign JWT token for authenticated user
 * @param {Object} payload - { userId, email, username }
 * @returns {string} Signed JWT string
 */
const generateToken = (payload) => {
  const secret = process.env.JWT_SECRET || 'dev_secret_fallback_key_min_32_characters_123456';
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
  res.clearCookie(COOKIE_NAME, {
    ...getCookieOptions(),
    maxAge: 0,
  });
};

/**
 * Verify JWT token string
 * @param {string} token - JWT string to verify
 * @returns {Object} Decoded payload
 */
const verifyToken = (token) => {
  const secret = process.env.JWT_SECRET || 'dev_secret_fallback_key_min_32_characters_123456';
  return jwt.verify(token, secret);
};

module.exports = {
  COOKIE_NAME,
  generateToken,
  setAuthCookie,
  clearAuthCookie,
  verifyToken,
  getCookieOptions,
};
