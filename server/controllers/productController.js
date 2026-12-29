const mongoose = require('mongoose');
const { Product, Category, StockTransaction, Counter, Settings } = require('../models');
const cloudinaryConfig = require('../config/cloudinary');
const { runInTransaction } = require('../utils/transaction');
const notifications = require('../utils/notifications');
const {
  validateHsnSac,
  validateGstRate,
  TAX_CLASSIFICATIONS,
  PRODUCT_PRICING_MODES,
} = require('../utils/tax');
const {
  BARCODE_FORMATS,
  DEFAULT_BARCODE_SETTINGS,
  detectAndValidateBarcode,
  normalizeScanCode,
  generateUniqueBarcode,
} = require('../utils/barcode');

const validateProductTaxFields = ({
  hsnSacCode,
  taxClassification,
  gstRate,
  taxPricingMode,
  existing = null,
}) => {
  const result = {};

  if (hsnSacCode !== undefined) {
    const hsnCheck = validateHsnSac(hsnSacCode);
    if (hsnCheck.error) return { error: hsnCheck.error };
    result.hsnSacCode = hsnCheck.value;
  }

  let effectiveClass = existing?.taxClassification || 'NON_GST';
  if (taxClassification !== undefined) {
    const normClass = String(taxClassification || '').trim().toUpperCase();
    if (!TAX_CLASSIFICATIONS.includes(normClass)) {
      return {
        error: `Tax classification must be one of: ${TAX_CLASSIFICATIONS.join(', ')}.`,
      };
    }
    effectiveClass = normClass;
    result.taxClassification = normClass;
  }

  if (taxPricingMode !== undefined) {
    const normMode = String(taxPricingMode || '').trim().toUpperCase();
    if (!PRODUCT_PRICING_MODES.includes(normMode)) {
      return {
        error: `Tax pricing mode must be one of: ${PRODUCT_PRICING_MODES.join(', ')}.`,
      };
    }
    result.taxPricingMode = normMode;
  }

  if (effectiveClass === 'TAXABLE') {
    const rateInput = gstRate !== undefined ? gstRate : existing?.gstRate;
    const rateCheck = validateGstRate(rateInput, { required: true });
    if (rateCheck.error) return { error: rateCheck.error };
    result.gstRate = rateCheck.value;
  } else if (effectiveClass === 'NIL_RATED') {
    // Nil-rated supply explicitly has 0% rate
    result.gstRate = 0;
  } else if (taxClassification !== undefined || gstRate !== undefined) {
    // EXEMPT and NON_GST carry no numeric tax rate
    result.gstRate = null;
  }

  return { value: result };
};

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const DEFAULT_LOW_STOCK_THRESHOLD = 5;
const VALID_STATUS_FILTERS = ['all', 'in-stock', 'low-stock', 'out-of-stock'];

/**
 * Escape special characters for safe RegExp matching
 */
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Detect MongoDB errors that specifically indicate lack of replica set / transaction support
 */
const isTransactionsUnsupportedError = (err) => {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  const name = err.name || '';
  return (
    msg.includes('transaction numbers are only allowed on a replica set member or mongos') ||
    msg.includes('replica set') ||
    msg.includes('transactions are not supported') ||
    msg.includes('no replica set') ||
    msg.includes('must be connected to a replica set') ||
    name === 'MongoNotConnectedError' ||
    err.code === 20 ||
    err.codeName === 'IllegalOperation'
  );
};

/**
 * Ensure MongoDB Atlas connection is active before executing queries
 */
const ensureDbConnected = (res) => {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({
      success: false,
      error: 'DatabaseUnavailable',
      message: 'Database is unavailable. Please verify MongoDB Atlas connection.',
    });
    return false;
  }
  return true;
};

/**
 * Validate MongoDB ObjectId format
 */
const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

/**
 * Resolve category case-insensitively against the Category collection
 * using the schema's collation semantics (en, strength 2).
 */
const findCategoryByName = async (name) => {
  const trimmed = name.trim();
  const collationQuery = Category.findOne({ name: trimmed });
  if (collationQuery && typeof collationQuery.collation === 'function') {
    try {
      const found = await collationQuery.collation({ locale: 'en', strength: 2 });
      if (found) return found;
    } catch {
      // Fallback for mocked query objects without full collation execution
    }
  }
  return Category.findOne({
    name: { $regex: new RegExp(`^${escapeRegex(trimmed)}$`, 'i') },
  });
};

/**
 * Normalize optional SKU value.
 * Empty/whitespace values return undefined so sparse unique index skips them.
 */
const normalizeSku = (rawSku) => {
  if (rawSku === undefined || rawSku === null) return undefined;
  if (typeof rawSku !== 'string') return { invalid: true };
  const trimmed = rawSku.trim();
  if (trimmed === '') return undefined;
  if (trimmed.length > 64) return { tooLong: true };
  return trimmed.toUpperCase();
};

/**
 * Parse and validate non-negative finite number
 */
const parseNonNegativeNumber = (value, fieldLabel, { integer = false, min = 0 } = {}) => {
  if (value === undefined || value === null || value === '') {
    return { error: `${fieldLabel} is required.` };
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return { error: `${fieldLabel} must be a valid number.` };
  }
  if (num < min) {
    return { error: `${fieldLabel} cannot be less than ${min}.` };
  }
  if (integer && !Number.isInteger(num)) {
    return { error: `${fieldLabel} must be a whole integer.` };
  }
  return { value: num };
};

/**
 * Map requested sort key to safe MongoDB sort specification
 */
const getSortSpec = (sortParam) => {
  const key = typeof sortParam === 'string' ? sortParam.trim() : 'createdAt_desc';
  const sortMap = {
    name: { name: 1, _id: 1 },
    name_asc: { name: 1, _id: 1 },
    '-name': { name: -1, _id: 1 },
    name_desc: { name: -1, _id: 1 },
    quantity: { quantity: 1, _id: 1 },
    quantity_asc: { quantity: 1, _id: 1 },
    '-quantity': { quantity: -1, _id: 1 },
    quantity_desc: { quantity: -1, _id: 1 },
    price_asc: { sellingPrice: 1, _id: 1 },
    sellingPrice: { sellingPrice: 1, _id: 1 },
    sellingPrice_asc: { sellingPrice: 1, _id: 1 },
    price_desc: { sellingPrice: -1, _id: 1 },
    '-sellingPrice': { sellingPrice: -1, _id: 1 },
    sellingPrice_desc: { sellingPrice: -1, _id: 1 },
    oldest: { createdAt: 1, _id: 1 },
    createdAt: { createdAt: 1, _id: 1 },
    createdAt_asc: { createdAt: 1, _id: 1 },
    newest: { createdAt: -1, _id: 1 },
    '-createdAt': { createdAt: -1, _id: 1 },
    createdAt_desc: { createdAt: -1, _id: 1 },
    updatedAt_desc: { updatedAt: -1, _id: 1 },
    '-updatedAt': { updatedAt: -1, _id: 1 },
  };
  return sortMap[key] || { createdAt: -1, _id: 1 };
};

/**
 * Serialize a Mongoose Product document using schema virtuals (single source of truth).
 */
const serializeProduct = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);

  // Use model virtuals when available; preserve clean shape without duplicating thresholds
  return {
    id,
    _id: id,
    name: obj.name,
    category: obj.category,
    sku: obj.sku || null,
    barcode: obj.barcode || null,
    barcodeFormat: obj.barcodeFormat || null,
    quantity: obj.quantity,
    costPrice: obj.costPrice,
    sellingPrice: obj.sellingPrice,
    hsnSacCode: obj.hsnSacCode || '',
    taxClassification: obj.taxClassification || 'NON_GST',
    gstRate: obj.gstRate !== undefined ? obj.gstRate : null,
    taxPricingMode: obj.taxPricingMode || 'INHERIT',
    lowStockThreshold: obj.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
    description: obj.description || '',
    imageUrl: obj.imageUrl || null,
    imagePublicId: obj.imagePublicId || null,
    isArchived: Boolean(obj.isArchived),
    archivedAt: obj.archivedAt || null,
    stockStatus: obj.stockStatus,
    inventoryCostValue: obj.inventoryCostValue,
    estimatedSellingValue: obj.estimatedSellingValue,
    potentialGrossMargin: obj.potentialGrossMargin,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

/**
 * Validate optional image URL (allow only http/https URLs or empty/null)
 */
const validateImageUrl = (rawUrl) => {
  if (rawUrl === undefined) return { value: undefined };
  if (rawUrl === null) return { value: null };
  if (typeof rawUrl !== 'string') return { error: 'Image URL must be a string or null.' };
  const trimmed = rawUrl.trim();
  if (!trimmed) return { value: null };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { error: 'Image URL must start with http:// or https://.' };
    }
    return { value: trimmed };
  } catch {
    return { error: 'Please enter a valid image URL (starting with http:// or https://).' };
  }
};

/**
 * Translate MongoDB duplicate key errors (11000) for SKU or Barcode into HTTP 409 responses
 */
const handleDuplicateSkuError = (error, res, skuValue, barcodeValue) => {
  if (error && error.code === 11000) {
    const keyField = Object.keys(error.keyPattern || error.keyValue || {})[0];
    if (keyField === 'barcode') {
      const value = error.keyValue?.barcode || barcodeValue || 'provided';
      res.status(409).json({
        success: false,
        error: 'DuplicateBarcode',
        message: `A product with barcode "${value}" already exists.`,
      });
      return true;
    }
    if (!keyField || keyField === 'sku') {
      const value = error.keyValue?.sku || skuValue || 'provided';
      res.status(409).json({
        success: false,
        error: 'DuplicateSKU',
        message: `A product with SKU "${value}" already exists.`,
      });
      return true;
    }
  }
  return false;
};

/**
 * GET /api/products
 * Lists products with search, category filter, stock-status filter, sorting, and pagination.
 */
const getProducts = async (req, res, next) => {
  try {
    const {
      search = '',
      category = '',
      status = 'all',
      sort = 'createdAt_desc',
      page = DEFAULT_PAGE,
      limit = DEFAULT_LIMIT,
    } = req.query;

    // Validate status filter
    const normalizedStatus = String(status || 'all').trim().toLowerCase();
    if (!VALID_STATUS_FILTERS.includes(normalizedStatus)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `Invalid stock status filter "${status}". Allowed values: ${VALID_STATUS_FILTERS.join(', ')}.`,
      });
    }

    // Parse & clamp pagination parameters
    const parsedPage = Number.parseInt(page, 10);
    const parsedLimit = Number.parseInt(limit, 10);
    const safePage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : DEFAULT_PAGE;
    const safeLimit = Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, MAX_LIMIT)
      : DEFAULT_LIMIT;
    const skip = (safePage - 1) * safeLimit;

    if (!ensureDbConnected(res)) return;

    // Build query filter (exclude archived products by default; support archivedOnly and includeArchived)
    let filter = { isArchived: { $ne: true } };
    if (req.query.archivedOnly === 'true') {
      filter = { isArchived: true };
    } else if (req.query.includeArchived === 'true') {
      filter = {};
    }
    const trimmedSearch = typeof search === 'string' ? search.trim() : '';

    if (trimmedSearch) {
      const regex = new RegExp(escapeRegex(trimmedSearch), 'i');
      filter.$or = [
        { name: regex },
        { sku: regex },
        { barcode: regex },
        { category: regex },
      ];
    }

    const trimmedCategory = typeof category === 'string' ? category.trim() : '';
    if (trimmedCategory && trimmedCategory.toLowerCase() !== 'all') {
      filter.category = { $regex: new RegExp(`^${escapeRegex(trimmedCategory)}$`, 'i') };
    }

    if (normalizedStatus === 'out-of-stock') {
      filter.quantity = 0;
    } else if (normalizedStatus === 'low-stock') {
      filter.quantity = { $gt: 0 };
      filter.$expr = {
        $lte: ['$quantity', { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] }],
      };
    } else if (normalizedStatus === 'in-stock') {
      filter.$expr = {
        $gt: ['$quantity', { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] }],
      };
    }

    const sortSpec = getSortSpec(sort);

    // Fetch total count and paginated documents in parallel
    const [total, products] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter)
        .sort(sortSpec)
        .skip(skip)
        .limit(safeLimit),
    ]);

    const totalPages = total === 0 ? 1 : Math.ceil(total / safeLimit);
    const data = products.map(serializeProduct);

    res.status(200).json({
      success: true,
      count: data.length,
      data,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/products/:id
 * Returns a single product by MongoDB ObjectId including computed virtuals.
 */
const getProductById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    if (!ensureDbConnected(res)) return;

    const product = await Product.findById(id);

    if (!product || (product.isArchived && req.query?.includeArchived !== 'true')) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    res.status(200).json({
      success: true,
      data: serializeProduct(product),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/products
 * Creates a new inventory product with strict field validation and category verification.
 */
const createProduct = async (req, res, next) => {
  let normalizedSkuValue;
  let normalizedBarcodeValue;

  try {
    const {
      name,
      category,
      sku,
      barcode,
      barcodeFormat,
      quantity,
      costPrice,
      sellingPrice,
      hsnSacCode,
      taxClassification,
      gstRate,
      taxPricingMode,
      lowStockThreshold,
      description,
      imageUrl,
      imagePublicId,
    } = req.body || {};

    // Validate name
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Product name is required.',
      });
    }
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Product name must be between 2 and 120 characters.',
      });
    }

    // Validate category presence
    if (!category || typeof category !== 'string' || category.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Product category is required.',
      });
    }

    // Validate optional SKU
    const skuResult = normalizeSku(sku);
    if (skuResult && typeof skuResult === 'object') {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: skuResult.tooLong
          ? 'SKU cannot exceed 64 characters.'
          : 'SKU must be a valid string.',
      });
    }
    normalizedSkuValue = skuResult;

    // Validate optional barcode (kept strictly separate from SKU)
    const barcodeResult = detectAndValidateBarcode(barcode, barcodeFormat);
    if (barcodeResult.error) {
      return res.status(400).json({
        success: false,
        error: 'InvalidBarcode',
        message: barcodeResult.error,
      });
    }
    normalizedBarcodeValue = barcodeResult.value;
    const normalizedBarcodeFormat = barcodeResult.format;

    // Validate numeric inventory & pricing fields
    const qtyResult = parseNonNegativeNumber(quantity ?? 0, 'Quantity', { integer: true, min: 0 });
    if (qtyResult.error) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: qtyResult.error });
    }

    const costResult = parseNonNegativeNumber(costPrice, 'Cost price', { min: 0 });
    if (costResult.error) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: costResult.error });
    }

    const sellResult = parseNonNegativeNumber(sellingPrice, 'Selling price', { min: 0 });
    if (sellResult.error) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: sellResult.error });
    }

    const thresholdInput = lowStockThreshold !== undefined && lowStockThreshold !== ''
      ? lowStockThreshold
      : DEFAULT_LOW_STOCK_THRESHOLD;
    const thresholdResult = parseNonNegativeNumber(thresholdInput, 'Low stock threshold', { integer: true, min: 1 });
    if (thresholdResult.error) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: thresholdResult.error });
    }

    // Validate optional description
    let cleanDescription = '';
    if (description !== undefined && description !== null) {
      if (typeof description !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Description must be a string.',
        });
      }
      cleanDescription = description.trim();
      if (cleanDescription.length > 2000) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Description cannot exceed 2000 characters.',
        });
      }
    }

    // Validate optional image URL (never trust client-supplied imagePublicId — only server uploads set it)
    const imageUrlResult = validateImageUrl(imageUrl);
    if (imageUrlResult.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: imageUrlResult.error,
      });
    }
    const cleanImageUrl = imageUrlResult.value ?? null;

    if (!ensureDbConnected(res)) return;

    // Verify category exists and normalize to its canonical name
    const validCategory = await findCategoryByName(category);
    if (!validCategory) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCategory',
        message: `Category "${category.trim()}" does not exist. Please select a valid category.`,
      });
    }

    // Pre-check SKU uniqueness when provided (sparse index also guards concurrent inserts)
    if (normalizedSkuValue) {
      const existingSku = await Product.findOne({ sku: normalizedSkuValue });
      if (existingSku) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateSKU',
          message: existingSku.isArchived
            ? `A product with SKU "${normalizedSkuValue}" already exists in Archived Products. Restore it or use a different SKU.`
            : `A product with SKU "${normalizedSkuValue}" already exists.`,
        });
      }
    }

    // Pre-check barcode uniqueness across active AND archived products (partial unique index also guards races)
    if (normalizedBarcodeValue) {
      const existingBarcode = await Product.findOne({ barcode: normalizedBarcodeValue });
      if (existingBarcode) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateBarcode',
          message: existingBarcode.isArchived
            ? `A product with barcode "${normalizedBarcodeValue}" already exists in Archived Products. Restore it or use a different barcode.`
            : `A product with barcode "${normalizedBarcodeValue}" already exists.`,
        });
      }
    }

    const taxResult = validateProductTaxFields({
      hsnSacCode,
      taxClassification,
      gstRate,
      taxPricingMode,
    });
    if (taxResult.error) {
      return res.status(400).json({ success: false, error: 'ValidationError', message: taxResult.error });
    }

    const payload = {
      name: trimmedName,
      category: validCategory.name,
      quantity: qtyResult.value,
      costPrice: costResult.value,
      sellingPrice: sellResult.value,
      ...taxResult.value,
      lowStockThreshold: thresholdResult.value,
      description: cleanDescription,
      imageUrl: cleanImageUrl,
      imagePublicId: null,
      alertRevision: 1,
      notificationReconciliationPending: true,
    };

    if (normalizedSkuValue !== undefined) {
      payload.sku = normalizedSkuValue;
    }
    if (normalizedBarcodeValue !== undefined) {
      payload.barcode = normalizedBarcodeValue;
      payload.barcodeFormat = normalizedBarcodeFormat;
    }

    let product;
    let openingTransaction = null;

    if (qtyResult.value > 0) {
      const userId = req.user?._id || req.user?.id || null;
      const created = await runInTransaction(async (session) => {
        const [newProduct] = await Product.create([payload], { session });
        const [tx] = await StockTransaction.create(
          [
            {
              productId: newProduct._id,
              previousQuantity: 0,
              changeAmount: qtyResult.value,
              newQuantity: qtyResult.value,
              transactionType: 'OPENING_BALANCE',
              reason: 'Opening balance',
              note: 'Initial stock recorded on product creation.',
              performedBy: userId,
            },
          ],
          { session }
        );
        return { newProduct, tx };
      });
      product = created.newProduct;
      openingTransaction = created.tx;
    } else {
      product = await Product.create(payload);
    }

    // Post-commit alert reconciliation only (PRODUCT_CREATE never emits RESTOCKED)
    try {
      await notifications.safeReconcileProductAlerts([String(product._id)], {
        source: 'PRODUCT_CREATE',
        referenceId: String(product._id),
        allowNewAlerts: true,
      });
    } catch (notifErr) {
      console.error('[Product Create Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
    }

    res.status(201).json({
      success: true,
      message: `Product "${product.name}" created successfully.`,
      data: serializeProduct(product),
      ...(openingTransaction && {
        openingTransaction: {
          id: String(openingTransaction._id),
          transactionType: openingTransaction.transactionType,
          previousQuantity: openingTransaction.previousQuantity,
          changeAmount: openingTransaction.changeAmount,
          newQuantity: openingTransaction.newQuantity,
          reason: openingTransaction.reason,
        },
      }),
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorType || 'ProductCreateError',
        message: error.message,
      });
    }
    if (handleDuplicateSkuError(error, res, normalizedSkuValue, normalizedBarcodeValue)) return;
    next(error);
  }
};

/**
 * PUT /api/products/:id
 * Updates an existing product while preserving unchanged fields and sparse SKU safety.
 */
const updateProduct = async (req, res, next) => {
  let normalizedSkuValue;
  let normalizedBarcodeValue;

  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    const {
      name,
      category,
      sku,
      barcode,
      barcodeFormat,
      quantity,
      costPrice,
      sellingPrice,
      hsnSacCode,
      taxClassification,
      gstRate,
      taxPricingMode,
      lowStockThreshold,
      description,
      imageUrl,
      imagePublicId,
      removeImage,
      updatedAt,
    } = req.body || {};

    const setUpdates = {};
    const unsetUpdates = {};

    // Validate only provided fields (allow partial updates without wiping omitted fields)
    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Product name cannot be empty.',
        });
      }
      const trimmedName = name.trim();
      if (trimmedName.length < 2 || trimmedName.length > 120) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Product name must be between 2 and 120 characters.',
        });
      }
      setUpdates.name = trimmedName;
    }

    if (sku !== undefined) {
      const skuResult = normalizeSku(sku);
      if (skuResult && typeof skuResult === 'object') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: skuResult.tooLong
            ? 'SKU cannot exceed 64 characters.'
            : 'SKU must be a valid string.',
        });
      }
      normalizedSkuValue = skuResult;

    // Validate optional barcode (kept strictly separate from SKU)
    const barcodeResult = detectAndValidateBarcode(barcode, barcodeFormat);
    if (barcodeResult.error) {
      return res.status(400).json({
        success: false,
        error: 'InvalidBarcode',
        message: barcodeResult.error,
      });
    }
    normalizedBarcodeValue = barcodeResult.value;
    const normalizedBarcodeFormat = barcodeResult.format;
      if (normalizedSkuValue === undefined) {
        // Explicit $unset keeps sparse unique index clean when optional SKU is cleared
        unsetUpdates.sku = 1;
      } else {
        setUpdates.sku = normalizedSkuValue;
      }
    }

    if (barcode !== undefined) {
      const barcodeResult = detectAndValidateBarcode(barcode, barcodeFormat);
      if (barcodeResult.error) {
        return res.status(400).json({
          success: false,
          error: 'InvalidBarcode',
          message: barcodeResult.error,
        });
      }
      normalizedBarcodeValue = barcodeResult.value;
      if (normalizedBarcodeValue === undefined) {
        // Explicit $unset keeps partial unique index clean when optional barcode is cleared
        unsetUpdates.barcode = 1;
        setUpdates.barcodeFormat = null;
      } else {
        setUpdates.barcode = normalizedBarcodeValue;
        setUpdates.barcodeFormat = barcodeResult.format;
      }
    }

    // Validate quantity if included (changes are blocked below; stock must go through Stock Adjustments)
    let requestedQuantity = null;
    if (quantity !== undefined) {
      const qtyResult = parseNonNegativeNumber(quantity, 'Quantity', { integer: true, min: 0 });
      if (qtyResult.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: qtyResult.error });
      }
      requestedQuantity = qtyResult.value;
    }

    if (costPrice !== undefined) {
      const costResult = parseNonNegativeNumber(costPrice, 'Cost price', { min: 0 });
      if (costResult.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: costResult.error });
      }
      setUpdates.costPrice = costResult.value;
    }

    if (sellingPrice !== undefined) {
      const sellResult = parseNonNegativeNumber(sellingPrice, 'Selling price', { min: 0 });
      if (sellResult.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: sellResult.error });
      }
      setUpdates.sellingPrice = sellResult.value;
    }

    if (lowStockThreshold !== undefined) {
      const thresholdResult = parseNonNegativeNumber(lowStockThreshold, 'Low stock threshold', { integer: true, min: 1 });
      if (thresholdResult.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: thresholdResult.error });
      }
      setUpdates.lowStockThreshold = thresholdResult.value;
    }

    if (description !== undefined) {
      if (description !== null && typeof description !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Description must be a string.',
        });
      }
      const cleanDescription = description ? description.trim() : '';
      if (cleanDescription.length > 2000) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Description cannot exceed 2000 characters.',
        });
      }
      setUpdates.description = cleanDescription;
    }

    // Image URL handling: never trust client-supplied imagePublicId (only server upload endpoint sets it).
    // For deleting Cloudinary-managed images, use DELETE /api/products/:id/image.
    if (removeImage === true) {
      setUpdates.imageUrl = null;
      setUpdates.imagePublicId = null;
    } else if (imageUrl !== undefined) {
      const imageUrlResult = validateImageUrl(imageUrl);
      if (imageUrlResult.error) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: imageUrlResult.error,
        });
      }
      setUpdates.imageUrl = imageUrlResult.value;
    }

    if (category !== undefined) {
      if (typeof category !== 'string' || category.trim().length === 0) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Product category cannot be empty.',
        });
      }
    }

    if (!ensureDbConnected(res)) return;

    // Verify product exists before performing category/SKU checks
    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    if (existingProduct.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ProductArchived',
        message: `Cannot edit archived product "${existingProduct.name}".`,
      });
    }

    // Validate optional GST classification & HSN fields against current product state
    if (
      hsnSacCode !== undefined ||
      taxClassification !== undefined ||
      gstRate !== undefined ||
      taxPricingMode !== undefined
    ) {
      const taxResult = validateProductTaxFields({
        hsnSacCode,
        taxClassification,
        gstRate,
        taxPricingMode,
        existing: existingProduct,
      });
      if (taxResult.error) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: taxResult.error,
        });
      }
      Object.assign(setUpdates, taxResult.value);
    }

    // Prevent direct quantity edits; all subsequent stock changes must go through Stock Adjustments
    if (requestedQuantity !== null && requestedQuantity !== existingProduct.quantity) {
      return res.status(400).json({
        success: false,
        error: 'QuantityLockedError',
        message: 'Product quantity cannot be changed directly from Edit Product. Use Stock Adjustment so every change is recorded in the transaction ledger.',
      });
    }

    // Optimistic concurrency guard when caller sends updatedAt timestamp
    if (updatedAt !== undefined && updatedAt !== null && updatedAt !== '') {
      const clientTime = new Date(updatedAt).getTime();
      const serverTime = existingProduct.updatedAt ? new Date(existingProduct.updatedAt).getTime() : NaN;
      if (Number.isFinite(clientTime) && Number.isFinite(serverTime) && clientTime !== serverTime) {
        return res.status(409).json({
          success: false,
          error: 'ConflictError',
          message: 'This product was modified in another session. Please refresh and try again.',
        });
      }
    }

    // Validate category if provided
    if (category !== undefined) {
      const validCategory = await findCategoryByName(category);
      if (!validCategory) {
        return res.status(400).json({
          success: false,
          error: 'InvalidCategory',
          message: `Category "${category.trim()}" does not exist. Please select a valid category.`,
        });
      }
      setUpdates.category = validCategory.name;
    }

    // Pre-check SKU conflict against other products
    if (normalizedSkuValue) {
      const skuConflict = await Product.findOne({
        _id: { $ne: id },
        sku: normalizedSkuValue,
      });
      if (skuConflict) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateSKU',
          message: skuConflict.isArchived
            ? `A product with SKU "${normalizedSkuValue}" already exists in Archived Products. Restore it or use a different SKU.`
            : `A product with SKU "${normalizedSkuValue}" already exists.`,
        });
      }
    }

    // Pre-check barcode conflict against active AND archived products
    if (normalizedBarcodeValue) {
      const barcodeConflict = await Product.findOne({
        _id: { $ne: id },
        barcode: normalizedBarcodeValue,
      });
      if (barcodeConflict) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateBarcode',
          message: barcodeConflict.isArchived
            ? `A product with barcode "${normalizedBarcodeValue}" already exists in Archived Products. Restore it or use a different barcode.`
            : `A product with barcode "${normalizedBarcodeValue}" already exists.`,
        });
      }
    }

    const updateDoc = {};
    if (Object.keys(setUpdates).length > 0) updateDoc.$set = setUpdates;
    if (Object.keys(unsetUpdates).length > 0) updateDoc.$unset = unsetUpdates;

    if (Object.keys(updateDoc).length === 0) {
      return res.status(200).json({
        success: true,
        message: 'No changes were applied.',
        data: serializeProduct(existingProduct),
      });
    }

    // Track notification-relevant field changes ONLY (ignore price, description, image, barcode, tax edits)
    const nameChanged =
      setUpdates.name !== undefined && setUpdates.name !== existingProduct.name;
    const categoryChanged =
      setUpdates.category !== undefined && setUpdates.category !== existingProduct.category;
    const thresholdChanged =
      setUpdates.lowStockThreshold !== undefined &&
      setUpdates.lowStockThreshold !== existingProduct.lowStockThreshold;
    const skuCleared = unsetUpdates.sku === 1 && Boolean(existingProduct.sku);
    const skuChanged =
      setUpdates.sku !== undefined && setUpdates.sku !== (existingProduct.sku || undefined);
    const isNotifRelevantChange =
      nameChanged || categoryChanged || thresholdChanged || skuCleared || skuChanged;

    if (isNotifRelevantChange) {
      updateDoc.$set = updateDoc.$set || {};
      updateDoc.$set.notificationReconciliationPending = true;
      updateDoc.$inc = { alertRevision: 1 };
    }

    const queryFilter = { _id: id };
    if (updatedAt !== undefined && updatedAt !== null && updatedAt !== '') {
      const parsedDate = new Date(updatedAt);
      if (!Number.isNaN(parsedDate.getTime())) {
        queryFilter.updatedAt = parsedDate;
      }
    }

    const updatedProduct = await Product.findOneAndUpdate(
      queryFilter,
      updateDoc,
      { new: true, runValidators: true }
    );

    if (!updatedProduct) {
      return res.status(409).json({
        success: false,
        error: 'ConflictError',
        message: 'This product was modified concurrently. Please refresh and try again.',
      });
    }

    // Post-commit alert reconciliation when relevant fields changed (never emits RESTOCKED)
    if (isNotifRelevantChange) {
      try {
        await notifications.safeReconcileProductAlerts([String(updatedProduct._id)], {
          source: 'THRESHOLD_UPDATE',
          referenceId: String(updatedProduct._id),
          allowNewAlerts: true,
        });
      } catch (notifErr) {
        console.error('[Product Update Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
      }
    }

    res.status(200).json({
      success: true,
      message: `Product "${updatedProduct.name}" updated successfully.`,
      data: serializeProduct(updatedProduct),
    });
  } catch (error) {
    if (handleDuplicateSkuError(error, res, normalizedSkuValue, normalizedBarcodeValue)) return;
    next(error);
  }
};

/**
 * DELETE /api/products/:id
 * Archives (soft-deletes) a product so historical StockTransaction records remain permanently preserved.
 * Archived products are hidden from active listings and cannot receive new stock adjustments or edits.
 */
const deleteProduct = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    if (!ensureDbConnected(res)) return;

    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    if (existingProduct.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ProductAlreadyArchived',
        message: `Product "${existingProduct.name}" is already archived.`,
      });
    }

    const archivedAt = new Date();
    const archivedProduct = await Product.findByIdAndUpdate(
      id,
      {
        $set: {
          isArchived: true,
          archivedAt,
          notificationReconciliationPending: true,
        },
        $inc: { alertRevision: 1 },
      },
      { new: true, runValidators: true }
    );

    if (!archivedProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    // Post-commit alert reconciliation resolves active alerts for archived products
    try {
      await notifications.safeReconcileProductAlerts([String(archivedProduct._id)], {
        source: 'PRODUCT_ARCHIVE',
        referenceId: String(archivedProduct._id),
        allowNewAlerts: true,
      });
    } catch (notifErr) {
      console.error('[Product Archive Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
    }

    // Preserve all historical StockTransaction entries for audit integrity
    const preservedTransactionsCount = await StockTransaction.countDocuments({ productId: id });

    res.status(200).json({
      success: true,
      message: `Product "${existingProduct.name}" archived successfully. Stock history has been preserved.`,
      data: {
        id: String(existingProduct._id),
        name: existingProduct.name,
        isArchived: true,
        archivedAt,
        preservedTransactionsCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Check whether any other product references the given Cloudinary public ID.
 * Prevents deleting an image asset belonging to another product.
 */
const isPublicIdShared = async (publicId, excludeProductId) => {
  if (!publicId) return false;
  const count = await Product.countDocuments({
    _id: { $ne: excludeProductId },
    imagePublicId: publicId,
  });
  return count > 0;
};

/**
 * POST /api/products/:id/image
 * Securely uploads (or replaces) a product image in Cloudinary.
 * Order: validate -> verify product -> upload new -> update DB -> delete old asset.
 */
const uploadProductImage = async (req, res, next) => {
  let newlyUploaded = null;

  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        error: 'MissingImageFile',
        message: 'Please attach an image file using the "image" field.',
      });
    }

    if (!ensureDbConnected(res)) return;

    // 1. Verify product exists and is active before calling Cloudinary (avoid orphan uploads)
    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    if (existingProduct.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ProductArchived',
        message: `Cannot upload images for archived product "${existingProduct.name}".`,
      });
    }

    // 2. Validate Cloudinary configuration before upload
    const configStatus = cloudinaryConfig.ensureCloudinaryConfigured();
    if (!configStatus.ok) {
      return res.status(503).json({
        success: false,
        error: 'CloudinaryNotConfigured',
        message: configStatus.message,
      });
    }

    const oldPublicId = existingProduct.imagePublicId || null;

    // 3. Upload new validated image buffer to Cloudinary
    try {
      newlyUploaded = await cloudinaryConfig.uploadImageBuffer(req.file.buffer, { productId: id });
    } catch (uploadError) {
      return res.status(uploadError.code === 'CLOUDINARY_NOT_CONFIGURED' ? 503 : 502).json({
        success: false,
        error: uploadError.code || 'CloudinaryUploadError',
        message: uploadError.message || 'Failed to upload image to Cloudinary.',
      });
    }

    // 4. Update product document in MongoDB
    let updatedProduct;
    try {
      updatedProduct = await Product.findByIdAndUpdate(
        id,
        {
          $set: {
            imageUrl: newlyUploaded.secureUrl,
            imagePublicId: newlyUploaded.publicId,
          },
        },
        { new: true, runValidators: true }
      );
    } catch (dbError) {
      // Best-effort rollback: delete the newly uploaded Cloudinary asset, keep old image intact
      try {
        await cloudinaryConfig.deleteImageAsset(newlyUploaded.publicId);
      } catch (rollbackErr) {
        console.error('Warning: Failed to clean up orphaned Cloudinary upload after DB failure:', rollbackErr.message);
      }
      return next(dbError);
    }

    if (!updatedProduct) {
      // Product was removed concurrently while uploading; clean up newly uploaded asset
      try {
        await cloudinaryConfig.deleteImageAsset(newlyUploaded.publicId);
      } catch (rollbackErr) {
        console.error('Warning: Failed to clean up orphaned Cloudinary upload for missing product:', rollbackErr.message);
      }
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    // 5. Only after DB update succeeds, delete previous Cloudinary image (if unshared)
    let previousImageCleanup = 'none';
    if (oldPublicId && oldPublicId !== newlyUploaded.publicId) {
      const shared = await isPublicIdShared(oldPublicId, id);
      if (shared) {
        previousImageCleanup = 'skipped-shared';
      } else {
        try {
          await cloudinaryConfig.deleteImageAsset(oldPublicId);
          previousImageCleanup = 'deleted';
        } catch (cleanupErr) {
          previousImageCleanup = 'failed';
          console.error('Warning: Previous Cloudinary image cleanup failed after replacement:', cleanupErr.message);
        }
      }
    }

    res.status(200).json({
      success: true,
      message: oldPublicId
        ? 'Product image replaced successfully.'
        : 'Product image uploaded successfully.',
      data: serializeProduct(updatedProduct),
      replacedPreviousImage: Boolean(oldPublicId),
      previousImageCleanup,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/products/:id/image
 * Removes a product's image safely: updates MongoDB first, then deletes the Cloudinary asset if unshared.
 */
const deleteProductImage = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    if (!ensureDbConnected(res)) return;

    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    if (existingProduct.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ProductArchived',
        message: `Cannot remove images for archived product "${existingProduct.name}".`,
      });
    }

    const oldPublicId = existingProduct.imagePublicId || null;

    if (!existingProduct.imageUrl && !oldPublicId) {
      return res.status(200).json({
        success: true,
        message: 'Product does not have an image to remove.',
        data: serializeProduct(existingProduct),
        cloudinaryCleanup: 'none',
      });
    }

    // 1. Update database first so the product never references a deleted asset
    const updatedProduct = await Product.findByIdAndUpdate(
      id,
      { $set: { imageUrl: null, imagePublicId: null } },
      { new: true, runValidators: true }
    );

    if (!updatedProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    // 2. Delete Cloudinary asset only if it is not referenced by another product
    let cloudinaryCleanup = 'none';
    if (oldPublicId) {
      const shared = await isPublicIdShared(oldPublicId, id);
      if (shared) {
        cloudinaryCleanup = 'skipped-shared';
      } else if (!cloudinaryConfig.getCloudinaryConfigStatus().configured) {
        cloudinaryCleanup = 'skipped-unconfigured';
      } else {
        try {
          await cloudinaryConfig.deleteImageAsset(oldPublicId);
          cloudinaryCleanup = 'deleted';
        } catch (cleanupErr) {
          cloudinaryCleanup = 'failed';
          console.error('Warning: Cloudinary image deletion failed after clearing product record:', cleanupErr.message);
        }
      }
    }

    res.status(200).json({
      success: true,
      message:
        cloudinaryCleanup === 'failed'
          ? 'Image removed from product, but remote Cloudinary cleanup failed.'
          : 'Product image removed successfully.',
      data: serializeProduct(updatedProduct),
      cloudinaryCleanup,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/products/:id/restore
 * Safely restores an archived product after verifying category integrity and SKU uniqueness.
 * Never alters historical StockTransaction records.
 */
const restoreProduct = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    if (!ensureDbConnected(res)) return;

    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    if (!existingProduct.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ProductNotArchived',
        message: `Product "${existingProduct.name}" is already active.`,
      });
    }

    // 1. Category integrity check
    const validCategory = await findCategoryByName(existingProduct.category);
    if (!validCategory) {
      return res.status(409).json({
        success: false,
        error: 'CategoryMissing',
        message: `Cannot restore "${existingProduct.name}" because category "${existingProduct.category}" no longer exists. Recreate that category first.`,
      });
    }

    // 2. SKU uniqueness check
    if (existingProduct.sku) {
      const skuConflict = await Product.findOne({
        _id: { $ne: id },
        sku: existingProduct.sku,
      });
      if (skuConflict) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateSKU',
          message: `Cannot restore "${existingProduct.name}" because SKU "${existingProduct.sku}" is already used by another product.`,
        });
      }
    }

    // 2b. Barcode uniqueness check
    if (existingProduct.barcode) {
      const barcodeConflict = await Product.findOne({
        _id: { $ne: id },
        barcode: existingProduct.barcode,
      });
      if (barcodeConflict) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateBarcode',
          message: `Cannot restore "${existingProduct.name}" because barcode "${existingProduct.barcode}" is already used by another product.`,
        });
      }
    }

    // 3. Restore safely preserving image, quantity, and all historical stock transactions
    const restoredProduct = await Product.findByIdAndUpdate(
      id,
      {
        $set: {
          isArchived: false,
          archivedAt: null,
          category: validCategory.name,
          notificationReconciliationPending: true,
        },
        $inc: { alertRevision: 1 },
      },
      { new: true, runValidators: true }
    );

    if (!restoredProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    // Post-commit alert reconciliation only (PRODUCT_RESTORE never emits RESTOCKED)
    try {
      await notifications.safeReconcileProductAlerts([String(restoredProduct._id)], {
        source: 'PRODUCT_RESTORE',
        referenceId: String(restoredProduct._id),
        allowNewAlerts: true,
      });
    } catch (notifErr) {
      console.error('[Product Restore Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
    }

    res.status(200).json({
      success: true,
      message: `Product "${restoredProduct.name}" restored successfully.`,
      data: serializeProduct(restoredProduct),
    });
  } catch (error) {
    if (handleDuplicateSkuError(error, res)) return;
    next(error);
  }
};

/**
 * GET /api/products/lookup/:code
 * Exact barcode lookup (with SKU fallback) for USB/Bluetooth HID scanners and QR links.
 * Queries the entire collection (ignores frontend pagination & category filters) and
 * clearly distinguishes ACTIVE, OUT_OF_STOCK, and ARCHIVED products.
 */
const lookupProductByBarcode = async (req, res, next) => {
  try {
    const rawCode = normalizeScanCode(decodeURIComponent(String(req.params.code || '')));
    if (!rawCode) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'A barcode or SKU code is required for lookup.',
      });
    }
    if (rawCode.length > 64) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Scanned code exceeds maximum allowed length.',
      });
    }

    if (!ensureDbConnected(res)) return;

    let matchedBy = 'barcode';
    let product = await Product.findOne({ barcode: rawCode });

    if (!product) {
      product = await Product.findOne({ sku: rawCode });
      if (product) matchedBy = 'sku';
    }

    if (!product) {
      return res.status(404).json({
        success: false,
        error: 'BarcodeNotFound',
        message: `No product found for code "${rawCode}".`,
      });
    }

    const scanStatus = product.isArchived
      ? 'ARCHIVED'
      : (product.quantity ?? 0) <= 0
        ? 'OUT_OF_STOCK'
        : 'ACTIVE';

    return res.status(200).json({
      success: true,
      data: serializeProduct(product),
      scanStatus,
      matchedBy,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Resolve requested barcode format or fall back to store barcodeSettings.defaultFormat.
 */
const resolveRequestedBarcodeFormat = async (rawFormat) => {
  if (rawFormat !== undefined && rawFormat !== null && String(rawFormat).trim() !== '') {
    const norm = String(rawFormat).trim().toUpperCase();
    if (!BARCODE_FORMATS.includes(norm)) {
      return { error: `Barcode format must be one of: ${BARCODE_FORMATS.join(', ')}.` };
    }
    return { value: norm };
  }
  try {
    const settingsDoc = await Settings.findOne({ singletonKey: 'default' }).lean();
    const cfgFmt = settingsDoc?.barcodeSettings?.defaultFormat;
    return { value: BARCODE_FORMATS.includes(cfgFmt) ? cfgFmt : DEFAULT_BARCODE_SETTINGS.defaultFormat };
  } catch {
    return { value: DEFAULT_BARCODE_SETTINGS.defaultFormat };
  }
};

/**
 * POST /api/products/:id/barcode
 * Atomically generates and assigns a unique in-store barcode (200-series EAN-13 or Code 128).
 * Never modifies quantity, pricing, stock transactions, or historical sales/invoices.
 */
const generateProductBarcode = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    const { format: rawFormat, overwrite = false } = req.body || {};
    const fmtResult = await resolveRequestedBarcodeFormat(rawFormat);
    if (fmtResult.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: fmtResult.error,
      });
    }
    const targetFormat = fmtResult.value;

    if (!ensureDbConnected(res)) return;

    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }
    if (existingProduct.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ProductArchived',
        message: `Cannot assign a barcode to archived product "${existingProduct.name}".`,
      });
    }
    if (existingProduct.barcode && !overwrite) {
      return res.status(409).json({
        success: false,
        error: 'BarcodeExists',
        message: `"${existingProduct.name}" already has barcode "${existingProduct.barcode}". Confirm overwrite to replace it.`,
      });
    }

    // Retry write cleanly in the rare event of a concurrent race on the same generated value
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const generated = await generateUniqueBarcode({
        format: targetFormat,
        Product,
        Counter,
      });
      try {
        const updated = await Product.findOneAndUpdate(
          {
            _id: id,
            isArchived: { $ne: true },
            ...(!overwrite ? { $or: [{ barcode: { $exists: false } }, { barcode: null }] } : {}),
          },
          { $set: { barcode: generated.barcode, barcodeFormat: generated.barcodeFormat } },
          { returnDocument: 'after', runValidators: true }
        );
        if (!updated) {
          return res.status(409).json({
            success: false,
            error: 'BarcodeExists',
            message: 'Barcode was already assigned concurrently. Please refresh.',
          });
        }
        return res.status(200).json({
          success: true,
          message: `Barcode ${generated.barcode} (${generated.barcodeFormat}) assigned to "${updated.name}".`,
          data: serializeProduct(updated),
        });
      } catch (err) {
        if (err && err.code === 11000 && Object.keys(err.keyPattern || err.keyValue || {})[0] === 'barcode') {
          continue;
        }
        throw err;
      }
    }

    return res.status(409).json({
      success: false,
      error: 'DuplicateBarcode',
      message: 'Could not assign a unique barcode due to concurrent updates. Please retry.',
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/products/barcodes/generate-missing
 * Bulk-assigns unique barcodes ONLY to selected active products without one.
 * Requires explicit `confirmed: true` from client UI.
 */
const generateMissingBarcodes = async (req, res, next) => {
  try {
    const { productIds, format: rawFormat, confirmed } = req.body || {};

    if (confirmed !== true) {
      return res.status(400).json({
        success: false,
        error: 'ConfirmationRequired',
        message: 'Explicit confirmation is required before bulk barcode generation.',
      });
    }

    if (!Array.isArray(productIds) || productIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Select at least one product for barcode generation.',
      });
    }
    if (productIds.length > 100) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Bulk barcode generation is limited to 100 products per request.',
      });
    }

    const fmtResult = await resolveRequestedBarcodeFormat(rawFormat);
    if (fmtResult.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: fmtResult.error,
      });
    }
    const targetFormat = fmtResult.value;

    const uniqueIds = Array.from(new Set(productIds.map((pid) => String(pid).trim())));
    if (uniqueIds.some((pid) => !isValidObjectId(pid))) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: 'One or more product IDs are invalid.',
      });
    }

    if (!ensureDbConnected(res)) return;

    const assigned = [];
    const skipped = [];
    const failed = [];

    for (const pid of uniqueIds) {
      const product = await Product.findById(pid);
      if (!product) {
        failed.push({ id: pid, reason: 'Product not found.' });
        continue;
      }
      if (product.isArchived) {
        skipped.push({ id: pid, name: product.name, reason: 'Archived product.' });
        continue;
      }
      if (product.barcode) {
        skipped.push({ id: pid, name: product.name, reason: `Already has barcode ${product.barcode}.` });
        continue;
      }

      let saved = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const generated = await generateUniqueBarcode({
          format: targetFormat,
          Product,
          Counter,
        });
        try {
          saved = await Product.findOneAndUpdate(
            { _id: pid, isArchived: { $ne: true }, $or: [{ barcode: { $exists: false } }, { barcode: null }] },
            { $set: { barcode: generated.barcode, barcodeFormat: generated.barcodeFormat } },
            { returnDocument: 'after', runValidators: true }
          );
          break;
        } catch (err) {
          if (err && err.code === 11000 && Object.keys(err.keyPattern || err.keyValue || {})[0] === 'barcode') {
            continue;
          }
          throw err;
        }
      }

      if (saved) {
        assigned.push(serializeProduct(saved));
      } else {
        skipped.push({ id: pid, name: product.name, reason: 'Barcode assigned concurrently.' });
      }
    }

    return res.status(200).json({
      success: true,
      message: `Generated ${assigned.length} barcode${assigned.length === 1 ? '' : 's'}${skipped.length ? `, skipped ${skipped.length}` : ''}${failed.length ? `, failed ${failed.length}` : ''}.`,
      data: { assigned, skipped, failed },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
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
  // Export helpers for targeted unit tests
  serializeProduct,
  getSortSpec,
  isPublicIdShared,
};
