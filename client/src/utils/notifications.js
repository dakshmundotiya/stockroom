export const NOTIFICATION_TYPE_META = {
  LOW_STOCK: {
    label: 'Low Stock',
    badgeVariant: 'low-stock',
    accentClass: 'text-[#c27803]',
    bgClass: 'bg-[#fdf4e7] border-[#f9e2b8]',
  },
  OUT_OF_STOCK: {
    label: 'Out of Stock',
    badgeVariant: 'out-of-stock',
    accentClass: 'text-[#d33b27]',
    bgClass: 'bg-[#fdece9] border-[#f9cbc3]',
  },
  RESTOCKED: {
    label: 'Restocked',
    badgeVariant: 'in-stock',
    accentClass: 'text-[#24583e]',
    bgClass: 'bg-[#ebf3ee] border-[#d8e8de]',
  },
};

export const SEVERITY_META = {
  warning: {
    label: 'Warning',
    badgeVariant: 'low-stock',
    dotClass: 'bg-[#c27803]',
  },
  critical: {
    label: 'Critical',
    badgeVariant: 'out-of-stock',
    dotClass: 'bg-[#d33b27]',
  },
  info: {
    label: 'Info',
    badgeVariant: 'in-stock',
    dotClass: 'bg-[#24583e]',
  },
};

export const NOTIFICATION_FILTER_OPTIONS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'read', label: 'Read' },
  { key: 'LOW_STOCK', label: 'Low Stock' },
  { key: 'OUT_OF_STOCK', label: 'Out of Stock' },
  { key: 'RESTOCKED', label: 'Restocked' },
];

export const DEFAULT_NOTIFICATION_SETTINGS = {
  lowStockEnabled: true,
  outOfStockEnabled: true,
  restockEnabled: true,
  retentionDays: 90,
};

/**
 * Formats unread notification badge text.
 * Returns null when count <= 0 so the badge stays hidden.
 * Caps display at "99+" when count > 99.
 */
export function formatUnreadBadge(count) {
  const num = Number(count);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num > 99) return '99+';
  return String(Math.floor(num));
}

/**
 * Formats a timestamp as a concise relative string (e.g. "Just now", "5m ago", "2h ago", "3d ago").
 */
export function formatRelativeTime(dateInput, nowMs = Date.now()) {
  if (!dateInput) return '—';
  const date = new Date(dateInput);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return '—';

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;

  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;

  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() !== new Date(nowMs).getFullYear() ? 'numeric' : undefined,
  });
}

/**
 * Maps a single UI filter tab key to the exact backend GET /api/notifications query parameters.
 */
export function buildNotificationFilterQuery({ filter = 'all', page = 1, limit = 20 } = {}) {
  let status = 'all';
  let type = 'all';

  if (filter === 'unread' || filter === 'read') {
    status = filter;
  } else if (filter === 'LOW_STOCK' || filter === 'OUT_OF_STOCK' || filter === 'RESTOCKED') {
    type = filter;
  }

  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));

  return {
    status,
    type,
    page: safePage,
    limit: safeLimit,
  };
}

/**
 * Validates notification settings form values matching backend rules (retentionDays 7–365).
 */
export function validateNotificationSettingsForm(values = {}) {
  const rawDays = String(values.retentionDays ?? '').trim();
  if (!rawDays || !/^\d+$/.test(rawDays)) {
    return {
      valid: false,
      error: 'Retention days must be a whole number between 7 and 365.',
      payload: null,
    };
  }

  const retentionDays = Number(rawDays);
  if (!Number.isInteger(retentionDays) || retentionDays < 7 || retentionDays > 365) {
    return {
      valid: false,
      error: 'Retention days must be a whole number between 7 and 365.',
      payload: null,
    };
  }

  return {
    valid: true,
    error: '',
    payload: {
      lowStockEnabled: Boolean(values.lowStockEnabled),
      outOfStockEnabled: Boolean(values.outOfStockEnabled),
      restockEnabled: Boolean(values.restockEnabled),
      retentionDays,
    },
  };
}

/**
 * Builds an internal product details navigation path from a notification productId.
 */
export function getNotificationProductPath(productId) {
  if (!productId || typeof productId !== 'string') return null;
  const trimmed = productId.trim();
  if (!trimmed) return null;
  return `/products?productId=${encodeURIComponent(trimmed)}`;
}

/**
 * Returns a list of alert categories being disabled relative to the last saved settings.
 */
export function getDisabledNotificationCategories(savedSettings = {}, nextSettings = {}) {
  const disabled = [];
  if (savedSettings.lowStockEnabled !== false && nextSettings.lowStockEnabled === false) {
    disabled.push('Low Stock alerts');
  }
  if (savedSettings.outOfStockEnabled !== false && nextSettings.outOfStockEnabled === false) {
    disabled.push('Out of Stock alerts');
  }
  if (savedSettings.restockEnabled !== false && nextSettings.restockEnabled === false) {
    disabled.push('Restocked notices');
  }
  return disabled;
}
