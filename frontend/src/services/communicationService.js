import { apiClient } from './apiClient';

export const communicationService = {
  async getCommunications(params = {}) {
    const res = await apiClient.get('/communications', params);
    return res?.data;
  },

  async createCommunication(data) {
    const res = await apiClient.post('/communications', data);
    return res?.data;
  },

  async getUnmatchedQueue() {
    const res = await apiClient.get('/communications/unmatched');
    return res?.data;
  },

  async matchCommunication(id, data) {
    const res = await apiClient.post(`/communications/unmatched/${id}/match`, data);
    return res?.data;
  },

  async ingestCommunication(payload) {
    const res = await apiClient.post('/communications/ingest', payload);
    return res?.data;
  },

  async reviewAndRecordBilling(communicationId, reviewPayload) {
    const res = await apiClient.post(`/communications/${communicationId}/review-billing`, reviewPayload);
    return res?.data;
  },

  async sendTwilioSms(to, message, options = {}) {
    const res = await apiClient.post('/integrations/twilio/send-sms', { to, message, ...options });
    return res?.data;
  },

  async initiateTwilioCall(to, options = {}) {
    const res = await apiClient.post('/integrations/twilio/call', { to, ...options });
    return res?.data;
  },
};
