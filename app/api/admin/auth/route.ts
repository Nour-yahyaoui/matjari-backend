// app/api/admin/auth/route.ts
// ✅ PRODUCTION FIX: no hardcoded phone/password/secret fallback. ADMIN_PHONE,
// ADMIN_PASSWORD and JWT_SECRET are required and validated at boot by
// lib/env.ts — this route now fails to build a token at all if they're
// missing, instead of silently using a public-in-source default. Also adds
// rate limiting (admin login is a high-value target) and a timing-safe
// comparison for the credential check.

import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { timingSafeEqual } from 'crypto';
import { env } from '@/lib/env';
import { rateLimit } from '@/lib/rate-limit';
import { createLogger } from '@/lib/logger';

const logger = createLogger('admin.auth');
const secret = new TextEncoder().encode(env.JWT_SECRET);

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous';
    const rc = await rateLimit(`admin-login:${ip}`, 15 * 60_000, 5);
    if (!rc.allowed) {
      return NextResponse.json(
        { success: false, error: `محاولات كثيرة. حاول لاحقاً` },
        { status: 429 }
      );
    }

    const { phone, password } = await request.json();

    if (typeof phone !== 'string' || typeof password !== 'string') {
      return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 400 });
    }

    const phoneMatches = safeEqual(phone, env.ADMIN_PHONE);
    const passwordMatches = safeEqual(password, env.ADMIN_PASSWORD);

    if (phoneMatches && passwordMatches) {
      const token = await new SignJWT({ role: 'admin', isAdmin: true })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('12h')
        .sign(secret);

      return NextResponse.json({ success: true, token, message: 'تم تسجيل الدخول بنجاح' });
    }

    logger.warn('Failed admin login attempt', { ip });
    return NextResponse.json({ success: false, error: 'بيانات الدخول غير صحيحة' }, { status: 401 });
  } catch (error: any) {
    logger.error('Admin auth route failure', { message: error.message });
    return NextResponse.json({ success: false, error: 'حدث خطأ' }, { status: 500 });
  }
}
