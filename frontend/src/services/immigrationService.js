import { apiClient } from './apiClient';

export const immigrationService = {
  async getImmigrationCase(matterId) {
    const res = await apiClient.get(`/immigration/matter/${matterId}`);
    return res?.data;
  },

  async saveImmigrationCase(matterId, data) {
    const res = await apiClient.post(`/immigration/matter/${matterId}`, data);
    return res?.data;
  },

  async getReceipts(matterId) {
    const res = await apiClient.get(`/immigration/matter/${matterId}/receipts`);
    return res?.data;
  },

  async createReceipt(matterId, data) {
    const res = await apiClient.post(`/immigration/matter/${matterId}/receipts`, data);
    return res?.data;
  },

  async updateReceipt(matterId, entryId, data) {
    const res = await apiClient.patch(`/immigration/matter/${matterId}/receipts/${entryId}`, data);
    return res?.data;
  },

  async deleteReceipt(matterId, entryId) {
    const res = await apiClient.delete(`/immigration/matter/${matterId}/receipts/${entryId}`);
    return res?.data;
  },

  async getParties(matterId) {
    const res = await apiClient.get(`/immigration/matter/${matterId}/parties`);
    return res?.data;
  },

  async createParty(matterId, data) {
    const res = await apiClient.post(`/immigration/matter/${matterId}/parties`, data);
    return res?.data;
  },

  async updateParty(matterId, partyId, data) {
    const res = await apiClient.patch(`/immigration/matter/${matterId}/parties/${partyId}`, data);
    return res?.data;
  },

  async deleteParty(matterId, entryId) {
    const res = await apiClient.delete(`/immigration/matter/${matterId}/parties/${entryId}`);
    return res?.data;
  },
};
