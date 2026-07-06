// app/api/dashboard/global/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { getRows } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { cache, cacheKeys } from '@/lib/cache';
import { successResponse } from '@/lib/api-response';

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

    const { userId, userType } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const cacheKey = cacheKeys.globalStats(userId, new Date().toISOString().split('T')[0]);
    const cached = await cache.get(cacheKey);
    if (cached) {
      return successResponse(cached, { fromCache: true });
    }

    const storesResult = await sql`
      SELECT s.id, s.name, s.store_code
      FROM stores s
      INNER JOIN store_ownership so ON so.store_id = s.id
      WHERE so.manager_id = ${userId}
        AND s.is_deleted = false
        AND so.is_active = true
    `;

    const stores = getRows(storesResult);

    if (stores.length === 0) {
      const emptyResponse = {
        stores: [],
        total: {
          stores_count: 0,
          total_revenue: 0,
          total_profit: 0,
          total_sales: 0,
          total_employees: 0,
          total_products: 0,
          total_debts: 0,
        },
      };
      await cache.set(cacheKey, emptyResponse, 300);
      return successResponse(emptyResponse);
    }

    const storeIds = stores.map((s: any) => s.id);

    const [totals] = await sql`
      SELECT
        COALESCE(SUM(today_revenue), 0) as total_revenue,
        COALESCE(SUM(today_profit), 0) as total_profit,
        COALESCE(SUM(today_sales), 0) as total_sales,
        COALESCE(SUM(total_employees), 0) as total_employees,
        COALESCE(SUM(total_products), 0) as total_products,
        COALESCE(SUM(total_debts), 0) as total_debts
      FROM (
        SELECT
          COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_revenue,
          COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_profit,
          (SELECT COUNT(*) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE) as today_sales,
          (SELECT COUNT(*) FROM employees WHERE store_id = s.id AND is_active = true) as total_employees,
          (SELECT COUNT(*) FROM products WHERE store_id = s.id AND is_archived = false) as total_products,
          COALESCE((SELECT SUM(remaining_balance) FROM debts WHERE store_id = s.id AND status IN ('active', 'waiting')), 0) as total_debts
        FROM stores s
        WHERE s.id = ANY(${storeIds})
      ) store_stats
    `;

    const storeStatsResult = await sql`
      SELECT
        s.id,
        s.name,
        s.store_code,
        COALESCE((SELECT SUM(total_amount) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_revenue,
        COALESCE((SELECT SUM(profit) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE), 0) as today_profit,
        (SELECT COUNT(*) FROM sales WHERE store_id = s.id AND DATE(sold_at) = CURRENT_DATE) as today_sales,
        (SELECT COUNT(*) FROM employees WHERE store_id = s.id AND is_active = true) as total_employees,
        (SELECT COUNT(*) FROM products WHERE store_id = s.id AND is_archived = false) as total_products,
        COALESCE((SELECT SUM(remaining_balance) FROM debts WHERE store_id = s.id AND status IN ('active', 'waiting')), 0) as total_debts
      FROM stores s
      WHERE s.id = ANY(${storeIds})
      ORDER BY s.name ASC
    `;

    const storeStats = getRows(storeStatsResult);

    const response = {
      stores: storeStats,
      total: {
        stores_count: stores.length,
        total_revenue: parseFloat(totals?.total_revenue || 0),
        total_profit: parseFloat(totals?.total_profit || 0),
        total_sales: parseInt(totals?.total_sales || 0),
        total_employees: parseInt(totals?.total_employees || 0),
        total_products: parseInt(totals?.total_products || 0),
        total_debts: parseFloat(totals?.total_debts || 0),
      },
    };

    await cache.set(cacheKey, response, 300);
    return successResponse(response);

  } catch (error: any) {
    return handleError(error, 'dashboard.global');
  }
}