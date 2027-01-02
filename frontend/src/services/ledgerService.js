import { apiClient } from './apiClient';

export const ledgerService = {
  async getAccounts(params = {}) {
    const res = await apiClient.get('/ledger/accounts', params);
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.data?.accounts)) return res.data.accounts;
    return [];
  },

  async createAccount(data) {
    const res = await apiClient.post('/ledger/accounts', data);
    return res?.data?.account || res?.data;
  },

  async getJournals(params = {}) {
    const res = await apiClient.get('/ledger/journals', params);
    // The API sends the page numbers beside the list, not inside it
    return { journals: Array.isArray(res?.data) ? res.data : (res?.data?.journals || []), pagination: res?.pagination || res?.data?.pagination || {} };
  },

  async getJournalById(id) {
    const res = await apiClient.get(`/ledger/journals/${id}`);
    return res?.data?.journal || res?.data;
  },

  async createJournal(data) {
    const res = await apiClient.post('/ledger/journals', data);
    return res?.data?.journal || res?.data;
  },

  async getProfitAndLoss(params) {
    const res = await apiClient.get('/ledger/profit-and-loss', params);
    return res?.data;
  },

  async getBalanceSheet(params = {}) {
    const res = await apiClient.get('/ledger/balance-sheet', params);
    return res?.data;
  },

  async getTrialBalance(params = {}) {
    const res = await apiClient.get('/ledger/trial-balance', params);
    return res?.data;
  },
};
