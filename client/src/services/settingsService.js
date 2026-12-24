import api from './api';

export const settingsService = {
  async getSettings() {
    const response = await api.get('/settings');
    return response.data;
  },

  async updateSettings(payload) {
    const response = await api.put('/settings', payload);
    return response.data;
  },

  async updateAccount(payload) {
    const response = await api.put('/settings/account', payload);
    return response.data;
  },
};

export default settingsService;
