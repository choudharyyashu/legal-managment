import { apiClient } from './apiClient';

function getPortalToken() {
  return localStorage.getItem('clientPortalToken');
}

export function clearPortalSessionStorage() {
  localStorage.removeItem('clientPortalToken');
  localStorage.removeItem('clientPortalUser');
}

async function portalRequest(path, options = {}, onUnauthorized) {
  const base = apiClient.getBaseUrl().replace(/\/+$/, '');
  const token = getPortalToken();
  const headers = {
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${base}${path}`, { ...options, headers });
  if (res.status === 401) {
    let msg = 'Session expired. Please sign in again.';
    try {
      const errJson = await res.json();
      msg = errJson?.error?.message || errJson?.message || msg;
    } catch {}
    clearPortalSessionStorage();
    if (onUnauthorized) onUnauthorized(msg);
    throw new Error(msg);
  }
  return res;
}

export const portalService = {
  clearSession: clearPortalSessionStorage,
  getToken: getPortalToken,

  async getBranding() {
    const base = apiClient.getBaseUrl().replace(/\/+$/, '');
    const res = await fetch(`${base}/portal/branding`);
    if (!res.ok) return null;
    const json = await res.json();
    return json?.success ? json.data : null;
  },

  async login(email, accessCode) {
    clearPortalSessionStorage();
    const base = apiClient.getBaseUrl().replace(/\/+$/, '');
    const res = await fetch(`${base}/portal/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, accessCode }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error?.message || data.message || 'Login failed. Please verify credentials.');
    }
    return data.data;
  },

  async forgotPassword(email) {
    const base = apiClient.getBaseUrl().replace(/\/+$/, '');
    const res = await fetch(`${base}/portal/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error?.message || 'Unable to submit reset request.');
    }
    return data.data;
  },

  async resetPassword(token, newAccessCode) {
    const base = apiClient.getBaseUrl().replace(/\/+$/, '');
    const res = await fetch(`${base}/portal/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newAccessCode }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error?.message || 'Unable to reset portal access code.');
    }
    return data.data;
  },

  async logout() {
    try {
      await portalRequest('/portal/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless of network response
    }
    clearPortalSessionStorage();
  },

  fetch: portalRequest,
};
