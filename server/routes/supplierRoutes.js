const express = require('express');
const {
  getSuppliers,
  getSupplierById,
  getSupplierPurchases,
  createSupplier,
  updateSupplier,
  archiveSupplier,
  restoreSupplier,
} = require('../controllers/supplierController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all supplier endpoints
router.use(requireAuth);

router.route('/')
  .get(getSuppliers)
  .post(createSupplier);

router.get('/:id/purchases', getSupplierPurchases);
router.post('/:id/restore', restoreSupplier);

router.route('/:id')
  .get(getSupplierById)
  .put(updateSupplier)
  .delete(archiveSupplier);

module.exports = router;
