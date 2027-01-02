import { apiClient } from './apiClient';

export const expenseService = {
  async getExpenses(params = {}) {
    const res = await apiClient.get('/expenses', params);
    const expenses = Array.isArray(res?.data) ? res.data : (res?.data?.expenses || []);
    return { expenses, pagination: res?.pagination || res?.data?.pagination || {} };
  },

  async getExpenseById(id) {
    const res = await apiClient.get(`/expenses/${id}`);
    return res?.data?.expense;
  },

  async createExpense(data) {
    try {
      const res = await apiClient.post('/expenses', data);
      return res?.data?.expense;
    } catch (err) {
      // Only a person knows whether the same figures are the same cost or a second one.
      if (err?.code !== 'DUPLICATE_EXPENSE' || data.confirmDuplicate) throw err;
      if (!window.confirm(`${err.message}\n\nIs this a second, separate expense that should be added too?`)) throw new Error('The expense was not added again.');
      return this.createExpense({ ...data, confirmDuplicate: true });
    }
  },

  async updateExpense(id, data) {
    const res = await apiClient.put(`/expenses/${id}`, data);
    return res?.data?.expense;
  },

  async deleteExpense(id) {
    const res = await apiClient.delete(`/expenses/${id}`);
    return res?.data;
  },
};
