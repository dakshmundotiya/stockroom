import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import stockService from '../services/stockService';
import settingsService from '../services/settingsService';
import notificationService from '../services/notificationService';
import { useAuth } from './AuthContext';
import {
  normalizeCurrency,
  getCurrencyMeta,
  formatCurrency as formatCurrencyValue,
  formatCompactCurrency as formatCompactCurrencyValue,
  formatNumber as formatNumberValue,
} from '../utils/currency';

const InventoryContext = createContext(null);

const DEFAULT_SETTINGS = {
  shopName: 'Stockroom Boutique',
  storeAddress: '',
  currency: 'INR',
  defaultLowStockThreshold: 5,
  defaultProductView: 'table',
};

/**
 * Keeps live active inventory summary (for Sidebar Low Stock badge),
 * persisted store settings, and reactive currency formatting synchronized across the app.
 */
export const InventoryProvider = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [summary, setSummary] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  const refreshUnreadCount = useCallback(async () => {
    if (!isAuthenticated) {
      setUnreadNotificationCount(0);
      return null;
    }
    try {
      const res = await notificationService.getUnreadCount();
      const count = Number(res?.data?.unreadCount);
      if (Number.isFinite(count) && count >= 0) {
        setUnreadNotificationCount(count);
        return count;
      }
      return null;
    } catch {
      return null;
    }
  }, [isAuthenticated]);

  const refreshSummary = useCallback(async () => {
    if (!isAuthenticated) {
      setSummary(null);
      return null;
    }
    try {
      setIsLoadingSummary(true);
      const res = await stockService.getStockSummary();
      if (res?.data) {
        setSummary(res.data);
        return res.data;
      }
      return null;
    } catch {
      return null;
    } finally {
      setIsLoadingSummary(false);
    }
  }, [isAuthenticated]);

  const refreshSettings = useCallback(async () => {
    if (!isAuthenticated) {
      setSettings(DEFAULT_SETTINGS);
      setSettingsLoaded(false);
      return null;
    }
    try {
      const res = await settingsService.getSettings();
      if (res?.data) {
        setSettings(res.data);
        return res.data;
      }
      return null;
    } catch {
      return null;
    } finally {
      setSettingsLoaded(true);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshSummary();
      refreshSettings();
      refreshUnreadCount();
    } else {
      setSummary(null);
      setSettings(DEFAULT_SETTINGS);
      setSettingsLoaded(false);
      setUnreadNotificationCount(0);
    }
  }, [isAuthenticated, refreshSummary, refreshSettings, refreshUnreadCount]);

  // Single centralized periodic poll for unread notification count (60s, paused when tab hidden)
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshUnreadCount();
      }
    }, 60000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshUnreadCount();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isAuthenticated, refreshUnreadCount]);

  // Keep browser tab title aligned with the persisted store name
  useEffect(() => {
    if (isAuthenticated && settings?.shopName) {
      document.title = `${settings.shopName} — Stockroom`;
    } else {
      document.title = 'Stockroom — Inventory Management';
    }
  }, [isAuthenticated, settings?.shopName]);

  const currency = normalizeCurrency(settings?.currency);
  const currencyMeta = useMemo(() => getCurrencyMeta(currency), [currency]);

  const formatCurrency = useCallback(
    (value, options) => formatCurrencyValue(value, currency, options),
    [currency]
  );

  const formatCompactCurrency = useCallback(
    (value) => formatCompactCurrencyValue(value, currency),
    [currency]
  );

  const formatNumber = useCallback(
    (value) => formatNumberValue(value, currency),
    [currency]
  );

  return (
    <InventoryContext.Provider
      value={{
        summary,
        setSummary,
        settings,
        setSettings,
        settingsLoaded,
        currency,
        currencyMeta,
        formatCurrency,
        formatCompactCurrency,
        formatNumber,
        isLoadingSummary,
        refreshSummary,
        refreshSettings,
        unreadNotificationCount,
        setUnreadNotificationCount,
        refreshUnreadCount,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
};

export const useInventory = () => {
  const context = useContext(InventoryContext);
  if (!context) {
    throw new Error('useInventory must be used within an InventoryProvider');
  }
  return context;
};

export default InventoryContext;
