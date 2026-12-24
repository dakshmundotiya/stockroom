const express = require('express');
const {
  createSale,
  getSales,
  getSalesSummary,
  getSaleById,
  rejectSaleMutation,
} = require('../controllers/saleController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all POS & Sales endpoints
router.use(requireAuth);

router.get('/summary', getSalesSummary);

router.route('/')
  .get(getSales)
  .post(createSale);

router.route('/:id')
  .get(getSaleById)
  .put(rejectSaleMutation)
  .patch(rejectSaleMutation)
  .delete(rejectSaleMutation);

module.exports = router;
