import { apiClient } from './apiClient';

export const notificationService = {
  async getPreferences() {
    const res = await apiClient.get('/notifications/preferences');
    return res?.data;
  },

  async updatePreferences(data) {
    const res = await apiClient.put('/notifications/preferences', data);
    return res?.data;
  },

  async resetPreferences() {
    const res = await apiClient.post('/notifications/preferences/reset');
    return res?.data;
  },

  /** Conflict check outcomes, client messages and client uploads, already filtered by the user's preferences. */
  async getAlerts() {
    const res = await apiClient.get('/notifications/alerts');
    return res?.data?.alerts || [];
  },

  async getFeedReadState() {
    const res = await apiClient.get('/notifications/feed-state');
    return res?.data?.readIds || [];
  },

  async markFeedRead(ids) {
    const res = await apiClient.post('/notifications/feed/read', { ids });
    return res?.data?.readIds || [];
  },
};
