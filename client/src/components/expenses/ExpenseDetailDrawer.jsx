import React from 'react';
import {
  Calendar,
  CreditCard,
  Hash,
  Edit3,
  Archive,
  RotateCcw,
  History,
  ArrowRight,
  UserCheck,
} from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { formatCurrency as formatMoney } from '../../utils/currency';
import { EXPENSE_PAYMENT_LABELS } from '../../services/expenseService';

const formatDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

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

const formatAuditValue = (field, value, currency) => {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'amount') return formatMoney(value, currency);
  if (field === 'expenseDate') return formatDate(value);
  return String(value);
};

const FIELD_LABELS = {
  amount: 'Amount',
  expenseDate: 'Expense Date',
  category: 'Category',
};

export const ExpenseDetailDrawer = ({
  expense,
  isOpen,
  onClose,
  onEdit,
  onArchive,
  onRestore,
}) => {
  const history = Array.isArray(expense?.editHistory)
    ? [...expense.editHistory].reverse()
    : [];

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={expense ? expense.title : 'Expense Details'}
      subtitle={
        expense?.isArchived
          ? `Archived ${formatDate(expense.archivedAt)} — excluded from active operating expenses`
          : 'Operating expense details and append-only financial audit trail'
      }
      badge={
        expense && (
          <Badge variant={expense.isArchived ? 'neutral' : 'in-stock'} size="sm" dot>
            {expense.isArchived ? 'Archived' : 'Active'}
          </Badge>
        )
      }
      width="lg"
      footer={
        expense ? (
          <div className="flex items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-2">
              {expense.isArchived ? (
                <Button
                  variant="outline"
                  size="sm"
                  iconLeft={RotateCcw}
                  onClick={() => onRestore && onRestore(expense)}
                >
                  Restore Expense
                </Button>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    iconLeft={Edit3}
                    onClick={() => onEdit && onEdit(expense)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    iconLeft={Archive}
                    className="text-error border-error/30 hover:bg-error-container/30"
                    onClick={() => onArchive && onArchive(expense)}
                  >
                    Archive
                  </Button>
                </>
              )}
            </div>
            <Button variant="primary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : null
      }
    >
      {expense && (
        <div className="space-y-5">
          {/* Amount & Category Highlight */}
          <div className="p-4 rounded-lg bg-surface-canvas border border-border-default flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium block">
                Amount ({expense.currency || 'INR'} snapshot)
              </span>
              <p className="text-headline-lg font-semibold text-on-surface tabular-nums mt-0.5">
                {formatMoney(expense.amount, expense.currency || 'INR')}
              </p>
            </div>
            <Badge variant="primary" size="sm">
              {expense.category}
            </Badge>
          </div>

          {/* Core Meta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-sm">
            <div className="p-3 rounded-lg border border-border-default bg-surface-container-lowest space-y-1">
              <span className="text-label-sm text-muted flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Expense Date
              </span>
              <p className="font-medium text-on-surface tabular-nums">
                {formatDate(expense.expenseDate)}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-border-default bg-surface-container-lowest space-y-1">
              <span className="text-label-sm text-muted flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5" /> Payment Method
              </span>
              <p className="font-medium text-on-surface">
                {EXPENSE_PAYMENT_LABELS[expense.paymentMethod] || expense.paymentMethod}
              </p>
            </div>
          </div>

          {expense.referenceNumber && (
            <div className="text-body-sm space-y-0.5">
              <span className="text-label-sm text-muted inline-flex items-center gap-1">
                <Hash className="w-3.5 h-3.5" /> Reference / Bill #
              </span>
              <p className="font-mono text-on-surface">{expense.referenceNumber}</p>
            </div>
          )}

          {expense.description && (
            <div className="text-body-sm space-y-0.5">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Description
              </span>
              <p className="text-on-surface-variant whitespace-pre-line">{expense.description}</p>
            </div>
          )}

          {expense.notes && (
            <div className="text-body-sm space-y-0.5">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Notes
              </span>
              <p className="text-on-surface-variant whitespace-pre-line">{expense.notes}</p>
            </div>
          )}

          {/* Attribution Metadata */}
          <div className="p-3.5 rounded-lg border border-border-default bg-surface-canvas text-label-sm space-y-1.5 text-on-surface-variant">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-muted">
                <UserCheck className="w-3.5 h-3.5" /> Created
              </span>
              <span className="tabular-nums">
                {expense.createdBy?.username || expense.createdBy?.email || 'System'} •{' '}
                {formatDateTime(expense.createdAt)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Last Updated</span>
              <span className="tabular-nums">
                {expense.updatedBy?.username || expense.updatedBy?.email || 'System'} •{' '}
                {formatDateTime(expense.updatedAt)}
              </span>
            </div>
            {expense.isArchived && (
              <div className="flex items-center justify-between gap-2 text-error">
                <span>Archived</span>
                <span className="tabular-nums">
                  {expense.archivedBy?.username || expense.archivedBy?.email || 'System'} •{' '}
                  {formatDateTime(expense.archivedAt)}
                </span>
              </div>
            )}
          </div>

          {/* Append-Only Financial Edit Audit Trail */}
          <div className="space-y-2.5 pt-2 border-t border-border-default">
            <h3 className="font-title-sm font-semibold text-on-surface flex items-center gap-1.5">
              <History className="w-4 h-4 text-primary-container" />
              Financial Edit History ({history.length})
            </h3>
            <p className="text-label-sm text-muted">
              Append-only log tracking changes to amount, expense date, and category.
            </p>

            {history.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-border-default text-center text-body-sm text-muted">
                No edits to amount, date, or category have been recorded.
              </div>
            ) : (
              <div className="space-y-2.5">
                {history.map((entry, idx) => (
                  <div
                    key={`${entry.editedAt}-${idx}`}
                    className="p-3 rounded-lg border border-border-default bg-surface-container-lowest space-y-2 text-label-sm"
                  >
                    <div className="flex items-center justify-between gap-2 text-muted">
                      <span className="font-medium text-on-surface">
                        {entry.editedBy?.username || entry.editedBy?.email || 'Owner'}
                      </span>
                      <span className="tabular-nums">{formatDateTime(entry.editedAt)}</span>
                    </div>
                    <div className="space-y-1">
                      {(entry.changes || []).map((chg, ci) => (
                        <div key={`${chg.field}-${ci}`} className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="neutral" size="sm">
                            {FIELD_LABELS[chg.field] || chg.field}
                          </Badge>
                          <span className="text-muted line-through tabular-nums">
                            {formatAuditValue(chg.field, chg.oldValue, expense.currency || 'INR')}
                          </span>
                          <ArrowRight className="w-3 h-3 text-muted shrink-0" />
                          <span className="font-semibold text-primary-container tabular-nums">
                            {formatAuditValue(chg.field, chg.newValue, expense.currency || 'INR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
};

export default ExpenseDetailDrawer;
