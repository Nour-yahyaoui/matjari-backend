// app/api/auth/client/register/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const { full_name, phone, password, email, address } = await request.json();

    if (!full_name || !phone || !password) {
      return NextResponse.json({ success: false, error: 'جميع الحقول مطلوبة: الاسم، الهاتف، كلمة المرور' }, { status: 400 });
    }

    const phoneRegex = /^\+216\d{8}$/;
    if (!phoneRegex.test(phone)) {
      return NextResponse.json({ success: false, error: 'صيغة الهاتف: +216XXXXXXXX' }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json({ success: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' }, { status: 400 });
    }

    if (full_name.length < 2 || full_name.length > 100) {
      return NextResponse.json({ success: false, error: 'الاسم يجب أن يكون بين 2 و 100 حرف' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const [existing] = await sql`SELECT id FROM clients WHERE phone = ${phone}`;
    if (existing) return NextResponse.json({ success: false, error: 'هذا الرقم مسجل مسبقاً' }, { status: 409 });

    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 12);

    const [newClient] = await sql`
      INSERT INTO clients (full_name, phone, password_hash, email, address)
      VALUES (${full_name}, ${phone}, ${passwordHash}, ${email || null}, ${address || null})
      RETURNING id, full_name, phone, email, address, created_at
    `;

    return NextResponse.json({
      success: true,
      message: 'تم التسجيل بنجاح',
      client: { id: newClient.id, fullName: newClient.full_name, phone: newClient.phone, email: newClient.email, address: newClient.address, createdAt: newClient.created_at }
    }, { status: 201 });

  } catch (error: any) {
    console.error('Register error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}