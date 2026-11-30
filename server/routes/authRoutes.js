const express = require('express');
const { login, logout, getMe } = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Public routes
router.post('/login', login);
router.post('/logout', logout);

// Protected session route
router.get('/me', requireAuth, getMe);

module.exports = router;
