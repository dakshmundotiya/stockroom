import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { InventoryProvider } from './context/InventoryContext';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';
import DashboardPage from './pages/DashboardPage';
import ProductsPage from './pages/ProductsPage';
import CategoriesPage from './pages/CategoriesPage';
import LowStockPage from './pages/LowStockPage';
import TransactionsPage from './pages/TransactionsPage';
import ArchivedProductsPage from './pages/ArchivedProductsPage';
import SettingsPage from './pages/SettingsPage';
import LoginPage from './pages/LoginPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <AuthProvider>
      <InventoryProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              {/* Public Authentication Screen */}
              <Route path="/login" element={<LoginPage />} />

              {/* Authenticated Application Routes Guarded by ProtectedRoute */}
              <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<Navigate to="/overview" replace />} />
                  <Route path="/overview" element={<DashboardPage />} />
                  <Route path="/products" element={<ProductsPage />} />
                  <Route path="/categories" element={<CategoriesPage />} />
                  <Route path="/low-stock" element={<LowStockPage />} />
                  <Route path="/transactions" element={<TransactionsPage />} />
                  <Route path="/archived" element={<ArchivedProductsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </InventoryProvider>
    </AuthProvider>
  );
}
