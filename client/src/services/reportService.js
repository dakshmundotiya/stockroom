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

const extractFilename = (headers, fallback) => {
  const disp = headers?.['content-disposition'] || headers?.['Content-Disposition'] || '';
  const match = /filename="?([^";]+)"?/i.exec(disp);
  return match ? match[1] : fallback;
};

export const reportService = {
  async getSalesReport(params = {}) {
    const response = await api.get('/reports/sales', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getBestSellersReport(params = {}) {
    const response = await api.get('/reports/best-sellers', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getInventoryReport(params = {}) {
    const response = await api.get('/reports/inventory', {
      params: cleanParams(params),
    });
    return response.data;
  },

  async getStockMovementsReport(params = {}) {
    const response = await api.get('/reports/stock-movements', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getCustomersReport(params = {}) {
    const response = await api.get('/reports/customers', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getProfitReport(params = {}) {
    const response = await api.get('/reports/profit', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getGstReport(params = {}) {
    const response = await api.get('/reports/gst', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  /**
   * Download filtered CSV via authenticated Axios Blob request (keeps JWT cookie HTTP-only).
   */
  async downloadCsv(dataset, params = {}) {
    try {
      const response = await api.get(`/reports/export/${dataset}`, {
        params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
        responseType: 'blob',
      });

      const filename = extractFilename(
        response.headers,
        `stockroom-${dataset}.csv`
      );
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      return filename;
    } catch (err) {
      // Unwrap JSON error message from Blob error responses (e.g., 413 ExportLimitExceeded)
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          const wrapped = new Error(parsed.message || 'CSV export failed.');
          wrapped.status = err.response.status;
          wrapped.error = parsed.error;
          throw wrapped;
        } catch (parseErr) {
          if (parseErr.status) throw parseErr;
        }
      }
      throw err;
    }
  },
};

export default reportService;
