import React, { useState, useEffect, useCallback } from 'react';
import {
  Phone,
  Mail,
  MapPin,
  Edit3,
  Archive,
  RotateCcw,
  Receipt,
  ChevronLeft,
  ChevronRight,
  Eye,
  AlertCircle,
} from 'lucide-react';
import Drawer from '../common/Drawer';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../common/Table';
import { TableRowSkeleton, Skeleton } from '../common/Skeleton';
import SaleDetailDrawer from '../sales/SaleDetailDrawer';
import { useInventory } from '../../context/InventoryContext';
import { useToast } from '../../context/ToastContext';
import customerService from '../../services/customerService';
import { PAYMENT_METHOD_LABELS } from '../../services/saleService';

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

const formatDateTime = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * Customer Detail Drawer — Displays live profile, lifetime spend KPIs,
 * and paginated immutable completed sales history (with invoice print view).
 */
export const CustomerDetailDrawer = ({
  customerId,
  isOpen,
  refreshToken = 0,
  onClose,
  onEdit,
  onArchive,
  onRestore,
}) => {
  const { formatCurrency, formatNumber } = useInventory();
  const { addToast } = useToast();

  const [customer, setCustomer] = useState(null);
  const [sales, setSales] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [page, setPage] = useState(1);
  const [isLoadingCustomer, setIsLoadingCustomer] = useState(false);
  const [isLoadingSales, setIsLoadingSales] = useState(false);
  const [error, setError] = useState('');
  const [selectedSale, setSelectedSale] = useState(null);

  const loadCustomer = useCallback(async () => {
    if (!customerId) return;
    try {
      setIsLoadingCustomer(true);
      setError('');
      const res = await customerService.getCustomerById(customerId);
      setCustomer(res?.data || null);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load customer details.';
      setError(msg);
      addToast({ type: 'error', title: 'Error', message: msg });
    } finally {
      setIsLoadingCustomer(false);
    }
  }, [customerId, addToast]);

  const loadSales = useCallback(async () => {
    if (!customerId) return;
    try {
      setIsLoadingSales(true);
      const res = await customerService.getCustomerSales(customerId, { page, limit: 10 });
      setSales(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load customer history.';
      addToast({ type: 'error', title: 'Error', message: msg });
    } finally {
      setIsLoadingSales(false);
    }
  }, [customerId, page, addToast]);

  useEffect(() => {
    if (isOpen && customerId) {
      loadCustomer();
    } else if (!isOpen) {
      setCustomer(null);
      setSales([]);
      setSelectedSale(null);
      setError('');
    }
  }, [isOpen, customerId, refreshToken, loadCustomer]);

  useEffect(() => {
    if (isOpen && customerId) {
      setPage(1);
    }
  }, [isOpen, customerId]);

  useEffect(() => {
    if (isOpen && customerId) {
      loadSales();
    }
  }, [isOpen, customerId, loadSales]);

  return (
    <>
      <Drawer
        isOpen={isOpen}
        onClose={onClose}
        title={customer ? customer.name : 'Customer Details'}
        subtitle={
          customer?.isArchived
            ? `Archived ${formatDate(customer.archivedAt)} — historical sales preserved`
            : 'Profile details, lifetime analytics, and completed sales history'
        }
        badge={
          customer && (
            <Badge variant={customer.isArchived ? 'neutral' : 'in-stock'} size="sm" dot>
              {customer.isArchived ? 'Archived' : 'Active'}
            </Badge>
          )
        }
        width="xl"
        footer={
          customer ? (
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="flex items-center gap-2">
                {customer.isArchived ? (
                  <Button
                    variant="outline"
                    size="sm"
                    iconLeft={RotateCcw}
                    onClick={() => onRestore && onRestore(customer)}
                  >
                    Restore Customer
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      iconLeft={Edit3}
                      onClick={() => onEdit && onEdit(customer)}
                    >
                      Edit Profile
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      iconLeft={Archive}
                      className="text-error border-error/30 hover:bg-error-container/30"
                      onClick={() => onArchive && onArchive(customer)}
                    >
                      Archive
                    </Button>
                  </>
                )}
              </div>
              <Button variant="primary" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
          ) : null
        }
      >
        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-error-container/50 border border-error/20 flex items-center gap-2 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isLoadingCustomer && !customer ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          </div>
        ) : customer ? (
          <div className="space-y-5">
            {/* Contact Profile Card */}
            <div className="p-4 rounded-lg bg-surface-canvas border border-border-default space-y-2.5 text-body-sm">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-on-surface-variant">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Phone className="w-3.5 h-3.5 text-muted" />
                  {customer.phone || 'No phone'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-muted" />
                  {customer.email || 'No email'}
                </span>
              </div>
              {customer.address && (
                <div className="flex items-start gap-1.5 text-on-surface-variant">
                  <MapPin className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line">{customer.address}</span>
                </div>
              )}
              {customer.notes && (
                <div className="pt-2 border-t border-border-default">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium block mb-0.5">
                    Notes
                  </span>
                  <p className="text-on-surface-variant whitespace-pre-line">{customer.notes}</p>
                </div>
              )}
              <p className="text-label-sm text-muted pt-1">
                Customer since {formatDate(customer.createdAt)}
              </p>
            </div>

            {/* Lifetime Completed Sales KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg border border-border-default bg-surface-container-lowest">
                <span className="text-label-sm text-muted block">Total Orders</span>
                <span className="text-headline-sm font-semibold text-on-surface tabular-nums mt-0.5 block">
                  {formatNumber(customer.totalOrders)}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border-default bg-surface-container-lowest">
                <span className="text-label-sm text-muted block">Total Spending</span>
                <span className="text-headline-sm font-semibold text-primary-container tabular-nums mt-0.5 block">
                  {formatCurrency(customer.totalSpending)}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border-default bg-surface-container-lowest">
                <span className="text-label-sm text-muted block">Avg Order</span>
                <span className="text-headline-sm font-semibold text-on-surface tabular-nums mt-0.5 block">
                  {formatCurrency(customer.averageOrderValue)}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border-default bg-surface-container-lowest">
                <span className="text-label-sm text-muted block">Last Purchase</span>
                <span className="text-body-sm font-semibold text-on-surface tabular-nums mt-1.5 block">
                  {formatDate(customer.lastPurchaseDate)}
                </span>
              </div>
            </div>

            {/* Historical Completed Sales */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-title-sm font-semibold text-on-surface flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-primary-container" />
                  Purchase History ({pagination.total})
                </h3>
                <span className="text-label-sm text-muted">
                  Completed sales only • Immutable snapshots
                </span>
              </div>

              {isLoadingSales ? (
                <Table>
                  <TableBody>
                    {Array.from({ length: 4 }).map((_, i) => (
                      <TableRowSkeleton key={i} columns={5} />
                    ))}
                  </TableBody>
                </Table>
              ) : sales.length === 0 ? (
                <div className="p-6 rounded-lg border border-dashed border-border-default text-center text-body-sm text-muted">
                  No completed purchases linked to this customer yet.
                </div>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow density="compact">
                        <TableHead className="px-3">Invoice #</TableHead>
                        <TableHead className="px-2">Date</TableHead>
                        <TableHead className="px-2">Payment</TableHead>
                        <TableHead align="right" className="px-2">Total</TableHead>
                        <TableHead align="right" className="px-3">Receipt</TableHead>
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
                          <TableCell className="px-2 text-label-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                            {formatDateTime(sale.saleDate || sale.createdAt)}
                          </TableCell>
                          <TableCell className="px-2 whitespace-nowrap">
                            <Badge variant="neutral" size="sm">
                              {PAYMENT_METHOD_LABELS[sale.paymentMethod] || sale.paymentMethod}
                            </Badge>
                          </TableCell>
                          <TableCell align="right" tabular className="px-2 font-semibold text-primary-container whitespace-nowrap">
                            {formatCurrency(sale.total)}
                          </TableCell>
                          <TableCell align="right" className="px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="outline"
                              iconLeft={Eye}
                              onClick={() => setSelectedSale(sale)}
                            >
                              View
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  {pagination.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-label-sm text-muted tabular-nums">
                        Page {pagination.page} of {pagination.totalPages}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          iconLeft={ChevronLeft}
                          disabled={!pagination.hasPrevPage || isLoadingSales}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                          Prev
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          iconRight={ChevronRight}
                          disabled={!pagination.hasNextPage || isLoadingSales}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : null}
      </Drawer>

      <SaleDetailDrawer
        sale={selectedSale}
        isOpen={Boolean(selectedSale)}
        onClose={() => setSelectedSale(null)}
      />
    </>
  );
};

export default CustomerDetailDrawer;
