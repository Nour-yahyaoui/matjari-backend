// app/api/financials/daily/route.ts
// Daily financials with pagination

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { withStoreContext } from '../../../../middleware/store-context';
import { getPagination } from '../../../../lib/db';

// ============================================
// GET DAILY FINANCIALS
// ============================================

export async function GET(request: NextRequest) {
  try {
    const response = await withStoreContext(request, async (req) => {
      const storeId = req.storeId;
      const sql = neon(process.env.DATABASE_URL!);

      const { searchParams } = new URL(request.url);
      const startDate = searchParams.get('startDate');
      const endDate = searchParams.get('endDate');
      const page = parseInt(searchParams.get('page') || '1');
      const limit = parseInt(searchParams.get('limit') || '30');

      const { limit: dbLimit, offset, page: currentPage } = getPagination({ page, limit });

      // Build query
      let query = sql`
        SELECT 
          id,
          date,
          total_revenue,
          total_cost,
          total_profit,
          total_losses,
          net_profit,
          sales_count,
          orders_count,
          employees_paid,
          debts_collected,
          debts_created,
          created_at,
          updated_at
        FROM daily_financials
        WHERE store_id = ${storeId}
      `;

      if (startDate) {
        query = sql`
          ${query} AND date >= ${startDate}::DATE
        `;
      }

      if (endDate) {
        query = sql`
          ${query} AND date <= ${endDate}::DATE
        `;
      }

      query = sql`
        ${query}
        ORDER BY date DESC
        LIMIT ${dbLimit} OFFSET ${offset}
      `;

      const financials = await query;

      // Get total count
      let countQuery = sql`
        SELECT COUNT(*) as total
        FROM daily_financials
        WHERE store_id = ${storeId}
      `;

      if (startDate) {
        countQuery = sql`
          ${countQuery} AND date >= ${startDate}::DATE
        `;
      }

      if (endDate) {
        countQuery = sql`
          ${countQuery} AND date <= ${endDate}::DATE
        `;
      }

      const [countResult] = await countQuery;

      // Get summary
      let summaryQuery = sql`
        SELECT 
          COALESCE(SUM(total_revenue), 0) as total_revenue,
          COALESCE(SUM(total_cost), 0) as total_cost,
          COALESCE(SUM(total_profit), 0) as total_profit,
          COALESCE(SUM(total_losses), 0) as total_losses,
          COALESCE(SUM(net_profit), 0) as net_profit,
          COALESCE(SUM(sales_count), 0) as total_sales,
          COALESCE(SUM(orders_count), 0) as total_orders,
          COALESCE(AVG(net_profit), 0) as avg_profit,
          COALESCE(MAX(net_profit), 0) as best_day,
          COALESCE(MIN(net_profit), 0) as worst_day
        FROM daily_financials
        WHERE store_id = ${storeId}
      `;

      if (startDate) {
        summaryQuery = sql`
          ${summaryQuery} AND date >= ${startDate}::DATE
        `;
      }

      if (endDate) {
        summaryQuery = sql`
          ${summaryQuery} AND date <= ${endDate}::DATE
        `;
      }

      const [summary] = await summaryQuery;

      return NextResponse.json({
        success: true,
        financials,
        summary,
        pagination: {
          page: currentPage,
          limit: dbLimit,
          total: parseInt(countResult.total) || 0,
          pages: Math.ceil((parseInt(countResult.total) || 0) / dbLimit)
        }
      });
    });

    return response;
  } catch (error: any) {
    console.error('Daily financials error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل البيانات المالية'
    }, { status: 500 });
  }
}