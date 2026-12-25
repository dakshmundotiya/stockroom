import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Users,
  UserPlus,
  Search,
  RotateCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Edit3,
  Archive,
  RotateCcw,
  Repeat,
  UserCheck,
  X,
} from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Badge from '../components/common/Badge';
import Modal from '../components/common/Modal';
import EmptyState from '../components/common/EmptyState';
import { CardSkeleton, TableRowSkeleton } from '../components/common/Skeleton';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import CustomerFormModal from '../components/customers/CustomerFormModal';
import CustomerDetailDrawer from '../components/customers/CustomerDetailDrawer';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import customerService from '../services/customerService';

const SORT_OPTIONS = [
  { value: 'name_asc', label: 'Name: A to Z' },
  { value: 'name_desc', label: 'Name: Z to A' },
  { value: 'spend_desc', label: 'Highest Spending' },
  { value: 'orders_desc', label: 'Most Orders' },
  { value: 'recent_purchase', label: 'Recent Purchase' },
  { value: 'createdAt_desc', label: 'Newest Added' },
];

const formatDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

export const CustomersPage = () => {
  const { addToast } = useToast();
  const { formatCurrency, formatNumber } = useInventory();
  const [searchParams, setSearchParams] = useSearchParams();

  const [customers, setCustomers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSummaryLoading, setIsSummaryLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  // Filters
  const [viewMode, setViewMode] = useState('active'); // 'active' | 'archived'
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState('name_asc');
  const [page, setPage] = useState(1);
  const limit = 20;
  const debounceRef = useRef(null);

  // Modals / Drawers
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [drawerRefreshToken, setDrawerRefreshToken] = useState(0);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [isArchiving, setIsArchiving] = useState(false);

  // Support deep link `/customers?customerId=<id>` from SalesPage
  useEffect(() => {
    const deepId = searchParams.get('customerId');
    if (deepId) {
      setSelectedCustomerId(deepId);
    }
  }, [searchParams]);

  const handleCloseDrawer = () => {
    setSelectedCustomerId(null);
    if (searchParams.get('customerId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('customerId');
      setSearchParams(next, { replace: true });
    }
  };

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

  const loadSummary = useCallback(async () => {
    try {
      setIsSummaryLoading(true);
      const res = await customerService.getSummary();
      setSummary(res?.data || null);
    } catch {
      // Keep UI usable even if summary fails temporarily
    } finally {
      setIsSummaryLoading(false);
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await customerService.getCustomers({
        search: debouncedSearch,
        archivedOnly: viewMode === 'archived' ? 'true' : 'false',
        sort,
        page,
        limit,
      });
      setCustomers(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load customers.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Error Loading Customers', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, viewMode, sort, page, limit, addToast]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const refreshAll = useCallback(() => {
    loadCustomers();
    loadSummary();
    setDrawerRefreshToken((t) => t + 1);
  }, [loadCustomers, loadSummary]);

  const handleConfirmArchive = async () => {
    if (!archiveTarget || isArchiving) return;
    try {
      setIsArchiving(true);
      const res = await customerService.archiveCustomer(archiveTarget.id);
      addToast({
        type: 'success',
        title: 'Customer Archived',
        message: res?.message || `"${archiveTarget.name}" archived.`,
      });
      setArchiveTarget(null);
      if (selectedCustomerId === archiveTarget.id) handleCloseDrawer();
      refreshAll();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Archive Failed',
        message: err.response?.data?.message || err.message || 'Could not archive customer.',
      });
    } finally {
      setIsArchiving(false);
    }
  };

  const handleRestore = async (customer) => {
    try {
      const res = await customerService.restoreCustomer(customer.id);
      addToast({
        type: 'success',
        title: 'Customer Restored',
        message: res?.message || `"${customer.name}" restored.`,
      });
      if (selectedCustomerId === customer.id) handleCloseDrawer();
      refreshAll();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Restore Failed',
        message: err.response?.data?.message || err.message || 'Could not restore customer.',
      });
    }
  };

  const startItem = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endItem = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
            Customers
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Manage retail customers, shared phone profiles, and immutable purchase history.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={refreshAll}
            disabled={isLoading}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            iconLeft={UserPlus}
            onClick={() => {
              setEditingCustomer(null);
              setIsFormOpen(true);
            }}
          >
            Add Customer
          </Button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      {isSummaryLoading && !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">Active Customers</span>
              <Users className="w-4 h-4 text-primary-container" />
            </div>
            <p className="text-headline-md font-semibold text-on-surface tabular-nums mt-2">
              {formatNumber(summary.totalActiveCustomers)}
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">Repeat Buyers</span>
              <Repeat className="w-4 h-4 text-primary-container" />
            </div>
            <p className="text-headline-md font-semibold text-primary-container tabular-nums mt-2">
              {formatNumber(summary.repeatCustomerCount)}
            </p>
            <p className="text-label-sm text-muted mt-0.5">2+ completed orders</p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">New This Month</span>
              <UserCheck className="w-4 h-4 text-on-surface-variant" />
            </div>
            <p className="text-headline-md font-semibold text-on-surface tabular-nums mt-2">
              {formatNumber(summary.newCustomersThisMonth)}
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">Archived</span>
              <Archive className="w-4 h-4 text-muted" />
            </div>
            <p className="text-headline-md font-semibold text-on-surface-variant tabular-nums mt-2">
              {formatNumber(summary.totalArchivedCustomers)}
            </p>
            <p className="text-label-sm text-muted mt-0.5">History preserved</p>
          </Card>
        </div>
      ) : null}

      {/* Filter Bar */}
      <Card className="p-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-canvas border border-border-default w-fit">
            <button
              type="button"
              onClick={() => {
                setViewMode('active');
                setPage(1);
              }}
              className={`px-3 py-1 rounded text-body-sm font-medium transition-colors ${
                viewMode === 'active'
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('archived');
                setPage(1);
              }}
              className={`px-3 py-1 rounded text-body-sm font-medium transition-colors ${
                viewMode === 'archived'
                  ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Archived
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 md:max-w-2xl">
            <div className="flex-1 relative min-w-0">
              <Input
                placeholder="Search name, phone, or email…"
                iconLeft={Search}
                value={searchInput}
                onChange={handleSearchChange}
                aria-label="Search customers"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                    setPage(1);
                  }}
                  className="absolute right-2.5 top-2.5 text-muted hover:text-on-surface"
                  aria-label="Clear customer search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="w-full sm:w-48 shrink-0">
              <Select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(1);
                }}
                options={SORT_OPTIONS}
                aria-label="Sort customers"
              />
            </div>
          </div>
        </div>
      </Card>

      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error"
        >
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadCustomers}>
            Retry
          </Button>
        </div>
      )}

      {/* Customers Table */}
      {isLoading ? (
        <Table>
          <TableBody>
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} columns={8} />
            ))}
          </TableBody>
        </Table>
      ) : customers.length === 0 && !fetchError ? (
        <EmptyState
          icon={Users}
          title={
            debouncedSearch
              ? 'No matching customers'
              : viewMode === 'archived'
              ? 'No archived customers'
              : 'No customers yet'
          }
          description={
            debouncedSearch
              ? 'Try searching by a different name, phone number, or email.'
              : viewMode === 'archived'
              ? 'Archived customers stay here with all historical invoices preserved.'
              : 'Add your first customer to track repeat orders and lifetime spending.'
          }
          action={
            debouncedSearch ? (
              <Button
                variant="outline"
                size="sm"
                iconLeft={X}
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
              >
                Clear Search
              </Button>
            ) : viewMode === 'active' ? (
              <Button
                variant="primary"
                size="sm"
                iconLeft={UserPlus}
                onClick={() => {
                  setEditingCustomer(null);
                  setIsFormOpen(true);
                }}
              >
                Add Customer
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3">Customer</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Phone</TableHead>
                <TableHead align="right" className="px-2">Orders</TableHead>
                <TableHead align="right" className="px-2.5">Total Spent</TableHead>
                <TableHead align="right" className="px-2.5">Avg Order</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Last Purchase</TableHead>
                <TableHead className="px-2">Status</TableHead>
                <TableHead align="right" className="px-3">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((customer) => (
                <TableRow
                  key={customer.id}
                  clickable
                  onClick={() => setSelectedCustomerId(customer.id)}
                >
                  <TableCell className="px-3">
                    <div className="min-w-0 max-w-[200px]">
                      <span className="text-body-sm font-medium text-on-surface block truncate">
                        {customer.name}
                      </span>
                      {customer.email && (
                        <span className="text-label-sm text-muted block truncate">
                          {customer.email}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                    {customer.phone || '—'}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2 text-on-surface-variant">
                    {formatNumber(customer.totalOrders)}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 font-semibold text-primary-container whitespace-nowrap">
                    {formatCurrency(customer.totalSpending)}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 text-on-surface-variant whitespace-nowrap">
                    {formatCurrency(customer.averageOrderValue)}
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                    {formatDate(customer.lastPurchaseDate)}
                  </TableCell>
                  <TableCell className="px-2 whitespace-nowrap">
                    <Badge variant={customer.isArchived ? 'neutral' : 'in-stock'} size="sm" dot>
                      {customer.isArchived ? 'Archived' : 'Active'}
                    </Badge>
                  </TableCell>
                  <TableCell
                    align="right"
                    className="px-3 whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        iconLeft={Eye}
                        onClick={() => setSelectedCustomerId(customer.id)}
                        title="View history"
                      />
                      {customer.isArchived ? (
                        <Button
                          size="sm"
                          variant="outline"
                          iconLeft={RotateCcw}
                          onClick={() => handleRestore(customer)}
                        >
                          Restore
                        </Button>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconLeft={Edit3}
                            onClick={() => {
                              setEditingCustomer(customer);
                              setIsFormOpen(true);
                            }}
                            title="Edit customer"
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            iconLeft={Archive}
                            className="text-error hover:bg-error-container/30"
                            onClick={() => setArchiveTarget(customer)}
                            title="Archive customer"
                          />
                        </>
                      )}
                    </div>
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
                <span className="font-medium text-on-surface">{pagination.total}</span> customers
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

      {/* Create / Edit Modal */}
      <CustomerFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingCustomer(null);
        }}
        customer={editingCustomer}
        onSaved={() => refreshAll()}
        onRestoreExisting={handleRestore}
      />

      {/* Detail & Purchase History Drawer */}
      <CustomerDetailDrawer
        customerId={selectedCustomerId}
        isOpen={Boolean(selectedCustomerId)}
        refreshToken={drawerRefreshToken}
        onClose={handleCloseDrawer}
        onEdit={(cust) => {
          setEditingCustomer(cust);
          setIsFormOpen(true);
        }}
        onArchive={(cust) => setArchiveTarget(cust)}
        onRestore={handleRestore}
      />

      {/* Archive Confirmation Modal */}
      <Modal
        isOpen={Boolean(archiveTarget)}
        onClose={() => !isArchiving && setArchiveTarget(null)}
        title="Archive Customer"
        description="Archived customers are hidden from POS checkout, while all historical invoices and reports stay preserved."
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="outline" onClick={() => setArchiveTarget(null)} disabled={isArchiving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="bg-error hover:bg-error/90 border-error"
              onClick={handleConfirmArchive}
              isLoading={isArchiving}
            >
              Archive Customer
            </Button>
          </div>
        }
      >
        <p className="text-body-sm text-on-surface-variant">
          Are you sure you want to archive{' '}
          <strong className="text-on-surface">{archiveTarget?.name}</strong>? You can restore them at any time.
        </p>
      </Modal>
    </div>
  );
};

export default CustomersPage;
