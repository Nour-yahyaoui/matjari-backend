// lib/db.ts
// Database connection with singleton pattern, transactions, and all helpers

import { neon, NeonQueryFunction } from '@neondatabase/serverless';

type SQL = NeonQueryFunction<any, any>;

let sqlInstance: SQL | null = null;

export function getDb(): SQL {
  if (sqlInstance) return sqlInstance;
  
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set in environment variables');
  }
  
  sqlInstance = neon(url);
  return sqlInstance;
}

// ============================================
// MANUAL TRANSACTION SUPPORT
// ============================================

export async function withTransaction<T>(
  callback: (sql: SQL) => Promise<T>
): Promise<T> {
  const sql = getDb();
  
  try {
    await sql`BEGIN`;
    const result = await callback(sql);
    await sql`COMMIT`;
    return result;
  } catch (error) {
    try {
      await sql`ROLLBACK`;
    } catch (rollbackError) {
      console.error('Rollback failed:', rollbackError);
    }
    throw error;
  }
}

// ============================================
// ✅ SAFE RESULT HELPERS (No iteration errors)
// ============================================

/**
 * Get first row from result safely
 */
export function getFirstRow<T = any>(result: any): T | null {
  if (!result) return null;
  if (Array.isArray(result) && result.length > 0) return result[0] as T;
  if (result && typeof result === 'object' && 'rows' in result) {
    return result.rows?.[0] || null;
  }
  return null;
}

/**
 * Get all rows as array safely
 */
export function getRows<T = any>(result: any): T[] {
  if (!result) return [];
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && 'rows' in result) {
    return result.rows || [];
  }
  return [];
}

/**
 * Get count from result safely
 */
export function getCount(result: any): number {
  if (!result) return 0;
  if (Array.isArray(result) && result.length > 0) {
    const first = result[0];
    if (first && typeof first === 'object' && 'total' in first) {
      return parseInt(first.total) || 0;
    }
    return result.length;
  }
  if (result && typeof result === 'object' && 'rowCount' in result) {
    return result.rowCount || 0;
  }
  return 0;
}

// ============================================
// RETRY LOGIC
// ============================================

export async function queryWithRetry<T>(
  queryFn: () => Promise<T>,
  retries: number = 3,
  delay: number = 1000
): Promise<T> {
  let lastError: Error | null = null;
  
  for (let i = 0; i < retries; i++) {
    try {
      return await queryFn();
    } catch (error: any) {
      lastError = error;
      const isNetworkError = error?.message?.includes('Network') || 
                            error?.message?.includes('timeout') ||
                            error?.code === 'ECONNRESET' ||
                            error?.code === 'ETIMEDOUT';
      
      if (isNetworkError && i < retries - 1) {
        await new Promise(resolve => setTimeout(resolve, delay * (i + 1)));
        continue;
      }
      throw error;
    }
  }
  
  throw lastError || new Error('Query failed after retries');
}

// ============================================
// PAGINATION HELPER
// ============================================

export function getPagination(params: { page?: number; limit?: number }) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 20));
  const offset = (page - 1) * limit;
  return { limit, offset, page };
}