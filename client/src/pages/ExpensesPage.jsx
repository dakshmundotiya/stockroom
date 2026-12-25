import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Wallet,
  Plus,
  Search,
  RotateCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Edit3,
  Archive,
  RotateCcw,
  Calendar,
  Tag,
  AlertTriangle,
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
import ExpenseFormModal from '../components/expenses/ExpenseFormModal';
import ExpenseDetailDrawer from '../components/expenses/ExpenseDetailDrawer';
import { useToast } from '../context/ToastContext';
import { formatCurrency as formatMoney } from '../utils/currency';
import expenseService, {
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_PAYMENT_LABELS,
} from '../services/expenseService';

const SORT_OPTIONS = [
  { value: 'expenseDate_desc', label: 'Date: Newest First' },
  { value: 'expenseDate_asc', label: 'Date: Oldest First' },
  { value: 'amount_desc', label: 'Amount: High to Low' },
  { value: 'amount_asc', label: 'Amount: Low to High' },
  { value: 'title_asc', label: 'Title: A to Z' },
];

const PAYMENT_FILTER_OPTIONS = [
  { value: 'all', label: 'All Payments' },
  ...EXPENSE_PAYMENT_METHODS,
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

const renderCurrencyGroups = (groups = [], fallbackCurrency = 'INR') => {
  if (!Array.isArray(groups) || groups.length === 0) {
    return formatMoney(0, fallbackCurrency);
  }
  return groups.map((g) => formatMoney(g.total, g.currency)).join(' • ');
};

export const ExpensesPage = () => {
  const { addToast } = useToast();

  const [expenses, setExpenses] = useState([]);
  const [periodTotals, setPeriodTotals] = useState([]);
  const [summary, setSummary] = useState(null);
  const [categoriesList, setCategoriesList] = useState(DEFAULT_EXPENSE_CATEGORIES);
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
  const [viewMode, setViewMode] = useState('active');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sort, setSort] = useState('expenseDate_desc');
  const [page, setPage] = useState(1);
  const debounceRef = useRef(null);

  // Modals / Drawers
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [isArchiving, setIsArchiving] = useState(false);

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

  const loadCategories = useCallback(async () => {
    try {
      const res = await expenseService.getCategories();
      if (Array.isArray(res?.data?.categories)) {
        setCategoriesList(res.data.categories);
      }
    } catch {
      // Keep defaults on transient failure
    }
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      setIsSummaryLoading(true);
      const res = await expenseService.getSummary();
      setSummary(res?.data || null);
    } catch {
      // Keep UI usable
    } finally {
      setIsSummaryLoading(false);
    }
  }, []);

  const loadExpenses = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await expenseService.getExpenses({
        search: debouncedSearch,
        category: categoryFilter,
        paymentMethod: paymentFilter,
        archivedOnly: viewMode === 'archived' ? 'true' : 'false',
        startDate,
        endDate,
        sort,
        page,
        limit: 20,
      });
      setExpenses(Array.isArray(res?.data) ? res.data : []);
      setPeriodTotals(Array.isArray(res?.periodTotalsByCurrency) ? res.periodTotalsByCurrency : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load expenses.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Error Loading Expenses', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, categoryFilter, paymentFilter, viewMode, startDate, endDate, sort, page, addToast]);

  useEffect(() => {
    loadCategories();
    loadSummary();
  }, [loadCategories, loadSummary]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const refreshAll = useCallback(() => {
    loadExpenses();
    loadSummary();
    loadCategories();
  }, [loadExpenses, loadSummary, loadCategories]);

  const handleConfirmArchive = async () => {
    if (!archiveTarget || isArchiving) return;
    try {
      setIsArchiving(true);
      const res = await expenseService.archiveExpense(archiveTarget.id);
      addToast({
        type: 'success',
        title: 'Expense Archived',
        message: res?.message || `"${archiveTarget.title}" archived.`,
      });
      setArchiveTarget(null);
      setSelectedExpense(null);
      refreshAll();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Archive Failed',
        message: err.response?.data?.message || err.message || 'Could not archive expense.',
      });
    } finally {
      setIsArchiving(false);
    }
  };

  const handleRestore = async (expense) => {
    try {
      const res = await expenseService.restoreExpense(expense.id);
      addToast({
        type: 'success',
        title: 'Expense Restored',
        message: res?.message || `"${expense.title}" restored.`,
      });
      setSelectedExpense(null);
      refreshAll();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Restore Failed',
        message: err.response?.data?.message || err.message || 'Could not restore expense.',
      });
    }
  };

  const categoryFilterOptions = [
    { value: 'all', label: 'All Categories' },
    ...categoriesList.map((c) => ({ value: c, label: c })),
  ];

  const hasActiveFilters = Boolean(
    debouncedSearch || categoryFilter !== 'all' || paymentFilter !== 'all' || startDate || endDate
  );

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setCategoryFilter('all');
    setPaymentFilter('all');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
            Operating Expenses
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Track rent, salaries, utilities, and daily costs separately from inventory purchases and COGS.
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
            iconLeft={Plus}
            className="whitespace-nowrap shrink-0"
            onClick={() => {
              setEditingExpense(null);
              setIsFormOpen(true);
            }}
          >
            Record Expense
          </Button>
        </div>
      </div>

      {/* Mixed-Currency Notice */}
      {summary?.hasMixedCurrencies && (
        <div className="p-3 rounded-lg bg-[#fdf4e7] border border-[#f9e2b8] flex items-start gap-2 text-[#8a5200] text-body-sm">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Expenses exist in multiple currencies. Totals are shown strictly separated by currency snapshot — INR and USD are never summed together.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      {isSummaryLoading && !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">Today's Expenses</span>
              <Calendar className="w-4 h-4 text-primary-container" />
            </div>
            <p className="text-headline-md font-semibold text-on-surface tabular-nums mt-2">
              {renderCurrencyGroups(summary.todayByCurrency, summary.storeCurrency)}
            </p>
            <p className="text-label-sm text-muted mt-0.5">Active records only</p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">This Month</span>
              <Wallet className="w-4 h-4 text-error" />
            </div>
            <p className="text-headline-md font-semibold text-on-surface tabular-nums mt-2">
              {renderCurrencyGroups(summary.monthByCurrency, summary.storeCurrency)}
            </p>
            <p className="text-label-sm text-muted mt-0.5 tabular-nums">
              {summary.monthCount} {summary.monthCount === 1 ? 'entry' : 'entries'} • excl. purchases
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">Top Category</span>
              <Tag className="w-4 h-4 text-on-surface-variant" />
            </div>
            <p className="text-body-lg font-semibold text-on-surface truncate mt-2">
              {summary.topCategory ? summary.topCategory.category : '—'}
            </p>
            <p className="text-label-sm text-muted mt-0.5 tabular-nums">
              {summary.topCategory
                ? `${formatMoney(summary.topCategory.total, summary.topCategory.currency)} this month`
                : 'No expenses this month'}
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-muted">
              <span className="text-label-sm uppercase tracking-wider font-medium">Archived</span>
              <Archive className="w-4 h-4 text-muted" />
            </div>
            <p className="text-headline-md font-semibold text-on-surface-variant tabular-nums mt-2">
              {summary.archivedCount}
            </p>
            <p className="text-label-sm text-muted mt-0.5">Audit trail preserved</p>
          </Card>
        </div>
      ) : null}

      {/* Filter Bar */}
      <Card className="p-3.5 space-y-3">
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

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 md:max-w-3xl">
            <div className="flex-1 relative min-w-0">
              <Input
                placeholder="Search title, category, or ref #…"
                iconLeft={Search}
                value={searchInput}
                onChange={handleSearchChange}
                aria-label="Search expenses"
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
                  aria-label="Clear expense search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="w-full sm:w-44 shrink-0">
              <Select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                options={categoryFilterOptions}
                aria-label="Filter by category"
              />
            </div>
            <div className="w-full sm:w-40 shrink-0">
              <Select
                value={paymentFilter}
                onChange={(e) => {
                  setPaymentFilter(e.target.value);
                  setPage(1);
                }}
                options={PAYMENT_FILTER_OPTIONS}
                aria-label="Filter by payment method"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-border-default">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <Input
                type="date"
                size="sm"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter start date"
              />
            </div>
            <span className="text-label-sm text-muted">to</span>
            <div className="w-40">
              <Input
                type="date"
                size="sm"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter end date"
              />
            </div>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" iconLeft={X} onClick={handleClearFilters}>
                Clear
              </Button>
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
              aria-label="Sort expenses"
            />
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
          <Button variant="outline" size="sm" onClick={loadExpenses}>
            Retry
          </Button>
        </div>
      )}

      {/* Expenses Table */}
      {isLoading ? (
        <Table>
          <TableBody>
            {Array.from({ length: 6 }).map((_, i) => <TableRowSkeleton key={i} columns={7} />)}
          </TableBody>
        </Table>
      ) : expenses.length === 0 && !fetchError ? (
        <EmptyState
          icon={Wallet}
          title={
            hasActiveFilters
              ? 'No matching expenses'
              : viewMode === 'archived'
              ? 'No archived expenses'
              : 'No operating expenses recorded yet'
          }
          description={
            hasActiveFilters
              ? 'Try changing your search or date range filters.'
              : viewMode === 'archived'
              ? 'Archived expenses remain here with full audit history intact.'
              : 'Record rent, salaries, electricity, packaging, and other operating costs to track Net Operating Profit (before tax).'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" iconLeft={X} onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : viewMode === 'active' ? (
              <Button
                variant="primary"
                size="sm"
                iconLeft={Plus}
                onClick={() => {
                  setEditingExpense(null);
                  setIsFormOpen(true);
                }}
              >
                Record Expense
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3">Title</TableHead>
                <TableHead className="px-2.5">Category</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Date</TableHead>
                <TableHead className="px-2.5 whitespace-nowrap">Payment</TableHead>
                <TableHead align="right" className="px-2.5">Amount</TableHead>
                <TableHead className="px-2">Status</TableHead>
                <TableHead align="right" className="px-3">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((exp) => (
                <TableRow
                  key={exp.id}
                  clickable
                  onClick={() => setSelectedExpense(exp)}
                >
                  <TableCell className="px-3">
                    <div className="min-w-0 max-w-[220px]">
                      <span className="text-body-sm font-medium text-on-surface block truncate">
                        {exp.title}
                      </span>
                      {(exp.referenceNumber || (exp.editHistory && exp.editHistory.length > 0)) && (
                        <span className="text-label-sm text-muted block truncate">
                          {exp.referenceNumber ? `Ref: ${exp.referenceNumber}` : ''}
                          {exp.referenceNumber && exp.editHistory?.length > 0 ? ' • ' : ''}
                          {exp.editHistory?.length > 0 ? `${exp.editHistory.length} edit${exp.editHistory.length === 1 ? '' : 's'}` : ''}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="px-2.5 whitespace-nowrap">
                    <Badge variant="neutral" size="sm">
                      {exp.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                    {formatDate(exp.expenseDate)}
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap">
                    {EXPENSE_PAYMENT_LABELS[exp.paymentMethod] || exp.paymentMethod}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 font-semibold text-on-surface whitespace-nowrap">
                    {formatMoney(exp.amount, exp.currency || 'INR')}
                  </TableCell>
                  <TableCell className="px-2 whitespace-nowrap">
                    <Badge variant={exp.isArchived ? 'neutral' : 'in-stock'} size="sm" dot>
                      {exp.isArchived ? 'Archived' : 'Active'}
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
                        onClick={() => setSelectedExpense(exp)}
                        title="View details & audit history"
                      />
                      {exp.isArchived ? (
                        <Button
                          size="sm"
                          variant="outline"
                          iconLeft={RotateCcw}
                          onClick={() => handleRestore(exp)}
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
                              setEditingExpense(exp);
                              setIsFormOpen(true);
                            }}
                            title="Edit expense"
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            iconLeft={Archive}
                            className="text-error hover:bg-error-container/30"
                            onClick={() => setArchiveTarget(exp)}
                            title="Archive expense"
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
              <div className="text-body-sm text-on-surface-variant tabular-nums">
                Showing <strong className="text-on-surface">{pagination.total}</strong>{' '}
                {pagination.total === 1 ? 'expense' : 'expenses'}
                {periodTotals.length > 0 && (
                  <>
                    {' '}• Total:{' '}
                    <strong className="text-on-surface">
                      {renderCurrencyGroups(periodTotals, summary?.storeCurrency || 'INR')}
                    </strong>
                  </>
                )}
              </div>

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
                <span className="text-label-sm text-muted px-2 tabular-nums">
                  {pagination.page} / {pagination.totalPages}
                </span>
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
      <ExpenseFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingExpense(null);
        }}
        expense={editingExpense}
        categoryOptionsList={categoriesList}
        onSaved={() => {
          setSelectedExpense(null);
          refreshAll();
        }}
      />

      {/* Detail & Append-Only Audit History Drawer */}
      <ExpenseDetailDrawer
        expense={selectedExpense}
        isOpen={Boolean(selectedExpense)}
        onClose={() => setSelectedExpense(null)}
        onEdit={(exp) => {
          setEditingExpense(exp);
          setIsFormOpen(true);
        }}
        onArchive={(exp) => setArchiveTarget(exp)}
        onRestore={handleRestore}
      />

      {/* Archive Confirmation Modal */}
      <Modal
        isOpen={Boolean(archiveTarget)}
        onClose={() => !isArchiving && setArchiveTarget(null)}
        title="Archive Expense"
        description="Archived expenses are excluded from active operating expense totals and Net Operating Profit (before tax), while preserving full audit history."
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
              Archive Expense
            </Button>
          </div>
        }
      >
        <p className="text-body-sm text-on-surface-variant">
          Archive <strong className="text-on-surface">{archiveTarget?.title}</strong> (
          <strong className="tabular-nums">
            {archiveTarget ? formatMoney(archiveTarget.amount, archiveTarget.currency || 'INR') : ''}
          </strong>
          )? You can restore it later from the Archived tab.
        </p>
      </Modal>
    </div>
  );
};

export default ExpensesPage;
