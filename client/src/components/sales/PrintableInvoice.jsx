import React from 'react';
import { Store } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { formatCurrency as formatMoney } from '../../utils/currency';
import { PAYMENT_METHOD_LABELS } from '../../services/saleService';
import { TAX_CLASSIFICATION_LABELS } from '../../utils/indianStates';

const formatInvoiceDate = (val) => {
  if (!val) return '—';
  const date = new Date(val);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * Clean, print-friendly retail invoice / GST Tax Invoice.
 * Reads GST metadata STRICTLY from immutable `sale.taxSnapshot` and `sale.items[]`
 * — never infers or recalculates historical tax from live Settings.
 */
export const PrintableInvoice = ({ sale, className = '' }) => {
  const { settings } = useInventory();

  if (!sale) return null;

  const invoiceCurrency = sale.currency || settings?.currency || 'INR';
  const fmt = (val) => formatMoney(val, invoiceCurrency);

  const tax = sale.taxSnapshot || null;
  const isGstInvoice = Boolean(tax?.gstApplied);
  const isComposition = tax?.registrationType === 'COMPOSITION';

  const shopName = (tax && tax.businessLegalName) || settings?.shopName || 'Stockroom Boutique';
  const storeAddress = settings?.storeAddress || '';
  const paymentLabel = PAYMENT_METHOD_LABELS[sale.paymentMethod] || sale.paymentMethod;
  const snapshot = sale.customerSnapshot || {};
  const billName = snapshot.name || sale.customerName || '';
  const billPhone = snapshot.phone || sale.customerPhone || '';
  const billEmail = snapshot.email || '';
  const billAddress = snapshot.address || '';
  const billGstin = tax?.customerGstin || snapshot.gstin || '';
  const hasCustomer = Boolean(billName || billPhone || billEmail || billAddress || billGstin);

  // Build rate-wise summary directly from immutable line-item snapshots
  const rateBuckets = [];
  if (isGstInvoice) {
    const map = new Map();
    (sale.items || []).forEach((item) => {
      const rateKey = `${item.taxClassification || 'NON_GST'}:${item.gstRate ?? 0}`;
      if (!map.has(rateKey)) {
        map.set(rateKey, {
          key: rateKey,
          classification: TAX_CLASSIFICATION_LABELS[item.taxClassification] || item.taxClassification || 'Taxable',
          rate: item.gstRate ?? 0,
          taxableValue: 0,
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 0,
          totalTax: 0,
        });
      }
      const b = map.get(rateKey);
      b.taxableValue += Number(item.taxableValue || 0);
      b.cgstAmount += Number(item.cgstAmount || 0);
      b.sgstAmount += Number(item.sgstAmount || 0);
      b.igstAmount += Number(item.igstAmount || 0);
      b.totalTax += Number(item.totalTax || 0);
    });
    rateBuckets.push(...Array.from(map.values()).sort((a, b) => a.rate - b.rate));
  }

  return (
    <div
      id="printable-invoice"
      className={`bg-surface-container-lowest text-on-surface border border-border-default rounded-lg p-6 space-y-5 ${className}`}
    >
      {/* Invoice Header */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-border-default">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-primary-container text-white flex items-center justify-center print-hide-bg">
              <Store className="w-4 h-4" />
            </div>
            <h2 className="font-headline-sm text-headline-sm font-semibold text-on-surface">
              {shopName}
            </h2>
          </div>
          {storeAddress && (
            <p className="text-body-sm text-on-surface-variant max-w-xs whitespace-pre-line">
              {storeAddress}
            </p>
          )}
          {tax?.businessGstin && (
            <p className="text-label-sm font-mono text-on-surface-variant">
              GSTIN: <strong className="text-on-surface">{tax.businessGstin}</strong>
            </p>
          )}
          {tax?.businessStateName && (
            <p className="text-label-sm text-muted">
              State: {tax.businessStateName} ({tax.businessStateCode})
            </p>
          )}
        </div>

        <div className="text-right space-y-0.5 shrink-0">
          <span className="text-label-sm uppercase tracking-wider text-muted font-medium block">
            {isGstInvoice ? 'Tax Invoice' : isComposition ? 'Bill of Supply' : 'Invoice'}
          </span>
          <p className="font-mono text-body-md font-semibold text-on-surface tabular-nums">
            {sale.invoiceNumber}
          </p>
          <p className="text-body-sm text-on-surface-variant tabular-nums">
            {formatInvoiceDate(sale.saleDate || sale.createdAt)}
          </p>
        </div>
      </div>

      {/* Customer & Payment Meta */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-body-sm pb-4 border-b border-border-default">
        <div>
          <span className="text-label-sm uppercase tracking-wider text-muted font-medium block mb-1">
            Bill To
          </span>
          {hasCustomer ? (
            <div className="space-y-0.5">
              <p className="font-medium text-on-surface">
                {billName || 'Walk-in Customer'}
              </p>
              {billPhone && (
                <p className="text-on-surface-variant tabular-nums">{billPhone}</p>
              )}
              {billEmail && (
                <p className="text-on-surface-variant">{billEmail}</p>
              )}
              {billAddress && (
                <p className="text-on-surface-variant whitespace-pre-line">{billAddress}</p>
              )}
              {billGstin && (
                <p className="text-label-sm font-mono text-on-surface-variant">
                  GSTIN: <strong className="text-on-surface">{billGstin}</strong>
                </p>
              )}
            </div>
          ) : (
            <p className="text-on-surface-variant">Walk-in Customer</p>
          )}
          {isGstInvoice && tax?.placeOfSupplyStateName && (
            <p className="text-label-sm text-muted mt-1">
              Place of Supply: {tax.placeOfSupplyStateName} ({tax.placeOfSupplyStateCode})
            </p>
          )}
        </div>

        <div className="sm:text-right">
          <span className="text-label-sm uppercase tracking-wider text-muted font-medium block mb-1">
            Payment
          </span>
          <p className="font-medium text-on-surface">{paymentLabel}</p>
          <p className="text-label-sm text-primary-container font-semibold uppercase tracking-wide">
            {sale.paymentStatus || 'PAID'}
          </p>
        </div>
      </div>

      {isComposition && (
        <div className="px-3 py-2 rounded bg-surface-canvas border border-border-default text-label-sm text-on-surface-variant text-center font-medium">
          Composition Taxable Person — Not eligible to collect tax on supplies.
        </div>
      )}

      {/* Itemized Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-body-sm tabular-nums">
          <thead>
            <tr className="border-b border-border-default text-label-sm uppercase tracking-wider text-muted">
              <th className="py-2 pr-3 font-medium">Item</th>
              {isGstInvoice && <th className="py-2 px-2 font-medium">HSN/SAC</th>}
              <th className="py-2 px-2 text-right font-medium">Qty</th>
              <th className="py-2 px-2 text-right font-medium">Unit Price</th>
              {isGstInvoice && (
                <>
                  <th className="py-2 px-2 text-right font-medium">Taxable</th>
                  <th className="py-2 px-2 text-right font-medium">GST</th>
                </>
              )}
              <th className="py-2 pl-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {(sale.items || []).map((item, idx) => (
              <tr key={`${item.productId}-${idx}`}>
                <td className="py-2.5 pr-3">
                  <p className="font-medium text-on-surface">{item.name}</p>
                  {item.sku && (
                    <span className="font-mono text-label-sm text-muted block">{item.sku}</span>
                  )}
                </td>
                {isGstInvoice && (
                  <td className="py-2.5 px-2 font-mono text-label-sm text-muted">
                    {item.hsnSacCode || '—'}
                  </td>
                )}
                <td className="py-2.5 px-2 text-right text-on-surface-variant">{item.quantity}</td>
                <td className="py-2.5 px-2 text-right text-on-surface-variant">
                  {fmt(item.unitPrice)}
                </td>
                {isGstInvoice && (
                  <>
                    <td className="py-2.5 px-2 text-right text-on-surface-variant">
                      {fmt(item.taxableValue ?? item.lineTotal)}
                    </td>
                    <td className="py-2.5 px-2 text-right text-label-sm text-on-surface-variant whitespace-nowrap">
                      {item.gstApplicable
                        ? `${item.gstRate}% (${fmt(item.totalTax || 0)})`
                        : TAX_CLASSIFICATION_LABELS[item.taxClassification] || '0%'}
                    </td>
                  </>
                )}
                <td className="py-2.5 pl-2 text-right font-medium text-on-surface">
                  {fmt(isGstInvoice ? (item.linePayable ?? item.lineTotal) : item.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals */}
      <div className="pt-3 border-t border-border-default space-y-1.5 text-body-sm">
        <div className="flex items-center justify-between text-on-surface-variant">
          <span>Subtotal</span>
          <span className="tabular-nums font-medium text-on-surface">
            {fmt(sale.subtotal)}
          </span>
        </div>
        {(sale.discount || 0) > 0 && (
          <div className="flex items-center justify-between text-on-surface-variant">
            <span>Discount</span>
            <span className="tabular-nums font-medium text-error">
              -{fmt(sale.discount)}
            </span>
          </div>
        )}
        {isGstInvoice && (
          <>
            <div className="flex items-center justify-between text-on-surface-variant">
              <span>Total Taxable Value</span>
              <span className="tabular-nums font-medium text-on-surface">
                {fmt(tax.totalTaxableValue)}
              </span>
            </div>
            {tax.supplyType === 'INTER_STATE' ? (
              <div className="flex items-center justify-between text-on-surface-variant">
                <span>IGST</span>
                <span className="tabular-nums font-medium text-on-surface">
                  {fmt(tax.totalIgst)}
                </span>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-on-surface-variant">
                  <span>CGST</span>
                  <span className="tabular-nums font-medium text-on-surface">
                    {fmt(tax.totalCgst)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-on-surface-variant">
                  <span>SGST</span>
                  <span className="tabular-nums font-medium text-on-surface">
                    {fmt(tax.totalSgst)}
                  </span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between text-on-surface-variant">
              <span>Total Tax</span>
              <span className="tabular-nums font-medium text-on-surface">
                {fmt(tax.totalTax)}
              </span>
            </div>
          </>
        )}
        <div className="flex items-center justify-between pt-2 border-t border-border-default text-body-lg font-semibold text-on-surface">
          <span>Grand Total</span>
          <span className="tabular-nums text-primary-container">
            {fmt(sale.total)}
          </span>
        </div>
      </div>

      {/* Rate-wise Tax Summary */}
      {isGstInvoice && rateBuckets.length > 0 && (
        <div className="pt-3 border-t border-border-default space-y-1.5">
          <span className="text-label-sm uppercase tracking-wider text-muted font-medium block">
            Tax Summary
          </span>
          <table className="w-full border-collapse text-left text-label-sm tabular-nums">
            <thead>
              <tr className="border-b border-border-default text-muted">
                <th className="py-1 pr-2 font-medium">Rate / Class</th>
                <th className="py-1 px-2 text-right font-medium">Taxable</th>
                {tax.supplyType === 'INTER_STATE' ? (
                  <th className="py-1 px-2 text-right font-medium">IGST</th>
                ) : (
                  <>
                    <th className="py-1 px-2 text-right font-medium">CGST</th>
                    <th className="py-1 px-2 text-right font-medium">SGST</th>
                  </>
                )}
                <th className="py-1 pl-2 text-right font-medium">Total Tax</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rateBuckets.map((b) => (
                <tr key={b.key}>
                  <td className="py-1 pr-2 text-on-surface">
                    {b.rate > 0 ? `${b.rate}% GST` : b.classification}
                  </td>
                  <td className="py-1 px-2 text-right text-on-surface-variant">{fmt(b.taxableValue)}</td>
                  {tax.supplyType === 'INTER_STATE' ? (
                    <td className="py-1 px-2 text-right text-on-surface-variant">{fmt(b.igstAmount)}</td>
                  ) : (
                    <>
                      <td className="py-1 px-2 text-right text-on-surface-variant">{fmt(b.cgstAmount)}</td>
                      <td className="py-1 px-2 text-right text-on-surface-variant">{fmt(b.sgstAmount)}</td>
                    </>
                  )}
                  <td className="py-1 pl-2 text-right font-medium text-on-surface">{fmt(b.totalTax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sale.note && (
        <div className="pt-3 border-t border-border-default text-body-sm">
          <span className="text-label-sm uppercase tracking-wider text-muted font-medium block mb-0.5">
            Note
          </span>
          <p className="text-on-surface-variant">{sale.note}</p>
        </div>
      )}

      {/* Receipt Footer */}
      <div className="pt-3 border-t border-border-default text-center text-label-sm text-muted">
        <p>Thank you for shopping with {shopName}.</p>
      </div>
    </div>
  );
};

export default PrintableInvoice;
