import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Package, Edit2, Archive, RotateCcw, TrendingUp, History, ExternalLink, Loader2, ScanBarcode, Printer, Sparkles, QrCode } from 'lucide-react';
import Drawer from '../common/Drawer';
import Badge from '../common/Badge';
import Button from '../common/Button';
import BarcodeSvg from '../barcode/BarcodeSvg';
import QrCodeSvg from '../barcode/QrCodeSvg';
import { buildSafeQrPayload } from '../../utils/barcodeLabels';
import stockService from '../../services/stockService';
import { useInventory } from '../../context/InventoryContext';

const STATUS_LABELS = {
  'in-stock': 'In Stock',
  'low-stock': 'Low Stock',
  'out-of-stock': 'Out of Stock',
};

const TYPE_META = {
  OPENING_BALANCE: { label: 'Opening', variant: 'primary' },
  STOCK_ADDED: { label: 'Added', variant: 'in-stock' },
  STOCK_REMOVED: { label: 'Removed', variant: 'out-of-stock' },
  MANUAL_ADJUSTMENT: { label: 'Set Qty', variant: 'low-stock' },
  SALE: { label: 'Sale', variant: 'out-of-stock' },
  PURCHASE: { label: 'Purchase', variant: 'in-stock' },
};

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
  onAdjustStock,
  onRestore,
  onGenerateBarcode,
  isGeneratingBarcode = false,
  historyRefreshKey = 0,
}) => {
  const { formatCurrency, settings } = useInventory();
  const [imgFailed, setImgFailed] = useState(false);
  const [showQr, setShowQr] = useState(Boolean(settings?.barcodeSettings?.showQrOnLabels));
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  useEffect(() => {
    setShowQr(Boolean(settings?.barcodeSettings?.showQrOnLabels));
  }, [isOpen, settings?.barcodeSettings?.showQrOnLabels]);

  useEffect(() => {
    setImgFailed(false);
  }, [product?.id, product?.imageUrl]);

  useEffect(() => {
    if (!isOpen || !product?.id) {
      setHistory([]);
      setHistoryError('');
      return undefined;
    }

    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError('');

    stockService
      .getProductTransactions(product.id, { page: 1, limit: 10 })
      .then((res) => {
        if (!cancelled) {
          setHistory(Array.isArray(res?.data) ? res.data : []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHistoryError(err.response?.data?.message || 'Could not load stock history.');
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, product?.id, historyRefreshKey]);

  const isArchived = Boolean(product?.isArchived);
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
          isArchived ? (
            <Badge variant="secondary">Archived</Badge>
          ) : (
            <Badge variant={status} dot>
              {statusLabel}
            </Badge>
          )
        )
      }
      footer={
        product && (
          isArchived ? (
            <div className="flex items-center justify-end w-full gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                Close
              </Button>
              {onRestore && (
                <Button
                  variant="primary"
                  size="sm"
                  iconLeft={RotateCcw}
                  onClick={() => onRestore(product)}
                >
                  Restore Product
                </Button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between w-full gap-2 flex-wrap">
              <Button
                variant="destructive"
                size="sm"
                iconLeft={Archive}
                onClick={() => onDelete(product)}
              >
                Archive
              </Button>

              <div className="flex items-center gap-2">
                {onAdjustStock && (
                  <Button
                    variant="outline"
                    size="sm"
                    iconLeft={TrendingUp}
                    onClick={() => onAdjustStock(product)}
                  >
                    Adjust Stock
                  </Button>
                )}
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
                {product.quantity} {product.quantity === 1 ? 'unit' : 'units'}
              </span>
            </div>
            <div>
              <span className="text-label-sm text-muted block">Low Stock Threshold</span>
              <span className="text-body-lg font-medium text-on-surface tabular-nums">
                {product.lowStockThreshold} {product.lowStockThreshold === 1 ? 'unit' : 'units'}
              </span>
            </div>
          </div>

          {/* Barcode & Optional QR Code */}
          <div className="p-3.5 bg-surface-container-lowest rounded-lg border border-border-default space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <ScanBarcode className="w-4 h-4 text-primary-container" />
                <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider">
                  Barcode & Label
                </span>
                {product.barcodeFormat && (
                  <Badge variant="neutral" size="sm">{product.barcodeFormat}</Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {(product.barcode || product.sku) && (
                  <button
                    type="button"
                    onClick={() => setShowQr((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-label-sm text-on-surface-variant hover:text-on-surface px-2 py-1 rounded border border-border-default bg-surface-canvas cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{showQr ? 'Hide QR' : 'Show QR'}</span>
                  </button>
                )}
                {!isArchived && (
                  <Link
                    to={`/labels?productId=${product.id}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 text-label-sm font-medium text-primary-container hover:underline px-2 py-1"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Label</span>
                  </Link>
                )}
              </div>
            </div>

            {product.barcode ? (
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 p-3 rounded bg-white border border-border-default">
                <BarcodeSvg
                  value={product.barcode}
                  format={product.barcodeFormat || 'CODE128'}
                  height={40}
                  width={1.5}
                  fontSize={11}
                />
                {showQr && (
                  <QrCodeSvg
                    value={buildSafeQrPayload(product)}
                    size={68}
                    className="border border-border-default shrink-0"
                    title={`QR lookup for ${product.name}`}
                  />
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded bg-surface-canvas border border-dashed border-border-default">
                <span className="text-label-sm text-muted">
                  No barcode assigned yet (SKU and barcode are independent).
                </span>
                {!isArchived && onGenerateBarcode && (
                  <Button
                    size="sm"
                    variant="outline"
                    iconLeft={Sparkles}
                    isLoading={isGeneratingBarcode}
                    disabled={isGeneratingBarcode}
                    onClick={() => onGenerateBarcode(product)}
                  >
                    Generate Barcode
                  </Button>
                )}
              </div>
            )}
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

          {/* Embedded Immutable Stock History */}
          <div className="p-3.5 bg-surface-container-lowest rounded-lg border border-border-default space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <History className="w-4 h-4 text-primary-container" />
                <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider">
                  Recent Stock History
                </span>
              </div>
              <Link
                to={`/transactions?productId=${product.id}`}
                onClick={onClose}
                className="inline-flex items-center gap-1 text-label-sm text-primary-container hover:underline"
              >
                <span>View all</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>

            {historyLoading ? (
              <div className="flex items-center gap-2 py-3 text-body-sm text-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading history...</span>
              </div>
            ) : historyError ? (
              <p className="text-label-sm text-error">{historyError}</p>
            ) : history.length === 0 ? (
              <p className="text-label-sm text-muted italic">
                No stock transactions recorded for this product yet.
              </p>
            ) : (
              <div className="divide-y divide-border-default max-h-64 overflow-y-auto pr-1">
                {history.map((tx) => {
                  const meta = TYPE_META[tx.transactionType] || { label: tx.transactionType, variant: 'neutral' };
                  const isPositive = tx.changeAmount > 0;
                  return (
                    <div key={tx.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant={meta.variant} size="sm">
                          {meta.label}
                        </Badge>
                        <div className="flex items-center gap-2 text-body-sm tabular-nums">
                          <span className="text-muted">
                            {tx.previousQuantity} → {tx.newQuantity}
                          </span>
                          <span className={`font-semibold ${isPositive ? 'text-[#24583e]' : 'text-error'}`}>
                            {isPositive ? `+${tx.changeAmount}` : tx.changeAmount}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-label-sm text-on-surface-variant">
                        <span className="truncate">{tx.reason || '—'}</span>
                        <span className="text-muted whitespace-nowrap tabular-nums">
                          {formatDate(tx.createdAt)}
                        </span>
                      </div>
                      {tx.note && (
                        <p className="text-label-sm text-muted line-clamp-2">{tx.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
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
