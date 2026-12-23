import React from 'react';
import { AlertTriangle, AlertCircle } from 'lucide-react';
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
      title="Delete Product"
      description="This action permanently removes the product from your catalog."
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
            Delete Product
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

        <div className="p-3.5 rounded-lg bg-error-container/30 border border-error/15 flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-error shrink-0 mt-0.5" />
          <div className="space-y-1 text-body-sm text-on-surface">
            <p>
              Are you sure you want to delete{' '}
              <strong className="font-semibold">{product?.name}</strong>?
            </p>
            <p className="text-on-surface-variant text-label-sm">
              {product?.sku ? `SKU: ${product.sku} · ` : ''}
              Current stock: <span className="tabular-nums font-medium">{product?.quantity ?? 0}</span> units.
              Any stock transaction logs linked to this product will also be removed.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default DeleteProductModal;
