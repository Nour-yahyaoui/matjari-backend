// app/api/auth/login/route.ts
// ✅ PRODUCTION HARDENED: no PII in logs, per-account lockout in addition to
// per-IP rate limiting, generic error messages, structured logging via
// lib/logger instead of console.log.

import { NextRequest, NextResponse } from 'next/server';
import { generateToken } from '@/lib/auth';
import { getDb, getFirstRow } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { createLogger } from '@/lib/logger';
import { z } from 'zod';
import bcrypt from 'bcryptjs';

const logger = createLogger('auth.login');

const LoginSchema = z.discriminatedUnion('login_type', [
  z.object({ login_type: z.literal('manager'), phone: z.string().regex(/^\+216\d{8}$/), password: z.string().min(6) }),
  z.object({ login_type: z.literal('employee'), phone: z.string().regex(/^\+216\d{8}$/), access_code: z.string().regex(/^\d{6}$/) }),
  z.object({ login_type: z.literal('client'), phone: z.string().regex(/^\+216\d{8}$/), password: z.string().min(6) }),
]);

const GENERIC_AUTH_ERROR = 'بيانات الدخول غير صحيحة';

function rateLimitHeaders(res: NextResponse, rc: { limit: number; remaining: number; resetTime: number }) {
  res.headers.set('X-RateLimit-Limit', rc.limit.toString());
  res.headers.set('X-RateLimit-Remaining', rc.remaining.toString());
  res.headers.set('X-RateLimit-Reset', Math.ceil(rc.resetTime / 1000).toString());
  return res;
}

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous';

    // Per-IP limiter: coarse abuse protection across all accounts.
    const ipCheck = await rateLimit(`login:ip:${ip}`, 60_000, 10);
    if (!ipCheck.allowed) {
      const res = NextResponse.json(
        { success: false, error: `محاولات كثيرة. حاول بعد ${Math.ceil((ipCheck.resetTime - Date.now()) / 1000)} ثانية` },
        { status: 429 }
      );
      return rateLimitHeaders(res, ipCheck);
    }

    const sql = getDb();
    const body = await request.json();

    const result = LoginSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error.issues[0].message }, { status: 400 });
    }

    const { login_type, phone } = result.data;

    // Per-account limiter: stops targeted brute force against a single
    // phone number even if the attacker rotates IPs, and independently
    // stops one attacker from locking out other accounts by IP alone.
    const accountKey = `login:account:${login_type}:${phone}`;
    const accountCheck = await rateLimit(accountKey, 15 * 60_000, 8);
    if (!accountCheck.allowed) {
      const res = NextResponse.json(
        { success: false, error: `تم إيقاف هذا الحساب مؤقتاً. حاول بعد ${Math.ceil((accountCheck.resetTime - Date.now()) / 1000 / 60)} دقيقة` },
        { status: 429 }
      );
      return rateLimitHeaders(res, accountCheck);
    }

    if (login_type === 'manager') {
      const password = (result.data as any).password;

      const managerResult = await sql`
        SELECT id, full_name, phone, email, password_hash, store_id
        FROM managers WHERE phone = ${phone}
      `;
      const manager = getFirstRow<any>(managerResult);

      if (!manager) {
        return rateLimitHeaders(
          NextResponse.json({ success: false, error: GENERIC_AUTH_ERROR }, { status: 401 }),
          accountCheck
        );
      }

      const storeResult = await sql`
        SELECT id, name, plan_type, expires_at, store_code, is_active
        FROM stores WHERE id = ${manager.store_id} AND is_deleted = false
      `;
      const store = getFirstRow<any>(storeResult);

      if (!store || !store.is_active || new Date(store.expires_at) < new Date()) {
        return NextResponse.json({
          success: false,
          error: !store ? 'المتجر غير موجود' : !store.is_active ? 'المتجر غير مفعل' : 'انتهى الاشتراك',
          expired: !store?.is_active || new Date(store?.expires_at) < new Date(),
        }, { status: 403 });
      }

      const valid = await bcrypt.compare(password, manager.password_hash);
      if (!valid) {
        logger.warn('Failed manager login attempt', { storeId: store.id });
        return rateLimitHeaders(
          NextResponse.json({ success: false, error: GENERIC_AUTH_ERROR }, { status: 401 }),
          accountCheck
        );
      }

      await sql`UPDATE managers SET last_login_at = NOW() WHERE id = ${manager.id}`;
      await audit(request, { userId: manager.id, storeId: store.id, userType: 'manager' }, AUDIT_ACTIONS.LOGIN, 'user', manager.id);

      const token = await generateToken({
        userId: manager.id,
        storeId: store.id,
        userType: 'manager',
        storeName: store.name,
        planType: store.plan_type,
      });

      const response = NextResponse.json({
        success: true,
        token,
        user: {
          id: manager.id,
          fullName: manager.full_name,
          phone: manager.phone,
          email: manager.email,
          type: 'manager',
          storeId: store.id,
          storeName: store.name,
          storeCode: store.store_code,
          planType: store.plan_type,
          expiresAt: store.expires_at,
          isActive: new Date(store.expires_at) > new Date(),
        },
      });
      return rateLimitHeaders(response, ipCheck);
    }

    if (login_type === 'employee') {
      const access_code = (result.data as any).access_code;
      const employeeResult = await sql`
        SELECT id, full_name, phone, access_code_hash, daily_salary, is_active, store_id
        FROM employees WHERE phone = ${phone}
      `;
      const employee = getFirstRow<any>(employeeResult);

      if (!employee || !employee.is_active) {
        return rateLimitHeaders(
          NextResponse.json({ success: false, error: GENERIC_AUTH_ERROR }, { status: 401 }),
          accountCheck
        );
      }

      const storeResult = await sql`
        SELECT id, name, plan_type, expires_at, store_code, is_active
        FROM stores WHERE id = ${employee.store_id} AND is_deleted = false
      `;
      const store = getFirstRow<any>(storeResult);

      if (!store || !store.is_active || new Date(store.expires_at) < new Date()) {
        return NextResponse.json({ success: false, error: 'المتجر غير مفعل أو انتهى الاشتراك', expired: true }, { status: 403 });
      }

      if (store.plan_type === 'trial' || store.plan_type === 'basic') {
        return NextResponse.json({ success: false, error: 'الخطة الحالية لا تدعم حسابات الموظفين. يرجى الترقية.', noEmployeeAccess: true }, { status: 403 });
      }

      const valid = await bcrypt.compare(access_code, employee.access_code_hash);
      if (!valid) {
        logger.warn('Failed employee login attempt', { storeId: store.id });
        return rateLimitHeaders(
          NextResponse.json({ success: false, error: GENERIC_AUTH_ERROR }, { status: 401 }),
          accountCheck
        );
      }

      await sql`UPDATE employees SET last_login_at = NOW() WHERE id = ${employee.id}`;
      await audit(request, { userId: employee.id, storeId: store.id, userType: 'employee' }, AUDIT_ACTIONS.LOGIN, 'user', employee.id);

      const token = await generateToken({
        userId: employee.id,
        storeId: store.id,
        userType: 'employee',
        storeName: store.name,
      }, '12h');

      const response = NextResponse.json({
        success: true,
        token,
        user: {
          id: employee.id,
          fullName: employee.full_name,
          phone: employee.phone,
          type: 'employee',
          dailySalary: employee.daily_salary,
          storeId: store.id,
          storeName: store.name,
          storeCode: store.store_code,
        },
      });
      return rateLimitHeaders(response, ipCheck);
    }

    if (login_type === 'client') {
      const password = (result.data as any).password;
      const clientResult = await sql`
        SELECT id, full_name, phone, email, address, password_hash, is_active, store_id
        FROM clients WHERE phone = ${phone}
      `;
      const client = getFirstRow<any>(clientResult);

      if (!client || !client.is_active) {
        return rateLimitHeaders(
          NextResponse.json({ success: false, error: GENERIC_AUTH_ERROR }, { status: 401 }),
          accountCheck
        );
      }

      const valid = await bcrypt.compare(password, client.password_hash);
      if (!valid) {
        logger.warn('Failed client login attempt');
        return rateLimitHeaders(
          NextResponse.json({ success: false, error: GENERIC_AUTH_ERROR }, { status: 401 }),
          accountCheck
        );
      }

      await sql`UPDATE clients SET last_login_at = NOW() WHERE id = ${client.id}`;

      const storeIdForClient = client.store_id || null;
      const NO_STORE_UUID = '00000000-0000-0000-0000-000000000000';

      await audit(
        request,
        { userId: client.id, storeId: storeIdForClient || NO_STORE_UUID, userType: 'client' },
        AUDIT_ACTIONS.LOGIN,
        'user',
        client.id
      );

      const token = await generateToken({
        userId: client.id,
        storeId: storeIdForClient || NO_STORE_UUID,
        userType: 'client',
      }, '30d');

      const response = NextResponse.json({
        success: true,
        token,
        user: {
          id: client.id,
          fullName: client.full_name,
          phone: client.phone,
          email: client.email,
          address: client.address,
          type: 'client',
          storeId: client.store_id || null,
          hasStore: !!client.store_id,
        },
      });
      return rateLimitHeaders(response, ipCheck);
    }

    return NextResponse.json({ success: false, error: 'نوع الدخول غير صحيح' }, { status: 400 });
  } catch (error: any) {
    logger.error('Login route failure', { message: error.message });
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}
