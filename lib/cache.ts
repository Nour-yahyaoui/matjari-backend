// lib/cache.ts
// Response caching with Redis - Production Ready

import { getRedis } from './redis';

export const cache = {
  /**
   * Get cached data
   */
  async get<T>(key: string): Promise<T | null> {
    const redis = getRedis();
    if (!redis) return null;
    
    try {
      const data = await redis.get(key);
      if (!data) return null;
      return JSON.parse(data) as T;
    } catch (error) {
      console.error('Cache get error:', error);
      return null;
    }
  },

  /**
   * Set cached data with TTL (seconds)
   */
  async set<T>(key: string, data: T, ttl: number = 300): Promise<void> {
    const redis = getRedis();
    if (!redis) return;
    
    try {
      await redis.setex(key, ttl, JSON.stringify(data));
    } catch (error) {
      console.error('Cache set error:', error);
    }
  },

  /**
   * Delete a specific cache key
   */
  async delete(key: string): Promise<void> {
    const redis = getRedis();
    if (!redis) return;
    
    try {
      await redis.del(key);
    } catch (error) {
      console.error('Cache delete error:', error);
    }
  },

  /**
   * Delete all keys matching a pattern
   * Example: cache.deletePattern('dashboard:store_123:*')
   */
  async deletePattern(pattern: string): Promise<void> {
    const redis = getRedis();
    if (!redis) return;
    
    try {
      const keys = await redis.keys(pattern);
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } catch (error) {
      console.error('Cache delete pattern error:', error);
    }
  },

  /**
   * Check if cache key exists
   */
  async exists(key: string): Promise<boolean> {
    const redis = getRedis();
    if (!redis) return false;
    
    try {
      const result = await redis.exists(key);
      return result === 1;
    } catch (error) {
      console.error('Cache exists error:', error);
      return false;
    }
  },

  /**
   * Get TTL (seconds remaining) for a key
   */
  async ttl(key: string): Promise<number> {
    const redis = getRedis();
    if (!redis) return -2;
    
    try {
      return await redis.ttl(key);
    } catch (error) {
      console.error('Cache ttl error:', error);
      return -2;
    }
  },
};

// ============================================
// 🔑 CACHE KEY GENERATORS
// ============================================

export const cacheKeys = {
  // Dashboard
  dashboard: (storeId: string, date: string) => `dashboard:${storeId}:${date}`,
  stats: (storeId: string, date: string) => `stats:${storeId}:${date}`,
  globalStats: (userId: string, date: string) => `global:${userId}:${date}`,
   dashboardStats: (storeId: string) => `dashboard:stats:${storeId}`,
  
  // Products
  products: (storeId: string, page: number, search: string, category: string) => 
    `products:${storeId}:${page}:${search || 'all'}:${category || 'all'}`,
  product: (productId: string) => `product:${productId}`,
  
  // Orders
  orders: (storeId: string, status: string, page: number) => 
    `orders:${storeId}:${status || 'all'}:${page}`,
  order: (orderId: string) => `order:${orderId}`,
  
  // Sales
  sales: (storeId: string, page: number) => `sales:${storeId}:${page}`,
  
  // Debts
  debts: (storeId: string, status: string, page: number) => 
    `debts:${storeId}:${status || 'all'}:${page}`,
  
  // Employees
  employees: (storeId: string, page: number) => `employees:${storeId}:${page}`,
  
  // Clients
  clients: (storeId: string, page: number, search: string) => 
    `clients:${storeId}:${page}:${search || 'all'}`,
  
  // Stock
  stock: (storeId: string, page: number) => `stock:${storeId}:${page}`,
  stockMovements: (storeId: string, page: number) => `movements:${storeId}:${page}`,
  
  // Stores
  store: (storeId: string) => `store:${storeId}`,
  stores: (userId: string) => `stores:${userId}`,
  storeSettings: (storeId: string) => `settings:${storeId}`,
  
  // Financials
  financials: (storeId: string, date: string, page: number) => 
    `financials:${storeId}:${date}:${page}`,
  financialSummary: (storeId: string, days: number) => 
    `summary:${storeId}:${days}`,
  
  // Reports
  reports: (storeId: string, date: string) => `reports:${storeId}:${date}`,
  
  // User
  user: (userId: string) => `user:${userId}`,

  // Build pattern for cache invalidation
  pattern: {
    store: (storeId: string) => `*:${storeId}:*`,
    product: (productId: string) => `product:${productId}`,
    order: (orderId: string) => `order:${orderId}`,
    user: (userId: string) => `*:${userId}:*`,
  },
};

// ============================================
// 🧹 CACHE INVALIDATION HELPERS
// ============================================

export const invalidate = {
  /**
   * Invalidate all caches for a specific store
   */
  store: async (storeId: string): Promise<void> => {
    await cache.deletePattern(`*:${storeId}:*`);
  },

  /**
   * Invalidate product cache
   */
  product: async (productId: string): Promise<void> => {
    await cache.delete(`product:${productId}`);
    // Also invalidate product lists (they will be rebuilt on next request)
    // This is a simple approach - you can be more specific if needed
  },

  /**
   * Invalidate order cache
   */
  order: async (orderId: string): Promise<void> => {
    await cache.delete(`order:${orderId}`);
  },

  /**
   * Invalidate user cache
   */
  user: async (userId: string): Promise<void> => {
    await cache.deletePattern(`*:${userId}:*`);
  },

  /**
   * Invalidate all caches
   * USE WITH CAUTION
   */
  all: async (): Promise<void> => {
    await cache.deletePattern('*');
  },
};