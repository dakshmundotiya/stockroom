const express = require('express');
const { login, logout, getMe, getAuthConfig, demoLogin } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');
const { loginRateLimiter, demoLoginRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

// Public routes
router.get('/config', getAuthConfig);
router.post('/login', loginRateLimiter, login);
router.post('/demo', demoLoginRateLimiter, demoLogin);
router.post('/logout', logout);

// Protected session route
router.get('/me', requireAuth, getMe);

module.exports = router;
