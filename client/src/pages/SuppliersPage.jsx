import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Truck,
  Plus,
  Search,
  RotateCw,
  AlertCircle,
  Edit2,
  Archive,
  RotateCcw,
  Eye,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Input from '../components/common/Input';
import Badge from '../components/common/Badge';
import Drawer from '../components/common/Drawer';
import Modal from '../components/common/Modal';
import EmptyState from '../components/common/EmptyState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { TableRowSkeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import supplierService from '../services/supplierService';

const EMPTY_FORM = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};

const formatDate = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const SuppliersPage = () => {
  const { addToast } = useToast();
  const { formatCurrency } = useInventory();

  const [suppliers, setSuppliers] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false });
  const [showArchived, setShowArchived] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const debounceRef = useRef(null);

  // Add / Edit drawer
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Detail drawer with supplier-specific purchase history
  const [detailSupplier, setDetailSupplier] = useState(null);
  const [supplierPurchases, setSupplierPurchases] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Archive / Restore modal
  const [confirmAction, setConfirmAction] = useState(null); // { type: 'archive' | 'restore', supplier }
  const [isMutatingStatus, setIsMutatingStatus] = useState(false);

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

  const loadSuppliers = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const res = await supplierService.getSuppliers({
        search: debouncedSearch,
        archivedOnly: showArchived ? 'true' : 'false',
        page,
        limit: 20,
      });
      setSuppliers(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setPagination(res.pagination);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load suppliers.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Error Loading Suppliers', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, showArchived, page, addToast]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const openAddDrawer = () => {
    setEditingSupplier(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditDrawer = (supplier) => {
    setEditingSupplier(supplier);
    setForm({
      name: supplier.name || '',
      contactPerson: supplier.contactPerson || '',
      phone: supplier.phone || '',
      email: supplier.email || '',
      address: supplier.address || '',
      notes: supplier.notes || '',
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openDetailDrawer = async (supplier) => {
    setDetailSupplier(supplier);
    setSupplierPurchases([]);
    setIsLoadingHistory(true);
    try {
      const res = await supplierService.getSupplierPurchases(supplier.id, { page: 1, limit: 20 });
      setSupplierPurchases(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setSupplierPurchases([]);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError('');

    if (!form.name.trim() || form.name.trim().length < 2) {
      setFormError('Supplier name must be at least 2 characters.');
      return;
    }

    try {
      setIsSaving(true);
      if (editingSupplier) {
        await supplierService.updateSupplier(editingSupplier.id, form);
        addToast({ type: 'success', title: 'Supplier Updated', message: `Saved "${form.name.trim()}".` });
      } else {
        await supplierService.createSupplier(form);
        addToast({ type: 'success', title: 'Supplier Added', message: `Added "${form.name.trim()}".` });
      }
      setIsFormOpen(false);
      await loadSuppliers();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save supplier.';
      setFormError(msg);
      addToast({ type: 'error', title: 'Save Failed', message: msg });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!confirmAction || isMutatingStatus) return;
    const { type, supplier } = confirmAction;
    try {
      setIsMutatingStatus(true);
      if (type === 'archive') {
        await supplierService.archiveSupplier(supplier.id);
        addToast({ type: 'success', title: 'Supplier Archived', message: `Archived "${supplier.name}".` });
      } else {
        await supplierService.restoreSupplier(supplier.id);
        addToast({ type: 'success', title: 'Supplier Restored', message: `Restored "${supplier.name}".` });
      }
      setConfirmAction(null);
      if (detailSupplier?.id === supplier.id) setDetailSupplier(null);
      await loadSuppliers();
    } catch (err) {
      const msg = err.response?.data?.message || 'Action failed.';
      addToast({ type: 'error', title: 'Action Failed', message: msg });
    } finally {
      setIsMutatingStatus(false);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary-container" />
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Suppliers
            </h1>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Manage wholesale vendors, contact details, and historical purchase totals.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" iconLeft={RotateCw} onClick={loadSuppliers} disabled={isLoading}>
            Refresh
          </Button>
          <Button variant="primary" size="sm" iconLeft={Plus} onClick={openAddDrawer}>
            Add Supplier
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Input
              placeholder="Search name, contact, phone, or email…"
              iconLeft={Search}
              size="sm"
              value={searchInput}
              onChange={handleSearchChange}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setPage(1);
                }}
                className="absolute right-2.5 top-2 text-muted hover:text-on-surface"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant={!showArchived ? 'primary' : 'outline'}
              onClick={() => { setShowArchived(false); setPage(1); }}
            >
              Active
            </Button>
            <Button
              size="sm"
              variant={showArchived ? 'primary' : 'outline'}
              onClick={() => { setShowArchived(true); setPage(1); }}
            >
              Archived
            </Button>
          </div>
        </div>
      </Card>

      {fetchError && (
        <div role="alert" className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error">
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadSuppliers}>Retry</Button>
        </div>
      )}

      {/* Table */}
      {isLoading ? (
        <Table>
          <TableBody>
            {Array.from({ length: 5 }).map((_, i) => <TableRowSkeleton key={i} columns={6} />)}
          </TableBody>
        </Table>
      ) : suppliers.length === 0 && !fetchError ? (
        <EmptyState
          icon={Truck}
          title={debouncedSearch ? 'No matching suppliers' : showArchived ? 'No archived suppliers' : 'No suppliers yet'}
          description={
            debouncedSearch
              ? `No suppliers match "${debouncedSearch}".`
              : showArchived
              ? 'Archived vendors will appear here while preserving their historical purchases.'
              : 'Add your first wholesale vendor to start tracking purchase orders.'
          }
          action={
            !showArchived && !debouncedSearch ? (
              <Button variant="primary" size="sm" iconLeft={Plus} onClick={openAddDrawer}>
                Add Supplier
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead className="px-3">Supplier</TableHead>
                <TableHead className="px-2.5">Contact</TableHead>
                <TableHead className="px-2.5">Phone / Email</TableHead>
                <TableHead align="right" className="px-2.5">Orders</TableHead>
                <TableHead align="right" className="px-2.5">Total Spend</TableHead>
                <TableHead align="right" className="px-3">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((s) => (
                <TableRow key={s.id} clickable onClick={() => openDetailDrawer(s)}>
                  <TableCell className="px-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-on-surface">{s.name}</span>
                      {s.isArchived && <Badge variant="secondary" size="sm">Archived</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm text-on-surface-variant">
                    {s.contactPerson || '—'}
                  </TableCell>
                  <TableCell className="px-2.5 text-body-sm">
                    <span className="block text-on-surface tabular-nums">{s.phone || '—'}</span>
                    {s.email && <span className="text-label-sm text-muted block truncate max-w-[200px]">{s.email}</span>}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 text-on-surface-variant whitespace-nowrap">
                    {s.receivedPurchaseCount} received
                    {s.draftPurchaseCount > 0 && (
                      <span className="text-label-sm text-muted block">{s.draftPurchaseCount} draft</span>
                    )}
                  </TableCell>
                  <TableCell align="right" tabular className="px-2.5 font-semibold text-primary-container whitespace-nowrap">
                    {formatCurrency(s.totalPurchaseValue)}
                  </TableCell>
                  <TableCell align="right" className="px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="ghost" title="View History" onClick={() => openDetailDrawer(s)}>
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                      {!s.isArchived ? (
                        <>
                          <Button size="sm" variant="ghost" title="Edit Supplier" onClick={() => openEditDrawer(s)}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Archive Supplier"
                            onClick={() => setConfirmAction({ type: 'archive', supplier: s })}
                            className="text-muted hover:text-error"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          iconLeft={RotateCcw}
                          onClick={() => setConfirmAction({ type: 'restore', supplier: s })}
                        >
                          Restore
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
                <strong className="text-on-surface">{pagination.totalPages}</strong> ({pagination.total} suppliers)
              </span>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" iconLeft={ChevronLeft} disabled={!pagination.hasPrevPage} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Prev
                </Button>
                <Button size="sm" variant="outline" iconRight={ChevronRight} disabled={!pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </Card>
          )}
        </>
      )}

      {/* Add / Edit Drawer */}
      <Drawer
        isOpen={isFormOpen}
        onClose={() => !isSaving && setIsFormOpen(false)}
        title={editingSupplier ? 'Edit Supplier' : 'Add Supplier'}
        description="Store vendor contact information. Past purchase snapshots remain frozen."
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="outline" size="sm" onClick={() => setIsFormOpen(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" form="supplier-form" variant="primary" size="sm" isLoading={isSaving} disabled={isSaving}>
              {editingSupplier ? 'Save Changes' : 'Add Supplier'}
            </Button>
          </div>
        }
      >
        <form id="supplier-form" onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div role="alert" className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <Input label="Supplier Name *" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} maxLength={120} required />
          <Input label="Contact Person" value={form.contactPerson} onChange={(e) => setForm((p) => ({ ...p, contactPerson: e.target.value }))} maxLength={100} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Phone" value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} maxLength={30} />
            <Input label="Email" type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} maxLength={120} />
          </div>
          <Input label="Address" value={form.address} onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))} maxLength={300} />
          <Input label="Notes" value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} maxLength={1000} />
        </form>
      </Drawer>

      {/* Supplier Detail & Purchase History Drawer */}
      <Drawer
        isOpen={Boolean(detailSupplier)}
        onClose={() => setDetailSupplier(null)}
        title={detailSupplier?.name || 'Supplier Details'}
        description="Vendor profile and historical purchase orders"
        width="lg"
      >
        {detailSupplier && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-surface-canvas border border-border-default text-body-sm">
              <div>
                <span className="text-label-sm text-muted block">Total Purchase Spend</span>
                <span className="text-body-lg font-semibold text-primary-container tabular-nums">
                  {formatCurrency(detailSupplier.totalPurchaseValue)}
                </span>
              </div>
              <div>
                <span className="text-label-sm text-muted block">Received Orders</span>
                <span className="text-body-lg font-semibold text-on-surface tabular-nums">
                  {detailSupplier.receivedPurchaseCount}
                </span>
              </div>
              <div>
                <span className="text-label-sm text-muted block">Contact</span>
                <span className="text-on-surface">{detailSupplier.contactPerson || '—'}</span>
              </div>
              <div>
                <span className="text-label-sm text-muted block">Phone</span>
                <span className="text-on-surface tabular-nums">{detailSupplier.phone || '—'}</span>
              </div>
              {detailSupplier.email && (
                <div className="col-span-2">
                  <span className="text-label-sm text-muted block">Email</span>
                  <span className="text-on-surface">{detailSupplier.email}</span>
                </div>
              )}
              {detailSupplier.address && (
                <div className="col-span-2">
                  <span className="text-label-sm text-muted block">Address</span>
                  <span className="text-on-surface">{detailSupplier.address}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <span className="text-label-sm font-semibold uppercase tracking-wider text-muted block">
                Purchase History
              </span>
              {isLoadingHistory ? (
                <p className="text-body-sm text-muted">Loading purchase history…</p>
              ) : supplierPurchases.length === 0 ? (
                <p className="text-body-sm text-muted italic">No purchases recorded for this supplier yet.</p>
              ) : (
                <div className="divide-y divide-border-default rounded-lg border border-border-default bg-surface-container-lowest">
                  {supplierPurchases.map((po) => (
                    <div key={po.id} className="p-3 flex items-center justify-between gap-3 text-body-sm">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-on-surface">{po.purchaseNumber}</span>
                          <Badge variant={po.status === 'RECEIVED' ? 'in-stock' : 'low-stock'} size="sm" dot>
                            {po.status === 'RECEIVED' ? 'Received' : 'Draft'}
                          </Badge>
                        </div>
                        <p className="text-label-sm text-muted tabular-nums">
                          {formatDate(po.purchaseDate)}
                          {po.referenceNumber ? ` • Ref: ${po.referenceNumber}` : ''}
                          {` • ${po.totalUnits} ${po.totalUnits === 1 ? 'unit' : 'units'}`}
                        </p>
                      </div>
                      <span className="font-semibold text-primary-container tabular-nums shrink-0">
                        {formatCurrency(po.totalAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Archive / Restore Confirmation Modal */}
      <Modal
        isOpen={Boolean(confirmAction)}
        onClose={() => !isMutatingStatus && setConfirmAction(null)}
        title={confirmAction?.type === 'archive' ? 'Archive Supplier' : 'Restore Supplier'}
        description={
          confirmAction?.type === 'archive'
            ? 'Archived suppliers cannot be selected for new purchases, but all historical purchase records remain preserved.'
            : 'Restore this supplier so it can be used for new purchase orders.'
        }
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmAction(null)} disabled={isMutatingStatus}>
              Cancel
            </Button>
            <Button
              variant={confirmAction?.type === 'archive' ? 'danger' : 'primary'}
              onClick={handleConfirmStatusChange}
              isLoading={isMutatingStatus}
            >
              {confirmAction?.type === 'archive' ? 'Archive' : 'Restore'}
            </Button>
          </>
        }
      >
        {confirmAction && (
          <p className="text-body-sm text-on-surface">
            Confirm action for <strong>{confirmAction.supplier.name}</strong>?
          </p>
        )}
      </Modal>
    </div>
  );
};

export default SuppliersPage;
