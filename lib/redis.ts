// lib/redis.ts - Add this if you don't have it

import Redis from 'ioredis';

let redis: Redis | null = null;

export const getRedis = (): Redis | null => {
  if (!redis) {
    const url = process.env.REDIS_URL;
    if (!url) {
      if (process.env.NODE_ENV === 'production') {
        console.warn('⚠️ REDIS_URL not configured. Caching and rate limiting will be disabled.');
      }
      return null;
    }
    redis = new Redis(url, {
      retryStrategy: (times) => {
        if (times > 10) return null;
        return Math.min(times * 50, 2000);
      },
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    redis.on('error', (error) => {
      console.error('Redis connection error:', error.message);
    });

    redis.on('connect', () => {
      console.log('✅ Redis connected');
    });
  }
  return redis;
};

// ============================================
// 🚦 RATE LIMITING
// ============================================

export const rateLimit = async (
  key: string,
  windowMs: number = 60000,
  maxRequests: number = 5
): Promise<{ allowed: boolean; remaining: number; resetTime: number }> => {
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
  };
};

// Memory fallback
const memoryCache = new Map<string, { count: number; resetTime: number }>();

function memoryRateLimit(
  key: string,
  windowMs: number,
  maxRequests: number
): { allowed: boolean; remaining: number; resetTime: number } {
  const now = Date.now();
  const record = memoryCache.get(key);
  
  if (!record || now > record.resetTime) {
    memoryCache.set(key, { count: 1, resetTime: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1, resetTime: now + windowMs };
  }
  
  if (record.count >= maxRequests) {
    return { allowed: false, remaining: 0, resetTime: record.resetTime };
  }
  
  record.count++;
  return { allowed: true, remaining: maxRequests - record.count, resetTime: record.resetTime };
}