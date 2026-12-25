const express = require('express');
const {
  getCustomers,
  getCustomersSummary,
  checkPhoneDuplicate,
  getCustomerById,
  getCustomerSales,
  createCustomer,
  updateCustomer,
  archiveCustomer,
  restoreCustomer,
} = require('../controllers/customerController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication across all customer endpoints
router.use(requireAuth);

router.get('/summary', getCustomersSummary);
router.get('/check-phone', checkPhoneDuplicate);

router.route('/')
  .get(getCustomers)
  .post(createCustomer);

router.get('/:id/sales', getCustomerSales);
router.post('/:id/restore', restoreCustomer);

router.route('/:id')
  .get(getCustomerById)
  .put(updateCustomer)
  .delete(archiveCustomer);

module.exports = router;
