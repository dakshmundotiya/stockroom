import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatUnreadBadge,
  formatRelativeTime,
  buildNotificationFilterQuery,
  validateNotificationSettingsForm,
  getNotificationProductPath,
  getDisabledNotificationCategories,
  NOTIFICATION_TYPE_META,
  SEVERITY_META,
} from './notifications.js';

test('formatUnreadBadge hides zero/invalid and caps at 99+', () => {
  assert.equal(formatUnreadBadge(0), null);
  assert.equal(formatUnreadBadge(-3), null);
  assert.equal(formatUnreadBadge(NaN), null);
  assert.equal(formatUnreadBadge(1), '1');
  assert.equal(formatUnreadBadge(42), '42');
  assert.equal(formatUnreadBadge(99), '99');
  assert.equal(formatUnreadBadge(100), '99+');
  assert.equal(formatUnreadBadge(250), '99+');
});

test('formatRelativeTime formats seconds, minutes, hours, days, and invalid dates', () => {
  const now = new Date('2026-12-29T12:00:00Z').getTime();
  assert.equal(formatRelativeTime(null, now), '—');
  assert.equal(formatRelativeTime('invalid', now), '—');
  assert.equal(formatRelativeTime(new Date(now - 15 * 1000).toISOString(), now), 'Just now');
  assert.equal(formatRelativeTime(new Date(now - 5 * 60 * 1000).toISOString(), now), '5m ago');
  assert.equal(formatRelativeTime(new Date(now - 3 * 60 * 60 * 1000).toISOString(), now), '3h ago');
  assert.equal(formatRelativeTime(new Date(now - 2 * 86400 * 1000).toISOString(), now), '2d ago');
});

test('buildNotificationFilterQuery maps status and type filters accurately', () => {
  assert.deepEqual(buildNotificationFilterQuery({ filter: 'all', page: 1, limit: 20 }), {
    status: 'all',
    type: 'all',
    page: 1,
    limit: 20,
  });
  assert.deepEqual(buildNotificationFilterQuery({ filter: 'unread', page: 2, limit: 10 }), {
    status: 'unread',
    type: 'all',
    page: 2,
    limit: 10,
  });
  assert.deepEqual(buildNotificationFilterQuery({ filter: 'read', page: 0, limit: 500 }), {
    status: 'read',
    type: 'all',
    page: 1,
    limit: 100,
  });
  assert.deepEqual(buildNotificationFilterQuery({ filter: 'OUT_OF_STOCK', page: 1, limit: 15 }), {
    status: 'all',
    type: 'OUT_OF_STOCK',
    page: 1,
    limit: 15,
  });
  assert.deepEqual(buildNotificationFilterQuery({ filter: 'RESTOCKED', page: 1, limit: 15 }), {
    status: 'all',
    type: 'RESTOCKED',
    page: 1,
    limit: 15,
  });
});

test('validateNotificationSettingsForm enforces retentionDays integer range 7–365', () => {
  assert.equal(validateNotificationSettingsForm({ retentionDays: '6' }).valid, false);
  assert.equal(validateNotificationSettingsForm({ retentionDays: '366' }).valid, false);
  assert.equal(validateNotificationSettingsForm({ retentionDays: '12.5' }).valid, false);
  assert.equal(validateNotificationSettingsForm({ retentionDays: 'abc' }).valid, false);
  assert.equal(validateNotificationSettingsForm({ retentionDays: '' }).valid, false);

  const okMin = validateNotificationSettingsForm({
    lowStockEnabled: true,
    outOfStockEnabled: false,
    restockEnabled: true,
    retentionDays: '7',
  });
  assert.equal(okMin.valid, true);
  assert.deepEqual(okMin.payload, {
    lowStockEnabled: true,
    outOfStockEnabled: false,
    restockEnabled: true,
    retentionDays: 7,
  });

  const okMax = validateNotificationSettingsForm({ retentionDays: 365 });
  assert.equal(okMax.valid, true);
  assert.equal(okMax.payload.retentionDays, 365);
});

test('getNotificationProductPath builds safe internal route or returns null', () => {
  assert.equal(getNotificationProductPath(''), null);
  assert.equal(getNotificationProductPath(null), null);
  assert.equal(getNotificationProductPath('507f1f77bcf86cd799439011'), '/products?productId=507f1f77bcf86cd799439011');
});

test('getDisabledNotificationCategories detects newly disabled categories only', () => {
  assert.deepEqual(
    getDisabledNotificationCategories(
      { lowStockEnabled: true, outOfStockEnabled: true, restockEnabled: false },
      { lowStockEnabled: false, outOfStockEnabled: true, restockEnabled: false }
    ),
    ['Low Stock alerts']
  );
  assert.deepEqual(
    getDisabledNotificationCategories(
      { lowStockEnabled: false, outOfStockEnabled: false, restockEnabled: false },
      { lowStockEnabled: true, outOfStockEnabled: true, restockEnabled: true }
    ),
    []
  );
});

test('type and severity metadata cover all backend enum values', () => {
  assert.ok(NOTIFICATION_TYPE_META.LOW_STOCK);
  assert.ok(NOTIFICATION_TYPE_META.OUT_OF_STOCK);
  assert.ok(NOTIFICATION_TYPE_META.RESTOCKED);
  assert.ok(SEVERITY_META.warning);
  assert.ok(SEVERITY_META.critical);
  assert.ok(SEVERITY_META.info);
});
