import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Package,
  Layers,
  IndianRupee,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  XCircle,
  RotateCw,
  AlertCircle,
  ChevronRight,
  History,
  Plus,
  ShoppingCart,
  Receipt,
  ClipboardList,
  Users,
  Wallet,
  Bell,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import Card, { CardHeader, CardTitle, CardContent } from '../components/common/Card';
import Button from '../components/common/Button';
import Badge from '../components/common/Badge';
import EmptyState from '../components/common/EmptyState';
import { CardSkeleton, Skeleton, TableRowSkeleton } from '../components/common/Skeleton';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import { formatCurrency as formatMoney } from '../utils/currency';
import dashboardService from '../services/dashboardService';
import notificationService from '../services/notificationService';
import {
  NOTIFICATION_TYPE_META,
  formatRelativeTime,
  formatUnreadBadge,
  getNotificationProductPath,
} from '../utils/notifications';

const STATUS_COLORS = {
  'in-stock': '#24583e',
  'low-stock': '#c27803',
  'out-of-stock': '#d33b27',
};

const STATUS_LABELS = {
  'in-stock': 'In Stock',
  'low-stock': 'Low Stock',
  'out-of-stock': 'Out of Stock',
};

const TX_LABELS = {
  OPENING_BALANCE: { label: 'Opening', variant: 'primary' },
  STOCK_ADDED: { label: 'Added', variant: 'in-stock' },
  STOCK_REMOVED: { label: 'Removed', variant: 'out-of-stock' },
  MANUAL_ADJUSTMENT: { label: 'Set Qty', variant: 'low-stock' },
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
    hour: '2-digit',
    minute: '2-digit',
  });
};

const CurrencyTooltip = ({ active, payload, label, formatCurrency }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-surface-container-lowest border border-border-default rounded-lg p-3 shadow-md text-body-sm space-y-1">
      {label && <p className="font-semibold text-on-surface mb-1">{label}</p>}
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name} className="flex items-center justify-between gap-4 tabular-nums">
          <span className="flex items-center gap-1.5 text-on-surface-variant">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
            {entry.name}
          </span>
          <span className="font-semibold text-on-surface">{formatCurrency(entry.value)}</span>
        </div>
      ))}
    </div>
  );
};

const StatusTooltip = ({ active, payload, formatNumber }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="bg-surface-container-lowest border border-border-default rounded-lg px-3 py-2 shadow-md text-body-sm tabular-nums">
      <span className="font-semibold text-on-surface">{item.label}:</span>{' '}
      <span className="text-on-surface-variant">{formatNumber(item.count)} products</span>
    </div>
  );
};

const ThumbFallback = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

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
      className="w-9 h-9 rounded object-cover border border-border-default bg-surface-container-high shrink-0"
    />
  );
};

export const DashboardPage = () => {
  const { addToast } = useToast();
  const {
    setSummary: setGlobalSummary,
    setUnreadNotificationCount,
    currency,
    currencyMeta,
    formatCurrency,
    formatCompactCurrency,
    formatNumber,
  } = useInventory();
  const CurrencyIcon = currency === 'USD' ? DollarSign : IndianRupee;

  const [overview, setOverview] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [markingNotifId, setMarkingNotifId] = useState(null);

  const loadDashboard = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await dashboardService.getOverview();
      if (res?.data) {
        setOverview(res.data);
        if (res.data.summary) {
          setGlobalSummary(res.data.summary);
        }
        if (typeof res.data.unreadNotificationCount === 'number' && Number.isFinite(res.data.unreadNotificationCount)) {
          setUnreadNotificationCount(res.data.unreadNotificationCount);
        }
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load dashboard overview.';
      setFetchError(msg);
      addToast({
        type: 'error',
        title: 'Dashboard Load Failed',
        message: msg,
      });
    } finally {
      setIsLoading(false);
    }
  }, [addToast, setGlobalSummary, setUnreadNotificationCount]);

  const handleMarkNotificationRead = async (id) => {
    if (!id || markingNotifId) return;
    try {
      setMarkingNotifId(id);
      const res = await notificationService.markAsRead(id);
      const nextCount = typeof res?.unreadCount === 'number' ? res.unreadCount : null;
      setOverview((prev) => {
        if (!prev) return prev;
        const remaining = (prev.unreadNotifications || []).filter((n) => n.id !== id);
        return {
          ...prev,
          unreadNotifications: remaining,
          unreadNotificationCount:
            nextCount !== null ? nextCount : Math.max(0, (prev.unreadNotificationCount || 0) - 1),
        };
      });
      if (nextCount !== null) {
        setUnreadNotificationCount(nextCount);
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Action Failed',
        message: err.response?.data?.message || 'Could not mark notification as read.',
      });
    } finally {
      setMarkingNotifId(null);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const summary = overview?.summary;
  const salesSummary = overview?.salesSummary;
  const recentSales = overview?.recentSales || [];
  const purchaseSummary = overview?.purchaseSummary;
  const customerSummary = overview?.customerSummary;
  const profitSummary = overview?.profitSummary;
  const stockDistribution = overview?.stockDistribution || [];
  const categoryDistribution = overview?.categoryDistribution || [];
  const recentProducts = overview?.recentProducts || [];
  const lowStockAlerts = overview?.lowStockAlerts || [];
  const recentActivity = overview?.recentActivity || [];
  const unreadNotifications = (overview?.unreadNotifications || []).slice(0, 5);
  const unreadNotificationCount = overview?.unreadNotificationCount || 0;
  const unreadBadgeText = formatUnreadBadge(unreadNotificationCount);

  const nonZeroStatusData = stockDistribution.filter((item) => item.count > 0);
  const hasProducts = (summary?.totalProducts || 0) > 0;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-muted font-medium">
              Live Inventory Metrics
            </span>
          </div>
          <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-semibold mt-0.5">
            Overview
          </h1>
          <p className="font-body-md text-on-surface-variant">
            Real-time snapshot of your active shop catalog, valuations, and recent stock movements.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={loadDashboard}
            disabled={isLoading}
          >
            Refresh
          </Button>
          <Link to="/transactions">
            <Button variant="outline" size="sm" iconLeft={History}>
              Stock Ledger
            </Button>
          </Link>
          <Link to="/products">
            <Button variant="primary" size="sm" iconLeft={Plus}>
              Manage Products
            </Button>
          </Link>
        </div>
      </div>

      {/* Error State */}
      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-error"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-label-md font-semibold">Unable to load dashboard analytics</p>
              <p className="font-body-sm text-on-surface-variant mt-0.5">{fetchError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={loadDashboard} className="shrink-0">
            Retry
          </Button>
        </div>
      )}

      {/* KPI Metrics Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : summary ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Total Products */}
          <Card hoverable className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Total Products
              </span>
              <Package className="w-4 h-4 text-primary-container" />
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="text-headline-xl font-semibold text-on-surface tabular-nums">
                {formatNumber(summary.totalProducts)}
              </span>
              <span className="text-body-sm text-muted">active items</span>
            </div>
            <div className="mt-3 pt-2.5 border-t border-border-default flex items-center justify-between text-label-sm text-muted">
              <span>{formatNumber(summary.inStockCount)} in healthy stock</span>
              <Link to="/products" className="text-primary-container hover:underline font-medium">
                View catalog
              </Link>
            </div>
          </Card>

          {/* Total Stock Units */}
          <Card hoverable className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Total Stock Units
              </span>
              <Layers className="w-4 h-4 text-primary-container" />
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              <span className="text-headline-xl font-semibold text-on-surface tabular-nums">
                {formatNumber(summary.totalStockUnits)}
              </span>
              <span className="text-body-sm text-muted">pieces</span>
            </div>
            <div className="mt-3 pt-2.5 border-t border-border-default flex items-center justify-between text-label-sm text-muted">
              <span>Active products only</span>
              <span>Excludes archived</span>
            </div>
          </Card>

          {/* Inventory Cost Value */}
          <Card hoverable className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Inventory Cost Value
              </span>
              <CurrencyIcon className="w-4 h-4 text-on-surface-variant" />
            </div>
            <div className="mt-3">
              <span className="text-headline-xl font-semibold text-on-surface tabular-nums">
                {formatCurrency(summary.inventoryCostValue)}
              </span>
            </div>
            <div className="mt-3 pt-2.5 border-t border-border-default text-label-sm text-muted">
              Sum of quantity × cost price
            </div>
          </Card>

          {/* Estimated Selling Value */}
          <Card hoverable className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Estimated Selling Value
              </span>
              <CurrencyIcon className="w-4 h-4 text-primary-container" />
            </div>
            <div className="mt-3">
              <span className="text-headline-xl font-semibold text-primary-container tabular-nums">
                {formatCurrency(summary.estimatedSellingValue)}
              </span>
            </div>
            <div className="mt-3 pt-2.5 border-t border-border-default text-label-sm text-muted">
              Sum of quantity × selling price
            </div>
          </Card>

          {/* Potential Gross Margin (explicitly distinguished from realized profit) */}
          <Card hoverable className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Potential Gross Margin
              </span>
              <TrendingUp className="w-4 h-4 text-primary-container" />
            </div>
            <div className="mt-3 flex items-baseline gap-2 flex-wrap">
              <span
                className={`text-headline-xl font-semibold tabular-nums ${
                  summary.potentialGrossMargin < 0 ? 'text-error' : 'text-on-surface'
                }`}
              >
                {formatCurrency(summary.potentialGrossMargin)}
              </span>
              <Badge variant={summary.potentialGrossMargin < 0 ? 'out-of-stock' : 'in-stock'} size="sm" className="tabular-nums">
                {summary.potentialGrossMarginPercent}%
              </Badge>
            </div>
            <div className="mt-3 pt-2.5 border-t border-border-default text-label-sm text-muted">
              Unrealized estimate — not realized sales profit
            </div>
          </Card>

          {/* Low Stock & Out of Stock */}
          <Card hoverable className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                Stock Health Alerts
              </span>
              <AlertTriangle className="w-4 h-4 text-warning" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Link
                to="/products?status=low-stock"
                className="p-2 rounded bg-[#fdf4e7] border border-[#f9e2b8] hover:opacity-90 transition-opacity"
              >
                <span className="text-label-sm text-[#c27803] block font-medium">Low Stock</span>
                <span className="text-headline-md font-semibold text-[#c27803] tabular-nums">
                  {formatNumber(summary.lowStockCount)}
                </span>
              </Link>
              <Link
                to="/products?status=out-of-stock"
                className="p-2 rounded bg-[#fdece9] border border-[#f9cbc3] hover:opacity-90 transition-opacity"
              >
                <span className="text-label-sm text-[#d33b27] block font-medium">Out of Stock</span>
                <span className="text-headline-md font-semibold text-[#d33b27] tabular-nums">
                  {formatNumber(summary.outOfStockCount)}
                </span>
              </Link>
            </div>
            <div className="mt-3 pt-2.5 border-t border-border-default flex items-center justify-between text-label-sm text-muted">
              <span>Products needing replenishment</span>
              <Link to="/low-stock" className="text-primary-container hover:underline font-medium">
                Review
              </Link>
            </div>
          </Card>
          </div>

          {/* Today's Sales Revenue, Month Purchase Spend, Customers & Recent Sales (strictly separated metrics) */}
          {(salesSummary || purchaseSummary || customerSummary) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {salesSummary && (
                <Card hoverable className="p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                      Today's Sales Revenue
                    </span>
                    <Receipt className="w-4 h-4 text-primary-container" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2 flex-wrap">
                    <span className="text-headline-xl font-semibold text-primary-container tabular-nums">
                      {formatCurrency(salesSummary.todaySalesTotal)}
                    </span>
                    <Badge variant="neutral" size="sm" className="tabular-nums">
                      {salesSummary.todaySalesCount} {salesSummary.todaySalesCount === 1 ? 'sale' : 'sales'}
                    </Badge>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-border-default flex items-center justify-between gap-3 text-label-sm text-muted">
                    <span>Gross sales revenue — not profit</span>
                    <Link to="/pos" className="text-primary-container hover:underline font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                      <ShoppingCart className="w-3 h-3" />
                      Open POS
                    </Link>
                  </div>
                </Card>
              )}

              {purchaseSummary && (
                <Card hoverable className="p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                      Month Purchase Spend
                    </span>
                    <ClipboardList className="w-4 h-4 text-on-surface-variant" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2 flex-wrap">
                    <span className="text-headline-xl font-semibold text-on-surface tabular-nums">
                      {formatCurrency(purchaseSummary.monthPurchaseSpend)}
                    </span>
                    <Badge variant="neutral" size="sm" className="tabular-nums">
                      {purchaseSummary.monthReceivedCount} received
                    </Badge>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-border-default flex items-center justify-between gap-3 text-label-sm text-muted">
                    <span>
                      {purchaseSummary.pendingDraftCount} pending {purchaseSummary.pendingDraftCount === 1 ? 'draft' : 'drafts'} — not profit/loss
                    </span>
                    <Link to="/purchases" className="text-primary-container hover:underline font-medium whitespace-nowrap shrink-0">
                      Purchases
                    </Link>
                  </div>
                </Card>
              )}

              {customerSummary && (
                <Card hoverable className="p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                      Customers
                    </span>
                    <Users className="w-4 h-4 text-primary-container" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2 flex-wrap">
                    <span className="text-headline-xl font-semibold text-on-surface tabular-nums">
                      {formatNumber(customerSummary.totalActiveCustomers)}
                    </span>
                    <Badge variant="in-stock" size="sm" className="tabular-nums">
                      +{formatNumber(customerSummary.newCustomersThisMonth)} this month
                    </Badge>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-border-default flex items-center justify-between gap-3 text-label-sm text-muted">
                    <span className="tabular-nums">
                      {formatNumber(customerSummary.repeatCustomerCount)} repeat{' '}
                      {customerSummary.repeatCustomerCount === 1 ? 'buyer' : 'buyers'} (2+ orders)
                    </span>
                    <Link to="/customers" className="text-primary-container hover:underline font-medium whitespace-nowrap shrink-0">
                      View directory
                    </Link>
                  </div>
                </Card>
              )}

              <Card className="flex flex-col">
                <CardHeader>
                  <CardTitle>Recent Sales</CardTitle>
                  <Link to="/sales" className="text-label-sm text-primary-container hover:underline flex items-center gap-0.5">
                    View all <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </CardHeader>
                <CardContent className="p-0 flex-1">
                  {recentSales.length === 0 ? (
                    <p className="p-4 text-body-sm text-muted italic">
                      No completed sales yet. Open POS to record your first sale.
                    </p>
                  ) : (
                    <div className="divide-y divide-border-default">
                      {recentSales.slice(0, 3).map((sale) => (
                        <div key={sale.id} className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-surface-canvas transition-colors">
                          <div className="min-w-0">
                            <p className="font-mono text-body-sm font-medium text-on-surface truncate">
                              {sale.invoiceNumber}
                            </p>
                            <p className="text-label-sm text-muted truncate">
                              {sale.customerName || 'Walk-in'} • {sale.paymentMethod}
                            </p>
                          </div>
                          <span className="text-body-sm font-semibold text-primary-container tabular-nums shrink-0">
                            {formatCurrency(sale.total)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* Profit & Operating Expenses Panel (before tax — excludes inventory purchases) */}
          {profitSummary && (
            <Card className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border-default">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-title-sm font-semibold text-on-surface flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-primary-container" />
                      Profit & Operating Expenses
                    </h2>
                    <Badge variant="neutral" size="sm">Before Tax</Badge>
                  </div>
                  <p className="text-label-sm text-muted mt-0.5">
                    Operational estimate using historical sale cost snapshots — excludes inventory purchase payments and tax filings.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-label-sm font-medium shrink-0">
                  <Link to="/expenses" className="text-primary-container hover:underline whitespace-nowrap">
                    View Expenses
                  </Link>
                  <Link to="/reports" className="text-primary-container hover:underline whitespace-nowrap">
                    Profit Report
                  </Link>
                </div>
              </div>

              {(profitSummary.month?.hasMixedCurrencies || profitSummary.month?.hasUnclassifiedSales) && (
                <div className="p-2.5 rounded-lg bg-[#fdf4e7] border border-[#f9e2b8] flex items-start gap-2 text-[#8a5200] text-label-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {profitSummary.month?.hasUnclassifiedSales && (
                      <p>
                        <strong>{profitSummary.month.unclassifiedSales.salesCount} unclassified legacy {profitSummary.month.unclassifiedSales.salesCount === 1 ? 'sale' : 'sales'}</strong>{' '}
                        (revenue {formatNumber(profitSummary.month.unclassifiedSales.revenue)} — currency not recorded). Excluded from {profitSummary.storeCurrency} profit calculations; Net Operating Profit (before tax) is not combined.
                      </p>
                    )}
                    {profitSummary.month?.hasMixedCurrencies && (
                      <p>
                        Mixed-currency records detected ({profitSummary.month.mixedCurrencies.join(', ')}). Combined Net Operating Profit (before tax) is hidden to avoid summing different currencies.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Gross Profit (Today & Month) */}
                <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default space-y-1.5">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                    Gross Profit (This Month)
                  </span>
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span
                      className={`text-headline-md font-semibold tabular-nums ${
                        (profitSummary.month?.grossProfit ?? 0) < 0 ? 'text-error' : 'text-primary-container'
                      }`}
                    >
                      {formatMoney(profitSummary.month?.grossProfit ?? 0, profitSummary.storeCurrency)}
                    </span>
                    <Badge variant={(profitSummary.month?.grossProfit ?? 0) < 0 ? 'out-of-stock' : 'in-stock'} size="sm" className="tabular-nums">
                      {profitSummary.month?.grossMarginPct ?? 0}%
                    </Badge>
                  </div>
                  <p className="text-label-sm text-muted tabular-nums">
                    Today:{' '}
                    <strong className="text-on-surface">
                      {formatMoney(profitSummary.today?.grossProfit ?? 0, profitSummary.storeCurrency)}
                    </strong>{' '}
                    ({profitSummary.today?.grossMarginPct ?? 0}%)
                  </p>
                </div>

                {/* Operating Expenses (This Month) */}
                <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default space-y-2">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium block">
                    Operating Expenses (This Month)
                  </span>
                  {profitSummary.month?.hasMixedCurrencies ? (
                    <div className="space-y-1">
                      {(profitSummary.month.expensesByCurrency || []).map((g) => (
                        <p key={g.currency} className="text-body-md font-semibold text-on-surface tabular-nums">
                          {formatMoney(g.total, g.currency)}{' '}
                          <span className="text-label-sm font-normal text-muted">({g.currency})</span>
                        </p>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-headline-md font-semibold text-on-surface tabular-nums">
                        {formatMoney(profitSummary.month?.operatingExpenses ?? 0, profitSummary.storeCurrency)}
                      </span>
                      <span className="text-label-sm text-muted tabular-nums">
                        {profitSummary.month?.expenseCount ?? 0} {(profitSummary.month?.expenseCount ?? 0) === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>
                  )}

                  {profitSummary.expenseBreakdown?.length > 0 && !profitSummary.month?.hasMixedCurrencies ? (
                    <div className="space-y-1 pt-1">
                      {profitSummary.expenseBreakdown.slice(0, 3).map((cat) => (
                        <div key={cat.category} className="space-y-0.5">
                          <div className="flex items-center justify-between text-label-sm gap-2">
                            <span className="text-on-surface-variant truncate">{cat.category}</span>
                            <span className="text-on-surface font-medium tabular-nums shrink-0">
                              {cat.sharePct}%
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-border-default overflow-hidden">
                            <div
                              className="h-full bg-primary-container rounded-full"
                              style={{ width: `${Math.min(100, Math.max(2, cat.sharePct))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-label-sm text-muted">Excludes inventory purchases</p>
                  )}
                </div>

                {/* Net Operating Profit (before tax) */}
                <div className="p-3.5 rounded-lg bg-surface-canvas border border-border-default space-y-1.5">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                    Net Operating Profit (before tax)
                  </span>
                  {profitSummary.month?.combinedProfitSafe ? (
                    <>
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span
                          className={`text-headline-md font-semibold tabular-nums ${
                            (profitSummary.month?.netOperatingProfit ?? 0) < 0 ? 'text-error' : 'text-primary-container'
                          }`}
                        >
                          {formatMoney(profitSummary.month?.netOperatingProfit ?? 0, profitSummary.storeCurrency)}
                        </span>
                        <Badge
                          variant={(profitSummary.month?.netOperatingProfit ?? 0) < 0 ? 'out-of-stock' : 'in-stock'}
                          size="sm"
                          className="tabular-nums"
                        >
                          {profitSummary.month?.netMarginPct ?? 0}%
                        </Badge>
                      </div>
                      <p className="text-label-sm text-muted">
                        This month • Gross Profit − Operating Expenses
                      </p>
                    </>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-body-sm font-semibold text-[#8a5200]">
                        {profitSummary.month?.hasUnclassifiedSales && profitSummary.month?.hasMixedCurrencies
                          ? 'Not combined (unclassified & mixed)'
                          : profitSummary.month?.hasUnclassifiedSales
                          ? 'Not combined (unclassified sales)'
                          : 'Not combined (mixed currencies)'}
                      </p>
                      <p className="text-label-sm text-muted">
                        Review separated figures in Reports.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}
        </div>
      ) : null}

      {/* Charts Row */}
      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-5 space-y-3">
            <Skeleton variant="text" className="w-1/2 h-4" />
            <Skeleton className="w-full h-56" />
          </Card>
          <Card className="p-5 space-y-3 lg:col-span-2">
            <Skeleton variant="text" className="w-1/3 h-4" />
            <Skeleton className="w-full h-56" />
          </Card>
        </div>
      ) : hasProducts ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Stock Status Distribution Donut */}
          <Card className="flex flex-col">
            <CardHeader>
              <div>
                <CardTitle>Stock Distribution</CardTitle>
                <p className="text-body-sm text-muted mt-0.5">Active products by stock status</p>
              </div>
            </CardHeader>
            <CardContent className="p-4 flex-1 flex flex-col justify-between">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroStatusData}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={80}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {nonZeroStatusData.map((entry) => (
                        <Cell key={entry.key} fill={STATUS_COLORS[entry.key] || '#64748b'} />
                      ))}
                    </Pie>
                    <Tooltip content={<StatusTooltip formatNumber={formatNumber} />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2 pt-3 border-t border-border-default">
                {stockDistribution.map((item) => (
                  <div key={item.key} className="flex items-center justify-between text-body-sm">
                    <span className="flex items-center gap-2 text-on-surface-variant">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: STATUS_COLORS[item.key] }}
                      />
                      {item.label}
                    </span>
                    <span className="font-semibold text-on-surface tabular-nums">
                      {formatNumber(item.count)}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Category Valuation Bar Chart */}
          <Card className="lg:col-span-2 flex flex-col">
            <CardHeader>
              <div>
                <CardTitle>Category Inventory Valuation</CardTitle>
                <p className="text-body-sm text-muted mt-0.5">
                  Cost value vs. estimated selling value ({currencyMeta.label}) across active categories
                </p>
              </div>
              <Link to="/categories" className="text-label-sm text-primary-container hover:underline">
                Manage categories
              </Link>
            </CardHeader>
            <CardContent className="p-4 flex-1">
              {categoryDistribution.length === 0 ? (
                <EmptyState
                  title="No category data yet"
                  description="Assign products to categories to see valuation breakdowns."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={categoryDistribution}
                      margin={{ top: 8, right: 12, left: 0, bottom: 20 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e9e9e7" vertical={false} />
                      <XAxis
                        dataKey="category"
                        tick={{ fill: '#64748b', fontSize: 11 }}
                        tickLine={false}
                        axisLine={{ stroke: '#e9e9e7' }}
                        interval={0}
                        angle={-15}
                        textAnchor="end"
                        height={50}
                      />
                      <YAxis
                        tick={{ fill: '#64748b', fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={formatCompactCurrency}
                      />
                      <Tooltip content={<CurrencyTooltip formatCurrency={formatCurrency} />} />
                      <Bar dataKey="costValue" name="Cost Value" fill="#94a39b" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="sellingValue" name="Est. Selling Value" fill="#24583e" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : !fetchError ? (
        <EmptyState
          icon={Package}
          title="No active products in inventory"
          description="Add your first gift or home décor product to unlock live stock metrics, valuations, and charts."
          action={
            <Link to="/products">
              <Button variant="primary" size="sm" iconLeft={Plus}>
                Go to Products
              </Button>
            </Link>
          }
        />
      ) : null}

      {/* Category Distribution Breakdown Table */}
      {!isLoading && categoryDistribution.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Category Breakdown</CardTitle>
              <p className="text-body-sm text-muted mt-0.5">
                Units and valuation across active merchandise categories
              </p>
            </div>
          </CardHeader>
          <Table containerClassName="rounded-none border-0 border-t border-border-default">
            <TableHeader>
              <TableRow density="compact">
                <TableHead>Category</TableHead>
                <TableHead align="right">Products</TableHead>
                <TableHead align="right">Stock Units</TableHead>
                <TableHead align="right">Share</TableHead>
                <TableHead align="right">Cost Value</TableHead>
                <TableHead align="right">Est. Selling Value</TableHead>
                <TableHead align="right">Potential Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categoryDistribution.map((cat) => (
                <TableRow key={cat.category}>
                  <TableCell className="font-medium text-on-surface">
                    <Link
                      to={`/products?category=${encodeURIComponent(cat.category)}`}
                      className="hover:text-primary-container hover:underline"
                    >
                      {cat.category}
                    </Link>
                  </TableCell>
                  <TableCell align="right" tabular>{formatNumber(cat.productCount)}</TableCell>
                  <TableCell align="right" tabular>{formatNumber(cat.stockUnits)}</TableCell>
                  <TableCell align="right" tabular className="text-muted">{cat.sharePct}%</TableCell>
                  <TableCell align="right" tabular>{formatCurrency(cat.costValue)}</TableCell>
                  <TableCell align="right" tabular className="font-medium text-on-surface">
                    {formatCurrency(cat.sellingValue)}
                  </TableCell>
                  <TableCell
                    align="right"
                    tabular
                    className={`font-semibold ${
                      cat.potentialGrossMargin < 0 ? 'text-error' : 'text-primary-container'
                    }`}
                  >
                    {formatCurrency(cat.potentialGrossMargin)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Feeds Row: Recent Products, Low Stock Alerts & Recent Stock Activity */}
      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="overflow-hidden">
            <Table containerClassName="border-0">
              <TableBody>
                <TableRowSkeleton columns={3} />
                <TableRowSkeleton columns={3} />
                <TableRowSkeleton columns={3} />
              </TableBody>
            </Table>
          </Card>
          <Card className="overflow-hidden">
            <Table containerClassName="border-0">
              <TableBody>
                <TableRowSkeleton columns={3} />
                <TableRowSkeleton columns={3} />
                <TableRowSkeleton columns={3} />
              </TableBody>
            </Table>
          </Card>
        </div>
      ) : hasProducts || recentActivity.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Recent Products */}
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>Recent Products</CardTitle>
              <Link to="/products" className="text-label-sm text-primary-container hover:underline flex items-center gap-0.5">
                View all <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="p-0 flex-1">
              {recentProducts.length === 0 ? (
                <p className="p-4 text-body-sm text-muted italic">No active products yet.</p>
              ) : (
                <div className="divide-y divide-border-default">
                  {recentProducts.map((p) => (
                    <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-surface-canvas transition-colors">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ThumbFallback src={p.imageUrl} alt={p.name} />
                        <div className="min-w-0">
                          <p className="text-label-md font-semibold text-on-surface truncate">{p.name}</p>
                          <p className="text-label-sm text-muted truncate">{p.category}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-body-sm font-semibold text-on-surface tabular-nums">
                          {formatCurrency(p.sellingPrice)}
                        </p>
                        <Badge variant={p.stockStatus || 'out-of-stock'} size="sm" dot>
                          {p.quantity} left
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Low / Out of Stock Alerts */}
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>Needs Attention</CardTitle>
              <Link to="/low-stock" className="text-label-sm text-primary-container hover:underline flex items-center gap-0.5">
                View all <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="p-0 flex-1">
              {lowStockAlerts.length === 0 ? (
                <div className="p-5 text-center space-y-1">
                  <p className="text-body-sm font-medium text-primary-container">All stock levels are healthy</p>
                  <p className="text-label-sm text-muted">No active products are low or out of stock.</p>
                </div>
              ) : (
                <div className="divide-y divide-border-default">
                  {lowStockAlerts.map((p) => {
                    const isOut = p.stockStatus === 'out-of-stock';
                    return (
                      <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-surface-canvas transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isOut ? (
                            <XCircle className="w-4 h-4 text-error shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-label-md font-semibold text-on-surface truncate">{p.name}</p>
                            <p className="text-label-sm text-muted tabular-nums">
                              Alert at ≤ {p.lowStockThreshold} units
                            </p>
                          </div>
                        </div>
                        <Badge variant={p.stockStatus || 'out-of-stock'} size="sm" dot>
                          {STATUS_LABELS[p.stockStatus] || p.stockStatus}: {p.quantity}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent Stock Activity (Transaction Ledger) */}
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>Recent Stock Activity</CardTitle>
              <Link to="/transactions" className="text-label-sm text-primary-container hover:underline flex items-center gap-0.5">
                Full ledger <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="p-0 flex-1">
              {recentActivity.length === 0 ? (
                <p className="p-4 text-body-sm text-muted italic">No stock movements recorded yet.</p>
              ) : (
                <div className="divide-y divide-border-default">
                  {recentActivity.map((tx) => {
                    const meta = TX_LABELS[tx.transactionType] || { label: tx.transactionType, variant: 'neutral' };
                    const isPositive = tx.changeAmount > 0;
                    return (
                      <div key={tx.id} className="p-3.5 space-y-1 hover:bg-surface-canvas transition-colors">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-label-md font-semibold text-on-surface truncate">
                              {tx.product?.name || 'Unknown product'}
                            </span>
                            {tx.product?.isArchived && (
                              <Badge variant="secondary" size="sm">Archived</Badge>
                            )}
                          </div>
                          <span className={`text-body-sm font-semibold tabular-nums shrink-0 ${isPositive ? 'text-[#24583e]' : 'text-error'}`}>
                            {isPositive ? `+${tx.changeAmount}` : tx.changeAmount}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-label-sm text-muted">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <Badge variant={meta.variant} size="sm">{meta.label}</Badge>
                            <span className="truncate">{tx.reason || '—'}</span>
                          </span>
                          <span className="whitespace-nowrap tabular-nums">
                            {formatDateTime(tx.createdAt)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Compact Recent Unread Notifications Panel (max 5) */}
      {!isLoading && overview && (
        <Card className="overflow-hidden">
          <CardHeader>
            <div className="flex items-center gap-2 flex-wrap">
              <Bell className="w-4 h-4 text-primary-container" />
              <CardTitle>Recent Notifications</CardTitle>
              {unreadBadgeText && (
                <Badge variant="out-of-stock" size="sm" className="tabular-nums">
                  {unreadBadgeText} unread
                </Badge>
              )}
            </div>
            <Link
              to="/notifications"
              className="text-label-sm text-primary-container hover:underline flex items-center gap-0.5 whitespace-nowrap"
            >
              View all <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {unreadNotifications.length === 0 ? (
              <div className="p-5 flex items-center gap-3 text-body-sm text-muted">
                <CheckCircle2 className="w-4 h-4 text-primary-container shrink-0" />
                <span>You're all caught up — no unread stock notifications.</span>
              </div>
            ) : (
              <div className="divide-y divide-border-default">
                {unreadNotifications.map((n) => {
                  const meta = NOTIFICATION_TYPE_META[n.type] || {
                    label: n.type,
                    badgeVariant: 'neutral',
                    accentClass: 'text-on-surface-variant',
                  };
                  const productPath = getNotificationProductPath(n.productId);
                  const isBusy = markingNotifId === n.id;

                  return (
                    <div
                      key={n.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-surface-canvas transition-colors"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant={meta.badgeVariant} size="sm">
                            {meta.label}
                          </Badge>
                          <p className="text-body-sm font-semibold text-on-surface truncate">
                            {n.title}
                          </p>
                          <span className="text-label-sm text-muted whitespace-nowrap tabular-nums">
                            {formatRelativeTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-label-sm text-on-surface-variant truncate">
                          {n.message}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {productPath && (
                          <Link
                            to={productPath}
                            className="inline-flex items-center gap-1 text-label-sm font-medium text-on-surface-variant hover:text-primary-container whitespace-nowrap"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Product</span>
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => handleMarkNotificationRead(n.id)}
                          disabled={Boolean(markingNotifId)}
                          className="inline-flex items-center gap-1 text-label-sm font-medium text-primary-container hover:underline disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Mark read</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default DashboardPage;
