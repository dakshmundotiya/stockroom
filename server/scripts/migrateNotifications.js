const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

/**
 * Idempotent Phase 21 Notification Migration.
 *
 * - Field-by-field $exists/$null backfills using { timestamps: false } so
 *   existing Product.updatedAt, Settings.updatedAt, non-zero revisions,
 *   custom notificationSettings, quantities, prices, SKUs, categories, and
 *   historical transactions are NEVER overwritten.
 * - Sets notificationReconciliationPending: false on existing products so
 *   NO retroactive notification storm occurs.
 * - Safe to run multiple times and safe on partially migrated databases.
 */
async function runNotificationMigration({ Product, Settings, Notification } = {}) {
  const models = Product && Settings && Notification
    ? { Product, Settings, Notification }
    : require('../models');

  const summary = {
    products: {
      alertRevision: 0,
      lastReconciledRevision: 0,
      lastReconciledSettingsRevision: 0,
      notificationReconciliationPending: 0,
    },
    settings: {
      singletonCreated: false,
      notificationSettingsRevision: 0,
      notificationFenceNonce: 0,
      lowStockEnabled: 0,
      outOfStockEnabled: 0,
      restockEnabled: 0,
      retentionDays: 0,
    },
    indexesEnsured: false,
  };

  // 1. Product fields (separate updateMany per field for partial-migration safety)
  const productBackfills = [
    ['alertRevision', 0],
    ['lastReconciledRevision', 0],
    ['lastReconciledSettingsRevision', 0],
    ['notificationReconciliationPending', false],
  ];

  for (const [field, defaultValue] of productBackfills) {
    const res = await models.Product.updateMany(
      { $or: [{ [field]: { $exists: false } }, { [field]: null }] },
      { $set: { [field]: defaultValue } },
      { timestamps: false }
    );
    summary.products[field] = res?.modifiedCount ?? 0;
  }

  // 2. Ensure Settings singleton exists without touching any existing Settings document
  const upsertRes = await models.Settings.updateOne(
    { singletonKey: 'default' },
    { $setOnInsert: { singletonKey: 'default' } },
    { upsert: true, timestamps: false }
  );
  summary.settings.singletonCreated = Boolean(upsertRes?.upsertedCount || upsertRes?.upsertedId);

  // 3. Settings fields (dot notation preserves sibling custom settings!)
  const settingsBackfills = [
    ['notificationSettingsRevision', 0, 'notificationSettingsRevision'],
    ['notificationFenceNonce', 0, 'notificationFenceNonce'],
    ['notificationSettings.lowStockEnabled', true, 'lowStockEnabled'],
    ['notificationSettings.outOfStockEnabled', true, 'outOfStockEnabled'],
    ['notificationSettings.restockEnabled', true, 'restockEnabled'],
    ['notificationSettings.retentionDays', 90, 'retentionDays'],
  ];

  for (const [dotPath, defaultValue, summaryKey] of settingsBackfills) {
    const res = await models.Settings.updateMany(
      { singletonKey: 'default', $or: [{ [dotPath]: { $exists: false } }, { [dotPath]: null }] },
      { $set: { [dotPath]: defaultValue } },
      { timestamps: false }
    );
    summary.settings[summaryKey] = res?.modifiedCount ?? 0;
  }

  // 4. Ensure required partial unique, compound, and TTL indexes exist
  if (typeof models.Product.createIndexes === 'function') {
    await models.Product.createIndexes();
  }
  if (typeof models.Notification.createIndexes === 'function') {
    await models.Notification.createIndexes();
  }
  summary.indexesEnsured = true;

  return summary;
}

if (require.main === module) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  const mongoUri = process.env.MONGO_URI;
  const dbName = process.env.MONGO_DB_NAME || 'stockroom';

  if (!mongoUri) {
    console.error('[Migration Error] MONGO_URI is not configured in server/.env.');
    process.exit(1);
  }

  (async () => {
    try {
      await mongoose.connect(mongoUri, { dbName });
      console.log(`Connected to database "${mongoose.connection.name}". Running Phase 21 notification migration...`);
      const result = await runNotificationMigration();
      console.log('Migration complete:', JSON.stringify(result, null, 2));
      process.exit(0);
    } catch (err) {
      console.error('[Migration Error]:', err.message);
      process.exit(1);
    } finally {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect().catch(() => {});
      }
    }
  })();
}

module.exports = { runNotificationMigration };
