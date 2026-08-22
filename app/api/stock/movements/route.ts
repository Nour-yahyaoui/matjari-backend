// app/api/stock/movements/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const storeId = auth.payload.storeId as string;
    const sql = neon(process.env.DATABASE_URL!);

    const movements = await sql`
      SELECT 
        sm.*,
        p.name as product_name,
        e.full_name as employee_name
      FROM stock_movements sm
      LEFT JOIN products p ON sm.product_id = p.id
      LEFT JOIN employees e ON sm.employee_id = e.id
      WHERE sm.store_id = ${storeId}
      ORDER BY sm.created_at DESC
      LIMIT 100
    `;

    return NextResponse.json({ success: true, count: movements.length, movements });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}