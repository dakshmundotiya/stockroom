const express = require('express');
const {
  createPurchase,
  updatePurchase,
  deletePurchase,
  receivePurchase,
  getPurchases,
  getPurchaseSummary,
  getPurchaseById,
} = require('../controllers/purchaseController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all purchase endpoints
router.use(requireAuth);

router.get('/summary', getPurchaseSummary);

router.route('/')
  .get(getPurchases)
  .post(createPurchase);

router.post('/:id/receive', receivePurchase);

router.route('/:id')
  .get(getPurchaseById)
  .put(updatePurchase)
  .patch(updatePurchase)
  .delete(deletePurchase);

module.exports = router;
