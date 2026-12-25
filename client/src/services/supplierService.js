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

export const supplierService = {
  async getSuppliers(params = {}) {
    const response = await api.get('/suppliers', { params: cleanParams(params) });
    return response.data;
  },

  async getSupplierById(id) {
    const response = await api.get(`/suppliers/${id}`);
    return response.data;
  },

  async getSupplierPurchases(id, params = {}) {
    const response = await api.get(`/suppliers/${id}/purchases`, { params: cleanParams(params) });
    return response.data;
  },

  async createSupplier(payload) {
    const response = await api.post('/suppliers', payload);
    return response.data;
  },

  async updateSupplier(id, payload) {
    const response = await api.put(`/suppliers/${id}`, payload);
    return response.data;
  },

  async archiveSupplier(id) {
    const response = await api.delete(`/suppliers/${id}`);
    return response.data;
  },

  async restoreSupplier(id) {
    const response = await api.post(`/suppliers/${id}/restore`);
    return response.data;
  },
};

export default supplierService;
