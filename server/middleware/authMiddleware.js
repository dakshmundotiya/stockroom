const mongoose = require('mongoose');
const { verifyToken, clearAuthCookie, COOKIE_NAME } = require('../utils/token');
const { User } = require('../models');

/**
 * Authentication Middleware
 * Validates JWT from HTTP-only cookie or Authorization header,
 * loads associated User from database, and attaches to req.user.
 */
const requireAuth = async (req, res, next) => {
  let token = null;
  const hasCookie = Boolean(req.cookies && req.cookies[COOKIE_NAME]);

  // 1. Primary: Extract from HTTP-only cookie
  if (hasCookie) {
    token = req.cookies[COOKIE_NAME];
  }

  // 2. Secondary: Bearer authorization header fallback (API testing / non-browser clients)
  if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'AuthenticationRequired',
      message: 'Authentication required. No session token found.',
    });
  }

  try {
    // Verify signature and expiration
    const decoded = verifyToken(token);

    if (!decoded || !decoded.userId) {
      if (hasCookie) clearAuthCookie(res);
      return res.status(401).json({
        success: false,
        error: 'InvalidToken',
        message: 'Invalid session token payload.',
      });
    }

    // If MongoDB is connected, load user and exclude passwordHash
    if (mongoose.connection.readyState === 1) {
      const user = await User.findById(decoded.userId).select('-passwordHash');
      if (!user) {
        if (hasCookie) clearAuthCookie(res);
        return res.status(401).json({
          success: false,
          error: 'UserNotFound',
          message: 'The account associated with this session no longer exists.',
        });
      }
      req.user = user;
    } else if (process.env.NODE_ENV === 'production') {
      // Never bypass user verification during a database outage in production
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is currently unavailable. Please try again shortly.',
      });
    } else {
      // Non-production offline fallback (preserves offline unit tests such as testAuth.js)
      req.user = {
        _id: decoded.userId,
        id: decoded.userId,
        email: decoded.email,
        username: decoded.username,
      };
    }

    next();
  } catch (error) {
    // Do not misclassify a server-side JWT secret configuration error as a bad user token
    if (error.name === 'JwtConfigError') {
      return next(error);
    }

    // Clear invalid or expired session cookie to keep client state clean
    if (hasCookie) {
      clearAuthCookie(res);
    }

    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'TokenExpiredError',
        message: 'Session has expired. Please log in again.',
      });
    }

    return res.status(401).json({
      success: false,
      error: 'JsonWebTokenError',
      message: 'Invalid authentication token signature.',
    });
  }
};

module.exports = {
  requireAuth,
};
