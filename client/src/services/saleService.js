import api from './api';

export const PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'OTHER', label: 'Other' },
];

export const PAYMENT_METHOD_FILTER_OPTIONS = [
  { value: 'all', label: 'All Payments' },
  ...PAYMENT_METHODS,
];

export const PAYMENT_METHOD_LABELS = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  OTHER: 'Other',
};

export const generateClientRequestId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const saleService = {
  /**
   * Complete a fully paid POS sale atomically (deducts stock & creates SALE ledger entries)
   */
  async createSale(payload) {
    const response = await api.post('/sales', payload);
    return response.data;
  },

  /**
   * List completed sales with invoice/customer search, payment & date filters, and pagination
   */
  async getSales(params = {}) {
    const cleanParams = {};
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && value !== 'all') {
        cleanParams[key] = value;
      }
    });
    const response = await api.get('/sales', { params: cleanParams });
    return response.data;
  },

  /**
   * Fetch a single completed sale / invoice by ID
   */
  async getSaleById(id) {
    const response = await api.get(`/sales/${id}`);
    return response.data;
  },

  /**
   * Fetch live today's sales summary & recent sales
   */
  async getSalesSummary() {
    const response = await api.get('/sales/summary');
    return response.data;
  },
};

export default saleService;
