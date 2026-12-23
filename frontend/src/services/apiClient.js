/**
 * Central API Client for HEUGLY & BLUDWORTH Legal Management SaaS
 * Standard fetch-based HTTP client with interceptors, JWT authorization, and error handling.
 */

// API base URL resolution:
//  - Development: VITE_API_BASE_URL (e.g. http://localhost:5000/api/v1) or the Vite dev proxy ('/api/v1').
//  - Production build: VITE_API_BASE_URL from the hosting build environment (or .env.production).
//    A localhost/loopback value is NEVER accepted in a production build; it falls back to the verified
//    Railway backend so a public deployment can never point at a developer's machine.
const PRODUCTION_API_FALLBACK = 'https://legal-case-yashvant-backend-production-0fd3dda5.up.railway.app/api/v1';
const RAW_ENV_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim();
const IS_LOOPBACK_URL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(RAW_ENV_BASE_URL);
const BASE_URL = import.meta.env.PROD
  ? (RAW_ENV_BASE_URL && !IS_LOOPBACK_URL ? RAW_ENV_BASE_URL : PRODUCTION_API_FALLBACK)
  : (RAW_ENV_BASE_URL || '/api/v1');

export const TOKEN_STORAGE_KEY = 'hb_access_token';
export const USER_STORAGE_KEY = 'hb_user_profile';
export const AUTH_NOTICE_STORAGE_KEY = 'hb_auth_notice';
export const SESSION_INVALIDATED_MESSAGE =
  'Your session has expired because your password or security settings changed. Please log in again.';

let unauthorizedDispatchInFlight = false;

export const tokenStorage = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  },
  set: (token) => {
    try {
      if (token) {
        localStorage.setItem(TOKEN_STORAGE_KEY, token);
      } else {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch (e) {
      console.warn('Failed to persist auth token:', e);
    }
  },
  remove: () => {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
    } catch (e) {
      console.warn('Failed to clear auth token:', e);
    }
  },
};

/**
 * Custom operational API Error class
 */
export class ApiError extends Error {
  constructor(message, status, code = 'API_ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Builds a query string from an object, omitting null/undefined/empty string values.
 */
export function buildQueryString(params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.append(key, String(value));
    }
  }
  const str = query.toString();
  return str ? `?${str}` : '';
}

/**
 * Core Request Dispatcher
 */
async function request(endpoint, options = {}) {
  const url = endpoint.startsWith('http')
    ? endpoint
    : `${BASE_URL.replace(/\/+$/, '')}/${endpoint.replace(/^\/+/, '')}`;

  const headers = new Headers(options.headers || {});

  // Automatic JWT Bearer Injection
  const token = tokenStorage.get();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  // Automatic JSON Content-Type if body is an object and not FormData
  let body = options.body;
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }

  const config = {
    ...options,
    headers,
    body,
  };

  let response;
  try {
    response = await fetch(url, config);
  } catch (netErr) {
    throw new ApiError(
      `Network connection failure: Cannot reach backend server at ${BASE_URL}.`,
      0,
      'NETWORK_FAILURE',
      netErr
    );
  }

  // Parse response payload
  let data;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    try {
      data = await response.text();
    } catch {
      data = null;
    }
  }

  // Handle successful HTTP response (200 - 299)
  if (response.ok) {
    const warnings = Array.isArray(data?.warnings)
      ? data.warnings
      : Array.isArray(data?.data?.warnings)
      ? data.data.warnings
      : [];
    const methodUpper = String(options.method || 'GET').toUpperCase();
    if (warnings.length > 0 && typeof window !== 'undefined' && methodUpper !== 'GET') {
      window.dispatchEvent(
        new CustomEvent('hb:api:warnings', {
          detail: { endpoint, warnings },
        })
      );
    }
    if (warnings.length > 0 && data && typeof data.data === 'object' && data.data !== null) {
      try {
        Object.defineProperty(data.data, '_warnings', {
          value: warnings,
          enumerable: false,
          configurable: true,
        });
      } catch {}
    }
    return data;
  }

  // Handle HTTP errors
  const status = response.status;
  const errorObj = data?.error || {};
  let errorMessage =
    errorObj.message ||
    data?.message ||
    `API request failed with status ${status}: ${response.statusText}`;

  if (Array.isArray(errorObj.details) && errorObj.details.length > 0) {
    const detailMsgs = errorObj.details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join('; ');
    errorMessage = `${errorMessage} (${detailMsgs})`;
  } else if (Array.isArray(errorObj.details?.fields) && errorObj.details.fields.length > 0) {
    const detailMsgs = errorObj.details.fields.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)).join('; ');
    errorMessage = `${errorMessage} (${detailMsgs})`;
  } else if (Array.isArray(errorObj.details?.missing) && errorObj.details.missing.length > 0) {
    const detailMsgs = errorObj.details.missing.map((m) => `${m.stageName || 'Stage'}: ${m.item}`).join('; ');
    errorMessage = `${errorMessage} (${detailMsgs})`;
  }

  const errorCode = errorObj.code || data?.code || `HTTP_${status}`;

  // Handle Token Expiration, Session Invalidation, or Authentication Required
  // Do NOT log out the active session for credential-verification failures (e.g. wrong current password)
  const isCredentialCheckOnly =
    errorCode === 'INVALID_CURRENT_PASSWORD' ||
    errorCode === 'INVALID_CREDENTIALS' ||
    endpoint.includes('/users/me/change-password');

  if (status === 401 && !isCredentialCheckOnly) {
    const hadToken = Boolean(tokenStorage.get());
    tokenStorage.remove();

    if (errorCode === 'SESSION_INVALIDATED' && typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem(AUTH_NOTICE_STORAGE_KEY, SESSION_INVALIDATED_MESSAGE);
      } catch {}
    }

    if (typeof window !== 'undefined' && !unauthorizedDispatchInFlight && (hadToken || errorCode === 'SESSION_INVALIDATED')) {
      unauthorizedDispatchInFlight = true;
      window.dispatchEvent(
        new CustomEvent('hb:auth:unauthorized', {
          detail: {
            status,
            code: errorCode,
            message:
              errorCode === 'SESSION_INVALIDATED'
                ? SESSION_INVALIDATED_MESSAGE
                : errorMessage,
          },
        })
      );
      setTimeout(() => {
        unauthorizedDispatchInFlight = false;
      }, 500);
    }
  }

  throw new ApiError(errorMessage, status, errorCode, errorObj.details || data);
}

export const apiClient = {
  get: (endpoint, params = {}, options = {}) => {
    const qs = buildQueryString(params);
    return request(`${endpoint}${qs}`, { method: 'GET', ...options });
  },

  post: (endpoint, body, options = {}) => {
    return request(endpoint, { method: 'POST', body, ...options });
  },

  put: (endpoint, body, options = {}) => {
    return request(endpoint, { method: 'PUT', body, ...options });
  },

  patch: (endpoint, body, options = {}) => {
    return request(endpoint, { method: 'PATCH', body, ...options });
  },

  delete: (endpoint, options = {}) => {
    return request(endpoint, { method: 'DELETE', ...options });
  },

  getBaseUrl: () => BASE_URL,
};

