const express = require('express');
const {
  getSalesReport,
  getBestSellersReport,
  getInventoryReport,
  getStockMovementsReport,
  getCustomersReport,
  getProfitReport,
  getGstReport,
  exportCsvReport,
} = require('../controllers/reportController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Enforce authentication on every report and CSV export endpoint
router.use(requireAuth);

router.get('/sales', getSalesReport);
router.get('/best-sellers', getBestSellersReport);
router.get('/inventory', getInventoryReport);
router.get('/stock-movements', getStockMovementsReport);
router.get('/customers', getCustomersReport);
router.get('/profit', getProfitReport);
router.get('/gst', getGstReport);
router.get('/export/:dataset', exportCsvReport);

module.exports = router;
