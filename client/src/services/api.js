import axios from 'axios';

/**
 * Standard Axios API client instance
 * Enforces HTTP-only credentials (cookies) on all requests
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Response interceptor to catch unexpected 401s (e.g. session expired mid-session)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      const url = error.config?.url || '';
      const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/me');
      if (!isAuthEndpoint && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('stockroom:session-expired', {
            detail: { message: 'Your session has expired. Please sign in again.' },
          })
        );
      }
    }
    return Promise.reject(error);
  }
);

export default api;
