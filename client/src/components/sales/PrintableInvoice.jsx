import React from 'react';
import { Store } from 'lucide-react';
import { useInventory } from '../../context/InventoryContext';
import { PAYMENT_METHOD_LABELS } from '../../services/saleService';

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
 * Clean, print-friendly retail invoice (no GST/tax calculation in v1).
 * Uses the persisted shop name & address from Settings and reactive currency formatting.
 */
export const PrintableInvoice = ({ sale, className = '' }) => {
  const { settings, formatCurrency } = useInventory();

  if (!sale) return null;

  const shopName = settings?.shopName || 'Stockroom Boutique';
  const storeAddress = settings?.storeAddress || '';
  const paymentLabel = PAYMENT_METHOD_LABELS[sale.paymentMethod] || sale.paymentMethod;
  const snapshot = sale.customerSnapshot || {};
  const billName = snapshot.name || sale.customerName || '';
  const billPhone = snapshot.phone || sale.customerPhone || '';
  const billEmail = snapshot.email || '';
  const billAddress = snapshot.address || '';
  const hasCustomer = Boolean(billName || billPhone || billEmail || billAddress);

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
        </div>

        <div className="text-right space-y-0.5 shrink-0">
          <span className="text-label-sm uppercase tracking-wider text-muted font-medium block">
            Invoice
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
            </div>
          ) : (
            <p className="text-on-surface-variant">Walk-in Customer</p>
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

      {/* Itemized Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-body-sm tabular-nums">
          <thead>
            <tr className="border-b border-border-default text-label-sm uppercase tracking-wider text-muted">
              <th className="py-2 pr-3 font-medium">Item</th>
              <th className="py-2 px-2 text-right font-medium">Qty</th>
              <th className="py-2 px-2 text-right font-medium">Unit Price</th>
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
                <td className="py-2.5 px-2 text-right text-on-surface-variant">{item.quantity}</td>
                <td className="py-2.5 px-2 text-right text-on-surface-variant">
                  {formatCurrency(item.unitPrice)}
                </td>
                <td className="py-2.5 pl-2 text-right font-medium text-on-surface">
                  {formatCurrency(item.lineTotal)}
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
            {formatCurrency(sale.subtotal)}
          </span>
        </div>
        {(sale.discount || 0) > 0 && (
          <div className="flex items-center justify-between text-on-surface-variant">
            <span>Discount</span>
            <span className="tabular-nums font-medium text-error">
              -{formatCurrency(sale.discount)}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between pt-2 border-t border-border-default text-body-lg font-semibold text-on-surface">
          <span>Grand Total</span>
          <span className="tabular-nums text-primary-container">
            {formatCurrency(sale.total)}
          </span>
        </div>
      </div>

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
