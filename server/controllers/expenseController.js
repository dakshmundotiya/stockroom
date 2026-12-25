const mongoose = require('mongoose');
const { Expense } = require('../models');
const { parseDateRange, parseDateOnlyParts, parseTzOffset } = require('../utils/dateRange');
const { getLocalPeriodBounds, getActiveStoreCurrency, roundMoney } = require('../utils/profit');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const DEFAULT_CATEGORIES = Expense.DEFAULT_CATEGORIES || [
  'Rent',
  'Electricity',
  'Employee Salaries',
  'Packaging',
  'Transportation',
  'Marketing',
  'Maintenance',
  'Internet & Telephone',
  'Miscellaneous',
];
const PAYMENT_METHODS = Expense.PAYMENT_METHODS || ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER'];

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

const serializeUserRef = (u) => {
  if (!u) return null;
  if (typeof u === 'object' && (u._id || u.username || u.email)) {
    return {
      id: u._id ? String(u._id) : null,
      username: u.username || null,
      email: u.email || null,
    };
  }
  return { id: String(u), username: null, email: null };
};

const serializeExpense = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);

  return {
    id,
    _id: id,
    title: obj.title,
    description: obj.description || '',
    category: obj.category,
    amount: roundMoney(obj.amount),
    currency: obj.currency || 'INR',
    expenseDate: obj.expenseDate,
    paymentMethod: obj.paymentMethod,
    referenceNumber: obj.referenceNumber || '',
    notes: obj.notes || '',
    isArchived: Boolean(obj.isArchived),
    archivedAt: obj.archivedAt || null,
    createdBy: serializeUserRef(obj.createdBy),
    updatedBy: serializeUserRef(obj.updatedBy),
    archivedBy: serializeUserRef(obj.archivedBy),
    editHistory: Array.isArray(obj.editHistory)
      ? obj.editHistory.map((entry) => ({
          editedBy: serializeUserRef(entry.editedBy),
          editedAt: entry.editedAt,
          changes: Array.isArray(entry.changes)
            ? entry.changes.map((c) => ({
                field: c.field,
                oldValue: c.oldValue ?? null,
                newValue: c.newValue ?? null,
              }))
            : [],
        }))
      : [],
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

/**
 * Strictly parse an expenseDate allowing ANY valid calendar date (including future dates).
 * Supports YYYY-MM-DD (timezone-aligned with parseDateRange) or valid ISO date strings.
 */
const parseExpenseDate = (raw, rawTzOffset) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { date: new Date() };
  }
  const str = String(raw).trim();
  const dateOnly = parseDateOnlyParts(str);
  if (dateOnly) {
    const parsedTz = parseTzOffset(rawTzOffset);
    const tzOffset = parsedTz === null ? new Date().getTimezoneOffset() : parsedTz;
    return {
      date: new Date(Date.UTC(dateOnly.year, dateOnly.month - 1, dateOnly.day, 0, 0, 0, 0) + tzOffset * 60000),
    };
  }
  // Reject malformed YYYY-MM-DD dates (e.g., 2026-02-31) instead of letting Date roll them over
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return { error: 'Invalid calendar date. Expected a real date in YYYY-MM-DD format.' };
  }
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) {
    return { error: 'Invalid expense date.' };
  }
  return { date: d };
};

const toDateKey = (d) => {
  if (!d) return null;
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
};

const validateExpenseFields = (body = {}, { isUpdate = false } = {}) => {
  const updates = {};
  const {
    title,
    description,
    category,
    amount,
    expenseDate,
    paymentMethod,
    referenceNumber,
    notes,
    tzOffset,
  } = body;

  if (!isUpdate || title !== undefined) {
    if (typeof title !== 'string' || title.trim().length < 2 || title.trim().length > 120) {
      return { error: 'Expense title must be between 2 and 120 characters.' };
    }
    updates.title = title.trim();
  }

  if (description !== undefined) {
    if (description !== null && typeof description !== 'string') {
      return { error: 'Description must be a string.' };
    }
    const clean = description ? description.trim() : '';
    if (clean.length > 500) return { error: 'Description cannot exceed 500 characters.' };
    updates.description = clean;
  }

  if (!isUpdate || category !== undefined) {
    if (typeof category !== 'string' || category.trim().length < 2 || category.trim().length > 60) {
      return { error: 'Expense category must be between 2 and 60 characters.' };
    }
    updates.category = category.trim();
  }

  if (!isUpdate || amount !== undefined) {
    const parsedAmount = Number(amount);
    if (amount === '' || amount === null || amount === undefined || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return { error: 'Expense amount must be a positive number greater than zero.' };
    }
    updates.amount = roundMoney(parsedAmount);
  }

  if (!isUpdate || expenseDate !== undefined) {
    const parsed = parseExpenseDate(expenseDate, tzOffset);
    if (parsed.error) return { error: parsed.error };
    updates.expenseDate = parsed.date;
  }

  if (!isUpdate || paymentMethod !== undefined) {
    const normalized = String(paymentMethod || '').trim().toUpperCase();
    if (!PAYMENT_METHODS.includes(normalized)) {
      return { error: `Payment method must be one of: ${PAYMENT_METHODS.join(', ')}.` };
    }
    updates.paymentMethod = normalized;
  }

  if (referenceNumber !== undefined) {
    if (referenceNumber !== null && typeof referenceNumber !== 'string') {
      return { error: 'Reference number must be a string.' };
    }
    const clean = referenceNumber ? referenceNumber.trim() : '';
    if (clean.length > 80) return { error: 'Reference number cannot exceed 80 characters.' };
    updates.referenceNumber = clean;
  }

  if (notes !== undefined) {
    if (notes !== null && typeof notes !== 'string') {
      return { error: 'Notes must be a string.' };
    }
    const clean = notes ? notes.trim() : '';
    if (clean.length > 1000) return { error: 'Notes cannot exceed 1000 characters.' };
    updates.notes = clean;
  }

  return { updates };
};

/**
 * Build Mongo filter shared by GET /api/expenses and CSV export.
 */
const buildExpenseFilter = (query = {}) => {
  const {
    search = '',
    category = '',
    paymentMethod = '',
    archivedOnly = 'false',
    includeArchived = 'false',
  } = query;

  const filter = {};
  if (String(archivedOnly).toLowerCase() === 'true') {
    filter.isArchived = true;
  } else if (String(includeArchived).toLowerCase() !== 'true') {
    filter.isArchived = { $ne: true };
  }

  if (query.startDate || query.endDate) {
    const range = parseDateRange(query);
    if (range.error) {
      return { error: range.error, errorType: range.errorType };
    }
    if (range.dateFilter) {
      filter.expenseDate = range.dateFilter;
    }
  }

  const trimmedCat = String(category).trim();
  if (trimmedCat && trimmedCat.toLowerCase() !== 'all') {
    filter.category = new RegExp(`^${escapeRegex(trimmedCat)}$`, 'i');
  }

  const normMethod = String(paymentMethod).trim().toUpperCase();
  if (normMethod && normMethod !== 'ALL') {
    if (!PAYMENT_METHODS.includes(normMethod)) {
      return {
        error: `Invalid payment method filter. Allowed: ${PAYMENT_METHODS.join(', ')}.`,
        errorType: 'ValidationError',
      };
    }
    filter.paymentMethod = normMethod;
  }

  const trimmedSearch = String(search).trim();
  if (trimmedSearch) {
    const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
    filter.$or = [
      { title: rx },
      { description: rx },
      { referenceNumber: rx },
      { category: rx },
    ];
  }

  return { filter };
};

/**
 * GET /api/expenses/categories
 * Returns the 9 default categories merged with any custom categories used in the DB.
 */
const getExpenseCategories = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const customList = await Expense.distinct('category');
    const seen = new Set(DEFAULT_CATEGORIES.map((c) => c.toLowerCase()));
    const merged = [...DEFAULT_CATEGORIES];

    (customList || []).forEach((cat) => {
      const clean = String(cat || '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        merged.push(clean);
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        defaults: DEFAULT_CATEGORIES,
        categories: merged,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/expenses/summary
 * Returns currency-separated KPI totals for today and this month (never sums INR + USD).
 */
const getExpenseSummary = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const { todayStart, todayEnd, monthStart, monthEnd } = getLocalPeriodBounds(req.query.tzOffset);
    const storeCurrency = await getActiveStoreCurrency();

    const [todayGroups, monthGroups, monthCatGroups, archivedCount] = await Promise.all([
      Expense.aggregate([
        { $match: { isArchived: { $ne: true }, expenseDate: { $gte: todayStart, $lte: todayEnd } } },
        { $group: { _id: { $ifNull: ['$currency', 'INR'] }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Expense.aggregate([
        { $match: { isArchived: { $ne: true }, expenseDate: { $gte: monthStart, $lte: monthEnd } } },
        { $group: { _id: { $ifNull: ['$currency', 'INR'] }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Expense.aggregate([
        {
          $match: {
            isArchived: { $ne: true },
            currency: storeCurrency,
            expenseDate: { $gte: monthStart, $lte: monthEnd },
          },
        },
        { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { total: -1 } },
        { $limit: 1 },
      ]),
      Expense.countDocuments({ isArchived: true }),
    ]);

    const formatGroups = (rows) =>
      (rows || []).map((r) => ({
        currency: r._id || 'INR',
        total: roundMoney(r.total || 0),
        count: r.count || 0,
      }));

    const todayByCurrency = formatGroups(todayGroups);
    const monthByCurrency = formatGroups(monthGroups);
    const hasMixedCurrencies =
      todayByCurrency.some((g) => g.currency !== storeCurrency) ||
      monthByCurrency.some((g) => g.currency !== storeCurrency);

    const topCatRow = monthCatGroups?.[0] || null;

    return res.status(200).json({
      success: true,
      data: {
        storeCurrency,
        hasMixedCurrencies,
        todayByCurrency,
        monthByCurrency,
        todayTotal: todayByCurrency.find((g) => g.currency === storeCurrency)?.total || 0,
        monthTotal: monthByCurrency.find((g) => g.currency === storeCurrency)?.total || 0,
        monthCount: monthByCurrency.reduce((sum, g) => sum + g.count, 0),
        topCategory: topCatRow
          ? { category: topCatRow._id, total: roundMoney(topCatRow.total || 0), currency: storeCurrency }
          : null,
        archivedCount: archivedCount || 0,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/expenses
 */
const getExpenses = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const built = buildExpenseFilter(req.query);
    if (built.error) {
      return res.status(400).json({
        success: false,
        error: built.errorType || 'ValidationError',
        message: built.error,
      });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || DEFAULT_LIMIT));
    const skip = (page - 1) * limit;

    const sortMap = {
      expenseDate_desc: { expenseDate: -1, createdAt: -1 },
      expenseDate_asc: { expenseDate: 1, createdAt: 1 },
      amount_desc: { amount: -1, expenseDate: -1 },
      amount_asc: { amount: 1, expenseDate: -1 },
      title_asc: { title: 1 },
    };
    const sortObj = sortMap[req.query.sort] || sortMap.expenseDate_desc;

    const [total, docs, totalGroups] = await Promise.all([
      Expense.countDocuments(built.filter),
      Expense.find(built.filter)
        .sort(sortObj)
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'username email')
        .populate('updatedBy', 'username email')
        .populate('archivedBy', 'username email')
        .populate('editHistory.editedBy', 'username email'),
      Expense.aggregate([
        { $match: built.filter },
        { $group: { _id: { $ifNull: ['$currency', 'INR'] }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const periodTotalsByCurrency = (totalGroups || []).map((g) => ({
      currency: g._id || 'INR',
      total: roundMoney(g.total || 0),
      count: g.count || 0,
    }));

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map(serializeExpense),
      periodTotalsByCurrency,
      pagination: {
        total,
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
 * GET /api/expenses/:id
 */
const getExpenseById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidExpenseId',
        message: 'Invalid expense ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const doc = await Expense.findById(id)
      .populate('createdBy', 'username email')
      .populate('updatedBy', 'username email')
      .populate('archivedBy', 'username email')
      .populate('editHistory.editedBy', 'username email');

    if (!doc) {
      return res.status(404).json({
        success: false,
        error: 'ExpenseNotFound',
        message: 'Expense not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: serializeExpense(doc),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/expenses
 * Server snapshots active store currency & ignores any client-supplied editHistory/audit fields.
 */
const createExpense = async (req, res, next) => {
  try {
    const { updates, error } = validateExpenseFields(req.body, { isUpdate: false });
    if (error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: error,
      });
    }
    if (!ensureDbConnected(res)) return;

    const rawClientReqId = req.body?.clientRequestId;
    const clientRequestId =
      typeof rawClientReqId === 'string' && rawClientReqId.trim()
        ? rawClientReqId.trim().slice(0, 120)
        : undefined;

    if (clientRequestId) {
      const existing = await Expense.findOne({ clientRequestId }).select('_id title');
      if (existing) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateSubmission',
          message: `This expense ("${existing.title}") has already been recorded.`,
        });
      }
    }

    const currency = await getActiveStoreCurrency();
    const userId = req.user?._id || req.user?.id || null;

    const payload = {
      ...updates,
      currency, // Always server-snapshotted from store Settings
      createdBy: userId,
      updatedBy: userId,
      archivedBy: null,
      editHistory: [], // Never trust client-supplied editHistory
    };
    if (clientRequestId) payload.clientRequestId = clientRequestId;

    const created = await Expense.create(payload);
    const populated = await Expense.findById(created._id)
      .populate('createdBy', 'username email')
      .populate('updatedBy', 'username email');

    return res.status(201).json({
      success: true,
      message: `Expense "${created.title}" recorded.`,
      data: serializeExpense(populated || created),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        error: 'DuplicateSubmission',
        message: 'This expense has already been submitted.',
      });
    }
    if (error?.name === 'ValidationError') {
      const msg = Object.values(error.errors || {})[0]?.message || 'Invalid expense data.';
      return res.status(400).json({ success: false, error: 'ValidationError', message: msg });
    }
    return next(error);
  }
};

/**
 * PUT /api/expenses/:id
 * Append-only editHistory logs changes to amount, expenseDate, and category.
 * Supports optimistic concurrency via optional `expectedUpdatedAt`.
 * Currency and editHistory can never be overwritten by the client.
 */
const updateExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidExpenseId',
        message: 'Invalid expense ID format.',
      });
    }

    const { updates, error } = validateExpenseFields(req.body, { isUpdate: true });
    if (error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: error,
      });
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Provide at least one expense field to update.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Expense.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'ExpenseNotFound',
        message: 'Expense not found.',
      });
    }
    if (existing.isArchived) {
      return res.status(400).json({
        success: false,
        error: 'ExpenseArchived',
        message: 'Archived expenses cannot be edited. Restore the expense first.',
      });
    }

    const expectedUpdatedAt = req.body?.expectedUpdatedAt;
    if (expectedUpdatedAt) {
      const expTime = new Date(expectedUpdatedAt).getTime();
      const curTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : NaN;
      if (!Number.isNaN(expTime) && !Number.isNaN(curTime) && expTime !== curTime) {
        return res.status(409).json({
          success: false,
          error: 'ExpenseConflict',
          message: 'This expense was modified by another session. Refresh and try again.',
        });
      }
    }

    // Build append-only audit changes ONLY for tracked financial fields (amount, expenseDate, category)
    const changes = [];
    if (updates.amount !== undefined && roundMoney(updates.amount) !== roundMoney(existing.amount)) {
      changes.push({
        field: 'amount',
        oldValue: roundMoney(existing.amount),
        newValue: roundMoney(updates.amount),
      });
    }
    if (updates.category !== undefined && updates.category !== existing.category) {
      changes.push({
        field: 'category',
        oldValue: existing.category,
        newValue: updates.category,
      });
    }
    if (
      updates.expenseDate !== undefined &&
      toDateKey(updates.expenseDate) !== toDateKey(existing.expenseDate)
    ) {
      changes.push({
        field: 'expenseDate',
        oldValue: existing.expenseDate,
        newValue: updates.expenseDate,
      });
    }

    const userId = req.user?._id || req.user?.id || null;
    const mongoUpdate = {
      $set: {
        ...updates,
        updatedBy: userId,
      },
    };
    if (changes.length > 0) {
      mongoUpdate.$push = {
        editHistory: {
          editedBy: userId,
          editedAt: new Date(),
          changes,
        },
      };
    }

    const filter = { _id: existing._id, isArchived: { $ne: true } };
    if (expectedUpdatedAt && !Number.isNaN(new Date(expectedUpdatedAt).getTime())) {
      filter.updatedAt = new Date(expectedUpdatedAt);
    }

    const updated = await Expense.findOneAndUpdate(filter, mongoUpdate, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (!updated) {
      return res.status(409).json({
        success: false,
        error: 'ExpenseConflict',
        message: 'This expense was updated or archived concurrently. Refresh and retry.',
      });
    }

    const populated = await Expense.findById(updated._id)
      .populate('createdBy', 'username email')
      .populate('updatedBy', 'username email')
      .populate('archivedBy', 'username email')
      .populate('editHistory.editedBy', 'username email');

    return res.status(200).json({
      success: true,
      message: `Expense "${updated.title}" updated.`,
      data: serializeExpense(populated || updated),
    });
  } catch (error) {
    if (error?.name === 'ValidationError') {
      const msg = Object.values(error.errors || {})[0]?.message || 'Invalid expense data.';
      return res.status(400).json({ success: false, error: 'ValidationError', message: msg });
    }
    return next(error);
  }
};

/**
 * DELETE /api/expenses/:id
 * Soft-archive expense (preserves editHistory and audit metadata).
 */
const archiveExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidExpenseId',
        message: 'Invalid expense ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Expense.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'ExpenseNotFound',
        message: 'Expense not found.',
      });
    }
    if (existing.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'AlreadyArchived',
        message: `Expense "${existing.title}" is already archived.`,
      });
    }

    const userId = req.user?._id || req.user?.id || null;
    const archived = await Expense.findByIdAndUpdate(
      id,
      {
        $set: {
          isArchived: true,
          archivedAt: new Date(),
          archivedBy: userId,
          updatedBy: userId,
        },
      },
      { returnDocument: 'after' }
    )
      .populate('createdBy', 'username email')
      .populate('updatedBy', 'username email')
      .populate('archivedBy', 'username email')
      .populate('editHistory.editedBy', 'username email');

    return res.status(200).json({
      success: true,
      message: `Expense "${archived.title}" archived. Audit history preserved.`,
      data: serializeExpense(archived),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/expenses/:id/restore
 * Restores an archived expense while preserving full editHistory.
 */
const restoreExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidExpenseId',
        message: 'Invalid expense ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Expense.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'ExpenseNotFound',
        message: 'Expense not found.',
      });
    }
    if (!existing.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'ExpenseNotArchived',
        message: `Expense "${existing.title}" is already active.`,
      });
    }

    const userId = req.user?._id || req.user?.id || null;
    const restored = await Expense.findByIdAndUpdate(
      id,
      {
        $set: {
          isArchived: false,
          archivedAt: null,
          archivedBy: null,
          updatedBy: userId,
        },
      },
      { returnDocument: 'after' }
    )
      .populate('createdBy', 'username email')
      .populate('updatedBy', 'username email')
      .populate('archivedBy', 'username email')
      .populate('editHistory.editedBy', 'username email');

    return res.status(200).json({
      success: true,
      message: `Expense "${restored.title}" restored successfully.`,
      data: serializeExpense(restored),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getExpenses,
  getExpenseCategories,
  getExpenseSummary,
  getExpenseById,
  createExpense,
  updateExpense,
  archiveExpense,
  restoreExpense,
  buildExpenseFilter,
  serializeExpense,
  DEFAULT_CATEGORIES,
  PAYMENT_METHODS,
};
