/**
 * Short-lived in-process cache for authentication lookups.
 *
 * Every authenticated API request normally performs:
 *   1. a `revoked_tokens` lookup (TokenService.isRevoked)
 *   2. a `users` + `roles` + `role_permissions` lookup (requireAuth)
 *
 * Against a remote MySQL instance each of those is a sequential network round trip,
 * so a single API request pays ~4 extra round trips before the handler even runs.
 *
 * This cache removes those round trips for a very short window while keeping every
 * security decision (account status, live role permissions, tokenVersion, revocation)
 * fully enforced. All mutating code paths that change a user's status, role,
 * permissions, password or tokenVersion call `invalidateAuthUserCache` so changes
 * take effect immediately in this process. Set AUTH_CACHE_TTL_MS=0 to disable.
 */

export interface CachedAuthUser {
  email: string | null;
  status: string;
  role: string;
  tokenVersion: number;
  /** null when the role relation could not be resolved (caller falls back to JWT claims) */
  permissions: string[] | null;
}

interface AuthUserCacheEntry {
  value: CachedAuthUser;
  expiresAt: number;
}

interface RevocationCacheEntry {
  revoked: boolean;
  /** When this cache entry expires (Date.now() based) */
  expiresAt: number;
  /** Expiry of the underlying revocation row, when one exists */
  recordExpiresAt?: number;
}

const parsedAuthTtl = Number(process.env.AUTH_CACHE_TTL_MS);
export const AUTH_USER_CACHE_TTL_MS = Number.isFinite(parsedAuthTtl) ? parsedAuthTtl : 15000;

const parsedRevocationTtl = Number(process.env.AUTH_REVOCATION_CACHE_TTL_MS);
export const REVOCATION_CACHE_TTL_MS = Number.isFinite(parsedRevocationTtl) ? parsedRevocationTtl : 10000;

const MAX_USER_ENTRIES = 2000;
const MAX_REVOCATION_ENTRIES = 5000;

const userCache = new Map<string, AuthUserCacheEntry>();
const revocationCache = new Map<string, RevocationCacheEntry>();

function pruneExpiredUsers(now: number): void {
  for (const [key, entry] of userCache) {
    if (entry.expiresAt <= now) userCache.delete(key);
  }
}

export function getCachedAuthUser(userId: string): CachedAuthUser | null {
  if (AUTH_USER_CACHE_TTL_MS <= 0 || !userId) return null;
  const entry = userCache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    userCache.delete(userId);
    return null;
  }
  return entry.value;
}

export function cacheAuthUser(userId: string, value: CachedAuthUser): void {
  if (AUTH_USER_CACHE_TTL_MS <= 0 || !userId) return;
  if (userCache.size >= MAX_USER_ENTRIES) {
    pruneExpiredUsers(Date.now());
    if (userCache.size >= MAX_USER_ENTRIES) {
      const oldestKey = userCache.keys().next().value;
      if (oldestKey !== undefined) userCache.delete(oldestKey);
    }
  }
  userCache.set(userId, { value, expiresAt: Date.now() + AUTH_USER_CACHE_TTL_MS });
}

/**
 * Invalidates a single user's cached auth snapshot, or the whole cache when no
 * userId is provided (use after role-permission changes that affect many users).
 */
export function invalidateAuthUserCache(userId?: string | null): void {
  if (!userId) {
    userCache.clear();
    return;
  }
  userCache.delete(userId);
}

export function invalidateAllAuthUserCache(): void {
  userCache.clear();
}

export function getCachedRevocation(tokenHash: string): boolean | null {
  if (REVOCATION_CACHE_TTL_MS <= 0 || !tokenHash) return null;
  const entry = revocationCache.get(tokenHash);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    revocationCache.delete(tokenHash);
    return null;
  }
  return entry.revoked;
}

export function cacheRevocation(tokenHash: string, revoked: boolean, recordExpiresAt?: number): void {
  if (REVOCATION_CACHE_TTL_MS <= 0 || !tokenHash) return;
  const now = Date.now();
  let ttl = REVOCATION_CACHE_TTL_MS;
  if (revoked && recordExpiresAt !== undefined) {
    // Never keep a positive (revoked) decision cached longer than the revocation row itself.
    ttl = Math.max(0, Math.min(ttl, recordExpiresAt - now));
  }
  if (revocationCache.size >= MAX_REVOCATION_ENTRIES) {
    for (const [key, entry] of revocationCache) {
      if (entry.expiresAt <= now) revocationCache.delete(key);
    }
    if (revocationCache.size >= MAX_REVOCATION_ENTRIES) {
      const oldestKey = revocationCache.keys().next().value;
      if (oldestKey !== undefined) revocationCache.delete(oldestKey);
    }
  }
  revocationCache.set(tokenHash, {
    revoked,
    expiresAt: now + ttl,
    recordExpiresAt,
  });
}

/** Drops cached "revoked" entries whose underlying revocation row has expired. */
export function pruneExpiredRevocations(): void {
  const now = Date.now();
  for (const [key, entry] of revocationCache) {
    if (entry.expiresAt <= now || (entry.revoked && entry.recordExpiresAt !== undefined && entry.recordExpiresAt <= now)) {
      revocationCache.delete(key);
    }
  }
}

/** Test / operational helper to clear all auth caches. */
export function clearAuthCaches(): void {
  userCache.clear();
  revocationCache.clear();
}
