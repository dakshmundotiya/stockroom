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

const DEFAULT_AUTH_CONFIG = {
  demoEnabled: false,
  demoMode: false,
  demoUrl: null,
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [authConfig, setAuthConfig] = useState(DEFAULT_AUTH_CONFIG);
  const [isConfigLoading, setIsConfigLoading] = useState(true);

  /**
   * Fetch public non-sensitive auth configuration (demo availability / link)
   */
  const loadAuthConfig = useCallback(async () => {
    try {
      setIsConfigLoading(true);
      const res = await authService.getConfig();
      const data = res?.data;
      setAuthConfig({
        demoEnabled: Boolean(data?.demoEnabled),
        demoMode: Boolean(data?.demoMode),
        demoUrl: typeof data?.demoUrl === 'string' && data.demoUrl.trim() ? data.demoUrl.trim() : null,
      });
    } catch {
      setAuthConfig(DEFAULT_AUTH_CONFIG);
    } finally {
      setIsConfigLoading(false);
    }
  }, []);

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
    loadAuthConfig();
  }, [checkAuth, loadAuthConfig]);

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
   * Enter read-only demo session on the dedicated demo service
   */
  const loginDemo = async () => {
    const data = await authService.loginDemo();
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

  const isDemoMode = Boolean(
    user?.isDemo === true || user?.role === 'demo' || authConfig.demoMode === true
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoading,
        isDemoMode,
        authConfig,
        isConfigLoading,
        login,
        loginDemo,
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
