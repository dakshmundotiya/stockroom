import api from './api';

/**
 * Product Catalog API Service
 * Uses the shared Axios instance configured with withCredentials: true
 */
export const productService = {
  /**
   * List products with optional search, category, status, sort, page, and limit params
   */
  async getProducts(params = {}) {
    const cleanParams = {};
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && value !== 'all') {
        cleanParams[key] = value;
      }
    });
    const response = await api.get('/products', { params: cleanParams });
    return response.data;
  },

  /**
   * Get a single product by MongoDB ObjectId
   */
  async getProductById(id) {
    const response = await api.get(`/products/${id}`);
    return response.data;
  },

  /**
   * Create a new product
   */
  async createProduct(payload) {
    const response = await api.post('/products', payload);
    return response.data;
  },

  /**
   * Update an existing product
   */
  async updateProduct(id, payload) {
    const response = await api.put(`/products/${id}`, payload);
    return response.data;
  },

  /**
   * Archive (soft-delete) a product by ID
   */
  async deleteProduct(id) {
    const response = await api.delete(`/products/${id}`);
    return response.data;
  },

  /**
   * Restore an archived product (validates category integrity & SKU uniqueness)
   */
  async restoreProduct(id) {
    const response = await api.post(`/products/${id}/restore`);
    return response.data;
  },

  /**
   * Upload or replace a product image via Cloudinary (multipart/form-data)
   */
  async uploadProductImage(id, file, onUploadProgress) {
    const formData = new FormData();
    formData.append('image', file);
    const response = await api.post(`/products/${id}/image`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress,
    });
    return response.data;
  },

  /**
   * Remove a product's image and clean up its Cloudinary asset
   */
  async deleteProductImage(id) {
    const response = await api.delete(`/products/${id}/image`);
    return response.data;
  },
};

export default productService;
