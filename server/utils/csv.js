/**
 * Safe CSV Builder (RFC 4180 + Spreadsheet Formula-Injection Protection)
 *
 * - Numeric primitives (typeof value === 'number') are emitted as raw numbers
 *   so legitimate negative values (e.g., -5 stock change) remain summable in spreadsheets.
 * - Untrusted string values starting with '=', '+', '-', '@', '\t', or '\r'
 *   are prefixed with a leading apostrophe to prevent spreadsheet formula execution.
 * - Includes optional UTF-8 BOM for reliable Excel/Sheets Unicode rendering.
 */

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const NEEDS_QUOTING_RE = /[",\n\r]/;

const sanitizeCsvString = (raw) => {
  const str = String(raw);
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
};

const escapeCsvField = (value) => {
  if (value === null || value === undefined) {
    return '';
  }

  // Preserve legitimate numeric values (including negative integers/decimals)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return String(value);
  }

  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }

  const safeStr = sanitizeCsvString(value);
  if (NEEDS_QUOTING_RE.test(safeStr)) {
    return `"${safeStr.replace(/"/g, '""')}"`;
  }
  return safeStr;
};

const buildCsv = (columns, rows, { includeBom = true } = {}) => {
  const headerLine = columns.map((col) => escapeCsvField(col.header)).join(',');
  const dataLines = rows.map((row) =>
    columns
      .map((col) => {
        const raw = typeof col.accessor === 'function' ? col.accessor(row) : row[col.key];
        return escapeCsvField(raw);
      })
      .join(',')
  );

  const csvBody = [headerLine, ...dataLines].join('\r\n');
  return includeBom ? `\uFEFF${csvBody}` : csvBody;
};

const formatDateSlug = (date = new Date()) => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

module.exports = {
  buildCsv,
  escapeCsvField,
  sanitizeCsvString,
  formatDateSlug,
};
