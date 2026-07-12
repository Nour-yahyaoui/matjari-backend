// app/api/dashboard/stats/route.ts
// ✅ ADDED: Rate limiting for refresh button

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getFirstRow } from '@/lib/db';
import { rateLimit } from '@/lib/redis';
import { cache, cacheKeys } from '@/lib/cache';

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    // ✅ RATE LIMIT: Dashboard refresh
    // Allow 10 refreshes per minute per user
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'anonymous';
    const rateKey = `dashboard:refresh:${userId}:${ip}`;
    const rateCheck = await rateLimit(rateKey, 60000, 10);

    if (!rateCheck.allowed) {
      const resetSeconds = Math.ceil((rateCheck.resetTime - Date.now()) / 1000);
      return NextResponse.json({
        success: false,
        error: `محاولات تحديث كثيرة. حاول بعد ${resetSeconds} ثانية`,
        rate_limited: true,
        reset_after: resetSeconds,
        limit: 10,
        remaining: 0
      }, { status: 429 });
    }

    // Check plan expiry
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

    // ✅ Check cache first
    const cacheKey = cacheKeys.dashboardStats(storeId);
    const cached = await cache.get(cacheKey);
    if (cached) {
      return NextResponse.json({
        success: true,
        fromCache: true,
        stats: cached,
        rate_limit: {
          remaining: rateCheck.remaining - 1,
          limit: 10,
          reset_after: Math.ceil((rateCheck.resetTime - Date.now()) / 1000)
        }
      });
    }

    // ✅ Get fresh stats
    const statsResult = await sql`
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
        COALESCE((SELECT SUM(cost_price * quantity) FROM losses WHERE store_id = ${storeId} AND DATE(occurred_at) = CURRENT_DATE), 0) as today_losses_cost,
        COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = ${storeId} AND DATE(sold_at) = CURRENT_DATE), 0) as today_net_profit,
        COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = ${storeId} AND DATE(sold_at) = CURRENT_DATE), 0) as today_gross_profit
    `;
    const stats = getFirstRow(statsResult);

    // ✅ Cache for 30 seconds
    await cache.set(cacheKey, stats, 30);

    // Get store info
    const storeResult = await sql`
      SELECT id, name, plan_type, expires_at, is_active
      FROM stores
      WHERE id = ${storeId} AND is_deleted = false
    `;
    const store = getFirstRow(storeResult);

    // Build permissions based on plan
    const planType = store?.plan_type || 'basic';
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

    return NextResponse.json({
      success: true,
      fromCache: false,
      planType: store?.plan_type,
      expiresAt: store?.expires_at,
      storeName: store?.name,
      stats,
      permissions,
      rate_limit: {
        remaining: rateCheck.remaining - 1,
        limit: 10,
        reset_after: Math.ceil((rateCheck.resetTime - Date.now()) / 1000)
      }
    });

  } catch (error: any) {
    console.error('Dashboard stats error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل الإحصائيات'
    }, { status: 500 });
  }
}