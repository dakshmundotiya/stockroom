const express = require('express');
const {
  getExpenses,
  getExpenseCategories,
  getExpenseSummary,
  getExpenseById,
  createExpense,
  updateExpense,
  archiveExpense,
  restoreExpense,
} = require('../controllers/expenseController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all expense management endpoints
router.use(requireAuth);

router.get('/categories', getExpenseCategories);
router.get('/summary', getExpenseSummary);

router.route('/')
  .get(getExpenses)
  .post(createExpense);

router.post('/:id/restore', restoreExpense);

router.route('/:id')
  .get(getExpenseById)
  .put(updateExpense)
  .delete(archiveExpense);

module.exports = router;
