import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import stockService from '../services/stockService';
import settingsService from '../services/settingsService';
import { useAuth } from './AuthContext';

const InventoryContext = createContext(null);

const DEFAULT_SETTINGS = {
  shopName: 'Stockroom Boutique',
  storeAddress: '',
  currency: 'INR',
  defaultLowStockThreshold: 5,
  defaultProductView: 'table',
};

/**
 * Keeps live active inventory summary (for Sidebar Low Stock badge)
 * and persisted store settings synchronized across the entire app.
 */
export const InventoryProvider = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [summary, setSummary] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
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
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshSummary();
      refreshSettings();
    } else {
      setSummary(null);
      setSettings(DEFAULT_SETTINGS);
    }
  }, [isAuthenticated, refreshSummary, refreshSettings]);

  return (
    <InventoryContext.Provider
      value={{
        summary,
        setSummary,
        settings,
        setSettings,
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
