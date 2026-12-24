/**
 * Shared currency metadata and locale-aware formatting helpers for Stockroom.
 * Supports INR (default) and USD, matching server/models/Settings.js.
 */

export const CURRENCY_META = {
  INR: {
    code: 'INR',
    symbol: '₹',
    locale: 'en-IN',
    label: 'INR ₹',
  },
  USD: {
    code: 'USD',
    symbol: '$',
    locale: 'en-US',
    label: 'USD $',
  },
};

export const normalizeCurrency = (currency) => {
  const code = String(currency || 'INR').trim().toUpperCase();
  return CURRENCY_META[code] ? code : 'INR';
};

export const getCurrencyMeta = (currency) => CURRENCY_META[normalizeCurrency(currency)];

const formatterCache = new Map();

const getCurrencyFormatter = (code, minFrac, maxFrac) => {
  const key = `${code}:${minFrac}:${maxFrac}`;
  if (!formatterCache.has(key)) {
    const meta = getCurrencyMeta(code);
    formatterCache.set(
      key,
      new Intl.NumberFormat(meta.locale, {
        style: 'currency',
        currency: meta.code,
        minimumFractionDigits: minFrac,
        maximumFractionDigits: maxFrac,
      })
    );
  }
  return formatterCache.get(key);
};

export const formatCurrency = (value, currency = 'INR', options = {}) => {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const code = normalizeCurrency(currency);
  const minFrac = options.minimumFractionDigits ?? 0;
  const maxFrac = options.maximumFractionDigits ?? 2;
  return getCurrencyFormatter(code, minFrac, maxFrac).format(safeValue);
};

export const formatCompactCurrency = (value, currency = 'INR') => {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const meta = getCurrencyMeta(currency);
  const abs = Math.abs(safeValue);
  const sign = safeValue < 0 ? '-' : '';

  if (abs >= 1000) {
    return `${sign}${meta.symbol}${Math.round(abs / 1000)}k`;
  }
  return `${sign}${meta.symbol}${Math.round(abs)}`;
};

export const formatNumber = (value, currency = 'INR') => {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const meta = getCurrencyMeta(currency);
  return safeValue.toLocaleString(meta.locale);
};
