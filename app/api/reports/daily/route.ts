// app/api/reports/daily/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const storeId = auth.payload.storeId as string;
    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({ success: false, error: planCheck.error, expired: planCheck.expired }, { status: 403 });
    }

    const [report] = await sql`
      SELECT
        COALESCE(SUM(total_amount), 0) as total_revenue,
        COALESCE(SUM(profit), 0) as total_profit,
        COUNT(*) as total_sales,
        COALESCE(SUM(quantity_sold), 0) as items_sold,
        COUNT(DISTINCT employee_id) as active_employees,
        COUNT(DISTINCT client_id) FILTER (WHERE client_id IS NOT NULL) as active_clients
      FROM sales
      WHERE store_id = ${storeId} AND DATE(sold_at) = CURRENT_DATE
    `;

    const topProducts = await sql`
      SELECT p.name, SUM(s.quantity_sold) as total_quantity, SUM(s.total_amount) as total_revenue
      FROM sales s
      JOIN products p ON s.product_id = p.id
      WHERE s.store_id = ${storeId} AND DATE(s.sold_at) = CURRENT_DATE
      GROUP BY p.name
      ORDER BY total_revenue DESC
      LIMIT 5
    `;

    const employeeSales = await sql`
      SELECT e.full_name, COUNT(*) as sales_count, SUM(s.total_amount) as total_revenue
      FROM sales s
      JOIN employees e ON s.employee_id = e.id
      WHERE s.store_id = ${storeId} AND DATE(s.sold_at) = CURRENT_DATE
      GROUP BY e.full_name
      ORDER BY total_revenue DESC
    `;

    return NextResponse.json({ success: true, report, topProducts, employeeSales });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}