// app/api/orders/[id]/status/route.ts
// ✅ SECURITY FIX (IDOR): the previous version verified the caller was
// authenticated but never checked that the order belonged to the caller's
// store, and never checked the caller's role — any logged-in user
// (including a client account, or a manager/employee from a completely
// different store) could change the status of ANY order in the system just
// by guessing/incrementing its UUID. This now scopes the lookup and update
// to the caller's own store_id and restricts the action to
// managers/employees, matching the pattern used by the sibling
// confirm/price routes.

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { createLogger } from '@/lib/logger';

const logger = createLogger('orders.status');

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: orderId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId, userType } = auth.payload;

    // Only staff of the owning store can change order status.
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح' }, { status: 403 });
    }

    const { status } = await request.json();
    if (!status) {
      return NextResponse.json({ success: false, error: 'الحالة مطلوبة' }, { status: 400 });
    }

    const validStatuses = ['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({ success: false, error: 'حالة غير صالحة' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Scoped to store_id — this is the fix.
    const [order] = await sql`
      SELECT id, status FROM orders WHERE id = ${orderId} AND store_id = ${storeId}
    `;
    if (!order) {
      return NextResponse.json({ success: false, error: 'الطلب غير موجود' }, { status: 404 });
    }

    await sql`
      UPDATE orders
      SET status = ${status}, updated_at = NOW()
      WHERE id = ${orderId} AND store_id = ${storeId}
    `;

    await audit(
      request,
      { userId: auth.payload.userId, storeId, userType },
      AUDIT_ACTIONS.ORDER_UPDATE,
      'order',
      orderId,
      { fromStatus: order.status, toStatus: status }
    );

    return NextResponse.json({ success: true, message: 'تم تحديث الحالة بنجاح' });
  } catch (error: any) {
    logger.error('Order status route failure', { message: error.message });
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}
