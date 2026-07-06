// middleware/store-context.ts
// Store isolation middleware

import { NextRequest, NextResponse } from 'next/server';
import { withAuth, AuthenticatedRequest } from './auth';
import { setRLSContext } from '../lib/rls';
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

    // Set RLS context
    const rlsSet = await setRLSContext(request, {
      userId: auth.userId,
      storeId: storeId,
      userType: auth.userType,
    });

    if (!rlsSet) {
      return NextResponse.json(
        { success: false, error: 'حدث خطأ في التحقق' },
        { status: 500 }
      );
    }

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