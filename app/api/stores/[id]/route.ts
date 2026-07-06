// app/api/stores/[id]/route.ts
// Get store details

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../../lib/auth';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType, storeId: currentStoreId } = auth.payload;
    const storeId = params.id;

    const sql = neon(process.env.DATABASE_URL!);

    // Check access
    let hasAccess = false;

    if (userType === 'manager') {
      const [manager] = await sql`
        SELECT id FROM managers 
        WHERE id = ${userId} AND store_id = ${storeId}
      `;
      hasAccess = !!manager;
    } else if (userType === 'employee') {
      const [employee] = await sql`
        SELECT id FROM employees 
        WHERE id = ${userId} AND store_id = ${storeId}
      `;
      hasAccess = !!employee;
    } else if (userType === 'client') {
      // Clients can view any active store
      const [store] = await sql`
        SELECT id FROM stores 
        WHERE id = ${storeId} AND is_active = true AND is_deleted = false
      `;
      hasAccess = !!store;
    }

    if (!hasAccess) {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح'
      }, { status: 403 });
    }

    const [store] = await sql`
      SELECT 
        s.id,
        s.name,
        s.address,
        s.phone,
        s.email,
        s.store_code,
        s.plan_type,
        s.expires_at,
        s.is_active,
        s.created_at,
        sos.orders_enabled,
        sos.min_order_amount,
        sos.delivery_fee,
        sos.is_accepting_orders,
        sos.order_cutoff_time,
        sos.estimated_prep_time,
        (SELECT COUNT(*) FROM products WHERE store_id = s.id AND is_archived = false) as product_count,
        (SELECT COUNT(*) FROM employees WHERE store_id = s.id AND is_active = true) as employee_count,
        (SELECT COUNT(*) FROM clients WHERE store_id = s.id AND is_active = true) as client_count
      FROM stores s
      LEFT JOIN store_order_settings sos ON s.id = sos.store_id
      WHERE s.id = ${storeId} AND s.is_deleted = false
    `;

    if (!store) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      store
    });

  } catch (error: any) {
    console.error('Get store error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل المتجر'
    }, { status: 500 });
  }
}