import api from './api';

/**
 * Authentication API Service
 * Interacts with /api/auth endpoints using secure HTTP-only cookies
 */
export const authService = {
  /**
   * Fetch public non-sensitive auth configuration (demo availability / link)
   */
  async getConfig() {
    const response = await api.get('/auth/config');
    return response.data;
  },

  /**
   * Log in with email and password
   * @param {string} email
   * @param {string} password
   */
  async login(email, password) {
    const response = await api.post('/auth/login', { email, password });
    return response.data;
  },

  /**
   * Enter short-lived read-only demo session (available only on demo service)
   */
  async loginDemo() {
    const response = await api.post('/auth/demo');
    return response.data;
  },

  /**
   * Log out and clear session cookie
   */
  async logout() {
    const response = await api.post('/auth/logout');
    return response.data;
  },

  /**
   * Check session cookie validity and retrieve current user
   */
  async getMe() {
    const response = await api.get('/auth/me');
    return response.data;
  },
};

export default authService;
