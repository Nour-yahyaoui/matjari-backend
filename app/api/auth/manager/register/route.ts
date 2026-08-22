// app/api/auth/manager/register/route.ts
// ✅ FIXED: Proper error handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { rateLimit } from '@/lib/rate-limit';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { withTransaction, getFirstRow } from '@/lib/db';
import { env } from '@/lib/env';
import { createLogger } from '@/lib/logger';

const logger = createLogger('auth.manager.register.v2');

export async function POST(request: NextRequest) {
  try {
    // ✅ Rate Limiting
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'anonymous';
    const rateCheck = await rateLimit(`register:manager:${ip}`, 60000, 5);
    
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { 
          success: false, 
          error: `محاولات كثيرة. حاول بعد ${Math.ceil((rateCheck.resetTime - Date.now()) / 1000)} ثانية` 
        },
        { status: 429 }
      );
    }

    const { store_name, owner_name, phone, password, email, address } = await request.json();

    // ============================================
    // 1. VALIDATION
    // ============================================

    if (!store_name || !owner_name || !phone || !password) {
      return NextResponse.json({
        success: false,
        error: 'جميع الحقول مطلوبة: اسم المتجر، اسم المالك، الهاتف، كلمة المرور'
      }, { status: 400 });
    }

    const phoneRegex = /^\+216\d{8}$/;
    if (!phoneRegex.test(phone)) {
      return NextResponse.json({
        success: false,
        error: 'صيغة الهاتف: +216XXXXXXXX'
      }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json({
        success: false,
        error: 'كلمة المرور 6 أحرف على الأقل'
      }, { status: 400 });
    }

    if (store_name.length < 2) {
      return NextResponse.json({
        success: false,
        error: 'اسم المتجر قصير جداً'
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ============================================
    // 2. CHECK IF PHONE EXISTS
    // ============================================

    const existingResult = await sql`
      SELECT id FROM stores WHERE phone = ${phone} AND is_deleted = false
    `;
    const existingStore = getFirstRow(existingResult);

    if (existingStore) {
      return NextResponse.json({
        success: false,
        error: 'هذا الرقم مسجل مسبقاً'
      }, { status: 409 });
    }

    // ============================================
    // 3. GENERATE STORE CODE
    // ============================================

    const storeCode = 'ST' + Date.now().toString(36).toUpperCase().slice(-6);

    // Hash password before the transaction (CPU-bound, no need to hold the
    // DB connection open for it)
    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 12);

    // ✅ FIX: store, manager, store_ownership link, and default order
    // settings are now one real transaction — previously four+ separate
    // HTTP-driver statements. A failure anywhere in this chain (e.g. after
    // creating the store and manager but before linking ownership) left an
    // orphaned store/manager pair with a "used" phone number and no way to
    // ever log in or recover it without direct DB access.
    let store: any;
    let manager: any;

    await withTransaction(async (tx) => {
      // 4. CREATE STORE (Premium, 14 Days)
      const storeResult = await tx`
        INSERT INTO stores (
          name,
          owner_name,
          phone,
          email,
          address,
          store_code,
          plan_type,
          expires_at
        ) VALUES (
          ${store_name},
          ${owner_name},
          ${phone},
          ${email || null},
          ${address || null},
          ${storeCode},
          'premium',
          NOW() + INTERVAL '14 days'
        )
        RETURNING id, name, store_code, plan_type, expires_at
      `;
      store = getFirstRow(storeResult);

      if (!store) {
        throw new Error('فشل إنشاء المتجر');
      }

      // 5. CREATE MANAGER
      const managerResult = await tx`
        INSERT INTO managers (
          store_id,
          full_name,
          phone,
          password_hash,
          email,
          current_store_id
        ) VALUES (
          ${store.id},
          ${owner_name},
          ${phone},
          ${passwordHash},
          ${email || null},
          ${store.id}
        )
        RETURNING id, full_name, phone, email
      `;
      manager = getFirstRow(managerResult);

      if (!manager) {
        throw new Error('فشل إنشاء المدير');
      }

      // 6. LINK MANAGER TO STORE
      await tx`
        INSERT INTO store_ownership (store_id, manager_id, is_primary)
        VALUES (${store.id}, ${manager.id}, true)
        ON CONFLICT (store_id, manager_id) DO NOTHING
      `;

      // 7. CREATE DEFAULT ORDER SETTINGS
      await tx`
        INSERT INTO store_order_settings (
          store_id,
          orders_enabled,
          is_accepting_orders,
          min_order_amount,
          delivery_fee
        ) VALUES (
          ${store.id},
          false,
          true,
          0,
          0
        )
        ON CONFLICT (store_id) DO NOTHING
      `;
    });

    // ============================================
    // 8. GENERATE JWT TOKEN
    // ============================================

    const token = await new SignJWT({
      userId: manager.id,
      storeId: store.id,
      userType: 'manager',
      storeName: store.name,
      planType: 'premium'
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('7d')
      .sign(new TextEncoder().encode(env.JWT_SECRET));

    // ============================================
    // 9. AUDIT
    // ============================================

    await audit(
      request,
      {
        userId: manager.id,
        storeId: store.id,
        userType: 'manager'
      },
      AUDIT_ACTIONS.REGISTER,
      'user',
      manager.id,
      {
        store_name,
        owner_name,
        phone,
        email,
        store_code: store.store_code,
        plan_type: 'premium'
      }
    );

    // ============================================
    // 10. RESPONSE
    // ============================================

    const response = NextResponse.json({
      success: true,
      message: 'تم إنشاء المتجر بنجاح مع 14 يوم اشتراك مميز',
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
        planType: 'premium',
        expiresAt: store.expires_at,
        isActive: true
      }
    }, { status: 201 });

    response.headers.set('X-RateLimit-Limit', rateCheck.limit.toString());
    response.headers.set('X-RateLimit-Remaining', rateCheck.remaining.toString());
    response.headers.set('X-RateLimit-Reset', Math.ceil(rateCheck.resetTime / 1000).toString());

    return response;

  } catch (error: any) {
    logger.error('Manager register route failure', { message: error.message });

    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}