// app/api/financials/daily/route.ts
// Daily financials with pagination - FIXED

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { getRows, getCount, getPagination } from '../../../../lib/db';

// ============================================
// GET DAILY FINANCIALS
// ============================================

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '30'), 100);

    const { limit: dbLimit, offset, page: currentPage } = getPagination({ page, limit });

    // ✅ FIXED: Build query with COALESCE for all columns
    let query = sql`
      SELECT 
        id,
        date,
        COALESCE(total_revenue, 0) as total_revenue,
        COALESCE(total_cost, 0) as total_cost,
        COALESCE(total_profit, 0) as total_profit,
        COALESCE(total_losses, 0) as total_losses,
        COALESCE(net_profit, 0) as net_profit,
        COALESCE(sales_count, 0) as sales_count,
        COALESCE(orders_count, 0) as orders_count,
        COALESCE(employees_paid, 0) as employees_paid,
        COALESCE(debts_collected, 0) as debts_collected,
        COALESCE(debts_created, 0) as debts_created,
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

    const financialsResult = await query;
    const financials = getRows(financialsResult);

    // ✅ Get total count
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

    const countResult = await countQuery;
    const total = getCount(countResult);

    // ✅ Get summary with COALESCE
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

    const summaryResult = await summaryQuery;
    const summary = getRows(summaryResult)[0] || {};

    return NextResponse.json({
      success: true,
      financials,
      summary,
      pagination: {
        page: currentPage,
        limit: dbLimit,
        total: total,
        pages: Math.ceil(total / dbLimit)
      }
    });

  } catch (error: any) {
    console.error('Daily financials error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل البيانات المالية'
    }, { status: 500 });
  }
}