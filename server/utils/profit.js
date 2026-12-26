const { Sale, Expense, Settings } = require('../models');
const { parseTzOffset, formatOffsetForMongo } = require('./dateRange');

const UNSPECIFIED_CURRENCY = 'UNSPECIFIED';

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
const roundPct = (num, den) => {
  if (!Number.isFinite(den) || den <= 0) return 0;
  return Math.round((num / den) * 1000) / 10;
};

/**
 * MongoDB expression summing historical COGS from frozen Sale item snapshots.
 * Uses `lineCost` directly and falls back only to `unitCost * quantity` if `lineCost` is missing.
 * Never reads current Product.costPrice.
 */
const SALE_COGS_EXPR = {
  $reduce: {
    input: { $ifNull: ['$items', []] },
    initialValue: 0,
    in: {
      $add: [
        '$$value',
        {
          $ifNull: [
            '$$this.lineCost',
            {
              $multiply: [
                { $ifNull: ['$$this.unitCost', 0] },
                { $ifNull: ['$$this.quantity', 0] },
              ],
            },
          ],
        },
      ],
    },
  },
};

const getActiveStoreCurrency = async () => {
  try {
    const settings = await Settings.findOne({ singletonKey: 'default' }).lean();
    return settings?.currency === 'USD' ? 'USD' : 'INR';
  } catch {
    return 'INR';
  }
};

/**
 * Build inclusive UTC Date bounds for "today" and "this month" in the requested timezone offset.
 */
const getLocalPeriodBounds = (rawTzOffset) => {
  const parsed = parseTzOffset(rawTzOffset);
  const tzOffset = parsed === null ? new Date().getTimezoneOffset() : parsed;
  const mongoTimezone = formatOffsetForMongo(tzOffset);

  const nowUtcMs = Date.now();
  const localNow = new Date(nowUtcMs - tzOffset * 60000);
  const y = localNow.getUTCFullYear();
  const m = localNow.getUTCMonth();
  const d = localNow.getUTCDate();

  const todayStart = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) + tzOffset * 60000);
  const todayEnd = new Date(Date.UTC(y, m, d, 23, 59, 59, 999) + tzOffset * 60000);

  const monthStart = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0) + tzOffset * 60000);
  const monthEnd = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999) + tzOffset * 60000);

  return {
    tzOffset,
    mongoTimezone,
    todayStart,
    todayEnd,
    monthStart,
    monthEnd,
  };
};

/**
 * Aggregate completed sales Revenue, Discounts, Subtotal, and immutable historical COGS
 * STRICTLY grouped by each sale's stored `currency` snapshot.
 * Legacy sales lacking a `currency` field are classified explicitly as 'UNSPECIFIED'
 * — never silently assumed to be INR or USD.
 */
/**
 * MongoDB expression returning Net Sales Revenue EX-GST:
 * - For GST-charged sales (`taxSnapshot.gstApplied === true`), uses `taxSnapshot.totalTaxableValue`
 *   so pass-through output GST liability is NEVER counted as shop revenue or profit.
 * - For non-GST, composition, or legacy pre-Phase-19 sales, uses `total` unchanged.
 */
const SALE_NET_REVENUE_EXPR = {
  $cond: [
    { $eq: ['$taxSnapshot.gstApplied', true] },
    { $ifNull: ['$taxSnapshot.totalTaxableValue', { $ifNull: ['$total', 0] }] },
    { $ifNull: ['$total', 0] },
  ],
};

/**
 * MongoDB expression returning output GST collected (0 for non-GST/composition/legacy sales).
 */
const SALE_OUTPUT_TAX_EXPR = {
  $cond: [
    { $eq: ['$taxSnapshot.gstApplied', true] },
    { $ifNull: ['$taxSnapshot.totalTax', 0] },
    0,
  ],
};

const aggregateSalesByCurrency = async (matchFilter) => {
  const rows = await Sale.aggregate([
    { $match: matchFilter },
    {
      $group: {
        _id: { $ifNull: ['$currency', UNSPECIFIED_CURRENCY] },
        salesCount: { $sum: 1 },
        subtotal: { $sum: { $ifNull: ['$subtotal', 0] } },
        discounts: { $sum: { $ifNull: ['$discount', 0] } },
        revenue: { $sum: SALE_NET_REVENUE_EXPR },
        outputTaxCollected: { $sum: SALE_OUTPUT_TAX_EXPR },
        cogs: { $sum: SALE_COGS_EXPR },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return (rows || []).map((row) => {
    const currency = row._id || UNSPECIFIED_CURRENCY;
    const revenue = roundMoney(row.revenue || 0);
    const cogs = roundMoney(row.cogs || 0);
    const grossProfit = roundMoney(revenue - cogs);
    return {
      currency,
      salesCount: row.salesCount || 0,
      subtotal: roundMoney(row.subtotal || 0),
      discounts: roundMoney(row.discounts || 0),
      revenue,
      outputTaxCollected: roundMoney(row.outputTaxCollected || 0),
      cogs,
      grossProfit,
      grossMarginPct: roundPct(grossProfit, revenue),
    };
  });
};

/**
 * Backward-compatible helper returning empty classified sales zeros for a currency.
 */
const emptySalesGroup = (currency = 'INR') => ({
  currency,
  salesCount: 0,
  subtotal: 0,
  discounts: 0,
  revenue: 0,
  cogs: 0,
  grossProfit: 0,
  grossMarginPct: 0,
});

/**
 * Aggregate active expenses STRICTLY grouped by currency snapshot — NEVER sums INR + USD together.
 */
const aggregateExpensesByCurrency = async (matchFilter) => {
  const [totalsRows, categoryRows, paymentRows] = await Promise.all([
    Expense.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: { $ifNull: ['$currency', UNSPECIFIED_CURRENCY] },
          total: { $sum: { $ifNull: ['$amount', 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Expense.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: {
            currency: { $ifNull: ['$currency', UNSPECIFIED_CURRENCY] },
            category: { $ifNull: ['$category', 'Miscellaneous'] },
          },
          total: { $sum: { $ifNull: ['$amount', 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { total: -1, '_id.category': 1 } },
    ]),
    Expense.aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: {
            currency: { $ifNull: ['$currency', UNSPECIFIED_CURRENCY] },
            paymentMethod: { $ifNull: ['$paymentMethod', 'OTHER'] },
          },
          total: { $sum: { $ifNull: ['$amount', 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { total: -1 } },
    ]),
  ]);

  const byCurrency = new Map();
  (totalsRows || []).forEach((r) => {
    const code = r._id || UNSPECIFIED_CURRENCY;
    byCurrency.set(code, {
      currency: code,
      total: roundMoney(r.total || 0),
      count: r.count || 0,
      categories: [],
      paymentMethods: [],
    });
  });

  (categoryRows || []).forEach((r) => {
    const code = r._id?.currency || UNSPECIFIED_CURRENCY;
    if (!byCurrency.has(code)) {
      byCurrency.set(code, { currency: code, total: 0, count: 0, categories: [], paymentMethods: [] });
    }
    const group = byCurrency.get(code);
    const total = roundMoney(r.total || 0);
    group.categories.push({
      category: r._id?.category || 'Miscellaneous',
      total,
      count: r.count || 0,
      sharePct: roundPct(total, group.total),
    });
  });

  (paymentRows || []).forEach((r) => {
    const code = r._id?.currency || UNSPECIFIED_CURRENCY;
    if (!byCurrency.has(code)) {
      byCurrency.set(code, { currency: code, total: 0, count: 0, categories: [], paymentMethods: [] });
    }
    const group = byCurrency.get(code);
    const total = roundMoney(r.total || 0);
    group.paymentMethods.push({
      paymentMethod: r._id?.paymentMethod || 'OTHER',
      total,
      count: r.count || 0,
      sharePct: roundPct(total, group.total),
    });
  });

  return Array.from(byCurrency.values());
};

/**
 * Evaluate strict currency integrity across Sales (grouped by currency snapshot + UNSPECIFIED)
 * and Expenses (grouped by currency snapshot).
 *
 * Accepts either:
 * - `salesByCurrency` array (preferred — strict snapshot integrity), OR
 * - a single legacy sales metrics object (treated as matching `storeCurrency` for unit tests).
 */
const evaluateNetOperatingProfit = (salesInput, expensesByCurrency = [], storeCurrency = 'INR') => {
  const salesByCurrency = Array.isArray(salesInput)
    ? salesInput
    : [{ ...salesInput, currency: salesInput?.currency || storeCurrency }];

  const unclassifiedGroup =
    salesByCurrency.find((g) => g.currency === UNSPECIFIED_CURRENCY && (g.salesCount || 0) > 0) || null;
  const hasUnclassifiedSales = Boolean(unclassifiedGroup);

  const storeSalesGroup =
    salesByCurrency.find((g) => g.currency === storeCurrency) || emptySalesGroup(storeCurrency);
  const foreignSaleGroups = salesByCurrency.filter(
    (g) => g.currency !== storeCurrency && g.currency !== UNSPECIFIED_CURRENCY && (g.salesCount || 0) > 0
  );

  const storeExpGroup =
    expensesByCurrency.find((g) => g.currency === storeCurrency) || null;
  const foreignExpGroups = expensesByCurrency.filter(
    (g) => g.currency !== storeCurrency && (g.count || 0) > 0
  );

  const hasMixedCurrencies = foreignSaleGroups.length > 0 || foreignExpGroups.length > 0;
  const hasUnclassifiedExpenses = expensesByCurrency.some(
    (g) => g.currency === UNSPECIFIED_CURRENCY && (g.count || 0) > 0
  );
  const combinedProfitSafe = !hasMixedCurrencies && !hasUnclassifiedSales && !hasUnclassifiedExpenses;

  const detectedCurrencies = Array.from(
    new Set([
      ...salesByCurrency
        .filter((g) => (g.salesCount || 0) > 0 && g.currency !== UNSPECIFIED_CURRENCY)
        .map((g) => g.currency),
      ...expensesByCurrency
        .filter((g) => (g.count || 0) > 0 && g.currency !== UNSPECIFIED_CURRENCY)
        .map((g) => g.currency),
    ])
  );

  const totalExpenseCount = expensesByCurrency.reduce((sum, g) => sum + (g.count || 0), 0);
  const storeCurrencyExpenses = storeExpGroup ? storeExpGroup.total : 0;

  // Determine exact safety status reason
  let integrityStatus = 'OK';
  if (hasUnclassifiedSales && hasMixedCurrencies) {
    integrityStatus = 'UNSPECIFIED_AND_MIXED';
  } else if (hasUnclassifiedSales) {
    integrityStatus = 'UNSPECIFIED_SALES';
  } else if (hasMixedCurrencies) {
    integrityStatus = 'MIXED_CURRENCIES';
  }

  if (!combinedProfitSafe) {
    return {
      salesCurrency: storeCurrency,
      integrityStatus,
      hasUnclassifiedSales,
      hasMixedCurrencies,
      combinedProfitSafe: false,
      mixedCurrencies: detectedCurrencies.length > 0 ? detectedCurrencies : [storeCurrency],
      // Strictly separated classified store-currency figures (zero unclassified sales folded in!)
      salesCount: storeSalesGroup.salesCount,
      subtotal: storeSalesGroup.subtotal,
      discounts: storeSalesGroup.discounts,
      revenue: storeSalesGroup.revenue,
      cogs: storeSalesGroup.cogs,
      grossProfit: storeSalesGroup.grossProfit,
      grossMarginPct: storeSalesGroup.grossMarginPct,
      unclassifiedSales: unclassifiedGroup,
      salesByCurrency,
      operatingExpenses: foreignExpGroups.length > 0 ? null : storeCurrencyExpenses,
      expenseCount: totalExpenseCount,
      storeCurrencyExpenses,
      netOperatingProfit: null,
      netMarginPct: null,
      expensesByCurrency,
    };
  }

  const netOperatingProfit = roundMoney(storeSalesGroup.grossProfit - storeCurrencyExpenses);

  return {
    salesCurrency: storeCurrency,
    integrityStatus: 'OK',
    hasUnclassifiedSales: false,
    hasMixedCurrencies: false,
    combinedProfitSafe: true,
    mixedCurrencies: [storeCurrency],
    salesCount: storeSalesGroup.salesCount,
    subtotal: storeSalesGroup.subtotal,
    discounts: storeSalesGroup.discounts,
    revenue: storeSalesGroup.revenue,
    cogs: storeSalesGroup.cogs,
    grossProfit: storeSalesGroup.grossProfit,
    grossMarginPct: storeSalesGroup.grossMarginPct,
    unclassifiedSales: null,
    salesByCurrency,
    operatingExpenses: storeCurrencyExpenses,
    expenseCount: totalExpenseCount,
    storeCurrencyExpenses,
    netOperatingProfit,
    netMarginPct: roundPct(netOperatingProfit, storeSalesGroup.revenue),
    expensesByCurrency,
  };
};

/**
 * Compute lightweight Today & Month Profit Summary for DashboardPage.
 * Never sums INR + USD and never mixes UNSPECIFIED legacy sales into INR/USD totals.
 */
const computeProfitSummary = async (rawTzOffset) => {
  const { todayStart, todayEnd, monthStart, monthEnd } = getLocalPeriodBounds(rawTzOffset);
  const storeCurrency = await getActiveStoreCurrency();

  const [todaySalesGroups, monthSalesGroups, todayExpGroups, monthExpGroups] = await Promise.all([
    aggregateSalesByCurrency({ status: 'COMPLETED', saleDate: { $gte: todayStart, $lte: todayEnd } }),
    aggregateSalesByCurrency({ status: 'COMPLETED', saleDate: { $gte: monthStart, $lte: monthEnd } }),
    aggregateExpensesByCurrency({ isArchived: { $ne: true }, expenseDate: { $gte: todayStart, $lte: todayEnd } }),
    aggregateExpensesByCurrency({ isArchived: { $ne: true }, expenseDate: { $gte: monthStart, $lte: monthEnd } }),
  ]);

  const todayNet = evaluateNetOperatingProfit(todaySalesGroups, todayExpGroups, storeCurrency);
  const monthNet = evaluateNetOperatingProfit(monthSalesGroups, monthExpGroups, storeCurrency);

  const monthStoreExpGroup = monthExpGroups.find((g) => g.currency === storeCurrency);
  const allMonthCats = monthStoreExpGroup?.categories || [];
  let expenseBreakdown = allMonthCats.slice(0, 4);
  if (allMonthCats.length > 4) {
    const restTotal = roundMoney(allMonthCats.slice(4).reduce((s, c) => s + c.total, 0));
    const restCount = allMonthCats.slice(4).reduce((s, c) => s + c.count, 0);
    expenseBreakdown = [
      ...expenseBreakdown,
      {
        category: 'Other',
        total: restTotal,
        count: restCount,
        sharePct: roundPct(restTotal, monthStoreExpGroup.total),
      },
    ];
  }

  return {
    storeCurrency,
    note: 'Operational estimate (before tax) — excludes inventory purchases and tax filings.',
    today: todayNet,
    month: monthNet,
    expenseBreakdown,
  };
};

/**
 * Compute full Profit & Operating Expenses report for a date range, grouped by day/week/month.
 * Separates currencies strictly and exposes legacy UNSPECIFIED sales independently.
 */
const computeProfitReport = async ({ range, groupBy = 'month' }) => {
  const storeCurrency = await getActiveStoreCurrency();
  const dateFormat =
    groupBy === 'day' ? '%Y-%m-%d' : groupBy === 'week' ? '%G-W%V' : '%Y-%m';

  const saleMatch = { status: 'COMPLETED' };
  const expenseMatch = { isArchived: { $ne: true } };
  if (range?.dateFilter) {
    saleMatch.saleDate = range.dateFilter;
    expenseMatch.expenseDate = range.dateFilter;
  }

  const [salesByCurrency, expenseGroups, salesSeries, expenseSeries] = await Promise.all([
    aggregateSalesByCurrency(saleMatch),
    aggregateExpensesByCurrency(expenseMatch),
    Sale.aggregate([
      { $match: saleMatch },
      {
        $group: {
          _id: {
            period: {
              $dateToString: {
                format: dateFormat,
                date: '$saleDate',
                timezone: range.mongoTimezone,
              },
            },
            currency: { $ifNull: ['$currency', UNSPECIFIED_CURRENCY] },
          },
          salesCount: { $sum: 1 },
          subtotal: { $sum: { $ifNull: ['$subtotal', 0] } },
          discounts: { $sum: { $ifNull: ['$discount', 0] } },
          revenue: { $sum: SALE_NET_REVENUE_EXPR },
          outputTaxCollected: { $sum: SALE_OUTPUT_TAX_EXPR },
          cogs: { $sum: SALE_COGS_EXPR },
        },
      },
      { $sort: { '_id.period': 1, '_id.currency': 1 } },
    ]),
    Expense.aggregate([
      { $match: expenseMatch },
      {
        $group: {
          _id: {
            period: {
              $dateToString: {
                format: dateFormat,
                date: '$expenseDate',
                timezone: range.mongoTimezone,
              },
            },
            currency: { $ifNull: ['$currency', UNSPECIFIED_CURRENCY] },
          },
          total: { $sum: { $ifNull: ['$amount', 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.period': 1, '_id.currency': 1 } },
    ]),
  ]);

  const netEval = evaluateNetOperatingProfit(salesByCurrency, expenseGroups, storeCurrency);

  // Merge sales and expense periods chronologically, separated strictly by currency
  const periodMap = new Map();
  const ensurePeriod = (period) => {
    if (!periodMap.has(period)) {
      periodMap.set(period, {
        period,
        salesCount: 0,
        subtotal: 0,
        discounts: 0,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        grossMarginPct: 0,
        salesByCurrency: {},
        unclassifiedSalesCount: 0,
        unclassifiedRevenue: 0,
        expensesByCurrency: {},
        operatingExpenses: 0,
        netOperatingProfit: 0,
        netMarginPct: 0,
      });
    }
    return periodMap.get(period);
  };

  (salesSeries || []).forEach((row) => {
    const period = typeof row._id === 'object' ? row._id.period : row._id;
    const currency = typeof row._id === 'object' ? (row._id.currency || UNSPECIFIED_CURRENCY) : storeCurrency;
    if (!period) return;
    const p = ensurePeriod(period);
    const rev = roundMoney(row.revenue || 0);
    const cogs = roundMoney(row.cogs || 0);
    const gp = roundMoney(rev - cogs);
    const entry = {
      salesCount: row.salesCount || 0,
      subtotal: roundMoney(row.subtotal || 0),
      discounts: roundMoney(row.discounts || 0),
      revenue: rev,
      cogs,
      grossProfit: gp,
      grossMarginPct: roundPct(gp, rev),
    };
    p.salesByCurrency[currency] = entry;

    if (currency === UNSPECIFIED_CURRENCY) {
      p.unclassifiedSalesCount += entry.salesCount;
      p.unclassifiedRevenue = roundMoney(p.unclassifiedRevenue + entry.revenue);
    } else if (currency === storeCurrency) {
      p.salesCount = entry.salesCount;
      p.subtotal = entry.subtotal;
      p.discounts = entry.discounts;
      p.revenue = entry.revenue;
      p.cogs = entry.cogs;
      p.grossProfit = entry.grossProfit;
      p.grossMarginPct = entry.grossMarginPct;
    }
  });

  (expenseSeries || []).forEach((row) => {
    const period = row._id?.period;
    const currency = row._id?.currency || UNSPECIFIED_CURRENCY;
    if (!period) return;
    const p = ensurePeriod(period);
    p.expensesByCurrency[currency] = roundMoney(row.total || 0);
  });

  const timeSeries = Array.from(periodMap.values())
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((p) => {
      const storeExp = roundMoney(p.expensesByCurrency[storeCurrency] || 0);
      const foreignExpKeys = Object.keys(p.expensesByCurrency).filter((k) => k !== storeCurrency);
      const foreignSaleKeys = Object.keys(p.salesByCurrency).filter(
        (k) => k !== storeCurrency && k !== UNSPECIFIED_CURRENCY
      );
      const periodUnsafe =
        !netEval.combinedProfitSafe ||
        p.unclassifiedSalesCount > 0 ||
        foreignExpKeys.length > 0 ||
        foreignSaleKeys.length > 0;

      if (periodUnsafe) {
        return {
          ...p,
          operatingExpenses: foreignExpKeys.length > 0 ? null : storeExp,
          netOperatingProfit: null,
          netMarginPct: null,
        };
      }
      const net = roundMoney(p.grossProfit - storeExp);
      return {
        ...p,
        operatingExpenses: storeExp,
        netOperatingProfit: net,
        netMarginPct: roundPct(net, p.revenue),
      };
    });

  return {
    currency: storeCurrency,
    salesCurrencyBasis: storeCurrency,
    integrityStatus: netEval.integrityStatus,
    hasUnclassifiedSales: netEval.hasUnclassifiedSales,
    hasMixedCurrencies: netEval.hasMixedCurrencies,
    combinedProfitSafe: netEval.combinedProfitSafe,
    mixedCurrencies: netEval.mixedCurrencies,
    range: {
      startDate: range.startDate || null,
      endDate: range.endDate || null,
    },
    groupBy,
    summary: {
      salesCount: netEval.salesCount,
      subtotal: netEval.subtotal,
      discounts: netEval.discounts,
      revenue: netEval.revenue,
      cogs: netEval.cogs,
      grossProfit: netEval.grossProfit,
      grossMarginPct: netEval.grossMarginPct,
      operatingExpenses: netEval.operatingExpenses,
      expenseCount: netEval.expenseCount,
      storeCurrencyExpenses: netEval.storeCurrencyExpenses,
      netOperatingProfit: netEval.netOperatingProfit,
      netMarginPct: netEval.netMarginPct,
    },
    salesByCurrency,
    unclassifiedSales: netEval.unclassifiedSales,
    expensesByCurrency: expenseGroups,
    timeSeries,
    disclaimer:
      'Operational estimate (before tax). Uses frozen checkout-time cost snapshots for COGS and excludes inventory purchase payments and tax filings. This is not a complete statutory accounting or tax report.',
  };
};

module.exports = {
  UNSPECIFIED_CURRENCY,
  roundMoney,
  roundPct,
  SALE_COGS_EXPR,
  SALE_NET_REVENUE_EXPR,
  SALE_OUTPUT_TAX_EXPR,
  getActiveStoreCurrency,
  getLocalPeriodBounds,
  aggregateSalesByCurrency,
  aggregateExpensesByCurrency,
  evaluateNetOperatingProfit,
  computeProfitSummary,
  computeProfitReport,
};
