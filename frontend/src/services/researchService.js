import { apiClient } from './apiClient';

export const researchService = {
  async searchCorpus(q = '') {
    const res = await apiClient.get('/research/corpus', q ? { q } : {});
    return res?.data?.authorities || [];
  },

  async verifyCitation(citation) {
    const res = await apiClient.post('/research/verify-citation', { citation });
    return res?.data;
  },

  async analyzeDeposition(payload) {
    const res = await apiClient.post('/research/analyze-deposition', payload);
    return res?.data;
  },

  async getMatterChronology(matterId) {
    const res = await apiClient.get(`/research/matter/${matterId}/chronology`);
    return res?.data;
  },

  /** With a matterId, only that matter and its records are searched. */
  async globalSearch(q, matterId) {
    const res = await apiClient.get('/search', matterId ? { q, matterId } : { q });
    return res?.data || { clients: [], matters: [], tasks: [], documents: [], communications: [] };
  },
};
