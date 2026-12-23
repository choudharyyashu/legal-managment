import { apiClient } from './apiClient';

export const probateService = {
  async getProbateCase(matterId) {
    const res = await apiClient.get(`/probate/matter/${matterId}`);
    return res?.data;
  },

  async saveProbateCase(matterId, data) {
    const res = await apiClient.post(`/probate/matter/${matterId}`, data);
    return res?.data;
  },

  async getBeneficiaries(matterId) {
    const res = await apiClient.get(`/probate/matter/${matterId}/beneficiaries`);
    return res?.data;
  },

  async createBeneficiary(matterId, data) {
    const res = await apiClient.post(`/probate/matter/${matterId}/beneficiaries`, data);
    return res?.data;
  },

  async updateBeneficiary(matterId, entryId, data) {
    const res = await apiClient.patch(`/probate/matter/${matterId}/beneficiaries/${entryId}`, data);
    return res?.data;
  },

  async deleteBeneficiary(matterId, entryId) {
    const res = await apiClient.delete(`/probate/matter/${matterId}/beneficiaries/${entryId}`);
    return res?.data;
  },

  async getAssets(matterId) {
    const res = await apiClient.get(`/probate/matter/${matterId}/assets`);
    return res?.data;
  },

  async createAsset(matterId, data) {
    const res = await apiClient.post(`/probate/matter/${matterId}/assets`, data);
    return res?.data;
  },

  async updateAsset(matterId, entryId, data) {
    const res = await apiClient.patch(`/probate/matter/${matterId}/assets/${entryId}`, data);
    return res?.data;
  },

  async deleteAsset(matterId, entryId) {
    const res = await apiClient.delete(`/probate/matter/${matterId}/assets/${entryId}`);
    return res?.data;
  },
};
