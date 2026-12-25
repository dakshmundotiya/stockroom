const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse JavaScript timezone offset (minutes west of UTC, same sign as Date.prototype.getTimezoneOffset()).
 * Defaults to server's local timezone offset when omitted.
 */
const parseTzOffset = (rawOffset) => {
  if (rawOffset === undefined || rawOffset === null || rawOffset === '') {
    return new Date().getTimezoneOffset();
  }
  const num = Number(rawOffset);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < -840 || num > 840) {
    return null;
  }
  return num;
};

/**
 * Convert JS getTimezoneOffset() (e.g., -330 for IST UTC+05:30) into MongoDB $dateToString timezone string ("+05:30").
 */
const formatOffsetForMongo = (tzOffsetMinutes) => {
  const eastMinutes = -tzOffsetMinutes;
  const sign = eastMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(eastMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
};

/**
 * Strictly parse YYYY-MM-DD and confirm calendar validity (rejects e.g. 2026-02-31).
 */
const parseDateOnlyParts = (str) => {
  const match = DATE_ONLY_RE.exec(String(str || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
};

/**
 * Build timezone-aware inclusive day bounds:
 * startDate -> 00:00:00.000 in selected timezone
 * endDate   -> 23:59:59.999 in selected timezone (includes entire end day)
 */
const parseDateRange = (query = {}) => {
  const tzOffset = parseTzOffset(query.tzOffset);
  if (tzOffset === null) {
    return {
      error: 'Invalid timezone offset parameter.',
      errorType: 'InvalidTimezoneOffset',
    };
  }

  let startUtc = null;
  let endUtc = null;

  if (query.startDate) {
    const parts = parseDateOnlyParts(query.startDate);
    if (!parts) {
      return {
        error: 'Invalid startDate. Expected format YYYY-MM-DD.',
        errorType: 'InvalidDateRange',
      };
    }
    startUtc = new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0) + tzOffset * 60000
    );
  }

  if (query.endDate) {
    const parts = parseDateOnlyParts(query.endDate);
    if (!parts) {
      return {
        error: 'Invalid endDate. Expected format YYYY-MM-DD.',
        errorType: 'InvalidDateRange',
      };
    }
    endUtc = new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day, 23, 59, 59, 999) + tzOffset * 60000
    );
  }

  if (startUtc && endUtc && startUtc > endUtc) {
    return {
      error: 'startDate cannot be later than endDate.',
      errorType: 'InvalidDateRange',
    };
  }

  const dateFilter = {};
  if (startUtc) dateFilter.$gte = startUtc;
  if (endUtc) dateFilter.$lte = endUtc;

  return {
    tzOffset,
    mongoTimezone: formatOffsetForMongo(tzOffset),
    startDate: query.startDate ? String(query.startDate).trim() : null,
    endDate: query.endDate ? String(query.endDate).trim() : null,
    startUtc,
    endUtc,
    dateFilter: Object.keys(dateFilter).length > 0 ? dateFilter : null,
  };
};

module.exports = {
  parseDateRange,
  formatOffsetForMongo,
  parseTzOffset,
  parseDateOnlyParts,
};
