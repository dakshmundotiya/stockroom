import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  LayoutList,
  LayoutGrid,
  Package,
  Eye,
  Edit2,
  Archive,
  TrendingUp,
  AlertCircle,
  RotateCw,
  X,
  ChevronLeft,
  ChevronRight,
  Printer,
  Sparkles,
} from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Badge from '../components/common/Badge';
import Card from '../components/common/Card';
import Modal from '../components/common/Modal';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import EmptyState from '../components/common/EmptyState';
import { TableRowSkeleton, Skeleton } from '../components/common/Skeleton';
import ProductFormModal from '../components/products/ProductFormModal';
import ProductDetailDrawer from '../components/products/ProductDetailDrawer';
import DeleteProductModal from '../components/products/DeleteProductModal';
import StockAdjustModal from '../components/products/StockAdjustModal';
import { useToast } from '../context/ToastContext';
import { PRODUCTS_VIEW_STORAGE_KEY } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import productService from '../services/productService';
import categoryService from '../services/categoryService';
import stockService from '../services/stockService';
import { BARCODE_FORMAT_OPTIONS } from '../utils/barcodeLabels';

const STATUS_LABELS = {
  'in-stock': 'In Stock',
  'low-stock': 'Low Stock',
  'out-of-stock': 'Out of Stock',
};

const SORT_OPTIONS = [
  { value: 'createdAt_desc', label: 'Newest First' },
  { value: 'createdAt_asc', label: 'Oldest First' },
  { value: 'name_asc', label: 'Name: A to Z' },
  { value: 'name_desc', label: 'Name: Z to A' },
  { value: 'quantity_asc', label: 'Quantity: Low to High' },
  { value: 'quantity_desc', label: 'Quantity: High to Low' },
  { value: 'price_asc', label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
];

const LIMIT_OPTIONS = [
  { value: '10', label: '10 / page' },
  { value: '20', label: '20 / page' },
  { value: '50', label: '50 / page' },
];

const readSessionViewPreference = () => {
  try {
    const saved = sessionStorage.getItem(PRODUCTS_VIEW_STORAGE_KEY);
    return saved === 'grid' || saved === 'table' ? saved : null;
  } catch {
    return null;
  }
};

/**
 * Product thumbnail with graceful fallback if image URL is missing or fails to load
 */
const ProductThumb = ({ src, alt, className = 'w-10 h-10', iconClassName = 'w-4 h-4' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${className} rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted shrink-0`}
      >
        <Package className={iconClassName} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`${className} rounded object-cover border border-border-default bg-surface-container-high shrink-0`}
    />
  );
};

export const ProductsPage = () => {
  const { addToast } = useToast();
  const { refreshSummary, settings, settingsLoaded, formatCurrency } = useInventory();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Read filter state from URL query parameters for consistent refresh/navigation behavior
  const urlSearch = searchParams.get('search') || '';
  const categoryFilter = searchParams.get('category') || 'all';
  const statusFilter = searchParams.get('status') || 'all';
  const sortBy = searchParams.get('sort') || 'createdAt_desc';
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const limit = [10, 20, 50].includes(parseInt(searchParams.get('limit') || '20', 10))
    ? parseInt(searchParams.get('limit') || '20', 10)
    : 20;

  // Prefer the user's current-session toggle; otherwise fall back to saved settings.defaultProductView
  const [viewMode, setViewMode] = useState(() => {
    const sessionPref = readSessionViewPreference();
    if (sessionPref) return sessionPref;
    return settings?.defaultProductView === 'grid' ? 'grid' : 'table';
  });

  useEffect(() => {
    if (!settingsLoaded) return;
    if (readSessionViewPreference()) return;
    setViewMode(settings?.defaultProductView === 'grid' ? 'grid' : 'table');
  }, [settingsLoaded, settings?.defaultProductView]);

  // Search input mirrors URL search with debouncing
  const [searchInput, setSearchInput] = useState(urlSearch);
  const debounceRef = useRef(null);

  // Server data states
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  // Modal / Drawer states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [formServerError, setFormServerError] = useState('');

  const [detailProduct, setDetailProduct] = useState(null);

  const [deletingProduct, setDeletingProduct] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [adjustingProduct, setAdjustingProduct] = useState(null);
  const [isAdjustingStock, setIsAdjustingStock] = useState(false);
  const [adjustError, setAdjustError] = useState('');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Barcode generation & bulk label selection state
  const [selectedIds, setSelectedIds] = useState([]);
  const [isGeneratingBarcode, setIsGeneratingBarcode] = useState(false);
  const [overwriteTarget, setOverwriteTarget] = useState(null);
  const [isBulkGenOpen, setIsBulkGenOpen] = useState(false);
  const [bulkFormat, setBulkFormat] = useState('EAN13');
  const [isBulkGenerating, setIsBulkGenerating] = useState(false);

  const updateParams = useCallback(
    (updates, { resetPage = false } = {}) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(updates).forEach(([key, value]) => {
            if (
              value === undefined ||
              value === null ||
              value === '' ||
              value === 'all' ||
              (key === 'sort' && value === 'createdAt_desc') ||
              (key === 'page' && Number(value) === 1) ||
              (key === 'limit' && Number(value) === 20)
            ) {
              next.delete(key);
            } else {
              next.set(key, String(value));
            }
          });
          if (resetPage) {
            next.delete('page');
          }
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Keep search input synchronized if URL changes externally (e.g., Clear Filters or back/forward)
  useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  // Debounce search query updates to URL
  const handleSearchChange = (e) => {
    const value = e.target.value;
    setSearchInput(value);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      updateParams({ search: value.trim() }, { resetPage: true });
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const handleViewChange = (mode) => {
    setViewMode(mode);
    try {
      sessionStorage.setItem(PRODUCTS_VIEW_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Load categories for filter dropdown and Add/Edit form
  const loadCategories = useCallback(async () => {
    try {
      const res = await categoryService.getCategories();
      if (res && Array.isArray(res.data)) {
        setCategories(res.data);
      }
    } catch {
      // Non-blocking: product list can still render
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  // Load products whenever query params change
  const loadProducts = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await productService.getProducts({
        search: urlSearch,
        category: categoryFilter,
        status: statusFilter,
        sort: sortBy,
        page,
        limit,
      });
      setProducts(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) {
        setPagination(res.pagination);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load products.';
      setFetchError(msg);
      addToast({
        type: 'error',
        title: 'Error Loading Products',
        message: msg,
      });
    } finally {
      setIsLoading(false);
    }
  }, [urlSearch, categoryFilter, statusFilter, sortBy, page, limit, addToast]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  // Listen for Quick Add / restore events dispatched from Topbar or Archived page
  useEffect(() => {
    const onUpdated = () => {
      loadProducts();
      loadCategories();
    };
    window.addEventListener('stockroom:products-updated', onUpdated);
    return () => window.removeEventListener('stockroom:products-updated', onUpdated);
  }, [loadProducts, loadCategories]);

  // Support deep-linking to a product detail drawer via ?productId=... (from global search / Low Stock)
  const linkedProductId = searchParams.get('productId');
  useEffect(() => {
    if (!linkedProductId) return undefined;
    let cancelled = false;
    productService
      .getProductById(linkedProductId)
      .then((res) => {
        if (!cancelled && res?.data) {
          setDetailProduct(res.data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          addToast({
            type: 'info',
            title: 'Product Unavailable',
            message: 'This product may be archived or removed. Check Archived Products if needed.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.delete('productId');
              return next;
            },
            { replace: true }
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [linkedProductId, setSearchParams, addToast]);

  const hasActiveFilters = Boolean(
    urlSearch ||
      categoryFilter !== 'all' ||
      statusFilter !== 'all' ||
      sortBy !== 'createdAt_desc'
  );

  const handleClearFilters = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearchInput('');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams();
        const currentLimit = prev.get('limit');
        if (currentLimit && currentLimit !== '20') {
          next.set('limit', currentLimit);
        }
        return next;
      },
      { replace: true }
    );
  };

  // Open Add Product drawer
  const handleOpenAdd = () => {
    setEditingProduct(null);
    setFormServerError('');
    loadCategories();
    setIsFormOpen(true);
  };

  // Open Edit Product drawer
  const handleOpenEdit = (product) => {
    setDetailProduct(null);
    setEditingProduct(product);
    setFormServerError('');
    loadCategories();
    setIsFormOpen(true);
  };

  // Upload or replace a product image via Cloudinary
  const handleUploadImage = async (productId, file) => {
    if (isUploadingImage || !productId || !file) return false;
    setFormServerError('');
    setUploadProgress(0);

    try {
      setIsUploadingImage(true);
      const res = await productService.uploadProductImage(productId, file, (evt) => {
        if (evt.total) {
          setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      });

      if (res?.data) {
        setEditingProduct((prev) => (prev && prev.id === productId ? res.data : prev));
        setDetailProduct((prev) => (prev && prev.id === productId ? res.data : prev));
      }

      addToast({
        type: 'success',
        title: res?.replacedPreviousImage ? 'Image Replaced' : 'Image Uploaded',
        message: res?.message || 'Product image uploaded successfully.',
      });

      await loadProducts();
      return true;
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to upload product image.';
      setFormServerError(msg);
      addToast({
        type: 'error',
        title: 'Image Upload Failed',
        message: msg,
      });
      return false;
    } finally {
      setIsUploadingImage(false);
      setUploadProgress(0);
    }
  };

  // Remove a product image and clean up its Cloudinary asset
  const handleRemoveImage = async (productId) => {
    if (isUploadingImage || !productId) return false;
    setFormServerError('');

    try {
      setIsUploadingImage(true);
      const res = await productService.deleteProductImage(productId);
      if (res?.data) {
        setEditingProduct((prev) => (prev && prev.id === productId ? res.data : prev));
        setDetailProduct((prev) => (prev && prev.id === productId ? res.data : prev));
      }

      addToast({
        type: res?.cloudinaryCleanup === 'failed' ? 'warning' : 'success',
        title: 'Image Removed',
        message: res?.message || 'Product image removed.',
      });

      await loadProducts();
      return true;
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to remove product image.';
      setFormServerError(msg);
      addToast({
        type: 'error',
        title: 'Image Removal Failed',
        message: msg,
      });
      return false;
    } finally {
      setIsUploadingImage(false);
    }
  };

  // Submit Add / Edit Product (optionally followed by image file upload)
  const handleFormSubmit = async (payload, imageFile = null) => {
    if (isSubmittingForm || isUploadingImage) return;
    setFormServerError('');

    try {
      setIsSubmittingForm(true);
      let savedProduct = null;

      if (editingProduct) {
        const res = await productService.updateProduct(editingProduct.id, payload);
        savedProduct = res?.data || editingProduct;
        addToast({
          type: 'success',
          title: 'Product Updated',
          message: res?.message || `Updated "${payload.name}" successfully.`,
        });
      } else {
        const res = await productService.createProduct(payload);
        savedProduct = res?.data || null;
        addToast({
          type: 'success',
          title: 'Product Added',
          message: res?.message || `Created "${payload.name}" successfully.`,
        });
      }

      // If an image file was staged, upload it to POST /api/products/:id/image
      if (imageFile && savedProduct?.id) {
        setIsSubmittingForm(false);
        const uploaded = await handleUploadImage(savedProduct.id, imageFile);
        if (!uploaded) {
          // Keep drawer open in Edit mode pointing to the newly saved product so user can retry upload
          setEditingProduct(savedProduct);
          await Promise.all([loadProducts(), loadCategories(), refreshSummary()]);
          return;
        }
      }

      setIsFormOpen(false);
      setEditingProduct(null);
      await Promise.all([loadProducts(), loadCategories(), refreshSummary()]);
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        (editingProduct ? 'Failed to update product.' : 'Failed to create product.');
      setFormServerError(msg);
      addToast({
        type: 'error',
        title: editingProduct ? 'Update Failed' : 'Creation Failed',
        message: msg,
      });
    } finally {
      setIsSubmittingForm(false);
    }
  };

  // Open Delete / Archive confirmation modal
  const handleOpenDelete = (product) => {
    setDetailProduct(null);
    setDeletingProduct(product);
    setDeleteError('');
  };

  // Open Stock Adjustment modal
  const handleOpenAdjust = (product) => {
    setAdjustingProduct(product);
    setAdjustError('');
  };

  // Single-product barcode generation (asks explicit confirmation before overwriting an existing barcode)
  const executeGenerateBarcode = async (product, format, overwrite = false) => {
    if (!product?.id || isGeneratingBarcode) return;
    try {
      setIsGeneratingBarcode(true);
      const res = await productService.generateBarcode(product.id, { format, overwrite });
      const updated = res?.data;
      if (updated) {
        setDetailProduct((prev) => (prev && prev.id === updated.id ? updated : prev));
        setEditingProduct((prev) => (prev && prev.id === updated.id ? updated : prev));
      }
      addToast({
        type: 'success',
        title: 'Barcode Assigned',
        message: res?.message || `Barcode assigned to "${product.name}".`,
      });
      await loadProducts();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Barcode Generation Failed',
        message: err.response?.data?.message || 'Could not generate barcode.',
      });
    } finally {
      setIsGeneratingBarcode(false);
      setOverwriteTarget(null);
    }
  };

  const handleRequestGenerateBarcode = (product, requestedFormat) => {
    const format = requestedFormat || settings?.barcodeSettings?.defaultFormat || 'EAN13';
    if (product?.barcode) {
      setOverwriteTarget({ product, format });
      return;
    }
    executeGenerateBarcode(product, format, false);
  };

  const handleToggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allVisibleSelected =
    products.length > 0 && products.every((p) => selectedIds.includes(p.id));

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(products.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...products.map((p) => p.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleConfirmBulkGenerate = async () => {
    if (selectedIds.length === 0 || isBulkGenerating) return;
    try {
      setIsBulkGenerating(true);
      const res = await productService.generateMissingBarcodes(selectedIds, {
        format: bulkFormat,
        confirmed: true,
      });
      addToast({
        type: 'success',
        title: 'Bulk Barcode Generation Complete',
        message: res?.message || 'Barcodes generated for selected products missing one.',
      });
      setIsBulkGenOpen(false);
      setSelectedIds([]);
      await loadProducts();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Bulk Generation Failed',
        message: err.response?.data?.message || 'Could not generate barcodes.',
      });
    } finally {
      setIsBulkGenerating(false);
    }
  };

  // Submit atomic stock adjustment
  const handleAdjustSubmit = async (productId, payload) => {
    if (isAdjustingStock || !productId) return;
    setAdjustError('');

    try {
      setIsAdjustingStock(true);
      const res = await stockService.adjustStock(productId, payload);
      const updated = res?.data?.product;

      if (updated) {
        setDetailProduct((prev) => (prev && prev.id === productId ? updated : prev));
        setEditingProduct((prev) => (prev && prev.id === productId ? updated : prev));
      }

      setHistoryRefreshKey((k) => k + 1);
      setAdjustingProduct(null);

      addToast({
        type: 'success',
        title: 'Stock Adjusted',
        message: res?.message || 'Inventory quantity updated and logged.',
      });

      await Promise.all([loadProducts(), refreshSummary()]);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to adjust stock.';
      setAdjustError(msg);
      addToast({
        type: 'error',
        title: 'Adjustment Failed',
        message: msg,
      });
    } finally {
      setIsAdjustingStock(false);
    }
  };

  // Confirm Archive Product (preserves historical stock transactions)
  const handleConfirmDelete = async () => {
    if (!deletingProduct || isDeleting) return;
    setDeleteError('');

    try {
      setIsDeleting(true);
      const res = await productService.deleteProduct(deletingProduct.id);
      addToast({
        type: 'success',
        title: 'Product Archived',
        message: res?.message || `Archived "${deletingProduct.name}". Stock history preserved.`,
      });
      setDeletingProduct(null);

      // Step back a page if we just removed the last item on a non-first page
      if (products.length === 1 && page > 1) {
        updateParams({ page: page - 1 });
        await refreshSummary();
      } else {
        await Promise.all([loadProducts(), loadCategories(), refreshSummary()]);
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to archive product.';
      setDeleteError(msg);
      addToast({
        type: 'error',
        title: 'Archive Failed',
        message: msg,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const categoryFilterOptions = [
    { value: 'all', label: 'All Categories' },
    ...categories.map((cat) => ({ value: cat.name, label: cat.name })),
  ];

  // Keep selected category visible if URL contains a category name before list finishes loading
  if (
    categoryFilter !== 'all' &&
    !categoryFilterOptions.some(
      (opt) => opt.value.toLowerCase() === categoryFilter.toLowerCase()
    )
  ) {
    categoryFilterOptions.push({ value: categoryFilter, label: categoryFilter });
  }

  const startItem = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endItem = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Products
            </h1>
            {!isLoading && (
              <Badge variant="neutral" size="sm" className="tabular-nums">
                {pagination.total} {pagination.total === 1 ? 'item' : 'items'}
              </Badge>
            )}
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Manage, track, and update your shop inventory catalog.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* View Mode Switcher */}
          <div className="flex items-center p-0.5 rounded bg-surface-container border border-border-default">
            <button
              type="button"
              onClick={() => handleViewChange('table')}
              className={`p-1.5 rounded transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-surface-container-lowest text-primary-container shadow-xs'
                  : 'text-muted hover:text-on-surface'
              }`}
              title="Table View"
              aria-label="Table View"
              aria-pressed={viewMode === 'table'}
            >
              <LayoutList className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleViewChange('grid')}
              className={`p-1.5 rounded transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-surface-container-lowest text-primary-container shadow-xs'
                  : 'text-muted hover:text-on-surface'
              }`}
              title="Grid View"
              aria-label="Grid View"
              aria-pressed={viewMode === 'grid'}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={() => {
              loadProducts();
              loadCategories();
            }}
            disabled={isLoading}
            title="Refresh products"
          >
            Refresh
          </Button>

          <Button
            variant="outline"
            size="sm"
            iconLeft={Printer}
            onClick={() =>
              navigate(
                selectedIds.length > 0
                  ? `/labels?productIds=${encodeURIComponent(selectedIds.join(','))}`
                  : '/labels'
              )
            }
            title="Print product barcode labels"
          >
            Labels
          </Button>

          <Button
            variant="primary"
            size="sm"
            iconLeft={Plus}
            onClick={handleOpenAdd}
          >
            Add Product
          </Button>
        </div>
      </div>

      {/* Toolbar: Search, Filters & Sorting */}
      <Card className="p-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="w-full sm:w-64 md:w-72">
              <Input
                placeholder="Search by name, SKU, or barcode..."
                iconLeft={Search}
                size="sm"
                value={searchInput}
                onChange={handleSearchChange}
                aria-label="Search products"
              />
            </div>

            <div className="w-full sm:w-44">
              <Select
                size="sm"
                value={categoryFilter}
                onChange={(e) => updateParams({ category: e.target.value }, { resetPage: true })}
                options={categoryFilterOptions}
                aria-label="Filter by category"
              />
            </div>

            <div className="w-full sm:w-36">
              <Select
                size="sm"
                value={statusFilter}
                onChange={(e) => updateParams({ status: e.target.value }, { resetPage: true })}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'in-stock', label: 'In Stock' },
                  { value: 'low-stock', label: 'Low Stock' },
                  { value: 'out-of-stock', label: 'Out of Stock' },
                ]}
                aria-label="Filter by stock status"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
            <div className="w-full sm:w-48">
              <Select
                size="sm"
                value={sortBy}
                onChange={(e) => updateParams({ sort: e.target.value }, { resetPage: true })}
                options={SORT_OPTIONS}
                aria-label="Sort products"
              />
            </div>

            {hasActiveFilters && (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={X}
                onClick={handleClearFilters}
                className="shrink-0"
              >
                Clear
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Bulk Selection Action Bar */}
      {selectedIds.length > 0 && (
        <Card className="p-3 border-primary-container/30 bg-[#eef4f0]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-body-sm font-medium text-primary-container tabular-nums">
              {selectedIds.length} {selectedIds.length === 1 ? 'product' : 'products'} selected
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                variant="outline"
                iconLeft={Sparkles}
                onClick={() => {
                  setBulkFormat(settings?.barcodeSettings?.defaultFormat || 'EAN13');
                  setIsBulkGenOpen(true);
                }}
              >
                Generate Missing Barcodes
              </Button>
              <Button
                size="sm"
                variant="primary"
                iconLeft={Printer}
                onClick={() =>
                  navigate(`/labels?productIds=${encodeURIComponent(selectedIds.join(','))}`)
                }
              >
                Print Labels ({selectedIds.length})
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
                Clear
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Fetch Error Banner */}
      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-error"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-label-md font-semibold">Failed to load products</p>
              <p className="font-body-sm text-on-surface-variant mt-0.5">{fetchError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={loadProducts} className="shrink-0">
            Retry
          </Button>
        </div>
      )}

      {/* Main Content */}
      {isLoading ? (
        viewMode === 'table' ? (
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Category</TableHead>
                <TableHead align="right">Cost Price</TableHead>
                <TableHead align="right">Selling Price</TableHead>
                <TableHead align="right">Quantity</TableHead>
                <TableHead>Status</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 6 }).map((_, i) => (
                <TableRowSkeleton key={i} columns={8} />
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Card key={i} className="overflow-hidden">
                <Skeleton className="aspect-square w-full rounded-none" />
                <div className="p-3.5 space-y-2">
                  <Skeleton variant="text" className="w-1/3 h-3" />
                  <Skeleton variant="text" className="w-3/4 h-4" />
                  <Skeleton variant="text" className="w-1/2 h-3" />
                </div>
              </Card>
            ))}
          </div>
        )
      ) : products.length === 0 && !fetchError ? (
        <EmptyState
          icon={hasActiveFilters ? Search : Package}
          title={hasActiveFilters ? 'No matching products' : 'No products in your catalog yet'}
          description={
            hasActiveFilters
              ? 'No inventory items match your current search or filter criteria. Try adjusting or clearing your filters.'
              : 'Add your first gift or home décor item to start tracking quantities, prices, and stock status.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" iconLeft={X} onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : (
              <Button variant="primary" size="sm" iconLeft={Plus} onClick={handleOpenAdd}>
                Add First Product
              </Button>
            )
          }
        />
      ) : products.length > 0 ? (
        <>
          {viewMode === 'table' ? (
            <Table>
              <TableHeader>
                <TableRow density="compact">
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={handleToggleSelectAll}
                      aria-label="Select all visible products"
                      className="accent-[#24583e] cursor-pointer"
                    />
                  </TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU / Barcode</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead align="right">Cost Price</TableHead>
                  <TableHead align="right">Selling Price</TableHead>
                  <TableHead align="right">Quantity</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => {
                  const status = p.stockStatus || 'out-of-stock';
                  const isSelected = selectedIds.includes(p.id);
                  return (
                    <TableRow
                      key={p.id}
                      clickable
                      onClick={() => setDetailProduct(p)}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()} className="w-10">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelect(p.id)}
                          aria-label={`Select ${p.name}`}
                          className="accent-[#24583e] cursor-pointer"
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <ProductThumb
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-10 h-10"
                            iconClassName="w-4 h-4"
                          />
                          <span className="font-medium text-on-surface line-clamp-1">
                            {p.name}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex flex-col leading-tight">
                          <span className="font-mono text-body-sm text-muted">
                            {p.sku || '—'}
                          </span>
                          {p.barcode && (
                            <span className="font-mono text-[11px] text-primary-container">
                              {p.barcode}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant="neutral">{p.category}</Badge>
                      </TableCell>
                      <TableCell align="right" tabular className="whitespace-nowrap">
                        {formatCurrency(p.costPrice)}
                      </TableCell>
                      <TableCell align="right" tabular className="font-semibold text-on-surface whitespace-nowrap">
                        {formatCurrency(p.sellingPrice)}
                      </TableCell>
                      <TableCell align="right" tabular className="font-semibold whitespace-nowrap">
                        <span
                          className={
                            status === 'out-of-stock'
                              ? 'text-error'
                              : status === 'low-stock'
                              ? 'text-warning'
                              : 'text-on-surface'
                          }
                        >
                          {p.quantity}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant={status} dot>
                          {STATUS_LABELS[status] || status}
                        </Badge>
                      </TableCell>
                      <TableCell align="right" onClick={(e) => e.stopPropagation()} className="whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleOpenAdjust(p)}
                            title="Adjust Stock"
                            aria-label={`Adjust stock for ${p.name}`}
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDetailProduct(p)}
                            title="View Details"
                            aria-label={`View ${p.name}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleOpenEdit(p)}
                            title="Edit Product"
                            aria-label={`Edit ${p.name}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-muted hover:text-error"
                            onClick={() => handleOpenDelete(p)}
                            title="Archive Product"
                            aria-label={`Archive ${p.name}`}
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {products.map((p) => {
                const status = p.stockStatus || 'out-of-stock';
                return (
                  <Card
                    key={p.id}
                    hoverable
                    className="flex flex-col justify-between overflow-hidden cursor-pointer group"
                    onClick={() => setDetailProduct(p)}
                  >
                    <div>
                      <div className="aspect-square w-full bg-surface-container-high border-b border-border-default relative flex items-center justify-center overflow-hidden">
                        <ProductThumb
                          src={p.imageUrl}
                          alt={p.name}
                          className="w-full h-full rounded-none border-0"
                          iconClassName="w-12 h-12 stroke-[1.2]"
                        />
                        <div className="absolute top-2.5 right-2.5">
                          <Badge variant={status} dot>
                            {STATUS_LABELS[status] || status}
                          </Badge>
                        </div>
                      </div>

                      <div className="p-3.5 space-y-1">
                        <span className="text-label-sm text-muted uppercase tracking-wider block truncate">
                          {p.category}
                        </span>
                        <h4 className="text-label-md font-semibold text-on-surface line-clamp-2 group-hover:text-primary-container transition-colors">
                          {p.name}
                        </h4>
                        <span className="font-mono text-label-sm text-muted block truncate">
                          {p.sku || 'No SKU'}
                        </span>
                      </div>
                    </div>

                    <div className="px-3.5 py-3 border-t border-border-default space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-label-sm text-muted block">Selling Price</span>
                          <span className="text-body-md font-semibold text-primary-container tabular-nums">
                            {formatCurrency(p.sellingPrice)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-label-sm text-muted block">Stock</span>
                          <span
                            className={`text-body-md font-semibold tabular-nums ${
                              status === 'out-of-stock'
                                ? 'text-error'
                                : status === 'low-stock'
                                ? 'text-warning'
                                : 'text-on-surface'
                            }`}
                          >
                            {p.quantity} {p.quantity === 1 ? 'unit' : 'units'}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-end gap-1 pt-1 border-t border-border-default/60"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleOpenAdjust(p)}
                          iconLeft={TrendingUp}
                          className="h-7 px-2"
                        >
                          Stock
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleOpenEdit(p)}
                          iconLeft={Edit2}
                          className="h-7 px-2"
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleOpenDelete(p)}
                          title="Archive Product"
                          aria-label={`Archive ${p.name}`}
                          className="h-7 px-2 text-muted hover:text-error"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Pagination Footer */}
          <Card className="p-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-body-sm text-on-surface-variant tabular-nums">
                Showing <span className="font-medium text-on-surface">{startItem}</span>–
                <span className="font-medium text-on-surface">{endItem}</span> of{' '}
                <span className="font-medium text-on-surface">{pagination.total}</span> products
              </p>

              <div className="flex items-center gap-3 flex-wrap">
                <div className="w-32 shrink-0">
                  <Select
                    size="sm"
                    value={String(limit)}
                    onChange={(e) => updateParams({ limit: e.target.value }, { resetPage: true })}
                    options={LIMIT_OPTIONS}
                    aria-label="Items per page"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    iconLeft={ChevronLeft}
                    disabled={!pagination.hasPrevPage || isLoading}
                    onClick={() => updateParams({ page: page - 1 })}
                  >
                    Prev
                  </Button>
                  <span className="px-2 text-body-sm text-on-surface-variant tabular-nums whitespace-nowrap">
                    Page <strong className="text-on-surface">{pagination.page}</strong> of{' '}
                    <strong className="text-on-surface">{pagination.totalPages}</strong>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    iconRight={ChevronRight}
                    disabled={!pagination.hasNextPage || isLoading}
                    onClick={() => updateParams({ page: page + 1 })}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </>
      ) : null}

      {/* Add / Edit Product Slide-Over Drawer */}
      <ProductFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingProduct(null);
          setFormServerError('');
        }}
        onSubmit={handleFormSubmit}
        onUploadImage={handleUploadImage}
        onRemoveImage={handleRemoveImage}
        onGenerateBarcode={handleRequestGenerateBarcode}
        categories={categories}
        initialProduct={editingProduct}
        isSubmitting={isSubmittingForm}
        isUploadingImage={isUploadingImage}
        isGeneratingBarcode={isGeneratingBarcode}
        uploadProgress={uploadProgress}
        serverError={formServerError}
      />

      {/* Product Details Drawer */}
      <ProductDetailDrawer
        product={detailProduct}
        isOpen={Boolean(detailProduct)}
        onClose={() => setDetailProduct(null)}
        onEdit={handleOpenEdit}
        onDelete={handleOpenDelete}
        onAdjustStock={handleOpenAdjust}
        onGenerateBarcode={handleRequestGenerateBarcode}
        isGeneratingBarcode={isGeneratingBarcode}
        historyRefreshKey={historyRefreshKey}
      />

      {/* Stock Adjustment Modal */}
      <StockAdjustModal
        product={adjustingProduct}
        isOpen={Boolean(adjustingProduct)}
        onClose={() => {
          setAdjustingProduct(null);
          setAdjustError('');
        }}
        onSubmit={handleAdjustSubmit}
        isSubmitting={isAdjustingStock}
        serverError={adjustError}
      />

      {/* Archive Product Confirmation Modal */}
      <DeleteProductModal
        product={deletingProduct}
        isOpen={Boolean(deletingProduct)}
        onClose={() => {
          setDeletingProduct(null);
          setDeleteError('');
        }}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
        error={deleteError}
      />

      {/* Confirm Overwriting Existing Barcode */}
      <Modal
        isOpen={Boolean(overwriteTarget)}
        onClose={() => !isGeneratingBarcode && setOverwriteTarget(null)}
        title="Replace Existing Barcode?"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isGeneratingBarcode}
              onClick={() => setOverwriteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isGeneratingBarcode}
              disabled={isGeneratingBarcode}
              onClick={() =>
                overwriteTarget &&
                executeGenerateBarcode(overwriteTarget.product, overwriteTarget.format, true)
              }
            >
              Replace Barcode
            </Button>
          </>
        }
      >
        <p className="text-body-sm text-on-surface-variant">
          <strong>{overwriteTarget?.product?.name}</strong> already has barcode{' '}
          <code className="font-mono text-on-surface">{overwriteTarget?.product?.barcode}</code>.
          Replacing it generates a new unique {overwriteTarget?.format} barcode. Existing printed
          labels with the old barcode will no longer match. Stock quantities, prices, and historical
          sales are never modified.
        </p>
      </Modal>

      {/* Explicit Confirmation Modal for Bulk Barcode Generation */}
      <Modal
        isOpen={isBulkGenOpen}
        onClose={() => !isBulkGenerating && setIsBulkGenOpen(false)}
        title="Confirm Bulk Barcode Generation"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isBulkGenerating}
              onClick={() => setIsBulkGenOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              iconLeft={Sparkles}
              isLoading={isBulkGenerating}
              disabled={isBulkGenerating}
              onClick={handleConfirmBulkGenerate}
            >
              Confirm & Generate
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-body-sm text-on-surface-variant">
          <p>
            You selected <strong className="text-on-surface tabular-nums">{selectedIds.length}</strong>{' '}
            {selectedIds.length === 1 ? 'product' : 'products'}. Unique barcodes will be assigned{' '}
            <strong>only to active products that do not already have a barcode</strong>. Products
            with existing barcodes or archived status will be skipped.
          </p>
          <Select
            label="Barcode Format"
            value={bulkFormat}
            onChange={(e) => setBulkFormat(e.target.value)}
            options={BARCODE_FORMAT_OPTIONS}
            disabled={isBulkGenerating}
          />
          <p className="text-label-sm text-muted">
            Internally generated 200-series EAN-13 codes are strictly for in-store identification
            (not globally assigned GS1 manufacturer barcodes). Stock quantities, prices, and
            historical sales will not be changed.
          </p>
        </div>
      </Modal>
    </div>
  );
};

export default ProductsPage;
