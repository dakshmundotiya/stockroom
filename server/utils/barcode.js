/**
 * Barcode & Label Utility Module (zero external dependencies).
 *
 * IMPORTANT: Internally generated 200-series EAN-13 barcodes use GS1's
 * Restricted Circulation Number prefix (200–299). They are strictly for
 * in-store identification and label printing — they are NOT globally
 * assigned GS1 manufacturer barcodes for external retail distribution.
 */

const BARCODE_FORMATS = ['EAN13', 'CODE128'];
const LABEL_SIZES = ['A4_24', 'A4_40', 'A4_65', 'THERMAL_50X25', 'THERMAL_58X40'];
const INTERNAL_EAN13_PREFIX = '200';
const MAX_BARCODE_LENGTH = 48;
const MAX_GENERATION_ATTEMPTS = 25;

// Printable ASCII only (0x20–0x7E) — safe for Code 128 Set A/B
const CODE128_RE = /^[\x20-\x7E]{1,48}$/;
const DIGITS_12_RE = /^\d{12}$/;
const DIGITS_13_RE = /^\d{13}$/;

const DEFAULT_BARCODE_SETTINGS = {
  defaultFormat: 'EAN13',
  defaultLabelSize: 'A4_24',
  showQrOnLabels: false,
  showSkuOnLabels: true,
  showPriceOnLabels: true,
};

/**
 * Compute GS1 Modulo-10 check digit for a 12-digit EAN-13 payload.
 * Weights alternate 1, 3 from left (index 0) to right (index 11).
 */
const computeEan13CheckDigit = (twelveDigits) => {
  const str = String(twelveDigits || '');
  if (!DIGITS_12_RE.test(str)) {
    throw new Error('EAN-13 check digit requires exactly 12 numeric digits.');
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(str[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
};

/**
 * Build a valid 13-digit internal EAN-13 code using the 200-series prefix.
 */
const buildInternalEan13 = (sequenceNumber) => {
  const seq = Number(sequenceNumber);
  if (!Number.isInteger(seq) || seq < 1 || seq > 999999999) {
    throw new Error('EAN-13 internal sequence must be an integer between 1 and 999999999.');
  }
  const body = `${INTERNAL_EAN13_PREFIX}${String(seq).padStart(9, '0')}`;
  const check = computeEan13CheckDigit(body);
  return `${body}${check}`;
};

/**
 * Build an internal alphanumeric Code 128 identifier (e.g. STK000001).
 */
const buildInternalCode128 = (sequenceNumber) => {
  const seq = Number(sequenceNumber);
  if (!Number.isInteger(seq) || seq < 1) {
    throw new Error('Code 128 internal sequence must be a positive integer.');
  }
  return `STK${String(seq).padStart(6, '0')}`;
};

/**
 * Validate a 13-digit EAN-13 barcode including its GS1 Modulo-10 check digit.
 */
const validateEan13 = (rawCode) => {
  if (typeof rawCode !== 'string') {
    return { error: 'EAN-13 barcode must be a string of 13 digits.' };
  }
  const code = rawCode.trim();
  if (!DIGITS_13_RE.test(code)) {
    return { error: 'EAN-13 barcode must contain exactly 13 numeric digits.' };
  }
  const expectedCheck = computeEan13CheckDigit(code.slice(0, 12));
  const actualCheck = Number(code[12]);
  if (actualCheck !== expectedCheck) {
    return {
      error: `Invalid EAN-13 check digit (got ${actualCheck}, expected ${expectedCheck}).`,
    };
  }
  return { value: code, format: 'EAN13' };
};

/**
 * Validate a Code 128 barcode (1–48 printable ASCII characters, normalized uppercase).
 */
const validateCode128 = (rawCode) => {
  if (typeof rawCode !== 'string') {
    return { error: 'Code 128 barcode must be a string.' };
  }
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) {
    return { value: undefined, format: null };
  }
  if (normalized.length > MAX_BARCODE_LENGTH) {
    return { error: `Barcode cannot exceed ${MAX_BARCODE_LENGTH} characters.` };
  }
  if (!CODE128_RE.test(normalized)) {
    return { error: 'Code 128 barcode may only contain standard printable ASCII characters.' };
  }
  return { value: normalized, format: 'CODE128' };
};

/**
 * Normalize & validate an optional product barcode and its format.
 * Empty/null/undefined values return `{ value: undefined, format: null }` so MongoDB
 * partial unique index cleanly skips unassigned products.
 */
const detectAndValidateBarcode = (rawBarcode, requestedFormat) => {
  if (rawBarcode === undefined || rawBarcode === null) {
    return { value: undefined, format: null };
  }
  if (typeof rawBarcode !== 'string') {
    return { error: 'Barcode must be a string.' };
  }
  const trimmed = rawBarcode.trim();
  if (trimmed === '') {
    return { value: undefined, format: null };
  }

  let format = null;
  if (requestedFormat !== undefined && requestedFormat !== null && String(requestedFormat).trim() !== '') {
    const normFmt = String(requestedFormat).trim().toUpperCase();
    if (!BARCODE_FORMATS.includes(normFmt)) {
      return { error: `Barcode format must be one of: ${BARCODE_FORMATS.join(', ')}.` };
    }
    format = normFmt;
  }

  if (format === 'EAN13') {
    return validateEan13(trimmed);
  }
  if (format === 'CODE128') {
    return validateCode128(trimmed);
  }

  // No explicit format provided: validate 13-digit numbers strictly as EAN-13
  // so mistyped EAN-13 check digits are never silently saved as Code 128.
  if (DIGITS_13_RE.test(trimmed)) {
    return validateEan13(trimmed);
  }
  return validateCode128(trimmed);
};

/**
 * Sanitize an incoming lookup/scan string from USB/Bluetooth HID scanners.
 */
const normalizeScanCode = (rawCode) => {
  if (typeof rawCode !== 'string') return '';
  // Strip CR/LF/control chars that some scanners append before trimming
  return rawCode.replace(/[\x00-\x1F\x7F]/g, '').trim().toUpperCase();
};

/**
 * Validate barcodeSettings subdocument before saving to Settings.
 */
const validateBarcodeSettings = (raw = {}, existing = {}) => {
  const defaultFormat =
    raw.defaultFormat !== undefined
      ? String(raw.defaultFormat).trim().toUpperCase()
      : existing.defaultFormat || DEFAULT_BARCODE_SETTINGS.defaultFormat;

  if (!BARCODE_FORMATS.includes(defaultFormat)) {
    return { error: `Default barcode format must be one of: ${BARCODE_FORMATS.join(', ')}.` };
  }

  const defaultLabelSize =
    raw.defaultLabelSize !== undefined
      ? String(raw.defaultLabelSize).trim().toUpperCase()
      : existing.defaultLabelSize || DEFAULT_BARCODE_SETTINGS.defaultLabelSize;

  if (!LABEL_SIZES.includes(defaultLabelSize)) {
    return { error: `Default label size must be one of: ${LABEL_SIZES.join(', ')}.` };
  }

  const showQrOnLabels =
    raw.showQrOnLabels !== undefined
      ? Boolean(raw.showQrOnLabels)
      : existing.showQrOnLabels !== undefined
        ? Boolean(existing.showQrOnLabels)
        : DEFAULT_BARCODE_SETTINGS.showQrOnLabels;

  const showSkuOnLabels =
    raw.showSkuOnLabels !== undefined
      ? Boolean(raw.showSkuOnLabels)
      : existing.showSkuOnLabels !== undefined
        ? Boolean(existing.showSkuOnLabels)
        : DEFAULT_BARCODE_SETTINGS.showSkuOnLabels;

  const showPriceOnLabels =
    raw.showPriceOnLabels !== undefined
      ? Boolean(raw.showPriceOnLabels)
      : existing.showPriceOnLabels !== undefined
        ? Boolean(existing.showPriceOnLabels)
        : DEFAULT_BARCODE_SETTINGS.showPriceOnLabels;

  return {
    value: {
      defaultFormat,
      defaultLabelSize,
      showQrOnLabels,
      showSkuOnLabels,
      showPriceOnLabels,
    },
  };
};

/**
 * Atomically allocate a guaranteed-unique barcode value using the Counter collection.
 * Retries automatically if a manually entered barcode already occupies the generated value.
 * Callers must still rely on the DB partial unique index to guard final writes.
 */
const generateUniqueBarcode = async ({
  format = 'EAN13',
  Product,
  Counter,
  session = null,
}) => {
  const normFormat = BARCODE_FORMATS.includes(String(format || '').toUpperCase())
    ? String(format).toUpperCase()
    : 'EAN13';

  const counterId = normFormat === 'CODE128' ? 'barcode_code128' : 'barcode_ean13';

  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const counterOptions = { upsert: true, returnDocument: 'after' };
    if (session) counterOptions.session = session;

    const counterDoc = await Counter.findOneAndUpdate(
      { _id: counterId },
      { $inc: { seq: 1 } },
      counterOptions
    );

    const seq = counterDoc?.seq || 1;
    const candidate =
      normFormat === 'CODE128' ? buildInternalCode128(seq) : buildInternalEan13(seq);

    const checkQuery = Product.findOne({ barcode: candidate });
    const existing =
      session && checkQuery && typeof checkQuery.session === 'function'
        ? await checkQuery.session(session)
        : await checkQuery;

    if (!existing) {
      return { barcode: candidate, barcodeFormat: normFormat };
    }
  }

  const err = new Error('Could not allocate a unique barcode after multiple attempts. Please retry.');
  err.statusCode = 500;
  err.errorType = 'BarcodeAllocationFailed';
  throw err;
};

module.exports = {
  BARCODE_FORMATS,
  LABEL_SIZES,
  INTERNAL_EAN13_PREFIX,
  MAX_BARCODE_LENGTH,
  DEFAULT_BARCODE_SETTINGS,
  computeEan13CheckDigit,
  buildInternalEan13,
  buildInternalCode128,
  validateEan13,
  validateCode128,
  detectAndValidateBarcode,
  normalizeScanCode,
  validateBarcodeSettings,
  generateUniqueBarcode,
};
