import api from './api';

export const EXPENSE_PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'OTHER', label: 'Other' },
];

export const EXPENSE_PAYMENT_LABELS = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank Transfer',
  OTHER: 'Other',
};

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Employee Salaries',
  'Packaging',
  'Transportation',
  'Marketing',
  'Maintenance',
  'Internet & Telephone',
  'Miscellaneous',
];

export const generateExpenseRequestId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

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

export const expenseService = {
  async getExpenses(params = {}) {
    const response = await api.get('/expenses', {
      params: cleanParams({ ...params, tzOffset: getBrowserTzOffset() }),
    });
    return response.data;
  },

  async getCategories() {
    const response = await api.get('/expenses/categories');
    return response.data;
  },

  async getSummary() {
    const response = await api.get('/expenses/summary', {
      params: { tzOffset: getBrowserTzOffset() },
    });
    return response.data;
  },

  async getExpenseById(id) {
    const response = await api.get(`/expenses/${id}`);
    return response.data;
  },

  async createExpense(payload) {
    const response = await api.post('/expenses', {
      ...payload,
      tzOffset: getBrowserTzOffset(),
    });
    return response.data;
  },

  async updateExpense(id, payload) {
    const response = await api.put(`/expenses/${id}`, {
      ...payload,
      tzOffset: getBrowserTzOffset(),
    });
    return response.data;
  },

  async archiveExpense(id) {
    const response = await api.delete(`/expenses/${id}`);
    return response.data;
  },

  async restoreExpense(id) {
    const response = await api.post(`/expenses/${id}/restore`);
    return response.data;
  },
};

export default expenseService;
