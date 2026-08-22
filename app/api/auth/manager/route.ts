// app/api/auth/manager/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { withTransaction, getFirstRow } from '../../../../lib/db';
import { env } from '../../../../lib/env';
import { rateLimit } from '../../../../lib/rate-limit';
import { createLogger } from '../../../../lib/logger';

const logger = createLogger('auth.manager.register');

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous';
    const rc = await rateLimit(`register:${ip}`, 60_000, 5);
    if (!rc.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة، حاول لاحقاً' }, { status: 429 });
    }

    const { store_name, owner_name, phone, password, email, address } = await request.json();

    if (!store_name || !owner_name || !phone || !password) {
      return NextResponse.json({ success: false, error: 'جميع الحقول مطلوبة: اسم المتجر، اسم المالك، الهاتف، كلمة المرور' }, { status: 400 });
    }

    const phoneRegex = /^\+216\d{8}$/;
    if (!phoneRegex.test(phone)) {
      return NextResponse.json({ success: false, error: 'صيغة الهاتف: +216XXXXXXXX' }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json({ success: false, error: 'كلمة المرور 6 أحرف على الأقل' }, { status: 400 });
    }

    if (store_name.length < 2) {
      return NextResponse.json({ success: false, error: 'اسم المتجر قصير جداً' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check if phone already exists
    const existingResult = await sql`SELECT id FROM stores WHERE phone = ${phone} AND is_deleted = false`;
    const existingStore = getFirstRow(existingResult);
    if (existingStore) return NextResponse.json({ success: false, error: 'هذا الرقم مسجل مسبقاً' }, { status: 409 });

    // Generate unique store code
    const storeCode = 'ST' + Date.now().toString(36).toUpperCase().slice(-6);

    // Hash password before the transaction (bcrypt is CPU-bound, no need to
    // hold the DB connection open for it)
    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 12);

    // ✅ FIX: store creation + manager creation are now atomic — previously
    // a failure between the two left an orphaned store with a trial plan
    // and no manager able to log into it at all (unrecoverable without
    // direct DB access, since the phone number is now "taken" but useless).
    let store: any;
    let manager: any;

    await withTransaction(async (tx) => {
      const storeResult = await tx`
        INSERT INTO stores (name, owner_name, phone, email, address, store_code, plan_type, expires_at)
        VALUES (${store_name}, ${owner_name}, ${phone}, ${email || null}, ${address || null}, ${storeCode}, 'trial', NOW() + INTERVAL '14 days')
        RETURNING *
      `;
      store = getFirstRow(storeResult);

      if (!store) {
        throw new Error('فشل في إنشاء المتجر');
      }

      const managerResult = await tx`
        INSERT INTO managers (store_id, full_name, phone, password_hash, email)
        VALUES (${store.id}, ${owner_name}, ${phone}, ${passwordHash}, ${email || null})
        RETURNING id, full_name, phone, email
      `;
      manager = getFirstRow(managerResult);

      if (!manager) {
        throw new Error('فشل في إنشاء حساب المدير');
      }
    });

    // Create JWT token
    const token = await new SignJWT({
      userId: manager.id,
      storeId: store.id,
      userType: 'manager',
      storeName: store.name,
      planType: 'trial'
    }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('7d').sign(new TextEncoder().encode(env.JWT_SECRET));

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء المتجر بنجاح مع 14 يوم تجريبي',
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
        planType: 'trial',
        expiresAt: store.expires_at,
        isActive: true
      }
    }, { status: 201 });

  } catch (error: any) {
    logger.error('Manager register route failure', { message: error.message });
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}