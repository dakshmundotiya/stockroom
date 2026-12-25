import api from './api';

const cleanParams = (params = {}) => {
  const clean = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      clean[key] = value;
    }
  });
  return clean;
};

export const customerService = {
  async getCustomers(params = {}) {
    const response = await api.get('/customers', { params: cleanParams(params) });
    return response.data;
  },

  async getSummary() {
    const response = await api.get('/customers/summary');
    return response.data;
  },

  async checkPhoneDuplicate(phone, excludeId = '') {
    const response = await api.get('/customers/check-phone', {
      params: cleanParams({ phone, excludeId }),
    });
    return response.data;
  },

  async getCustomerById(id) {
    const response = await api.get(`/customers/${id}`);
    return response.data;
  },

  async getCustomerSales(id, params = {}) {
    const response = await api.get(`/customers/${id}/sales`, {
      params: cleanParams({ ...params, tzOffset: new Date().getTimezoneOffset() }),
    });
    return response.data;
  },

  async createCustomer(payload) {
    const response = await api.post('/customers', payload);
    return response.data;
  },

  async updateCustomer(id, payload) {
    const response = await api.put(`/customers/${id}`, payload);
    return response.data;
  },

  async archiveCustomer(id) {
    const response = await api.delete(`/customers/${id}`);
    return response.data;
  },

  async restoreCustomer(id) {
    const response = await api.post(`/customers/${id}/restore`);
    return response.data;
  },
};

export default customerService;
