const mongoose = require('mongoose');
const { Customer, Sale } = require('../models');
const { serializeSale } = require('./saleController');
const { parseDateRange } = require('../utils/dateRange');
const { validateGstin } = require('../utils/tax');
const { isValidStateCode } = require('../utils/indianStates');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const PAYMENT_METHODS = Sale.PAYMENT_METHODS || ['CASH', 'UPI', 'CARD', 'OTHER'];

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);
const normalizePhone = Customer.normalizePhone || ((raw = '') => String(raw || '').trim());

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

const serializeDuplicateMatch = (doc) => ({
  id: String(doc._id || doc.id),
  name: doc.name,
  phone: doc.phone || '',
  email: doc.email || '',
  isArchived: Boolean(doc.isArchived),
});

const serializeCustomer = (doc, stats = null) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);

  const totalOrders = Number(stats?.totalOrders ?? obj.totalOrders ?? 0);
  const totalSpending = roundMoney(stats?.totalSpending ?? obj.totalSpending ?? 0);
  const averageOrderValue = totalOrders > 0 ? roundMoney(totalSpending / totalOrders) : 0;

  return {
    id,
    _id: id,
    name: obj.name,
    phone: obj.phone || '',
    phoneNormalized: obj.phoneNormalized || '',
    email: obj.email || '',
    address: obj.address || '',
    gstin: obj.gstin || '',
    stateCode: obj.stateCode || '',
    notes: obj.notes || '',
    isArchived: Boolean(obj.isArchived),
    archivedAt: obj.archivedAt || null,
    totalOrders,
    totalSpending,
    averageOrderValue,
    lastPurchaseDate: stats?.lastPurchaseDate ?? obj.lastPurchaseDate ?? null,
    firstPurchaseDate: stats?.firstPurchaseDate ?? obj.firstPurchaseDate ?? null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

const validateCustomerFields = (body = {}, { isUpdate = false } = {}) => {
  const updates = {};
  const { name, phone, email, address, gstin, stateCode, notes } = body;

  if (!isUpdate || name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
      return { error: 'Customer name must be between 2 and 100 characters.' };
    }
    updates.name = name.trim();
  }

  if (phone !== undefined) {
    if (phone !== null && typeof phone !== 'string') {
      return { error: 'Phone number must be a string.' };
    }
    const clean = phone ? phone.trim() : '';
    if (clean.length > 30) return { error: 'Phone number cannot exceed 30 characters.' };
    updates.phone = clean;
    updates.phoneNormalized = normalizePhone(clean);
  }

  if (email !== undefined) {
    if (email !== null && typeof email !== 'string') {
      return { error: 'Email must be a string.' };
    }
    const clean = email ? email.trim().toLowerCase() : '';
    if (clean.length > 120) return { error: 'Email cannot exceed 120 characters.' };
    if (clean && !EMAIL_RE.test(clean)) return { error: 'Please provide a valid email address.' };
    updates.email = clean;
  }

  if (address !== undefined) {
    if (address !== null && typeof address !== 'string') {
      return { error: 'Address must be a string.' };
    }
    const clean = address ? address.trim() : '';
    if (clean.length > 300) return { error: 'Address cannot exceed 300 characters.' };
    updates.address = clean;
  }

  if (gstin !== undefined) {
    if (gstin !== null && typeof gstin !== 'string') {
      return { error: 'Customer GSTIN must be a string.' };
    }
    const gstinCheck = validateGstin(gstin);
    if (gstinCheck.error) return { error: gstinCheck.error };
    updates.gstin = gstinCheck.value;
    if (updates.gstin && stateCode === undefined) {
      updates.stateCode = gstinCheck.stateCode;
    }
  }

  if (stateCode !== undefined) {
    if (stateCode !== null && typeof stateCode !== 'string') {
      return { error: 'State code must be a string.' };
    }
    const cleanState = stateCode ? stateCode.trim() : '';
    if (cleanState && !isValidStateCode(cleanState)) {
      return { error: `Invalid Indian state code "${cleanState}".` };
    }
    updates.stateCode = cleanState;
  }

  if (updates.gstin && updates.stateCode && updates.gstin.slice(0, 2) !== updates.stateCode) {
    return {
      error: `Customer state code (${updates.stateCode}) does not match GSTIN prefix (${updates.gstin.slice(0, 2)}).`,
    };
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

const findPhoneDuplicates = async (phoneNormalized, excludeId = null) => {
  if (!phoneNormalized) return [];
  const filter = { phoneNormalized };
  if (excludeId && isValidObjectId(excludeId)) {
    filter._id = { $ne: new mongoose.Types.ObjectId(excludeId) };
  }
  const matches = await Customer.find(filter)
    .select('name phone email isArchived')
    .sort({ isArchived: 1, name: 1 })
    .limit(10)
    .lean();
  return Array.isArray(matches) ? matches : [];
};

const fetchCustomerStatsMap = async (customerIds) => {
  const statsMap = new Map();
  if (!Array.isArray(customerIds) || customerIds.length === 0) return statsMap;

  const rows = await Sale.aggregate([
    {
      $match: {
        customerId: { $in: customerIds },
        status: 'COMPLETED',
      },
    },
    {
      $group: {
        _id: '$customerId',
        totalOrders: { $sum: 1 },
        totalSpending: { $sum: { $ifNull: ['$total', 0] } },
        lastPurchaseDate: { $max: '$saleDate' },
        firstPurchaseDate: { $min: '$saleDate' },
      },
    },
  ]);

  (rows || []).forEach((row) => statsMap.set(String(row._id), row));
  return statsMap;
};

/**
 * Shared dashboard/summary helper (uses completed sales only).
 */
const computeCustomerSummary = async () => {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

  const [totalActiveCustomers, totalArchivedCustomers, newCustomersThisMonth, repeatAgg] =
    await Promise.all([
      Customer.countDocuments({ isArchived: { $ne: true } }),
      Customer.countDocuments({ isArchived: true }),
      Customer.countDocuments({ createdAt: { $gte: startOfMonth } }),
      Sale.aggregate([
        {
          $match: {
            customerId: { $type: 'objectId' },
            status: 'COMPLETED',
          },
        },
        {
          $group: {
            _id: '$customerId',
            orderCount: { $sum: 1 },
          },
        },
        {
          $match: {
            orderCount: { $gte: 2 },
          },
        },
        {
          $count: 'repeatCustomerCount',
        },
      ]),
    ]);

  const repeatCustomerCount = repeatAgg?.[0]?.repeatCustomerCount || 0;

  return {
    totalActiveCustomers: totalActiveCustomers || 0,
    totalArchivedCustomers: totalArchivedCustomers || 0,
    newCustomersThisMonth: newCustomersThisMonth || 0,
    repeatCustomerCount,
  };
};

/**
 * GET /api/customers/summary
 */
const getCustomersSummary = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;
    const data = await computeCustomerSummary();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/customers/check-phone?phone=...&excludeId=...
 * Pre-submit duplicate-phone check honoring Indian country-code normalization.
 */
const checkPhoneDuplicate = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const rawPhone = typeof req.query.phone === 'string' ? req.query.phone.trim() : '';
    const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId.trim() : null;
    const normalized = normalizePhone(rawPhone);

    if (!normalized) {
      return res.status(200).json({
        success: true,
        data: { phoneNormalized: '', hasDuplicates: false, matches: [] },
      });
    }

    const matches = await findPhoneDuplicates(normalized, excludeId);
    return res.status(200).json({
      success: true,
      data: {
        phoneNormalized: normalized,
        hasDuplicates: matches.length > 0,
        matches: matches.map(serializeDuplicateMatch),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/customers
 * Supports global sorting by name, created date, spending, order count, or last purchase date.
 */
const getCustomers = async (req, res, next) => {
  try {
    if (!ensureDbConnected(res)) return;

    const {
      search = '',
      archivedOnly = 'false',
      includeArchived = 'false',
      sort = 'name_asc',
      page: rawPage = DEFAULT_PAGE,
      limit: rawLimit = DEFAULT_LIMIT,
    } = req.query;

    const page = Math.max(1, parseInt(rawPage, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(rawLimit, 10) || DEFAULT_LIMIT));
    const skip = (page - 1) * limit;
    const filter = {};

    if (String(archivedOnly).toLowerCase() === 'true') {
      filter.isArchived = true;
    } else if (String(includeArchived).toLowerCase() !== 'true') {
      filter.isArchived = { $ne: true };
    }

    const trimmedSearch = String(search).trim();
    if (trimmedSearch) {
      const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
      const orClauses = [{ name: rx }, { phone: rx }, { email: rx }];
      const normSearch = normalizePhone(trimmedSearch);
      if (normSearch && normSearch !== trimmedSearch) {
        orClauses.push({ phoneNormalized: new RegExp(escapeRegex(normSearch), 'i') });
      }
      filter.$or = orClauses;
    }

    const statSortedModes = ['spend_desc', 'orders_desc', 'recent_purchase'];
    if (statSortedModes.includes(sort)) {
      const sortStage =
        sort === 'spend_desc'
          ? { totalSpending: -1, totalOrders: -1, name: 1 }
          : sort === 'orders_desc'
          ? { totalOrders: -1, totalSpending: -1, name: 1 }
          : { lastPurchaseDate: -1, name: 1 };

      const [result] = await Customer.aggregate([
        { $match: filter },
        {
          $lookup: {
            from: Sale.collection.name,
            let: { cid: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$customerId', '$$cid'] },
                      { $eq: ['$status', 'COMPLETED'] },
                    ],
                  },
                },
              },
              {
                $group: {
                  _id: null,
                  totalOrders: { $sum: 1 },
                  totalSpending: { $sum: { $ifNull: ['$total', 0] } },
                  lastPurchaseDate: { $max: '$saleDate' },
                  firstPurchaseDate: { $min: '$saleDate' },
                },
              },
            ],
            as: 'salesStats',
          },
        },
        {
          $addFields: {
            _stats: { $arrayElemAt: ['$salesStats', 0] },
          },
        },
        {
          $addFields: {
            totalOrders: { $ifNull: ['$_stats.totalOrders', 0] },
            totalSpending: { $ifNull: ['$_stats.totalSpending', 0] },
            lastPurchaseDate: { $ifNull: ['$_stats.lastPurchaseDate', null] },
            firstPurchaseDate: { $ifNull: ['$_stats.firstPurchaseDate', null] },
          },
        },
        { $sort: sortStage },
        {
          $facet: {
            meta: [{ $count: 'total' }],
            docs: [{ $skip: skip }, { $limit: limit }, { $project: { salesStats: 0, _stats: 0 } }],
          },
        },
      ]);

      const total = result?.meta?.[0]?.total || 0;
      const docs = result?.docs || [];
      const totalPages = Math.max(1, Math.ceil(total / limit));

      return res.status(200).json({
        success: true,
        data: docs.map((doc) => serializeCustomer(doc)),
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      });
    }

    const sortMap = {
      name_asc: { name: 1 },
      name_desc: { name: -1 },
      createdAt_desc: { createdAt: -1 },
      updatedAt_desc: { updatedAt: -1 },
    };
    const sortObj = sortMap[sort] || sortMap.name_asc;

    const [total, docs] = await Promise.all([
      Customer.countDocuments(filter),
      Customer.find(filter)
        .collation({ locale: 'en', strength: 2 })
        .sort(sortObj)
        .skip(skip)
        .limit(limit),
    ]);

    const statsMap = await fetchCustomerStatsMap(docs.map((d) => d._id));
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map((doc) => serializeCustomer(doc, statsMap.get(String(doc._id)))),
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
 * GET /api/customers/:id
 */
const getCustomerById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCustomerId',
        message: 'Invalid customer ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const customer = await Customer.findById(id);
    if (!customer) {
      return res.status(404).json({
        success: false,
        error: 'CustomerNotFound',
        message: 'Customer not found.',
      });
    }

    const statsMap = await fetchCustomerStatsMap([customer._id]);
    return res.status(200).json({
      success: true,
      data: serializeCustomer(customer, statsMap.get(String(customer._id))),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/customers/:id/sales
 * Paginated completed purchase history for a customer (preserves historical snapshots).
 */
const getCustomerSales = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCustomerId',
        message: 'Invalid customer ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const customer = await Customer.findById(id).select('_id name isArchived');
    if (!customer) {
      return res.status(404).json({
        success: false,
        error: 'CustomerNotFound',
        message: 'Customer not found.',
      });
    }

    const {
      paymentMethod = '',
      page: rawPage = DEFAULT_PAGE,
      limit: rawLimit = DEFAULT_LIMIT,
    } = req.query;

    const page = Math.max(1, parseInt(rawPage, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(rawLimit, 10) || DEFAULT_LIMIT));
    const skip = (page - 1) * limit;

    const filter = {
      customerId: customer._id,
      status: 'COMPLETED',
    };

    const normalizedMethod = String(paymentMethod).trim().toUpperCase();
    if (normalizedMethod && normalizedMethod !== 'ALL') {
      if (!PAYMENT_METHODS.includes(normalizedMethod)) {
        return res.status(400).json({
          success: false,
          error: 'ValidationError',
          message: `Invalid payment method filter. Allowed: ${PAYMENT_METHODS.join(', ')}.`,
        });
      }
      filter.paymentMethod = normalizedMethod;
    }

    if (req.query.startDate || req.query.endDate) {
      const range = parseDateRange(req.query);
      if (range.error) {
        return res.status(400).json({
          success: false,
          error: range.errorType,
          message: range.error,
        });
      }
      if (range.dateFilter) filter.saleDate = range.dateFilter;
    }

    const [total, docs] = await Promise.all([
      Sale.countDocuments(filter),
      Sale.find(filter)
        .sort({ saleDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('createdBy', 'username email'),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map(serializeSale),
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
 * POST /api/customers
 */
const createCustomer = async (req, res, next) => {
  try {
    const { updates, error } = validateCustomerFields(req.body, { isUpdate: false });
    if (error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: error,
      });
    }
    if (!ensureDbConnected(res)) return;

    const allowDuplicatePhone = Boolean(req.body?.allowDuplicatePhone);
    if (updates.phoneNormalized && !allowDuplicatePhone) {
      const matches = await findPhoneDuplicates(updates.phoneNormalized);
      if (matches.length > 0) {
        const hasArchived = matches.some((m) => m.isArchived);
        return res.status(409).json({
          success: false,
          error: 'DuplicatePhone',
          message: hasArchived
            ? 'A customer (including an archived record) already uses this phone number. Restore the existing record or confirm creating a separate profile.'
            : 'Another customer already uses this phone number. Confirm if this is a shared family/office number to continue.',
          matches: matches.map(serializeDuplicateMatch),
        });
      }
    }

    const customer = await Customer.create(updates);
    return res.status(201).json({
      success: true,
      message: `Customer "${customer.name}" created successfully.`,
      data: serializeCustomer(customer),
    });
  } catch (error) {
    if (error?.name === 'ValidationError') {
      const msg = Object.values(error.errors || {})[0]?.message || 'Invalid customer data.';
      return res.status(400).json({ success: false, error: 'ValidationError', message: msg });
    }
    return next(error);
  }
};

/**
 * PUT /api/customers/:id
 * Updates profile fields only — never alters historical Sale snapshots.
 */
const updateCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCustomerId',
        message: 'Invalid customer ID format.',
      });
    }

    const { updates, error } = validateCustomerFields(req.body, { isUpdate: true });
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
        message: 'Provide at least one customer field to update.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Customer.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'CustomerNotFound',
        message: 'Customer not found.',
      });
    }

    const allowDuplicatePhone = Boolean(req.body?.allowDuplicatePhone);
    if (
      updates.phoneNormalized !== undefined &&
      updates.phoneNormalized &&
      !allowDuplicatePhone
    ) {
      const matches = await findPhoneDuplicates(updates.phoneNormalized, id);
      if (matches.length > 0) {
        return res.status(409).json({
          success: false,
          error: 'DuplicatePhone',
          message:
            'Another customer already uses this phone number. Confirm if this is a shared family/office number to save.',
          matches: matches.map(serializeDuplicateMatch),
        });
      }
    }

    const updated = await Customer.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    const statsMap = await fetchCustomerStatsMap([updated._id]);
    return res.status(200).json({
      success: true,
      message: `Customer "${updated.name}" updated. Historical invoice snapshots remain unchanged.`,
      data: serializeCustomer(updated, statsMap.get(String(updated._id))),
    });
  } catch (error) {
    if (error?.name === 'ValidationError') {
      const msg = Object.values(error.errors || {})[0]?.message || 'Invalid customer data.';
      return res.status(400).json({ success: false, error: 'ValidationError', message: msg });
    }
    return next(error);
  }
};

/**
 * DELETE /api/customers/:id
 * Soft-archive customer (preserves all historical sales & snapshots).
 */
const archiveCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCustomerId',
        message: 'Invalid customer ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const customer = await Customer.findById(id);
    if (!customer) {
      return res.status(404).json({
        success: false,
        error: 'CustomerNotFound',
        message: 'Customer not found.',
      });
    }
    if (customer.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'AlreadyArchived',
        message: `Customer "${customer.name}" is already archived.`,
      });
    }

    const archived = await Customer.findByIdAndUpdate(
      id,
      { $set: { isArchived: true, archivedAt: new Date() } },
      { returnDocument: 'after' }
    );

    const statsMap = await fetchCustomerStatsMap([archived._id]);
    return res.status(200).json({
      success: true,
      message: `Customer "${archived.name}" archived. Historical sales records remain preserved.`,
      data: serializeCustomer(archived, statsMap.get(String(archived._id))),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/customers/:id/restore
 */
const restoreCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidCustomerId',
        message: 'Invalid customer ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const customer = await Customer.findById(id);
    if (!customer) {
      return res.status(404).json({
        success: false,
        error: 'CustomerNotFound',
        message: 'Customer not found.',
      });
    }
    if (!customer.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'CustomerNotArchived',
        message: `Customer "${customer.name}" is already active.`,
      });
    }

    const restored = await Customer.findByIdAndUpdate(
      id,
      { $set: { isArchived: false, archivedAt: null } },
      { returnDocument: 'after' }
    );

    const statsMap = await fetchCustomerStatsMap([restored._id]);
    return res.status(200).json({
      success: true,
      message: `Customer "${restored.name}" restored successfully.`,
      data: serializeCustomer(restored, statsMap.get(String(restored._id))),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getCustomers,
  getCustomersSummary,
  checkPhoneDuplicate,
  getCustomerById,
  getCustomerSales,
  createCustomer,
  updateCustomer,
  archiveCustomer,
  restoreCustomer,
  computeCustomerSummary,
  serializeCustomer,
  normalizePhone,
};
