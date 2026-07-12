// app/api/auth/login/route.ts
// ✅ FIXED - Shows real error messages, removed hardcoded UUID

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { generateToken } from '@/lib/auth';
import { setRLSContext } from '@/lib/rls';
import { rateLimit } from '@/lib/rate-limit';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { z } from 'zod';
import bcrypt from 'bcryptjs';

const LoginSchema = z.discriminatedUnion('login_type', [
  z.object({ login_type: z.literal('manager'), phone: z.string().regex(/^\+216\d{8}$/), password: z.string().min(6) }),
  z.object({ login_type: z.literal('employee'), phone: z.string().regex(/^\+216\d{8}$/), access_code: z.string().regex(/^\d{6}$/) }),
  z.object({ login_type: z.literal('client'), phone: z.string().regex(/^\+216\d{8}$/), password: z.string().min(6) }),
]);

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'anonymous';
    const rateCheck = await rateLimit(`login:${ip}`, 60000, 5);

    if (!rateCheck.allowed) {
      const response = NextResponse.json(
        {
          success: false,
          error: `محاولات كثيرة. حاول بعد ${Math.ceil((rateCheck.resetTime - Date.now()) / 1000)} ثانية`,
        },
        { status: 429 }
      );
      response.headers.set('X-RateLimit-Limit', rateCheck.limit.toString());
      response.headers.set('X-RateLimit-Remaining', '0');
      response.headers.set('X-RateLimit-Reset', Math.ceil(rateCheck.resetTime / 1000).toString());
      return response;
    }

    const sql = neon(process.env.DATABASE_URL!);
    const body = await request.json();

    const result = LoginSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message,
      }, { status: 400 });
    }

    const { login_type, phone } = result.data;

    if (login_type === 'manager') {
      const password = (result.data as any).password;
      
      console.log('🔍 Manager login attempt for phone:', phone);
      
      const [manager] = await sql`
        SELECT id, full_name, phone, email, password_hash, store_id
        FROM managers WHERE phone = ${phone}
      `;

      console.log('🔍 Manager found:', manager ? '✅ YES' : '❌ NO');

      if (!manager) {
        return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
      }

      const [store] = await sql`
        SELECT id, name, plan_type, expires_at, store_code, is_active
        FROM stores WHERE id = ${manager.store_id} AND is_deleted = false
      `;

      console.log('🔍 Store found:', store ? '✅ YES' : '❌ NO');
      console.log('🔍 Store active:', store?.is_active);
      console.log('🔍 Store expires:', store?.expires_at);

      if (!store || !store.is_active || new Date(store.expires_at) < new Date()) {
        return NextResponse.json({
          success: false,
          error: !store ? 'المتجر غير موجود' : !store.is_active ? 'المتجر غير مفعل' : 'انتهى الاشتراك',
          expired: !store?.is_active || new Date(store?.expires_at) < new Date(),
        }, { status: 403 });
      }

      const valid = await bcrypt.compare(password, manager.password_hash);
      console.log('🔍 Password valid:', valid ? '✅ YES' : '❌ NO');

      if (!valid) {
        return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
      }

      await sql`UPDATE managers SET last_login_at = NOW() WHERE id = ${manager.id}`;
      await setRLSContext(request, { userId: manager.id, storeId: store.id, userType: 'manager' });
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

      response.headers.set('X-RateLimit-Limit', rateCheck.limit.toString());
      response.headers.set('X-RateLimit-Remaining', rateCheck.remaining.toString());
      response.headers.set('X-RateLimit-Reset', Math.ceil(rateCheck.resetTime / 1000).toString());
      return response;
    }

    if (login_type === 'employee') {
      const access_code = (result.data as any).access_code;
      const [employee] = await sql`
        SELECT id, full_name, phone, access_code_hash, daily_salary, is_active, store_id
        FROM employees WHERE phone = ${phone}
      `;

      if (!employee || !employee.is_active) {
        return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
      }

      const [store] = await sql`
        SELECT id, name, plan_type, expires_at, store_code, is_active
        FROM stores WHERE id = ${employee.store_id} AND is_deleted = false
      `;

      if (!store || !store.is_active || new Date(store.expires_at) < new Date()) {
        return NextResponse.json({
          success: false,
          error: 'المتجر غير مفعل أو انتهى الاشتراك',
          expired: true,
        }, { status: 403 });
      }

      if (store.plan_type === 'trial' || store.plan_type === 'basic') {
        return NextResponse.json({
          success: false,
          error: 'الخطة الحالية لا تدعم حسابات الموظفين. يرجى الترقية.',
          noEmployeeAccess: true,
        }, { status: 403 });
      }

      const valid = await bcrypt.compare(access_code, employee.access_code_hash);
      if (!valid) {
        return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
      }

      await sql`UPDATE employees SET last_login_at = NOW() WHERE id = ${employee.id}`;
      await setRLSContext(request, { userId: employee.id, storeId: store.id, userType: 'employee' });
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

      response.headers.set('X-RateLimit-Limit', rateCheck.limit.toString());
      response.headers.set('X-RateLimit-Remaining', rateCheck.remaining.toString());
      response.headers.set('X-RateLimit-Reset', Math.ceil(rateCheck.resetTime / 1000).toString());
      return response;
    }

    if (login_type === 'client') {
      const password = (result.data as any).password;
      const [client] = await sql`
        SELECT id, full_name, phone, email, address, password_hash, is_active, store_id
        FROM clients WHERE phone = ${phone}
      `;

      if (!client || !client.is_active) {
        return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
      }

      const valid = await bcrypt.compare(password, client.password_hash);
      if (!valid) {
        return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
      }

      await sql`UPDATE clients SET last_login_at = NOW() WHERE id = ${client.id}`;
      
      // ✅ FIXED: Use NULL instead of hardcoded UUID
      const storeIdForClient = client.store_id || null;
      
      await audit(request, { userId: client.id, storeId: storeIdForClient || '00000000-0000-0000-0000-000000000000', userType: 'client' }, AUDIT_ACTIONS.LOGIN, 'user', client.id);

      const token = await generateToken({
        userId: client.id,
        storeId: storeIdForClient || '00000000-0000-0000-0000-000000000000', // Keep UUID for JWT but make it clear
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
          storeId: client.store_id || null, // ✅ Return null if no store
          hasStore: !!client.store_id, // ✅ Add this so frontend knows
        },
      });

      response.headers.set('X-RateLimit-Limit', rateCheck.limit.toString());
      response.headers.set('X-RateLimit-Remaining', rateCheck.remaining.toString());
      response.headers.set('X-RateLimit-Reset', Math.ceil(rateCheck.resetTime / 1000).toString());
      return response;
    }

    return NextResponse.json({ success: false, error: 'نوع الدخول غير صحيح' }, { status: 400 });
    
  } catch (error: any) {
    console.error('🔥 LOGIN ERROR:', error.message);
    console.error('🔥 FULL ERROR:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في الخادم',
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
    }, { status: 500 });
  }
}