import React, { useState, useCallback, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Loader2, Eye } from 'lucide-react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import ProductFormModal from '../products/ProductFormModal';
import ErrorBoundary from '../common/ErrorBoundary';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useInventory } from '../../context/InventoryContext';
import categoryService from '../../services/categoryService';
import productService from '../../services/productService';

/**
 * Stitch-inspired AppLayout Component
 * Houses fixed sidebar, sticky topbar, live Quick Add drawer, and reactive outlet container.
 */
export const AppLayout = () => {
  const location = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [categories, setCategories] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [serverError, setServerError] = useState('');

  const { isDemoMode } = useAuth();
  const { addToast } = useToast();
  const { refreshSummary } = useInventory();

  const handleOpenQuickAdd = useCallback(async () => {
    if (isDemoMode) {
      addToast({
        type: 'warning',
        title: 'Read-Only Demo',
        message: 'This is a read-only demo. Changes cannot be saved.',
      });
      return;
    }
    setServerError('');
    setIsQuickAddOpen(true);
    try {
      const res = await categoryService.getCategories();
      if (Array.isArray(res?.data)) setCategories(res.data);
    } catch {
      // Keep previous list quietly
    }
  }, [isDemoMode, addToast]);

  const handleQuickAddSubmit = async (payload, imageFile = null) => {
    if (isSubmitting || isUploadingImage) return;
    setServerError('');

    try {
      setIsSubmitting(true);
      const res = await productService.createProduct(payload);
      const saved = res?.data;

      addToast({
        type: 'success',
        title: 'Product Added',
        message: res?.message || `Created "${payload.name}" successfully.`,
      });

      if (imageFile && saved?.id) {
        setIsSubmitting(false);
        setIsUploadingImage(true);
        setUploadProgress(0);
        try {
          await productService.uploadProductImage(saved.id, imageFile, (evt) => {
            if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
          });
          addToast({
            type: 'success',
            title: 'Image Uploaded',
            message: 'Product image uploaded to Cloudinary.',
          });
        } catch (imgErr) {
          addToast({
            type: 'warning',
            title: 'Product Saved Without Image',
            message: imgErr.response?.data?.message || 'Image upload failed. You can retry from Edit Product.',
          });
        } finally {
          setIsUploadingImage(false);
          setUploadProgress(0);
        }
      }

      setIsQuickAddOpen(false);
      await refreshSummary();
      window.dispatchEvent(new CustomEvent('stockroom:products-updated'));
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to create product.';
      setServerError(msg);
      addToast({
        type: 'error',
        title: 'Creation Failed',
        message: msg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      {/* 240px Fixed Sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Sticky Topbar with Live Global Search & Quick Add */}
      <Topbar
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        onQuickAdd={handleOpenQuickAdd}
      />

      {/* Main Routed Content Area */}
      <main className="md:pl-60 pt-16 flex-1 flex flex-col w-full min-h-screen">
        {isDemoMode && (
          <div
            role="status"
            aria-live="polite"
            className="w-full bg-warning-container border-b border-status-low-stock-border px-4 sm:px-6 lg:px-8 py-2"
          >
            <div className="max-w-7xl mx-auto flex items-center justify-center sm:justify-start gap-2 text-warning text-label-sm font-medium">
              <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>DEMO MODE — You're exploring sample data. Changes are disabled.</span>
            </div>
          </div>
        )}
        <div className="flex-1 w-full p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
          <ErrorBoundary
            resetKeys={[location.pathname]}
            title="Unable to render this page"
            description="An unexpected error occurred on this page. Click Try Again to reload it, or use the sidebar to switch pages."
          >
            <Suspense
              fallback={
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-on-surface-variant">
                  <Loader2 className="w-6 h-6 animate-spin text-primary-container" />
                  <span className="font-body-sm text-body-sm">Loading page…</span>
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>

      {/* Live Quick Add Product Drawer (reuses ProductFormModal) */}
      <ProductFormModal
        isOpen={isQuickAddOpen}
        onClose={() => {
          setIsQuickAddOpen(false);
          setServerError('');
        }}
        onSubmit={handleQuickAddSubmit}
        categories={categories}
        isSubmitting={isSubmitting}
        isUploadingImage={isUploadingImage}
        uploadProgress={uploadProgress}
        serverError={serverError}
      />
    </div>
  );
};

export default AppLayout;
