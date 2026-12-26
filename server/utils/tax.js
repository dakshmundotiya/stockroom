const { isValidStateCode, getStateName } = require('./indianStates');

const REGISTRATION_TYPES = ['NONE', 'REGULAR', 'COMPOSITION'];
const PRICING_MODES = ['EXCLUSIVE', 'INCLUSIVE'];
const PRODUCT_PRICING_MODES = ['INHERIT', 'EXCLUSIVE', 'INCLUSIVE'];
const TAX_CLASSIFICATIONS = ['NON_GST', 'TAXABLE', 'NIL_RATED', 'EXEMPT'];
const SUPPLY_TYPES = ['INTRA_STATE', 'INTER_STATE', 'NOT_APPLICABLE'];

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const HSN_SAC_RE = /^(?:\d{4}|\d{6}|\d{8})$/;

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const hasMaxTwoDecimals = (num) => {
  if (!Number.isFinite(num)) return false;
  return Math.abs(num * 100 - Math.round(num * 100)) < 1e-6;
};

const validateGstin = (rawGstin) => {
  if (rawGstin === undefined || rawGstin === null || String(rawGstin).trim() === '') {
    return { value: '' };
  }
  const normalized = String(rawGstin).trim().toUpperCase();
  if (!GSTIN_RE.test(normalized)) {
    return { error: 'Invalid GSTIN format. Expected a 15-character Indian GSTIN (e.g., 27ABCDE1234F1Z5).' };
  }
  const statePrefix = normalized.slice(0, 2);
  if (!isValidStateCode(statePrefix)) {
    return { error: `Invalid GSTIN state code prefix "${statePrefix}".` };
  }
  return { value: normalized, stateCode: statePrefix };
};

const validateHsnSac = (rawCode) => {
  if (rawCode === undefined || rawCode === null || String(rawCode).trim() === '') {
    return { value: '' };
  }
  const normalized = String(rawCode).trim();
  if (!HSN_SAC_RE.test(normalized)) {
    return { error: 'HSN/SAC code must contain exactly 4, 6, or 8 digits.' };
  }
  return { value: normalized };
};

const validateGstRate = (rawRate, { required = false } = {}) => {
  if (rawRate === undefined || rawRate === null || rawRate === '') {
    if (required) {
      return { error: 'GST rate is required for taxable products.' };
    }
    return { value: null };
  }
  const num = Number(rawRate);
  if (!Number.isFinite(num) || num < 0 || num > 28) {
    return { error: 'GST rate must be a number between 0 and 28.' };
  }
  if (!hasMaxTwoDecimals(num)) {
    return { error: 'GST rate can have at most 2 decimal places.' };
  }
  return { value: roundMoney(num) };
};

/**
 * Validate complete business taxSettings before saving to Settings.
 * Ensures GST cannot be enabled without valid registrationType, GSTIN, and matching state code.
 */
const validateTaxSettings = (rawTax = {}, existingTax = {}, fallbackShopName = '') => {
  const gstEnabled = rawTax.gstEnabled !== undefined ? Boolean(rawTax.gstEnabled) : Boolean(existingTax.gstEnabled);
  const registrationType = rawTax.registrationType !== undefined
    ? String(rawTax.registrationType).trim().toUpperCase()
    : (existingTax.registrationType || 'NONE');

  if (!REGISTRATION_TYPES.includes(registrationType)) {
    return { error: `Registration type must be one of: ${REGISTRATION_TYPES.join(', ')}.` };
  }

  const legalRaw = rawTax.legalBusinessName !== undefined ? rawTax.legalBusinessName : (existingTax.legalBusinessName || '');
  if (legalRaw !== null && typeof legalRaw !== 'string') {
    return { error: 'Legal business name must be a string.' };
  }
  const legalBusinessName = legalRaw ? legalRaw.trim() : '';
  if (legalBusinessName.length > 150) {
    return { error: 'Legal business name cannot exceed 150 characters.' };
  }

  const gstinCheck = validateGstin(rawTax.gstin !== undefined ? rawTax.gstin : existingTax.gstin);
  if (gstinCheck.error) return { error: gstinCheck.error };
  const gstin = gstinCheck.value;

  const rawState = rawTax.businessStateCode !== undefined ? rawTax.businessStateCode : (existingTax.businessStateCode || '');
  const businessStateCode = rawState ? String(rawState).trim() : '';
  if (businessStateCode && !isValidStateCode(businessStateCode)) {
    return { error: `Invalid business state code "${businessStateCode}".` };
  }

  if (gstin && businessStateCode && gstin.slice(0, 2) !== businessStateCode) {
    return {
      error: `Business state code (${businessStateCode}) does not match the GSTIN prefix (${gstin.slice(0, 2)}).`,
    };
  }

  const defaultPricingMode = rawTax.defaultPricingMode !== undefined
    ? String(rawTax.defaultPricingMode).trim().toUpperCase()
    : (existingTax.defaultPricingMode || 'INCLUSIVE');

  if (!PRICING_MODES.includes(defaultPricingMode)) {
    return { error: `Default pricing mode must be one of: ${PRICING_MODES.join(', ')}.` };
  }

  const defaultRateCheck = validateGstRate(
    rawTax.defaultTaxRate !== undefined ? rawTax.defaultTaxRate : existingTax.defaultTaxRate,
    { required: false }
  );
  if (defaultRateCheck.error) return { error: defaultRateCheck.error };

  // Strict pre-enable validation
  if (gstEnabled) {
    if (registrationType === 'NONE') {
      return { error: 'Select a GST registration type (REGULAR or COMPOSITION) before enabling GST.' };
    }
    if (!gstin) {
      return { error: 'A valid 15-character GSTIN is required before enabling GST.' };
    }
    if (!businessStateCode) {
      return { error: 'Select your business state before enabling GST.' };
    }
  }

  return {
    value: {
      gstEnabled,
      registrationType,
      legalBusinessName: legalBusinessName || (gstEnabled ? fallbackShopName : ''),
      gstin,
      businessStateCode,
      businessStateName: getStateName(businessStateCode),
      defaultPricingMode,
      defaultTaxRate: defaultRateCheck.value,
    },
  };
};

/**
 * Authoritative server-side GST calculation engine for POS checkout.
 *
 * Rules:
 * - If GST disabled or registrationType === 'NONE' or 'COMPOSITION':
 *   NO regular GST tax is charged separately (cgst = sgst = igst = totalTax = 0).
 * - Under REGULAR GST:
 *   - Only items with taxClassification === 'TAXABLE' and gstRate > 0 accrue GST.
 *   - NIL_RATED, EXEMPT, and NON_GST remain explicitly labeled with 0 tax.
 *   - Proportional discount allocation reconciles exact rounding residual on the last line.
 *   - INCLUSIVE: taxable = round(net / (1 + r)), tax = round(net - taxable), payable = net.
 *   - EXCLUSIVE: taxable = round(net), tax = round(taxable * r), payable = round(taxable + tax).
 *   - INTRA_STATE splits tax cleanly: cgst = round(tax / 2), sgst = round(tax - cgst).
 *   - INTER_STATE charges full tax as igst.
 * - Guarantees:
 *   - sum(discountAllocated) === discount
 *   - sum(taxableValue) + sum(totalTax) === grandTotal
 *   - cgstAmount + sgstAmount + igstAmount === lineTax
 */
const calculateSaleTaxes = ({
  items = [],
  discount = 0,
  taxSettings = {},
  customerSnapshot = {},
  placeOfSupplyStateCode = '',
  fallbackShopName = '',
}) => {
  const safeDiscount = roundMoney(Math.max(0, Number(discount || 0)));
  const gstEnabled = Boolean(taxSettings?.gstEnabled);
  const registrationType = REGISTRATION_TYPES.includes(taxSettings?.registrationType)
    ? taxSettings.registrationType
    : 'NONE';
  const defaultPricingMode = taxSettings?.defaultPricingMode === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE';
  const businessStateCode = taxSettings?.businessStateCode || '';
  const businessStateName = getStateName(businessStateCode) || taxSettings?.businessStateName || '';
  const businessGstin = taxSettings?.gstin || '';
  const businessLegalName = taxSettings?.legalBusinessName || fallbackShopName || '';

  const isRegularGstActive = gstEnabled && registrationType === 'REGULAR';

  // Determine Place of Supply (only relevant for Regular GST)
  let resolvedPosCode = '';
  if (gstEnabled) {
    const candidate =
      (placeOfSupplyStateCode && String(placeOfSupplyStateCode).trim()) ||
      (customerSnapshot?.stateCode && String(customerSnapshot.stateCode).trim()) ||
      (customerSnapshot?.gstin && String(customerSnapshot.gstin).trim().slice(0, 2)) ||
      businessStateCode;
    resolvedPosCode = isValidStateCode(candidate) ? candidate : businessStateCode;
  }
  const resolvedPosName = getStateName(resolvedPosCode);

  const supplyType = isRegularGstActive
    ? resolvedPosCode && businessStateCode && resolvedPosCode !== businessStateCode
      ? 'INTER_STATE'
      : 'INTRA_STATE'
    : 'NOT_APPLICABLE';

  // Step 1: Pre-discount line bases
  const lineBases = items.map((item) => roundMoney(Number(item.unitPrice || 0) * Number(item.quantity || 0)));
  const subtotal = roundMoney(lineBases.reduce((sum, v) => sum + v, 0));

  if (safeDiscount > subtotal + 0.0001) {
    return {
      error: `Discount (${safeDiscount.toFixed(2)}) cannot exceed subtotal (${subtotal.toFixed(2)}).`,
      errorType: 'InvalidDiscount',
    };
  }

  // Step 2: Proportional discount distribution with exact last-line residual reconciliation
  const allocatedDiscounts = new Array(items.length).fill(0);
  if (safeDiscount > 0 && subtotal > 0) {
    let remaining = safeDiscount;
    const lastPositiveIdx = lineBases.reduce((last, val, idx) => (val > 0 ? idx : last), 0);

    for (let i = 0; i < items.length; i++) {
      if (i === lastPositiveIdx) {
        const clamped = roundMoney(Math.max(0, Math.min(remaining, lineBases[i])));
        allocatedDiscounts[i] = clamped;
        remaining = roundMoney(remaining - clamped);
      } else if (lineBases[i] > 0) {
        const share = roundMoney((safeDiscount * lineBases[i]) / subtotal);
        const clamped = Math.min(share, lineBases[i], remaining);
        allocatedDiscounts[i] = clamped;
        remaining = roundMoney(remaining - clamped);
      }
    }
    // Final safety pass if clamping left residual > 0
    if (remaining > 0.0001) {
      for (let i = items.length - 1; i >= 0 && remaining > 0.0001; i--) {
        const room = roundMoney(lineBases[i] - allocatedDiscounts[i]);
        if (room > 0) {
          const add = Math.min(room, remaining);
          allocatedDiscounts[i] = roundMoney(allocatedDiscounts[i] + add);
          remaining = roundMoney(remaining - add);
        }
      }
    }
  }

  // Step 3: Per-line tax computation
  let totalTaxableValue = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalTax = 0;
  let grandTotal = 0;
  let anyLineTaxCharged = false;

  const computedItems = items.map((item, idx) => {
    const base = lineBases[idx];
    const lineDiscount = allocatedDiscounts[idx];
    const netLine = roundMoney(Math.max(0, base - lineDiscount));

    // Preserve explicit product classification (do NOT conflate TAXABLE/NIL_RATED/EXEMPT/NON_GST)
    const rawClass = TAX_CLASSIFICATIONS.includes(item.taxClassification)
      ? item.taxClassification
      : 'NON_GST';
    const rawRate = item.gstRate !== null && item.gstRate !== undefined && Number.isFinite(Number(item.gstRate))
      ? roundMoney(Number(item.gstRate))
      : null;

    const pricingMode =
      item.taxPricingMode === 'EXCLUSIVE' || item.taxPricingMode === 'INCLUSIVE'
        ? item.taxPricingMode
        : defaultPricingMode;

    const lineChargesGst =
      isRegularGstActive && rawClass === 'TAXABLE' && rawRate !== null && rawRate > 0;

    let taxableValue = netLine;
    let lineTax = 0;
    let linePayable = netLine;
    let cgstRate = 0;
    let cgstAmount = 0;
    let sgstRate = 0;
    let sgstAmount = 0;
    let igstRate = 0;
    let igstAmount = 0;

    if (lineChargesGst) {
      anyLineTaxCharged = true;
      const rateFraction = rawRate / 100;
      if (pricingMode === 'INCLUSIVE') {
        taxableValue = roundMoney(netLine / (1 + rateFraction));
        lineTax = roundMoney(netLine - taxableValue);
        linePayable = netLine;
      } else {
        taxableValue = netLine;
        lineTax = roundMoney(taxableValue * rateFraction);
        linePayable = roundMoney(taxableValue + lineTax);
      }

      if (supplyType === 'INTER_STATE') {
        igstRate = rawRate;
        igstAmount = lineTax;
      } else {
        cgstRate = roundMoney(rawRate / 2);
        sgstRate = roundMoney(rawRate - cgstRate);
        cgstAmount = roundMoney(lineTax / 2);
        sgstAmount = roundMoney(lineTax - cgstAmount);
      }
    }

    totalTaxableValue = roundMoney(totalTaxableValue + taxableValue);
    totalCgst = roundMoney(totalCgst + cgstAmount);
    totalSgst = roundMoney(totalSgst + sgstAmount);
    totalIgst = roundMoney(totalIgst + igstAmount);
    totalTax = roundMoney(totalTax + lineTax);
    grandTotal = roundMoney(grandTotal + linePayable);

    return {
      ...item,
      hsnSacCode: item.hsnSacCode || '',
      taxClassification: rawClass,
      gstApplicable: lineChargesGst,
      gstRate: rawClass === 'TAXABLE' ? (rawRate ?? 0) : rawClass === 'NIL_RATED' ? 0 : null,
      taxPricingMode: isRegularGstActive ? pricingMode : null,
      discountAllocated: lineDiscount,
      taxableValue,
      cgstRate,
      cgstAmount,
      sgstRate,
      sgstAmount,
      igstRate,
      igstAmount,
      totalTax: lineTax,
      lineTotal: base, // Preserves pre-discount line total (existing Sale.items convention)
      linePayable,
    };
  });

  // Composition scheme MUST NEVER charge separately collected regular GST
  const gstApplied = isRegularGstActive && anyLineTaxCharged;

  return {
    items: computedItems,
    subtotal,
    discount: safeDiscount,
    total: grandTotal,
    taxSnapshot: {
      gstApplied,
      registrationType,
      businessLegalName,
      businessGstin,
      businessStateCode,
      businessStateName,
      placeOfSupplyStateCode: resolvedPosCode,
      placeOfSupplyStateName: resolvedPosName,
      supplyType: isRegularGstActive ? supplyType : 'NOT_APPLICABLE',
      customerGstin: customerSnapshot?.gstin || '',
      customerStateCode: customerSnapshot?.stateCode || '',
      totalTaxableValue,
      totalCgst,
      totalSgst,
      totalIgst,
      totalTax,
      grandTotal,
    },
  };
};

module.exports = {
  REGISTRATION_TYPES,
  PRICING_MODES,
  PRODUCT_PRICING_MODES,
  TAX_CLASSIFICATIONS,
  SUPPLY_TYPES,
  GSTIN_RE,
  HSN_SAC_RE,
  roundMoney,
  validateGstin,
  validateHsnSac,
  validateGstRate,
  validateTaxSettings,
  calculateSaleTaxes,
};
