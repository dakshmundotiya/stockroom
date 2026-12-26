/**
 * Shared Barcode Format & Printable Label Preset Definitions.
 * Exact physical millimeter (mm) dimensions matching common A4 sticker sheets
 * (Avery / Oddy compatible) and thermal label rolls.
 */

export const BARCODE_FORMAT_OPTIONS = [
  { value: 'EAN13', label: 'EAN-13 (200-series)' },
  { value: 'CODE128', label: 'Code 128 (Alphanumeric)' },
];

export const LABEL_SIZE_PRESETS = {
  A4_24: {
    key: 'A4_24',
    label: 'A4 24-up · 63.5×33.9mm (L7159)',
    shortLabel: 'A4 24-up (63.5×33.9mm)',
    compatibilityNote: 'Matches Avery L7159 A4 sheet (3×8, 66.0mm H-pitch, 33.9mm V-pitch, 7.25mm side / 12.9mm top-bottom margins).',
    kind: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    marginTopMm: 12.9,
    marginBottomMm: 12.9,
    marginLeftMm: 7.25,
    marginRightMm: 7.25,
    cols: 3,
    rows: 8,
    perSheet: 24,
    labelWidthMm: 63.5,
    labelHeightMm: 33.9,
    colGapMm: 2.5,
    rowGapMm: 0,
    barcodeHeightPx: 30,
    barcodeFontSize: 9,
    qrSizePx: 40,
    compact: false,
  },
  A4_40: {
    key: 'A4_40',
    label: 'A4 40-up · 52.5×29.7mm (0mm)',
    shortLabel: 'A4 40-up (52.5×29.7mm)',
    compatibilityNote: 'Generic/Herma-style 4×10 edge-to-edge sheet (0mm gaps/margins; exact 210×297mm). Printers with hardware margins will clip the outermost edge.',
    kind: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    marginTopMm: 0,
    marginBottomMm: 0,
    marginLeftMm: 0,
    marginRightMm: 0,
    cols: 4,
    rows: 10,
    perSheet: 40,
    labelWidthMm: 52.5,
    labelHeightMm: 29.7,
    colGapMm: 0,
    rowGapMm: 0,
    barcodeHeightPx: 22,
    barcodeFontSize: 8,
    qrSizePx: 30,
    compact: false,
  },
  A4_65: {
    key: 'A4_65',
    label: 'A4 65-up · 38.1×21.2mm (L7651)',
    shortLabel: 'A4 65-up (38.1×21.2mm)',
    compatibilityNote: 'Matches Avery L7651 A4 sheet (5×13, 40.6mm H-pitch, 21.2mm V-pitch, 4.75mm side / 10.7mm top-bottom margins).',
    kind: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    marginTopMm: 10.7,
    marginBottomMm: 10.7,
    marginLeftMm: 4.75,
    marginRightMm: 4.75,
    cols: 5,
    rows: 13,
    perSheet: 65,
    labelWidthMm: 38.1,
    labelHeightMm: 21.2,
    colGapMm: 2.5,
    rowGapMm: 0,
    barcodeHeightPx: 18,
    barcodeFontSize: 7,
    qrSizePx: 24,
    compact: true,
  },
  THERMAL_50X25: {
    key: 'THERMAL_50X25',
    label: 'Thermal · 50×25mm (Generic)',
    shortLabel: 'Thermal 50×25mm',
    compatibilityNote: 'Generic 1-up 50×25mm direct-thermal roll layout.',
    kind: 'thermal',
    pageWidthMm: 50,
    pageHeightMm: 25,
    marginTopMm: 0,
    marginBottomMm: 0,
    marginLeftMm: 0,
    marginRightMm: 0,
    cols: 1,
    rows: 1,
    perSheet: 1,
    labelWidthMm: 50,
    labelHeightMm: 25,
    colGapMm: 0,
    rowGapMm: 0,
    barcodeHeightPx: 24,
    barcodeFontSize: 8,
    qrSizePx: 28,
    compact: true,
  },
  THERMAL_58X40: {
    key: 'THERMAL_58X40',
    label: 'Thermal · 58×40mm (Generic)',
    shortLabel: 'Thermal 58×40mm',
    compatibilityNote: 'Generic 1-up 58×40mm direct-thermal roll layout.',
    kind: 'thermal',
    pageWidthMm: 58,
    pageHeightMm: 40,
    marginTopMm: 0,
    marginBottomMm: 0,
    marginLeftMm: 0,
    marginRightMm: 0,
    cols: 1,
    rows: 1,
    perSheet: 1,
    labelWidthMm: 58,
    labelHeightMm: 40,
    colGapMm: 0,
    rowGapMm: 0,
    barcodeHeightPx: 32,
    barcodeFontSize: 9,
    qrSizePx: 40,
    compact: false,
  },
};

export const LABEL_SIZE_OPTIONS = Object.values(LABEL_SIZE_PRESETS).map((p) => ({
  value: p.key,
  label: p.label,
}));

export const DEFAULT_BARCODE_SETTINGS = {
  defaultFormat: 'EAN13',
  defaultLabelSize: 'A4_24',
  showQrOnLabels: false,
  showSkuOnLabels: true,
  showPriceOnLabels: true,
};

/**
 * Advisory client-side EAN-13 check digit validator (server remains authoritative).
 */
export const isValidEan13Client = (raw) => {
  const code = String(raw || '').trim();
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(code[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const expected = (10 - (sum % 10)) % 10;
  return Number(code[12]) === expected;
};

/**
 * Build a safe QR payload encoding an authenticated product lookup URL using
 * ONLY the public barcode (never MongoDB _id, costPrice, or sensitive details).
 */
export const buildSafeQrPayload = (product) => {
  const code = product?.barcode || product?.sku || '';
  if (!code) return '';
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/products?search=${encodeURIComponent(code)}`;
  }
  return code;
};
