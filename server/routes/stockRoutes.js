const express = require('express');
const {
  adjustStock,
  getTransactions,
  getStockSummary,
} = require('../controllers/stockController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all stock and ledger endpoints
router.use(requireAuth);

// Stock adjustment (atomic transaction + immutable ledger entry)
router.post('/adjust', adjustStock);

// Read-only immutable transaction ledger (no PUT, PATCH, or DELETE allowed)
router.get('/transactions', getTransactions);

// Live active inventory valuation & health summary
router.get('/summary', getStockSummary);

module.exports = router;
