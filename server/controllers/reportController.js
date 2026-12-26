const mongoose = require('mongoose');
const { Product, Sale, Customer, Expense, StockTransaction, Settings } = require('../models');
const { computeActiveInventorySummary } = require('./stockController');
const { computeCategoryDistribution } = require('./dashboardController');
const { buildExpenseFilter } = require('./expenseController');
const { computeProfitReport } = require('../utils/profit');
const { buildCsv, formatDateSlug } = require('../utils/csv');
const { parseDateRange, formatOffsetForMongo } = require('../utils/dateRange');

const PAYMENT_METHODS = Sale.PAYMENT_METHODS || ['CASH', 'UPI', 'CARD', 'OTHER'];
const VALID_GROUPS = ['day', 'week', 'month'];
const VALID_BEST_SELLER_SORTS = ['quantity', 'revenue'];
const VALID_STOCK_STATUSES = ['in-stock', 'low-stock', 'out-of-stock'];
const VALID_TRANSACTION_TYPES = [
  'OPENING_BALANCE',
  'STOCK_ADDED',
  'STOCK_REMOVED',
  'MANUAL_ADJUSTMENT',
  'SALE',
  'PURCHASE',
];
const VALID_EXPORT_DATASETS = ['sales', 'products', 'inventory', 'transactions', 'customers', 'expenses', 'profit-summary', 'gst-invoices', 'gst-hsn'];
const DEFAULT_LOW_STOCK_THRESHOLD = 5;
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_EXPORT_ROWS = 10000;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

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

const getStoreCurrency = async () => {
  try {
    const settings = await Settings.findOne({ singletonKey: 'default' }).lean();
    return settings?.currency || 'INR';
  } catch {
    return 'INR';
  }
};

const buildProductFilter = (query = {}) => {
  const { search = '', category = '', status = '', includeArchived = 'false' } = query;
  const filter = {};
  const includeArch = String(includeArchived).toLowerCase() === 'true';
  if (!includeArch) {
    filter.isArchived = { $ne: true };
  }

  const trimmedSearch = String(search).trim();
  if (trimmedSearch) {
    const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
    filter.$or = [{ name: rx }, { sku: rx }, { category: rx }];
  }

  const trimmedCategory = String(category).trim();
  if (trimmedCategory && trimmedCategory.toLowerCase() !== 'all') {
    filter.category = trimmedCategory;
  }

  const normalizedStatus = String(status).trim().toLowerCase();
  if (normalizedStatus && normalizedStatus !== 'all') {
    if (!VALID_STOCK_STATUSES.includes(normalizedStatus)) {
      return {
        error: `Invalid stock status filter. Allowed: ${VALID_STOCK_STATUSES.join(', ')}.`,
      };
    }
    if (normalizedStatus === 'out-of-stock') {
      filter.quantity = 0;
    } else if (normalizedStatus === 'low-stock') {
      filter.$and = [
        ...(filter.$and || []),
        { quantity: { $gt: 0 } },
        {
          $expr: {
            $lte: ['$quantity', { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] }],
          },
        },
      ];
    } else if (normalizedStatus === 'in-stock') {
      filter.$and = [
        ...(filter.$and || []),
        {
          $expr: {
            $gt: ['$quantity', { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] }],
          },
        },
      ];
    }
  }

  return { filter, includeArchived: includeArch };
};

const buildSalesFilter = (query = {}, range) => {
  const filter = { status: 'COMPLETED' };
  if (range?.dateFilter) {
    filter.saleDate = range.dateFilter;
  }

  const trimmedSearch = String(query.search || '').trim();
  if (trimmedSearch) {
    const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
    filter.$or = [{ invoiceNumber: rx }, { customerName: rx }, { customerPhone: rx }];
  }

  const normalizedMethod = String(query.paymentMethod || '').trim().toUpperCase();
  if (normalizedMethod && normalizedMethod !== 'ALL') {
    if (!PAYMENT_METHODS.includes(normalizedMethod)) {
      return {
        error: `Invalid payment method filter. Allowed: ${PAYMENT_METHODS.join(', ')}.`,
      };
    }
    filter.paymentMethod = normalizedMethod;
  }

  return { filter };
};

const buildTransactionsFilter = (query = {}, range) => {
  const filter = {};
  if (range?.dateFilter) {
    filter.createdAt = range.dateFilter;
  }

  const productId = String(query.productId || '').trim();
  if (productId && productId.toLowerCase() !== 'all') {
    if (!isValidObjectId(productId)) {
      return { error: 'Invalid productId filter format.' };
    }
    filter.productId = new mongoose.Types.ObjectId(productId);
  }

  const type = String(query.type || '').trim().toUpperCase();
  if (type && type !== 'ALL') {
    if (!VALID_TRANSACTION_TYPES.includes(type)) {
      return {
        error: `Invalid transaction type filter. Allowed: ${VALID_TRANSACTION_TYPES.join(', ')}.`,
      };
    }
    filter.transactionType = type;
  }

  const trimmedSearch = String(query.search || '').trim();
  if (trimmedSearch) {
    const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
    filter.$or = [{ invoiceNumber: rx }, { purchaseNumber: rx }, { reason: rx }, { note: rx }];
  }

  return { filter };
};

const resolveProductSort = (sortParam) => {
  switch (String(sortParam || 'name_asc')) {
    case 'name_desc':
      return { name: -1 };
    case 'quantity_asc':
      return { quantity: 1, name: 1 };
    case 'quantity_desc':
      return { quantity: -1, name: 1 };
    case 'value_desc':
      return { sellingPrice: -1, name: 1 };
    case 'createdAt_desc':
      return { createdAt: -1 };
    case 'name_asc':
    default:
      return { name: 1 };
  }
};

const computeStockStatus = (qty, threshold) => {
  const q = Number(qty || 0);
  const t = Number(threshold ?? DEFAULT_LOW_STOCK_THRESHOLD);
  if (q <= 0) return 'out-of-stock';
  if (q <= t) return 'low-stock';
  return 'in-stock';
};

/**
 * GET /api/reports/sales
 * Custom date-range sales report with day/week/month time series & payment-method breakdown.
 */
const getSalesReport = async (req, res, next) => {
  try {
    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    const groupBy = String(req.query.groupBy || 'day').trim().toLowerCase();
    if (!VALID_GROUPS.includes(groupBy)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `groupBy must be one of: ${VALID_GROUPS.join(', ')}.`,
      });
    }

    const built = buildSalesFilter(req.query, range);
    if (built.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: built.error,
      });
    }

    if (!ensureDbConnected(res)) return;

    const dateFormat =
      groupBy === 'month' ? '%Y-%m' : groupBy === 'week' ? '%G-W%V' : '%Y-%m-%d';

    const [summaryRows, seriesRows, paymentRows, currency] = await Promise.all([
      Sale.aggregate([
        { $match: built.filter },
        {
          $group: {
            _id: null,
            grossRevenue: { $sum: { $ifNull: ['$total', 0] } },
            subtotal: { $sum: { $ifNull: ['$subtotal', 0] } },
            totalDiscount: { $sum: { $ifNull: ['$discount', 0] } },
            salesCount: { $sum: 1 },
            unitsSold: {
              $sum: {
                $reduce: {
                  input: { $ifNull: ['$items', []] },
                  initialValue: 0,
                  in: { $add: ['$$value', { $ifNull: ['$$this.quantity', 0] }] },
                },
              },
            },
          },
        },
      ]),
      Sale.aggregate([
        { $match: built.filter },
        {
          $group: {
            _id: {
              $dateToString: {
                format: dateFormat,
                date: '$saleDate',
                timezone: range.mongoTimezone,
              },
            },
            revenue: { $sum: { $ifNull: ['$total', 0] } },
            discount: { $sum: { $ifNull: ['$discount', 0] } },
            salesCount: { $sum: 1 },
            unitsSold: {
              $sum: {
                $reduce: {
                  input: { $ifNull: ['$items', []] },
                  initialValue: 0,
                  in: { $add: ['$$value', { $ifNull: ['$$this.quantity', 0] }] },
                },
              },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Sale.aggregate([
        { $match: built.filter },
        {
          $group: {
            _id: '$paymentMethod',
            total: { $sum: { $ifNull: ['$total', 0] } },
            salesCount: { $sum: 1 },
          },
        },
      ]),
      getStoreCurrency(),
    ]);

    const s = summaryRows[0] || {};
    const grossRevenue = roundMoney(s.grossRevenue || 0);
    const salesCount = s.salesCount || 0;
    const unitsSold = s.unitsSold || 0;

    const paymentMap = new Map(paymentRows.map((row) => [row._id, row]));
    const paymentBreakdown = PAYMENT_METHODS.map((method) => {
      const row = paymentMap.get(method) || {};
      const total = roundMoney(row.total || 0);
      const count = row.salesCount || 0;
      const sharePct = grossRevenue > 0 ? Math.round((total / grossRevenue) * 1000) / 10 : 0;
      return { paymentMethod: method, total, salesCount: count, sharePct };
    });

    const timeSeries = seriesRows.map((row) => ({
      period: row._id,
      revenue: roundMoney(row.revenue || 0),
      discount: roundMoney(row.discount || 0),
      salesCount: row.salesCount || 0,
      unitsSold: row.unitsSold || 0,
    }));

    return res.status(200).json({
      success: true,
      data: {
        currency,
        timezone: range.mongoTimezone,
        groupBy,
        range: {
          startDate: range.startDate,
          endDate: range.endDate,
        },
        summary: {
          grossRevenue,
          subtotal: roundMoney(s.subtotal || 0),
          totalDiscount: roundMoney(s.totalDiscount || 0),
          salesCount,
          unitsSold,
          averageOrderValue: salesCount > 0 ? roundMoney(grossRevenue / salesCount) : 0,
        },
        timeSeries,
        paymentBreakdown,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/reports/best-sellers
 * Historical best-selling products aggregated directly from Sale.items snapshots.
 */
const getBestSellersReport = async (req, res, next) => {
  try {
    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    const sortBy = String(req.query.sortBy || 'quantity').trim().toLowerCase();
    if (!VALID_BEST_SELLER_SORTS.includes(sortBy)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `sortBy must be one of: ${VALID_BEST_SELLER_SORTS.join(', ')}.`,
      });
    }

    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit || '15', 10) || 15));
    const built = buildSalesFilter(req.query, range);
    if (built.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: built.error,
      });
    }

    if (!ensureDbConnected(res)) return;

    const sortStage =
      sortBy === 'revenue'
        ? { revenue: -1, unitsSold: -1, name: 1 }
        : { unitsSold: -1, revenue: -1, name: 1 };

    const [rows, totalRows, currency] = await Promise.all([
      Sale.aggregate([
        { $match: built.filter },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.productId',
            name: { $last: '$items.name' },
            sku: { $last: '$items.sku' },
            category: { $last: '$items.category' },
            unitsSold: { $sum: { $ifNull: ['$items.quantity', 0] } },
            revenue: { $sum: { $ifNull: ['$items.lineTotal', 0] } },
            ordersCount: { $addToSet: '$_id' },
          },
        },
        {
          $project: {
            _id: 1,
            name: 1,
            sku: 1,
            category: 1,
            unitsSold: 1,
            revenue: 1,
            ordersCount: { $size: '$ordersCount' },
          },
        },
        { $sort: sortStage },
        { $limit: limit },
        {
          // Attach current archived flag ONLY — preserve historical snapshot name/SKU/category/revenue
          $lookup: {
            from: 'products',
            localField: '_id',
            foreignField: '_id',
            as: 'currentProduct',
          },
        },
        {
          $addFields: {
            isArchived: {
              $ifNull: [{ $arrayElemAt: ['$currentProduct.isArchived', 0] }, false],
            },
            productDeleted: {
              $eq: [{ $size: '$currentProduct' }, 0],
            },
          },
        },
        { $project: { currentProduct: 0 } },
      ]),
      Sale.aggregate([
        { $match: built.filter },
        { $unwind: '$items' },
        {
          $group: {
            _id: null,
            totalLineRevenue: { $sum: { $ifNull: ['$items.lineTotal', 0] } },
            totalUnitsSold: { $sum: { $ifNull: ['$items.quantity', 0] } },
          },
        },
      ]),
      getStoreCurrency(),
    ]);

    const totals = totalRows[0] || {};
    const totalLineRevenue = roundMoney(totals.totalLineRevenue || 0);
    const totalUnitsSold = totals.totalUnitsSold || 0;

    const items = rows.map((row, idx) => {
      const revenue = roundMoney(row.revenue || 0);
      const unitsSold = row.unitsSold || 0;
      return {
        rank: idx + 1,
        productId: String(row._id),
        name: row.name || 'Unknown product',
        sku: row.sku || null,
        category: row.category || '',
        unitsSold,
        ordersCount: row.ordersCount || 0,
        revenue,
        revenueSharePct: totalLineRevenue > 0 ? Math.round((revenue / totalLineRevenue) * 1000) / 10 : 0,
        isArchived: Boolean(row.isArchived),
        productDeleted: Boolean(row.productDeleted),
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        currency,
        sortBy,
        range: {
          startDate: range.startDate,
          endDate: range.endDate,
        },
        totals: {
          totalLineRevenue,
          totalUnitsSold,
        },
        items,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/reports/inventory
 * Live inventory valuation & stock status report.
 * Active inventory valuation is ALWAYS separated from archived inventory totals.
 */
const getInventoryReport = async (req, res, next) => {
  try {
    const built = buildProductFilter(req.query);
    if (built.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: built.error,
      });
    }

    if (!ensureDbConnected(res)) return;

    const page = Math.max(1, parseInt(req.query.page || DEFAULT_PAGE, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit || DEFAULT_LIMIT, 10) || DEFAULT_LIMIT));
    const skip = (page - 1) * limit;
    const sort = resolveProductSort(req.query.sort);

    const [activeSummary, archivedAgg, totalMatching, docs, currency] = await Promise.all([
      computeActiveInventorySummary(),
      Product.aggregate([
        { $match: { isArchived: true } },
        {
          $group: {
            _id: null,
            archivedProductCount: { $sum: 1 },
            archivedStockUnits: { $sum: { $ifNull: ['$quantity', 0] } },
            archivedCostValue: {
              $sum: {
                $multiply: [
                  { $ifNull: ['$quantity', 0] },
                  { $ifNull: ['$costPrice', 0] },
                ],
              },
            },
          },
        },
      ]),
      Product.countDocuments(built.filter),
      Product.find(built.filter).sort(sort).skip(skip).limit(limit),
      getStoreCurrency(),
    ]);

    const categoryDistribution = await computeCategoryDistribution(activeSummary.totalStockUnits);
    const archRow = archivedAgg[0] || {};
    const archivedSummary = {
      archivedProductCount: archRow.archivedProductCount || 0,
      archivedStockUnits: archRow.archivedStockUnits || 0,
      archivedCostValue: roundMoney(archRow.archivedCostValue || 0),
    };

    const items = docs.map((doc) => {
      const qty = Number(doc.quantity || 0);
      const costPrice = roundMoney(doc.costPrice || 0);
      const sellingPrice = roundMoney(doc.sellingPrice || 0);
      const threshold = Number(doc.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD);
      return {
        id: String(doc._id),
        name: doc.name,
        sku: doc.sku || null,
        category: doc.category,
        quantity: qty,
        lowStockThreshold: threshold,
        costPrice,
        sellingPrice,
        inventoryCostValue: roundMoney(qty * costPrice),
        estimatedSellingValue: roundMoney(qty * sellingPrice),
        potentialGrossMargin: roundMoney(qty * (sellingPrice - costPrice)),
        stockStatus: computeStockStatus(qty, threshold),
        isArchived: Boolean(doc.isArchived),
      };
    });

    const totalPages = Math.max(1, Math.ceil(totalMatching / limit));

    return res.status(200).json({
      success: true,
      data: {
        currency,
        activeSummary,
        archivedSummary,
        categoryDistribution,
        items,
      },
      pagination: {
        total: totalMatching,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/reports/stock-movements
 * Date-ranged movement summary grouped by transactionType + paginated movement rows.
 */
const getStockMovementsReport = async (req, res, next) => {
  try {
    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    const built = buildTransactionsFilter(req.query, range);
    if (built.error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: built.error,
      });
    }

    if (!ensureDbConnected(res)) return;

    const page = Math.max(1, parseInt(req.query.page || DEFAULT_PAGE, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit || DEFAULT_LIMIT, 10) || DEFAULT_LIMIT));
    const skip = (page - 1) * limit;

    // Breakdown uses date + productId + search scope (independent of single-type filter)
    const breakdownMatch = { ...built.filter };
    delete breakdownMatch.transactionType;

    const [breakdownRows, totalMatching, docs, currency] = await Promise.all([
      StockTransaction.aggregate([
        { $match: breakdownMatch },
        {
          $group: {
            _id: '$transactionType',
            count: { $sum: 1 },
            unitsAdded: {
              $sum: {
                $cond: [{ $gt: ['$changeAmount', 0] }, '$changeAmount', 0],
              },
            },
            unitsRemoved: {
              $sum: {
                $cond: [{ $lt: ['$changeAmount', 0] }, { $abs: '$changeAmount' }, 0],
              },
            },
          },
        },
      ]),
      StockTransaction.countDocuments(built.filter),
      StockTransaction.find(built.filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate('productId', 'name sku category isArchived')
        .populate('performedBy', 'username email'),
      getStoreCurrency(),
    ]);

    const rowMap = new Map(breakdownRows.map((row) => [row._id, row]));
    const byType = VALID_TRANSACTION_TYPES.map((type) => {
      const r = rowMap.get(type) || {};
      return {
        transactionType: type,
        count: r.count || 0,
        unitsAdded: r.unitsAdded || 0,
        unitsRemoved: r.unitsRemoved || 0,
      };
    });

    const totals = byType.reduce(
      (acc, r) => ({
        transactionCount: acc.transactionCount + r.count,
        totalUnitsAdded: acc.totalUnitsAdded + r.unitsAdded,
        totalUnitsRemoved: acc.totalUnitsRemoved + r.unitsRemoved,
      }),
      { transactionCount: 0, totalUnitsAdded: 0, totalUnitsRemoved: 0 }
    );

    const items = docs.map((tx) => ({
      id: String(tx._id),
      createdAt: tx.createdAt,
      transactionType: tx.transactionType,
      productName: tx.productId?.name || 'Unknown product',
      productSku: tx.productId?.sku || null,
      productIsArchived: Boolean(tx.productId?.isArchived),
      previousQuantity: tx.previousQuantity,
      changeAmount: tx.changeAmount,
      newQuantity: tx.newQuantity,
      reason: tx.reason || '',
      note: tx.note || '',
      invoiceNumber: tx.invoiceNumber || null,
      purchaseNumber: tx.purchaseNumber || null,
      performedBy: tx.performedBy?.username || tx.performedBy?.email || '',
    }));

    const totalPages = Math.max(1, Math.ceil(totalMatching / limit));

    return res.status(200).json({
      success: true,
      data: {
        currency,
        range: {
          startDate: range.startDate,
          endDate: range.endDate,
        },
        totals,
        byType,
        items,
      },
      pagination: {
        total: totalMatching,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/reports/export/:dataset
 * Authenticated CSV export respecting the exact same filters & date ranges as report screens.
 * Enforces explicit MAX_EXPORT_ROWS cap — never silently truncates records.
 */
const exportCsvReport = async (req, res, next) => {
  try {
    const dataset = String(req.params.dataset || '').trim().toLowerCase();
    if (!VALID_EXPORT_DATASETS.includes(dataset)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidExportDataset',
        message: `Dataset must be one of: ${VALID_EXPORT_DATASETS.join(', ')}.`,
      });
    }

    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    if (!ensureDbConnected(res)) return;

    const currency = await getStoreCurrency();
    let columns = [];
    let rows = [];

    const checkRowLimit = (count) => {
      if (count > MAX_EXPORT_ROWS) {
        res.status(413).json({
          success: false,
          error: 'ExportLimitExceeded',
          message: `Export contains ${count} rows, which exceeds the maximum limit of ${MAX_EXPORT_ROWS}. Please narrow your date range or filters.`,
          rowCount: count,
          maxRows: MAX_EXPORT_ROWS,
        });
        return false;
      }
      return true;
    };

    if (dataset === 'sales') {
      const built = buildSalesFilter(req.query, range);
      if (built.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: built.error });
      }
      const total = await Sale.countDocuments(built.filter);
      if (!checkRowLimit(total)) return;

      const docs = await Sale.find(built.filter)
        .sort({ saleDate: -1, createdAt: -1 })
        .populate('createdBy', 'username email');

      columns = [
        { header: 'Invoice Number', key: 'invoiceNumber' },
        { header: 'Sale Date (ISO)', key: 'saleDate' },
        { header: 'Customer Name', key: 'customerName' },
        { header: 'Customer Phone', key: 'customerPhone' },
        { header: 'Total Units', key: 'totalUnits' },
        { header: 'Line Items', key: 'lineItems' },
        { header: 'Currency', key: 'currency' },
        { header: 'Subtotal', key: 'subtotal' },
        { header: 'Discount', key: 'discount' },
        { header: 'Grand Total', key: 'total' },
        { header: 'Payment Method', key: 'paymentMethod' },
        { header: 'Status', key: 'status' },
        { header: 'Recorded By', key: 'recordedBy' },
        { header: 'Note', key: 'note' },
      ];
      rows = docs.map((s) => ({
        invoiceNumber: s.invoiceNumber,
        saleDate: s.saleDate || s.createdAt,
        customerName: s.customerName || 'Walk-in Customer',
        customerPhone: s.customerPhone || '',
        totalUnits: (s.items || []).reduce((acc, i) => acc + Number(i.quantity || 0), 0),
        lineItems: (s.items || []).length,
        currency,
        subtotal: roundMoney(s.subtotal),
        discount: roundMoney(s.discount || 0),
        total: roundMoney(s.total),
        paymentMethod: s.paymentMethod,
        status: s.paymentStatus || 'PAID',
        recordedBy: s.createdBy?.username || s.createdBy?.email || '',
        note: s.note || '',
      }));
    } else if (dataset === 'products' || dataset === 'inventory') {
      const built = buildProductFilter(req.query);
      if (built.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: built.error });
      }
      const total = await Product.countDocuments(built.filter);
      if (!checkRowLimit(total)) return;

      const docs = await Product.find(built.filter).sort(resolveProductSort(req.query.sort));

      const formatCsvBarcode = (val) => {
        if (!val) return '';
        // Preserve the exact barcode identifier verbatim (never prepend apostrophe;
        // formula-injection protection is handled by csv.js for untrusted prefixes).
        return String(val).trim();
      };

      if (dataset === 'products') {
        columns = [
          { header: 'Product Name', key: 'name' },
          { header: 'SKU', key: 'sku' },
          { header: 'Barcode', key: 'barcode' },
          { header: 'Barcode Format', key: 'barcodeFormat' },
          { header: 'Category', key: 'category' },
          { header: 'Currency', key: 'currency' },
          { header: 'Cost Price', key: 'costPrice' },
          { header: 'Selling Price', key: 'sellingPrice' },
          { header: 'Quantity', key: 'quantity' },
          { header: 'Low Stock Threshold', key: 'lowStockThreshold' },
          { header: 'Stock Status', key: 'stockStatus' },
          { header: 'Archived', key: 'isArchived' },
          { header: 'Description', key: 'description' },
        ];
        rows = docs.map((p) => ({
          name: p.name,
          sku: p.sku || '',
          barcode: formatCsvBarcode(p.barcode),
          barcodeFormat: p.barcodeFormat || '',
          category: p.category,
          currency,
          costPrice: roundMoney(p.costPrice),
          sellingPrice: roundMoney(p.sellingPrice),
          quantity: Number(p.quantity || 0),
          lowStockThreshold: Number(p.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD),
          stockStatus: computeStockStatus(p.quantity, p.lowStockThreshold),
          isArchived: p.isArchived ? 'Yes' : 'No',
          description: p.description || '',
        }));
      } else {
        columns = [
          { header: 'Product Name', key: 'name' },
          { header: 'SKU', key: 'sku' },
          { header: 'Barcode', key: 'barcode' },
          { header: 'Barcode Format', key: 'barcodeFormat' },
          { header: 'Category', key: 'category' },
          { header: 'Status', key: 'stockStatus' },
          { header: 'Archived', key: 'isArchived' },
          { header: 'Quantity', key: 'quantity' },
          { header: 'Low Stock Threshold', key: 'lowStockThreshold' },
          { header: 'Currency', key: 'currency' },
          { header: 'Unit Cost', key: 'costPrice' },
          { header: 'Unit Selling Price', key: 'sellingPrice' },
          { header: 'Inventory Cost Value', key: 'inventoryCostValue' },
          { header: 'Estimated Selling Value', key: 'estimatedSellingValue' },
          { header: 'Potential Gross Margin', key: 'potentialGrossMargin' },
        ];
        rows = docs.map((p) => {
          const qty = Number(p.quantity || 0);
          const cost = roundMoney(p.costPrice);
          const sell = roundMoney(p.sellingPrice);
          return {
            name: p.name,
            sku: p.sku || '',
            barcode: formatCsvBarcode(p.barcode),
            barcodeFormat: p.barcodeFormat || '',
            category: p.category,
            stockStatus: computeStockStatus(qty, p.lowStockThreshold),
            isArchived: p.isArchived ? 'Yes' : 'No',
            quantity: qty,
            lowStockThreshold: Number(p.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD),
            currency,
            costPrice: cost,
            sellingPrice: sell,
            inventoryCostValue: roundMoney(qty * cost),
            estimatedSellingValue: roundMoney(qty * sell),
            potentialGrossMargin: roundMoney(qty * (sell - cost)),
          };
        });
      }
    } else if (dataset === 'transactions') {
      const built = buildTransactionsFilter(req.query, range);
      if (built.error) {
        return res.status(400).json({ success: false, error: 'ValidationError', message: built.error });
      }
      const total = await StockTransaction.countDocuments(built.filter);
      if (!checkRowLimit(total)) return;

      const docs = await StockTransaction.find(built.filter)
        .sort({ createdAt: -1, _id: -1 })
        .populate('productId', 'name sku category isArchived')
        .populate('performedBy', 'username email');

      columns = [
        { header: 'Date (ISO)', key: 'createdAt' },
        { header: 'Product Name', key: 'productName' },
        { header: 'SKU', key: 'productSku' },
        { header: 'Product Archived', key: 'productIsArchived' },
        { header: 'Transaction Type', key: 'transactionType' },
        { header: 'Previous Quantity', key: 'previousQuantity' },
        { header: 'Change Amount', key: 'changeAmount' },
        { header: 'New Quantity', key: 'newQuantity' },
        { header: 'Invoice Number', key: 'invoiceNumber' },
        { header: 'Reason', key: 'reason' },
        { header: 'Note', key: 'note' },
        { header: 'Performed By', key: 'performedBy' },
      ];
      rows = docs.map((tx) => ({
        createdAt: tx.createdAt,
        productName: tx.productId?.name || 'Unknown product',
        productSku: tx.productId?.sku || '',
        productIsArchived: tx.productId?.isArchived ? 'Yes' : 'No',
        transactionType: tx.transactionType,
        previousQuantity: Number(tx.previousQuantity || 0),
        changeAmount: Number(tx.changeAmount || 0),
        newQuantity: Number(tx.newQuantity || 0),
        invoiceNumber: tx.invoiceNumber || '',
        reason: tx.reason || '',
        note: tx.note || '',
        performedBy: tx.performedBy?.username || tx.performedBy?.email || '',
      }));
    } else if (dataset === 'customers') {
      const search = String(req.query.search || '').trim();
      const sort = req.query.sort === 'orders_desc' ? 'orders_desc' : 'spend_desc';
      const { rows: customerRows } = await buildCustomerReportRows({
        range,
        search,
        sort,
      });
      if (!checkRowLimit(customerRows.length)) return;

      columns = [
        { header: 'Customer Name', key: 'name' },
        { header: 'Phone', key: 'phone' },
        { header: 'Email', key: 'email' },
        { header: 'Archived', key: 'isArchived' },
        { header: 'Orders', key: 'orderCount' },
        { header: 'Units Purchased', key: 'unitsPurchased' },
        { header: 'Currency', key: 'currency' },
        { header: 'Total Spending', key: 'totalSpending' },
        { header: 'Average Order Value', key: 'averageOrderValue' },
        { header: 'Last Purchase Date (ISO)', key: 'lastPurchaseDate' },
        { header: 'Snapshot Name (Latest Sale)', key: 'snapshotName' },
      ];
      rows = customerRows.map((c) => ({
        name: c.name,
        phone: c.phone || '',
        email: c.email || '',
        isArchived: c.isArchived ? 'Yes' : 'No',
        orderCount: Number(c.orderCount || 0),
        unitsPurchased: Number(c.unitsPurchased || 0),
        currency,
        totalSpending: roundMoney(c.totalSpending),
        averageOrderValue: roundMoney(c.averageOrderValue),
        lastPurchaseDate: c.lastPurchaseDate || '',
        snapshotName: c.snapshotName || '',
      }));
    } else if (dataset === 'expenses') {
      const built = buildExpenseFilter(req.query);
      if (built.error) {
        return res.status(400).json({
          success: false,
          error: built.errorType || 'ValidationError',
          message: built.error,
        });
      }
      const total = await Expense.countDocuments(built.filter);
      if (!checkRowLimit(total)) return;

      const docs = await Expense.find(built.filter)
        .sort({ expenseDate: -1, createdAt: -1 })
        .populate('createdBy', 'username email')
        .populate('updatedBy', 'username email');

      columns = [
        { header: 'Title', key: 'title' },
        { header: 'Category', key: 'category' },
        { header: 'Expense Date (ISO)', key: 'expenseDate' },
        { header: 'Currency', key: 'currency' },
        { header: 'Amount', key: 'amount' },
        { header: 'Payment Method', key: 'paymentMethod' },
        { header: 'Reference Number', key: 'referenceNumber' },
        { header: 'Description', key: 'description' },
        { header: 'Notes', key: 'notes' },
        { header: 'Archived', key: 'isArchived' },
        { header: 'Edit Count', key: 'editCount' },
        { header: 'Recorded By', key: 'createdBy' },
      ];
      rows = docs.map((exp) => ({
        title: exp.title,
        category: exp.category,
        expenseDate: exp.expenseDate,
        currency: exp.currency || 'INR',
        amount: roundMoney(exp.amount),
        paymentMethod: exp.paymentMethod,
        referenceNumber: exp.referenceNumber || '',
        description: exp.description || '',
        notes: exp.notes || '',
        isArchived: exp.isArchived ? 'Yes' : 'No',
        editCount: Array.isArray(exp.editHistory) ? exp.editHistory.length : 0,
        createdBy: exp.createdBy?.username || exp.createdBy?.email || '',
      }));
    } else if (dataset === 'profit-summary') {
      const groupBy = String(req.query.groupBy || 'month').trim().toLowerCase();
      if (!VALID_GROUPS.includes(groupBy)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `groupBy must be one of: ${VALID_GROUPS.join(', ')}.`,
        });
      }

      const profit = await computeProfitReport({ range, groupBy });
      if (!checkRowLimit(profit.timeSeries.length)) return;

      // Never export a misleading combined profit number when currencies are mixed or sales are unclassified
      if (!profit.combinedProfitSafe) {
        const reasonToken =
          profit.hasUnclassifiedSales && profit.hasMixedCurrencies
            ? 'UNSPECIFIED_AND_MIXED_CURRENCIES_NOT_COMBINED'
            : profit.hasUnclassifiedSales
            ? 'UNSPECIFIED_SALES_NOT_COMBINED'
            : 'MIXED_CURRENCIES_NOT_COMBINED';

        columns = [
          { header: 'Period', key: 'period' },
          { header: 'Active Store Currency', key: 'salesCurrency' },
          { header: 'Classified Sales Count', key: 'salesCount' },
          { header: 'Classified Revenue', key: 'revenue' },
          { header: 'Classified COGS', key: 'cogs' },
          { header: 'Classified Gross Profit', key: 'grossProfit' },
          { header: 'Sales By Currency', key: 'salesByCurrency' },
          { header: 'Unclassified Sales Count', key: 'unclassifiedSalesCount' },
          { header: 'Unclassified Sales Revenue', key: 'unclassifiedRevenue' },
          { header: 'Expenses By Currency', key: 'expensesByCurrency' },
          { header: 'Net Operating Profit (before tax)', key: 'netOperatingProfit' },
        ];
        rows = profit.timeSeries.map((p) => ({
          period: p.period,
          salesCurrency: profit.salesCurrencyBasis,
          salesCount: p.salesCount,
          revenue: roundMoney(p.revenue),
          cogs: roundMoney(p.cogs),
          grossProfit: roundMoney(p.grossProfit),
          salesByCurrency: Object.entries(p.salesByCurrency || {})
            .map(([code, g]) => `${code} ${roundMoney(g.revenue)}`)
            .join(' | ') || '0',
          unclassifiedSalesCount: p.unclassifiedSalesCount || 0,
          unclassifiedRevenue: roundMoney(p.unclassifiedRevenue || 0),
          expensesByCurrency: Object.entries(p.expensesByCurrency || {})
            .map(([code, amt]) => `${code} ${roundMoney(amt)}`)
            .join(' | ') || '0',
          netOperatingProfit: reasonToken,
        }));
      } else {
        columns = [
          { header: 'Period', key: 'period' },
          { header: 'Currency', key: 'currency' },
          { header: 'Sales Count', key: 'salesCount' },
          { header: 'Subtotal', key: 'subtotal' },
          { header: 'Discounts', key: 'discounts' },
          { header: 'Revenue (Net of Discounts)', key: 'revenue' },
          { header: 'COGS (Historical Snapshot)', key: 'cogs' },
          { header: 'Gross Profit', key: 'grossProfit' },
          { header: 'Gross Margin %', key: 'grossMarginPct' },
          { header: 'Operating Expenses', key: 'operatingExpenses' },
          { header: 'Net Operating Profit (before tax)', key: 'netOperatingProfit' },
          { header: 'Net Profit Margin %', key: 'netMarginPct' },
        ];
        rows = profit.timeSeries.map((p) => ({
          period: p.period,
          currency: profit.salesCurrencyBasis,
          salesCount: p.salesCount,
          subtotal: roundMoney(p.subtotal),
          discounts: roundMoney(p.discounts),
          revenue: roundMoney(p.revenue),
          cogs: roundMoney(p.cogs),
          grossProfit: roundMoney(p.grossProfit),
          grossMarginPct: p.grossMarginPct,
          operatingExpenses: roundMoney(p.operatingExpenses || 0),
          netOperatingProfit: roundMoney(p.netOperatingProfit || 0),
          netMarginPct: p.netMarginPct,
        }));
      }
    } else if (dataset === 'gst-invoices') {
      const gstFilter = { status: 'COMPLETED', 'taxSnapshot.gstApplied': true };
      if (range?.dateFilter) gstFilter.saleDate = range.dateFilter;
      const total = await Sale.countDocuments(gstFilter);
      if (!checkRowLimit(total)) return;

      const docs = await Sale.find(gstFilter).sort({ saleDate: -1, createdAt: -1 });
      columns = [
        { header: 'Invoice Number', key: 'invoiceNumber' },
        { header: 'Date (ISO)', key: 'saleDate' },
        { header: 'Currency', key: 'currency' },
        { header: 'Customer Name', key: 'customerName' },
        { header: 'Customer GSTIN', key: 'customerGstin' },
        { header: 'Place of Supply Code', key: 'posCode' },
        { header: 'Place of Supply State', key: 'posName' },
        { header: 'Supply Type', key: 'supplyType' },
        { header: 'Taxable Value', key: 'totalTaxableValue' },
        { header: 'CGST', key: 'totalCgst' },
        { header: 'SGST', key: 'totalSgst' },
        { header: 'IGST', key: 'totalIgst' },
        { header: 'Total Tax', key: 'totalTax' },
        { header: 'Grand Total', key: 'grandTotal' },
      ];
      rows = docs.map((s) => ({
        invoiceNumber: s.invoiceNumber,
        saleDate: s.saleDate || s.createdAt,
        currency: s.currency || 'UNSPECIFIED',
        customerName: s.customerSnapshot?.name || s.customerName || 'Walk-in Customer',
        customerGstin: s.taxSnapshot?.customerGstin || '',
        posCode: s.taxSnapshot?.placeOfSupplyStateCode || '',
        posName: s.taxSnapshot?.placeOfSupplyStateName || '',
        supplyType: s.taxSnapshot?.supplyType || '',
        totalTaxableValue: roundMoney(s.taxSnapshot?.totalTaxableValue || 0),
        totalCgst: roundMoney(s.taxSnapshot?.totalCgst || 0),
        totalSgst: roundMoney(s.taxSnapshot?.totalSgst || 0),
        totalIgst: roundMoney(s.taxSnapshot?.totalIgst || 0),
        totalTax: roundMoney(s.taxSnapshot?.totalTax || 0),
        grandTotal: roundMoney(s.taxSnapshot?.grandTotal ?? s.total),
      }));
    } else if (dataset === 'gst-hsn') {
      const hsnData = await buildGstReportData({ range });
      if (!checkRowLimit(hsnData.hsnSummary.length)) return;

      columns = [
        { header: 'Currency', key: 'currency' },
        { header: 'HSN/SAC Code', key: 'hsnSacCode' },
        { header: 'Classification', key: 'taxClassification' },
        { header: 'GST Rate %', key: 'gstRate' },
        { header: 'Units Sold', key: 'unitsSold' },
        { header: 'Taxable Value', key: 'taxableValue' },
        { header: 'CGST', key: 'cgstAmount' },
        { header: 'SGST', key: 'sgstAmount' },
        { header: 'IGST', key: 'igstAmount' },
        { header: 'Total Tax', key: 'totalTax' },
      ];
      rows = hsnData.hsnSummary.map((r) => ({
        currency: r.currency,
        hsnSacCode: r.hsnSacCode || 'UNASSIGNED',
        taxClassification: r.taxClassification,
        gstRate: r.gstRate ?? 0,
        unitsSold: r.unitsSold,
        taxableValue: roundMoney(r.taxableValue),
        cgstAmount: roundMoney(r.cgstAmount),
        sgstAmount: roundMoney(r.sgstAmount),
        igstAmount: roundMoney(r.igstAmount),
        totalTax: roundMoney(r.totalTax),
      }));
    }

    const csv = buildCsv(columns, rows);
    const filename = `stockroom-${dataset}-${formatDateSlug()}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

const buildCustomerReportRows = async ({ range, search = '', sort = 'spend_desc' }) => {
  const match = {
    status: 'COMPLETED',
    customerId: { $type: 'objectId' },
  };
  if (range?.dateFilter) {
    match.saleDate = range.dateFilter;
  }

  const aggRows = await Sale.aggregate([
    { $match: match },
    { $sort: { saleDate: -1, createdAt: -1 } },
    {
      $group: {
        _id: '$customerId',
        orderCount: { $sum: 1 },
        unitsPurchased: {
          $sum: {
            $reduce: {
              input: { $ifNull: ['$items', []] },
              initialValue: 0,
              in: { $add: ['$$value', { $ifNull: ['$$this.quantity', 0] }] },
            },
          },
        },
        totalSpending: { $sum: { $ifNull: ['$total', 0] } },
        lastPurchaseDate: { $max: '$saleDate' },
        snapshotName: { $first: { $ifNull: ['$customerSnapshot.name', '$customerName'] } },
        snapshotPhone: { $first: { $ifNull: ['$customerSnapshot.phone', '$customerPhone'] } },
      },
    },
    {
      $lookup: {
        from: Customer.collection.name,
        localField: '_id',
        foreignField: '_id',
        as: 'customerDoc',
      },
    },
    {
      $addFields: {
        _customer: { $arrayElemAt: ['$customerDoc', 0] },
      },
    },
    {
      $project: {
        _id: 1,
        orderCount: 1,
        unitsPurchased: 1,
        totalSpending: 1,
        lastPurchaseDate: 1,
        snapshotName: 1,
        snapshotPhone: 1,
        name: { $ifNull: ['$_customer.name', '$snapshotName'] },
        phone: { $ifNull: ['$_customer.phone', '$snapshotPhone'] },
        email: { $ifNull: ['$_customer.email', ''] },
        isArchived: { $ifNull: ['$_customer.isArchived', false] },
      },
    },
  ]);

  let normalized = (aggRows || []).map((row) => {
    const orderCount = Number(row.orderCount || 0);
    const totalSpending = roundMoney(row.totalSpending || 0);
    return {
      customerId: String(row._id),
      name: row.name || row.snapshotName || 'Unknown Customer',
      phone: row.phone || row.snapshotPhone || '',
      email: row.email || '',
      isArchived: Boolean(row.isArchived),
      snapshotName: row.snapshotName || '',
      orderCount,
      unitsPurchased: Number(row.unitsPurchased || 0),
      totalSpending,
      averageOrderValue: orderCount > 0 ? roundMoney(totalSpending / orderCount) : 0,
      lastPurchaseDate: row.lastPurchaseDate || null,
    };
  });

  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    normalized = normalized.filter(
      (r) => rx.test(r.name) || rx.test(r.phone) || rx.test(r.email) || rx.test(r.snapshotName)
    );
  }

  normalized.sort((a, b) => {
    if (sort === 'orders_desc') {
      if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
      return b.totalSpending - a.totalSpending;
    }
    if (b.totalSpending !== a.totalSpending) return b.totalSpending - a.totalSpending;
    return b.orderCount - a.orderCount;
  });

  return { rows: normalized };
};

/**
 * GET /api/reports/customers
 * Date-range customer analytics (gross completed sales revenue only — separate from inventory/purchases).
 */
const getCustomersReport = async (req, res, next) => {
  try {
    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    const sort = req.query.sort === 'orders_desc' ? 'orders_desc' : 'spend_desc';
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || DEFAULT_LIMIT));

    if (!ensureDbConnected(res)) return;

    const saleMatch = { status: 'COMPLETED' };
    if (range.dateFilter) {
      saleMatch.saleDate = range.dateFilter;
    }

    const newCustomerFilter = range.dateFilter ? { createdAt: range.dateFilter } : {};

    const [splitAgg, newCustomersCount, { rows: allCustomerRows }, currency] = await Promise.all([
      Sale.aggregate([
        { $match: saleMatch },
        {
          $group: {
            _id: {
              $cond: [
                { $eq: [{ $type: '$customerId' }, 'objectId'] },
                'registered',
                'walk_in',
              ],
            },
            salesCount: { $sum: 1 },
            salesTotal: { $sum: { $ifNull: ['$total', 0] } },
          },
        },
      ]),
      Customer.countDocuments(newCustomerFilter),
      buildCustomerReportRows({ range, search, sort }),
      getStoreCurrency(),
    ]);

    const regRow = (splitAgg || []).find((r) => r._id === 'registered') || {};
    const walkInRow = (splitAgg || []).find((r) => r._id === 'walk_in') || {};

    const repeatCustomersCount = allCustomerRows.filter((r) => r.orderCount >= 2).length;
    const total = allCustomerRows.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const startIdx = (page - 1) * limit;
    const paginatedRows = allCustomerRows.slice(startIdx, startIdx + limit);

    return res.status(200).json({
      success: true,
      data: {
        currency,
        range: {
          startDate: range.startDate || null,
          endDate: range.endDate || null,
        },
        summary: {
          registeredCustomersInRange: total,
          newCustomersCount: newCustomersCount || 0,
          repeatCustomersCount,
          registeredSalesCount: regRow.salesCount || 0,
          registeredSalesTotal: roundMoney(regRow.salesTotal || 0),
          walkInSalesCount: walkInRow.salesCount || 0,
          walkInSalesTotal: roundMoney(walkInRow.salesTotal || 0),
        },
        topCustomers: paginatedRows,
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/reports/profit
 * Operational profit & operating expenses report (before tax).
 * Never sums INR and USD; uses immutable Sale item COGS snapshots.
 */
const getProfitReport = async (req, res, next) => {
  try {
    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    const groupBy = String(req.query.groupBy || 'month').trim().toLowerCase();
    if (!VALID_GROUPS.includes(groupBy)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: `groupBy must be one of: ${VALID_GROUPS.join(', ')}.`,
      });
    }

    if (!ensureDbConnected(res)) return;

    const data = await computeProfitReport({ range, groupBy });
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Build operational GST summary separating:
 * - GST-charged sales (`taxSnapshot.gstApplied === true`), grouped strictly by Sale.currency
 * - Non-GST / Composition sales (`taxSnapshot.gstApplied === false`)
 * - Legacy pre-Phase-19 sales (`taxSnapshot` missing -> NEVER inferred!)
 */
const buildGstReportData = async ({ range, supplyType = '', rateFilter = null }) => {
  const baseMatch = { status: 'COMPLETED' };
  if (range?.dateFilter) baseMatch.saleDate = range.dateFilter;

  const gstMatch = { ...baseMatch, 'taxSnapshot.gstApplied': true };
  if (supplyType && ['INTRA_STATE', 'INTER_STATE'].includes(supplyType)) {
    gstMatch['taxSnapshot.supplyType'] = supplyType;
  }

  const [gstByCurrencyRows, nonGstRows, legacyRows, rateRows, hsnRows] = await Promise.all([
    Sale.aggregate([
      { $match: gstMatch },
      {
        $group: {
          _id: { $ifNull: ['$currency', 'UNSPECIFIED'] },
          invoiceCount: { $sum: 1 },
          b2bCount: {
            $sum: {
              $cond: [
                { $gt: [{ $strLenCP: { $ifNull: ['$taxSnapshot.customerGstin', ''] } }, 0] },
                1,
                0,
              ],
            },
          },
          totalTaxableValue: { $sum: { $ifNull: ['$taxSnapshot.totalTaxableValue', 0] } },
          totalCgst: { $sum: { $ifNull: ['$taxSnapshot.totalCgst', 0] } },
          totalSgst: { $sum: { $ifNull: ['$taxSnapshot.totalSgst', 0] } },
          totalIgst: { $sum: { $ifNull: ['$taxSnapshot.totalIgst', 0] } },
          totalTax: { $sum: { $ifNull: ['$taxSnapshot.totalTax', 0] } },
          totalInvoiceValue: { $sum: { $ifNull: ['$taxSnapshot.grandTotal', '$total'] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Sale.aggregate([
      { $match: { ...baseMatch, 'taxSnapshot.gstApplied': false } },
      {
        $group: {
          _id: {
            currency: { $ifNull: ['$currency', 'UNSPECIFIED'] },
            registrationType: { $ifNull: ['$taxSnapshot.registrationType', 'NONE'] },
          },
          invoiceCount: { $sum: 1 },
          totalValue: { $sum: { $ifNull: ['$total', 0] } },
        },
      },
      { $sort: { '_id.currency': 1 } },
    ]),
    Sale.aggregate([
      { $match: { ...baseMatch, taxSnapshot: { $exists: false } } },
      {
        $group: {
          _id: { $ifNull: ['$currency', 'UNSPECIFIED'] },
          invoiceCount: { $sum: 1 },
          totalValue: { $sum: { $ifNull: ['$total', 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Sale.aggregate([
      { $match: gstMatch },
      { $unwind: '$items' },
      ...(rateFilter !== null ? [{ $match: { 'items.gstRate': rateFilter } }] : []),
      {
        $group: {
          _id: {
            currency: { $ifNull: ['$currency', 'UNSPECIFIED'] },
            taxClassification: { $ifNull: ['$items.taxClassification', 'NON_GST'] },
            gstRate: { $ifNull: ['$items.gstRate', 0] },
          },
          unitsSold: { $sum: { $ifNull: ['$items.quantity', 0] } },
          taxableValue: { $sum: { $ifNull: ['$items.taxableValue', 0] } },
          cgstAmount: { $sum: { $ifNull: ['$items.cgstAmount', 0] } },
          sgstAmount: { $sum: { $ifNull: ['$items.sgstAmount', 0] } },
          igstAmount: { $sum: { $ifNull: ['$items.igstAmount', 0] } },
          totalTax: { $sum: { $ifNull: ['$items.totalTax', 0] } },
        },
      },
      { $sort: { '_id.currency': 1, '_id.gstRate': 1, '_id.taxClassification': 1 } },
    ]),
    Sale.aggregate([
      { $match: gstMatch },
      { $unwind: '$items' },
      ...(rateFilter !== null ? [{ $match: { 'items.gstRate': rateFilter } }] : []),
      {
        $group: {
          _id: {
            currency: { $ifNull: ['$currency', 'UNSPECIFIED'] },
            hsnSacCode: { $ifNull: ['$items.hsnSacCode', ''] },
            taxClassification: { $ifNull: ['$items.taxClassification', 'NON_GST'] },
            gstRate: { $ifNull: ['$items.gstRate', 0] },
          },
          unitsSold: { $sum: { $ifNull: ['$items.quantity', 0] } },
          taxableValue: { $sum: { $ifNull: ['$items.taxableValue', 0] } },
          cgstAmount: { $sum: { $ifNull: ['$items.cgstAmount', 0] } },
          sgstAmount: { $sum: { $ifNull: ['$items.sgstAmount', 0] } },
          igstAmount: { $sum: { $ifNull: ['$items.igstAmount', 0] } },
          totalTax: { $sum: { $ifNull: ['$items.totalTax', 0] } },
        },
      },
      { $sort: { '_id.currency': 1, '_id.hsnSacCode': 1, '_id.gstRate': 1 } },
    ]),
  ]);

  const byCurrency = (gstByCurrencyRows || []).map((r) => ({
    currency: r._id || 'UNSPECIFIED',
    invoiceCount: r.invoiceCount || 0,
    b2bCount: r.b2bCount || 0,
    b2cCount: Math.max(0, (r.invoiceCount || 0) - (r.b2bCount || 0)),
    totalTaxableValue: roundMoney(r.totalTaxableValue || 0),
    totalCgst: roundMoney(r.totalCgst || 0),
    totalSgst: roundMoney(r.totalSgst || 0),
    totalIgst: roundMoney(r.totalIgst || 0),
    totalTax: roundMoney(r.totalTax || 0),
    totalInvoiceValue: roundMoney(r.totalInvoiceValue || 0),
  }));

  const nonGstSales = (nonGstRows || []).map((r) => ({
    currency: r._id?.currency || 'UNSPECIFIED',
    registrationType: r._id?.registrationType || 'NONE',
    invoiceCount: r.invoiceCount || 0,
    totalValue: roundMoney(r.totalValue || 0),
  }));

  const legacyUnspecifiedSales = (legacyRows || []).map((r) => ({
    currency: r._id || 'UNSPECIFIED',
    invoiceCount: r.invoiceCount || 0,
    totalValue: roundMoney(r.totalValue || 0),
  }));

  const rateSummary = (rateRows || []).map((r) => ({
    currency: r._id?.currency || 'UNSPECIFIED',
    taxClassification: r._id?.taxClassification || 'NON_GST',
    gstRate: r._id?.gstRate ?? 0,
    unitsSold: r.unitsSold || 0,
    taxableValue: roundMoney(r.taxableValue || 0),
    cgstAmount: roundMoney(r.cgstAmount || 0),
    sgstAmount: roundMoney(r.sgstAmount || 0),
    igstAmount: roundMoney(r.igstAmount || 0),
    totalTax: roundMoney(r.totalTax || 0),
  }));

  const hsnSummary = (hsnRows || []).map((r) => ({
    currency: r._id?.currency || 'UNSPECIFIED',
    hsnSacCode: r._id?.hsnSacCode || '',
    taxClassification: r._id?.taxClassification || 'NON_GST',
    gstRate: r._id?.gstRate ?? 0,
    unitsSold: r.unitsSold || 0,
    taxableValue: roundMoney(r.taxableValue || 0),
    cgstAmount: roundMoney(r.cgstAmount || 0),
    sgstAmount: roundMoney(r.sgstAmount || 0),
    igstAmount: roundMoney(r.igstAmount || 0),
    totalTax: roundMoney(r.totalTax || 0),
  }));

  return {
    range: { startDate: range?.startDate || null, endDate: range?.endDate || null },
    byCurrency,
    nonGstSales,
    legacyUnspecifiedSales,
    rateSummary,
    hsnSummary,
    disclaimer:
      'Operational GST summary only — not a statutory filing-ready GSTR-1/GSTR-3B return. Verify all tax figures, HSN codes, and classifications with your CA or tax advisor before filing.',
  };
};

/**
 * GET /api/reports/gst
 */
const getGstReport = async (req, res, next) => {
  try {
    const range = parseDateRange(req.query);
    if (range.error) {
      return res.status(400).json({
        success: false,
        error: range.errorType,
        message: range.error,
      });
    }

    const supplyType = String(req.query.supplyType || '').trim().toUpperCase();
    if (supplyType && supplyType !== 'ALL' && !['INTRA_STATE', 'INTER_STATE'].includes(supplyType)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'supplyType must be INTRA_STATE, INTER_STATE, or ALL.',
      });
    }

    let rateFilter = null;
    if (req.query.rate !== undefined && req.query.rate !== '' && req.query.rate !== 'all') {
      const parsedRate = Number(req.query.rate);
      if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 28) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: 'rate filter must be a number between 0 and 28.',
        });
      }
      rateFilter = parsedRate;
    }

    if (!ensureDbConnected(res)) return;

    const data = await buildGstReportData({
      range,
      supplyType: supplyType === 'ALL' ? '' : supplyType,
      rateFilter,
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getSalesReport,
  getBestSellersReport,
  getInventoryReport,
  getStockMovementsReport,
  getCustomersReport,
  getProfitReport,
  getGstReport,
  exportCsvReport,
  parseDateRange,
  formatOffsetForMongo,
  MAX_EXPORT_ROWS,
};
