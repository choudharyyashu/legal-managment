import { apiClient } from './apiClient';

export const integrationService = {
  async getStatuses() {
    const res = await apiClient.get('/integrations/status');
    return Array.isArray(res?.data) ? res.data : (res?.data?.data || []);
  },

  async testConnection(providerId, credentials = {}) {
    const res = await apiClient.post(`/integrations/${providerId}/test`, credentials);
    return res?.data?.data || res?.data;
  },

  async saveConfig(providerId, credentials = {}) {
    const res = await apiClient.post(`/integrations/${providerId}/config`, credentials);
    return res?.data?.data || res?.data;
  },

  async lawPayTestCharge(payload) {
    const res = await apiClient.post('/integrations/lawpay/sandbox/charge', payload);
    return res?.data?.data || res?.data;
  },

  async disconnect(providerId) {
    const res = await apiClient.post(`/integrations/${providerId}/disconnect`);
    return res?.data?.data || res?.data;
  },

  async startOAuth(providerId, redirectUri) {
    const query = redirectUri ? `?redirectUri=${encodeURIComponent(redirectUri)}` : '';
    const res = await apiClient.get(`/integrations/oauth/${providerId}/authorize${query}`);
    return res?.data?.data || res?.data;
  },

  async syncM365Emails(payload = {}) {
    const res = await apiClient.post('/integrations/m365/sync-emails', payload);
    return res?.data?.data || res?.data;
  },

  async importTimingActivities(payload = {}) {
    const res = await apiClient.post('/integrations/timing/import', payload);
    return res?.data?.data || res?.data;
  },

  async syncMatterDocuments(providerId, matterId) {
    const res = await apiClient.post(`/integrations/${providerId}/sync-matter/${matterId}`, {});
    return res?.data?.data || res?.data;
  },

  async syncUpcomingCalendar() {
    const res = await apiClient.post('/integrations/m365/calendar/sync-upcoming', {});
    return res?.data?.data || res?.data;
  },

  async enableLiveNotifications(notificationUrl) {
    const res = await apiClient.post('/integrations/m365/subscriptions/ensure', notificationUrl ? { notificationUrl } : {});
    return res?.data?.data || res?.data;
  },

  async syncCosmolexMatter(matterId) {
    const res = await apiClient.post(`/integrations/cosmolex/matters/${matterId}/sync`, {});
    return res?.data?.data || res?.data;
  },

  async reconcileCosmolexMatter(matterId) {
    const res = await apiClient.get(`/integrations/cosmolex/reconcile/${matterId}`);
    return res?.data?.data || res?.data;
  },

  async getSyncLogs(providerId) {
    const query = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    const res = await apiClient.get(`/integrations/sync-logs${query}`);
    return res?.data?.data || res?.data;
  },
};
