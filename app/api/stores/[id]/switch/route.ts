// app/api/stores/[id]/switch/route.ts
// Switch current store for manager

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, generateToken } from '../../../../../lib/auth';
import { setRLSContext } from '../../../../../lib/rls';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // ✅ Await params before using
    const { id: newStoreId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType, storeId: currentStoreId } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط يمكنه تبديل المتاجر'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Verify manager owns this store
    const [ownership] = await sql`
      SELECT s.id, s.name, s.plan_type, s.expires_at, s.is_active
      FROM stores s
      WHERE s.id = ${newStoreId} AND s.is_deleted = false
    `;

    if (!ownership) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود أو غير مصرح بالوصول'
      }, { status: 403 });
    }

    if (!ownership.is_active) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير مفعل'
      }, { status: 403 });
    }

    if (new Date(ownership.expires_at) < new Date()) {
      return NextResponse.json({
        success: false,
        error: 'انتهى اشتراك هذا المتجر',
        expired: true
      }, { status: 403 });
    }

    // Update manager's current store
    await sql`
      UPDATE managers 
      SET current_store_id = ${newStoreId}
      WHERE id = ${userId}
    `;

    // Set RLS context
    await setRLSContext(request, {
      userId,
      storeId: newStoreId,
      userType: 'manager',
    });

    // Generate new token with new store
    const token = await generateToken({
      userId,
      storeId: newStoreId,
      userType: 'manager',
      storeName: ownership.name,
      planType: ownership.plan_type,
    });

    return NextResponse.json({
      success: true,
      message: `تم التبديل إلى ${ownership.name}`,
      token,
      currentStore: {
        id: ownership.id,
        name: ownership.name,
        planType: ownership.plan_type,
        expiresAt: ownership.expires_at,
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