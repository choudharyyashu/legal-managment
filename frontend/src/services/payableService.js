import { apiClient } from './apiClient';

export const payableService = {
  async getBills(params = {}) {
    const res = await apiClient.get('/payables/bills', params);
    return res?.data;
  },
  async getAging() {
    const res = await apiClient.get('/payables/aging');
    return res?.data;
  },
  async createBill(data) {
    const res = await apiClient.post('/payables/bills', data);
    return res?.data;
  },
  async recordPayment(billId, data) {
    const res = await apiClient.post(`/payables/bills/${billId}/payments`, data);
    return res?.data;
  },
  async voidPayment(billId, paymentId, reason) {
    const res = await apiClient.post(`/payables/bills/${billId}/payments/${paymentId}/void`, { reason });
    return res?.data;
  },
  async voidBill(billId, reason) {
    const res = await apiClient.post(`/payables/bills/${billId}/void`, { reason });
    return res?.data;
  },
};
