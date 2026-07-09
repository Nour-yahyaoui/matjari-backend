// app/api/admin/auth/route.ts
// ✅ Admin authentication

import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';

const secret = new TextEncoder().encode(process.env.JWT_SECRET || 'admin-secret-key');

export async function POST(request: NextRequest) {
  try {
    const { phone, password } = await request.json();

    const adminPhone = process.env.ADMIN_PHONE || '+21625739896';
    const adminPassword = process.env.ADMIN_PASSWORD || 'fac@axios';

    if (phone === adminPhone && password === adminPassword) {
      // Generate admin token
      const token = await new SignJWT({
        role: 'admin',
        isAdmin: true,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('24h')
        .sign(secret);

      return NextResponse.json({
        success: true,
        token,
        message: 'تم تسجيل الدخول بنجاح',
      });
    }

    return NextResponse.json({
      success: false,
      error: 'بيانات الدخول غير صحيحة',
    }, { status: 401 });

  } catch (error: any) {
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ',
    }, { status: 500 });
  }
}