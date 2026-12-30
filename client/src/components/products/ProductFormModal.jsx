import React, { useState, useEffect, useRef } from 'react';
import {
  Package,
  AlertCircle,
  AlertTriangle,
  ImageOff,
  Trash2,
  Upload,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ScanBarcode,
  Sparkles,
} from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Input from '../common/Input';
import Select from '../common/Select';
import BarcodeSvg from '../barcode/BarcodeSvg';
import { useInventory } from '../../context/InventoryContext';
import { TAX_CLASSIFICATION_OPTIONS, HSN_SAC_RE } from '../../utils/indianStates';
import { BARCODE_FORMAT_OPTIONS, isValidEan13Client } from '../../utils/barcodeLabels';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const INITIAL_FORM = {
  name: '',
  category: '',
  sku: '',
  barcode: '',
  barcodeFormat: 'EAN13',
  quantity: '0',
  costPrice: '',
  sellingPrice: '',
  hsnSacCode: '',
  taxClassification: 'NON_GST',
  gstRate: '',
  taxPricingMode: 'INHERIT',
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
 * Validate selected image file before uploading
 */
const validateImageFile = (file) => {
  if (!file) return 'Please select an image file.';
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext));

  if (!ALLOWED_MIME_TYPES.includes(mime) || !hasAllowedExt) {
    return 'Unsupported format. Please choose a JPG, JPEG, PNG, or WebP image.';
  }
  if (file.size === 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 5 MB.`;
  }
  return null;
};

/**
 * Reusable Add / Edit Product Slide-Over Drawer with secure Cloudinary image upload.
 */
export const ProductFormModal = ({
  isOpen,
  onClose,
  onSubmit,
  onUploadImage,
  onRemoveImage,
  onGenerateBarcode,
  categories = [],
  initialProduct = null,
  isSubmitting = false,
  isUploadingImage = false,
  isGeneratingBarcode = false,
  uploadProgress = 0,
  serverError = '',
}) => {
  const isEditMode = Boolean(initialProduct);
  const { settings, settingsLoaded, currencyMeta, formatCurrency } = useInventory();
  const fileInputRef = useRef(null);
  const thresholdTouchedRef = useRef(false);

  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState('');
  const [fileError, setFileError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [removeExistingUrl, setRemoveExistingUrl] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [showUrlOption, setShowUrlOption] = useState(false);

  const isBusy = isSubmitting || isUploadingImage || isGeneratingBarcode;

  // Initialize form state when drawer opens or target product changes
  useEffect(() => {
    if (!isOpen) return;

    const defaultBcFormat = settings?.barcodeSettings?.defaultFormat || 'EAN13';

    if (initialProduct) {
      setForm({
        name: initialProduct.name || '',
        category: initialProduct.category || '',
        sku: initialProduct.sku || '',
        barcode: initialProduct.barcode || '',
        barcodeFormat: initialProduct.barcodeFormat || defaultBcFormat,
        quantity: String(initialProduct.quantity ?? 0),
        costPrice: String(initialProduct.costPrice ?? ''),
        sellingPrice: String(initialProduct.sellingPrice ?? ''),
        hsnSacCode: initialProduct.hsnSacCode || '',
        taxClassification: initialProduct.taxClassification || 'NON_GST',
        gstRate:
          initialProduct.gstRate !== null && initialProduct.gstRate !== undefined
            ? String(initialProduct.gstRate)
            : '',
        taxPricingMode: initialProduct.taxPricingMode || 'INHERIT',
        lowStockThreshold: String(initialProduct.lowStockThreshold ?? 5),
        description: initialProduct.description || '',
        imageUrl: initialProduct.imageUrl || '',
      });
      setShowUrlOption(Boolean(initialProduct.imageUrl && !initialProduct.imagePublicId));
    } else {
      setForm({
        ...INITIAL_FORM,
        category: categories[0]?.name || '',
        barcodeFormat: defaultBcFormat,
        lowStockThreshold: String(settings?.defaultLowStockThreshold ?? 5),
      });
      setShowUrlOption(false);
    }

    setErrors({});
    setSelectedFile(null);
    setFileError('');
    setIsDragging(false);
    setRemoveExistingUrl(false);
    setPreviewFailed(false);
    thresholdTouchedRef.current = false;
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [isOpen, initialProduct?.id, initialProduct?.imageUrl, initialProduct?.imagePublicId, categories]);

  // If settings finish loading after Add drawer opened, apply default threshold if untouched
  useEffect(() => {
    if (!isOpen || isEditMode || !settingsLoaded || thresholdTouchedRef.current) return;
    setForm((prev) => ({
      ...prev,
      lowStockThreshold: String(settings?.defaultLowStockThreshold ?? 5),
    }));
  }, [isOpen, isEditMode, settingsLoaded, settings?.defaultLowStockThreshold]);

  // Create and clean up object URL for local file preview
  useEffect(() => {
    if (!selectedFile) {
      setSelectedPreviewUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setSelectedPreviewUrl(objectUrl);
    setPreviewFailed(false);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  const handleChange = (field) => (e) => {
    const value = e.target.value;
    if (field === 'lowStockThreshold') {
      thresholdTouchedRef.current = true;
    }
    setForm((prev) => ({ ...prev, [field]: value }));
    if (field === 'imageUrl') {
      setRemoveExistingUrl(false);
      setPreviewFailed(false);
      if (value.trim()) {
        setSelectedFile(null);
        setFileError('');
      }
    }
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleFileSelection = (file) => {
    if (isBusy || !file) return;
    setFileError('');
    const validationError = validateImageFile(file);
    if (validationError) {
      setFileError(validationError);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setSelectedFile(file);
    setRemoveExistingUrl(false);
    setPreviewFailed(false);
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelection(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isBusy) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelection(file);
  };

  const handleClearSelectedFile = () => {
    setSelectedFile(null);
    setFileError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImmediateUpload = async () => {
    if (!isEditMode || !selectedFile || !onUploadImage || isBusy) return;
    setFileError('');
    const ok = await onUploadImage(initialProduct.id, selectedFile);
    if (ok) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveImage = async () => {
    if (isBusy) return;
    setFileError('');

    // If only a local un-uploaded file was staged, simply clear it
    if (selectedFile) {
      handleClearSelectedFile();
      return;
    }

    // If editing an existing persisted image, call DELETE /api/products/:id/image
    if (isEditMode && initialProduct?.imageUrl && onRemoveImage) {
      const ok = await onRemoveImage(initialProduct.id);
      if (ok) {
        setForm((prev) => ({ ...prev, imageUrl: '' }));
        setRemoveExistingUrl(true);
      }
      return;
    }

    setForm((prev) => ({ ...prev, imageUrl: '' }));
    setRemoveExistingUrl(true);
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

    const trimmedBarcode = form.barcode.trim();
    if (trimmedBarcode) {
      if (trimmedBarcode.length > 48) {
        nextErrors.barcode = 'Barcode cannot exceed 48 characters.';
      } else if (form.barcodeFormat === 'EAN13' || /^\d{13}$/.test(trimmedBarcode)) {
        if (!isValidEan13Client(trimmedBarcode)) {
          nextErrors.barcode = 'Enter a valid 13-digit EAN-13 barcode with a valid check digit.';
        }
      } else if (!/^[\x20-\x7E]+$/.test(trimmedBarcode)) {
        nextErrors.barcode = 'Code 128 barcode may only contain printable ASCII characters.';
      }
    }

    if (!isEditMode) {
      const qtyNum = Number(form.quantity);
      if (form.quantity === '' || !Number.isFinite(qtyNum)) {
        nextErrors.quantity = 'Enter a valid quantity.';
      } else if (qtyNum < 0 || !Number.isInteger(qtyNum)) {
        nextErrors.quantity = 'Quantity must be a non-negative whole number.';
      }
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

    const trimmedHsn = form.hsnSacCode.trim();
    if (trimmedHsn && !HSN_SAC_RE.test(trimmedHsn)) {
      nextErrors.hsnSacCode = 'HSN/SAC must be 4, 6, or 8 digits.';
    }
    if (form.taxClassification === 'TAXABLE') {
      const rateNum = Number(form.gstRate);
      if (form.gstRate === '' || !Number.isFinite(rateNum) || rateNum < 0 || rateNum > 28) {
        nextErrors.gstRate = 'Enter a GST rate between 0 and 28.';
      } else if (Math.abs(rateNum * 100 - Math.round(rateNum * 100)) > 1e-6) {
        nextErrors.gstRate = 'GST rate supports at most 2 decimal places.';
      }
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
    if (!selectedFile && trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      nextErrors.imageUrl = 'Enter a valid URL starting with http:// or https://.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isBusy) return;
    if (!validate()) return;

    const payload = {
      name: form.name.trim(),
      category: form.category.trim(),
      sku: form.sku.trim(),
      barcode: form.barcode.trim(),
      barcodeFormat: form.barcode.trim() ? form.barcodeFormat : undefined,
      ...(isEditMode ? {} : { quantity: Number(form.quantity) }),
      costPrice: Number(form.costPrice),
      sellingPrice: Number(form.sellingPrice),
      hsnSacCode: form.hsnSacCode.trim(),
      taxClassification: form.taxClassification,
      gstRate:
        form.taxClassification === 'TAXABLE'
          ? Number(form.gstRate)
          : form.taxClassification === 'NIL_RATED'
          ? 0
          : null,
      taxPricingMode: form.taxPricingMode,
      lowStockThreshold: Number(form.lowStockThreshold),
      description: form.description.trim(),
    };

    const trimmedUrl = form.imageUrl.trim();
    if (!selectedFile) {
      if (isEditMode) {
        if (removeExistingUrl) {
          payload.removeImage = true;
        } else if (trimmedUrl !== (initialProduct.imageUrl || '')) {
          payload.imageUrl = trimmedUrl || null;
        }
      } else if (trimmedUrl) {
        payload.imageUrl = trimmedUrl;
      }
    }

    if (isEditMode && initialProduct.updatedAt) {
      payload.updatedAt = initialProduct.updatedAt;
    }

    onSubmit(payload, selectedFile);
  };

  const categoryOptions = [
    ...(categories.length === 0
      ? [{ value: '', label: 'No categories available — create one first' }]
      : [{ value: '', label: 'Select a category' }]),
    ...categories.map((cat) => ({ value: cat.name, label: cat.name })),
  ];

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

  const activePreviewSrc = selectedPreviewUrl
    ? selectedPreviewUrl
    : !removeExistingUrl && form.imageUrl.trim() && isValidHttpUrl(form.imageUrl.trim())
    ? form.imageUrl.trim()
    : '';

  const hasAnyImage = Boolean(activePreviewSrc);

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => !isBusy && onClose()}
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
            disabled={isBusy}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="product-form"
            isLoading={isSubmitting || (isUploadingImage && !isEditMode)}
            disabled={isBusy || categories.length === 0}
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

        {/* Product Image Upload Section */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider">
              Product Image
            </span>
            {hasAnyImage && (
              <button
                type="button"
                onClick={handleRemoveImage}
                disabled={isBusy}
                className="inline-flex items-center gap-1 text-label-sm text-error hover:underline cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {selectedFile ? 'Cancel selection' : 'Remove image'}
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            onChange={handleFileInputChange}
            disabled={isBusy}
            className="hidden"
            aria-label="Choose product image"
          />

          <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-3">
            {/* Preview Box */}
            <div className="w-24 h-24 rounded-lg bg-surface-container-high border border-border-default flex items-center justify-center overflow-hidden shrink-0 text-muted">
              {hasAnyImage && !previewFailed ? (
                <img
                  src={activePreviewSrc}
                  alt={form.name || 'Product preview'}
                  className="w-full h-full object-cover"
                  onError={() => setPreviewFailed(true)}
                />
              ) : hasAnyImage && previewFailed ? (
                <ImageOff className="w-6 h-6 stroke-[1.5]" />
              ) : (
                <Package className="w-6 h-6 stroke-[1.5]" />
              )}
            </div>

            {/* Dropzone & Controls */}
            <div className="flex-1 min-w-0 space-y-2">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isBusy) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => !isBusy && fileInputRef.current?.click()}
                role="button"
                tabIndex={isBusy ? -1 : 0}
                onKeyDown={(e) => {
                  if (!isBusy && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`p-3 rounded-lg border border-dashed text-center transition-colors ${
                  isBusy
                    ? 'opacity-60 cursor-not-allowed border-border-default bg-surface-recessed'
                    : isDragging
                    ? 'border-primary-container bg-[#ebf3ee] cursor-pointer'
                    : 'border-border-default hover:border-primary-container bg-surface-canvas cursor-pointer'
                }`}
              >
                <div className="flex flex-col items-center gap-1">
                  <Upload className="w-4 h-4 text-primary-container" />
                  <p className="text-body-sm text-on-surface font-medium">
                    {selectedFile
                      ? selectedFile.name
                      : hasAnyImage
                      ? 'Click or drag to replace image'
                      : 'Click or drag an image here'}
                  </p>
                  <p className="text-label-sm text-muted">
                    {selectedFile
                      ? `${(selectedFile.size / 1024).toFixed(0)} KB · Ready to upload`
                      : 'JPG, JPEG, PNG, or WebP · Max 5 MB'}
                  </p>
                </div>
              </div>

              {/* Action Buttons for Staged File */}
              {selectedFile && isEditMode && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    iconLeft={initialProduct?.imageUrl ? RefreshCw : Upload}
                    isLoading={isUploadingImage}
                    disabled={isBusy}
                    onClick={handleImmediateUpload}
                  >
                    {initialProduct?.imageUrl ? 'Replace Image Now' : 'Upload Image Now'}
                  </Button>
                </div>
              )}

              {/* Upload Progress Bar */}
              {isUploadingImage && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-label-sm text-on-surface-variant">
                    <span>Uploading image...</span>
                    <span className="tabular-nums font-medium">{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                    <div
                      className="h-full bg-primary-container transition-all duration-150"
                      style={{ width: `${Math.max(5, Math.min(100, uploadProgress))}%` }}
                    />
                  </div>
                </div>
              )}

              {/* File Validation / Upload Error */}
              {fileError && (
                <p role="alert" className="text-label-sm text-error flex items-start gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{fileError}</span>
                </p>
              )}

              {/* Optional URL Fallback Toggle */}
              <button
                type="button"
                onClick={() => setShowUrlOption((prev) => !prev)}
                className="inline-flex items-center gap-1 text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                {showUrlOption ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>Use image URL instead</span>
              </button>

              {showUrlOption && (
                <Input
                  type="url"
                  size="sm"
                  placeholder="https://example.com/product-photo.jpg"
                  value={form.imageUrl}
                  onChange={handleChange('imageUrl')}
                  error={errors.imageUrl}
                  disabled={isBusy}
                />
              )}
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
            disabled={isBusy}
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
              disabled={isBusy || categories.length === 0}
              required
            />

            <Input
              label="SKU (Optional)"
              placeholder="e.g. SKU-GAN-08"
              value={form.sku}
              onChange={handleChange('sku')}
              error={errors.sku}
              helperText="Auto-uppercased. Leave blank if unused."
              disabled={isBusy}
              maxLength={64}
            />
          </div>

          {/* Barcode (Strictly separate from SKU) */}
          <div className="p-3 rounded-lg bg-surface-canvas border border-border-default space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <ScanBarcode className="w-4 h-4 text-primary-container" />
                <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider">
                  Barcode (Optional)
                </span>
              </div>
              {isEditMode && onGenerateBarcode && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  iconLeft={Sparkles}
                  isLoading={isGeneratingBarcode}
                  disabled={isBusy}
                  onClick={() => onGenerateBarcode(initialProduct, form.barcodeFormat)}
                >
                  {initialProduct.barcode ? 'Regenerate' : 'Generate Barcode'}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Barcode Format"
                value={form.barcodeFormat}
                onChange={handleChange('barcodeFormat')}
                options={BARCODE_FORMAT_OPTIONS}
                disabled={isBusy}
              />
              <Input
                label="Barcode Value"
                placeholder={form.barcodeFormat === 'EAN13' ? '13-digit EAN-13' : 'e.g. STK000001'}
                value={form.barcode}
                onChange={handleChange('barcode')}
                error={errors.barcode}
                disabled={isBusy}
                maxLength={48}
                className="font-mono"
              />
            </div>

            {form.barcode.trim() && !errors.barcode && (
              form.barcodeFormat !== 'EAN13' || isValidEan13Client(form.barcode.trim())
            ) && (
              <div className="p-2 rounded bg-white border border-border-default flex justify-center">
                <BarcodeSvg
                  value={form.barcode.trim().toUpperCase()}
                  format={form.barcodeFormat}
                  height={34}
                  width={1.4}
                  fontSize={10}
                />
              </div>
            )}

            <p className="text-[11px] text-muted leading-snug">
              Separate from SKU. Internally generated 200-series EAN-13 codes are for in-store identification only — not globally assigned GS1 manufacturer barcodes.
              {!isEditMode && ' Save the product first to auto-generate a unique barcode.'}
            </p>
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
              disabled={isBusy}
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
              label={isEditMode ? 'Current Quantity (Locked)' : 'Initial Quantity *'}
              type="number"
              min="0"
              step="1"
              value={form.quantity}
              onChange={handleChange('quantity')}
              error={errors.quantity}
              helperText={
                isEditMode
                  ? 'Use Adjust Stock on Products or Details to change quantity.'
                  : 'Creates an opening-balance ledger entry if greater than 0.'
              }
              disabled={isBusy || isEditMode}
              className="tabular-nums"
              required={!isEditMode}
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
              disabled={isBusy}
              className="tabular-nums"
              required
            />
          </div>
        </div>

        <hr className="border-border-default" />

        {/* Pricing */}
        <div className="space-y-3.5">
          <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
            Pricing ({currencyMeta.label})
          </span>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={`Cost Price (${currencyMeta.symbol}) *`}
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={form.costPrice}
              onChange={handleChange('costPrice')}
              error={errors.costPrice}
              disabled={isBusy}
              className="tabular-nums"
              required
            />

            <Input
              label={`Selling Price (${currencyMeta.symbol}) *`}
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={form.sellingPrice}
              onChange={handleChange('sellingPrice')}
              error={errors.sellingPrice}
              disabled={isBusy}
              className="tabular-nums"
              required
            />
          </div>

          {unitMargin !== null && (
            <div className="space-y-2">
              <div
                className={`px-3 py-2 rounded border flex items-center justify-between text-body-sm ${
                  unitMargin < 0
                    ? 'bg-warning-container/40 border-warning/30'
                    : 'bg-surface-canvas border-border-default'
                }`}
              >
                <span className="text-on-surface-variant">Estimated margin per unit</span>
                <span
                  className={`font-semibold tabular-nums ${
                    unitMargin < 0 ? 'text-error' : 'text-primary-container'
                  }`}
                >
                  {formatCurrency(unitMargin)}
                </span>
              </div>

              {unitMargin < 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  className="px-3 py-2 rounded bg-warning-container border border-status-low-stock-border flex items-start gap-2 text-warning text-label-sm leading-snug"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Selling price is below cost price (loss of{' '}
                    <strong className="font-semibold tabular-nums">
                      {formatCurrency(Math.abs(unitMargin))}
                    </strong>{' '}
                    per unit). Saving is allowed if this pricing is intentional.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <hr className="border-border-default" />

        {/* GST / Tax Classification (explicit opt-in per product) */}
        <div className="space-y-3.5">
          <div>
            <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
              GST & Tax Classification (Optional)
            </span>
            <p className="text-label-sm text-muted mt-0.5">
              Existing products stay Non-GST until explicitly configured.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Tax Classification"
              value={form.taxClassification}
              onChange={handleChange('taxClassification')}
              disabled={isBusy}
              options={TAX_CLASSIFICATION_OPTIONS}
            />

            <Input
              label="HSN / SAC Code"
              placeholder="e.g. 8306 or 9405"
              value={form.hsnSacCode}
              onChange={handleChange('hsnSacCode')}
              error={errors.hsnSacCode}
              maxLength={8}
              disabled={isBusy}
              className="font-mono tabular-nums"
            />
          </div>

          {form.taxClassification === 'TAXABLE' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="GST Rate (%) *"
                type="number"
                min="0"
                max="28"
                step="0.01"
                placeholder="e.g. 5, 12, 18, 28"
                value={form.gstRate}
                onChange={handleChange('gstRate')}
                error={errors.gstRate}
                disabled={isBusy}
                className="tabular-nums"
                required
              />

              <Select
                label="Pricing Mode Override"
                value={form.taxPricingMode}
                onChange={handleChange('taxPricingMode')}
                disabled={isBusy}
                options={[
                  { value: 'INHERIT', label: `Inherit Default (${settings?.taxSettings?.defaultPricingMode || 'INCLUSIVE'})` },
                  { value: 'INCLUSIVE', label: 'Tax-Inclusive (MRP)' },
                  { value: 'EXCLUSIVE', label: 'Tax-Exclusive (+ GST)' },
                ]}
              />
            </div>
          )}
        </div>
      </form>
    </Drawer>
  );
};

export default ProductFormModal;
