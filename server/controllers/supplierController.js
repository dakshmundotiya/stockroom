const mongoose = require('mongoose');
const { Supplier, Purchase } = require('../models');

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const EMAIL_RE = /^\S+@\S+\.\S+$/;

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

const findSupplierByName = (name, excludeId = null) => {
  const query = { name: String(name).trim() };
  if (excludeId) query._id = { $ne: excludeId };
  return Supplier.findOne(query).collation({ locale: 'en', strength: 2 });
};

const serializeSupplier = (doc, stats = null) => {
  if (!doc) return null;
  const obj = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const id = String(obj._id || obj.id);
  return {
    id,
    _id: id,
    name: obj.name,
    contactPerson: obj.contactPerson || '',
    phone: obj.phone || '',
    email: obj.email || '',
    address: obj.address || '',
    notes: obj.notes || '',
    isArchived: Boolean(obj.isArchived),
    archivedAt: obj.archivedAt || null,
    receivedPurchaseCount: stats?.receivedPurchaseCount ?? 0,
    draftPurchaseCount: stats?.draftPurchaseCount ?? 0,
    totalPurchaseValue: roundMoney(stats?.totalPurchaseValue ?? 0),
    lastPurchaseDate: stats?.lastPurchaseDate || null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

const validateSupplierFields = (body = {}, { isUpdate = false } = {}) => {
  const updates = {};
  const { name, contactPerson, phone, email, address, notes } = body;

  if (!isUpdate || name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 120) {
      return { error: 'Supplier name must be between 2 and 120 characters.' };
    }
    updates.name = name.trim();
  }

  if (contactPerson !== undefined) {
    if (contactPerson !== null && typeof contactPerson !== 'string') {
      return { error: 'Contact person must be a string.' };
    }
    const clean = contactPerson ? contactPerson.trim() : '';
    if (clean.length > 100) return { error: 'Contact person cannot exceed 100 characters.' };
    updates.contactPerson = clean;
  }

  if (phone !== undefined) {
    if (phone !== null && typeof phone !== 'string') {
      return { error: 'Phone number must be a string.' };
    }
    const clean = phone ? phone.trim() : '';
    if (clean.length > 30) return { error: 'Phone number cannot exceed 30 characters.' };
    updates.phone = clean;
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
 * GET /api/suppliers
 */
const getSuppliers = async (req, res, next) => {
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
    const filter = {};

    if (String(archivedOnly).toLowerCase() === 'true') {
      filter.isArchived = true;
    } else if (String(includeArchived).toLowerCase() !== 'true') {
      filter.isArchived = { $ne: true };
    }

    const trimmedSearch = String(search).trim();
    if (trimmedSearch) {
      const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
      filter.$or = [{ name: rx }, { contactPerson: rx }, { phone: rx }, { email: rx }];
    }

    const sortMap = {
      name_asc: { name: 1 },
      name_desc: { name: -1 },
      createdAt_desc: { createdAt: -1 },
      updatedAt_desc: { updatedAt: -1 },
    };
    const sortObj = sortMap[sort] || sortMap.name_asc;
    const skip = (page - 1) * limit;

    const [total, docs] = await Promise.all([
      Supplier.countDocuments(filter),
      Supplier.find(filter).sort(sortObj).skip(skip).limit(limit),
    ]);

    const supplierIds = docs.map((d) => d._id);
    const statsMap = new Map();
    if (supplierIds.length > 0) {
      const aggRows = await Purchase.aggregate([
        { $match: { supplierId: { $in: supplierIds } } },
        {
          $group: {
            _id: '$supplierId',
            receivedPurchaseCount: {
              $sum: { $cond: [{ $eq: ['$status', 'RECEIVED'] }, 1, 0] },
            },
            draftPurchaseCount: {
              $sum: { $cond: [{ $eq: ['$status', 'DRAFT'] }, 1, 0] },
            },
            totalPurchaseValue: {
              $sum: {
                $cond: [
                  { $eq: ['$status', 'RECEIVED'] },
                  { $ifNull: ['$totalAmount', 0] },
                  0,
                ],
              },
            },
            lastPurchaseDate: {
              $max: {
                $cond: [{ $eq: ['$status', 'RECEIVED'] }, '$purchaseDate', null],
              },
            },
          },
        },
      ]);
      aggRows.forEach((row) => statsMap.set(String(row._id), row));
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map((doc) => serializeSupplier(doc, statsMap.get(String(doc._id)))),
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
 * GET /api/suppliers/:id
 */
const getSupplierById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSupplierId',
        message: 'Invalid supplier ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const supplier = await Supplier.findById(id);
    if (!supplier) {
      return res.status(404).json({
        success: false,
        error: 'SupplierNotFound',
        message: 'Supplier not found.',
      });
    }

    const aggRows = await Purchase.aggregate([
      { $match: { supplierId: supplier._id } },
      {
        $group: {
          _id: '$supplierId',
          receivedPurchaseCount: {
            $sum: { $cond: [{ $eq: ['$status', 'RECEIVED'] }, 1, 0] },
          },
          draftPurchaseCount: {
            $sum: { $cond: [{ $eq: ['$status', 'DRAFT'] }, 1, 0] },
          },
          totalPurchaseValue: {
            $sum: {
              $cond: [
                { $eq: ['$status', 'RECEIVED'] },
                { $ifNull: ['$totalAmount', 0] },
                0,
              ],
            },
          },
          lastPurchaseDate: {
            $max: {
              $cond: [{ $eq: ['$status', 'RECEIVED'] }, '$purchaseDate', null],
            },
          },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      data: serializeSupplier(supplier, aggRows[0] || null),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/suppliers/:id/purchases
 */
const getSupplierPurchases = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSupplierId',
        message: 'Invalid supplier ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const supplier = await Supplier.findById(id);
    if (!supplier) {
      return res.status(404).json({
        success: false,
        error: 'SupplierNotFound',
        message: 'Supplier not found.',
      });
    }

    const page = Math.max(1, parseInt(req.query.page || DEFAULT_PAGE, 10) || DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(req.query.limit || 10, 10) || 10));
    const filter = { supplierId: supplier._id };
    const status = String(req.query.status || '').trim().toUpperCase();
    if (status === 'DRAFT' || status === 'RECEIVED') {
      filter.status = status;
    }

    const skip = (page - 1) * limit;
    const [total, docs] = await Promise.all([
      Purchase.countDocuments(filter),
      Purchase.find(filter)
        .sort({ purchaseDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.status(200).json({
      success: true,
      data: docs.map((p) => ({
        id: String(p._id),
        purchaseNumber: p.purchaseNumber,
        referenceNumber: p.referenceNumber || '',
        purchaseDate: p.purchaseDate,
        status: p.status,
        totalUnits: p.totalUnits,
        lineItemCount: (p.items || []).length,
        totalAmount: roundMoney(p.totalAmount),
        receivedAt: p.receivedAt || null,
      })),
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
 * POST /api/suppliers
 */
const createSupplier = async (req, res, next) => {
  try {
    const { updates, error } = validateSupplierFields(req.body, { isUpdate: false });
    if (error) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: error,
      });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await findSupplierByName(updates.name);
    if (existing) {
      return res.status(409).json({
        success: false,
        error: 'DuplicateSupplier',
        message: existing.isArchived
          ? `Supplier "${updates.name}" already exists in Archived Suppliers. Restore it or choose a different name.`
          : `Supplier "${updates.name}" already exists.`,
      });
    }

    const supplier = await Supplier.create(updates);
    return res.status(201).json({
      success: true,
      message: `Supplier "${supplier.name}" created successfully.`,
      data: serializeSupplier(supplier),
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        success: false,
        error: 'DuplicateSupplier',
        message: 'A supplier with this name already exists.',
      });
    }
    return next(err);
  }
};

/**
 * PUT /api/suppliers/:id
 */
const updateSupplier = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSupplierId',
        message: 'Invalid supplier ID format.',
      });
    }

    const { updates, error } = validateSupplierFields(req.body, { isUpdate: true });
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
        message: 'No valid supplier fields provided for update.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const existing = await Supplier.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'SupplierNotFound',
        message: 'Supplier not found.',
      });
    }

    if (updates.name) {
      const conflict = await findSupplierByName(updates.name, id);
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: 'DuplicateSupplier',
          message: conflict.isArchived
            ? `Supplier "${updates.name}" already exists in Archived Suppliers. Restore it or choose a different name.`
            : `Supplier "${updates.name}" already exists.`,
        });
      }
    }

    const updated = await Supplier.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    return res.status(200).json({
      success: true,
      message: `Supplier "${updated.name}" updated successfully.`,
      data: serializeSupplier(updated),
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        success: false,
        error: 'DuplicateSupplier',
        message: 'A supplier with this name already exists.',
      });
    }
    return next(err);
  }
};

/**
 * DELETE /api/suppliers/:id
 * Soft-archive supplier (preserves historical purchases and snapshots).
 */
const archiveSupplier = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSupplierId',
        message: 'Invalid supplier ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const supplier = await Supplier.findById(id);
    if (!supplier) {
      return res.status(404).json({
        success: false,
        error: 'SupplierNotFound',
        message: 'Supplier not found.',
      });
    }
    if (supplier.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'AlreadyArchived',
        message: `Supplier "${supplier.name}" is already archived.`,
      });
    }

    const archived = await Supplier.findByIdAndUpdate(
      id,
      { $set: { isArchived: true, archivedAt: new Date() } },
      { returnDocument: 'after' }
    );

    return res.status(200).json({
      success: true,
      message: `Supplier "${archived.name}" archived. Historical purchase records remain preserved.`,
      data: serializeSupplier(archived),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/suppliers/:id/restore
 */
const restoreSupplier = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidSupplierId',
        message: 'Invalid supplier ID format.',
      });
    }
    if (!ensureDbConnected(res)) return;

    const supplier = await Supplier.findById(id);
    if (!supplier) {
      return res.status(404).json({
        success: false,
        error: 'SupplierNotFound',
        message: 'Supplier not found.',
      });
    }
    if (!supplier.isArchived) {
      return res.status(409).json({
        success: false,
        error: 'SupplierNotArchived',
        message: `Supplier "${supplier.name}" is already active.`,
      });
    }

    const restored = await Supplier.findByIdAndUpdate(
      id,
      { $set: { isArchived: false, archivedAt: null } },
      { returnDocument: 'after' }
    );

    return res.status(200).json({
      success: true,
      message: `Supplier "${restored.name}" restored successfully.`,
      data: serializeSupplier(restored),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getSuppliers,
  getSupplierById,
  getSupplierPurchases,
  createSupplier,
  updateSupplier,
  archiveSupplier,
  restoreSupplier,
  serializeSupplier,
};
