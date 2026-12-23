import { apiClient } from './apiClient';

export const piService = {
  async getIncident(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/incident`);
    return res?.data;
  },

  async saveIncident(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/incident`, data);
    return res?.data;
  },

  async getProviders(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/providers`);
    return res?.data;
  },

  async addProvider(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/providers`, data);
    return res?.data;
  },

  async updateProvider(matterId, providerId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/providers/${providerId}`, data);
    return res?.data;
  },

  async getInsurance(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/insurance`);
    return res?.data;
  },

  async createInsurance(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/insurance`, data);
    return res?.data;
  },

  async updateInsurance(matterId, policyId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/insurance/${policyId}`, data);
    return res?.data;
  },

  async getDemands(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/demands`);
    return res?.data;
  },

  async createDemand(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/demands`, data);
    return res?.data;
  },

  async updateDemand(matterId, demandId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/demands/${demandId}`, data);
    return res?.data;
  },

  async getWorkflowTasks(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/workflow/tasks`);
    return res?.data;
  },

  async signAuthorization(matterId, requestId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/records-requests/${requestId}/sign-authorization`, data);
    return res?.data;
  },

  async updateRecordRequestStatus(matterId, requestId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/records-requests/${requestId}/status`, data);
    return res?.data;
  },

  async markRecordsIncomplete(requestId, data, matterId) {
    const url = matterId
      ? `/pi/matters/${matterId}/records-requests/${requestId}/incomplete`
      : `/pi/records-requests/${requestId}/incomplete`;
    const res = await apiClient.post(url, data);
    return res?.data;
  },

  async getLiens(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/liens`);
    return res?.data;
  },

  async createLien(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/liens`, data);
    return res?.data;
  },

  async updateLien(matterId, lienId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/liens/${lienId}`, data);
    return res?.data;
  },

  async getDamages(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/damages`);
    return res?.data;
  },

  async createDamage(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/damages`, data);
    return res?.data;
  },

  async updateDamage(matterId, damageId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/damages/${damageId}`, data);
    return res?.data;
  },

  async deleteDamage(matterId, damageId) {
    const res = await apiClient.delete(`/pi/matters/${matterId}/damages/${damageId}`);
    return res?.data;
  },

  async getTreatmentBills(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/treatment-bills`);
    return res?.data;
  },

  async createTreatmentBill(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/treatment-bills`, data);
    return res?.data;
  },

  async updateTreatmentBill(matterId, billId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/treatment-bills/${billId}`, data);
    return res?.data;
  },

  async addTreatmentBillPayment(matterId, billId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/treatment-bills/${billId}/payments`, data);
    return res?.data;
  },

  async reverseTreatmentBillPayment(matterId, billId, paymentId, reason) {
    const res = await apiClient.post(`/pi/matters/${matterId}/treatment-bills/${billId}/payments/${paymentId}/reverse`, { reason });
    return res?.data;
  },

  async getSettlements(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/settlements`);
    return res?.data;
  },

  async createSettlement(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/settlements`, data);
    return res?.data;
  },

  async executeSettlement(matterId, versionId, data = {}) {
    const res = await apiClient.post(`/pi/matters/${matterId}/settlements/${versionId}/execute`, data);
    return res?.data;
  },

  async getVendors() {
    const res = await apiClient.get('/pi/vendors');
    return res?.data;
  },

  async createVendor(data) {
    const res = await apiClient.post('/pi/vendors', data);
    return res?.data;
  },

  async getVendorAssignments(matterId) {
    const res = await apiClient.get(`/pi/matters/${matterId}/vendors`);
    return res?.data;
  },

  async updateVendorAssignment(matterId, assignmentId, data) {
    const res = await apiClient.patch(`/pi/matters/${matterId}/vendors/${assignmentId}`, data);
    return res?.data;
  },

  async createVendorAssignment(matterId, data) {
    const res = await apiClient.post(`/pi/matters/${matterId}/vendors`, data);
    return res?.data;
  },

  async getDashboardMetrics() {
    const res = await apiClient.get('/pi/dashboard-metrics');
    return res?.data;
  },
};
