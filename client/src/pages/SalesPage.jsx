import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Receipt,
  Search,
  RotateCw,
  AlertCircle,
  ShoppingCart,
  Eye,
  ChevronLeft,
  ChevronRight,
  X,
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
import SaleDetailDrawer from '../components/sales/SaleDetailDrawer';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import saleService, {
  PAYMENT_METHOD_FILTER_OPTIONS,
  PAYMENT_METHOD_LABELS,
} from '../services/saleService';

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

export const SalesPage = () => {
  const { addToast } = useToast();
  const { formatCurrency } = useInventory();

  const [sales, setSales] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;
  const debounceRef = useRef(null);

  const [selectedSale, setSelectedSale] = useState(null);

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

  const loadSales = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await saleService.getSales({
        search: debouncedSearch,
        paymentMethod,
        startDate,
        endDate,
        page,
        limit,
      });
      setSales(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load sales history.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Error Loading Sales', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, paymentMethod, startDate, endDate, page, limit, addToast]);

  useEffect(() => {
    loadSales();
  }, [loadSales]);

  const hasActiveFilters = Boolean(
    debouncedSearch || paymentMethod !== 'all' || startDate || endDate
  );

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setPaymentMethod('all');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const startItem = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endItem = Math.min(pagination.total, pagination.page * pagination.limit);

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Sales
            </h1>
            <Badge variant="neutral" size="sm" icon={Lock}>
              Read-only Ledger
            </Badge>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Completed invoices, payment methods, and printable customer receipts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={loadSales}
            disabled={isLoading}
          >
            Refresh
          </Button>
          <Link to="/pos">
            <Button variant="primary" size="sm" iconLeft={ShoppingCart}>
              New Sale (POS)
            </Button>
          </Link>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="lg:col-span-2">
            <Input
              label="Search Invoice / Customer"
              iconLeft={Search}
              size="sm"
              placeholder="INV-2026..., name, or phone"
              value={searchInput}
              onChange={handleSearchChange}
            />
          </div>

          <Select
            label="Payment"
            size="sm"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              setPage(1);
            }}
            options={PAYMENT_METHOD_FILTER_OPTIONS}
          />

          <Input
            label="From Date"
            type="date"
            size="sm"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />

          <div className="flex items-end gap-2">
            <Input
              label="To Date"
              type="date"
              size="sm"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
            />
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

      {/* Error */}
      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error"
        >
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadSales}>
            Retry
          </Button>
        </div>
      )}

      {/* Sales Table */}
      {isLoading ? (
        <Table>
          <TableHeader>
            <TableRow density="compact">
              <TableHead className="px-3">Invoice #</TableHead>
              <TableHead className="px-2.5">Date</TableHead>
              <TableHead className="px-2.5">Customer</TableHead>
              <TableHead align="right" className="px-2">Items</TableHead>
              <TableHead align="right" className="px-2.5">Total</TableHead>
              <TableHead className="px-2.5">Payment</TableHead>
              <TableHead className="px-2.5">Status</TableHead>
              <TableHead align="right" className="px-3">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={8} />
            ))}
          </TableBody>
        </Table>
      ) : sales.length === 0 && !fetchError ? (
        <EmptyState
          icon={Receipt}
          title={hasActiveFilters ? 'No matching sales' : 'No completed sales yet'}
          description={
            hasActiveFilters
              ? 'No invoices match your search or date filters.'
              : 'Use the Point of Sale screen to ring up your first customer order.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" iconLeft={X} onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : (
              <Link to="/pos">
                <Button variant="primary" size="sm" iconLeft={ShoppingCart}>
                  Open POS
                </Button>
              </Link>
            )
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3 whitespace-nowrap">Invoice #</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Date</TableHead>
                <TableHead className="px-2.5">Customer</TableHead>
                <TableHead align="right" className="px-2">Items</TableHead>
                <TableHead align="right" className="px-2.5">Total</TableHead>
                <TableHead className="px-2.5">Payment</TableHead>
                <TableHead className="px-2.5">Status</TableHead>
                <TableHead align="right" className="px-3">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sales.map((sale) => (
                <TableRow
                  key={sale.id}
                  clickable
                  onClick={() => setSelectedSale(sale)}
                >
                  <TableCell className="px-3 font-mono text-body-sm font-medium text-on-surface whitespace-nowrap tabular-nums">
                    {sale.invoiceNumber}
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                    {formatDateTime(sale.saleDate || sale.createdAt)}
                  </TableCell>
                  <TableCell className="px-2.5">
                    <div className="min-w-0 max-w-[180px]">
                      {sale.customerId ? (
                        <Link
                          to={`/customers?customerId=${sale.customerId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-body-sm font-medium text-primary-container hover:underline block truncate"
                        >
                          {sale.customerName || 'Registered Customer'}
                        </Link>
                      ) : (
                        <span className="text-body-sm font-medium text-on-surface block truncate">
                          {sale.customerName || 'Walk-in Customer'}
                        </span>
                      )}
                      {sale.customerPhone && (
                        <span className="text-label-sm text-muted block truncate tabular-nums">
                          {sale.customerPhone}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell align="right" tabular className="px-2 text-on-surface-variant whitespace-nowrap">
                    {sale.itemCount} {sale.itemCount === 1 ? 'unit' : 'units'}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 font-semibold text-primary-container whitespace-nowrap">
                    {formatCurrency(sale.total)}
                  </TableCell>
                  <TableCell className="px-2.5 whitespace-nowrap">
                    <Badge variant="neutral" size="sm">
                      {PAYMENT_METHOD_LABELS[sale.paymentMethod] || sale.paymentMethod}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-2.5 whitespace-nowrap">
                    <Badge variant="in-stock" size="sm" dot>
                      Paid
                    </Badge>
                  </TableCell>
                  <TableCell align="right" className="px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      variant="outline"
                      iconLeft={Eye}
                      onClick={() => setSelectedSale(sale)}
                    >
                      Invoice
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <Card className="p-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-body-sm text-on-surface-variant tabular-nums">
                Showing <span className="font-medium text-on-surface">{startItem}</span>–
                <span className="font-medium text-on-surface">{endItem}</span> of{' '}
                <span className="font-medium text-on-surface">{pagination.total}</span> sales
              </p>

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
            </div>
          </Card>
        </>
      )}

      {/* Read-only Invoice Detail Drawer */}
      <SaleDetailDrawer
        sale={selectedSale}
        isOpen={Boolean(selectedSale)}
        onClose={() => setSelectedSale(null)}
      />
    </div>
  );
};

export default SalesPage;
