import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Archive,
  RotateCcw,
  Search,
  Eye,
  Package,
  RotateCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import Button from '../components/common/Button';
import Badge from '../components/common/Badge';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Modal from '../components/common/Modal';
import EmptyState from '../components/common/EmptyState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { TableRowSkeleton } from '../components/common/Skeleton';
import ProductDetailDrawer from '../components/products/ProductDetailDrawer';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import productService from '../services/productService';

const formatDate = (val) => {
  if (!val) return '—';
  const date = new Date(val);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const ProductThumb = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <div className="w-9 h-9 rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted shrink-0">
        <Package className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="w-9 h-9 rounded object-cover border border-border-default bg-surface-container-high shrink-0 opacity-75"
    />
  );
};

export const ArchivedProductsPage = () => {
  const { addToast } = useToast();
  const { refreshSummary } = useInventory();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = 15;
  const debounceRef = useRef(null);

  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  const [detailProduct, setDetailProduct] = useState(null);
  const [restoringProduct, setRestoringProduct] = useState(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState('');

  const handleSearchChange = (e) => {
    const val = e.target.value;
    setSearchInput(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(val.trim());
      setPage(1);
    }, 300);
  };

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  const loadArchived = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await productService.getProducts({
        archivedOnly: 'true',
        search: debouncedSearch,
        sort: 'updatedAt_desc',
        page,
        limit,
      });
      setProducts(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load archived products.';
      setFetchError(msg);
      addToast({
        type: 'error',
        title: 'Error Loading Archived',
        message: msg,
      });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, page, limit, addToast]);

  useEffect(() => {
    loadArchived();
  }, [loadArchived]);

  const handleConfirmRestore = async () => {
    if (!restoringProduct || isRestoring) return;
    setRestoreError('');

    try {
      setIsRestoring(true);
      const res = await productService.restoreProduct(restoringProduct.id);
      addToast({
        type: 'success',
        title: 'Product Restored',
        message: res?.message || `Restored "${restoringProduct.name}" to active catalog.`,
      });
      setRestoringProduct(null);
      setDetailProduct(null);
      if (products.length === 1 && page > 1) {
        setPage((p) => p - 1);
      } else {
        await loadArchived();
      }
      await refreshSummary();
      window.dispatchEvent(new CustomEvent('stockroom:products-updated'));
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to restore product.';
      setRestoreError(msg);
      addToast({
        type: 'error',
        title: 'Restore Blocked',
        message: msg,
      });
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Archived Products
            </h1>
            {!isLoading && (
              <Badge variant="secondary" size="sm" className="tabular-nums">
                {pagination.total} archived
              </Badge>
            )}
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Inactive products excluded from active inventory metrics. All stock transaction history is permanently preserved.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          iconLeft={RotateCw}
          onClick={loadArchived}
          disabled={isLoading}
        >
          Refresh
        </Button>
      </div>

      {/* Search Bar */}
      <Card className="p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="w-full sm:w-80">
            <Input
              size="sm"
              iconLeft={Search}
              placeholder="Search archived by name, SKU, or category..."
              value={searchInput}
              onChange={handleSearchChange}
            />
          </div>
          {debouncedSearch && (
            <Button
              size="sm"
              variant="ghost"
              iconLeft={X}
              onClick={() => {
                setSearchInput('');
                setDebouncedSearch('');
                setPage(1);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </Card>

      {/* Error State */}
      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-error"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-label-md font-semibold">Failed to load archived products</p>
              <p className="font-body-sm text-on-surface-variant mt-0.5">{fetchError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={loadArchived}>Retry</Button>
        </div>
      )}

      {/* Table / Empty / Skeleton */}
      {isLoading ? (
        <Table>
          <TableHeader>
            <TableRow density="compact">
              <TableHead>Product</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Category</TableHead>
              <TableHead align="right">Last Qty</TableHead>
              <TableHead>Archived Date</TableHead>
              <TableHead align="right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={6} />
            ))}
          </TableBody>
        </Table>
      ) : products.length === 0 && !fetchError ? (
        <EmptyState
          icon={debouncedSearch ? Search : Archive}
          title={debouncedSearch ? 'No matching archived products' : 'No archived products'}
          description={
            debouncedSearch
              ? `No archived items match "${debouncedSearch}".`
              : 'Products you archive from the catalog will appear here with their full audit history intact.'
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3">Product</TableHead>
                <TableHead className="px-2.5">SKU</TableHead>
                <TableHead className="px-2.5">Category</TableHead>
                <TableHead align="right" className="px-2.5 whitespace-nowrap">Last Qty</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Archived Date</TableHead>
                <TableHead align="right" className="px-3">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow
                  key={p.id}
                  clickable
                  onClick={() => setDetailProduct(p)}
                  className="bg-surface-canvas/40"
                >
                  <TableCell className="px-3">
                    <div className="flex items-center gap-2.5 min-w-0 max-w-[260px]">
                      <ProductThumb src={p.imageUrl} alt={p.name} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-medium text-on-surface truncate">{p.name}</span>
                          <Badge variant="secondary" size="sm">Archived</Badge>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-2.5 font-mono text-body-sm text-muted whitespace-nowrap">
                    {p.sku || '—'}
                  </TableCell>
                  <TableCell className="px-2.5 whitespace-nowrap">
                    <Badge variant="neutral">{p.category}</Badge>
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 text-on-surface-variant whitespace-nowrap">
                    {p.quantity} {p.quantity === 1 ? 'unit' : 'units'}
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-muted whitespace-nowrap tabular-nums">
                    {formatDate(p.archivedAt || p.updatedAt)}
                  </TableCell>
                  <TableCell align="right" onClick={(e) => e.stopPropagation()} className="px-3 whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDetailProduct(p)}
                        title="View History & Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        iconLeft={RotateCcw}
                        onClick={() => {
                          setRestoringProduct(p);
                          setRestoreError('');
                        }}
                      >
                        Restore
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {pagination.totalPages > 1 && (
            <Card className="p-3 flex items-center justify-between gap-3">
              <span className="text-body-sm text-on-surface-variant tabular-nums">
                Page <strong className="text-on-surface">{pagination.page}</strong> of{' '}
                <strong className="text-on-surface">{pagination.totalPages}</strong> ({pagination.total} archived)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  iconLeft={ChevronLeft}
                  disabled={!pagination.hasPrevPage || isLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Prev
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  iconRight={ChevronRight}
                  disabled={!pagination.hasNextPage || isLoading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </Card>
          )}
        </>
      )}

      {/* Read-only Detail Drawer (preserves full transaction history) */}
      <ProductDetailDrawer
        product={detailProduct}
        isOpen={Boolean(detailProduct)}
        onClose={() => setDetailProduct(null)}
        onRestore={(p) => {
          setRestoringProduct(p);
          setRestoreError('');
        }}
      />

      {/* Restore Confirmation Modal */}
      <Modal
        isOpen={Boolean(restoringProduct)}
        onClose={() => !isRestoring && setRestoringProduct(null)}
        title="Restore Product"
        description="Return this archived item back to your active product catalog."
        size="sm"
        closeOnBackdrop={!isRestoring}
        footer={
          <>
            <Button variant="outline" onClick={() => setRestoringProduct(null)} disabled={isRestoring}>
              Cancel
            </Button>
            <Button
              variant="primary"
              iconLeft={RotateCcw}
              onClick={handleConfirmRestore}
              isLoading={isRestoring}
              disabled={isRestoring}
            >
              Restore Product
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {restoreError && (
            <div
              role="alert"
              className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{restoreError}</span>
            </div>
          )}
          <p className="text-body-sm text-on-surface">
            Restore <strong>{restoringProduct?.name}</strong>
            {restoringProduct?.sku ? ` (${restoringProduct.sku})` : ''} to active inventory?
          </p>
          <p className="text-label-sm text-muted">
            The server will verify that category "{restoringProduct?.category}" still exists and that no SKU conflicts exist before restoring. All stock transaction history remains untouched.
          </p>
        </div>
      </Modal>
    </div>
  );
};

export default ArchivedProductsPage;
