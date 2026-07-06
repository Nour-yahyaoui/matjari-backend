// app/api/financials/summary/route.ts
// Financial summary for dashboard

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { withStoreContext } from '../../../../middleware/store-context';

// ============================================
// FINANCIAL SUMMARY
// ============================================

export async function GET(request: NextRequest) {
  try {
    const response = await withStoreContext(request, async (req) => {
      const storeId = req.storeId;
      const sql = neon(process.env.DATABASE_URL!);

      const { searchParams } = new URL(request.url);
      const days = parseInt(searchParams.get('days') || '30');

      const [summary] = await sql`
        SELECT 
          COALESCE(SUM(total_revenue), 0) as total_revenue,
          COALESCE(SUM(total_cost), 0) as total_cost,
          COALESCE(SUM(total_profit), 0) as total_profit,
          COALESCE(SUM(total_losses), 0) as total_losses,
          COALESCE(SUM(net_profit), 0) as net_profit,
          COALESCE(SUM(sales_count), 0) as total_sales,
          COALESCE(SUM(orders_count), 0) as total_orders,
          COALESCE(AVG(net_profit), 0) as avg_daily_profit,
          COALESCE(MAX(net_profit), 0) as best_day,
          COALESCE(MIN(net_profit), 0) as worst_day,
          (
            SELECT date 
            FROM daily_financials 
            WHERE store_id = ${storeId}
            ORDER BY net_profit DESC 
            LIMIT 1
          ) as best_day_date,
          (
            SELECT date 
            FROM daily_financials 
            WHERE store_id = ${storeId}
            ORDER BY net_profit ASC 
            LIMIT 1
          ) as worst_day_date
        FROM daily_financials
        WHERE store_id = ${storeId}
          AND date >= CURRENT_DATE - ${days || 30}::INTEGER
      `;

      // Get recent trend (last 7 days)
      const trend = await sql`
        SELECT 
          date,
          net_profit,
          total_revenue,
          total_losses
        FROM daily_financials
        WHERE store_id = ${storeId}
          AND date >= CURRENT_DATE - 7
        ORDER BY date ASC
      `;

      return NextResponse.json({
        success: true,
        summary,
        trend
      });
    });

    return response;
  } catch (error: any) {
    console.error('Financial summary error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل الملخص المالي'
    }, { status: 500 });
  }
}