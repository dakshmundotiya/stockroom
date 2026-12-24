import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import authService from '../services/authService';

const AuthContext = createContext(null);

export const PRODUCTS_VIEW_STORAGE_KEY = 'stockroom_products_view';

const clearSessionViewPreference = () => {
  try {
    sessionStorage.removeItem(PRODUCTS_VIEW_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  /**
   * Check current session on mount via GET /api/auth/me
   */
  const checkAuth = useCallback(async () => {
    try {
      setIsLoading(true);
      const data = await authService.getMe();
      if (data && data.user) {
        setUser(data.user);
        setIsAuthenticated(true);
      } else {
        setUser(null);
        setIsAuthenticated(false);
      }
    } catch (error) {
      setUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Listen for global session expiration events (from API interceptor)
  useEffect(() => {
    const handleSessionExpired = () => {
      clearSessionViewPreference();
      setUser(null);
      setIsAuthenticated(false);
    };

    window.addEventListener('stockroom:session-expired', handleSessionExpired);
    return () => {
      window.removeEventListener('stockroom:session-expired', handleSessionExpired);
    };
  }, []);

  /**
   * Sign in with credentials
   */
  const login = async (email, password) => {
    const data = await authService.login(email, password);
    if (data && data.user) {
      setUser(data.user);
      setIsAuthenticated(true);
    }
    return data;
  };

  /**
   * Sign out and clear state
   */
  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      clearSessionViewPreference();
      setUser(null);
      setIsAuthenticated(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoading,
        login,
        logout,
        checkAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
