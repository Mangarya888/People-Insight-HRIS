export const DEFAULT_QUERY_CACHE_TTL_MS = 45_000;

export interface SwrQueryOptions<T = unknown> {
  ttlMs?: number;
  forceRefresh?: boolean;
  onRevalidate?: (freshData: T) => void;
}

interface CacheEntry {
  value: unknown;
  fetchedAt: number;
}

const DEFAULT_COMPANY_SCOPE = '__default__';

const cacheStore = new Map<string, CacheEntry>();
const inFlightStore = new Map<string, Promise<unknown>>();
let activeCompanyScope = DEFAULT_COMPANY_SCOPE;
let cacheEpoch = 0;

export function setQueryCacheActiveCompany(companyId: string | null | undefined): void {
  const normalized = typeof companyId === 'string' ? companyId.trim() : '';
  activeCompanyScope = normalized || DEFAULT_COMPANY_SCOPE;
}

export function getQueryCacheActiveCompany(): string {
  return activeCompanyScope;
}

export function buildQueryCacheKey(
  companyId: string | null | undefined,
  resource: string,
): string {
  const normalizedCompany = typeof companyId === 'string' ? companyId.trim() : '';
  const scope = normalizedCompany || activeCompanyScope || DEFAULT_COMPANY_SCOPE;
  return `${scope}:${resource}`;
}

export function getCachedQueryValue<T>(
  key: string,
  ttlMs: number = DEFAULT_QUERY_CACHE_TTL_MS,
): { value: T; isFresh: boolean; fetchedAt: number } | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  const ageMs = Date.now() - entry.fetchedAt;
  return {
    value: entry.value as T,
    isFresh: ageMs < ttlMs,
    fetchedAt: entry.fetchedAt,
  };
}

/**
 * Lightweight in-memory Stale-While-Revalidate (SWR) cache keyed by `companyId:resource`.
 * - Fresh hit (`age < ttlMs`): resolves immediately from memory with 0 network calls.
 * - Stale hit (`age >= ttlMs`): resolves immediately with stale value while revalidating
 *   in the background (deduplicated & epoch-guarded against post-mutation races).
 * - Miss or `forceRefresh`: fetches once (deduplicating concurrent callers) and stores result.
 */
export async function fetchWithSwrCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: SwrQueryOptions<T>,
): Promise<T> {
  const ttlMs = options?.ttlMs ?? DEFAULT_QUERY_CACHE_TTL_MS;
  const forceRefresh = Boolean(options?.forceRefresh);
  const existing = forceRefresh ? null : cacheStore.get(key);

  const runNetworkFetch = (): Promise<T> => {
    const existingInFlight = inFlightStore.get(key);
    if (existingInFlight) {
      return existingInFlight as Promise<T>;
    }

    const requestEpoch = cacheEpoch;
    const promise = fetcher().then((fresh) => {
      if (requestEpoch === cacheEpoch) {
        cacheStore.set(key, { value: fresh, fetchedAt: Date.now() });
      }
      return fresh;
    });

    inFlightStore.set(key, promise);
    void promise
      .catch(() => undefined)
      .finally(() => {
        if (inFlightStore.get(key) === promise) {
          inFlightStore.delete(key);
        }
      });
    return promise;
  };

  if (existing) {
    const isFresh = Date.now() - existing.fetchedAt < ttlMs;
    if (isFresh) {
      return existing.value as T;
    }
    // Stale-while-revalidate: return stale immediately and refresh silently in background
    void runNetworkFetch()
      .then((fresh) => {
        options?.onRevalidate?.(fresh);
      })
      .catch(() => {
        // Keep stale value usable if background revalidation fails transiently
      });
    return existing.value as T;
  }

  return runNetworkFetch();
}

function matchesInvalidationPrefix(key: string, prefix: string): boolean {
  if (key.startsWith(prefix)) return true;
  if (!prefix.includes(':')) {
    const colonIdx = key.indexOf(':');
    if (colonIdx !== -1 && key.slice(colonIdx + 1).startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

/**
 * Invalidates cached entries matching either a full `companyId:resource` prefix
 * or a resource-only prefix (e.g. `employees` invalidates `*:employees*` across scopes).
 */
export function invalidateQueryCache(prefix?: string): void {
  cacheEpoch += 1;
  if (!prefix || prefix.trim() === '') {
    cacheStore.clear();
    inFlightStore.clear();
    return;
  }
  const normalized = prefix.trim();
  for (const key of Array.from(cacheStore.keys())) {
    if (matchesInvalidationPrefix(key, normalized)) {
      cacheStore.delete(key);
    }
  }
  for (const key of Array.from(inFlightStore.keys())) {
    if (matchesInvalidationPrefix(key, normalized)) {
      inFlightStore.delete(key);
    }
  }
}

/**
 * Clears all cached query data, drops in-flight deduplication handles, and resets
 * the active company cache scope. Call on logout or user session change.
 */
export function clearAllQueryCache(): void {
  cacheEpoch += 1;
  cacheStore.clear();
  inFlightStore.clear();
  activeCompanyScope = DEFAULT_COMPANY_SCOPE;
}

export function getQueryCacheStats(): {
  size: number;
  inFlight: number;
  activeCompany: string;
} {
  return {
    size: cacheStore.size,
    inFlight: inFlightStore.size,
    activeCompany: activeCompanyScope,
  };
}
