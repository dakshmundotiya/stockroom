import api from './api';

const cleanParams = (params = {}) => {
  const out = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      out[key] = value;
    }
  });
  return out;
};

const getBrowserTzOffset = () => new Date().getTimezoneOffset();

export const generateReceiveRequestId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rcv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const PURCHASE_STATUS_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'RECEIVED', label: 'Received' },
];

export const purchaseService = {
  async getPurchases(params = {}) {
    const response = await api.get('/purchases', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getPurchaseSummary() {
    const response = await api.get('/purchases/summary');
    return response.data;
  },

  async getPurchaseById(id) {
    const response = await api.get(`/purchases/${id}`);
    return response.data;
  },

  async createPurchase(payload) {
    const response = await api.post('/purchases', payload);
    return response.data;
  },

  async updatePurchase(id, payload) {
    const response = await api.put(`/purchases/${id}`, payload);
    return response.data;
  },

  async deletePurchase(id) {
    const response = await api.delete(`/purchases/${id}`);
    return response.data;
  },

  async receivePurchase(id, receiveRequestId) {
    const response = await api.post(`/purchases/${id}/receive`, {
      receiveRequestId,
    });
    return response.data;
  },
};

export default purchaseService;
