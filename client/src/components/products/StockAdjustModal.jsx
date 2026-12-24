import React, { useState, useEffect } from 'react';
import { Plus, Minus, Equal, AlertCircle, ArrowRight } from 'lucide-react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Input from '../common/Input';
import Select from '../common/Select';
import { STOCK_REASONS } from '../../services/stockService';

const MODES = [
  { id: 'ADD', label: 'Add Stock', icon: Plus },
  { id: 'REMOVE', label: 'Remove Stock', icon: Minus },
  { id: 'SET', label: 'Set Quantity', icon: Equal },
];

export const StockAdjustModal = ({
  product,
  isOpen,
  onClose,
  onSubmit,
  isSubmitting = false,
  serverError = '',
}) => {
  const [action, setAction] = useState('ADD');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState(STOCK_REASONS[0]);
  const [note, setNote] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setAction('ADD');
    setAmount('');
    setReason(STOCK_REASONS[0]);
    setNote('');
    setValidationError('');
  }, [isOpen, product?.id]);

  const currentQty = product?.quantity ?? 0;
  const parsedAmount = amount === '' ? null : Number(amount);
  const isWholeNumber = parsedAmount !== null && Number.isFinite(parsedAmount) && Number.isInteger(parsedAmount);

  // Live preview only (backend always recomputes authoritatively!)
  let previewQty = null;
  let previewDelta = null;
  let previewError = '';

  if (amount !== '') {
    if (!isWholeNumber) {
      previewError = 'Quantity must be a whole integer.';
    } else if (action === 'ADD') {
      if (parsedAmount <= 0) {
        previewError = 'Add amount must be greater than 0.';
      } else {
        previewQty = currentQty + parsedAmount;
        previewDelta = parsedAmount;
      }
    } else if (action === 'REMOVE') {
      if (parsedAmount <= 0) {
        previewError = 'Remove amount must be greater than 0.';
      } else if (parsedAmount > currentQty) {
        previewError = `Cannot remove ${parsedAmount} unit(s); only ${currentQty} available.`;
      } else {
        previewQty = currentQty - parsedAmount;
        previewDelta = -parsedAmount;
      }
    } else if (action === 'SET') {
      if (parsedAmount < 0) {
        previewError = 'Target quantity cannot be negative.';
      } else if (parsedAmount === currentQty) {
        previewError = `Quantity is already ${currentQty}. Enter a different value.`;
      } else {
        previewQty = parsedAmount;
        previewDelta = parsedAmount - currentQty;
      }
    }
  }

  const handleActionChange = (nextAction) => {
    if (isSubmitting) return;
    setAction(nextAction);
    setValidationError('');
    if (nextAction === 'SET') {
      setAmount(String(currentQty));
      setReason('Stock correction');
    } else {
      setAmount('');
      setReason(nextAction === 'ADD' ? 'Purchase / New stock' : 'Damaged goods');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmitting || !product) return;
    setValidationError('');

    if (amount === '' || !isWholeNumber) {
      setValidationError('Please enter a valid whole integer quantity.');
      return;
    }
    if (previewError) {
      setValidationError(previewError);
      return;
    }
    if (!reason.trim()) {
      setValidationError('Please select a reason for this adjustment.');
      return;
    }

    onSubmit(product.id, {
      action,
      amount: parsedAmount,
      reason: reason.trim(),
      note: note.trim(),
      expectedQuantity: currentQty,
    });
  };

  const reasonOptions = STOCK_REASONS.map((r) => ({ value: r, label: r }));
  const displayError = validationError || serverError;
  const canConfirm = Boolean(product && previewQty !== null && !previewError && reason.trim() && !isSubmitting);

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isSubmitting && onClose()}
      title="Adjust Stock"
      description={product ? product.name : 'Update inventory quantity and log the transaction.'}
      size="md"
      closeOnBackdrop={!isSubmitting}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="stock-adjust-form"
            isLoading={isSubmitting}
            disabled={!canConfirm}
          >
            Confirm Adjustment
          </Button>
        </>
      }
    >
      <form id="stock-adjust-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {displayError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        {/* Current Stock Summary */}
        <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-label-sm text-muted uppercase tracking-wider block">
              {product?.sku ? `SKU: ${product.sku}` : 'Current Stock'}
            </span>
            <span className="text-body-md font-semibold text-on-surface truncate block">
              {product?.name}
            </span>
          </div>
          <div className="text-right shrink-0">
            <span className="text-label-sm text-muted block">On Hand</span>
            <span className="text-headline-sm font-bold text-on-surface tabular-nums">
              {currentQty} units
            </span>
          </div>
        </div>

        {/* Adjustment Type Selector */}
        <div className="space-y-1.5">
          <span className="text-label-sm font-medium text-on-surface-variant block">
            Adjustment Type
          </span>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((mode) => {
              const Icon = mode.icon;
              const active = action === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleActionChange(mode.id)}
                  className={`flex items-center justify-center gap-1.5 h-9 px-2 rounded border text-label-sm font-medium transition-all cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-primary-container text-white border-primary-container shadow-xs'
                      : 'bg-surface-container-lowest text-on-surface-variant border-border-default hover:border-border-active hover:text-on-surface'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{mode.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quantity Input */}
        <Input
          label={
            action === 'ADD'
              ? 'Units to Add *'
              : action === 'REMOVE'
              ? 'Units to Remove *'
              : 'New Exact Quantity *'
          }
          type="number"
          min={action === 'SET' ? '0' : '1'}
          step="1"
          placeholder={action === 'SET' ? String(currentQty) : 'e.g. 5'}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setValidationError('');
          }}
          error={previewError}
          disabled={isSubmitting}
          className="tabular-nums"
          autoFocus
          required
        />

        {/* Reason Dropdown */}
        <Select
          label="Reason *"
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setValidationError('');
          }}
          options={reasonOptions}
          disabled={isSubmitting}
          required
        />

        {/* Optional Note */}
        <div className="flex flex-col gap-1">
          <label
            htmlFor="stock-adjust-note"
            className="text-label-sm font-medium text-on-surface-variant"
          >
            Note (Optional)
          </label>
          <textarea
            id="stock-adjust-note"
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={isSubmitting}
            placeholder="e.g. Supplier invoice #402, chipped rim found during count..."
            className="w-full px-3 py-2 rounded bg-surface-container-lowest border border-border-default text-body-sm text-on-surface placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container disabled:opacity-50"
          />
          <span className="text-right text-label-sm text-muted tabular-nums">
            {note.length}/1000
          </span>
        </div>

        {/* Live Resulting Stock Preview */}
        {previewQty !== null && !previewError && (
          <div className="p-3 rounded-lg bg-[#ebf3ee] border border-[#d8e8de] flex items-center justify-between gap-2">
            <span className="text-body-sm font-medium text-[#24583e]">
              Resulting Stock Preview
            </span>
            <div className="flex items-center gap-2 tabular-nums">
              <span className="text-body-sm text-on-surface-variant">{currentQty}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#24583e]" />
              <span className="text-body-md font-bold text-[#064028]">
                {previewQty} units
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-label-sm font-semibold ${
                  previewDelta > 0
                    ? 'bg-white text-[#24583e]'
                    : 'bg-[#fdece9] text-[#d33b27]'
                }`}
              >
                {previewDelta > 0 ? `+${previewDelta}` : previewDelta}
              </span>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
};

export default StockAdjustModal;
