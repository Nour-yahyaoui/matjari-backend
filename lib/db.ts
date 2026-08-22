// lib/db.ts
// Database connection layer.
//
// ✅ PRODUCTION FIX: the previous version used the Neon *HTTP* driver
// (`neon()`) for everything, including `withTransaction()` and RLS session
// context. The HTTP driver opens a brand new connection per query — it does
// NOT support multi-statement transactions or session state. That meant
// `BEGIN`/`COMMIT`/`ROLLBACK` and `set_app_context(...)` were silently
// no-ops running against unrelated connections, so failed multi-step writes
// (payments, stock adjustments, order flows) were never actually rolled
// back, and RLS session variables never actually applied.
//
// Fix: use a pooled WebSocket `Pool` (still from @neondatabase/serverless)
// for anything that needs a real session — transactions and RLS context —
// and keep the cheap HTTP driver for simple single-statement reads where
// per-request connection overhead doesn't matter.

import { neon, neonConfig, Pool, NeonQueryFunction, PoolClient } from '@neondatabase/serverless';
import ws from 'ws';

neonConfig.webSocketConstructor = ws;

type SQL = NeonQueryFunction<any, any>;

// ============================================
// HTTP DRIVER — fast, connectionless, single statements only
// ============================================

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
// POOLED DRIVER — real sessions for transactions & RLS context
// ============================================

let pool: Pool | null = null;

export function getPool(): Pool {
  if (pool) return pool;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set in environment variables');
  }

  pool = new Pool({ connectionString: url, max: 10 });
  pool.on('error', (err) => {
    // eslint-disable-next-line no-console
    console.error('Postgres pool error:', err.message);
  });
  return pool;
}

/**
 * Tagged-template query function bound to a single held client — behaves
 * like the neon() sql tag, but every call within the same withTransaction()
 * callback runs on the SAME connection/session, so BEGIN/COMMIT/ROLLBACK
 * and SET LOCAL session variables actually work.
 */
function makeClientSql(client: PoolClient): SQL {
  const tagFn = async (strings: TemplateStringsArray, ...values: any[]) => {
    let text = '';
    strings.forEach((s, i) => {
      text += s;
      if (i < values.length) text += `$${i + 1}`;
    });
    const result = await client.query(text, values);
    return result.rows;
  };
  return tagFn as unknown as SQL;
}

// ============================================
// REAL TRANSACTION SUPPORT
// ============================================

export async function withTransaction<T>(
  callback: (sql: SQL) => Promise<T>
): Promise<T> {
  const p = getPool();
  const client = await p.connect();
  const tx = makeClientSql(client);

  try {
    await client.query('BEGIN');
    const result = await callback(tx);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError: any) {
      // eslint-disable-next-line no-console
      console.error('Rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Run a callback against a single held connection WITHOUT wrapping it in a
 * transaction — used for RLS context, which needs SET to persist across
 * several queries in the same request but doesn't need atomicity.
 */
export async function withConnection<T>(
  callback: (sql: SQL, client: PoolClient) => Promise<T>
): Promise<T> {
  const p = getPool();
  const client = await p.connect();
  const sql = makeClientSql(client);
  try {
    return await callback(sql, client);
  } finally {
    client.release();
  }
}

// ============================================
// ✅ SAFE RESULT HELPERS (No iteration errors)
// ============================================

export function getFirstRow<T = any>(result: any): T | null {
  if (!result) return null;
  if (Array.isArray(result) && result.length > 0) return result[0] as T;
  if (result && typeof result === 'object' && 'rows' in result) {
    return result.rows?.[0] || null;
  }
  return null;
}

export function getRows<T = any>(result: any): T[] {
  if (!result) return [];
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && 'rows' in result) {
    return result.rows || [];
  }
  return [];
}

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
// RETRY LOGIC (network errors only — never retries after a partial write
// without a transaction, since retrying a non-idempotent write is unsafe)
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
      const isNetworkError =
        error?.message?.includes('Network') ||
        error?.message?.includes('timeout') ||
        error?.code === 'ECONNRESET' ||
        error?.code === 'ETIMEDOUT';

      if (isNetworkError && i < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delay * (i + 1)));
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
