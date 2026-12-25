import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  RotateCw,
  AlertCircle,
  Eye,
  PackageCheck,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Badge from '../components/common/Badge';
import Modal from '../components/common/Modal';
import EmptyState from '../components/common/EmptyState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { TableRowSkeleton } from '../components/common/Skeleton';
import PurchaseFormDrawer from '../components/purchases/PurchaseFormDrawer';
import PurchaseDetailDrawer from '../components/purchases/PurchaseDetailDrawer';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import purchaseService, {
  PURCHASE_STATUS_OPTIONS,
  generateReceiveRequestId,
} from '../services/purchaseService';
import supplierService from '../services/supplierService';
import productService from '../services/productService';

const formatDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const SORT_OPTIONS = [
  { value: 'purchaseDate_desc', label: 'Newest First' },
  { value: 'purchaseDate_asc', label: 'Oldest First' },
  { value: 'amount_desc', label: 'Amount: High to Low' },
  { value: 'amount_asc', label: 'Amount: Low to High' },
];

export const PurchasesPage = () => {
  const { addToast } = useToast();
  const { formatCurrency, refreshSummary } = useInventory();

  const [purchases, setPurchases] = useState([]);
  const [summary, setSummary] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false });

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState('purchaseDate_desc');
  const [page, setPage] = useState(1);
  const debounceRef = useRef(null);

  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  // Drawers & Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [formServerError, setFormServerError] = useState('');

  const [detailPurchase, setDetailPurchase] = useState(null);
  const [receivingPurchase, setReceivingPurchase] = useState(null);
  const [receiveReqId, setReceiveReqId] = useState('');
  const [isReceiving, setIsReceiving] = useState(false);

  const [deletingDraft, setDeletingDraft] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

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

  const loadReferenceData = useCallback(async () => {
    try {
      const [supRes, prodRes] = await Promise.all([
        supplierService.getSuppliers({ limit: 100 }),
        productService.getProducts({ limit: 100, sort: 'name_asc' }),
      ]);
      if (Array.isArray(supRes?.data)) setSuppliers(supRes.data);
      if (Array.isArray(prodRes?.data)) setProducts(prodRes.data);
    } catch {
      // Non-blocking
    }
  }, []);

  const loadPurchases = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const [listRes, sumRes] = await Promise.all([
        purchaseService.getPurchases({
          search: debouncedSearch,
          status: statusFilter,
          supplierId: supplierFilter,
          startDate,
          endDate,
          sort: sortBy,
          page,
          limit: 20,
        }),
        purchaseService.getPurchaseSummary(),
      ]);
      setPurchases(Array.isArray(listRes?.data) ? listRes.data : []);
      if (listRes?.pagination) setPagination(listRes.pagination);
      if (sumRes?.data) setSummary(sumRes.data);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load purchases.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Error Loading Purchases', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, statusFilter, supplierFilter, startDate, endDate, sortBy, page, addToast]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    loadPurchases();
  }, [loadPurchases]);

  const handleOpenNew = async () => {
    await loadReferenceData();
    setEditingPurchase(null);
    setFormServerError('');
    setIsFormOpen(true);
  };

  const handleOpenEdit = async (po) => {
    await loadReferenceData();
    setDetailPurchase(null);
    setEditingPurchase(po);
    setFormServerError('');
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (payload) => {
    if (isSubmittingForm) return;
    setFormServerError('');
    try {
      setIsSubmittingForm(true);
      if (editingPurchase) {
        const res = await purchaseService.updatePurchase(editingPurchase.id, payload);
        addToast({ type: 'success', title: 'Draft Updated', message: res?.message || 'Purchase draft updated.' });
      } else {
        const res = await purchaseService.createPurchase(payload);
        addToast({ type: 'success', title: 'Draft Created', message: res?.message || 'Purchase draft created.' });
      }
      setIsFormOpen(false);
      await loadPurchases();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save purchase draft.';
      setFormServerError(msg);
      addToast({ type: 'error', title: 'Save Failed', message: msg });
    } finally {
      setIsSubmittingForm(false);
    }
  };

  const handleOpenReceive = (po) => {
    setReceiveReqId(generateReceiveRequestId());
    setReceivingPurchase(po);
  };

  const handleConfirmReceive = async () => {
    if (!receivingPurchase || isReceiving) return;
    try {
      setIsReceiving(true);
      const res = await purchaseService.receivePurchase(receivingPurchase.id, receiveReqId);
      addToast({
        type: 'success',
        title: 'Stock Received',
        message: res?.message || `Received ${receivingPurchase.purchaseNumber}.`,
      });
      setReceivingPurchase(null);
      if (detailPurchase?.id === receivingPurchase.id && res?.data) {
        setDetailPurchase(res.data);
      }
      await Promise.all([loadPurchases(), loadReferenceData(), refreshSummary()]);
      window.dispatchEvent(new CustomEvent('stockroom:products-updated'));
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to receive purchase. No stock was added.';
      addToast({ type: 'error', title: 'Receive Failed', message: msg });
      setReceivingPurchase(null);
    } finally {
      setIsReceiving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDraft || isDeleting) return;
    try {
      setIsDeleting(true);
      const res = await purchaseService.deletePurchase(deletingDraft.id);
      addToast({ type: 'success', title: 'Draft Deleted', message: res?.message || 'Draft purchase removed.' });
      setDeletingDraft(null);
      if (detailPurchase?.id === deletingDraft.id) setDetailPurchase(null);
      await loadPurchases();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to delete draft.';
      addToast({ type: 'error', title: 'Delete Failed', message: msg });
    } finally {
      setIsDeleting(false);
    }
  };

  const hasActiveFilters = Boolean(
    debouncedSearch || statusFilter !== 'all' || supplierFilter !== 'all' || startDate || endDate
  );

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('all');
    setSupplierFilter('all');
    setStartDate('');
    setEndDate('');
    setSortBy('purchaseDate_desc');
    setPage(1);
  };

  const supplierFilterOptions = [
    { value: 'all', label: 'All Suppliers' },
    ...suppliers.map((s) => ({ value: s.id, label: s.name })),
  ];

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-primary-container" />
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Purchases
            </h1>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Create draft supplier orders and receive stock atomically with Weighted Average Cost (WAC).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" iconLeft={RotateCw} onClick={loadPurchases} disabled={isLoading}>
            Refresh
          </Button>
          <Button variant="primary" size="sm" iconLeft={Plus} onClick={handleOpenNew}>
            New Purchase
          </Button>
        </div>
      </div>

      {/* Purchase Expenditure Summary (Separate from Revenue & Inventory Valuation) */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-4">
            <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
              This Month's Purchases
            </span>
            <p className="text-headline-xl font-semibold text-on-surface tabular-nums mt-2">
              {formatCurrency(summary.monthPurchaseSpend)}
            </p>
            <span className="text-label-sm text-muted">Received spend — separate from sales revenue</span>
          </Card>
          <Card className="p-4">
            <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
              Received This Month
            </span>
            <p className="text-headline-xl font-semibold text-primary-container tabular-nums mt-2">
              {summary.monthReceivedCount}
            </p>
            <span className="text-label-sm text-muted">{summary.monthUnitsReceived} units added to stock</span>
          </Card>
          <Card className="p-4">
            <span className="text-label-sm uppercase tracking-wider text-muted font-medium">
              Pending Drafts
            </span>
            <p className="text-headline-xl font-semibold text-warning tabular-nums mt-2">
              {summary.pendingDraftCount}
            </p>
            <span className="text-label-sm text-muted">Awaiting receipt (no stock added yet)</span>
          </Card>
        </div>
      )}

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div className="lg:col-span-2 relative">
            <Input
              label="Search PO / Ref / Supplier"
              iconLeft={Search}
              size="sm"
              placeholder="PO-..., bill #, or supplier"
              value={searchInput}
              onChange={handleSearchChange}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => { setSearchInput(''); setDebouncedSearch(''); setPage(1); }}
                className="absolute right-2.5 bottom-2 text-muted hover:text-on-surface"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <Select label="Status" size="sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} options={PURCHASE_STATUS_OPTIONS} />
          <Select label="Supplier" size="sm" value={supplierFilter} onChange={(e) => { setSupplierFilter(e.target.value); setPage(1); }} options={supplierFilterOptions} />
          <Input label="From Date" type="date" size="sm" value={startDate} onChange={(e) => { setStartDate(e.target.value); setPage(1); }} />
          <Select label="Sort" size="sm" value={sortBy} onChange={(e) => { setSortBy(e.target.value); setPage(1); }} options={SORT_OPTIONS} />
        </div>
        <div className="flex items-center justify-between gap-3 pt-3">
          <div className="w-48">
            <Input label="To Date" type="date" size="sm" value={endDate} onChange={(e) => { setEndDate(e.target.value); setPage(1); }} />
          </div>
          {hasActiveFilters && (
            <Button size="sm" variant="ghost" iconLeft={X} onClick={handleClearFilters}>
              Clear Filters
            </Button>
          )}
        </div>
      </Card>

      {fetchError && (
        <div role="alert" className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error">
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadPurchases}>Retry</Button>
        </div>
      )}

      {/* Table */}
      {isLoading ? (
        <Table>
          <TableBody>
            {Array.from({ length: 5 }).map((_, i) => <TableRowSkeleton key={i} columns={7} />)}
          </TableBody>
        </Table>
      ) : purchases.length === 0 && !fetchError ? (
        <EmptyState
          icon={ClipboardList}
          title={hasActiveFilters ? 'No matching purchases' : 'No purchase orders yet'}
          description={
            hasActiveFilters
              ? 'No purchase orders match your current filters.'
              : 'Create a draft purchase order to restock items from your suppliers.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" iconLeft={X} onClick={handleClearFilters}>Clear Filters</Button>
            ) : (
              <Button variant="primary" size="sm" iconLeft={Plus} onClick={handleOpenNew}>New Purchase</Button>
            )
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3">PO #</TableHead>
                <TableHead className="px-2.5">Supplier</TableHead>
                <TableHead className="px-2.5">Date</TableHead>
                <TableHead align="right" className="px-2">Units</TableHead>
                <TableHead align="right" className="px-2.5">Total</TableHead>
                <TableHead className="px-2.5">Status</TableHead>
                <TableHead align="right" className="px-3">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {purchases.map((po) => (
                <TableRow key={po.id} clickable onClick={() => setDetailPurchase(po)}>
                  <TableCell className="px-3 whitespace-nowrap">
                    <span className="font-mono text-body-sm font-medium text-on-surface block">{po.purchaseNumber}</span>
                    {po.referenceNumber && (
                      <span className="text-label-sm text-muted block">Ref: {po.referenceNumber}</span>
                    )}
                  </TableCell>
                  <TableCell className="px-2.5 font-medium text-on-surface">
                    {po.supplierSnapshot?.name || '—'}
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                    {formatDate(po.purchaseDate)}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2 text-on-surface-variant whitespace-nowrap">
                    {po.totalUnits}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 font-semibold text-primary-container whitespace-nowrap">
                    {formatCurrency(po.totalAmount)}
                  </TableCell>
                  <TableCell className="px-2.5 whitespace-nowrap">
                    <Badge variant={po.status === 'RECEIVED' ? 'in-stock' : 'low-stock'} size="sm" dot>
                      {po.status === 'RECEIVED' ? 'Received' : 'Draft'}
                    </Badge>
                  </TableCell>
                  <TableCell align="right" className="px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button size="sm" variant="ghost" title="View Details" onClick={() => setDetailPurchase(po)}>
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                      {po.status === 'DRAFT' && (
                        <Button size="sm" variant="primary" iconLeft={PackageCheck} onClick={() => handleOpenReceive(po)}>
                          Receive
                        </Button>
                      )}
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
                <strong className="text-on-surface">{pagination.totalPages}</strong> ({pagination.total} orders)
              </span>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" iconLeft={ChevronLeft} disabled={!pagination.hasPrevPage} onClick={() => setPage((p) => Math.max(1, p - 1))}>Prev</Button>
                <Button size="sm" variant="outline" iconRight={ChevronRight} disabled={!pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </Card>
          )}
        </>
      )}

      {/* Create / Edit Draft Drawer */}
      <PurchaseFormDrawer
        isOpen={isFormOpen}
        onClose={() => !isSubmittingForm && setIsFormOpen(false)}
        onSubmit={handleFormSubmit}
        suppliers={suppliers}
        products={products}
        initialPurchase={editingPurchase}
        isSubmitting={isSubmittingForm}
        serverError={formServerError}
      />

      {/* Detail Drawer */}
      <PurchaseDetailDrawer
        purchase={detailPurchase}
        isOpen={Boolean(detailPurchase)}
        onClose={() => setDetailPurchase(null)}
        onEdit={handleOpenEdit}
        onDelete={(po) => setDeletingDraft(po)}
        onReceive={handleOpenReceive}
      />

      {/* Receive Confirmation Modal */}
      <Modal
        isOpen={Boolean(receivingPurchase)}
        onClose={() => !isReceiving && setReceivingPurchase(null)}
        title="Receive Purchase Stock"
        description="This action updates product quantities, recalculates Weighted Average Cost (WAC), and locks this purchase permanently."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setReceivingPurchase(null)} disabled={isReceiving}>Cancel</Button>
            <Button variant="primary" iconLeft={PackageCheck} onClick={handleConfirmReceive} isLoading={isReceiving}>
              Confirm Receipt
            </Button>
          </>
        }
      >
        {receivingPurchase && (
          <div className="space-y-2 text-body-sm">
            <p>
              Receive <strong>{receivingPurchase.purchaseNumber}</strong> from{' '}
              <strong>{receivingPurchase.supplierSnapshot?.name}</strong>?
            </p>
            <div className="p-3 rounded bg-surface-canvas border border-border-default flex justify-between tabular-nums">
              <span className="text-on-surface-variant">{receivingPurchase.totalUnits} total units</span>
              <strong className="text-primary-container">{formatCurrency(receivingPurchase.totalAmount)}</strong>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Draft Modal */}
      <Modal
        isOpen={Boolean(deletingDraft)}
        onClose={() => !isDeleting && setDeletingDraft(null)}
        title="Delete Draft Purchase"
        description="Only draft purchases can be deleted. No inventory has been modified by this draft."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeletingDraft(null)} disabled={isDeleting}>Cancel</Button>
            <Button variant="danger" onClick={handleConfirmDelete} isLoading={isDeleting}>Delete Draft</Button>
          </>
        }
      >
        {deletingDraft && (
          <p className="text-body-sm">
            Delete draft <strong>{deletingDraft.purchaseNumber}</strong>?
          </p>
        )}
      </Modal>
    </div>
  );
};

export default PurchasesPage;
