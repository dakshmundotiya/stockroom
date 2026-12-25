import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  BarChart3,
  Download,
  RotateCw,
  AlertCircle,
  TrendingUp,
  Award,
  Package,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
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
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import EmptyState from '../components/common/EmptyState';
import { CardSkeleton, TableRowSkeleton } from '../components/common/Skeleton';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import reportService from '../services/reportService';
import categoryService from '../services/categoryService';
import { PAYMENT_METHOD_LABELS } from '../services/saleService';

const TABS = [
  { id: 'sales', label: 'Sales', icon: TrendingUp },
  { id: 'best-sellers', label: 'Best Sellers', icon: Award },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'movements', label: 'Stock Movements', icon: ArrowLeftRight },
];

const GROUP_OPTIONS = [
  { value: 'day', label: 'By Day' },
  { value: 'week', label: 'By Week' },
  { value: 'month', label: 'By Month' },
];

const MOVEMENT_LABELS = {
  SALE: { label: 'Sale', variant: 'out-of-stock' },
  PURCHASE: { label: 'Purchase', variant: 'in-stock' },
  OPENING_BALANCE: { label: 'Opening', variant: 'primary' },
  STOCK_ADDED: { label: 'Added', variant: 'in-stock' },
  STOCK_REMOVED: { label: 'Removed', variant: 'out-of-stock' },
  MANUAL_ADJUSTMENT: { label: 'Set Qty', variant: 'low-stock' },
};

const MOVEMENT_FILTER_OPTIONS = [
  { value: 'all', label: 'All Types' },
  { value: 'SALE', label: 'Sale' },
  { value: 'PURCHASE', label: 'Purchase' },
  { value: 'STOCK_ADDED', label: 'Stock Added' },
  { value: 'STOCK_REMOVED', label: 'Stock Removed' },
  { value: 'MANUAL_ADJUSTMENT', label: 'Set Quantity' },
  { value: 'OPENING_BALANCE', label: 'Opening Balance' },
];

const STOCK_STATUS_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'in-stock', label: 'In Stock' },
  { value: 'low-stock', label: 'Low Stock' },
  { value: 'out-of-stock', label: 'Out of Stock' },
];

const INVENTORY_SORT_OPTIONS = [
  { value: 'name_asc', label: 'Name: A to Z' },
  { value: 'name_desc', label: 'Name: Z to A' },
  { value: 'quantity_asc', label: 'Qty: Low to High' },
  { value: 'quantity_desc', label: 'Qty: High to Low' },
  { value: 'value_desc', label: 'Price: High to Low' },
];

const toLocalDateInput = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

const RevenueTooltip = ({ active, payload, label, formatCurrency }) => {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  return (
    <div className="bg-surface-container-lowest border border-border-default rounded-lg p-3 shadow-md text-body-sm space-y-1 tabular-nums">
      <p className="font-semibold text-on-surface">{label}</p>
      <div className="flex justify-between gap-4">
        <span className="text-on-surface-variant">Gross Revenue</span>
        <span className="font-semibold text-primary-container">{formatCurrency(row?.revenue)}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-on-surface-variant">Sales</span>
        <span className="font-medium text-on-surface">{row?.salesCount ?? 0}</span>
      </div>
      <div className="flex justify-between gap-4">
        <span className="text-on-surface-variant">Units Sold</span>
        <span className="font-medium text-on-surface">{row?.unitsSold ?? 0}</span>
      </div>
    </div>
  );
};

const MovementTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface-container-lowest border border-border-default rounded-lg p-3 shadow-md text-body-sm space-y-1 tabular-nums">
      <p className="font-semibold text-on-surface">{label}</p>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex justify-between gap-4">
          <span className="text-on-surface-variant">{entry.name}</span>
          <span className="font-semibold text-on-surface">{entry.value} units</span>
        </div>
      ))}
    </div>
  );
};

export const ReportsPage = () => {
  const { addToast } = useToast();
  const { formatCurrency, formatCompactCurrency, formatNumber, currencyMeta } = useInventory();

  const [activeTab, setActiveTab] = useState('sales');
  const [exportingDataset, setExportingDataset] = useState('');

  // Shared timezone-aware date filters (default: last 30 days)
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toLocalDateInput(d);
  });
  const [endDate, setEndDate] = useState(() => toLocalDateInput(new Date()));

  // Tab 1: Sales
  const [groupBy, setGroupBy] = useState('day');
  const [salesReport, setSalesReport] = useState(null);

  // Tab 2: Best Sellers
  const [bestSortBy, setBestSortBy] = useState('quantity');
  const [bestReport, setBestReport] = useState(null);

  // Tab 3: Inventory
  const [categories, setCategories] = useState([]);
  const [invSearchInput, setInvSearchInput] = useState('');
  const [invSearch, setInvSearch] = useState('');
  const [invCategory, setInvCategory] = useState('all');
  const [invStatus, setInvStatus] = useState('all');
  const [invSort, setInvSort] = useState('name_asc');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [invPage, setInvPage] = useState(1);
  const [invReport, setInvReport] = useState(null);
  const [invPagination, setInvPagination] = useState({ total: 0, page: 1, limit: 15, totalPages: 1, hasNextPage: false, hasPrevPage: false });
  const invDebounceRef = useRef(null);

  // Tab 4: Stock Movements
  const [movType, setMovType] = useState('all');
  const [movSearchInput, setMovSearchInput] = useState('');
  const [movSearch, setMovSearch] = useState('');
  const [movPage, setMovPage] = useState(1);
  const [movReport, setMovReport] = useState(null);
  const [movPagination, setMovPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false });
  const movDebounceRef = useRef(null);

  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  const dateRangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  // Load categories once for inventory filter dropdown
  useEffect(() => {
    categoryService
      .getCategories()
      .then((res) => {
        if (Array.isArray(res?.data)) setCategories(res.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => () => {
    if (invDebounceRef.current) clearTimeout(invDebounceRef.current);
    if (movDebounceRef.current) clearTimeout(movDebounceRef.current);
  }, []);

  const applyPreset = (preset) => {
    const today = new Date();
    const end = toLocalDateInput(today);
    if (preset === 'today') {
      setStartDate(end);
      setEndDate(end);
    } else if (preset === '7d') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      setStartDate(toLocalDateInput(d));
      setEndDate(end);
    } else if (preset === '30d') {
      const d = new Date();
      d.setDate(d.getDate() - 29);
      setStartDate(toLocalDateInput(d));
      setEndDate(end);
    } else if (preset === 'month') {
      const d = new Date(today.getFullYear(), today.getMonth(), 1);
      setStartDate(toLocalDateInput(d));
      setEndDate(end);
    } else if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
    setMovPage(1);
  };

  const loadActiveTab = useCallback(async () => {
    if (activeTab !== 'inventory' && dateRangeInvalid) {
      setFetchError('Start date cannot be later than end date.');
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      setFetchError('');

      if (activeTab === 'sales') {
        const res = await reportService.getSalesReport({ startDate, endDate, groupBy });
        setSalesReport(res?.data || null);
      } else if (activeTab === 'best-sellers') {
        const res = await reportService.getBestSellersReport({
          startDate,
          endDate,
          sortBy: bestSortBy,
          limit: 20,
        });
        setBestReport(res?.data || null);
      } else if (activeTab === 'inventory') {
        const res = await reportService.getInventoryReport({
          search: invSearch,
          category: invCategory,
          status: invStatus,
          sort: invSort,
          includeArchived: includeArchived ? 'true' : 'false',
          page: invPage,
          limit: 15,
        });
        setInvReport(res?.data || null);
        if (res?.pagination) setInvPagination(res.pagination);
      } else if (activeTab === 'movements') {
        const res = await reportService.getStockMovementsReport({
          startDate,
          endDate,
          type: movType,
          search: movSearch,
          page: movPage,
          limit: 20,
        });
        setMovReport(res?.data || null);
        if (res?.pagination) setMovPagination(res.pagination);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load report data.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Report Error', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [
    activeTab,
    startDate,
    endDate,
    dateRangeInvalid,
    groupBy,
    bestSortBy,
    invSearch,
    invCategory,
    invStatus,
    invSort,
    includeArchived,
    invPage,
    movType,
    movSearch,
    movPage,
    addToast,
  ]);

  useEffect(() => {
    loadActiveTab();
  }, [loadActiveTab]);

  const handleExport = async (dataset) => {
    if (exportingDataset) return;
    if ((dataset === 'sales' || dataset === 'transactions') && dateRangeInvalid) {
      addToast({ type: 'error', title: 'Invalid Date Range', message: 'Start date cannot be later than end date.' });
      return;
    }

    try {
      setExportingDataset(dataset);
      let params = {};
      if (dataset === 'sales') {
        params = { startDate, endDate };
      } else if (dataset === 'products' || dataset === 'inventory') {
        params = {
          search: invSearch,
          category: invCategory,
          status: invStatus,
          sort: invSort,
          includeArchived: includeArchived ? 'true' : 'false',
        };
      } else if (dataset === 'transactions') {
        params = {
          startDate,
          endDate,
          type: movType,
          search: movSearch,
        };
      }

      const filename = await reportService.downloadCsv(dataset, params);
      addToast({
        type: 'success',
        title: 'Export Downloaded',
        message: `Saved ${filename}`,
      });
    } catch (err) {
      const msg = err.message || err.response?.data?.message || 'Failed to export CSV.';
      addToast({ type: 'error', title: 'Export Failed', message: msg });
    } finally {
      setExportingDataset('');
    }
  };

  const categoryOptions = [
    { value: 'all', label: 'All Categories' },
    ...categories.map((c) => ({ value: c.name, label: c.name })),
  ];

  const showsDateBar = activeTab !== 'inventory';

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-primary-container" />
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Reports & Export
            </h1>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Live MongoDB analytics, historical sales snapshots, and spreadsheet-safe CSV exports.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          iconLeft={RotateCw}
          onClick={loadActiveTab}
          disabled={isLoading}
        >
          Refresh
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-border-default overflow-x-auto">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setFetchError('');
              }}
              className={`
                flex items-center gap-1.5 px-3.5 py-2.5 text-body-sm font-medium whitespace-nowrap border-b-2 transition-colors
                ${active
                  ? 'border-primary-container text-primary-container'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }
              `}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Shared Date Controls (for time-based tabs) */}
      {showsDateBar && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-label-sm font-medium text-muted mr-1">Quick Range:</span>
            {[
              ['today', 'Today'],
              ['7d', 'Last 7 Days'],
              ['30d', 'Last 30 Days'],
              ['month', 'This Month'],
              ['all', 'All Time'],
            ].map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant="outline"
                onClick={() => applyPreset(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <Input
              label="From Date (Inclusive)"
              type="date"
              size="sm"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setMovPage(1);
              }}
            />
            <Input
              label="To Date (Full Day)"
              type="date"
              size="sm"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setMovPage(1);
              }}
            />
            {activeTab === 'sales' && (
              <Select
                label="Group Revenue"
                size="sm"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value)}
                options={GROUP_OPTIONS}
              />
            )}
            {activeTab === 'best-sellers' && (
              <Select
                label="Rank By"
                size="sm"
                value={bestSortBy}
                onChange={(e) => setBestSortBy(e.target.value)}
                options={[
                  { value: 'quantity', label: 'Quantity Sold' },
                  { value: 'revenue', label: 'Gross Revenue' },
                ]}
              />
            )}
            <div className="flex items-end justify-end">
              {activeTab === 'sales' && (
                <Button
                  size="sm"
                  variant="primary"
                  iconLeft={Download}
                  isLoading={exportingDataset === 'sales'}
                  disabled={Boolean(exportingDataset) || dateRangeInvalid}
                  onClick={() => handleExport('sales')}
                >
                  Export Sales CSV
                </Button>
              )}
              {activeTab === 'movements' && (
                <Button
                  size="sm"
                  variant="primary"
                  iconLeft={Download}
                  isLoading={exportingDataset === 'transactions'}
                  disabled={Boolean(exportingDataset) || dateRangeInvalid}
                  onClick={() => handleExport('transactions')}
                >
                  Export Transactions CSV
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Error State */}
      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error"
        >
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          {!dateRangeInvalid && (
            <Button variant="outline" size="sm" onClick={loadActiveTab}>
              Retry
            </Button>
          )}
        </div>
      )}

      {/* TAB 1: SALES REPORT */}
      {activeTab === 'sales' && (
        isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
          </div>
        ) : salesReport ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="p-4">
                <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                  Gross Sales Revenue
                </span>
                <p className="text-headline-xl font-semibold text-primary-container tabular-nums mt-2">
                  {formatCurrency(salesReport.summary.grossRevenue)}
                </p>
                <span className="text-label-sm text-muted">Sales revenue — not profit</span>
              </Card>
              <Card className="p-4">
                <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                  Number of Sales
                </span>
                <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
                  {formatNumber(salesReport.summary.salesCount)}
                </p>
                <span className="text-label-sm text-muted">Avg {formatCurrency(salesReport.summary.averageOrderValue)} / sale</span>
              </Card>
              <Card className="p-4">
                <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                  Units Sold
                </span>
                <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
                  {formatNumber(salesReport.summary.unitsSold)}
                </p>
                <span className="text-label-sm text-muted">Completed paid orders</span>
              </Card>
              <Card className="p-4">
                <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
                  Total Discounts
                </span>
                <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
                  {formatCurrency(salesReport.summary.totalDiscount)}
                </p>
                <span className="text-label-sm text-muted">Subtotal {formatCurrency(salesReport.summary.subtotal)}</span>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <div>
                    <CardTitle>Revenue Over Time ({currencyMeta.label})</CardTitle>
                    <p className="text-body-sm text-muted mt-0.5">
                      Grouped by {groupBy} in your local timezone ({salesReport.timezone})
                    </p>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  {salesReport.timeSeries.length === 0 ? (
                    <EmptyState
                      title="No sales in selected range"
                      description="Complete a sale in POS or widen your date filter."
                    />
                  ) : (
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={salesReport.timeSeries} margin={{ top: 8, right: 12, left: 0, bottom: 12 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e9e9e7" vertical={false} />
                          <XAxis dataKey="period" tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={{ stroke: '#e9e9e7' }} />
                          <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={formatCompactCurrency} />
                          <Tooltip content={<RevenueTooltip formatCurrency={formatCurrency} />} />
                          <Bar dataKey="revenue" name="Gross Revenue" fill="#24583e" radius={[4, 4, 0, 0]} maxBarSize={42} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Payment Methods</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y divide-border-default">
                    {salesReport.paymentBreakdown.map((pm) => (
                      <div key={pm.paymentMethod} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-body-sm font-medium text-on-surface">
                            {PAYMENT_METHOD_LABELS[pm.paymentMethod] || pm.paymentMethod}
                          </p>
                          <p className="text-label-sm text-muted tabular-nums">
                            {pm.salesCount} {pm.salesCount === 1 ? 'sale' : 'sales'} • {pm.sharePct}%
                          </p>
                        </div>
                        <span className="text-body-sm font-semibold text-primary-container tabular-nums">
                          {formatCurrency(pm.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null
      )}

      {/* TAB 2: BEST SELLERS */}
      {activeTab === 'best-sellers' && (
        isLoading ? (
          <Table>
            <TableBody>
              {Array.from({ length: 5 }).map((_, i) => <TableRowSkeleton key={i} columns={6} />)}
            </TableBody>
          </Table>
        ) : !bestReport || bestReport.items.length === 0 ? (
          <EmptyState
            icon={Award}
            title="No product sales in selected range"
            description="Completed sales will rank here using preserved historical item snapshots."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3">Rank</TableHead>
                <TableHead className="px-2.5">Product (Snapshot)</TableHead>
                <TableHead className="px-2.5">Category</TableHead>
                <TableHead align="right" className="px-2.5">Units Sold</TableHead>
                <TableHead align="right" className="px-2.5">Orders</TableHead>
                <TableHead align="right" className="px-3">Gross Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bestReport.items.map((item) => (
                <TableRow key={item.productId}>
                  <TableCell className="px-3 font-semibold text-muted tabular-nums">#{item.rank}</TableCell>
                  <TableCell className="px-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-on-surface">{item.name}</span>
                      {item.isArchived && <Badge variant="secondary" size="sm">Archived</Badge>}
                      {item.productDeleted && <Badge variant="secondary" size="sm">Removed</Badge>}
                    </div>
                    {item.sku && (
                      <span className="font-mono text-label-sm text-muted block">{item.sku}</span>
                    )}
                  </TableCell>
                  <TableCell className="px-2.5">
                    <Badge variant="neutral" size="sm">{item.category || 'Uncategorized'}</Badge>
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 font-semibold text-on-surface">
                    {formatNumber(item.unitsSold)}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 text-on-surface-variant">
                    {formatNumber(item.ordersCount)}
                  </TableCell>
                  <TableCell align="right" tabular className="px-3">
                    <span className="font-semibold text-primary-container">{formatCurrency(item.revenue)}</span>
                    <span className="text-label-sm text-muted block">{item.revenueSharePct}%</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      )}

      {/* TAB 3: INVENTORY & VALUATION */}
      {activeTab === 'inventory' && (
        <div className="space-y-5">
          <Card className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div className="lg:col-span-2 relative">
                <Input
                  label="Search Products"
                  iconLeft={Search}
                  size="sm"
                  placeholder="Name, SKU, or category…"
                  value={invSearchInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInvSearchInput(val);
                    if (invDebounceRef.current) clearTimeout(invDebounceRef.current);
                    invDebounceRef.current = setTimeout(() => {
                      setInvSearch(val.trim());
                      setInvPage(1);
                    }, 300);
                  }}
                />
                {invSearchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setInvSearchInput('');
                      setInvSearch('');
                      setInvPage(1);
                    }}
                    className="absolute right-2.5 bottom-2 text-muted hover:text-on-surface"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <Select
                label="Category"
                size="sm"
                value={invCategory}
                onChange={(e) => { setInvCategory(e.target.value); setInvPage(1); }}
                options={categoryOptions}
              />
              <Select
                label="Stock Status"
                size="sm"
                value={invStatus}
                onChange={(e) => { setInvStatus(e.target.value); setInvPage(1); }}
                options={STOCK_STATUS_OPTIONS}
              />
              <Select
                label="Sort"
                size="sm"
                value={invSort}
                onChange={(e) => { setInvSort(e.target.value); setInvPage(1); }}
                options={INVENTORY_SORT_OPTIONS}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border-default">
              <label className="inline-flex items-center gap-2 text-body-sm text-on-surface-variant cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => { setIncludeArchived(e.target.checked); setInvPage(1); }}
                  className="rounded border-border-default text-primary-container focus:ring-primary-container"
                />
                Include archived products in table & CSV (kept separate from active valuation)
              </label>

              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="outline"
                  iconLeft={Download}
                  isLoading={exportingDataset === 'products'}
                  disabled={Boolean(exportingDataset)}
                  onClick={() => handleExport('products')}
                >
                  Export Products CSV
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  iconLeft={Download}
                  isLoading={exportingDataset === 'inventory'}
                  disabled={Boolean(exportingDataset)}
                  onClick={() => handleExport('inventory')}
                >
                  Export Inventory CSV
                </Button>
              </div>
            </div>
          </Card>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
            </div>
          ) : invReport ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Active Cost Value</span>
                  <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
                    {formatCurrency(invReport.activeSummary.inventoryCostValue)}
                  </p>
                  <span className="text-label-sm text-muted">
                    {formatNumber(invReport.activeSummary.totalProducts)} active products • {formatNumber(invReport.activeSummary.totalStockUnits)} units
                  </span>
                </Card>
                <Card className="p-4">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Active Selling Value</span>
                  <p className="text-headline-xl font-semibold text-primary-container tabular-nums mt-2">
                    {formatCurrency(invReport.activeSummary.estimatedSellingValue)}
                  </p>
                  <span className="text-label-sm text-muted">Excludes archived items</span>
                </Card>
                <Card className="p-4">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Unrealized Margin</span>
                  <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
                    {formatCurrency(invReport.activeSummary.potentialGrossMargin)}
                  </p>
                  <span className="text-label-sm text-muted">
                    {invReport.activeSummary.potentialGrossMarginPercent}% potential — not realized profit
                  </span>
                </Card>
                <Card className="p-4 bg-surface-canvas">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Archived (Separate)</span>
                  <p className="text-headline-xl font-semibold text-on-surface-variant tabular-nums mt-2">
                    {formatNumber(invReport.archivedSummary.archivedProductCount)}
                  </p>
                  <span className="text-label-sm text-muted">
                    {formatNumber(invReport.archivedSummary.archivedStockUnits)} units • {formatCurrency(invReport.archivedSummary.archivedCostValue)} cost
                  </span>
                </Card>
              </div>

              {invReport.items.length === 0 ? (
                <EmptyState
                  icon={Package}
                  title="No matching inventory items"
                  description="Adjust your search or stock-status filter."
                />
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow density="compact">
                        <TableHead className="px-3">Product</TableHead>
                        <TableHead className="px-2.5">Category</TableHead>
                        <TableHead align="right" className="px-2">Qty</TableHead>
                        <TableHead className="px-2.5">Status</TableHead>
                        <TableHead align="right" className="px-2.5">Cost Value</TableHead>
                        <TableHead align="right" className="px-3">Est. Selling</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invReport.items.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="px-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-on-surface">{item.name}</span>
                              {item.isArchived && <Badge variant="secondary" size="sm">Archived</Badge>}
                            </div>
                            {item.sku && <span className="font-mono text-label-sm text-muted block">{item.sku}</span>}
                          </TableCell>
                          <TableCell className="px-2.5">
                            <Badge variant="neutral" size="sm">{item.category}</Badge>
                          </TableCell>
                          <TableCell align="right" tabular className="px-2 font-medium">{item.quantity}</TableCell>
                          <TableCell className="px-2.5">
                            <Badge variant={item.stockStatus} size="sm" dot>
                              {item.stockStatus === 'in-stock' ? 'In Stock' : item.stockStatus === 'low-stock' ? 'Low' : 'Out'}
                            </Badge>
                          </TableCell>
                          <TableCell align="right" tabular className="px-2.5">{formatCurrency(item.inventoryCostValue)}</TableCell>
                          <TableCell align="right" tabular className="px-3 font-semibold text-primary-container">
                            {formatCurrency(item.estimatedSellingValue)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  <Card className="p-3 flex items-center justify-between gap-3">
                    <span className="text-body-sm text-on-surface-variant tabular-nums">
                      Page <strong className="text-on-surface">{invPagination.page}</strong> of{' '}
                      <strong className="text-on-surface">{invPagination.totalPages}</strong> ({invPagination.total} items)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="outline" iconLeft={ChevronLeft} disabled={!invPagination.hasPrevPage || isLoading} onClick={() => setInvPage((p) => Math.max(1, p - 1))}>
                        Prev
                      </Button>
                      <Button size="sm" variant="outline" iconRight={ChevronRight} disabled={!invPagination.hasNextPage || isLoading} onClick={() => setInvPage((p) => p + 1)}>
                        Next
                      </Button>
                    </div>
                  </Card>
                </>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* TAB 4: STOCK MOVEMENTS */}
      {activeTab === 'movements' && (
        <div className="space-y-5">
          <Card className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="sm:col-span-2 relative">
                <Input
                  label="Search Invoice / Reason / Note"
                  iconLeft={Search}
                  size="sm"
                  placeholder="INV-..., Damaged, Purchase…"
                  value={movSearchInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMovSearchInput(val);
                    if (movDebounceRef.current) clearTimeout(movDebounceRef.current);
                    movDebounceRef.current = setTimeout(() => {
                      setMovSearch(val.trim());
                      setMovPage(1);
                    }, 300);
                  }}
                />
              </div>
              <Select
                label="Movement Type"
                size="sm"
                value={movType}
                onChange={(e) => { setMovType(e.target.value); setMovPage(1); }}
                options={MOVEMENT_FILTER_OPTIONS}
              />
            </div>
          </Card>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => <CardSkeleton key={i} />)}
            </div>
          ) : movReport ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Card className="p-4">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Total Events</span>
                  <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
                    {formatNumber(movReport.totals.transactionCount)}
                  </p>
                </Card>
                <Card className="p-4">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Units Added</span>
                  <p className="text-headline-xl font-semibold text-primary-container tabular-nums mt-2">
                    +{formatNumber(movReport.totals.totalUnitsAdded)}
                  </p>
                </Card>
                <Card className="p-4">
                  <span className="text-label-sm uppercase tracking-wider text-muted font-medium">Units Removed / Sold</span>
                  <p className="text-headline-xl font-semibold text-error tabular-nums mt-2">
                    -{formatNumber(movReport.totals.totalUnitsRemoved)}
                  </p>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Movements by Type</CardTitle>
                </CardHeader>
                <CardContent className="p-4">
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={movReport.byType.map((r) => ({
                          name: MOVEMENT_LABELS[r.transactionType]?.label || r.transactionType,
                          unitsAdded: r.unitsAdded,
                          unitsRemoved: r.unitsRemoved,
                        }))}
                        margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e9e9e7" vertical={false} />
                        <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={{ stroke: '#e9e9e7' }} />
                        <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} />
                        <Tooltip content={<MovementTooltip />} />
                        <Bar dataKey="unitsAdded" name="Units Added" fill="#24583e" radius={[4, 4, 0, 0]} maxBarSize={32} />
                        <Bar dataKey="unitsRemoved" name="Units Removed" fill="#d33b27" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              {movReport.items.length === 0 ? (
                <EmptyState
                  icon={ArrowLeftRight}
                  title="No stock movements found"
                  description="No ledger entries match your date range or filters."
                />
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow density="compact">
                        <TableHead className="px-2.5">Date</TableHead>
                        <TableHead className="px-2.5">Product</TableHead>
                        <TableHead className="px-2.5">Type</TableHead>
                        <TableHead align="right" className="px-2">Prev</TableHead>
                        <TableHead align="right" className="px-2">Change</TableHead>
                        <TableHead align="right" className="px-2">New</TableHead>
                        <TableHead className="px-2.5">Reference</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {movReport.items.map((tx) => {
                        const meta = MOVEMENT_LABELS[tx.transactionType] || { label: tx.transactionType, variant: 'neutral' };
                        return (
                          <TableRow key={tx.id}>
                            <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                              {formatDateTime(tx.createdAt)}
                            </TableCell>
                            <TableCell className="px-2.5">
                              <span className="font-medium text-on-surface">{tx.productName}</span>
                              {tx.productIsArchived && <Badge variant="secondary" size="sm" className="ml-1.5">Archived</Badge>}
                            </TableCell>
                            <TableCell className="px-2.5 whitespace-nowrap">
                              <Badge variant={meta.variant} size="sm" dot={meta.variant !== 'primary'}>
                                {meta.label}
                              </Badge>
                            </TableCell>
                            <TableCell align="right" tabular className="px-2 text-muted">{tx.previousQuantity}</TableCell>
                            <TableCell align="right" tabular className={`px-2 font-semibold ${tx.changeAmount > 0 ? 'text-primary-container' : 'text-error'}`}>
                              {tx.changeAmount > 0 ? `+${tx.changeAmount}` : tx.changeAmount}
                            </TableCell>
                            <TableCell align="right" tabular className="px-2 font-semibold">{tx.newQuantity}</TableCell>
                            <TableCell className="px-2.5 text-body-sm text-on-surface-variant">
                              {tx.invoiceNumber ? (
                                <span className="font-mono text-primary-container">{tx.invoiceNumber}</span>
                              ) : tx.purchaseNumber ? (
                                <span className="font-mono text-primary-container">{tx.purchaseNumber}</span>
                              ) : (
                                tx.reason || '—'
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>

                  <Card className="p-3 flex items-center justify-between gap-3">
                    <span className="text-body-sm text-on-surface-variant tabular-nums">
                      Page <strong className="text-on-surface">{movPagination.page}</strong> of{' '}
                      <strong className="text-on-surface">{movPagination.totalPages}</strong> ({movPagination.total} events)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="outline" iconLeft={ChevronLeft} disabled={!movPagination.hasPrevPage || isLoading} onClick={() => setMovPage((p) => Math.max(1, p - 1))}>
                        Prev
                      </Button>
                      <Button size="sm" variant="outline" iconRight={ChevronRight} disabled={!movPagination.hasNextPage || isLoading} onClick={() => setMovPage((p) => p + 1)}>
                        Next
                      </Button>
                    </div>
                  </Card>
                </>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default ReportsPage;
