import { apiClient, tokenStorage, USER_STORAGE_KEY } from './apiClient';

function keepSession(data) {
  if (data?.accessToken) {
    tokenStorage.set(data.accessToken);
    if (data.user) {
      try {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(data.user));
      } catch {}
    }
  }
  return data;
}

export const authService = {
  /**
   * Checks email and password. Returns the session, or { mfaRequired | mfaSetupRequired, mfaToken }
   * when the authenticator step comes next.
   */
  async login(email, password) {
    const res = await apiClient.post('/auth/login', { email, password });
    return keepSession(res?.data);
  },

  async loginWithMfaCode(mfaToken, code) {
    const res = await apiClient.post('/auth/mfa/login', { mfaToken, code });
    return keepSession(res?.data);
  },

  async startMfaEnrollment(mfaToken) {
    const res = await apiClient.post('/auth/mfa/enroll', { mfaToken });
    return res?.data;
  },

  async confirmMfaEnrollment(mfaToken, code) {
    const res = await apiClient.post('/auth/mfa/enroll/confirm', { mfaToken, code });
    return keepSession(res?.data);
  },

  /**
   * Fetch current authenticated user session
   */
  async getMe() {
    const res = await apiClient.get('/auth/me');
    if (res?.data?.user) {
      try {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(res.data.user));
      } catch {}
    }
    return res?.data?.user;
  },

  /**
   * Terminate active session
   */
  async logout() {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Ignore network errors on logout
    } finally {
      tokenStorage.remove();
    }
  },

  /**
   * Retrieve cached session user from storage (for immediate render before API response)
   */
  getCachedUser() {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  hasToken() {
    return Boolean(tokenStorage.get());
  },

  async validateInvitation(token) {
    const res = await apiClient.get(`/auth/invitations/validate?token=${encodeURIComponent(token || '')}`);
    return res?.data;
  },

  async acceptInvitation(token, newPassword) {
    return apiClient.post('/auth/invitations/accept', { token, newPassword });
  },

  async forgotPassword(email) {
    const res = await apiClient.post('/auth/forgot-password', { email });
    return res?.data || res;
  },

  async resetPassword(token, newPassword) {
    const res = await apiClient.post('/auth/reset-password', { token, newPassword });
    return res?.data || res;
  },

  async getMfaStatus() {
    const res = await apiClient.get('/auth/mfa/status');
    return res?.data;
  },

  async setupMfa() {
    const res = await apiClient.post('/auth/mfa/setup', {});
    return res?.data;
  },

  async verifyAndEnableMfa(code) {
    const res = await apiClient.post('/auth/mfa/verify-enable', { code });
    return res?.data;
  },

  async disableMfa(code) {
    const res = await apiClient.post('/auth/mfa/disable', { code });
    return res?.data;
  },
};

