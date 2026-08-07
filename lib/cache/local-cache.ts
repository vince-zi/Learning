// ============================================================
// Local Cache Utility
// Lightweight localStorage wrapper with TTL and JSON serialization.
// Used for: course catalog, last session, learning progress, user settings.
// Key design: always read local first, then sync from server in background.
// ============================================================

const PREFIX = 'learniny_cache_';
const CURRENT_CACHE_SCHEMA_VERSION = 2;

export interface CacheEntry<T> {
  data: T;
  ts: number;       // Unix ms when cached
  ttl: number;      // TTL in ms (0 = never expires)
  schemaVersion?: number;
  userId?: string | null;
}

export interface CacheOptions {
  /** Time-to-live in milliseconds. Default: 0 (never expires). */
  ttl?: number;
  /** Optional owner. A known user must not hydrate another user's cache. */
  userId?: string | null;
  /** Optional expected schema version for reads; writes default to v2. */
  schemaVersion?: number;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function makeKey(key: string): string {
  return `${PREFIX}${key}`;
}

// ============================================================
// Public API
// ============================================================

/** Write a value to cache. Returns true on success. */
export function writeCache<T>(key: string, data: T, options: CacheOptions = {}): boolean {
  if (!isBrowser()) return false;
  try {
    const entry: CacheEntry<T> = {
      data,
      ts: Date.now(),
      ttl: options.ttl ?? 0,
      schemaVersion: options.schemaVersion ?? CURRENT_CACHE_SCHEMA_VERSION,
      userId: options.userId ?? null,
    };
    localStorage.setItem(makeKey(key), JSON.stringify(entry));
    return true;
  } catch (err) {
    console.warn('[LocalCache] write failed for key:', key, err);
    return false;
  }
}

/** Read a value from cache. Returns null if missing, expired, or corrupt. */
export function readCache<T>(key: string, options: Pick<CacheOptions, 'userId' | 'schemaVersion'> = {}): T | null {
  if (!isBrowser()) return null;
  try {
    const raw = localStorage.getItem(makeKey(key));
    if (!raw) return null;

    const entry: CacheEntry<T> = JSON.parse(raw);
    if (!entry || typeof entry.ts !== 'number') return null;

    if (options.schemaVersion && entry.schemaVersion && entry.schemaVersion !== options.schemaVersion) {
      return null;
    }

    if (options.userId) {
      const embeddedUserId = entry.userId || (
        entry.data && typeof entry.data === 'object' && 'userId' in (entry.data as object)
          ? String((entry.data as { userId?: unknown }).userId || '')
          : ''
      );
      if (embeddedUserId !== options.userId) return null;
    }

    // Check TTL expiry
    if (entry.ttl > 0) {
      const age = Date.now() - entry.ts;
      if (age > entry.ttl) {
        localStorage.removeItem(makeKey(key));
        return null;
      }
    }

    return entry.data as T;
  } catch {
    return null;
  }
}

/** Read cache entry with metadata (age, ttl). Returns null if missing/expired. */
export function readCacheEntry<T>(key: string, options: Pick<CacheOptions, 'userId' | 'schemaVersion'> = {}): { data: T; age: number; ttl: number } | null {
  if (!isBrowser()) return null;
  try {
    const raw = localStorage.getItem(makeKey(key));
    if (!raw) return null;

    const entry: CacheEntry<T> = JSON.parse(raw);
    if (!entry || typeof entry.ts !== 'number') return null;

    if (options.schemaVersion && entry.schemaVersion && entry.schemaVersion !== options.schemaVersion) {
      return null;
    }

    if (options.userId) {
      const embeddedUserId = entry.userId || (
        entry.data && typeof entry.data === 'object' && 'userId' in (entry.data as object)
          ? String((entry.data as { userId?: unknown }).userId || '')
          : ''
      );
      if (embeddedUserId !== options.userId) return null;
    }

    const age = Date.now() - entry.ts;
    if (entry.ttl > 0 && age > entry.ttl) {
      localStorage.removeItem(makeKey(key));
      return null;
    }

    return { data: entry.data, age, ttl: entry.ttl };
  } catch {
    return null;
  }
}

/** Remove a cached key. */
export function removeCache(key: string): void {
  if (!isBrowser()) return;
  try {
    localStorage.removeItem(makeKey(key));
  } catch {
    // ignore
  }
}

/** Check if a key exists and is not expired. */
export function hasCache(key: string): boolean {
  return readCacheEntry(key) !== null;
}

/** Get the age of a cache entry in ms. Returns -1 if not cached. */
export function cacheAge(key: string): number {
  const entry = readCacheEntry(key);
  return entry ? entry.age : -1;
}

// ============================================================
// Predefined cache keys (single source of truth)
// ============================================================

export const CACHE_KEYS = {
  BOOTSTRAP: 'bootstrap',
  LAST_SESSION: 'last_session',
  LEARNING_PROGRESS: 'learning_progress',
  ERROR_RECORDS: 'error_records',
  DISCOVERIES: 'discoveries',
  PROFILE: 'profile',
  GOALS: 'goals',
  USER_SETTINGS: 'user_settings',
} as const;

// ============================================================
// Convenience: stale-while-revalidate pattern
// ============================================================

/**
 * Returns cached data immediately (if any), then calls `fetcher` in the
 * background and updates the cache. The `onUpdate` callback fires with fresh data.
 *
 * Returns the cached data (stale) synchronously so the UI can render instantly.
 * Fresh data arrives via `onUpdate`.
 */
export function staleWhileRevalidate<T>(
  key: string,
  fetcher: () => Promise<T>,
  onUpdate: (data: T) => void,
  options: CacheOptions = {},
): T | null {
  const cached = readCache<T>(key, options);

  // Fire background refresh (intentionally not awaited)
  fetcher()
    .then((fresh) => {
      writeCache(key, fresh, options);
      onUpdate(fresh);
    })
    .catch((err) => {
      console.warn('[LocalCache] stale-while-revalidate fetch failed for key:', key, err);
    });

  return cached;
}
