import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import stockService from '../services/stockService';
import { useAuth } from './AuthContext';

const InventoryContext = createContext(null);

/**
 * Keeps live active inventory summary (including Low Stock & Out of Stock counts)
 * synchronized across the Sidebar badge and pages after mutations.
 */
export const InventoryProvider = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [summary, setSummary] = useState(null);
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
      // Keep previous summary quietly if background refresh fails
      return null;
    } finally {
      setIsLoadingSummary(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshSummary();
    } else {
      setSummary(null);
    }
  }, [isAuthenticated, refreshSummary]);

  return (
    <InventoryContext.Provider
      value={{
        summary,
        setSummary,
        isLoadingSummary,
        refreshSummary,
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
