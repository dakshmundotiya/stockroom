const mongoose = require('mongoose');

const NOTIFICATION_TYPES = ['LOW_STOCK', 'OUT_OF_STOCK', 'RESTOCKED'];
const NOTIFICATION_SEVERITIES = ['warning', 'critical', 'info'];
const NOTIFICATION_SOURCES = [
  'SALE',
  'STOCK_ADJUSTMENT',
  'PURCHASE',
  'PRODUCT_CREATE',
  'THRESHOLD_UPDATE',
  'PRODUCT_RESTORE',
  'PRODUCT_ARCHIVE',
  'CATEGORY_RENAME',
  'RECOVERY_WORKER',
];

/**
 * Notification Schema — Persistent stock alerts & restock notices.
 *
 * Key invariants:
 * - At most ONE active alert (LOW_STOCK or OUT_OF_STOCK) per product globally,
 *   enforced by the partial unique index on { productId: 1 } where isActive: true.
 * - RESTOCKED notices are immutable one-shot historical events (isActive: false)
 *   with expiresAt populated at creation and deduplicated via unique partial eventKey.
 * - Ongoing active alerts keep expiresAt: null so MongoDB TTL never removes them.
 * - productSnapshot intentionally excludes costPrice, margins, supplier pricing, and PII.
 */
const notificationSchema = new mongoose.Schema(
  {
    recipientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    type: {
      type: String,
      required: [true, 'Notification type is required'],
      enum: {
        values: NOTIFICATION_TYPES,
        message: '"{VALUE}" is not a valid notification type',
      },
      index: true,
    },
    severity: {
      type: String,
      enum: {
        values: NOTIFICATION_SEVERITIES,
        message: '"{VALUE}" is not a valid notification severity',
      },
      default: 'warning',
    },
    title: {
      type: String,
      required: [true, 'Notification title is required'],
      trim: true,
      maxlength: [140, 'Notification title cannot exceed 140 characters'],
    },
    message: {
      type: String,
      required: [true, 'Notification message is required'],
      trim: true,
      maxlength: [500, 'Notification message cannot exceed 500 characters'],
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
      index: true,
    },
    productSnapshot: {
      name: { type: String, trim: true, default: '', maxlength: 120 },
      sku: { type: String, trim: true, default: '', maxlength: 64 },
      category: { type: String, trim: true, default: '', maxlength: 60 },
      quantity: { type: Number, default: 0 },
      previousQuantity: { type: Number, default: null },
      lowStockThreshold: { type: Number, default: 5 },
    },
    source: {
      type: String,
      required: [true, 'Notification source is required'],
      enum: {
        values: NOTIFICATION_SOURCES,
        message: '"{VALUE}" is not a valid notification source',
      },
    },
    referenceId: {
      type: String,
      trim: true,
      default: '',
      maxlength: [120, 'Reference ID cannot exceed 120 characters'],
    },
    actionUrl: {
      type: String,
      trim: true,
      default: '/low-stock',
      maxlength: [240, 'Action URL cannot exceed 240 characters'],
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    productAlertRevision: {
      type: Number,
      default: 0,
      min: 0,
    },
    settingsRevision: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Deterministic idempotency key for one-shot RESTOCKED events
    eventKey: {
      type: String,
      trim: true,
      default: undefined,
      maxlength: [200, 'Event key cannot exceed 200 characters'],
    },
    // TTL expiration (MUST remain null while isActive is true!)
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// 1. At most ONE active alert per product globally (across all backend instances)
notificationSchema.index(
  { productId: 1 },
  {
    name: 'uniq_active_alert_per_product',
    unique: true,
    partialFilterExpression: { isActive: true, productId: { $type: 'objectId' } },
  }
);

// 2. One-shot idempotency for RESTOCKED notifications
notificationSchema.index(
  { eventKey: 1 },
  {
    name: 'uniq_notification_event_key',
    unique: true,
    partialFilterExpression: { eventKey: { $type: 'string' } },
  }
);

// 3. Fast inbox listing & unread-count queries
notificationSchema.index(
  { recipientUserId: 1, isRead: 1, createdAt: -1 },
  { name: 'idx_notif_recipient_read_created' }
);

// 4. TTL automatic cleanup (ignores expiresAt: null so unresolved active alerts never expire)
notificationSchema.index(
  { expiresAt: 1 },
  { name: 'ttl_notif_expires_at', expireAfterSeconds: 0 }
);

const Notification = mongoose.model('Notification', notificationSchema);
Notification.TYPES = NOTIFICATION_TYPES;
Notification.SEVERITIES = NOTIFICATION_SEVERITIES;
Notification.SOURCES = NOTIFICATION_SOURCES;

module.exports = Notification;
