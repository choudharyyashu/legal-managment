import { apiClient } from './apiClient';

export const trustService = {
  async getLedgers(params = {}) {
    const res = await apiClient.get('/trust/ledgers', params);
    const ledgers = Array.isArray(res?.data) ? res.data : (res?.data?.ledgers || []);
    return { ledgers, pagination: res?.pagination || res?.data?.pagination || {} };
  },

  async getLedgerById(id) {
    const res = await apiClient.get(`/trust/ledgers/${id}`);
    return res?.data?.ledger;
  },

  async deposit(data) {
    const res = await apiClient.post('/trust/deposits', data);
    return res?.data;
  },

  async disburse(data) {
    const res = await apiClient.post('/trust/disbursements', data);
    return res?.data;
  },

  async reverseTransaction(transactionId, reason) {
    const res = await apiClient.post(`/trust/transactions/${transactionId}/reverse`, { reason });
    return res?.data;
  },

  /** Moves trust money between two matters of the same client. */
  async transfer(data) {
    const res = await apiClient.post('/trust/transfers', data);
    return res?.data;
  },

  /** { required, minAmount, available }: whether payments out of trust wait for a second person. */
  async getApprovalPolicy() {
    const res = await apiClient.get('/trust/approval-policy');
    return res?.data;
  },

  async setApprovalPolicy(data) {
    const res = await apiClient.put('/trust/approval-policy', data);
    return res?.data;
  },

  async getRequests(params = {}) {
    const res = await apiClient.get('/trust/requests', params);
    return Array.isArray(res?.data) ? res.data : [];
  },

  async createRequest(data) {
    const res = await apiClient.post('/trust/requests', data);
    return res?.data;
  },

  /** decision: 'approve' | 'reject' | 'cancel' */
  async decideRequest(id, decision, note = '') {
    const res = await apiClient.post(`/trust/requests/${id}/${decision}`, note ? { note } : {});
    return res?.data;
  },

  /**
   * Makes a payment out of trust with `pay`. When the firm's rule asks for a second person, it is sent for approval
   * instead and `sentForApproval` is true: no money has moved yet.
   */
  async payOrRequest(pay, request) {
    try {
      return { sentForApproval: false, result: await pay() };
    } catch (err) {
      if (err?.code !== 'TRUST_APPROVAL_REQUIRED') throw err;
      return { sentForApproval: true, result: await this.createRequest(request) };
    }
  },

  async getTransactions(params = {}) {
    const res = await apiClient.get('/trust/transactions', params);
    return res?.data || { transactions: [], pagination: {} };
  },

  async clearPendingDeposit(transactionId) {
    const res = await apiClient.post(`/trust/transactions/${transactionId}/clear`, {});
    return res?.data;
  },

  async markDepositReturned(transactionId, reason) {
    const res = await apiClient.post(`/trust/transactions/${transactionId}/return`, { reason });
    return res?.data;
  },

  async listBankAccounts() {
    const res = await apiClient.get('/trust/bank-accounts');
    return Array.isArray(res?.data) ? res.data : [];
  },

  async createBankAccount(data) {
    const res = await apiClient.post('/trust/bank-accounts', data);
    return res?.data;
  },

  async updateBankAccount(id, data) {
    const res = await apiClient.patch(`/trust/bank-accounts/${id}`, data);
    return res?.data;
  },
};
