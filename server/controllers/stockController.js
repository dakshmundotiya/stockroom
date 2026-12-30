const mongoose = require('mongoose');
const { Product, StockTransaction } = require('../models');
const { runInTransaction } = require('../utils/transaction');
const notifications = require('../utils/notifications');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

const VALID_ACTIONS = ['ADD', 'REMOVE', 'SET'];
const VALID_TRANSACTION_TYPES = [
  'OPENING_BALANCE',
  'STOCK_ADDED',
  'STOCK_REMOVED',
  'MANUAL_ADJUSTMENT',
  'SALE',
  'PURCHASE',
];

const SUGGESTED_REASONS = [
  'Purchase / New stock',
  'Damaged goods',
  'Customer return',
  'Supplier return',
  'Stock correction',
  'Other',
];

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

/**
 * Serialize a Product Mongoose document preserving virtual calculations.
 */
const serializeProduct = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);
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
 * Serialize a StockTransaction document cleanly for API responses.
 */
const serializeTransaction = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);

  let product = null;
  let productId = null;
  if (obj.productId && typeof obj.productId === 'object' && obj.productId._id) {
    productId = String(obj.productId._id);
    product = {
      id: productId,
      name: obj.productId.name || 'Unknown product',
      sku: obj.productId.sku || null,
      category: obj.productId.category || null,
      isArchived: Boolean(obj.productId.isArchived),
    };
  } else if (obj.productId) {
    productId = String(obj.productId);
  }

  let performedBy = null;
  if (obj.performedBy && typeof obj.performedBy === 'object' && (obj.performedBy._id || obj.performedBy.username || obj.performedBy.email)) {
    performedBy = {
      id: obj.performedBy._id ? String(obj.performedBy._id) : null,
      username: obj.performedBy.username || null,
      email: obj.performedBy.email || null,
    };
  } else if (obj.performedBy) {
    performedBy = { id: String(obj.performedBy), username: null, email: null };
  }

  return {
    id,
    _id: id,
    productId,
    product,
    transactionType: obj.transactionType,
    previousQuantity: obj.previousQuantity,
    changeAmount: obj.changeAmount,
    newQuantity: obj.newQuantity,
    reason: obj.reason || '',
    note: obj.note || '',
    referenceType: obj.referenceType || null,
    saleId: obj.saleId ? String(obj.saleId) : null,
    invoiceNumber: obj.invoiceNumber || null,
    purchaseId: obj.purchaseId ? String(obj.purchaseId) : null,
    purchaseNumber: obj.purchaseNumber || null,
    performedBy,
    createdAt: obj.createdAt,
  };
};

/**
 * Create a custom HTTP-aware error for aborting transactions cleanly.
 */
const httpError = (statusCode, errorType, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.errorType = errorType;
  return err;
};

/**
 * POST /api/products/:id/stock
 * POST /api/stock/adjust
 * Atomically adjusts product stock inside a MongoDB transaction and records an immutable StockTransaction.
 */
const adjustStock = async (req, res, next) => {
  try {
    const productId = req.params?.id || req.body?.productId;
    const {
      action,
      amount,
      quantity,
      reason,
      note,
      expectedQuantity,
    } = req.body || {};

    if (!productId || !isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${productId || ''}".`,
      });
    }

    // Validate action type
    const normalizedAction = typeof action === 'string' ? action.trim().toUpperCase() : '';
    if (!VALID_ACTIONS.includes(normalizedAction)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Adjustment action must be ADD, REMOVE, or SET.',
      });
    }

    // Validate quantity/amount (never trust frontend-calculated newQuantity)
    const rawAmount = amount !== undefined ? amount : quantity;
    if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Adjustment quantity is required.',
      });
    }
    const parsedAmount = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount);
    if (!Number.isFinite(parsedAmount) || !Number.isInteger(parsedAmount)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Adjustment quantity must be a whole integer.',
      });
    }

    if ((normalizedAction === 'ADD' || normalizedAction === 'REMOVE') && parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `${normalizedAction === 'ADD' ? 'Add' : 'Remove'} amount must be a positive integer greater than 0.`,
      });
    }

    if (normalizedAction === 'SET' && parsedAmount < 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Target stock quantity cannot be negative.',
      });
    }

    // Validate required reason
    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'A reason is required for every stock adjustment.',
      });
    }
    const cleanReason = reason.trim();
    if (cleanReason.length > 500) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Reason cannot exceed 500 characters.',
      });
    }

    // Validate optional note
    let cleanNote = '';
    if (note !== undefined && note !== null) {
      if (typeof note !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Note must be a string.',
        });
      }
      cleanNote = note.trim();
      if (cleanNote.length > 1000) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'Note cannot exceed 1000 characters.',
        });
      }
    }

    // Validate optional optimistic concurrency guard
    let parsedExpected = null;
    if (expectedQuantity !== undefined && expectedQuantity !== null && expectedQuantity !== '') {
      parsedExpected = Number(expectedQuantity);
      if (!Number.isFinite(parsedExpected) || !Number.isInteger(parsedExpected) || parsedExpected < 0) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'expectedQuantity must be a non-negative integer.',
        });
      }
    }

    if (!ensureDbConnected(res)) return;

    const userId = req.user?._id || req.user?.id || null;

    // Strict atomic transaction: never silently fall back to non-transactional writes
    const result = await runInTransaction(async (session) => {
      const product = await Product.findById(productId).session(session);

      if (!product) {
        throw httpError(404, 'ProductNotFound', `Product with ID "${productId}" was not found.`);
      }

      if (product.isArchived) {
        throw httpError(
          409,
          'ProductArchived',
          `Cannot adjust stock for archived product "${product.name}".`
        );
      }

      const previousQuantity = product.quantity;

      if (parsedExpected !== null && previousQuantity !== parsedExpected) {
        throw httpError(
          409,
          'ConflictError',
          `Stock changed from ${parsedExpected} to ${previousQuantity} in another session. Please refresh and try again.`
        );
      }

      let newQuantity;
      let changeAmount;
      let transactionType;

      if (normalizedAction === 'ADD') {
        newQuantity = previousQuantity + parsedAmount;
        changeAmount = parsedAmount;
        transactionType = 'STOCK_ADDED';
      } else if (normalizedAction === 'REMOVE') {
        if (parsedAmount > previousQuantity) {
          throw httpError(
            400,
            'InsufficientStock',
            `Cannot remove ${parsedAmount} unit(s). Only ${previousQuantity} unit(s) currently in stock.`
          );
        }
        newQuantity = previousQuantity - parsedAmount;
        changeAmount = -parsedAmount;
        transactionType = 'STOCK_REMOVED';
      } else {
        // SET
        if (parsedAmount === previousQuantity) {
          throw httpError(
            400,
            'NoStockChange',
            `New quantity (${parsedAmount}) is identical to the current stock (${previousQuantity}). No adjustment made.`
          );
        }
        newQuantity = parsedAmount;
        changeAmount = parsedAmount - previousQuantity;
        transactionType = 'MANUAL_ADJUSTMENT';
      }

      // Atomic conditional update protects against concurrent race conditions inside the transaction
      const updateFilter = {
        _id: productId,
        isArchived: { $ne: true },
        quantity: previousQuantity,
      };
      if (normalizedAction === 'REMOVE') {
        updateFilter.quantity = { $eq: previousQuantity, $gte: parsedAmount };
      }

      const updatedProduct = await Product.findOneAndUpdate(
        updateFilter,
        normalizedAction === 'SET'
          ? {
              $set: { quantity: newQuantity, notificationReconciliationPending: true },
              $inc: { alertRevision: 1 },
            }
          : {
              $inc: { quantity: changeAmount, alertRevision: 1 },
              $set: { notificationReconciliationPending: true },
            },
        { returnDocument: 'after', runValidators: true, session }
      );

      if (!updatedProduct) {
        throw httpError(
          409,
          'ConflictError',
          'Stock was updated concurrently by another request. Please refresh and try again.'
        );
      }

      const [transaction] = await StockTransaction.create(
        [
          {
            productId: updatedProduct._id,
            previousQuantity,
            changeAmount,
            newQuantity,
            transactionType,
            reason: cleanReason,
            note: cleanNote,
            performedBy: userId,
          },
        ],
        { session }
      );

      return {
        updatedProduct,
        transaction,
        previousQuantity,
        newQuantity,
        changeAmount,
        thresholdUsed: product.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      };
    });

    // Post-commit notification reconciliation & RESTOCKED notice (never fails committed adjustment)
    try {
      const pid = String(result.updatedProduct._id);
      const txId = String(result.transaction._id);
      await notifications.safeReconcileProductAlerts([pid], {
        source: 'STOCK_ADJUSTMENT',
        referenceId: txId,
        allowNewAlerts: true,
      });

      if (result.changeAmount > 0) {
        await notifications.emitRestockedNotifications([
          {
            committed: true,
            source: 'STOCK_ADJUSTMENT',
            sourceId: txId,
            referenceId: txId,
            productId: pid,
            productName: result.updatedProduct.name,
            sku: result.updatedProduct.sku || '',
            category: result.updatedProduct.category || '',
            previousQuantity: result.previousQuantity,
            newQuantity: result.newQuantity,
            thresholdUsed: result.thresholdUsed,
            alertRevision: Number(result.updatedProduct.alertRevision ?? 0),
          },
        ]);
      }
    } catch (notifErr) {
      console.error('[Stock Post-Commit Notification Error]', notifErr?.message || 'Unknown error');
    }

    const txObj = serializeTransaction(result.transaction);
    txObj.product = {
      id: String(result.updatedProduct._id),
      name: result.updatedProduct.name,
      sku: result.updatedProduct.sku || null,
      category: result.updatedProduct.category || null,
      isArchived: Boolean(result.updatedProduct.isArchived),
    };
    if (req.user && (req.user.username || req.user.email)) {
      txObj.performedBy = {
        id: userId ? String(userId) : null,
        username: req.user.username || null,
        email: req.user.email || null,
      };
    }

    res.status(200).json({
      success: true,
      message: `Stock updated for "${result.updatedProduct.name}": ${txObj.previousQuantity} → ${txObj.newQuantity} units.`,
      data: {
        product: serializeProduct(result.updatedProduct),
        transaction: txObj,
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorType || 'StockAdjustmentError',
        message: error.message,
      });
    }
    next(error);
  }
};

/**
 * Shared query builder for immutable StockTransaction ledger endpoints.
 */
const fetchTransactionsPage = async ({ filter, page, limit }) => {
  const parsedPage = Number.parseInt(page, 10);
  const parsedLimit = Number.parseInt(limit, 10);
  const safePage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : DEFAULT_PAGE;
  const safeLimit = Number.isInteger(parsedLimit) && parsedLimit > 0
    ? Math.min(parsedLimit, MAX_LIMIT)
    : DEFAULT_LIMIT;
  const skip = (safePage - 1) * safeLimit;

  const [total, docs] = await Promise.all([
    StockTransaction.countDocuments(filter),
    StockTransaction.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate('productId', 'name sku category isArchived')
      .populate('performedBy', 'username email'),
  ]);

  const totalPages = total === 0 ? 1 : Math.ceil(total / safeLimit);

  return {
    data: docs.map(serializeTransaction),
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1,
    },
  };
};

/**
 * GET /api/stock/transactions
 * Read-only immutable transaction ledger with product, type, reason, and date-range filters.
 */
const getTransactions = async (req, res, next) => {
  try {
    const {
      productId,
      type,
      reason,
      startDate,
      endDate,
      page = DEFAULT_PAGE,
      limit = DEFAULT_LIMIT,
    } = req.query || {};

    const filter = {};

    if (productId && String(productId).trim() && String(productId).trim() !== 'all') {
      const pid = String(productId).trim();
      if (!isValidObjectId(pid)) {
        return res.status(400).json({
          success: false,
          error: 'InvalidIdError',
          message: `Invalid productId filter format: "${pid}".`,
        });
      }
      filter.productId = pid;
    }

    if (type && String(type).trim() && String(type).trim().toLowerCase() !== 'all') {
      const normalizedType = String(type).trim().toUpperCase();
      if (!VALID_TRANSACTION_TYPES.includes(normalizedType)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `Invalid transaction type "${type}". Allowed: ${VALID_TRANSACTION_TYPES.join(', ')}.`,
        });
      }
      filter.transactionType = normalizedType;
    }

    if (reason && String(reason).trim() && String(reason).trim().toLowerCase() !== 'all') {
      filter.reason = { $regex: new RegExp(escapeRegex(String(reason).trim()), 'i') };
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({
            success: false,
            error: 'ValidationError',
            message: 'Invalid startDate parameter.',
          });
        }
        start.setUTCHours(0, 0, 0, 0);
        filter.createdAt.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({
            success: false,
            error: 'ValidationError',
            message: 'Invalid endDate parameter.',
          });
        }
        end.setUTCHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    if (!ensureDbConnected(res)) return;

    const result = await fetchTransactionsPage({ filter, page, limit });

    res.status(200).json({
      success: true,
      count: result.data.length,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/products/:id/transactions
 * Read-only transaction history for a specific product (works even if product is archived).
 */
const getProductTransactions = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT } = req.query || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidIdError',
        message: `Invalid product ID format: "${id}".`,
      });
    }

    if (!ensureDbConnected(res)) return;

    const product = await Product.findById(id).select('name sku category quantity isArchived');
    if (!product) {
      return res.status(404).json({
        success: false,
        error: 'ProductNotFound',
        message: `Product with ID "${id}" was not found.`,
      });
    }

    const result = await fetchTransactionsPage({
      filter: { productId: id },
      page,
      limit,
    });

    res.status(200).json({
      success: true,
      count: result.data.length,
      product: {
        id: String(product._id),
        name: product.name,
        sku: product.sku || null,
        category: product.category,
        quantity: product.quantity,
        isArchived: Boolean(product.isArchived),
      },
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Compute authoritative live inventory summary from active (non-archived) products.
 * Single source of truth reused by both /api/stock/summary and /api/dashboard/*.
 */
const computeActiveInventorySummary = async () => {
  const [summary] = await Product.aggregate([
    { $match: { isArchived: { $ne: true } } },
    {
      $group: {
        _id: null,
        totalProducts: { $sum: 1 },
        totalStockUnits: { $sum: { $ifNull: ['$quantity', 0] } },
        outOfStockCount: {
          $sum: { $cond: [{ $eq: [{ $ifNull: ['$quantity', 0] }, 0] }, 1, 0] },
        },
        lowStockCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $gt: [{ $ifNull: ['$quantity', 0] }, 0] },
                  {
                    $lte: [
                      { $ifNull: ['$quantity', 0] },
                      { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] },
                    ],
                  },
                ],
              },
              1,
              0,
            ],
          },
        },
        inStockCount: {
          $sum: {
            $cond: [
              {
                $gt: [
                  { $ifNull: ['$quantity', 0] },
                  { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] },
                ],
              },
              1,
              0,
            ],
          },
        },
        inventoryCostValue: {
          $sum: {
            $multiply: [
              { $ifNull: ['$quantity', 0] },
              { $ifNull: ['$costPrice', 0] },
            ],
          },
        },
        estimatedSellingValue: {
          $sum: {
            $multiply: [
              { $ifNull: ['$quantity', 0] },
              { $ifNull: ['$sellingPrice', 0] },
            ],
          },
        },
      },
    },
  ]);

  const totalProducts = summary?.totalProducts || 0;
  const totalStockUnits = summary?.totalStockUnits || 0;
  const outOfStockCount = summary?.outOfStockCount || 0;
  const lowStockCount = summary?.lowStockCount || 0;
  const inStockCount =
    summary?.inStockCount !== undefined
      ? summary.inStockCount
      : Math.max(0, totalProducts - lowStockCount - outOfStockCount);
  const inventoryCostValue = Math.round((summary?.inventoryCostValue || 0) * 100) / 100;
  const estimatedSellingValue = Math.round((summary?.estimatedSellingValue || 0) * 100) / 100;
  const potentialGrossMargin = Math.round((estimatedSellingValue - inventoryCostValue) * 100) / 100;
  const potentialGrossMarginPercent =
    estimatedSellingValue > 0
      ? Math.round((potentialGrossMargin / estimatedSellingValue) * 1000) / 10
      : 0;

  return {
    totalProducts,
    totalStockUnits,
    inStockCount,
    lowStockCount,
    outOfStockCount,
    inventoryCostValue,
    estimatedSellingValue,
    potentialGrossMargin,
    potentialGrossMarginPercent,
  };
};

/**
 * GET /api/stock/summary
 * Computes live inventory totals and valuations strictly from active (non-archived) products.
 */
const getStockSummary = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const data = await computeActiveInventorySummary();
    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  adjustStock,
  getTransactions,
  getProductTransactions,
  getStockSummary,
  computeActiveInventorySummary,
  SUGGESTED_REASONS,
  VALID_TRANSACTION_TYPES,
  serializeTransaction,
  serializeProduct,
};
