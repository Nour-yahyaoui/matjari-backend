// app/api/dashboard/stats/route.ts
// DASHBOARD STATS - Per Store
// With Caching, Rate Limiting, and Error Handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getCount } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { cache, cacheKeys } from '@/lib/cache';

// ============================================
// GET DASHBOARD STATS (Cached)
// ============================================

export async function GET(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 100);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId, userType, userId } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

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

    // Cache check
    const today = new Date().toISOString().split('T')[0];
    const cacheKey = cacheKeys.stats(storeId, today);
    const cached = await cache.get(cacheKey);
    if (cached) {
      return NextResponse.json({ success: true, fromCache: true, ...cached });
    }

    // Build permissions
    const permissions = {
      canViewDashboard: true,
      canViewSales: true,
      canViewProducts: true,
      canViewOrders: true,
      canViewEmployees: true,
      canViewReports: true,
      canViewClients: true,
      canViewStock: true,
      canViewDebts: true,
      canManageStock: true,
      canSell: true,
      canViewDamage: true,
    };

    if (userType === 'employee') {
      permissions.canViewEmployees = false;
      permissions.canViewReports = false;
      permissions.canViewClients = false;
      permissions.canViewDebts = false;
      permissions.canManageStock = false;
    }

    // Get stats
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

    // Get today's financial summary
    const [todayFinancial] = await sql`
      SELECT 
        COALESCE(net_profit, 0) as net_profit,
        COALESCE(total_profit, 0) as gross_profit
      FROM daily_financials
      WHERE store_id = ${storeId} AND date = CURRENT_DATE
    `;

    const response = {
      planType: 'premium',
      permissions,
      stats: {
        ...stats,
        today_net_profit: todayFinancial?.net_profit || 0,
        today_gross_profit: todayFinancial?.gross_profit || 0,
      }
    };

    // Cache for 5 minutes
    await cache.set(cacheKey, response, 300);

    return NextResponse.json({ success: true, ...response });

  } catch (error: any) {
    return handleError(error, 'dashboard.stats');
  }
}