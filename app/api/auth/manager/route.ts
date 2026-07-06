// app/api/auth/manager/register/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';

export async function POST(request: NextRequest) {
  try {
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
    const [existingStore] = await sql`SELECT id FROM stores WHERE phone = ${phone} AND is_deleted = false`;
    if (existingStore) return NextResponse.json({ success: false, error: 'هذا الرقم مسجل مسبقاً' }, { status: 409 });

    // Generate unique store code
    const storeCode = 'ST' + Date.now().toString(36).toUpperCase().slice(-6);

    // Create store with 14-day trial
    const [store] = await sql`
      INSERT INTO stores (name, owner_name, phone, email, address, store_code, plan_type, expires_at)
      VALUES (${store_name}, ${owner_name}, ${phone}, ${email || null}, ${address || null}, ${storeCode}, 'trial', NOW() + INTERVAL '14 days')
      RETURNING *
    `;

    // Hash password and create manager
    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 12);

    const [manager] = await sql`
      INSERT INTO managers (store_id, full_name, phone, password_hash, email)
      VALUES (${store.id}, ${owner_name}, ${phone}, ${passwordHash}, ${email || null})
      RETURNING id, full_name, phone, email
    `;

    // Create JWT token
    const token = await new SignJWT({
      userId: manager.id,
      storeId: store.id,
      userType: 'manager',
      storeName: store.name,
      planType: 'trial'
    }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('7d').sign(new TextEncoder().encode(process.env.JWT_SECRET!));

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
    console.error('Manager register error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}