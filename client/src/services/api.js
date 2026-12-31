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

// Response interceptor to catch unexpected 401s and read-only demo rejections
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const errorCode = error.response?.data?.error;

    if (status === 401) {
      const url = error.config?.url || '';
      const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/me') || url.includes('/auth/demo');
      if (!isAuthEndpoint && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('stockroom:session-expired', {
            detail: { message: 'Your session has expired. Please sign in again.' },
          })
        );
      }
    } else if (status === 403 && errorCode === 'DemoReadOnly' && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('stockroom:demo-readonly', {
          detail: { message: 'This is a read-only demo. Changes cannot be saved.' },
        })
      );
    }

    return Promise.reject(error);
  }
);

export default api;
