// lib/rls.ts
// RLS context middleware - sets PostgreSQL session variables for RLS

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from './auth';
import { getDb } from './db';

export interface RLSContext {
  userId: string;
  storeId: string;
  userType: 'manager' | 'employee' | 'client';
}

export async function setRLSContext(
  request: NextRequest,
  context: RLSContext
): Promise<boolean> {
  try {
    const sql = getDb();
    
    await sql`
      SELECT set_app_context(
        ${context.userId}::UUID,
        ${context.storeId}::UUID,
        ${context.userType}
      )
    `;
    
    return true;
  } catch (error) {
    console.error('Failed to set RLS context:', error);
    return false;
  }
}

export async function withRLS<T>(
  request: NextRequest,
  callback: (sql: any) => Promise<T>
): Promise<T> {
  const auth = await verifyAuth(request);
  
  if (!auth.success) {
    throw new Error(auth.error);
  }
  
  const sql = getDb();
  
  // Set RLS context
  await sql`
    SELECT set_app_context(
      ${auth.payload!.userId}::UUID,
      ${auth.payload!.storeId}::UUID,
      ${auth.payload!.userType}
    )
  `;
  
  return await callback(sql);
}

export function getStoreIdFromRequest(request: NextRequest): string | null {
  const url = new URL(request.url);
  const storeId = url.searchParams.get('storeId');
  return storeId || null;
}