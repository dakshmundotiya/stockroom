import React, { useState, useEffect } from 'react';
import { Package, Edit2, Trash2 } from 'lucide-react';
import Drawer from '../common/Drawer';
import Badge from '../common/Badge';
import Button from '../common/Button';

const STATUS_LABELS = {
  'in-stock': 'In Stock',
  'low-stock': 'Low Stock',
  'out-of-stock': 'Out of Stock',
};

const formatCurrency = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const formatDate = (val) => {
  if (!val) return '—';
  const date = new Date(val);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const ProductDetailDrawer = ({
  product,
  isOpen,
  onClose,
  onEdit,
  onDelete,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [product?.id, product?.imageUrl]);

  const status = product?.stockStatus || 'out-of-stock';
  const statusLabel = STATUS_LABELS[status] || status;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={product?.name || 'Product Details'}
      subtitle={product?.sku ? `SKU: ${product.sku}` : 'No SKU assigned'}
      badge={
        product && (
          <Badge variant={status} dot>
            {statusLabel}
          </Badge>
        )
      }
      footer={
        product && (
          <div className="flex items-center justify-between w-full gap-2">
            <Button
              variant="destructive"
              size="sm"
              iconLeft={Trash2}
              onClick={() => onDelete(product)}
            >
              Delete
            </Button>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                iconLeft={Edit2}
                onClick={() => onEdit(product)}
              >
                Edit Product
              </Button>
            </div>
          </div>
        )
      }
    >
      {product && (
        <div className="space-y-5">
          {/* Product Image */}
          <div className="aspect-[4/3] w-full rounded-lg bg-surface-container-high border border-border-default flex items-center justify-center overflow-hidden text-muted">
            {product.imageUrl && !imgFailed ? (
              <img
                src={product.imageUrl}
                alt={product.name}
                className="w-full h-full object-cover"
                onError={() => setImgFailed(true)}
              />
            ) : (
              <div className="flex flex-col items-center gap-2">
                <Package className="w-12 h-12 stroke-[1.2]" />
                <span className="text-label-sm">No image uploaded</span>
              </div>
            )}
          </div>

          {/* Category & Description */}
          <div className="space-y-3">
            <div>
              <span className="text-label-sm text-muted uppercase tracking-wider block mb-1">
                Category
              </span>
              <Badge variant="neutral" size="md">
                {product.category}
              </Badge>
            </div>

            <div>
              <span className="text-label-sm text-muted uppercase tracking-wider block mb-1">
                Description
              </span>
              <p className="text-body-md text-on-surface-variant whitespace-pre-line">
                {product.description || (
                  <span className="italic text-muted">No description provided.</span>
                )}
              </p>
            </div>
          </div>

          {/* Pricing & Stock Summary */}
          <div className="grid grid-cols-2 gap-3 p-3.5 bg-surface-canvas rounded-lg border border-border-default">
            <div>
              <span className="text-label-sm text-muted block">Cost Price</span>
              <span className="text-body-lg font-semibold text-on-surface tabular-nums">
                {formatCurrency(product.costPrice)}
              </span>
            </div>
            <div>
              <span className="text-label-sm text-muted block">Selling Price</span>
              <span className="text-body-lg font-semibold text-primary-container tabular-nums">
                {formatCurrency(product.sellingPrice)}
              </span>
            </div>
            <div>
              <span className="text-label-sm text-muted block">Current Stock</span>
              <span className="text-body-lg font-semibold text-on-surface tabular-nums">
                {product.quantity} units
              </span>
            </div>
            <div>
              <span className="text-label-sm text-muted block">Low Stock Threshold</span>
              <span className="text-body-lg font-medium text-on-surface tabular-nums">
                {product.lowStockThreshold} units
              </span>
            </div>
          </div>

          {/* Inventory Valuation (from backend model virtuals) */}
          <div className="p-3.5 bg-surface-container-lowest rounded-lg border border-border-default space-y-2.5">
            <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
              Stock Valuation
            </span>
            <div className="flex items-center justify-between text-body-sm">
              <span className="text-on-surface-variant">Total Cost Value</span>
              <span className="font-medium text-on-surface tabular-nums">
                {formatCurrency(product.inventoryCostValue ?? product.quantity * product.costPrice)}
              </span>
            </div>
            <div className="flex items-center justify-between text-body-sm">
              <span className="text-on-surface-variant">Estimated Selling Value</span>
              <span className="font-medium text-on-surface tabular-nums">
                {formatCurrency(product.estimatedSellingValue ?? product.quantity * product.sellingPrice)}
              </span>
            </div>
            <hr className="border-border-default" />
            <div className="flex items-center justify-between text-body-sm">
              <span className="font-medium text-on-surface">Potential Gross Margin</span>
              <span
                className={`font-semibold tabular-nums ${
                  (product.potentialGrossMargin ?? 0) < 0 ? 'text-error' : 'text-primary-container'
                }`}
              >
                {formatCurrency(
                  product.potentialGrossMargin ??
                    product.quantity * (product.sellingPrice - product.costPrice)
                )}
              </span>
            </div>
          </div>

          {/* Timestamps */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-label-sm text-muted pt-1">
            <div>
              <span className="uppercase tracking-wider block">Added</span>
              <span className="text-on-surface-variant">{formatDate(product.createdAt)}</span>
            </div>
            <div>
              <span className="uppercase tracking-wider block">Last Updated</span>
              <span className="text-on-surface-variant">{formatDate(product.updatedAt)}</span>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
};

export default ProductDetailDrawer;
