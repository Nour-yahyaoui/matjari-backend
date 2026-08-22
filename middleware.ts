// middleware.ts
// ✅ PRODUCTION FIX: the previous version allowed ANY origin whenever
// NODE_ENV === 'production' while also setting
// Access-Control-Allow-Credentials: true — that combination defeats CORS
// entirely, letting any website make authenticated-looking requests using a
// logged-in user's browser. This now always checks the origin against
// ALLOWED_ORIGINS (required, validated at boot in lib/env.ts, no wildcards
// allowed in production), regardless of environment.

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

function getAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:8081')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function middleware(request: NextRequest) {
  const response = NextResponse.next();

  // ───────────────────────────────────────────
  // 1. SECURITY HEADERS
  // ───────────────────────────────────────────

  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Permissions-Policy',
    'geolocation=(), microphone=(), camera=(), payment=(), usb=()'
  );

  if (process.env.NODE_ENV === 'production') {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
  }

  // ───────────────────────────────────────────
  // 2. CORS — explicit allow-list, always enforced
  // ───────────────────────────────────────────

  const origin = request.headers.get('origin');
  const allowedOrigins = getAllowedOrigins();

  if (origin && allowedOrigins.includes(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
    response.headers.set(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, DELETE, PATCH, OPTIONS'
    );
    response.headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, Accept'
    );
    response.headers.set('Access-Control-Max-Age', '86400');
    response.headers.set('Vary', 'Origin');
  }

  // ───────────────────────────────────────────
  // 3. OPTIONS (Preflight) Response
  // ───────────────────────────────────────────

  if (request.method === 'OPTIONS') {
    const optionsResponse = new NextResponse(null, { status: 204 });

    if (origin && allowedOrigins.includes(origin)) {
      optionsResponse.headers.set('Access-Control-Allow-Origin', origin);
      optionsResponse.headers.set('Access-Control-Allow-Credentials', 'true');
      optionsResponse.headers.set(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, DELETE, PATCH, OPTIONS'
      );
      optionsResponse.headers.set(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Accept'
      );
      optionsResponse.headers.set('Access-Control-Max-Age', '86400');
      optionsResponse.headers.set('Vary', 'Origin');
    }

    return optionsResponse;
  }

  return response;
}

export const config = {
  matcher: '/api/:path*',
};
