import api from './api';

/**
 * Dashboard & Inventory Analytics API Service
 * Consumes backend-calculated metrics — zero duplicate valuation math on the client.
 */
export const dashboardService = {
  async getStats() {
    const response = await api.get('/dashboard/stats');
    return response.data;
  },

  async getOverview() {
    const response = await api.get('/dashboard/overview', {
      params: { tzOffset: new Date().getTimezoneOffset() },
    });
    return response.data;
  },
};

export default dashboardService;
