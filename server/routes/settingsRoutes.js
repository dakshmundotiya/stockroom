const express = require('express');
const {
  getSettings,
  updateSettings,
  updateAccount,
} = require('../controllers/settingsController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all settings endpoints
router.use(requireAuth);

router.route('/')
  .get(getSettings)
  .put(updateSettings);

router.put('/account', updateAccount);

module.exports = router;
