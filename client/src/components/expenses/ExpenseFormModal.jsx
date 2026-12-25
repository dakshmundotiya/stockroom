import React, { useState, useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import Modal from '../common/Modal';
import Input from '../common/Input';
import Select from '../common/Select';
import Button from '../common/Button';
import { useToast } from '../../context/ToastContext';
import { useInventory } from '../../context/InventoryContext';
import expenseService, {
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
  generateExpenseRequestId,
} from '../../services/expenseService';

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';

const toLocalDateInput = (val) => {
  const d = val ? new Date(val) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const ExpenseFormModal = ({
  isOpen,
  onClose,
  expense = null,
  categoryOptionsList = DEFAULT_EXPENSE_CATEGORIES,
  onSaved,
}) => {
  const { addToast } = useToast();
  const { currencyMeta } = useInventory();
  const isEditing = Boolean(expense && (expense.id || expense._id));
  const expenseId = expense?.id || expense?._id || '';

  const [title, setTitle] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Miscellaneous');
  const [customCategory, setCustomCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => toLocalDateInput(new Date()));
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [clientRequestId, setClientRequestId] = useState('');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const availableCategories =
    Array.isArray(categoryOptionsList) && categoryOptionsList.length > 0
      ? categoryOptionsList
      : DEFAULT_EXPENSE_CATEGORIES;

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setSubmitError('');

    if (isEditing) {
      setTitle(expense.title || '');
      const known = availableCategories.some(
        (c) => c.toLowerCase() === String(expense.category || '').toLowerCase()
      );
      if (known) {
        const match = availableCategories.find(
          (c) => c.toLowerCase() === String(expense.category || '').toLowerCase()
        );
        setSelectedCategory(match || expense.category);
        setCustomCategory('');
      } else {
        setSelectedCategory(CUSTOM_CATEGORY_VALUE);
        setCustomCategory(expense.category || '');
      }
      setAmount(expense.amount !== undefined && expense.amount !== null ? String(expense.amount) : '');
      setExpenseDate(toLocalDateInput(expense.expenseDate));
      setPaymentMethod(expense.paymentMethod || 'CASH');
      setReferenceNumber(expense.referenceNumber || '');
      setDescription(expense.description || '');
      setNotes(expense.notes || '');
      setClientRequestId('');
    } else {
      setTitle('');
      setSelectedCategory('Rent');
      setCustomCategory('');
      setAmount('');
      setExpenseDate(toLocalDateInput(new Date()));
      setPaymentMethod('UPI');
      setReferenceNumber('');
      setDescription('');
      setNotes('');
      setClientRequestId(generateExpenseRequestId());
    }
  }, [isOpen, isEditing, expense, availableCategories]);

  const effectiveCategory =
    selectedCategory === CUSTOM_CATEGORY_VALUE ? customCategory.trim() : selectedCategory;

  const displayCurrencySymbol = isEditing
    ? expense.currency === 'USD'
      ? '$'
      : '₹'
    : currencyMeta.symbol;

  const validate = () => {
    const next = {};
    if (title.trim().length < 2) next.title = 'Title must be at least 2 characters.';
    if (effectiveCategory.length < 2) next.category = 'Category must be at least 2 characters.';
    if (effectiveCategory.length > 60) next.category = 'Category cannot exceed 60 characters.';

    const numAmt = Number(amount);
    if (amount === '' || !Number.isFinite(numAmt) || numAmt <= 0) {
      next.amount = 'Enter a positive amount greater than zero.';
    }

    if (!expenseDate) {
      next.expenseDate = 'Expense date is required.';
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (isSaving) return;
    setSubmitError('');

    if (!validate()) return;

    const payload = {
      title: title.trim(),
      category: effectiveCategory,
      amount: Number(amount),
      expenseDate,
      paymentMethod,
      referenceNumber: referenceNumber.trim(),
      description: description.trim(),
      notes: notes.trim(),
      ...(isEditing
        ? { expectedUpdatedAt: expense.updatedAt || undefined }
        : { clientRequestId }),
    };

    try {
      setIsSaving(true);
      const res = isEditing
        ? await expenseService.updateExpense(expenseId, payload)
        : await expenseService.createExpense(payload);

      addToast({
        type: 'success',
        title: isEditing ? 'Expense Updated' : 'Expense Recorded',
        message: res?.message || `"${payload.title}" saved.`,
      });

      if (onSaved) onSaved(res?.data);
      onClose();
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to save expense.';
      setSubmitError(msg);
      addToast({ type: 'error', title: 'Save Failed', message: msg });
    } finally {
      setIsSaving(false);
    }
  };

  const selectOptions = [
    ...availableCategories.map((c) => ({ value: c, label: c })),
    { value: CUSTOM_CATEGORY_VALUE, label: '+ Custom category…' },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isSaving && onClose()}
      title={isEditing ? 'Edit Expense' : 'Record Expense'}
      description={
        isEditing
          ? `Currency snapshot (${expense.currency || 'INR'}) is locked. Changes to amount, date, or category are logged in the append-only audit trail.`
          : 'Record an operating expense (excludes supplier inventory purchases, which are tracked via COGS when sold).'
      }
      size="lg"
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={isSaving}
            disabled={isSaving}
          >
            {isEditing ? 'Save Changes' : 'Record Expense'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {submitError && (
          <div
            role="alert"
            className="p-2.5 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        <Input
          label="Title *"
          placeholder="e.g. Monthly shop rent, Packaging boxes"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setErrors((p) => ({ ...p, title: '' }));
          }}
          error={errors.title}
          maxLength={120}
          disabled={isSaving}
          autoFocus
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-2">
            <Select
              label="Category *"
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setErrors((p) => ({ ...p, category: '' }));
              }}
              options={selectOptions}
              disabled={isSaving}
              error={selectedCategory !== CUSTOM_CATEGORY_VALUE ? errors.category : ''}
            />
            {selectedCategory === CUSTOM_CATEGORY_VALUE && (
              <Input
                placeholder="Enter custom category name"
                value={customCategory}
                onChange={(e) => {
                  setCustomCategory(e.target.value);
                  setErrors((p) => ({ ...p, category: '' }));
                }}
                error={errors.category}
                maxLength={60}
                size="sm"
                disabled={isSaving}
              />
            )}
          </div>

          <Input
            label={`Amount (${displayCurrencySymbol}) *`}
            type="number"
            min="0.01"
            step="0.01"
            placeholder="0.00"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setErrors((p) => ({ ...p, amount: '' }));
            }}
            error={errors.amount}
            disabled={isSaving}
            className="tabular-nums"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Expense Date *"
            type="date"
            value={expenseDate}
            onChange={(e) => {
              setExpenseDate(e.target.value);
              setErrors((p) => ({ ...p, expenseDate: '' }));
            }}
            error={errors.expenseDate}
            disabled={isSaving}
          />

          <Select
            label="Payment Method *"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            options={EXPENSE_PAYMENT_METHODS}
            disabled={isSaving}
          />
        </div>

        <Input
          label="Reference / Bill # (Optional)"
          placeholder="Receipt #, UPI Ref, Invoice #"
          value={referenceNumber}
          onChange={(e) => setReferenceNumber(e.target.value)}
          maxLength={80}
          disabled={isSaving}
        />

        <div className="space-y-1">
          <label className="block text-label-sm font-medium text-on-surface-variant">
            Description (Optional)
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief details about this expense…"
            maxLength={500}
            disabled={isSaving}
            className="w-full rounded border border-border-default bg-surface-container-lowest px-3 py-2 text-body-sm text-on-surface placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-label-sm font-medium text-on-surface-variant">
            Notes (Optional)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Internal accounting note…"
            maxLength={1000}
            disabled={isSaving}
            className="w-full rounded border border-border-default bg-surface-container-lowest px-3 py-2 text-body-sm text-on-surface placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container"
          />
        </div>
      </form>
    </Modal>
  );
};

export default ExpenseFormModal;
