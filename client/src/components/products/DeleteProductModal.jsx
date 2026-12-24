import React from 'react';
import { Archive, AlertCircle } from 'lucide-react';
import Modal from '../common/Modal';
import Button from '../common/Button';

export const DeleteProductModal = ({
  product,
  isOpen,
  onClose,
  onConfirm,
  isDeleting = false,
  error = '',
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isDeleting && onClose()}
      title="Archive Product"
      description="Removes the product from active listings while preserving its audit history."
      size="sm"
      closeOnBackdrop={!isDeleting}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isDeleting}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            isLoading={isDeleting}
            disabled={isDeleting || !product}
          >
            Archive Product
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <div
            role="alert"
            className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default flex items-start gap-2.5">
          <Archive className="w-5 h-5 text-on-surface-variant shrink-0 mt-0.5" />
          <div className="space-y-1 text-body-sm text-on-surface">
            <p>
              Are you sure you want to archive{' '}
              <strong className="font-semibold">{product?.name}</strong>?
            </p>
            <p className="text-on-surface-variant text-label-sm">
              {product?.sku ? `SKU: ${product.sku} · ` : ''}
              Current stock: <span className="tabular-nums font-medium">{product?.quantity ?? 0}</span> units.
              It will no longer appear in active product lists or accept stock adjustments, and all historical stock transactions will be preserved.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default DeleteProductModal;
