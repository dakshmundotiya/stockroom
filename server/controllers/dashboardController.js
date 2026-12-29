const mongoose = require('mongoose');
const { Product, StockTransaction } = require('../models');
const {
  computeActiveInventorySummary,
  serializeProduct,
  serializeTransaction,
} = require('./stockController');
const { computeSalesSummary } = require('./saleController');
const { computePurchaseSummary } = require('./purchaseController');
const { computeCustomerSummary } = require('./customerController');
const { computeProfitSummary } = require('../utils/profit');
const { fetchDashboardUnreadNotifications } = require('./notificationController');

const DEFAULT_LOW_STOCK_THRESHOLD = 5;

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
 * Aggregate category-wise inventory counts, stock units, and valuations
 * strictly across active (non-archived) products.
 */
const computeCategoryDistribution = async (totalStockUnits = 0) => {
  const rows = await Product.aggregate([
    { $match: { isArchived: { $ne: true } } },
    {
      $group: {
        _id: '$category',
        productCount: { $sum: 1 },
        stockUnits: { $sum: { $ifNull: ['$quantity', 0] } },
        costValue: {
          $sum: {
            $multiply: [
              { $ifNull: ['$quantity', 0] },
              { $ifNull: ['$costPrice', 0] },
            ],
          },
        },
        sellingValue: {
          $sum: {
            $multiply: [
              { $ifNull: ['$quantity', 0] },
              { $ifNull: ['$sellingPrice', 0] },
            ],
          },
        },
      },
    },
    { $sort: { sellingValue: -1, productCount: -1, _id: 1 } },
  ]);

  return rows.map((row) => {
    const costValue = Math.round((row.costValue || 0) * 100) / 100;
    const sellingValue = Math.round((row.sellingValue || 0) * 100) / 100;
    const potentialGrossMargin = Math.round((sellingValue - costValue) * 100) / 100;
    const sharePct =
      totalStockUnits > 0
        ? Math.round(((row.stockUnits || 0) / totalStockUnits) * 1000) / 10
        : 0;

    return {
      category: row._id || 'Uncategorized',
      productCount: row.productCount || 0,
      stockUnits: row.stockUnits || 0,
      costValue,
      sellingValue,
      potentialGrossMargin,
      sharePct,
    };
  });
};

/**
 * GET /api/dashboard/stats
 * Returns live active inventory summary KPIs (reuses stock summary calculation).
 */
const getDashboardStats = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const summary = await computeActiveInventorySummary();
    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/dashboard/overview
 * Returns complete dashboard payload: summary KPIs, stock health distribution,
 * category analytics, recent active products, low-stock alerts, and recent ledger activity.
 */
const getDashboardOverview = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const activeFilter = { isArchived: { $ne: true } };
    const lowOrOutFilter = {
      isArchived: { $ne: true },
      $expr: {
        $lte: [
          { $ifNull: ['$quantity', 0] },
          { $ifNull: ['$lowStockThreshold', DEFAULT_LOW_STOCK_THRESHOLD] },
        ],
      },
    };

    const userId = req?.user?._id || req?.user?.id || null;

    const [
      summary,
      recentProductDocs,
      alertProductDocs,
      recentTxDocs,
      salesSummary,
      purchaseSummary,
      customerSummary,
      profitSummary,
      notificationOverview,
    ] = await Promise.all([
      computeActiveInventorySummary(),
      Product.find(activeFilter).sort({ createdAt: -1, _id: -1 }).limit(5),
      Product.find(lowOrOutFilter).sort({ quantity: 1, name: 1 }).limit(6),
      StockTransaction.find()
        .sort({ createdAt: -1, _id: -1 })
        .limit(8)
        .populate('productId', 'name sku category isArchived')
        .populate('performedBy', 'username email'),
      computeSalesSummary(),
      computePurchaseSummary(),
      computeCustomerSummary(),
      computeProfitSummary(req?.query?.tzOffset),
      fetchDashboardUnreadNotifications(userId, 5),
    ]);

    const categoryDistribution = await computeCategoryDistribution(summary.totalStockUnits);

    const stockDistribution = [
      { key: 'in-stock', label: 'In Stock', count: summary.inStockCount },
      { key: 'low-stock', label: 'Low Stock', count: summary.lowStockCount },
      { key: 'out-of-stock', label: 'Out of Stock', count: summary.outOfStockCount },
    ];

    res.status(200).json({
      success: true,
      data: {
        summary,
        salesSummary: {
          todaySalesTotal: salesSummary.todaySalesTotal,
          todaySalesCount: salesSummary.todaySalesCount,
          todayUnitsSold: salesSummary.todayUnitsSold,
        },
        recentSales: salesSummary.recentSales,
        purchaseSummary: {
          monthPurchaseSpend: purchaseSummary.monthPurchaseSpend,
          monthReceivedCount: purchaseSummary.monthReceivedCount,
          monthUnitsReceived: purchaseSummary.monthUnitsReceived,
          pendingDraftCount: purchaseSummary.pendingDraftCount,
        },
        recentPurchases: purchaseSummary.recentPurchases,
        customerSummary,
        profitSummary,
        stockDistribution,
        categoryDistribution,
        recentProducts: recentProductDocs.map(serializeProduct),
        lowStockAlerts: alertProductDocs.map(serializeProduct),
        recentActivity: recentTxDocs.map(serializeTransaction),
        unreadNotifications: notificationOverview.unreadNotifications,
        unreadNotificationCount: notificationOverview.unreadNotificationCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDashboardStats,
  getDashboardOverview,
  computeCategoryDistribution,
};
