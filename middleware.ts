// middleware.ts
// Security headers, CORS, and request validation
// ✅ NO Node.js modules - Edge Runtime compatible

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// ============================================
// 🛡️ SECURITY HEADERS & CORS
// ============================================

export function middleware(request: NextRequest) {
  const response = NextResponse.next();

  // ───────────────────────────────────────────
  // 1. SECURITY HEADERS
  // ───────────────────────────────────────────

  // Prevent clickjacking
  response.headers.set('X-Frame-Options', 'DENY');
  
  // Prevent MIME type sniffing
  response.headers.set('X-Content-Type-Options', 'nosniff');
  
  // Control referrer information
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Restrict browser features
  response.headers.set(
    'Permissions-Policy',
    'geolocation=(), microphone=(), camera=(), payment=(), usb=()'
  );

  // 🔒 HSTS - Only in production
  if (process.env.NODE_ENV === 'production') {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
  }

  // 🧹 CSP - Report-only mode (safe to deploy)
  response.headers.set(
    'Content-Security-Policy-Report-Only',
    "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https:;"
  );

  // ───────────────────────────────────────────
  // 2. CORS CONFIGURATION
  // ───────────────────────────────────────────

  const origin = request.headers.get('origin');
  const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [];
  
  // Development: allow all origins
  if (process.env.NODE_ENV === 'development') {
    if (origin) {
      response.headers.set('Access-Control-Allow-Origin', origin);
      response.headers.set('Access-Control-Allow-Credentials', 'true');
      response.headers.set(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, DELETE, PATCH, OPTIONS'
      );
      response.headers.set(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With'
      );
      response.headers.set('Access-Control-Max-Age', '86400');
    }
  } 
  // Production: only allowed origins
  else if (origin && allowedOrigins.includes(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
    response.headers.set(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, DELETE, PATCH, OPTIONS'
    );
    response.headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With'
    );
    response.headers.set('Access-Control-Max-Age', '86400');
  }

  // ───────────────────────────────────────────
  // 3. OPTIONS (Preflight) Response
  // ───────────────────────────────────────────

  if (request.method === 'OPTIONS') {
    return new NextResponse(null, {
      status: 204,
      headers: response.headers,
    });
  }

  // ───────────────────────────────────────────
  // 4. REQUEST LOGGING (Development only)
  // ───────────────────────────────────────────

  if (process.env.NODE_ENV === 'development') {
    const timestamp = new Date().toISOString();
    const method = request.method.padEnd(6);
    const url = request.nextUrl.pathname;
    console.log(`[${timestamp}] ${method} ${url}`);
  }

  return response;
}

// ============================================
// 📍 MATCHER - Only run on API routes
// ============================================

export const config = {
  matcher: [
    // API routes only
    '/api/:path*',
    // Exclude Next.js internal routes
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};