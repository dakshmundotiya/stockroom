import api from './api';

export const notificationService = {
  async getNotifications({ status = 'all', type = 'all', page = 1, limit = 20 } = {}) {
    const response = await api.get('/notifications', {
      params: { status, type, page, limit },
    });
    return response.data;
  },

  async getUnreadCount() {
    const response = await api.get('/notifications/unread-count');
    return response.data;
  },

  async markAsRead(id) {
    const response = await api.patch(`/notifications/${encodeURIComponent(id)}/read`);
    return response.data;
  },

  async markAllAsRead() {
    const response = await api.patch('/notifications/read-all');
    return response.data;
  },
};

export default notificationService;
