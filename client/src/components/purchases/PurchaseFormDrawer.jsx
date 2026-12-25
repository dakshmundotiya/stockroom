import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, AlertCircle } from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Input from '../common/Input';
import Select from '../common/Select';
import { useInventory } from '../../context/InventoryContext';

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const toDateInput = (val) => {
  if (!val) {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return toDateInput(null);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Reusable Create / Edit Draft Purchase Order Drawer.
 * Server recalculates authoritative line totals, WAC cost, and grand totals.
 */
export const PurchaseFormDrawer = ({
  isOpen,
  onClose,
  onSubmit,
  suppliers = [],
  products = [],
  initialPurchase = null,
  isSubmitting = false,
  serverError = '',
}) => {
  const { formatCurrency, currencyMeta } = useInventory();
  const isEditMode = Boolean(initialPurchase);

  const [supplierId, setSupplierId] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(toDateInput(null));
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([]);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (initialPurchase) {
      setSupplierId(initialPurchase.supplierId || '');
      setReferenceNumber(initialPurchase.referenceNumber || '');
      setPurchaseDate(toDateInput(initialPurchase.purchaseDate));
      setNotes(initialPurchase.notes || '');
      setLines(
        (initialPurchase.items || []).map((item) => ({
          productId: item.productId,
          quantity: String(item.quantity),
          unitCost: String(item.unitCost),
        }))
      );
    } else {
      setSupplierId(suppliers[0]?.id || '');
      setReferenceNumber('');
      setPurchaseDate(toDateInput(null));
      setNotes('');
      setLines(
        products.length > 0
          ? [{ productId: products[0].id, quantity: '1', unitCost: String(products[0].costPrice ?? 0) }]
          : []
      );
    }
    setLocalError('');
  }, [isOpen, initialPurchase, suppliers, products]);

  const supplierOptions = suppliers.map((s) => ({
    value: s.id,
    label: s.name,
  }));

  const productOptions = products.map((p) => ({
    value: p.id,
    label: `${p.name}${p.sku ? ` (${p.sku})` : ''} — ${p.quantity} in stock`,
  }));

  const handleAddLine = () => {
    if (products.length === 0) return;
    const unused = products.find((p) => !lines.some((l) => l.productId === p.id)) || products[0];
    setLines((prev) => [
      ...prev,
      { productId: unused.id, quantity: '1', unitCost: String(unused.costPrice ?? 0) },
    ]);
  };

  const handleLineChange = (index, field, value) => {
    setLocalError('');
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        if (field === 'productId') {
          const prod = products.find((p) => p.id === value);
          return {
            ...line,
            productId: value,
            unitCost: prod ? String(prod.costPrice ?? 0) : line.unitCost,
          };
        }
        return { ...line, [field]: value };
      })
    );
  };

  const handleRemoveLine = (index) => {
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  const estimatedTotal = useMemo(() => {
    return roundMoney(
      lines.reduce((sum, line) => {
        const q = Number(line.quantity);
        const c = Number(line.unitCost);
        if (!Number.isFinite(q) || !Number.isFinite(c) || q < 0 || c < 0) return sum;
        return sum + q * c;
      }, 0)
    );
  }, [lines]);

  const estimatedUnits = useMemo(() => {
    return lines.reduce((sum, line) => {
      const q = Number(line.quantity);
      return Number.isFinite(q) && q > 0 ? sum + Math.floor(q) : sum;
    }, 0);
  }, [lines]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setLocalError('');

    if (!supplierId) {
      setLocalError('Please select an active supplier.');
      return;
    }
    if (lines.length === 0) {
      setLocalError('Add at least one product to the purchase.');
      return;
    }

    const normalizedItems = [];
    for (const line of lines) {
      const qty = Number(line.quantity);
      const cost = Number(line.unitCost);
      if (!line.productId) {
        setLocalError('Every line must select a product.');
        return;
      }
      if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty < 1) {
        setLocalError('Every item quantity must be a positive whole number.');
        return;
      }
      if (!Number.isFinite(cost) || cost < 0) {
        setLocalError('Every item unit cost must be 0 or greater.');
        return;
      }
      normalizedItems.push({
        productId: line.productId,
        quantity: qty,
        unitCost: roundMoney(cost),
      });
    }

    onSubmit({
      supplierId,
      referenceNumber: referenceNumber.trim(),
      purchaseDate,
      notes: notes.trim(),
      items: normalizedItems,
    });
  };

  const displayError = localError || serverError;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => !isSubmitting && onClose()}
      title={isEditMode ? `Edit Draft ${initialPurchase.purchaseNumber}` : 'New Purchase (Draft)'}
      description="Inventory and weighted-average cost update only when you receive this purchase."
      width="lg"
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="text-body-sm tabular-nums">
            <span className="text-muted">Est. Total: </span>
            <strong className="text-primary-container">{formatCurrency(estimatedTotal)}</strong>
            <span className="text-muted ml-2">({estimatedUnits} {estimatedUnits === 1 ? 'unit' : 'units'})</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="purchase-draft-form"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              disabled={isSubmitting || suppliers.length === 0 || products.length === 0}
            >
              {isEditMode ? 'Save Draft' : 'Create Draft'}
            </Button>
          </div>
        </div>
      }
    >
      <form id="purchase-draft-form" onSubmit={handleSubmit} className="space-y-4">
        {displayError && (
          <div
            role="alert"
            className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        {suppliers.length === 0 && (
          <div className="p-3 rounded bg-surface-canvas border border-border-default text-body-sm text-on-surface-variant">
            No active suppliers yet. Add a supplier on the Suppliers page before creating a purchase.
          </div>
        )}

        <Select
          label="Supplier *"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          options={supplierOptions}
          disabled={isSubmitting || suppliers.length === 0}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Supplier Invoice / Ref #"
            placeholder="e.g., BILL-2026-041"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
            maxLength={80}
            disabled={isSubmitting}
          />
          <Input
            label="Purchase Date"
            type="date"
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <hr className="border-border-default" />

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider">
              Items ({currencyMeta.label})
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              iconLeft={Plus}
              onClick={handleAddLine}
              disabled={isSubmitting || products.length === 0}
            >
              Add Line
            </Button>
          </div>

          <div className="space-y-2.5">
            {lines.map((line, idx) => {
              const lineTotal = roundMoney((Number(line.quantity) || 0) * (Number(line.unitCost) || 0));
              return (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-surface-canvas border border-border-default space-y-2.5"
                >
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <Select
                        label={`Product #${idx + 1}`}
                        size="sm"
                        value={line.productId}
                        onChange={(e) => handleLineChange(idx, 'productId', e.target.value)}
                        options={productOptions}
                        disabled={isSubmitting}
                      />
                    </div>
                    {lines.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleRemoveLine(idx)}
                        disabled={isSubmitting}
                        title="Remove line"
                        className="text-muted hover:text-error shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 items-end">
                    <Input
                      label="Qty *"
                      type="number"
                      min="1"
                      step="1"
                      size="sm"
                      value={line.quantity}
                      onChange={(e) => handleLineChange(idx, 'quantity', e.target.value)}
                      disabled={isSubmitting}
                      className="tabular-nums"
                    />
                    <Input
                      label={`Unit Cost (${currencyMeta.symbol}) *`}
                      type="number"
                      min="0"
                      step="0.01"
                      size="sm"
                      value={line.unitCost}
                      onChange={(e) => handleLineChange(idx, 'unitCost', e.target.value)}
                      disabled={isSubmitting}
                      className="tabular-nums"
                    />
                    <div className="text-right pb-1.5">
                      <span className="text-label-sm text-muted block">Line Total</span>
                      <span className="text-body-sm font-semibold text-on-surface tabular-nums">
                        {formatCurrency(lineTotal)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <Input
          label="Notes (Optional)"
          placeholder="Delivery or wholesale terms note…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          disabled={isSubmitting}
        />

        <p className="text-label-sm text-muted">
          No GST/tax calculations are applied in v1. On receipt, product cost price updates using Weighted Average Cost (WAC).
        </p>
      </form>
    </Drawer>
  );
};

export default PurchaseFormDrawer;
