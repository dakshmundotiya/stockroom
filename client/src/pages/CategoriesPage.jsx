import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Tags,
  Search,
  Edit2,
  Trash2,
  AlertCircle,
  AlertTriangle,
  RotateCw,
  FolderTree,
} from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Modal from '../components/common/Modal';
import Input from '../components/common/Input';
import Badge from '../components/common/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import EmptyState from '../components/common/EmptyState';
import { TableRowSkeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import categoryService from '../services/categoryService';

export const CategoriesPage = () => {
  const { addToast } = useToast();

  // Data & loading states
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Add Category Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addDescription, setAddDescription] = useState('');
  const [isSubmittingAdd, setIsSubmittingAdd] = useState(false);
  const [addError, setAddError] = useState('');

  // Edit Category Modal State
  const [editingCategory, setEditingCategory] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Delete Category Modal State
  const [deletingCategory, setDeletingCategory] = useState(null);
  const [isSubmittingDelete, setIsSubmittingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  /**
   * Fetch categories from backend
   */
  const loadCategories = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const res = await categoryService.getCategories();
      if (res && res.data) {
        setCategories(res.data);
      } else {
        setCategories([]);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load categories.';
      setFetchError(msg);
      addToast({
        type: 'error',
        title: 'Error Loading Categories',
        message: msg,
      });
    } finally {
      setIsLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  /**
   * Handle Create Category
   */
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setAddError('');

    if (!addName.trim()) {
      setAddError('Category name is required.');
      return;
    }

    try {
      setIsSubmittingAdd(true);
      const res = await categoryService.createCategory({
        name: addName.trim(),
        description: addDescription.trim(),
      });

      addToast({
        type: 'success',
        title: 'Category Created',
        message: res.message || `Category "${addName.trim()}" created successfully.`,
      });

      setIsAddModalOpen(false);
      setAddName('');
      setAddDescription('');
      await loadCategories();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to create category.';
      setAddError(msg);
      addToast({
        type: 'error',
        title: 'Creation Failed',
        message: msg,
      });
    } finally {
      setIsSubmittingAdd(false);
    }
  };

  /**
   * Open Edit Modal
   */
  const handleOpenEdit = (category) => {
    setEditingCategory(category);
    setEditName(category.name);
    setEditDescription(category.description || '');
    setEditError('');
  };

  /**
   * Handle Update Category
   */
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    setEditError('');

    if (!editName.trim()) {
      setEditError('Category name cannot be empty.');
      return;
    }

    try {
      setIsSubmittingEdit(true);
      const res = await categoryService.updateCategory(editingCategory.id || editingCategory._id, {
        name: editName.trim(),
        description: editDescription.trim(),
      });

      addToast({
        type: 'success',
        title: 'Category Updated',
        message: res.message || `Category "${editName.trim()}" updated successfully.`,
      });

      setEditingCategory(null);
      await loadCategories();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to update category.';
      setEditError(msg);
      addToast({
        type: 'error',
        title: 'Update Failed',
        message: msg,
      });
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  /**
   * Open Delete Modal
   */
  const handleOpenDelete = (category) => {
    setDeletingCategory(category);
    setDeleteError('');
  };

  /**
   * Handle Delete Category
   */
  const handleDeleteSubmit = async () => {
    if (!deletingCategory) return;
    setDeleteError('');

    try {
      setIsSubmittingDelete(true);
      const res = await categoryService.deleteCategory(deletingCategory.id || deletingCategory._id);

      addToast({
        type: 'success',
        title: 'Category Deleted',
        message: res.message || `Category "${deletingCategory.name}" removed successfully.`,
      });

      setDeletingCategory(null);
      await loadCategories();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to delete category.';
      setDeleteError(msg);
      addToast({
        type: 'error',
        title: 'Deletion Blocked',
        message: msg,
      });
    } finally {
      setIsSubmittingDelete(false);
    }
  };

  // Filtered categories based on search input
  const filteredCategories = categories.filter((c) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return (
      c.name.toLowerCase().includes(query) ||
      (c.description && c.description.toLowerCase().includes(query))
    );
  });

  const totalAssignedProducts = categories.reduce((sum, c) => sum + (c.productCount || 0), 0);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Categories
            </h1>
            {!isLoading && (
              <Badge variant="neutral" size="sm">
                {categories.length} {categories.length === 1 ? 'group' : 'groups'}
              </Badge>
            )}
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Organize and classify your boutique gift and home décor merchandise.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={loadCategories}
            disabled={isLoading}
            title="Refresh categories"
          >
            Refresh
          </Button>

          <Button
            variant="primary"
            size="sm"
            iconLeft={Plus}
            onClick={() => {
              setAddName('');
              setAddDescription('');
              setAddError('');
              setIsAddModalOpen(true);
            }}
          >
            Add Category
          </Button>
        </div>
      </div>

      {/* Metric / Stat Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="p-4 flex items-center justify-between">
          <div className="space-y-1">
            <span className="font-label-sm text-on-surface-variant">Total Categories</span>
            <div className="font-headline-md text-headline-md font-semibold text-on-surface">
              {isLoading ? '—' : categories.length}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-surface-container-high flex items-center justify-center text-primary-container">
            <FolderTree className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-4 flex items-center justify-between">
          <div className="space-y-1">
            <span className="font-label-sm text-on-surface-variant">Classified Items</span>
            <div className="font-headline-md text-headline-md font-semibold text-on-surface">
              {isLoading ? '—' : totalAssignedProducts}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-surface-container-high flex items-center justify-center text-primary-container">
            <Tags className="w-5 h-5" />
          </div>
        </Card>
      </div>

      {/* Search Filter Bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="w-full max-w-sm">
          <Input
            placeholder="Search categories..."
            iconLeft={Search}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Error State Banner */}
      {fetchError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-start justify-between gap-3 text-error"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-label-md font-semibold">Failed to load categories</p>
              <p className="font-body-sm text-on-surface-variant mt-0.5">{fetchError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={loadCategories}>
            Try Again
          </Button>
        </div>
      )}

      {/* Categories Content */}
      <Card className="overflow-hidden">
        {isLoading ? (
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead>Category Name</TableHead>
                <TableHead>Description</TableHead>
                <TableHead align="right">Active Products</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRowSkeleton columns={4} />
              <TableRowSkeleton columns={4} />
              <TableRowSkeleton columns={4} />
              <TableRowSkeleton columns={4} />
            </TableBody>
          </Table>
        ) : filteredCategories.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Tags}
              title={searchQuery ? 'No matching categories' : 'No categories yet'}
              description={
                searchQuery
                  ? `No categories found matching "${searchQuery}". Try a different keyword.`
                  : 'Get started by creating your first product category for your store.'
              }
              action={
                searchQuery ? (
                  <Button variant="outline" size="sm" onClick={() => setSearchQuery('')}>
                    Clear Filter
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    iconLeft={Plus}
                    onClick={() => {
                      setAddName('');
                      setAddDescription('');
                      setIsAddModalOpen(true);
                    }}
                  >
                    Add First Category
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead>Category Name</TableHead>
                <TableHead>Description</TableHead>
                <TableHead align="right">Active Products</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredCategories.map((c) => (
                <TableRow key={c.id || c._id}>
                  <TableCell className="font-medium text-on-surface">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-md bg-surface-container-high flex items-center justify-center text-primary-container shrink-0">
                        <Tags className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-semibold text-on-surface">{c.name}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-on-surface-variant text-body-sm max-w-md">
                    <span className="line-clamp-1">
                      {c.description || <span className="text-muted italic">No description</span>}
                    </span>
                  </TableCell>
                  <TableCell align="right" tabular className="font-semibold text-on-surface">
                    <Badge variant={c.productCount > 0 ? 'primary' : 'neutral'} size="sm">
                      {c.productCount} {c.productCount === 1 ? 'item' : 'items'}
                    </Badge>
                  </TableCell>
                  <TableCell align="right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Edit Category"
                        onClick={() => handleOpenEdit(c)}
                        aria-label={`Edit category ${c.name}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Delete Category"
                        className="text-muted hover:text-error"
                        onClick={() => handleOpenDelete(c)}
                        aria-label={`Delete category ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Add Category Modal */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => !isSubmittingAdd && setIsAddModalOpen(false)}
        title="Create Category"
        description="Add a new merchandise classification group for your inventory."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setIsAddModalOpen(false)}
              disabled={isSubmittingAdd}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleCreateSubmit}
              isLoading={isSubmittingAdd}
            >
              Save Category
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {addError && (
            <div
              role="alert"
              className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2.5 text-error text-body-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{addError}</span>
            </div>
          )}

          <Input
            label="Category Name"
            placeholder="e.g. Wall Art & Hangings"
            value={addName}
            onChange={(e) => setAddName(e.target.value)}
            disabled={isSubmittingAdd}
            required
            autoFocus
          />

          <div className="space-y-1.5">
            <label className="block font-label-md text-on-surface">
              Description <span className="text-muted text-xs">(Optional)</span>
            </label>
            <textarea
              className="w-full px-3 py-2 rounded-md bg-surface-container-lowest border border-border-default text-on-surface text-body-sm focus:outline-none focus:ring-1 focus:ring-primary-container focus:border-primary-container disabled:opacity-50 transition-colors"
              rows={3}
              placeholder="Brief description of merchandise included in this category"
              value={addDescription}
              onChange={(e) => setAddDescription(e.target.value)}
              disabled={isSubmittingAdd}
              maxLength={300}
            />
            <p className="text-right text-xs text-muted">
              {addDescription.length}/300
            </p>
          </div>
        </form>
      </Modal>

      {/* Edit Category Modal */}
      <Modal
        isOpen={Boolean(editingCategory)}
        onClose={() => !isSubmittingEdit && setEditingCategory(null)}
        title="Edit Category"
        description="Update category name and merchandise description."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setEditingCategory(null)}
              disabled={isSubmittingEdit}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleEditSubmit}
              isLoading={isSubmittingEdit}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div
              role="alert"
              className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2.5 text-error text-body-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{editError}</span>
            </div>
          )}

          {editingCategory && editingCategory.productCount > 0 && (
            <div className="p-3 rounded-lg bg-surface-container-high border border-border-default flex items-start gap-2.5 text-on-surface-variant text-body-sm">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                <strong>Note:</strong> Renaming this category will automatically update all{' '}
                <strong>{editingCategory.productCount}</strong> assigned product(s) in your catalog.
              </span>
            </div>
          )}

          <Input
            label="Category Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            disabled={isSubmittingEdit}
            required
            autoFocus
          />

          <div className="space-y-1.5">
            <label className="block font-label-md text-on-surface">
              Description <span className="text-muted text-xs">(Optional)</span>
            </label>
            <textarea
              className="w-full px-3 py-2 rounded-md bg-surface-container-lowest border border-border-default text-on-surface text-body-sm focus:outline-none focus:ring-1 focus:ring-primary-container focus:border-primary-container disabled:opacity-50 transition-colors"
              rows={3}
              placeholder="Brief description of merchandise included in this category"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              disabled={isSubmittingEdit}
              maxLength={300}
            />
            <p className="text-right text-xs text-muted">
              {editDescription.length}/300
            </p>
          </div>
        </form>
      </Modal>

      {/* Delete Category Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingCategory)}
        onClose={() => !isSubmittingDelete && setDeletingCategory(null)}
        title="Delete Category"
        description="Verify category assignment status before deletion."
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDeletingCategory(null)}
              disabled={isSubmittingDelete}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className={
                deletingCategory && deletingCategory.productCount > 0
                  ? 'opacity-50 cursor-not-allowed bg-muted'
                  : 'bg-error hover:bg-error/90 text-white'
              }
              onClick={handleDeleteSubmit}
              isLoading={isSubmittingDelete}
              disabled={deletingCategory && deletingCategory.productCount > 0}
            >
              Delete Category
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {deleteError && (
            <div
              role="alert"
              className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2.5 text-error text-body-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{deleteError}</span>
            </div>
          )}

          {deletingCategory && deletingCategory.productCount > 0 ? (
            <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/20 text-on-surface space-y-2">
              <div className="flex items-center gap-2 font-semibold text-amber-800">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                <span>Deletion Blocked: Category in Use</span>
              </div>
              <p className="font-body-sm text-on-surface-variant">
                Cannot delete <strong>"{deletingCategory.name}"</strong> because{' '}
                <strong>{deletingCategory.productCount}</strong> product(s) are currently categorized under it.
              </p>
              <p className="font-body-sm text-on-surface-variant text-xs">
                To remove this category, please reassign or delete the associated products first.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="font-body-md text-on-surface">
                Are you sure you want to delete category{' '}
                <strong>"{deletingCategory?.name}"</strong>?
              </p>
              <p className="font-body-sm text-on-surface-variant text-xs">
                This category has 0 associated products. This action cannot be undone.
              </p>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default CategoriesPage;
