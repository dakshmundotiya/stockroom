const express = require('express');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} = require('../controllers/notificationController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all notification endpoints
router.use(requireAuth);

// Static routes must be registered before dynamic /:id routes
router.get('/unread-count', getUnreadCount);
router.patch('/read-all', markAllAsRead);

router.get('/', getNotifications);
router.patch('/:id/read', markAsRead);

module.exports = router;
