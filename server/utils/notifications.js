const mongoose = require('mongoose');
const { Product: DefaultProduct, Settings: DefaultSettings, Notification: DefaultNotification } = require('../models');
const { runInTransaction: defaultRunInTransaction, isTransientTransactionError } = require('./transaction');

const DEFAULT_LOW_STOCK_THRESHOLD = 5;
const BATCH_CHUNK_SIZE = 25;
const MAX_RECONCILE_RETRIES = 5; // 6 total attempts max
const BASE_BACKOFF_MS = 30;
const MAX_BACKOFF_MS = 600;
const MS_PER_DAY = 86400000;

const DEFAULT_NOTIFICATION_SETTINGS = {
  lowStockEnabled: true,
  outOfStockEnabled: true,
  restockEnabled: true,
  retentionDays: 90,
};

const RESTOCK_ALLOWED_SOURCES = new Set(['PURCHASE', 'STOCK_ADJUSTMENT']);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sanitizeErrorMessage = (msg) =>
  String(msg || 'Unknown notification error')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_MONGO_URI]')
    .replace(/(password|passwd|pwd)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 300);

/**
 * Bounded exponential backoff with jitter for transient transaction conflicts.
 */
const computeBackoffDelayMs = (attempt, randomFn = Math.random) => {
  const safeAttempt = Math.max(1, Number(attempt) || 1);
  const baseMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * (2 ** (safeAttempt - 1)));
  return baseMs + Math.floor(randomFn() * baseMs);
};

/**
 * Normalize notificationSettings safely without mutating caller objects.
 */
const normalizeNotificationSettings = (raw = {}) => {
  const retDays = Number(raw?.retentionDays);
  return {
    lowStockEnabled:
      raw?.lowStockEnabled !== undefined
        ? Boolean(raw.lowStockEnabled)
        : DEFAULT_NOTIFICATION_SETTINGS.lowStockEnabled,
    outOfStockEnabled:
      raw?.outOfStockEnabled !== undefined
        ? Boolean(raw.outOfStockEnabled)
        : DEFAULT_NOTIFICATION_SETTINGS.outOfStockEnabled,
    restockEnabled:
      raw?.restockEnabled !== undefined
        ? Boolean(raw.restockEnabled)
        : DEFAULT_NOTIFICATION_SETTINGS.restockEnabled,
    retentionDays:
      Number.isInteger(retDays) && retDays >= 7 && retDays <= 365
        ? retDays
        : DEFAULT_NOTIFICATION_SETTINGS.retentionDays,
  };
};

/**
 * Validate partial or full notificationSettings update payload.
 * Clearly reports whether alert-behavior settings changed vs retention-only changes
 * so retentionDays-only updates NEVER increment notificationSettingsRevision.
 */
const validateNotificationSettings = (raw = {}, existing = {}) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'notificationSettings must be an object.' };
  }

  const base = normalizeNotificationSettings(existing);
  const next = { ...base };

  for (const key of ['lowStockEnabled', 'outOfStockEnabled', 'restockEnabled']) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'boolean') {
        return { error: `${key} must be a boolean.` };
      }
      next[key] = raw[key];
    }
  }

  if (raw.retentionDays !== undefined) {
    const parsed = Number(raw.retentionDays);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 7 || parsed > 365) {
      return { error: 'retentionDays must be a whole number between 7 and 365.' };
    }
    next.retentionDays = parsed;
  }

  const behaviorChanged =
    next.lowStockEnabled !== base.lowStockEnabled ||
    next.outOfStockEnabled !== base.outOfStockEnabled ||
    next.restockEnabled !== base.restockEnabled;

  const disabledTypes = [];
  if (base.lowStockEnabled && !next.lowStockEnabled) disabledTypes.push('LOW_STOCK');
  if (base.outOfStockEnabled && !next.outOfStockEnabled) disabledTypes.push('OUT_OF_STOCK');

  const retentionChanged = next.retentionDays !== base.retentionDays;

  return {
    value: next,
    behaviorChanged,
    retentionChanged,
    disabledTypes,
  };
};

/**
 * Compute authoritative active alert target from current Product state + settings.
 *
 * Explicit disabled OUT_OF_STOCK rule:
 * - When outOfStockEnabled === false and lowStockEnabled === true and quantity === 0,
 *   suppress notification completely (return 'NONE') — NO LOW_STOCK fallback!
 * - Any previously active LOW_STOCK alert is resolved because quantity is no longer low-stock.
 */
const computeTargetAlertState = (product, notificationSettings = {}) => {
  if (!product || product.isArchived) return 'NONE';

  const settings = normalizeNotificationSettings(notificationSettings);
  const qty = Number(product.quantity ?? 0);
  const threshold = Number(product.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD);

  if (qty <= 0) {
    return settings.outOfStockEnabled ? 'OUT_OF_STOCK' : 'NONE';
  }
  if (qty <= threshold) {
    return settings.lowStockEnabled ? 'LOW_STOCK' : 'NONE';
  }
  return 'NONE';
};

/**
 * Deterministic idempotency key for one-shot RESTOCKED notifications.
 */
const buildRestockedEventKey = ({ source, sourceId, productId }) => {
  return `RESTOCKED:${String(source || '').toUpperCase()}:${String(sourceId || '').trim()}:${String(productId || '').trim()}`;
};

/**
 * Strict 6-condition eligibility check for RESTOCKED notifications.
 * Never derives previous status from any Notification document.
 */
const isRestockedEligible = (event, notificationSettings = {}) => {
  if (!event || event.committed !== true) return false;
  if (!RESTOCK_ALLOWED_SOURCES.has(String(event.source || '').toUpperCase())) return false;
  if (!event.productId || !event.sourceId) return false;

  const settings = normalizeNotificationSettings(notificationSettings);
  if (!settings.restockEnabled) return false;

  const prevQty = event.previousQuantity;
  const newQty = event.newQuantity;
  const threshold = Number(event.thresholdUsed ?? DEFAULT_LOW_STOCK_THRESHOLD);

  if (!Number.isInteger(prevQty) || !Number.isInteger(newQty)) return false;
  if (newQty <= prevQty) return false; // Must be a genuine positive stock increase
  if (prevQty > threshold) return false; // prevStatus must have been low-stock or out-of-stock
  if (newQty <= threshold) return false; // newStatus must have crossed into in-stock

  return true;
};

const isRetryableReconcileError = (err) => {
  if (!err) return false;
  if (err.errorType === 'SETTINGS_REVISION_STALE') return true;
  if (isTransientTransactionError(err)) return true;
  const name = err.name || '';
  if (name === 'MongoNetworkError' || name === 'MongoPoolClearedError') return true;
  return err.code === 112 || err.code === 11000;
};

const buildAlertCopy = (targetType, product) => {
  const qty = Number(product.quantity ?? 0);
  const threshold = Number(product.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD);
  if (targetType === 'OUT_OF_STOCK') {
    return {
      severity: 'critical',
      title: `Out of stock: ${product.name}`,
      message: `${product.name}${product.sku ? ` (${product.sku})` : ''} has reached 0 units (threshold: ${threshold}).`,
    };
  }
  return {
    severity: 'warning',
    title: `Low stock: ${product.name}`,
    message: `${product.name}${product.sku ? ` (${product.sku})` : ''} has ${qty} ${qty === 1 ? 'unit' : 'units'} left (threshold: ${threshold}).`,
  };
};

const buildSnapshot = (product, previousQuantity = null) => ({
  name: product.name || '',
  sku: product.sku || '',
  category: product.category || '',
  quantity: Number(product.quantity ?? 0),
  previousQuantity: previousQuantity !== undefined ? previousQuantity : null,
  lowStockThreshold: Number(product.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD),
});

const computeExpiryDate = (now, retentionDays) => {
  const safeDays = Math.min(365, Math.max(7, Number(retentionDays) || 90));
  return new Date(now.getTime() + safeDays * MS_PER_DAY);
};

const chunkArray = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
};

/**
 * Dependency-injected Notification Engine Factory.
 * Allows genuine multi-instance concurrency tests with independent Mongoose connections,
 * models, transaction helpers, and retry-safe barrier hooks.
 */
function createNotificationEngine({
  connection = mongoose.connection,
  Product = DefaultProduct,
  Settings = DefaultSettings,
  Notification = DefaultNotification,
  runInTransaction = defaultRunInTransaction,
  maxRetries = MAX_RECONCILE_RETRIES,
  chunkSize = BATCH_CHUNK_SIZE,
  onBeforeFenceClaim = null,
  randomFn = Math.random,
  logger = console,
} = {}) {
  /**
   * Reconcile a single sorted chunk (<= chunkSize products) inside ONE atomic transaction.
   * NEVER creates RESTOCKED notifications — even for RECOVERY_WORKER or PURCHASE sources.
   */
  async function reconcileSingleChunk(chunkIds, { source, referenceId, allowNewAlerts = true }) {
    let attempts = 0;

    while (true) {
      attempts += 1;
      try {
        // Call optional instrumentation hook before transaction fence claim (retry-safe: passes attempt!)
        if (typeof onBeforeFenceClaim === 'function') {
          await onBeforeFenceClaim({ chunkIds, source, referenceId, attempt: attempts });
        }

        const result = await runInTransaction(async (session) => {
          const now = new Date();

          // 1. Ensure Settings singleton exists and read snapshot inside transaction
          const setSnap = await Settings.findOneAndUpdate(
            { singletonKey: 'default' },
            { $setOnInsert: { singletonKey: 'default' } },
            { upsert: true, returnDocument: 'after', session, timestamps: false }
          );
          const settingsRev = Number(setSnap?.notificationSettingsRevision ?? 0);
          const notifSettings = normalizeNotificationSettings(setSnap?.notificationSettings);
          const expiryDate = computeExpiryDate(now, notifSettings.retentionDays);

          // 2. Read all candidate products in deterministic sorted order
          const prodSnaps = await Product.find({ _id: { $in: chunkIds } })
            .sort({ _id: 1 })
            .session(session);
          const prodMap = new Map(prodSnaps.map((p) => [String(p._id), p]));

          // Determine which products need reconciliation
          const missingIds = chunkIds.filter((id) => !prodMap.has(id));
          const dirtyProducts = prodSnaps.filter((p) => {
            const alertRev = Number(p.alertRevision ?? 0);
            const lastProdRev = Number(p.lastReconciledRevision ?? 0);
            const lastSetRev = Number(p.lastReconciledSettingsRevision ?? 0);
            return Boolean(p.notificationReconciliationPending) || alertRev > lastProdRev || lastSetRev < settingsRev;
          });

          // Resolve dangling active alerts for deleted products (if any)
          if (missingIds.length > 0) {
            await Notification.updateMany(
              { productId: { $in: missingIds }, isActive: true },
              { $set: { isActive: false, resolvedAt: now, expiresAt: expiryDate } },
              { session }
            );
          }

          if (dirtyProducts.length === 0) {
            return { reconciledCount: missingIds.length, skippedCount: chunkIds.length - missingIds.length, attempts };
          }

          // 3. CLAIM SETTINGS FENCE (WRITE on Settings singleton prevents write skew across instances)
          const fencedSettings = await Settings.findOneAndUpdate(
            {
              singletonKey: 'default',
              $or: [
                { notificationSettingsRevision: settingsRev },
                ...(settingsRev === 0 ? [{ notificationSettingsRevision: { $exists: false } }] : []),
              ],
            },
            { $inc: { notificationFenceNonce: 1 } },
            { session, timestamps: false, returnDocument: 'after' }
          );

          if (!fencedSettings) {
            const err = new Error('Settings notificationSettingsRevision changed concurrently.');
            err.errorType = 'SETTINGS_REVISION_STALE';
            throw err;
          }

          const activeSettingsRev = Number(fencedSettings.notificationSettingsRevision ?? 0);
          const activeNotifSettings = normalizeNotificationSettings(fencedSettings.notificationSettings);
          const activeExpiryDate = computeExpiryDate(now, activeNotifSettings.retentionDays);

          let reconciledCount = missingIds.length;

          // 4. Process each dirty product in deterministic sorted _id order inside the SAME transaction
          for (const prodSnap of dirtyProducts) {
            const pid = String(prodSnap._id);
            const alertRev = Number(prodSnap.alertRevision ?? 0);
            const lastProdRev = Number(prodSnap.lastReconciledRevision ?? 0);
            const productChanged = alertRev > lastProdRev;

            // CLAIM PRODUCT FENCE (clear notificationReconciliationPending ONLY inside this atomic tx!)
            const fencedProduct = await Product.findOneAndUpdate(
              {
                _id: prodSnap._id,
                $and: [
                  {
                    $or: [
                      { alertRevision: alertRev },
                      ...(alertRev === 0 ? [{ alertRevision: { $exists: false } }] : []),
                    ],
                  },
                  {
                    $or: [
                      { notificationReconciliationPending: true },
                      { lastReconciledRevision: { $lt: alertRev } },
                      { lastReconciledSettingsRevision: { $lt: activeSettingsRev } },
                      { lastReconciledRevision: { $exists: false } },
                    ],
                  },
                ],
              },
              {
                $set: {
                  lastReconciledRevision: alertRev,
                  lastReconciledSettingsRevision: activeSettingsRev,
                  notificationReconciliationPending: false,
                },
              },
              { session, timestamps: false, returnDocument: 'after' }
            );

            if (!fencedProduct) {
              continue; // Already reconciled concurrently
            }

            const targetType = computeTargetAlertState(fencedProduct, activeNotifSettings);

            // Resolve obsolete active alerts FIRST (inside the same transaction)
            if (targetType === 'NONE') {
              await Notification.updateMany(
                { productId: fencedProduct._id, isActive: true },
                { $set: { isActive: false, resolvedAt: now, expiresAt: activeExpiryDate } },
                { session }
              );
              reconciledCount += 1;
              continue;
            }

            await Notification.updateMany(
              { productId: fencedProduct._id, isActive: true, type: { $ne: targetType } },
              { $set: { isActive: false, resolvedAt: now, expiresAt: activeExpiryDate } },
              { session }
            );

            const copy = buildAlertCopy(targetType, fencedProduct);
            const snapshot = buildSnapshot(fencedProduct, null);

            // Update existing active alert snapshot in place (e.g. rename/category update)
            // preserving isRead/readAt — only insert a new alert if productChanged && allowNewAlerts!
            const shouldInsertNew = allowNewAlerts && (productChanged || Boolean(prodSnap.notificationReconciliationPending));

            if (shouldInsertNew) {
              await Notification.findOneAndUpdate(
                { productId: fencedProduct._id, isActive: true, type: targetType },
                {
                  $set: {
                    productSnapshot: snapshot,
                    title: copy.title,
                    message: copy.message,
                    severity: copy.severity,
                    productAlertRevision: alertRev,
                    settingsRevision: activeSettingsRev,
                    source,
                    referenceId: String(referenceId || '').slice(0, 120),
                    actionUrl: `/products?productId=${pid}`,
                    expiresAt: null, // Active unresolved alerts NEVER expire
                  },
                  $setOnInsert: {
                    recipientUserId: null,
                    isRead: false,
                    readAt: null,
                  },
                },
                { upsert: true, session, returnDocument: 'after' }
              );
            } else {
              // Settings-only catch-up: update snapshot if alert already exists, never create retroactive alert
              await Notification.updateOne(
                { productId: fencedProduct._id, isActive: true, type: targetType },
                {
                  $set: {
                    productSnapshot: snapshot,
                    title: copy.title,
                    message: copy.message,
                    productAlertRevision: alertRev,
                    settingsRevision: activeSettingsRev,
                  },
                },
                { session }
              );
            }

            reconciledCount += 1;
          }

          return { reconciledCount, skippedCount: chunkIds.length - reconciledCount, attempts };
        }, 0); // Outer loop controls exact retry count & backoff so tests measure exact attempts!

        return { failed: false, ...result };
      } catch (err) {
        if (isRetryableReconcileError(err) && attempts <= maxRetries) {
          await sleep(computeBackoffDelayMs(attempts, randomFn));
          continue;
        }

        const safeMsg = sanitizeErrorMessage(err?.message);
        logger.error('[Notification Reconciliation Failed]', {
          productIds: chunkIds,
          source,
          referenceId: String(referenceId || ''),
          attempts,
          errorCode: err?.code || err?.errorType || 'UNKNOWN',
          errorMessage: safeMsg,
        });

        return {
          failed: true,
          reconciledCount: 0,
          skippedCount: 0,
          attempts,
          errorCode: err?.code || err?.errorType || 'UNKNOWN',
          errorMessage: safeMsg,
        };
      }
    }
  }

  /**
   * Reconcile an arbitrary list of product IDs in sorted chunks of <= chunkSize.
   * NEVER creates RESTOCKED notifications.
   */
  async function reconcileProductAlertsBatch(
    productIds = [],
    { source = 'RECOVERY_WORKER', referenceId = '', allowNewAlerts = true } = {}
  ) {
    const uniqueSorted = Array.from(
      new Set(
        (Array.isArray(productIds) ? productIds : [productIds])
          .filter(Boolean)
          .map((id) => String(id).trim())
      )
    ).sort();

    if (uniqueSorted.length === 0) {
      return { reconciledCount: 0, skippedCount: 0, failedChunks: 0, chunksRun: 0, attempts: 0, failed: false };
    }

    if (connection && connection.readyState !== 1) {
      return {
        reconciledCount: 0,
        skippedCount: 0,
        failedChunks: 1,
        chunksRun: 0,
        attempts: 0,
        failed: true,
        errorMessage: 'Database unavailable',
      };
    }

    const chunks = chunkArray(uniqueSorted, chunkSize);
    let reconciledCount = 0;
    let skippedCount = 0;
    let failedChunks = 0;
    let totalAttempts = 0;
    let lastError = null;

    for (const chunk of chunks) {
      const res = await reconcileSingleChunk(chunk, { source, referenceId, allowNewAlerts });
      reconciledCount += res.reconciledCount || 0;
      skippedCount += res.skippedCount || 0;
      totalAttempts += res.attempts || 0;
      if (res.failed) {
        failedChunks += 1;
        lastError = res.errorMessage;
      }
    }

    return {
      reconciledCount,
      skippedCount,
      failedChunks,
      chunksRun: chunks.length,
      attempts: totalAttempts,
      failed: failedChunks > 0,
      ...(lastError ? { errorMessage: lastError } : {}),
    };
  }

  /**
   * Non-blocking wrapper for post-commit business controller hooks.
   * NEVER throws back into a committed sale, purchase receipt, stock adjustment, or product edit.
   */
  async function safeReconcileProductAlerts(productIds, meta = {}) {
    try {
      return await reconcileProductAlertsBatch(productIds, meta);
    } catch (err) {
      const safeMsg = sanitizeErrorMessage(err?.message);
      logger.error('[Notification Safe Hook Error]', {
        productIds: Array.isArray(productIds) ? productIds.map(String) : [String(productIds)],
        source: meta.source || 'UNKNOWN',
        referenceId: String(meta.referenceId || ''),
        errorCode: err?.code || 'UNKNOWN',
        errorMessage: safeMsg,
      });
      return { failed: true, reconciledCount: 0, errorMessage: safeMsg };
    }
  }

  /**
   * EXCLUSIVE creator of RESTOCKED notifications.
   * Must ONLY be called post-commit by PURCHASE receiving or positive STOCK_ADJUSTMENT handlers
   * using the original committed previousQuantity, newQuantity, thresholdUsed, and sourceId.
   * NEVER called by RECOVERY_WORKER.
   */
  async function emitRestockedNotifications(events = []) {
    if (!Array.isArray(events) || events.length === 0) {
      return { createdCount: 0, skippedCount: 0, failedCount: 0 };
    }

    let createdCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    try {
      if (connection && connection.readyState !== 1) {
        return { createdCount: 0, skippedCount: events.length, failedCount: 0 };
      }

      const settingsDoc = await Settings.findOne({ singletonKey: 'default' }).lean();
      const notifSettings = normalizeNotificationSettings(settingsDoc?.notificationSettings);
      const settingsRev = Number(settingsDoc?.notificationSettingsRevision ?? 0);

      if (!notifSettings.restockEnabled) {
        return { createdCount: 0, skippedCount: events.length, failedCount: 0 };
      }

      for (const event of events) {
        if (!isRestockedEligible(event, notifSettings)) {
          skippedCount += 1;
          continue;
        }

        const eventKey = buildRestockedEventKey({
          source: event.source,
          sourceId: event.sourceId,
          productId: event.productId,
        });
        const now = new Date();
        const expiryDate = computeExpiryDate(now, notifSettings.retentionDays);

        const productName = event.productName || 'Product';
        const refText = event.referenceId ? ` (${event.referenceId})` : '';

        try {
          await Notification.create({
            recipientUserId: null,
            type: 'RESTOCKED',
            severity: 'info',
            title: `Restocked: ${productName}`,
            message: `${productName} replenished from ${event.previousQuantity} to ${event.newQuantity} units${refText}.`,
            productId: event.productId,
            productSnapshot: {
              name: productName,
              sku: event.sku || '',
              category: event.category || '',
              quantity: Number(event.newQuantity),
              previousQuantity: Number(event.previousQuantity),
              lowStockThreshold: Number(event.thresholdUsed ?? DEFAULT_LOW_STOCK_THRESHOLD),
            },
            source: String(event.source).toUpperCase(),
            referenceId: String(event.referenceId || '').slice(0, 120),
            actionUrl: `/products?productId=${event.productId}`,
            isRead: false,
            readAt: null,
            isActive: false, // One-shot historical event
            resolvedAt: now,
            productAlertRevision: Number(event.alertRevision ?? 0),
            settingsRevision: settingsRev,
            eventKey,
            expiresAt: expiryDate, // Retention assigned immediately at creation!
          });
          createdCount += 1;
        } catch (err) {
          if (err && err.code === 11000) {
            // Duplicate eventKey (retry / concurrent dispatch) — safely ignore
            skippedCount += 1;
            continue;
          }
          failedCount += 1;
          logger.error('[RESTOCKED Notification Failed]', {
            productId: String(event.productId),
            source: event.source,
            referenceId: String(event.referenceId || ''),
            eventKey,
            errorCode: err?.code || 'UNKNOWN',
            errorMessage: sanitizeErrorMessage(err?.message),
          });
        }
      }
    } catch (err) {
      logger.error('[RESTOCKED Batch Error]', {
        eventCount: events.length,
        errorCode: err?.code || 'UNKNOWN',
        errorMessage: sanitizeErrorMessage(err?.message),
      });
      failedCount += 1;
    }

    return { createdCount, skippedCount, failedCount };
  }

  return {
    reconcileProductAlertsBatch,
    safeReconcileProductAlerts,
    emitRestockedNotifications,
  };
}

// Default app-wide singleton engine
const defaultEngine = createNotificationEngine();

module.exports = {
  DEFAULT_LOW_STOCK_THRESHOLD,
  DEFAULT_NOTIFICATION_SETTINGS,
  BATCH_CHUNK_SIZE,
  MAX_RECONCILE_RETRIES,
  RESTOCK_ALLOWED_SOURCES,
  computeBackoffDelayMs,
  normalizeNotificationSettings,
  validateNotificationSettings,
  computeTargetAlertState,
  buildRestockedEventKey,
  isRestockedEligible,
  createNotificationEngine,
  reconcileProductAlertsBatch: defaultEngine.reconcileProductAlertsBatch,
  safeReconcileProductAlerts: defaultEngine.safeReconcileProductAlerts,
  emitRestockedNotifications: defaultEngine.emitRestockedNotifications,
};
