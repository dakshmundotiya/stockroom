import React, { useState, useEffect } from 'react';
import { Package, AlertCircle, ImageOff, Trash2, Info } from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Input from '../common/Input';
import Select from '../common/Select';

const INITIAL_FORM = {
  name: '',
  category: '',
  sku: '',
  quantity: '0',
  costPrice: '',
  sellingPrice: '',
  lowStockThreshold: '5',
  description: '',
  imageUrl: '',
};

/**
 * Validate HTTP/HTTPS URL strictly on the client before submitting
 */
const isValidHttpUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Reusable Add / Edit Product Slide-Over Drawer
 * Note: Cloudinary binary upload pipeline is scheduled for Phase 9 once credentials are configured.
 */
export const ProductFormModal = ({
  isOpen,
  onClose,
  onSubmit,
  categories = [],
  initialProduct = null,
  isSubmitting = false,
  serverError = '',
}) => {
  const isEditMode = Boolean(initialProduct);
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [removeImage, setRemoveImage] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    if (initialProduct) {
      setForm({
        name: initialProduct.name || '',
        category: initialProduct.category || '',
        sku: initialProduct.sku || '',
        quantity: String(initialProduct.quantity ?? 0),
        costPrice: String(initialProduct.costPrice ?? ''),
        sellingPrice: String(initialProduct.sellingPrice ?? ''),
        lowStockThreshold: String(initialProduct.lowStockThreshold ?? 5),
        description: initialProduct.description || '',
        imageUrl: initialProduct.imageUrl || '',
      });
    } else {
      setForm({
        ...INITIAL_FORM,
        category: categories[0]?.name || '',
      });
    }

    setErrors({});
    setRemoveImage(false);
    setPreviewFailed(false);
  }, [isOpen, initialProduct, categories]);

  const handleChange = (field) => (e) => {
    const value = e.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    if (field === 'imageUrl') {
      setRemoveImage(false);
      setPreviewFailed(false);
    }
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleRemoveImage = () => {
    setForm((prev) => ({ ...prev, imageUrl: '' }));
    setRemoveImage(true);
    setPreviewFailed(false);
  };

  const validate = () => {
    const nextErrors = {};
    const trimmedName = form.name.trim();

    if (!trimmedName) {
      nextErrors.name = 'Product name is required.';
    } else if (trimmedName.length < 2) {
      nextErrors.name = 'Product name must be at least 2 characters.';
    } else if (trimmedName.length > 120) {
      nextErrors.name = 'Product name cannot exceed 120 characters.';
    }

    if (!form.category.trim()) {
      nextErrors.category = 'Please select a category.';
    }

    if (form.sku.trim().length > 64) {
      nextErrors.sku = 'SKU cannot exceed 64 characters.';
    }

    const qtyNum = Number(form.quantity);
    if (form.quantity === '' || !Number.isFinite(qtyNum)) {
      nextErrors.quantity = 'Enter a valid quantity.';
    } else if (qtyNum < 0 || !Number.isInteger(qtyNum)) {
      nextErrors.quantity = 'Quantity must be a non-negative whole number.';
    }

    const costNum = Number(form.costPrice);
    if (form.costPrice === '' || !Number.isFinite(costNum)) {
      nextErrors.costPrice = 'Cost price is required.';
    } else if (costNum < 0) {
      nextErrors.costPrice = 'Cost price cannot be negative.';
    }

    const sellNum = Number(form.sellingPrice);
    if (form.sellingPrice === '' || !Number.isFinite(sellNum)) {
      nextErrors.sellingPrice = 'Selling price is required.';
    } else if (sellNum < 0) {
      nextErrors.sellingPrice = 'Selling price cannot be negative.';
    }

    const thresholdNum = Number(form.lowStockThreshold);
    if (form.lowStockThreshold === '' || !Number.isFinite(thresholdNum)) {
      nextErrors.lowStockThreshold = 'Enter a valid alert threshold.';
    } else if (thresholdNum < 1 || !Number.isInteger(thresholdNum)) {
      nextErrors.lowStockThreshold = 'Threshold must be a whole number of at least 1.';
    }

    if (form.description.trim().length > 2000) {
      nextErrors.description = 'Description cannot exceed 2000 characters.';
    }

    const trimmedUrl = form.imageUrl.trim();
    if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      nextErrors.imageUrl = 'Enter a valid URL starting with http:// or https://.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!validate()) return;

    const payload = {
      name: form.name.trim(),
      category: form.category.trim(),
      sku: form.sku.trim(),
      quantity: Number(form.quantity),
      costPrice: Number(form.costPrice),
      sellingPrice: Number(form.sellingPrice),
      lowStockThreshold: Number(form.lowStockThreshold),
      description: form.description.trim(),
    };

    const trimmedUrl = form.imageUrl.trim();
    if (isEditMode) {
      if (removeImage) {
        payload.removeImage = true;
      } else if (trimmedUrl !== (initialProduct.imageUrl || '')) {
        payload.imageUrl = trimmedUrl || null;
        if (!trimmedUrl) {
          payload.imagePublicId = null;
        }
      }
      if (initialProduct.updatedAt) {
        payload.updatedAt = initialProduct.updatedAt;
      }
    } else if (trimmedUrl) {
      payload.imageUrl = trimmedUrl;
    }

    onSubmit(payload);
  };

  const categoryOptions = [
    ...(categories.length === 0
      ? [{ value: '', label: 'No categories available — create one first' }]
      : [{ value: '', label: 'Select a category' }]),
    ...categories.map((cat) => ({ value: cat.name, label: cat.name })),
  ];

  // Preserve current category option even if category list is still refreshing
  if (
    isEditMode &&
    form.category &&
    !categoryOptions.some((opt) => opt.value === form.category)
  ) {
    categoryOptions.push({ value: form.category, label: form.category });
  }

  const parsedCost = Number(form.costPrice);
  const parsedSell = Number(form.sellingPrice);
  const hasValidPrices =
    form.costPrice !== '' &&
    form.sellingPrice !== '' &&
    Number.isFinite(parsedCost) &&
    Number.isFinite(parsedSell) &&
    parsedCost >= 0 &&
    parsedSell >= 0;
  const unitMargin = hasValidPrices ? parsedSell - parsedCost : null;
  const showPreview = !removeImage && form.imageUrl.trim() && isValidHttpUrl(form.imageUrl.trim());

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => !isSubmitting && onClose()}
      title={isEditMode ? 'Edit Product' : 'Add Product'}
      subtitle={
        isEditMode
          ? `Updating catalog record for ${initialProduct.name}`
          : 'Add a new gift or home décor item to your inventory.'
      }
      width="lg"
      footer={
        <>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="product-form"
            isLoading={isSubmitting}
            disabled={isSubmitting || categories.length === 0}
          >
            {isEditMode ? 'Save Changes' : 'Create Product'}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-error-container/50 border border-error/20 flex items-start gap-2.5 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        {/* Product Image Section */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider">
              Product Image
            </span>
            {showPreview && (
              <button
                type="button"
                onClick={handleRemoveImage}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1 text-label-sm text-error hover:underline cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove image
              </button>
            )}
          </div>

          <div className="flex items-start gap-3">
            <div className="w-20 h-20 rounded-lg bg-surface-container-high border border-border-default flex items-center justify-center overflow-hidden shrink-0 text-muted">
              {showPreview && !previewFailed ? (
                <img
                  src={form.imageUrl.trim()}
                  alt={form.name || 'Product preview'}
                  className="w-full h-full object-cover"
                  onError={() => setPreviewFailed(true)}
                />
              ) : showPreview && previewFailed ? (
                <ImageOff className="w-6 h-6 stroke-[1.5]" />
              ) : (
                <Package className="w-6 h-6 stroke-[1.5]" />
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <Input
                label="Image URL (Optional)"
                type="url"
                placeholder="https://example.com/product-photo.jpg"
                value={form.imageUrl}
                onChange={handleChange('imageUrl')}
                error={errors.imageUrl}
                disabled={isSubmitting}
              />
              <p className="text-label-sm text-muted flex items-start gap-1.5 leading-snug">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary-container" />
                <span>
                  Direct file upload activates once Cloudinary credentials are configured in Phase 9.
                </span>
              </p>
            </div>
          </div>
        </div>

        <hr className="border-border-default" />

        {/* Basic Information */}
        <div className="space-y-3.5">
          <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
            Basic Information
          </span>

          <Input
            label="Product Name *"
            placeholder="e.g. Brass Ganesha Idol 8-inch"
            value={form.name}
            onChange={handleChange('name')}
            error={errors.name}
            disabled={isSubmitting}
            maxLength={120}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Category *"
              value={form.category}
              onChange={handleChange('category')}
              options={categoryOptions}
              error={errors.category}
              disabled={isSubmitting || categories.length === 0}
              required
            />

            <Input
              label="SKU (Optional)"
              placeholder="e.g. SKU-GAN-08"
              value={form.sku}
              onChange={handleChange('sku')}
              error={errors.sku}
              helperText="Auto-uppercased. Leave blank if unused."
              disabled={isSubmitting}
              maxLength={64}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="product-description"
              className="text-label-sm font-medium text-on-surface-variant"
            >
              Description (Optional)
            </label>
            <textarea
              id="product-description"
              rows={3}
              value={form.description}
              onChange={handleChange('description')}
              disabled={isSubmitting}
              maxLength={2000}
              placeholder="Material, dimensions, finish, or care notes..."
              className={`w-full px-3 py-2 rounded bg-surface-container-lowest border text-body-md text-on-surface placeholder:text-muted focus:outline-none focus:ring-1 transition-colors disabled:opacity-50 disabled:bg-surface-recessed ${
                errors.description
                  ? 'border-error focus:border-error focus:ring-error/20'
                  : 'border-border-default hover:border-border-active focus:border-primary-container focus:ring-primary-container'
              }`}
            />
            <div className="flex items-center justify-between">
              {errors.description ? (
                <span className="text-label-sm text-error">{errors.description}</span>
              ) : (
                <span />
              )}
              <span className="text-label-sm text-muted tabular-nums">
                {form.description.length}/2000
              </span>
            </div>
          </div>
        </div>

        <hr className="border-border-default" />

        {/* Inventory Settings */}
        <div className="space-y-3.5">
          <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
            Inventory Settings
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={isEditMode ? 'Quantity on Hand *' : 'Initial Quantity *'}
              type="number"
              min="0"
              step="1"
              value={form.quantity}
              onChange={handleChange('quantity')}
              error={errors.quantity}
              disabled={isSubmitting}
              className="tabular-nums"
              required
            />

            <Input
              label="Low Stock Threshold *"
              type="number"
              min="1"
              step="1"
              value={form.lowStockThreshold}
              onChange={handleChange('lowStockThreshold')}
              error={errors.lowStockThreshold}
              helperText="Alert triggers at or below this count."
              disabled={isSubmitting}
              className="tabular-nums"
              required
            />
          </div>
        </div>

        <hr className="border-border-default" />

        {/* Pricing */}
        <div className="space-y-3.5">
          <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
            Pricing (INR ₹)
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Cost Price (₹) *"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={form.costPrice}
              onChange={handleChange('costPrice')}
              error={errors.costPrice}
              disabled={isSubmitting}
              className="tabular-nums"
              required
            />

            <Input
              label="Selling Price (₹) *"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={form.sellingPrice}
              onChange={handleChange('sellingPrice')}
              error={errors.sellingPrice}
              disabled={isSubmitting}
              className="tabular-nums"
              required
            />
          </div>

          {unitMargin !== null && (
            <div className="px-3 py-2 rounded bg-surface-canvas border border-border-default flex items-center justify-between text-body-sm">
              <span className="text-on-surface-variant">Estimated margin per unit</span>
              <span
                className={`font-semibold tabular-nums ${
                  unitMargin < 0 ? 'text-error' : 'text-primary-container'
                }`}
              >
                ₹{unitMargin.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </span>
            </div>
          )}
        </div>
      </form>
    </Drawer>
  );
};

export default ProductFormModal;
