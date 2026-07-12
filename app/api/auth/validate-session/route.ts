// app/api/auth/validate-session/route.ts
// ✅ Validates if the current session/token is still valid

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { neon } from '@neondatabase/serverless';

export async function GET(request: NextRequest) {
  try {
    // 1. Verify the JWT token
    const auth = await verifyAuth(request);
    
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        valid: false,
        error: auth.error || 'Session expired or invalid',
        expired: auth.expired || false,
      }, { status: auth.status || 401 });
    }

    const { userId, storeId, userType } = auth.payload;

    // 2. Get user data from database to verify it still exists
    const sql = neon(process.env.DATABASE_URL!);
    
    let user = null;
    let store = null;

    // Fetch user based on type
    if (userType === 'manager') {
      const userResult = await sql`
        SELECT id, full_name, phone, email, store_id 
        FROM managers WHERE id = ${userId}
      `;
      user = userResult[0] || null;
    } else if (userType === 'employee') {
      const userResult = await sql`
        SELECT id, full_name, phone, store_id, is_active 
        FROM employees WHERE id = ${userId}
      `;
      user = userResult[0] || null;
      
      // Check if employee is still active
      if (user && user.is_active === false) {
        return NextResponse.json({
          success: false,
          valid: false,
          error: 'Account deactivated',
          deactivated: true,
        }, { status: 403 });
      }
    } else if (userType === 'client') {
      const userResult = await sql`
        SELECT id, full_name, phone, email, is_active 
        FROM clients WHERE id = ${userId}
      `;
      user = userResult[0] || null;
      
      if (user && user.is_active === false) {
        return NextResponse.json({
          success: false,
          valid: false,
          error: 'Account deactivated',
          deactivated: true,
        }, { status: 403 });
      }
    }

    // 3. Check if user exists
    if (!user) {
      return NextResponse.json({
        success: false,
        valid: false,
        error: 'User not found',
        deleted: true,
      }, { status: 404 });
    }

    // 4. Get store details (if not client)
    if (storeId && userType !== 'client') {
      const storeResult = await sql`
        SELECT id, name, plan_type, expires_at, is_active 
        FROM stores WHERE id = ${storeId} AND is_deleted = false
      `;
      store = storeResult[0] || null;

      if (!store) {
        return NextResponse.json({
          success: false,
          valid: false,
          error: 'Store not found',
          storeDeleted: true,
        }, { status: 404 });
      }

      // Check if store is active
      if (!store.is_active) {
        return NextResponse.json({
          success: false,
          valid: false,
          error: 'Store is inactive',
          storeInactive: true,
        }, { status: 403 });
      }

      // Check if plan expired
      const expiryDate = new Date(store.expires_at);
      const now = new Date();
      const isExpired = expiryDate < now;
      const daysLeft = Math.ceil((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

      if (isExpired) {
        return NextResponse.json({
          success: false,
          valid: false,
          expired: true,
          error: 'Plan expired',
          daysLeft: 0,
          storeId: store.id,
          storeName: store.name,
          planType: store.plan_type,
          expiresAt: store.expires_at,
        }, { status: 403 });
      }

      // 5. Return valid session with full user data
      return NextResponse.json({
        success: true,
        valid: true,
        user: {
          id: user.id,
          fullName: user.full_name,
          phone: user.phone,
          email: user.email || null,
          type: userType,
          storeId: store.id,
          storeName: store.name,
          storeCode: store.store_code || null,
          planType: store.plan_type,
          expiresAt: store.expires_at,
          daysLeft: daysLeft,
          isActive: store.is_active,
        },
        store: {
          id: store.id,
          name: store.name,
          planType: store.plan_type,
          expiresAt: store.expires_at,
          daysLeft: daysLeft,
          isActive: store.is_active,
        },
      });
    }

    // 5b. For clients (no store)
    if (userType === 'client') {
      return NextResponse.json({
        success: true,
        valid: true,
        user: {
          id: user.id,
          fullName: user.full_name,
          phone: user.phone,
          email: user.email || null,
          type: 'client',
          isActive: user.is_active,
        },
      });
    }

    // Fallback
    return NextResponse.json({
      success: true,
      valid: true,
      user: {
        id: user.id,
        fullName: user.full_name,
        phone: user.phone,
        type: userType,
      },
    });

  } catch (error: any) {
    console.error('Session validation error:', error.message);
    return NextResponse.json({
      success: false,
      valid: false,
      error: 'Internal server error',
    }, { status: 500 });
  }
}