// app/api/orders/[id]/confirm/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../../lib/auth';

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    const orderId = params.id;

    // Only manager or employee can confirm orders
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const [order] = await sql`
      SELECT * FROM orders WHERE id = ${orderId} AND store_id = ${storeId}
    `;

    if (!order) {
      return NextResponse.json({ success: false, error: 'الطلب غير موجود' }, { status: 404 });
    }

    if (order.status !== 'pending') {
      return NextResponse.json({ 
        success: false, 
        error: 'لا يمكن تأكيد طلب تم تأكيده مسبقاً' 
      }, { status: 400 });
    }

    if (!order.is_price_set) {
      return NextResponse.json({ 
        success: false, 
        error: 'يجب تحديد الأسعار أولاً' 
      }, { status: 400 });
    }

    // Update order status to confirmed
    await sql`
      UPDATE orders 
      SET 
        status = 'confirmed',
        updated_at = NOW()
      WHERE id = ${orderId}
    `;

    const [updated] = await sql`
      SELECT * FROM orders WHERE id = ${orderId}
    `;

    // Send notification to client
    try {
      // Get client push token
      const [client] = await sql`
        SELECT token FROM push_tokens 
        WHERE user_id = ${order.client_id} AND user_type = 'client'
      `;
      
      if (client) {
        // Send notification (simplified)
        console.log('Order confirmed notification sent to client');
      }
    } catch (error) {
      console.error('Failed to send client notification:', error);
    }

    return NextResponse.json({
      success: true,
      message: 'تم تأكيد الطلب بنجاح',
      order: updated
    });

  } catch (error: any) {
    console.error('Confirm order error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}