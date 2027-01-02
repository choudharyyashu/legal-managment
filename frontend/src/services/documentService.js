import { apiClient, tokenStorage } from './apiClient';

/** Hands a file to the browser as a download. */
export function saveBlob(blob, filename) {
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(blobUrl);
  document.body.removeChild(a);
}

async function downloadBinary(url, fallbackFilename, method = 'GET', body = undefined) {
  const token = tokenStorage.get();
  const headers = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (body) headers['Content-Type'] = 'application/json';

  const response = await fetch(url, { headers, method, body: body && JSON.stringify(body) });
  if (!response.ok) {
    let errMessage = `Download failed (${response.status})`;
    try {
      const json = await response.json();
      errMessage = json?.error?.message || json?.message || errMessage;
    } catch {
      // ignore
    }
    throw new Error(errMessage);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition');
  let filename = fallbackFilename;
  if (disposition && disposition.includes('filename=')) {
    const match = disposition.match(/filename="?([^"]+)"?/);
    if (match && match[1]) filename = match[1];
  }

  saveBlob(blob, filename);
  return true;
}

export const documentService = {
  async getDocuments(params = {}) {
    const res = await apiClient.get('/documents', params);
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.data?.documents)) return res.data.documents;
    return [];
  },

  /** Repository page with the backend's total and page metadata preserved. */
  async getDocumentsPage(params = {}) {
    const res = await apiClient.get('/documents', params);
    const items = Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.documents) ? res.data.documents : [];
    return {
      documents: items,
      pagination: res?.pagination || res?.data?.pagination || { page: params.page || 1, limit: params.limit || 20, total: items.length, totalPages: 1 },
    };
  },

  // Lightweight count for dashboards: asks for a single row and reads pagination.total
  async getDocumentsCount(params = {}) {
    const res = await apiClient.get('/documents', { ...params, limit: 1, page: 1 });
    if (typeof res?.pagination?.total === 'number') return res.pagination.total;
    if (typeof res?.data?.pagination?.total === 'number') return res.data.pagination.total;
    if (Array.isArray(res?.data)) return res.data.length;
    return 0;
  },

  async getDocumentById(id) {
    const res = await apiClient.get(`/documents/${id}`);
    return res?.data?.document || res?.data;
  },

  async createDocument(data) {
    const res = await apiClient.post('/documents', data);
    return res?.data?.document || res?.data;
  },

  async updateDocument(id, data) {
    const res = await apiClient.patch(`/documents/${id}`, data);
    return res?.data?.document || res?.data;
  },

  /** Shows a document to the client in the portal, or takes it away again. */
  async setClientVisibility(id, visible) {
    const res = await apiClient.patch(`/documents/${id}/client-visibility`, { visible });
    return res?.data;
  },

  async uploadNewDocument(formDataOrPayload) {
    const res = await apiClient.post('/documents/upload', formDataOrPayload);
    return res?.data;
  },

  async uploadVersion(id, data) {
    const res = await apiClient.post(`/documents/${id}/upload`, data);
    return res?.data?.version || res?.data;
  },

  async getVersions(id) {
    const res = await apiClient.get(`/documents/${id}/versions`);
    return res?.data?.versions || [];
  },

  async restoreVersion(id, versionId) {
    const res = await apiClient.post(`/documents/${id}/versions/${versionId}/restore`, {});
    return res?.data?.version || res?.data;
  },

  async downloadDocumentVersion(id, versionId, fallbackName = 'document.pdf') {
    const baseUrl = apiClient.getBaseUrl().replace(/\/+$/, '');
    return await downloadBinary(`${baseUrl}/documents/${id}/versions/${versionId}/download`, fallbackName);
  },

  async downloadDocument(id, docDetails = null) {
    const baseUrl = apiClient.getBaseUrl().replace(/\/+$/, '');
    return await downloadBinary(
      `${baseUrl}/documents/${id}/download`,
      docDetails?.fileName || `document-${id}.pdf`
    );
  },

  async runOcrExtraction(id, versionId = undefined) {
    const res = await apiClient.post(`/documents/${id}/ocr`, versionId ? { versionId } : {});
    return res?.data;
  },

  async getOcrDetails(id) {
    const res = await apiClient.get(`/documents/${id}/ocr`);
    return res?.data;
  },

  async verifyIntegrity(id) {
    const res = await apiClient.get(`/documents/${id}/verify-integrity`);
    return res?.data;
  },

  async getStorageStats() {
    const res = await apiClient.get('/documents/storage/stats');
    return res?.data;
  },

  async deleteDocument(id) {
    const res = await apiClient.delete(`/documents/${id}`);
    return res?.data;
  },

  async getEventCatalog() {
    const res = await apiClient.get('/documents/events/catalog');
    return res?.data?.events || [];
  },

  async triggerDocumentEvent(event, matterId, payload = {}) {
    const res = await apiClient.post('/documents/events/trigger', {
      event,
      matterId,
      payload,
    });
    return res?.data;
  },

  // What starts each document of one matter, and recording a step
  async getMatterSteps(matterId) {
    const res = await apiClient.get(`/documents/events/steps/${matterId}`);
    return res?.data || [];
  },

  async recordMatterStep(matterId, catalogId, note) {
    const res = await apiClient.post(`/documents/events/steps/${matterId}`, { catalogId, note });
    return res?.data;
  },

  // 300-Document Automation Catalog endpoints
  async getAutomationSummary() {
    const res = await apiClient.get('/documents/automations/summary');
    return res?.data;
  },

  async getAutomations(params = {}) {
    const res = await apiClient.get('/documents/automations', params);
    return res?.data;
  },

  async getAutomationById(catalogId) {
    const res = await apiClient.get(`/documents/automations/${catalogId}`);
    return res?.data;
  },

  async materializeAutomations(options = {}) {
    const res = await apiClient.post('/documents/automations/materialize', options);
    return res?.data;
  },

  async triggerAutomation(catalogId, matterId, customOverrides = {}) {
    const res = await apiClient.post(`/documents/automations/${catalogId}/trigger`, {
      matterId,
      customOverrides,
    });
    return res?.data;
  },

  // The firm's legal text for one document type
  async getWording(catalogId) {
    const res = await apiClient.get(`/documents/automations/${catalogId}/wording`);
    return res?.data;
  },

  async saveWording(catalogId, data) {
    const res = await apiClient.post(`/documents/automations/${catalogId}/wording`, data);
    return res?.data;
  },

  async approveWording(catalogId, versionId, data) {
    const res = await apiClient.post(`/documents/automations/${catalogId}/wording/${versionId}/approve`, data);
    return res?.data;
  },

  async rejectWording(catalogId, versionId, data) {
    const res = await apiClient.post(`/documents/automations/${catalogId}/wording/${versionId}/reject`, data);
    return res?.data;
  },

  async submitDraftForReview(id, data = {}) {
    const res = await apiClient.post(`/documents/drafts/${id}/submit-review`, data);
    return res?.data;
  },

  async validateDraftPrerequisites(data) {
    const res = await apiClient.post('/documents/drafts/validate', data);
    return res?.data;
  },

  async generateDraft(data) {
    const res = await apiClient.post('/documents/drafts/generate', data);
    return res?.data;
  },

  async convertDraftToPdf(id) {
    const res = await apiClient.post(`/documents/drafts/${id}/pdf`, {});
    return res?.data;
  },

  async createFollowUpTask(data) {
    const res = await apiClient.post('/documents/drafts/tasks/followup', data);
    return res?.data;
  },

  async getOfficialForms(matterId) {
    const res = await apiClient.get(`/documents/official-forms/${matterId}`);
    return res?.data;
  },

  async getOfficialForm(matterId, key) {
    const res = await apiClient.get(`/documents/official-forms/${matterId}/${key}`);
    return res?.data;
  },

  async fillOfficialForm(matterId, key, answers) {
    const res = await apiClient.post(`/documents/official-forms/${matterId}/${key}`, { answers });
    return res?.data;
  },

  /** The official forms of a case and what is still open on each. For USCIS, `forms` are the keys the attorney chose. */
  async getFormsPackage(matterId, forms = undefined) {
    const res = await apiClient.get(`/documents/official-forms/${matterId}/package`, forms ? { forms: forms.join(',') || ',' } : {});
    return res?.data;
  },

  /** `choice` holds the forms and exhibits of a USCIS filing. */
  async downloadFormsPackage(matterId, fileName = 'bankruptcy_forms.zip', choice = undefined) {
    const baseUrl = apiClient.getBaseUrl().replace(/\/+$/, '');
    return await downloadBinary(`${baseUrl}/documents/official-forms/${matterId}/package`, fileName, 'POST', choice);
  },

  async reviewFormsPackage(matterId) {
    const res = await apiClient.post(`/documents/official-forms/${matterId}/package/review`, {});
    return res?.data;
  },

  /** The questionnaire behind the immigration forms, in English and Spanish. */
  async getImmigrationProfile(matterId) {
    const res = await apiClient.get(`/documents/official-forms/${matterId}/profile`);
    return res?.data;
  },

  async saveImmigrationProfile(matterId, answers) {
    const res = await apiClient.put(`/documents/official-forms/${matterId}/profile`, { answers });
    return res?.data;
  },

  async getDrafts(params = {}) {
    const res = await apiClient.get('/documents/drafts', params);
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.data?.drafts)) return res.data.drafts;
    if (Array.isArray(res?.drafts)) return res.drafts;
    return [];
  },

  async getDraftById(id) {
    const res = await apiClient.get(`/documents/drafts/${id}`);
    return res?.data?.draft || res?.data;
  },

  async approveDraft(id, data = {}) {
    const res = await apiClient.post(`/documents/drafts/${id}/approve`, data);
    return res?.data;
  },

  async rejectDraft(id, data = {}) {
    const res = await apiClient.post(`/documents/drafts/${id}/reject`, data);
    return res?.data;
  },

  async sendDraft(id, data = {}) {
    const res = await apiClient.post(`/documents/drafts/${id}/send`, data);
    return res?.data;
  },

  async dispatchDocuSignEnvelope(payload) {
    const res = await apiClient.post('/integrations/docusign/sandbox/envelope', payload);
    return res?.data || res;
  },

  async getDocuSignEnvelopeStatus(envelopeId) {
    const res = await apiClient.get(`/integrations/docusign/sandbox/envelopes/${encodeURIComponent(envelopeId)}/status`);
    return res?.data || res;
  },

  async recordWetInkExecution(payload) {
    const res = await apiClient.post('/documents/signatures/wet-ink', payload);
    return res?.data || res;
  },

  // Regeneration & Version Diff endpoints
  async getOutdatedDrafts(matterId = undefined) {
    const res = await apiClient.get('/documents/drafts/outdated', matterId ? { matterId } : {});
    return res?.data || [];
  },

  async regenerateCandidate(id, customOverrides = {}) {
    const res = await apiClient.post(`/documents/drafts/${id}/regenerate`, { customOverrides });
    return res?.data;
  },

  async compareDraftVersions(id, candidateId) {
    const res = await apiClient.get(`/documents/drafts/${id}/compare/${candidateId}`);
    return res?.data;
  },

  async acceptCandidate(id, candidateId) {
    const res = await apiClient.post(`/documents/drafts/${id}/accept/${candidateId}`, {});
    return res?.data;
  },

  async rejectCandidate(id, candidateId, reason = '') {
    const res = await apiClient.post(`/documents/drafts/${id}/reject/${candidateId}`, { reason });
    return res?.data;
  },

  async markManualEdits(id, hasManualEdits) {
    const res = await apiClient.patch(`/documents/drafts/${id}/manual-edits`, { hasManualEdits });
    return res?.data;
  },

  /** Chooses the matter documents that go out with a letter. The list replaces the earlier one. */
  async setDraftEnclosures(id, documentIds) {
    const res = await apiClient.put(`/documents/drafts/${id}/enclosures`, { documentIds });
    return res?.data;
  },

  /** The letter and its enclosures in one ZIP file. */
  async downloadDraftPackage(id, draftCode = 'letter') {
    const baseUrl = apiClient.getBaseUrl().replace(/\/+$/, '');
    return await downloadBinary(`${baseUrl}/documents/drafts/${id}/package`, `${draftCode}-package.zip`);
  },

  async downloadDraft(id, format = 'docx') {
    const baseUrl = apiClient.getBaseUrl().replace(/\/+$/, '');
    const ext = format.toLowerCase();
    return await downloadBinary(
      `${baseUrl}/documents/drafts/${id}/download?format=${ext}`,
      `draft-${id}.${ext}`
    );
  },
};
