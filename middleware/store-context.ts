// middleware/store-context.ts
// Store isolation middleware

import { NextRequest, NextResponse } from 'next/server';
import { withAuth, AuthenticatedRequest } from './auth';
import { checkPlanExpiry } from '../lib/auth';
import { getDb } from '../lib/db';

export interface StoreRequest extends AuthenticatedRequest {
  storeId: string;
  planType: string;
}

export async function withStoreContext(
  request: NextRequest,
  handler: (request: StoreRequest) => Promise<NextResponse>,
  skipPlanCheck: boolean = false
): Promise<NextResponse> {
  return withAuth(request, async (req) => {
    const auth = req.auth;
    const storeId = auth.storeId;
    
    if (!storeId) {
      return NextResponse.json(
        { success: false, error: 'المتجر غير موجود' },
        { status: 400 }
      );
    }

    // ✅ Store isolation is enforced by each route filtering its queries on
    // auth.storeId directly (the JWT-derived value, never client input).
    // Per-request DB session RLS was removed here — the previous call set
    // Postgres session variables on the HTTP driver, which opens a fresh
    // connection per query and silently discarded them, so it was never
    // actually applying. Routes that need real session-level RLS use
    // withTransaction()/withConnection() from lib/db.ts + setRLSContextOnClient()
    // from lib/rls.ts, which hold one real connection for the query.

    // Check plan expiry (skip for clients)
    if (!skipPlanCheck && auth.userType !== 'client') {
      const sql = getDb();
      const planCheck = await checkPlanExpiry(sql, storeId);
      
      if (!planCheck.valid) {
        return NextResponse.json(
          {
            success: false,
            error: planCheck.error,
            expired: planCheck.expired || false,
          },
          { status: 403 }
        );
      }

      // Attach plan type
      (req as StoreRequest).planType = planCheck.store.plan_type;
    }

    // Attach storeId
    (req as StoreRequest).storeId = storeId;
    
    return handler(req as StoreRequest);
  });
}

export function requireStore(handler: any, skipPlanCheck: boolean = false) {
  return async (request: NextRequest) => {
    return withStoreContext(request, handler, skipPlanCheck);
  };
}