import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Store, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

/**
 * Route Guard Component
 * Redirects unauthenticated users to /login and displays a Stitch loading screen while verifying session
 */
export const ProtectedRoute = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary-container text-white flex items-center justify-center shadow-xs animate-pulse">
            <Store className="w-5 h-5 stroke-[2]" />
          </div>
          <div className="flex items-center gap-2 text-on-surface-variant font-label-md">
            <Loader2 className="w-4 h-4 animate-spin text-primary-container" />
            <span>Verifying session...</span>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
