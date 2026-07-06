// lib/rate-limit.ts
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