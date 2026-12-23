import { apiClient } from './apiClient';

export const specialtyService = {
  // Appeals
  async getAppealsCase(matterId) {
    const res = await apiClient.get(`/appeals/matter/${matterId}`);
    return res?.data;
  },
  async saveAppealsCase(matterId, data) {
    const res = await apiClient.post(`/appeals/matter/${matterId}`, data);
    return res?.data;
  },
  async calculateAppealsDeadlines(matterId, data) {
    const res = await apiClient.post(`/appeals/matter/${matterId}/calculate-deadlines`, data);
    return res?.data;
  },

  // Criminal
  async getCriminalCase(matterId) {
    const res = await apiClient.get(`/criminal/matter/${matterId}`);
    return res?.data;
  },
  async saveCriminalCase(matterId, data) {
    const res = await apiClient.post(`/criminal/matter/${matterId}`, data);
    return res?.data;
  },
  async getCriminalCharges(matterId) {
    const res = await apiClient.get(`/criminal/matter/${matterId}/charges`);
    return Array.isArray(res?.data) ? res.data : [];
  },
  async createCriminalCharge(matterId, data) {
    const res = await apiClient.post(`/criminal/matter/${matterId}/charges`, data);
    return res?.data;
  },
  async updateCriminalCharge(matterId, entryId, data) {
    const res = await apiClient.patch(`/criminal/matter/${matterId}/charges/${entryId}`, data);
    return res?.data;
  },
  async deleteCriminalCharge(matterId, entryId) {
    const res = await apiClient.delete(`/criminal/matter/${matterId}/charges/${entryId}`);
    return res?.data;
  },

  // Evictions
  async getEvictionsCase(matterId) {
    const res = await apiClient.get(`/evictions/matter/${matterId}`);
    return res?.data;
  },
  async saveEvictionsCase(matterId, data) {
    const res = await apiClient.post(`/evictions/matter/${matterId}`, data);
    return res?.data;
  },
  async reviewEvictionClosure(matterId, data) {
    const res = await apiClient.post(`/evictions/matter/${matterId}/closure-review`, data);
    return res?.data;
  },

  // Family Law
  async getFamilyLawCase(matterId) {
    const res = await apiClient.get(`/family-law/matter/${matterId}`);
    return res?.data;
  },
  async saveFamilyLawCase(matterId, data) {
    const res = await apiClient.post(`/family-law/matter/${matterId}`, data);
    return res?.data;
  },
  async getFamilyLawOrders(matterId) {
    const res = await apiClient.get(`/family-law/matter/${matterId}/orders`);
    return Array.isArray(res?.data) ? res.data : [];
  },
  async createFamilyLawOrder(matterId, data) {
    const res = await apiClient.post(`/family-law/matter/${matterId}/orders`, data);
    return res?.data;
  },
  async updateFamilyLawOrder(matterId, entryId, data) {
    const res = await apiClient.patch(`/family-law/matter/${matterId}/orders/${entryId}`, data);
    return res?.data;
  },
  async deleteFamilyLawOrder(matterId, entryId) {
    const res = await apiClient.delete(`/family-law/matter/${matterId}/orders/${entryId}`);
    return res?.data;
  },
};
