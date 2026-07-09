// app/api/stores/[id]/switch/route.ts
// ✅ FIXED: Returns complete store data for immediate dashboard update

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, generateToken } from '../../../../../lib/auth';
import { getFirstRow } from '../../../../../lib/db';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: newStoreId } = await params;

    console.log('🔄 Switch store request for ID:', newStoreId);

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Get complete store data
    const storeResult = await sql`
      SELECT 
        id, 
        name, 
        plan_type, 
        expires_at, 
        is_active,
        store_code,
        phone,
        address,
        email
      FROM stores 
      WHERE id = ${newStoreId} AND is_deleted = false
    `;
    const store = getFirstRow(storeResult);

    if (!store) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    // ✅ Check access
    let hasAccess = false;

    const managerResult = await sql`
      SELECT id FROM managers 
      WHERE id = ${userId} AND store_id = ${newStoreId}
    `;
    const manager = getFirstRow(managerResult);
    if (manager) hasAccess = true;

    if (!hasAccess) {
      const ownershipResult = await sql`
        SELECT id FROM store_ownership
        WHERE store_id = ${newStoreId} AND manager_id = ${userId} AND is_active = true
      `;
      const ownership = getFirstRow(ownershipResult);
      if (ownership) hasAccess = true;
    }

    if (!hasAccess) {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح بالوصول إلى هذا المتجر'
      }, { status: 403 });
    }

    if (!store.is_active) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير مفعل'
      }, { status: 403 });
    }

    if (new Date(store.expires_at) < new Date()) {
      return NextResponse.json({
        success: false,
        error: 'انتهى اشتراك هذا المتجر',
        expired: true
      }, { status: 403 });
    }

    // ✅ Update manager's current store
    await sql`
      UPDATE managers 
      SET current_store_id = ${newStoreId}
      WHERE id = ${userId}
    `;

    // ✅ Generate new token
    const token = await generateToken({
      userId,
      storeId: newStoreId,
      userType: 'manager',
      storeName: store.name,
      planType: store.plan_type,
    });

    // ✅ Return complete user data for frontend update
    return NextResponse.json({
      success: true,
      message: `تم التبديل إلى ${store.name}`,
      token,
      currentStore: {
        id: store.id,
        name: store.name,
        planType: store.plan_type,
        expiresAt: store.expires_at,
        storeCode: store.store_code,
        phone: store.phone,
        address: store.address,
        email: store.email,
        isActive: store.is_active,
      },
      // ✅ Also return user data for immediate update
      user: {
        id: userId,
        storeId: store.id,
        storeName: store.name,
        planType: store.plan_type,
        expiresAt: store.expires_at,
        type: 'manager',
      }
    });

  } catch (error: any) {
    console.error('Switch store error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تبديل المتجر'
    }, { status: 500 });
  }
}