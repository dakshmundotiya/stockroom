const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { User } = require('../models');
const {
  generateToken,
  generateDemoToken,
  setAuthCookie,
  setDemoAuthCookie,
  clearAuthCookie,
} = require('../utils/token');
const {
  isDemoModeEnabled,
  getDemoUserEmail,
  getDemoJwtExpiresIn,
  getDemoAppUrl,
} = require('../middleware/demoModeMiddleware');

/**
 * POST /api/auth/login
 * Authenticates shop owner, sets HTTP-only JWT cookie, returns safe user payload
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Validate inputs
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'MissingCredentials',
        message: 'Please provide both email and password.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Database connection check
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is currently unavailable. Please verify MongoDB Atlas connection.',
      });
    }

    // Lookup user by normalized email
    const user = await User.findOne({ email: normalizedEmail });

    // Generic error response to prevent user enumeration
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'InvalidCredentials',
        message: 'Invalid email or password.',
      });
    }

    // Secure bcrypt comparison
    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        error: 'InvalidCredentials',
        message: 'Invalid email or password.',
      });
    }

    // Issue JWT and set HTTP-only cookie
    const token = generateToken({
      userId: user._id,
      email: user.email,
      username: user.username,
    });

    setAuthCookie(res, token);

    // Return safe user information (never return passwordHash)
    res.status(200).json({
      success: true,
      message: 'Logged in successfully.',
      user: {
        id: user._id,
        email: user.email,
        username: user.username,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/logout
 * Clears the HTTP-only session cookie
 */
const logout = async (req, res, next) => {
  try {
    clearAuthCookie(res);

    res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/auth/config
 * Public non-sensitive auth configuration so the login screen knows whether demo mode is enabled.
 */
const getAuthConfig = (req, res) => {
  const demoEnabled = isDemoModeEnabled();
  res.status(200).json({
    success: true,
    data: {
      demoEnabled,
      demoMode: demoEnabled,
      demoUrl: demoEnabled ? null : getDemoAppUrl(),
    },
  });
};

/**
 * POST /api/auth/demo
 * Issues a short-lived read-only demo session cookie when DEMO_MODE=true.
 * Disabled (404) on normal production instances.
 */
const demoLogin = async (req, res, next) => {
  try {
    if (!isDemoModeEnabled()) {
      return res.status(404).json({
        success: false,
        error: 'NotFound',
        message: 'Demo mode is not enabled on this server.',
      });
    }

    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        error: 'DatabaseUnavailable',
        message: 'Database is currently unavailable. Please try again shortly.',
      });
    }

    const demoEmail = getDemoUserEmail();
    const demoUser = await User.findOne({ email: demoEmail }).select('-passwordHash');
    if (!demoUser) {
      return res.status(503).json({
        success: false,
        error: 'DemoNotConfigured',
        message: 'Demo account is not initialized. Please run the demo seed script.',
      });
    }

    const expiresIn = getDemoJwtExpiresIn();
    const token = generateDemoToken(
      {
        userId: demoUser._id,
        email: demoUser.email,
        username: demoUser.username,
      },
      expiresIn
    );

    setDemoAuthCookie(res, token, expiresIn);

    return res.status(200).json({
      success: true,
      message: 'Entered read-only demo mode.',
      user: {
        id: demoUser._id,
        email: demoUser.email,
        username: demoUser.username,
        isDemo: true,
        role: 'demo',
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/auth/me
 * Returns current authenticated user profile
 */
const getMe = async (req, res, next) => {
  try {
    const isDemo = Boolean(req.user?.isDemo);
    // req.user is guaranteed by requireAuth middleware
    res.status(200).json({
      success: true,
      user: {
        id: req.user._id || req.user.id,
        email: req.user.email,
        username: req.user.username,
        ...(isDemo ? { isDemo: true, role: 'demo' } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  login,
  logout,
  getMe,
  getAuthConfig,
  demoLogin,
};
