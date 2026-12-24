import React from 'react';
import { Printer, Lock } from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Badge from '../common/Badge';
import PrintableInvoice from './PrintableInvoice';

/**
 * Read-only Sale / Invoice Detail Drawer with browser print action.
 * Completed sales are immutable and cannot be edited or deleted.
 */
export const SaleDetailDrawer = ({ sale, isOpen, onClose }) => {
  const handlePrint = () => {
    window.print();
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={sale ? `Invoice ${sale.invoiceNumber}` : 'Invoice Details'}
      description="Read-only completed sale record and printable customer receipt"
      width="lg"
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <span className="flex items-center gap-1.5 text-label-sm text-muted">
            <Lock className="w-3.5 h-3.5" />
            Immutable record
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              iconLeft={Printer}
              onClick={handlePrint}
              disabled={!sale}
            >
              Print Invoice
            </Button>
          </div>
        </div>
      }
    >
      {sale && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 text-body-sm">
            <div className="flex items-center gap-2">
              <Badge variant="in-stock" size="sm" dot>
                Paid
              </Badge>
              <Badge variant="neutral" size="sm">
                {sale.itemCount} {sale.itemCount === 1 ? 'unit' : 'units'}
              </Badge>
            </div>
            {sale.createdBy?.username && (
              <span className="text-label-sm text-muted">
                Recorded by <strong className="text-on-surface">{sale.createdBy.username}</strong>
              </span>
            )}
          </div>

          <PrintableInvoice sale={sale} />
        </div>
      )}
    </Drawer>
  );
};

export default SaleDetailDrawer;
