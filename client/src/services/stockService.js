import api from './api';

export const STOCK_REASONS = [
  'Purchase / New stock',
  'Damaged goods',
  'Customer return',
  'Supplier return',
  'Stock correction',
  'Other',
];

export const TRANSACTION_TYPE_OPTIONS = [
  { value: 'all', label: 'All Types' },
  { value: 'SALE', label: 'Sale' },
  { value: 'PURCHASE', label: 'Purchase' },
  { value: 'OPENING_BALANCE', label: 'Opening Balance' },
  { value: 'STOCK_ADDED', label: 'Stock Added' },
  { value: 'STOCK_REMOVED', label: 'Stock Removed' },
  { value: 'MANUAL_ADJUSTMENT', label: 'Set Quantity' },
];

export const stockService = {
  /**
   * Adjust stock atomically (creates immutable StockTransaction on backend)
   */
  async adjustStock(productId, payload) {
    const response = await api.post(`/products/${productId}/stock`, payload);
    return response.data;
  },

  /**
   * Fetch global immutable transaction ledger with optional filters
   */
  async getTransactions(params = {}) {
    const cleanParams = {};
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && value !== 'all') {
        cleanParams[key] = value;
      }
    });
    const response = await api.get('/stock/transactions', { params: cleanParams });
    return response.data;
  },

  /**
   * Fetch product-specific transaction history (works even for archived products)
   */
  async getProductTransactions(productId, params = {}) {
    const response = await api.get(`/products/${productId}/transactions`, { params });
    return response.data;
  },

  /**
   * Fetch live active inventory totals & valuations
   */
  async getStockSummary() {
    const response = await api.get('/stock/summary');
    return response.data;
  },
};

export default stockService;
