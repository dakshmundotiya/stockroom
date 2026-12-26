const express = require('express');
const {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  restoreProduct,
  uploadProductImage,
  deleteProductImage,
  lookupProductByBarcode,
  generateProductBarcode,
  generateMissingBarcodes,
} = require('../controllers/productController');
const {
  adjustStock,
  getProductTransactions,
} = require('../controllers/stockController');
const { requireAuth } = require('../middleware/authMiddleware');
const { handleProductImageUpload } = require('../middleware/uploadMiddleware');

const router = express.Router();

// Enforce authentication across all product catalog endpoints
router.use(requireAuth);

router.route('/')
  .get(getProducts)
  .post(createProduct);

// Static barcode routes MUST be registered before /:id parameter routes
router.get('/lookup/:code', lookupProductByBarcode);
router.post('/barcodes/generate-missing', generateMissingBarcodes);

router.route('/:id/image')
  .post(handleProductImageUpload, uploadProductImage)
  .delete(deleteProductImage);

router.post('/:id/barcode', generateProductBarcode);
router.post('/:id/stock', adjustStock);
router.post('/:id/restore', restoreProduct);
router.get('/:id/transactions', getProductTransactions);

router.route('/:id')
  .get(getProductById)
  .put(updateProduct)
  .delete(deleteProduct);

module.exports = router;
