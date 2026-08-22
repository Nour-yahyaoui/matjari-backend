// lib/rate-limit.ts
// Single source of truth for rate limiting (see note in lib/redis.ts —
// this used to be duplicated there with a separate in-memory fallback map).
//
// Note: this creates a circular import with lib/redis.ts (which re-exports
// `rateLimit` from here for backward compatibility). That's safe ONLY
// because neither `getRedis` nor `rateLimit` is called at module-evaluation
// time — both are called lazily, inside function bodies, after both modules
// have finished loading. Do not add top-level calls to either file.
import { getRedis } from './redis';

export const rateLimit = async (
  key: string,
  windowMs: number = 60000,
  maxRequests: number = 5
): Promise<{
  allowed: boolean;
  remaining: number;
  resetTime: number;
  limit: number;
}> => {
  const redis = getRedis();

  if (!redis) {
    return memoryRateLimit(key, windowMs, maxRequests);
  }

  const now = Date.now();
  const windowKey = `${key}:${Math.floor(now / windowMs)}`;

  const count = await redis.incr(windowKey);

  if (count === 1) {
    await redis.expire(windowKey, Math.ceil(windowMs / 1000));
  }

  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    resetTime: now + windowMs,
    limit: maxRequests,
  };
};

const memoryCache = new Map<string, { count: number; resetTime: number }>();

function memoryRateLimit(
  key: string,
  windowMs: number,
  maxRequests: number
): {
  allowed: boolean;
  remaining: number;
  resetTime: number;
  limit: number;
} {
  const now = Date.now();
  const record = memoryCache.get(key);

  if (!record || now > record.resetTime) {
    memoryCache.set(key, { count: 1, resetTime: now + windowMs });
    return {
      allowed: true,
      remaining: maxRequests - 1,
      resetTime: now + windowMs,
      limit: maxRequests,
    };
  }

  if (record.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetTime: record.resetTime,
      limit: maxRequests,
    };
  }

  record.count++;
  return {
    allowed: true,
    remaining: maxRequests - record.count,
    resetTime: record.resetTime,
    limit: maxRequests,
  };
}