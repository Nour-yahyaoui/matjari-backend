// middleware/auth.ts
// Authentication middleware for API routes

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, AuthPayload } from '../lib/auth';

export interface AuthenticatedRequest extends NextRequest {
  auth: AuthPayload;
}

export async function withAuth(
  request: NextRequest,
  handler: (request: AuthenticatedRequest) => Promise<NextResponse>
): Promise<NextResponse> {
  const auth = await verifyAuth(request);
  
  if (!auth.success) {
    return NextResponse.json(
      { success: false, error: auth.error },
      { status: auth.status || 401 }
    );
  }

  // Attach auth to request
  (request as AuthenticatedRequest).auth = auth.payload!;
  
  return handler(request as AuthenticatedRequest);
}

export function requireAuth(handler: any) {
  return async (request: NextRequest) => {
    return withAuth(request, handler);
  };
}