// app/api/dashboard/global/route.ts
// 📊 GLOBAL DASHBOARD - All Stores Combined
// Shows total profit, revenue, and sales across ALL stores

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../../lib/auth';
import { getRows } from '../../../../lib/db';

// ============================================
// GET GLOBAL DASHBOARD (All Stores)
// ============================================

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType } = auth.payload;

    // Only managers can see global stats
    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ============================================
    // 1. GET ALL STORES OWNED BY MANAGER
    // ============================================

    const storesResult = await sql`
      SELECT s.id, s.name, s.store_code, s.plan_type, s.is_active
      FROM stores s
      INNER JOIN store_ownership so ON so.store_id = s.id
      WHERE so.manager_id = ${userId}
        AND s.is_deleted = false
        AND so.is_active = true
      ORDER BY s.name ASC
    `;

    const stores = getRows(storesResult);

    if (stores.length === 0) {
      return NextResponse.json({
        success: true,
        stores: [],
        total: {
          stores_count: 0,
          total_revenue: 0,
          total_profit: 0,
          total_sales: 0,
          total_employees: 0,
          total_products: 0,
          total_debts: 0
        }
      });
    }

    const storeIds = stores.map((s: any) => s.id);

    // ============================================
    // 2. GET PER-STORE BREAKDOWN
    // ============================================

    const storeStatsResult = await sql`
      SELECT
        s.id,
        s.name,
        s.store_code,
        -- Today's stats
        COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_revenue,
        COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_profit,
        (SELECT COUNT(*) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE) as today_sales,
        -- All-time stats
        COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = s.id), 0) as total_revenue,
        COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = s.id), 0) as total_profit,
        (SELECT COUNT(*) FROM sales WHERE store_id = s.id) as total_sales,
        -- Other counts
        (SELECT COUNT(*) FROM employees WHERE store_id = s.id AND is_active = true) as total_employees,
        (SELECT COUNT(*) FROM products WHERE store_id = s.id AND is_archived = false) as total_products,
        COALESCE((SELECT SUM(remaining_balance) FROM debts WHERE store_id = s.id AND status IN ('active', 'waiting')), 0) as total_debts
      FROM stores s
      WHERE s.id = ANY(${storeIds})
      ORDER BY s.name ASC
    `;

    const storeStats = getRows(storeStatsResult);

    // ============================================
    // 3. GET TOTALS ACROSS ALL STORES
    // ============================================

    const [totals] = await sql`
      SELECT
        COALESCE(SUM(today_revenue), 0) as total_today_revenue,
        COALESCE(SUM(today_profit), 0) as total_today_profit,
        COALESCE(SUM(today_sales), 0) as total_today_sales,
        COALESCE(SUM(total_revenue), 0) as total_revenue,
        COALESCE(SUM(total_profit), 0) as total_profit,
        COALESCE(SUM(total_sales), 0) as total_sales,
        COALESCE(SUM(total_employees), 0) as total_employees,
        COALESCE(SUM(total_products), 0) as total_products,
        COALESCE(SUM(total_debts), 0) as total_debts
      FROM (
        SELECT
          COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_revenue,
          COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_profit,
          (SELECT COUNT(*) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE) as today_sales,
          COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = s.id), 0) as total_revenue,
          COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = s.id), 0) as total_profit,
          (SELECT COUNT(*) FROM sales WHERE store_id = s.id) as total_sales,
          (SELECT COUNT(*) FROM employees WHERE store_id = s.id AND is_active = true) as total_employees,
          (SELECT COUNT(*) FROM products WHERE store_id = s.id AND is_archived = false) as total_products,
          COALESCE((SELECT SUM(remaining_balance) FROM debts WHERE store_id = s.id AND status IN ('active', 'waiting')), 0) as total_debts
        FROM stores s
        WHERE s.id = ANY(${storeIds})
      ) store_stats
    `;

    // ============================================
    // 4. RESPONSE
    // ============================================

    return NextResponse.json({
      success: true,
      stores: storeStats,
      total: {
        stores_count: stores.length,
        today_revenue: parseFloat(totals?.total_today_revenue || 0),
        today_profit: parseFloat(totals?.total_today_profit || 0),
        today_sales: parseInt(totals?.total_today_sales || 0),
        total_revenue: parseFloat(totals?.total_revenue || 0),
        total_profit: parseFloat(totals?.total_profit || 0),
        total_sales: parseInt(totals?.total_sales || 0),
        total_employees: parseInt(totals?.total_employees || 0),
        total_products: parseInt(totals?.total_products || 0),
        total_debts: parseFloat(totals?.total_debts || 0)
      }
    });

  } catch (error: any) {
    console.error('Global dashboard error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل الإحصائيات العامة'
    }, { status: 500 });
  }
}