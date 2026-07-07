// app/api/dashboard/stats/route.ts
// ✅ COMPLETE FIX - No net_profit dependency

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';

// ============================================
// DASHBOARD STATS - FIXED
// ============================================

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry (skip for clients)
    if (userType !== 'client') {
      const planCheck = await checkPlanExpiry(sql, storeId);
      if (!planCheck.valid) {
        return NextResponse.json({
          success: false,
          error: planCheck.error,
          expired: planCheck.expired || false
        }, { status: 403 });
      }
    }

    // Build permissions
    const permissions = {
      canViewDashboard: true,
      canViewSales: true,
      canViewProducts: true,
      canViewOrders: true,
      canViewEmployees: userType === 'manager',
      canViewReports: userType === 'manager',
      canViewClients: userType === 'manager',
      canViewStock: true,
      canViewDebts: userType === 'manager',
      canManageStock: userType !== 'client',
      canSell: userType !== 'client',
      canViewDamage: userType !== 'client',
    };

    // ✅ FIXED: Get store stats - no net_profit column
    const [stats] = await sql`
      SELECT
        (SELECT COUNT(*) FROM products WHERE store_id = ${storeId} AND is_archived = false) as products_count,
        (SELECT COUNT(*) FROM employees WHERE store_id = ${storeId} AND is_active = true) as employees_count,
        (SELECT COUNT(*) FROM clients WHERE store_id = ${storeId} AND is_active = true) as clients_count,
        COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = ${storeId} AND DATE(sold_at) = CURRENT_DATE), 0) as today_revenue,
        COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = ${storeId} AND DATE(sold_at) = CURRENT_DATE), 0) as today_profit,
        (SELECT COUNT(*) FROM sales WHERE store_id = ${storeId} AND DATE(sold_at) = CURRENT_DATE) as today_sales,
        (SELECT COUNT(*) FROM orders WHERE store_id = ${storeId} AND status IN ('pending','confirmed','preparing')) as pending_orders,
        COALESCE((SELECT SUM(remaining_balance) FROM debts WHERE store_id = ${storeId} AND status IN ('active', 'waiting')), 0) as total_debts,
        COALESCE((SELECT SUM(daily_salary) FROM employees WHERE store_id = ${storeId} AND is_active = true), 0) as total_salaries,
        (SELECT COUNT(*) FROM losses WHERE store_id = ${storeId} AND DATE(occurred_at) = CURRENT_DATE) as today_losses,
        COALESCE((SELECT SUM(cost_price * quantity) FROM losses WHERE store_id = ${storeId} AND DATE(occurred_at) = CURRENT_DATE), 0) as today_losses_cost
    `;

    // ✅ FIXED: Try to get financial data, but don't fail if table doesn't exist
    let todayNetProfit = 0;
    let todayGrossProfit = 0;

    try {
      // Check if daily_financials table exists and has data
      const [tableCheck] = await sql`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables 
          WHERE table_name = 'daily_financials'
        ) as exists
      `;

      if (tableCheck?.exists) {
        const [todayFinancial] = await sql`
          SELECT 
            COALESCE(total_profit, 0) as gross_profit
          FROM daily_financials
          WHERE store_id = ${storeId} AND date = CURRENT_DATE
        `;
        
        if (todayFinancial) {
          todayGrossProfit = parseFloat(todayFinancial.gross_profit) || 0;
          todayNetProfit = todayGrossProfit;
        }
      }
    } catch (err) {
      // Table doesn't exist or has different columns - ignore
      console.log('Daily financials not available');
    }

    // Calculate net profit from sales data if financials not available
    if (todayNetProfit === 0 && stats.today_profit) {
      todayNetProfit = parseFloat(stats.today_profit) || 0;
      todayGrossProfit = parseFloat(stats.today_profit) || 0;
    }

    return NextResponse.json({
      success: true,
      planType: 'premium',
      permissions,
      stats: {
        ...stats,
        today_net_profit: todayNetProfit,
        today_gross_profit: todayGrossProfit,
      }
    });

  } catch (error: any) {
    console.error('Dashboard stats error:', error.message);
    console.error('Stack:', error.stack);
    
    // ✅ Return a friendly error without crashing
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل الإحصائيات'
    }, { status: 500 });
  }
}