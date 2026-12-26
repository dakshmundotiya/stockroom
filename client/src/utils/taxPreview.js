const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

/**
 * Advisory client-side GST preview for POS cart.
 * Server ALWAYS recomputes authoritative taxes during POST /api/sales.
 */
export const previewCartTaxes = ({
  cart = [],
  discount = 0,
  taxSettings = null,
  placeOfSupplyStateCode = '',
}) => {
  const lineBases = cart.map((item) =>
    roundMoney(Number(item.unitPrice || 0) * Number(item.quantity || 0))
  );
  const subtotal = roundMoney(lineBases.reduce((s, v) => s + v, 0));
  const safeDiscount = roundMoney(Math.max(0, Math.min(Number(discount || 0), subtotal)));

  const gstEnabled = Boolean(taxSettings?.gstEnabled);
  const registrationType = taxSettings?.registrationType || 'NONE';
  const isRegularActive = gstEnabled && registrationType === 'REGULAR';

  if (!isRegularActive) {
    const net = roundMoney(Math.max(0, subtotal - safeDiscount));
    return {
      isRegularActive: false,
      gstEnabled,
      registrationType,
      supplyType: 'NOT_APPLICABLE',
      subtotal,
      discount: safeDiscount,
      totalTaxableValue: net,
      totalCgst: 0,
      totalSgst: 0,
      totalIgst: 0,
      totalTax: 0,
      grandTotal: net,
    };
  }

  const businessState = taxSettings?.businessStateCode || '';
  const posCode = placeOfSupplyStateCode || businessState;
  const supplyType =
    posCode && businessState && posCode !== businessState ? 'INTER_STATE' : 'INTRA_STATE';
  const defaultMode = taxSettings?.defaultPricingMode === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE';

  const allocated = new Array(cart.length).fill(0);
  if (safeDiscount > 0 && subtotal > 0) {
    let remaining = safeDiscount;
    const lastPos = lineBases.reduce((last, val, idx) => (val > 0 ? idx : last), 0);
    for (let i = 0; i < cart.length; i++) {
      if (i === lastPos) {
        allocated[i] = roundMoney(Math.max(0, Math.min(remaining, lineBases[i])));
      } else if (lineBases[i] > 0) {
        const share = roundMoney((safeDiscount * lineBases[i]) / subtotal);
        const clamped = Math.min(share, lineBases[i], remaining);
        allocated[i] = clamped;
        remaining = roundMoney(remaining - clamped);
      }
    }
  }

  let totalTaxableValue = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalTax = 0;
  let grandTotal = 0;

  cart.forEach((item, idx) => {
    const netLine = roundMoney(Math.max(0, lineBases[idx] - allocated[idx]));
    const rate = Number(item.gstRate || 0);
    const mode =
      item.taxPricingMode === 'EXCLUSIVE' || item.taxPricingMode === 'INCLUSIVE'
        ? item.taxPricingMode
        : defaultMode;
    const charges = item.taxClassification === 'TAXABLE' && Number.isFinite(rate) && rate > 0;

    let taxable = netLine;
    let tax = 0;
    let payable = netLine;

    if (charges) {
      const f = rate / 100;
      if (mode === 'INCLUSIVE') {
        taxable = roundMoney(netLine / (1 + f));
        tax = roundMoney(netLine - taxable);
        payable = netLine;
      } else {
        taxable = netLine;
        tax = roundMoney(taxable * f);
        payable = roundMoney(taxable + tax);
      }
    }

    if (supplyType === 'INTER_STATE') {
      totalIgst = roundMoney(totalIgst + tax);
    } else {
      const cgst = roundMoney(tax / 2);
      totalCgst = roundMoney(totalCgst + cgst);
      totalSgst = roundMoney(totalSgst + roundMoney(tax - cgst));
    }

    totalTaxableValue = roundMoney(totalTaxableValue + taxable);
    totalTax = roundMoney(totalTax + tax);
    grandTotal = roundMoney(grandTotal + payable);
  });

  return {
    isRegularActive: true,
    gstEnabled,
    registrationType,
    supplyType,
    subtotal,
    discount: safeDiscount,
    totalTaxableValue,
    totalCgst,
    totalSgst,
    totalIgst,
    totalTax,
    grandTotal,
  };
};
