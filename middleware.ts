// middleware.ts
// ✅ PRODUCTION FIX - CORS for all origins

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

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
  // 2. CORS - PRODUCTION FIX
  // ───────────────────────────────────────────

  const origin = request.headers.get('origin');
  
  // ✅ Allow all origins in production (or specify your domains)
  const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [
    'http://localhost:3000',
    'http://localhost:8081',
    'https://your-expo-app.com',
  ];

  // ✅ If origin is allowed or we're in production, allow it
  if (origin) {
    // ✅ Allow any origin in production (or check against allowed list)
    const isAllowed = process.env.NODE_ENV === 'production' || allowedOrigins.includes(origin);
    
    if (isAllowed) {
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
    }
  }

  // ───────────────────────────────────────────
  // 3. OPTIONS (Preflight) Response
  // ───────────────────────────────────────────

  if (request.method === 'OPTIONS') {
    const optionsResponse = new NextResponse(null, {
      status: 204,
    });
    
    // ✅ Always set CORS on OPTIONS response
    if (origin) {
      optionsResponse.headers.set('Access-Control-Allow-Origin', origin);
    }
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
    
    return optionsResponse;
  }

  return response;
}

export const config = {
  matcher: '/api/:path*',
};