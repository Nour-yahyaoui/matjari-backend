// app/api/dashboard/stats/route.ts
// ✅ FULL FIXED - Always returns fresh data for current store

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { getFirstRow } from '../../../../lib/db';

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Always get fresh store data
    const storeResult = await sql`
      SELECT id, name, plan_type, expires_at, is_active 
      FROM stores 
      WHERE id = ${storeId} AND is_deleted = false
    `;
    const store = getFirstRow(storeResult);

    if (!store) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    // Check plan expiry for non-clients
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

    // ✅ Get fresh stats based on storeId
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

    // ✅ Build permissions based on plan
    const planType = store.plan_type || 'basic';
    const permissions = {
      canViewDashboard: true,
      canViewSales: true,
      canViewProducts: true,
      canViewOrders: true,
      canViewStock: true,
      canViewDamage: true,
      canSell: true,
      canManageStock: true,
      canViewDebts: planType === 'medium' || planType === 'premium',
      canManageEmployees: planType === 'medium' || planType === 'premium',
      canViewReports: planType === 'medium' || planType === 'premium',
      canViewFinancials: planType === 'medium' || planType === 'premium',
      canExportReports: planType === 'medium' || planType === 'premium',
      canCreateStores: planType === 'premium',
      canViewGlobalDashboard: planType === 'premium',
      canViewAnalytics: planType === 'premium',
      canViewClients: planType === 'premium',
    };

    // ✅ Return with fresh store data
    return NextResponse.json({
      success: true,
      planType: store.plan_type,
      expiresAt: store.expires_at,
      storeName: store.name,
      stats: {
        products_count: parseInt(stats?.products_count || 0),
        employees_count: parseInt(stats?.employees_count || 0),
        clients_count: parseInt(stats?.clients_count || 0),
        today_revenue: parseFloat(stats?.today_revenue || 0),
        today_profit: parseFloat(stats?.today_profit || 0),
        today_sales: parseInt(stats?.today_sales || 0),
        pending_orders: parseInt(stats?.pending_orders || 0),
        total_debts: parseFloat(stats?.total_debts || 0),
        total_salaries: parseFloat(stats?.total_salaries || 0),
        today_losses: parseInt(stats?.today_losses || 0),
        today_losses_cost: parseFloat(stats?.today_losses_cost || 0),
        today_net_profit: parseFloat(stats?.today_profit || 0),
        today_gross_profit: parseFloat(stats?.today_profit || 0),
      },
      permissions,
    });

  } catch (error: any) {
    console.error('Dashboard stats error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل الإحصائيات'
    }, { status: 500 });
  }
}