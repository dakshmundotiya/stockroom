const mongoose = require('mongoose');
const { Notification } = require('../models');

const VALID_STATUSES = new Set(['all', 'unread', 'read']);
const VALID_TYPES = new Set(['all', 'LOW_STOCK', 'OUT_OF_STOCK', 'RESTOCKED']);
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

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

const getAuthenticatedUserId = (req) => req?.user?._id || req?.user?.id || null;

const buildOwnershipFilter = (userId) => ({
  $or: [{ recipientUserId: userId }, { recipientUserId: null }],
});

/**
 * Safe public serializer for Notification documents.
 * Intentionally omits internal concurrency/dedupe fields (eventKey, productAlertRevision,
 * settingsRevision, recipientUserId, __v) and never exposes cost/margin/supplier/PII data.
 */
const serializeNotification = (doc) => {
  if (!doc) return null;
  const snap = doc.productSnapshot || {};
  return {
    id: String(doc._id),
    type: doc.type,
    severity: doc.severity || 'warning',
    title: doc.title || '',
    message: doc.message || '',
    productId: doc.productId ? String(doc.productId) : null,
    productSnapshot: {
      name: snap.name || '',
      sku: snap.sku || '',
      category: snap.category || '',
      quantity: Number(snap.quantity ?? 0),
      previousQuantity: snap.previousQuantity !== undefined ? snap.previousQuantity : null,
      lowStockThreshold: Number(snap.lowStockThreshold ?? 5),
    },
    source: doc.source,
    referenceId: doc.referenceId || '',
    actionUrl: doc.actionUrl || '/low-stock',
    isRead: Boolean(doc.isRead),
    readAt: doc.readAt || null,
    isActive: Boolean(doc.isActive),
    resolvedAt: doc.resolvedAt || null,
    expiresAt: doc.expiresAt || null,
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
};

/**
 * Fetch up to `limit` (default 5) latest unread notifications and total unread count
 * scoped to the given user (plus global recipientUserId: null notifications).
 */
const fetchDashboardUnreadNotifications = async (userId, limit = 5) => {
  if (!userId) {
    return { unreadNotifications: [], unreadNotificationCount: 0 };
  }
  const safeLimit = Math.min(20, Math.max(1, Number(limit) || 5));
  const unreadFilter = {
    ...buildOwnershipFilter(userId),
    isRead: false,
  };

  const [docs, unreadNotificationCount] = await Promise.all([
    Notification.find(unreadFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit),
    Notification.countDocuments(unreadFilter),
  ]);

  return {
    unreadNotifications: (docs || []).map(serializeNotification),
    unreadNotificationCount: Number(unreadNotificationCount || 0),
  };
};

const parseStrictPositiveInt = (raw) => {
  if (raw === undefined || raw === null || raw === '') return { valid: true, value: null };
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return { valid: false, value: null };
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < 1) return { valid: false, value: null };
  return { valid: true, value: num };
};

/**
 * GET /api/notifications
 * List notifications accessible to the authenticated user with pagination and filtering.
 */
const getNotifications = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'AuthenticationRequired',
        message: 'Authentication required.',
      });
    }

    const rawStatus = req.query?.status !== undefined ? String(req.query.status).trim().toLowerCase() : 'all';
    if (!VALID_STATUSES.has(rawStatus)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Invalid status filter. Allowed values: all, unread, read.',
      });
    }

    const rawTypeInput = req.query?.type !== undefined ? String(req.query.type).trim() : 'all';
    const normalizedType = rawTypeInput.toLowerCase() === 'all' ? 'all' : rawTypeInput.toUpperCase();
    if (!VALID_TYPES.has(normalizedType)) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'Invalid type filter. Allowed values: all, LOW_STOCK, OUT_OF_STOCK, RESTOCKED.',
      });
    }

    const parsedPage = parseStrictPositiveInt(req.query?.page);
    if (!parsedPage.valid) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'page must be a positive whole number.',
      });
    }

    const parsedLimit = parseStrictPositiveInt(req.query?.limit);
    if (!parsedLimit.valid) {
      return res.status(400).json({
        success: false,
        error: 'ValidationError',
        message: 'limit must be a positive whole number.',
      });
    }

    const page = parsedPage.value || 1;
    const limit = Math.min(MAX_LIMIT, parsedLimit.value || DEFAULT_LIMIT);
    const skip = (page - 1) * limit;

    if (!ensureDbConnected(res)) return;

    const ownershipFilter = buildOwnershipFilter(userId);
    const filter = { ...ownershipFilter };

    if (rawStatus === 'unread') filter.isRead = false;
    else if (rawStatus === 'read') filter.isRead = true;

    if (normalizedType !== 'all') filter.type = normalizedType;

    const [docs, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit),
      Notification.countDocuments(filter),
      Notification.countDocuments({ ...ownershipFilter, isRead: false }),
    ]);

    const totalPages = Math.max(1, Math.ceil((total || 0) / limit));

    return res.status(200).json({
      success: true,
      data: (docs || []).map(serializeNotification),
      unreadCount: Number(unreadCount || 0),
      pagination: {
        page,
        limit,
        total: Number(total || 0),
        totalPages,
        hasNextPage: page < totalPages && (total || 0) > 0,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/notifications/unread-count
 * Returns unread notification count and active alert count for the authenticated user.
 */
const getUnreadCount = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'AuthenticationRequired',
        message: 'Authentication required.',
      });
    }

    if (!ensureDbConnected(res)) return;

    const ownershipFilter = buildOwnershipFilter(userId);
    const [unreadCount, activeAlertCount] = await Promise.all([
      Notification.countDocuments({ ...ownershipFilter, isRead: false }),
      Notification.countDocuments({ ...ownershipFilter, isActive: true }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        unreadCount: Number(unreadCount || 0),
        activeAlertCount: Number(activeAlertCount || 0),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/notifications/:id/read
 * Marks a single user-accessible notification as read (idempotent).
 */
const markAsRead = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'AuthenticationRequired',
        message: 'Authentication required.',
      });
    }

    const { id } = req.params || {};
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: 'InvalidId',
        message: 'Invalid notification ID format.',
      });
    }

    if (!ensureDbConnected(res)) return;

    const ownershipFilter = buildOwnershipFilter(userId);
    const now = new Date();

    let doc = await Notification.findOneAndUpdate(
      { _id: id, ...ownershipFilter, isRead: false },
      { $set: { isRead: true, readAt: now } },
      { returnDocument: 'after' }
    );

    if (!doc) {
      doc = await Notification.findOne({ _id: id, ...ownershipFilter });
      if (!doc) {
        return res.status(404).json({
          success: false,
          error: 'NotificationNotFound',
          message: 'Notification not found.',
        });
      }
    }

    const unreadCount = await Notification.countDocuments({ ...ownershipFilter, isRead: false });

    return res.status(200).json({
      success: true,
      data: serializeNotification(doc),
      unreadCount: Number(unreadCount || 0),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * PATCH /api/notifications/read-all
 * Marks all unread user-accessible notifications as read.
 */
const markAllAsRead = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'AuthenticationRequired',
        message: 'Authentication required.',
      });
    }

    if (!ensureDbConnected(res)) return;

    const ownershipFilter = buildOwnershipFilter(userId);
    const now = new Date();

    const result = await Notification.updateMany(
      { ...ownershipFilter, isRead: false },
      { $set: { isRead: true, readAt: now } }
    );

    return res.status(200).json({
      success: true,
      data: {
        modifiedCount: Number(result?.modifiedCount ?? 0),
        unreadCount: 0,
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  serializeNotification,
  buildOwnershipFilter,
  fetchDashboardUnreadNotifications,
};
