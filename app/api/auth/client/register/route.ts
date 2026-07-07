// app/api/auth/client/register/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';

export async function POST(request: NextRequest) {
  try {
    // ✅ Rate Limiting (10 attempts per minute)
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'anonymous';
    const rateCheck = await rateLimit(`register:client:${ip}`, 60000, 10);
    
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { 
          success: false, 
          error: `محاولات كثيرة. حاول بعد ${Math.ceil((rateCheck.resetTime - Date.now()) / 1000)} ثانية` 
        },
        { status: 429 }
      );
    }

    const { full_name, phone, password, email, address } = await request.json();

    // Validation
    if (!full_name || !phone || !password) {
      return NextResponse.json({ 
        success: false, 
        error: 'جميع الحقول مطلوبة: الاسم، الهاتف، كلمة المرور' 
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
        error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' 
      }, { status: 400 });
    }

    if (full_name.length < 2 || full_name.length > 100) {
      return NextResponse.json({ 
        success: false, 
        error: 'الاسم يجب أن يكون بين 2 و 100 حرف' 
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check if phone already exists
    const [existing] = await sql`
      SELECT id FROM clients WHERE phone = ${phone}
    `;
    
    if (existing) {
      return NextResponse.json({ 
        success: false, 
        error: 'هذا الرقم مسجل مسبقاً' 
      }, { status: 409 });
    }

    // Hash password
    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(password, 12);

    // Create client
    const [newClient] = await sql`
      INSERT INTO clients (full_name, phone, password_hash, email, address)
      VALUES (${full_name}, ${phone}, ${passwordHash}, ${email || null}, ${address || null})
      RETURNING id, full_name, phone, email, address, created_at
    `;

    // ✅ Audit: Registration
    await audit(
      request, 
      { 
        userId: newClient.id, 
        storeId: '00000000-0000-0000-0000-000000000000', 
        userType: 'client' 
      }, 
      AUDIT_ACTIONS.REGISTER, 
      'user', 
      newClient.id,
      { full_name, phone, email }
    );

    // Response with rate limit headers
    const response = NextResponse.json({
      success: true,
      message: 'تم التسجيل بنجاح',
      client: {
        id: newClient.id,
        fullName: newClient.full_name,
        phone: newClient.phone,
        email: newClient.email,
        address: newClient.address,
        createdAt: newClient.created_at
      }
    }, { status: 201 });

    response.headers.set('X-RateLimit-Limit', rateCheck.limit.toString());
    response.headers.set('X-RateLimit-Remaining', rateCheck.remaining.toString());
    response.headers.set('X-RateLimit-Reset', Math.ceil(rateCheck.resetTime / 1000).toString());

    return response;

  } catch (error: any) {
    console.error('Register error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}