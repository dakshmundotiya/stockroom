import React from 'react';
import { PackageCheck, Edit2, Trash2, Lock, ArrowRight } from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { useInventory } from '../../context/InventoryContext';

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * Purchase Order Detail Drawer:
 * - DRAFT: allows Edit, Delete, and Receive Stock
 * - RECEIVED: read-only immutable view showing exact prev -> new quantity and WAC costPrice snapshots
 */
export const PurchaseDetailDrawer = ({
  purchase,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onReceive,
}) => {
  const { formatCurrency } = useInventory();
  const isReceived = purchase?.status === 'RECEIVED';

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={purchase ? purchase.purchaseNumber : 'Purchase Details'}
      description={
        isReceived
          ? 'Immutable received purchase record with WAC cost snapshots'
          : 'Draft purchase order — stock updates only once received'
      }
      width="lg"
      footer={
        purchase && (
          <div className="flex items-center justify-between gap-3 w-full">
            {isReceived ? (
              <span className="flex items-center gap-1.5 text-label-sm text-muted">
                <Lock className="w-3.5 h-3.5" />
                Immutable record
              </span>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button variant="ghost" size="sm" iconLeft={Trash2} onClick={() => onDelete?.(purchase)} className="text-error hover:bg-error-container/50">
                  Delete
                </Button>
                <Button variant="outline" size="sm" iconLeft={Edit2} onClick={() => onEdit?.(purchase)}>
                  Edit
                </Button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
              {!isReceived && (
                <Button variant="primary" size="sm" iconLeft={PackageCheck} onClick={() => onReceive?.(purchase)}>
                  Receive Stock
                </Button>
              )}
            </div>
          </div>
        )
      }
    >
      {purchase && (
        <div className="space-y-5">
          {/* Status & Meta */}
          <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default space-y-2.5 text-body-sm">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={isReceived ? 'in-stock' : 'low-stock'} dot>
                {isReceived ? 'Received' : 'Draft'}
              </Badge>
              <span className="text-label-sm text-muted tabular-nums">
                {formatDateTime(purchase.purchaseDate)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <span className="text-label-sm uppercase tracking-wider text-muted block">Supplier (Snapshot)</span>
                <p className="font-semibold text-on-surface">{purchase.supplierSnapshot?.name}</p>
                {purchase.supplierSnapshot?.contactPerson && (
                  <p className="text-label-sm text-on-surface-variant">{purchase.supplierSnapshot.contactPerson}</p>
                )}
                {purchase.supplierSnapshot?.phone && (
                  <p className="text-label-sm text-muted tabular-nums">{purchase.supplierSnapshot.phone}</p>
                )}
              </div>

              <div className="sm:text-right">
                <span className="text-label-sm uppercase tracking-wider text-muted block">Reference / Invoice #</span>
                <p className="font-mono font-medium text-on-surface">
                  {purchase.referenceNumber || '—'}
                </p>
                {isReceived && purchase.receivedAt && (
                  <p className="text-label-sm text-muted tabular-nums mt-0.5">
                    Received {formatDateTime(purchase.receivedAt)}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Itemized Lines */}
          <div className="space-y-2">
            <span className="text-label-sm font-semibold uppercase tracking-wider text-muted block">
              Items ({purchase.lineItemCount})
            </span>

            <div className="divide-y divide-border-default rounded-lg border border-border-default bg-surface-container-lowest">
              {(purchase.items || []).map((item, idx) => (
                <div key={`${item.productId}-${idx}`} className="p-3.5 space-y-1.5 text-body-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-on-surface">{item.name}</p>
                      <p className="text-label-sm text-muted">
                        {item.category || 'Uncategorized'}
                        {item.sku ? ` • ${item.sku}` : ''}
                      </p>
                    </div>
                    <span className="font-semibold text-on-surface tabular-nums shrink-0">
                      {formatCurrency(item.lineTotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-label-sm text-on-surface-variant tabular-nums">
                    <span>
                      {item.quantity} {item.quantity === 1 ? 'unit' : 'units'} × {formatCurrency(item.unitCost)}
                    </span>
                    {isReceived && item.previousQuantity !== null && (
                      <span>
                        Stock: {item.previousQuantity} → <strong>{item.newQuantity}</strong>
                      </span>
                    )}
                  </div>

                  {isReceived && item.previousCostPrice !== null && item.newCostPrice !== null && (
                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-primary-light/70 border border-primary-border text-label-sm text-primary-container tabular-nums">
                      <span>WAC Cost:</span>
                      <span>{formatCurrency(item.previousCostPrice)}</span>
                      <ArrowRight className="w-3 h-3" />
                      <strong>{formatCurrency(item.newCostPrice)}</strong>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default space-y-1.5 text-body-sm">
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Total Units</span>
              <span className="font-medium tabular-nums">
                {purchase.totalUnits} {purchase.totalUnits === 1 ? 'unit' : 'units'}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-border-default text-body-lg font-semibold">
              <span>Purchase Total</span>
              <span className="text-primary-container tabular-nums">
                {formatCurrency(purchase.totalAmount)}
              </span>
            </div>
          </div>

          {purchase.notes && (
            <div className="text-body-sm">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium block mb-1">
                Notes
              </span>
              <p className="text-on-surface-variant whitespace-pre-line">{purchase.notes}</p>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
};

export default PurchaseDetailDrawer;
