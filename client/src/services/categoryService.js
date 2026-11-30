import api from './api';

/**
 * Category API Service
 * Handles CRUD operations for merchandise taxonomy classifications
 */
export const categoryService = {
  /**
   * Fetch all categories with live product count
   * @returns {Promise<Array>} List of categories
   */
  async getCategories() {
    const response = await api.get('/categories');
    return response.data;
  },

  /**
   * Fetch a single category by ID
   * @param {string} id - Category ObjectId
   * @returns {Promise<Object>} Category detail
   */
  async getCategoryById(id) {
    const response = await api.get(`/categories/${id}`);
    return response.data;
  },

  /**
   * Create a new category
   * @param {Object} data - { name, description }
   * @returns {Promise<Object>} Created category
   */
  async createCategory(data) {
    const response = await api.post('/categories', data);
    return response.data;
  },

  /**
   * Update category name or description
   * @param {string} id - Category ObjectId
   * @param {Object} data - { name, description }
   * @returns {Promise<Object>} Updated category
   */
  async updateCategory(id, data) {
    const response = await api.put(`/categories/${id}`, data);
    return response.data;
  },

  /**
   * Delete an unused category
   * @param {string} id - Category ObjectId
   * @returns {Promise<Object>} Deletion result
   */
  async deleteCategory(id) {
    const response = await api.delete(`/categories/${id}`);
    return response.data;
  },
};

export default categoryService;
