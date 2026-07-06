// app/api/orders/[id]/status/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const { status } = await request.json();
    if (!status) return NextResponse.json({ success: false, error: 'الحالة مطلوبة' }, { status: 400 });

    const validStatuses = ['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({ success: false, error: 'حالة غير صالحة' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    const [order] = await sql`SELECT id FROM orders WHERE id = ${params.id}`;
    if (!order) return NextResponse.json({ success: false, error: 'الطلب غير موجود' }, { status: 404 });

    await sql`UPDATE orders SET status = ${status}, updated_at = NOW() WHERE id = ${params.id}`;

    return NextResponse.json({ success: true, message: 'تم تحديث الحالة بنجاح' });
  } catch (error: any) {
    console.error('Order status error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}