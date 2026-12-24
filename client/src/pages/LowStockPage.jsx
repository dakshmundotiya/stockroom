import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  XCircle,
  TrendingUp,
  Package,
  CheckCircle2,
  Search,
  RotateCw,
  AlertCircle,
  Eye,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import Button from '../components/common/Button';
import Badge from '../components/common/Badge';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import EmptyState from '../components/common/EmptyState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { TableRowSkeleton } from '../components/common/Skeleton';
import StockAdjustModal from '../components/products/StockAdjustModal';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import productService from '../services/productService';
import stockService from '../services/stockService';

const formatCurrency = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const SORT_OPTIONS = [
  { value: 'quantity_asc', label: 'Lowest Stock First' },
  { value: 'name_asc', label: 'Name: A to Z' },
  { value: 'name_desc', label: 'Name: Z to A' },
  { value: 'price_desc', label: 'Price: High to Low' },
];

const ProductThumb = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <div className="w-8 h-8 rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted shrink-0">
        <Package className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="w-8 h-8 rounded object-cover border border-border-default bg-surface-container-high shrink-0"
    />
  );
};

export const LowStockPage = () => {
  const { addToast } = useToast();
  const { refreshSummary } = useInventory();

  const [activeTab, setActiveTab] = useState('out-of-stock'); // 'out-of-stock' | 'low-stock'
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('quantity_asc');
  const [page, setPage] = useState(1);
  const limit = 15;
  const debounceRef = useRef(null);

  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [outCount, setOutCount] = useState(0);
  const [lowCount, setLowCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  const [adjustingProduct, setAdjustingProduct] = useState(null);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustError, setAdjustError] = useState('');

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

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const [listRes, summaryData] = await Promise.all([
        productService.getProducts({
          status: activeTab,
          search: debouncedSearch,
          sort: sortBy,
          page,
          limit,
        }),
        refreshSummary(),
      ]);

      setItems(Array.isArray(listRes?.data) ? listRes.data : []);
      if (listRes?.pagination) setPagination(listRes.pagination);
      if (summaryData) {
        setOutCount(summaryData.outOfStockCount || 0);
        setLowCount(summaryData.lowStockCount || 0);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load stock alerts.';
      setFetchError(msg);
      addToast({
        type: 'error',
        title: 'Error Loading Alerts',
        message: msg,
      });
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, debouncedSearch, sortBy, page, limit, refreshSummary, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Listen for Quick Add / product mutations from Topbar
  useEffect(() => {
    const onUpdated = () => loadData();
    window.addEventListener('stockroom:products-updated', onUpdated);
    return () => window.removeEventListener('stockroom:products-updated', onUpdated);
  }, [loadData]);

  const handleAdjustSubmit = async (productId, payload) => {
    if (isAdjusting || !productId) return;
    setAdjustError('');
    try {
      setIsAdjusting(true);
      const res = await stockService.adjustStock(productId, payload);
      addToast({
        type: 'success',
        title: 'Stock Adjusted',
        message: res?.message || 'Stock updated and logged.',
      });
      setAdjustingProduct(null);
      await loadData();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to adjust stock.';
      setAdjustError(msg);
      addToast({
        type: 'error',
        title: 'Adjustment Failed',
        message: msg,
      });
    } finally {
      setIsAdjusting(false);
    }
  };

  const totalAlerts = outCount + lowCount;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${totalAlerts > 0 ? 'bg-error' : 'bg-primary-container'}`} />
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Low Stock Alerts
            </h1>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Active products at or below their reorder thresholds, separated by urgency.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="out-of-stock" dot className="tabular-nums">
            {outCount} Out of Stock
          </Badge>
          <Badge variant="low-stock" dot className="tabular-nums">
            {lowCount} Low Stock
          </Badge>
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={loadData}
            disabled={isLoading}
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Separated Out-of-Stock / Low-Stock Tabs */}
      <div className="flex items-center gap-2 border-b border-border-default">
        <button
          type="button"
          onClick={() => { setActiveTab('out-of-stock'); setPage(1); }}
          className={`flex items-center gap-2 px-4 py-2.5 text-label-md font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'out-of-stock'
              ? 'border-error text-error'
              : 'border-transparent text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <XCircle className="w-4 h-4" />
          <span>Out of Stock</span>
          <span className="px-1.5 py-0.5 rounded-full text-label-sm tabular-nums bg-[#fdece9] text-[#d33b27]">
            {outCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('low-stock'); setPage(1); }}
          className={`flex items-center gap-2 px-4 py-2.5 text-label-md font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'low-stock'
              ? 'border-[#c27803] text-[#c27803]'
              : 'border-transparent text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>Low Stock</span>
          <span className="px-1.5 py-0.5 rounded-full text-label-sm tabular-nums bg-[#fdf4e7] text-[#c27803]">
            {lowCount}
          </span>
        </button>
      </div>

      {/* Search & Sort Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="w-full sm:w-72">
            <Input
              size="sm"
              iconLeft={Search}
              placeholder="Search by name, SKU, or category..."
              value={searchInput}
              onChange={handleSearchChange}
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="w-48">
              <Select
                size="sm"
                value={sortBy}
                onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
                options={SORT_OPTIONS}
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
              <p className="font-label-md font-semibold">Failed to load stock alerts</p>
              <p className="font-body-sm text-on-surface-variant mt-0.5">{fetchError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={loadData}>
            Retry
          </Button>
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
              <TableHead align="right">Threshold</TableHead>
              <TableHead align="right">Units Left</TableHead>
              <TableHead align="right">Selling Price</TableHead>
              <TableHead align="right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={7} />
            ))}
          </TableBody>
        </Table>
      ) : items.length === 0 && !fetchError ? (
        <EmptyState
          icon={debouncedSearch ? Search : CheckCircle2}
          title={
            debouncedSearch
              ? 'No matching alerts'
              : activeTab === 'out-of-stock'
              ? 'No out-of-stock items'
              : 'No low-stock items'
          }
          description={
            debouncedSearch
              ? `No ${activeTab === 'out-of-stock' ? 'out-of-stock' : 'low-stock'} products match "${debouncedSearch}".`
              : activeTab === 'out-of-stock'
              ? 'Great news — none of your active products are completely depleted.'
              : 'All active products are comfortably above their low-stock thresholds.'
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Category</TableHead>
                <TableHead align="right">Threshold</TableHead>
                <TableHead align="right">Units Left</TableHead>
                <TableHead align="right">Selling Price</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="flex items-center gap-2.5 min-w-[180px]">
                      <ProductThumb src={item.imageUrl} alt={item.name} />
                      <span className="font-medium text-on-surface line-clamp-1">{item.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-body-sm text-muted whitespace-nowrap">
                    {item.sku || '—'}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant="neutral">{item.category}</Badge>
                  </TableCell>
                  <TableCell align="right" tabular className="text-muted whitespace-nowrap">
                    {item.lowStockThreshold} units
                  </TableCell>
                  <TableCell
                    align="right"
                    tabular
                    className={`font-bold whitespace-nowrap ${
                      item.quantity === 0 ? 'text-error' : 'text-[#c27803]'
                    }`}
                  >
                    {item.quantity} units
                  </TableCell>
                  <TableCell align="right" tabular className="font-semibold whitespace-nowrap">
                    {formatCurrency(item.sellingPrice)}
                  </TableCell>
                  <TableCell align="right" className="whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <Link to={`/products?productId=${item.id}`}>
                        <Button size="sm" variant="ghost" title="View Product Details">
                          <Eye className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        variant="primary"
                        iconLeft={TrendingUp}
                        onClick={() => {
                          setAdjustingProduct(item);
                          setAdjustError('');
                        }}
                      >
                        Adjust Stock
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
                <strong className="text-on-surface">{pagination.totalPages}</strong> ({pagination.total} items)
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

      {/* Real Atomic Stock Adjustment Modal */}
      <StockAdjustModal
        product={adjustingProduct}
        isOpen={Boolean(adjustingProduct)}
        onClose={() => {
          setAdjustingProduct(null);
          setAdjustError('');
        }}
        onSubmit={handleAdjustSubmit}
        isSubmitting={isAdjusting}
        serverError={adjustError}
      />
    </div>
  );
};

export default LowStockPage;
