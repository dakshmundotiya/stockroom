import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { InventoryProvider } from './context/InventoryContext';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';

// Route-based code splitting so heavy pages (e.g., Recharts Dashboard) load on demand
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ProductsPage = lazy(() => import('./pages/ProductsPage'));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage'));
const LowStockPage = lazy(() => import('./pages/LowStockPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const TransactionsPage = lazy(() => import('./pages/TransactionsPage'));
const ArchivedProductsPage = lazy(() => import('./pages/ArchivedProductsPage'));
const LabelsPage = lazy(() => import('./pages/LabelsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const PosPage = lazy(() => import('./pages/PosPage'));
const SalesPage = lazy(() => import('./pages/SalesPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'));
const SuppliersPage = lazy(() => import('./pages/SuppliersPage'));
const PurchasesPage = lazy(() => import('./pages/PurchasesPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

const FullScreenLoader = () => (
  <div className="min-h-screen bg-surface flex flex-col items-center justify-center gap-3 text-on-surface-variant">
    <Loader2 className="w-6 h-6 animate-spin text-primary-container" />
    <span className="font-body-sm text-body-sm">Loading Stockroom…</span>
  </div>
);

export default function App() {
  return (
    <AuthProvider>
      <InventoryProvider>
        <ToastProvider>
          <BrowserRouter>
            <Suspense fallback={<FullScreenLoader />}>
              <Routes>
                {/* Public Authentication Screen */}
                <Route path="/login" element={<LoginPage />} />

                {/* Authenticated Application Routes Guarded by ProtectedRoute */}
                <Route element={<ProtectedRoute />}>
                  <Route element={<AppLayout />}>
                    <Route path="/" element={<Navigate to="/overview" replace />} />
                    <Route path="/overview" element={<DashboardPage />} />
                    <Route path="/pos" element={<PosPage />} />
                    <Route path="/sales" element={<SalesPage />} />
                    <Route path="/reports" element={<ReportsPage />} />
                    <Route path="/customers" element={<CustomersPage />} />
                    <Route path="/expenses" element={<ExpensesPage />} />
                    <Route path="/suppliers" element={<SuppliersPage />} />
                    <Route path="/purchases" element={<PurchasesPage />} />
                    <Route path="/products" element={<ProductsPage />} />
                    <Route path="/labels" element={<LabelsPage />} />
                    <Route path="/categories" element={<CategoriesPage />} />
                    <Route path="/low-stock" element={<LowStockPage />} />
                    <Route path="/notifications" element={<NotificationsPage />} />
                    <Route path="/transactions" element={<TransactionsPage />} />
                    <Route path="/archived" element={<ArchivedProductsPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ToastProvider>
      </InventoryProvider>
    </AuthProvider>
  );
}
