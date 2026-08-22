// lib/redis.ts
// Redis client (used for both response caching and rate limiting).
//
// ✅ PRODUCTION FIX: this file used to have its OWN copy of rateLimit() with
// its own separate in-memory fallback Map, while lib/rate-limit.ts had a
// second, independent copy with a different Map. Routes importing rateLimit
// from here vs. from lib/rate-limit.ts were tracking completely separate
// counters whenever Redis was unavailable — meaning the in-memory fallback
// rate limit was silently split across two disconnected caches. There is
// now exactly one implementation (lib/rate-limit.ts); this file re-exports
// it so existing imports don't break.

import Redis from 'ioredis';
import { createLogger } from './logger';

const logger = createLogger('redis');

let redis: Redis | null = null;

export const getRedis = (): Redis | null => {
  if (!redis) {
    const url = process.env.REDIS_URL;
    if (!url) {
      if (process.env.NODE_ENV === 'production') {
        logger.warn('REDIS_URL not configured — caching and rate limiting will use the in-memory fallback (per-instance only, not safe across multiple servers)');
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
      logger.error('Redis connection error', { message: error.message });
    });

    redis.on('connect', () => {
      logger.info('Redis connected');
    });
  }
  return redis;
};

// ============================================
// 🚦 RATE LIMITING — single source of truth lives in lib/rate-limit.ts
// ============================================

export { rateLimit } from './rate-limit';
