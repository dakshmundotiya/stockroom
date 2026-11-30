import axios from 'axios';

/**
 * Standard Axios API client instance
 * Enforces HTTP-only credentials (cookies) on all requests
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

export default api;
