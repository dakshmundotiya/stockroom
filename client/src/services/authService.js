import api from './api';

/**
 * Authentication API Service
 * Interacts with /api/auth endpoints using secure HTTP-only cookies
 */
export const authService = {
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
