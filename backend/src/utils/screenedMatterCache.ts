/**
 * Short-lived per-user cache of ethically-screened matter ids.
 * Kept in its own module so both middleware/matterAccess.ts and matters/matter.service.ts
 * can share it without a circular import.
 */
const parsedTtl = Number(process.env.SCREENED_MATTER_CACHE_TTL_MS);
export const SCREENED_MATTER_CACHE_TTL_MS = Number.isFinite(parsedTtl) ? parsedTtl : 10000;

const screenedMatterCache = new Map<string, { ids: string[]; expiresAt: number }>();

export function getCachedScreenedMatterIds(key: string): string[] | null {
  if (SCREENED_MATTER_CACHE_TTL_MS <= 0) return null;
  const cached = screenedMatterCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt > Date.now()) return cached.ids;
  screenedMatterCache.delete(key);
  return null;
}

export function setCachedScreenedMatterIds(key: string, ids: string[]): void {
  if (SCREENED_MATTER_CACHE_TTL_MS <= 0) return;
  if (screenedMatterCache.size > 2000) screenedMatterCache.clear();
  screenedMatterCache.set(key, { ids, expiresAt: Date.now() + SCREENED_MATTER_CACHE_TTL_MS });
}

/** Clears the cache; called whenever a matter is created/updated so Ethical Wall changes apply immediately. */
export function invalidateScreenedMatterCache(): void {
  screenedMatterCache.clear();
}
