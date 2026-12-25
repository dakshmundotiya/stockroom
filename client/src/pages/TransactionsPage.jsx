import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  History,
  RotateCw,
  AlertCircle,
  X,
  ChevronLeft,
  ChevronRight,
  Lock,
} from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Badge from '../components/common/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import EmptyState from '../components/common/EmptyState';
import { TableRowSkeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import stockService, { STOCK_REASONS, TRANSACTION_TYPE_OPTIONS } from '../services/stockService';
import productService from '../services/productService';

const TYPE_META = {
  OPENING_BALANCE: { label: 'Opening Balance', variant: 'primary' },
  STOCK_ADDED: { label: 'Stock Added', variant: 'in-stock' },
  STOCK_REMOVED: { label: 'Stock Removed', variant: 'out-of-stock' },
  MANUAL_ADJUSTMENT: { label: 'Set Quantity', variant: 'low-stock' },
  SALE: { label: 'Sale', variant: 'out-of-stock' },
  PURCHASE: { label: 'Purchase', variant: 'in-stock' },
};

const formatDateTime = (val) => {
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

export const TransactionsPage = () => {
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const productFilter = searchParams.get('productId') || 'all';
  const typeFilter = searchParams.get('type') || 'all';
  const reasonFilter = searchParams.get('reason') || 'all';
  const startDate = searchParams.get('startDate') || '';
  const endDate = searchParams.get('endDate') || '';
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const limit = 20;

  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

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
              (key === 'page' && Number(value) === 1)
            ) {
              next.delete(key);
            } else {
              next.set(key, String(value));
            }
          });
          if (resetPage) next.delete('page');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Load products (including archived) so audit filter can inspect archived products too
  const loadProducts = useCallback(async () => {
    try {
      const res = await productService.getProducts({
        limit: 100,
        sort: 'name_asc',
        includeArchived: 'true',
      });
      if (Array.isArray(res?.data)) {
        setProducts(res.data);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const loadTransactions = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await stockService.getTransactions({
        productId: productFilter,
        type: typeFilter,
        reason: reasonFilter,
        startDate,
        endDate,
        page,
        limit,
      });
      setTransactions(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load stock transactions.';
      setFetchError(msg);
      addToast({
        type: 'error',
        title: 'Error Loading Ledger',
        message: msg,
      });
    } finally {
      setIsLoading(false);
    }
  }, [productFilter, typeFilter, reasonFilter, startDate, endDate, page, limit, addToast]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const hasActiveFilters = Boolean(
    productFilter !== 'all' ||
      typeFilter !== 'all' ||
      reasonFilter !== 'all' ||
      startDate ||
      endDate
  );

  const handleClearFilters = () => {
    setSearchParams({}, { replace: true });
  };

  const productOptions = [
    { value: 'all', label: 'All Products' },
    ...products.map((p) => ({
      value: p.id,
      label: p.isArchived ? `${p.name} (Archived)` : p.name,
    })),
  ];

  const reasonOptions = [
    { value: 'all', label: 'All Reasons' },
    { value: 'Opening balance', label: 'Opening balance' },
    ...STOCK_REASONS.map((r) => ({ value: r, label: r })),
  ];

  const startItem = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endItem = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Stock Ledger
            </h1>
            <Badge variant="neutral" size="sm" className="gap-1">
              <Lock className="w-3 h-3" />
              Immutable Audit Log
            </Badge>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Chronological, read-only history of every opening balance and stock adjustment.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          iconLeft={RotateCw}
          onClick={() => {
            loadTransactions();
            loadProducts();
          }}
          disabled={isLoading}
        >
          Refresh
        </Button>
      </div>

      {/* Filters Toolbar */}
      <Card className="p-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <Select
            label="Product"
            size="sm"
            value={productFilter}
            onChange={(e) => updateParams({ productId: e.target.value }, { resetPage: true })}
            options={productOptions}
          />
          <Select
            label="Transaction Type"
            size="sm"
            value={typeFilter}
            onChange={(e) => updateParams({ type: e.target.value }, { resetPage: true })}
            options={TRANSACTION_TYPE_OPTIONS}
          />
          <Select
            label="Reason"
            size="sm"
            value={reasonFilter}
            onChange={(e) => updateParams({ reason: e.target.value }, { resetPage: true })}
            options={reasonOptions}
          />
          <Input
            label="From Date"
            type="date"
            size="sm"
            value={startDate}
            onChange={(e) => updateParams({ startDate: e.target.value }, { resetPage: true })}
          />
          <div className="flex items-end gap-2">
            <Input
              label="To Date"
              type="date"
              size="sm"
              value={endDate}
              onChange={(e) => updateParams({ endDate: e.target.value }, { resetPage: true })}
            />
            {hasActiveFilters && (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={X}
                onClick={handleClearFilters}
                className="shrink-0"
                title="Clear filters"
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
              <p className="font-label-md font-semibold">Failed to load transaction history</p>
              <p className="font-body-sm text-on-surface-variant mt-0.5">{fetchError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={loadTransactions} className="shrink-0">
            Retry
          </Button>
        </div>
      )}

      {/* Ledger Table */}
      {isLoading ? (
        <Table>
          <TableHeader>
            <TableRow density="compact">
              <TableHead>Date & Time</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Type</TableHead>
              <TableHead align="right">Prev</TableHead>
              <TableHead align="right">Change</TableHead>
              <TableHead align="right">New</TableHead>
              <TableHead>Reason & Note</TableHead>
              <TableHead>Performed By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={8} />
            ))}
          </TableBody>
        </Table>
      ) : transactions.length === 0 && !fetchError ? (
        <EmptyState
          icon={History}
          title={hasActiveFilters ? 'No matching transactions' : 'No stock transactions yet'}
          description={
            hasActiveFilters
              ? 'No ledger entries match your current filters. Try widening the date range or clearing filters.'
              : 'Transactions appear automatically whenever a product is created with opening stock or adjusted.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" iconLeft={X} onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-2.5 whitespace-nowrap">Date & Time</TableHead>
                <TableHead className="px-2.5">Product</TableHead>
                <TableHead className="px-2.5">Type</TableHead>
                <TableHead align="right" className="px-2">Prev</TableHead>
                <TableHead align="right" className="px-2">Change</TableHead>
                <TableHead align="right" className="px-2">New</TableHead>
                <TableHead className="px-2.5">Reason & Note</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Performed By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.map((tx) => {
                const meta = TYPE_META[tx.transactionType] || { label: tx.transactionType, variant: 'neutral' };
                const isPositive = tx.changeAmount > 0;
                return (
                  <TableRow key={tx.id}>
                    <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                      {formatDateTime(tx.createdAt)}
                    </TableCell>
                    <TableCell className="px-2.5">
                      <div className="min-w-[120px] max-w-[180px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-medium text-on-surface truncate">
                            {tx.product?.name || 'Unknown product'}
                          </span>
                          {tx.product?.isArchived && (
                            <Badge variant="secondary" size="sm">Archived</Badge>
                          )}
                        </div>
                        {tx.product?.sku && (
                          <span className="font-mono text-label-sm text-muted block truncate">
                            {tx.product.sku}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-2.5 whitespace-nowrap">
                      <Badge variant={meta.variant} dot={meta.variant !== 'primary'}>
                        {meta.label}
                      </Badge>
                    </TableCell>
                    <TableCell align="right" tabular className="px-2 text-on-surface-variant whitespace-nowrap">
                      {tx.previousQuantity}
                    </TableCell>
                    <TableCell align="right" tabular className="px-2 font-semibold whitespace-nowrap">
                      <span className={isPositive ? 'text-[#24583e]' : 'text-error'}>
                        {isPositive ? `+${tx.changeAmount}` : tx.changeAmount}
                      </span>
                    </TableCell>
                    <TableCell align="right" tabular className="px-2 font-semibold text-on-surface whitespace-nowrap">
                      {tx.newQuantity}
                    </TableCell>
                    <TableCell className="px-2.5">
                      <div className="max-w-[200px] space-y-0.5">
                        <span className="text-body-sm text-on-surface font-medium block">
                          {tx.reason || '—'}
                        </span>
                        {tx.invoiceNumber && (
                          <span className="font-mono text-label-sm text-primary-container block">
                            Invoice: {tx.invoiceNumber}
                          </span>
                        )}
                        {tx.purchaseNumber && (
                          <span className="font-mono text-label-sm text-primary-container block">
                            PO: {tx.purchaseNumber}
                          </span>
                        )}
                        {tx.note && (
                          <span className="text-label-sm text-muted block line-clamp-2">
                            {tx.note}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap">
                      {tx.performedBy?.username || tx.performedBy?.email || '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {/* Pagination */}
          <Card className="p-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-body-sm text-on-surface-variant tabular-nums">
                Showing <span className="font-medium text-on-surface">{startItem}</span>–
                <span className="font-medium text-on-surface">{endItem}</span> of{' '}
                <span className="font-medium text-on-surface">{pagination.total}</span> entries
              </p>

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
          </Card>
        </>
      )}
    </div>
  );
};

export default TransactionsPage;
