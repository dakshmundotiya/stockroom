import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import stockService from '../services/stockService';
import settingsService from '../services/settingsService';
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
    } else {
      setSummary(null);
      setSettings(DEFAULT_SETTINGS);
      setSettingsLoaded(false);
    }
  }, [isAuthenticated, refreshSummary, refreshSettings]);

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
