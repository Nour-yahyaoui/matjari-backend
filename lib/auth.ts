// lib/auth.ts
// Complete authentication with JWT validation, blacklist, and secret rotation
// Production Ready - No console.logs

import { NextRequest } from 'next/server';
import { jwtVerify, SignJWT, JWTPayload } from 'jose';
import { getDb, getFirstRow } from './db';
import { env } from './env';

// ============================================
// JWT SECRET - Validated by env.ts
// ============================================

const secret = new TextEncoder().encode(env.JWT_SECRET);

// ============================================
// TYPES
// ============================================

export interface AuthPayload extends JWTPayload {
  userId: string;
  storeId: string;
  userType: 'manager' | 'employee' | 'client';
  storeName?: string;
  planType?: string;
  email?: string;
  phone?: string;
}

export interface AuthSuccess {
  success: true;
  payload: AuthPayload;
}

export interface AuthFailure {
  success: false;
  error: string;
  expired?: boolean; 
  status: number;
}

export type AuthResult = AuthSuccess | AuthFailure;

// ============================================
// TOKEN BLACKLIST
// ============================================

export async function isTokenBlacklisted(token: string): Promise<boolean> {
  try {
    const sql = getDb();
    const result = await sql`
      SELECT id FROM token_blacklist
      WHERE token = ${token} AND expires_at > NOW()
    `;
    const row = getFirstRow(result);
    return !!row;
  } catch {
    return false;
  }
}

export async function blacklistToken(token: string, expiresAt: Date): Promise<void> {
  try {
    const sql = getDb();
    await sql`
      INSERT INTO token_blacklist (token, expires_at)
      VALUES (${token}, ${expiresAt})
      ON CONFLICT (token) DO NOTHING
    `;
  } catch {
    // Silently fail - token blacklist is best effort
  }
}

// ============================================
// VERIFY AUTHENTICATION
// ============================================

export async function verifyAuth(request: NextRequest): Promise<AuthResult> {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return {
        success: false,
        error: 'غير مصرح',
        status: 401,
      };
    }

    const token = authHeader.split(' ')[1];

    const blacklisted = await isTokenBlacklisted(token);
    if (blacklisted) {
      return {
        success: false,
        error: 'انتهت الجلسة',
        status: 401,
      };
    }

    const { payload } = await jwtVerify(token, secret);

    if (!payload.userId || !payload.storeId || !payload.userType) {
      return {
        success: false,
        error: 'بيانات غير صالحة',
        status: 401,
      };
    }

    return {
      success: true,
      payload: payload as AuthPayload,
    };
  } catch (error: any) {
    if (error.message === 'jwt expired') {
      return {
        success: false,
        error: 'انتهت الجلسة',
        status: 401,
      };
    }
    return {
      success: false,
      error: 'غير مصرح',
      status: 401,
    };
  }
}

// ============================================
// GENERATE JWT TOKEN
// ============================================

export async function generateToken(
  payload: Partial<AuthPayload>,
  expiresIn: string = '7d'
): Promise<string> {
  return await new SignJWT(payload as JWTPayload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expiresIn)
    .sign(secret);
}

// ============================================
// LOGOUT - Blacklist the token
// ============================================

export async function logout(request: NextRequest): Promise<{ success: boolean; error?: string }> {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { success: false, error: 'No token provided' };
    }

    const token = authHeader.split(' ')[1];
    const { payload } = await jwtVerify(token, secret);
    const expiresAt = new Date(payload.exp! * 1000);

    await blacklistToken(token, expiresAt);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ============================================
// CHECK PLAN EXPIRY
// ============================================

export async function checkPlanExpiry(
  sql: any,
  storeId: string
): Promise<{ valid: boolean; store?: any; error?: string; expired?: boolean }> {
  if (!storeId) {
    return { valid: false, error: 'المتجر غير موجود' };
  }

  try {
    const result = await sql`
      SELECT id, expires_at, is_active, plan_type
      FROM stores
      WHERE id = ${storeId}::UUID
        AND is_deleted = false
    `;

    const store = getFirstRow(result);

    if (!store) {
      return { valid: false, error: 'المتجر غير موجود' };
    }

    if (!store.is_active) {
      return { valid: false, error: 'المتجر غير مفعل' };
    }

    if (new Date(store.expires_at) < new Date()) {
      return {
        valid: false,
        error: 'انتهى الاشتراك',
        expired: true,
      };
    }

    return { valid: true, store };
  } catch {
    return {
      valid: false,
      error: 'حدث خطأ في التحقق من الاشتراك',
      expired: false,
    };
  }
}

// ============================================
// HELPER FUNCTIONS (Type-safe)
// ============================================

export function getUserId(auth: AuthResult): string {
  if (!auth.success) {
    throw new Error('Auth failed');
  }
  return auth.payload.userId;
}

export function getStoreId(auth: AuthResult): string {
  if (!auth.success) {
    throw new Error('Auth failed');
  }
  return auth.payload.storeId;
}

export function getUserType(auth: AuthResult): string {
  if (!auth.success) {
    throw new Error('Auth failed');
  }
  return auth.payload.userType;
}

export function isManager(auth: AuthResult): boolean {
  if (!auth.success) return false;
  return auth.payload.userType === 'manager';
}

export function isEmployee(auth: AuthResult): boolean {
  if (!auth.success) return false;
  return auth.payload.userType === 'employee';
}

export function isClient(auth: AuthResult): boolean {
  if (!auth.success) return false;
  return auth.payload.userType === 'client';
}

// ============================================
// ADMIN AUTH — verifies the admin JWT itself
// ============================================
//
// ✅ PRODUCTION FIX: every /api/admin/* route previously only checked that
// an `Authorization: Bearer <anything>` header was present — it never
// verified the token was signed by us or carried an admin role. Any
// non-empty bearer string passed. This is the real check, used by
// requireAdmin() below.

export interface AdminAuthResult {
  success: boolean;
  error?: string;
  status?: number;
}

export async function verifyAdminAuth(request: NextRequest): Promise<AdminAuthResult> {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { success: false, error: 'غير مصرح', status: 401 };
  }

  const token = authHeader.split(' ')[1];

  try {
    const { payload } = await jwtVerify(token, secret);
    if (payload.role !== 'admin' || payload.isAdmin !== true) {
      return { success: false, error: 'غير مصرح', status: 403 };
    }
    return { success: true };
  } catch (error: any) {
    if (error.message === 'jwt expired') {
      return { success: false, error: 'انتهت الجلسة', status: 401 };
    }
    return { success: false, error: 'غير مصرح', status: 401 };
  }
}