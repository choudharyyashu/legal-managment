import { apiClient, tokenStorage, USER_STORAGE_KEY } from './apiClient';

export const authService = {
  /**
   * Authenticate against backend JWT login API
   */
  async login(email, password) {
    const res = await apiClient.post('/auth/login', { email, password });
    if (res?.data?.accessToken) {
      tokenStorage.set(res.data.accessToken);
      if (res.data.user) {
        try {
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(res.data.user));
        } catch {}
      }
    }
    return res?.data;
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

  async disableMfa() {
    const res = await apiClient.post('/auth/mfa/disable', {});
    return res?.data;
  },
};

