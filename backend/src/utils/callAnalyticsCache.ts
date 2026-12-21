import { getRedis, isRedisReady } from '../config/redis';

const CACHE_TTL_MS = 60_000;
const CACHE_TTL_SEC = 60;
const MAX_LOCAL_ENTRIES = 250;
const REDIS_VERSION_KEY = 'calls:analytics:cache:version';

let localVersion = 1;
const localCache = new Map<string, { expiresAt: number; data: unknown }>();

async function getRedisVersion(): Promise<number> {
  if (!isRedisReady()) return localVersion;
  try {
    const raw = await getRedis().get(REDIS_VERSION_KEY);
    if (!raw) {
      await getRedis().set(REDIS_VERSION_KEY, String(localVersion));
      return localVersion;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : localVersion;
  } catch {
    return localVersion;
  }
}

export async function getCallAnalyticsCached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const ver = await getRedisVersion();
  const namespacedKey = `calls-analytics:v${ver}:${key}`;
  const now = Date.now();

  const localHit = localCache.get(namespacedKey);
  if (localHit && localHit.expiresAt > now) {
    return localHit.data as T;
  }
  if (localHit) {
    localCache.delete(namespacedKey);
  }

  if (isRedisReady()) {
    try {
      const cachedJson = await getRedis().get(namespacedKey);
      if (cachedJson) {
        const parsed = JSON.parse(cachedJson) as T;
        localCache.set(namespacedKey, { expiresAt: now + CACHE_TTL_MS, data: parsed });
        return parsed;
      }
    } catch {
      // Fall through to DB fetch
    }
  }

  const freshData = await fetcher();

  if (localCache.size >= MAX_LOCAL_ENTRIES) {
    const oldestKey = localCache.keys().next().value;
    if (oldestKey) localCache.delete(oldestKey);
  }
  localCache.set(namespacedKey, { expiresAt: now + CACHE_TTL_MS, data: freshData });

  if (isRedisReady()) {
    try {
      await getRedis().setex(namespacedKey, CACHE_TTL_SEC, JSON.stringify(freshData));
    } catch {
      // Non-fatal cache write failure
    }
  }

  return freshData;
}

export async function invalidateCallAnalyticsCache(): Promise<void> {
  localVersion += 1;
  localCache.clear();
  if (isRedisReady()) {
    try {
      await getRedis().incr(REDIS_VERSION_KEY);
    } catch {
      // Non-fatal cache invalidation failure
    }
  }
}
