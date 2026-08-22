// lib/rls.ts
// RLS context helper — sets PostgreSQL session variables for RLS.
//
// ⚠️ IMPORTANT SCOPING NOTE (read before using):
// Postgres session variables (`SET LOCAL ...` / `set_app_context(...)`) only
// live on the ONE physical connection they were set on. The Neon HTTP driver
// (`getDb()` in lib/db.ts) opens a new connection per query, so calling
// `setRLSContext()` against it — as the previous version of this file did on
// every request — set the variable on a connection that was immediately
// discarded. It never protected anything; it silently no-op'd.
//
// This app's real authorization boundary is (and must remain) the explicit
// `WHERE store_id = ${auth.storeId}` filter applied in every query — that is
// what's actually being enforced today, and it has been audited across the
// [id] routes. Treat DB-level RLS as defense-in-depth ON TOP OF that, not a
// replacement for it.
//
// RLS session context now only works — and should only be relied on —
// inside a held connection, i.e. inside withTransaction()/withConnection()
// from lib/db.ts, where SET LOCAL persists for the life of that one
// transaction/connection. Use setRLSContextOnClient() there.

import { NextRequest } from 'next/server';
import { NeonQueryFunction } from '@neondatabase/serverless';
import { verifyAuth } from './auth';

export interface RLSContext {
  userId: string;
  storeId: string;
  userType: 'manager' | 'employee' | 'client';
}

/**
 * Sets RLS session variables on a SQL function bound to a single held
 * connection (i.e. the `tx` passed into a withTransaction() callback, or the
 * `sql` from withConnection()). Safe to use there — unsafe/no-op anywhere
 * else, which is why this no longer accepts the plain HTTP driver.
 */
export async function setRLSContextOnClient(
  sql: NeonQueryFunction<any, any>,
  context: RLSContext
): Promise<void> {
  await sql`
    SELECT set_app_context(
      ${context.userId}::UUID,
      ${context.storeId}::UUID,
      ${context.userType}
    )
  `;
}

/**
 * Convenience: verify auth from the request and return the RLS context to
 * pass into setRLSContextOnClient() once you're inside a held connection.
 * Does NOT touch the database itself.
 */
export async function getRLSContextFromRequest(
  request: NextRequest
): Promise<RLSContext> {
  const auth = await verifyAuth(request);
  if (!auth.success) {
    throw new Error(auth.error);
  }
  return {
    userId: auth.payload.userId,
    storeId: auth.payload.storeId,
    userType: auth.payload.userType,
  };
}

export function getStoreIdFromRequest(request: NextRequest): string | null {
  const url = new URL(request.url);
  const storeId = url.searchParams.get('storeId');
  return storeId || null;
}
