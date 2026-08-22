// app/api/admin/extend-plan/route.ts
// ✅ FIXED: Using .query() method

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/auth';
import { createLogger } from '@/lib/logger';

const logger = createLogger('admin.extend-plan');

export async function POST(request: NextRequest) {
  try {
    const admin = await verifyAdminAuth(request);
    if (!admin.success) {
      return NextResponse.json({ success: false, error: admin.error }, { status: admin.status || 401 });
    }

    const { store_id, days, update_all = false } = await request.json();

    if (!store_id) {
      return NextResponse.json({
        success: false,
        error: 'معرف المتجر مطلوب'
      }, { status: 400 });
    }

    if (!days || days <= 0) {
      return NextResponse.json({
        success: false,
        error: 'عدد الأيام مطلوب (أكبر من صفر)'
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Get store using parameterized query
    const storeQuery = `
      SELECT id, name, store_code, expires_at, plan_type
      FROM stores 
      WHERE id = $1 AND is_deleted = false
    `;
    const storeResult = await sql.query(storeQuery, [store_id]);
    const store = storeResult[0];

    if (!store) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    if (update_all) {
      // ✅ EXTEND ALL STORES UNDER SAME MANAGER

      // 1. Get manager ID
      const managerQuery = `
        SELECT manager_id FROM store_ownership
        WHERE store_id = $1 AND is_active = true
        LIMIT 1
      `;
      const managerResult = await sql.query(managerQuery, [store_id]);
      const manager = managerResult[0];

      if (!manager) {
        return NextResponse.json({
          success: false,
          error: 'المتجر ليس له مدير'
        }, { status: 404 });
      }

      // 2. Get all store IDs for this manager
      const allStoresQuery = `
        SELECT s.id, s.name, s.store_code, s.expires_at
        FROM stores s
        INNER JOIN store_ownership so ON so.store_id = s.id
        WHERE so.manager_id = $1
          AND s.is_deleted = false
          AND so.is_active = true
      `;
      const allStoresResult = await sql.query(allStoresQuery, [manager.manager_id]);
      const allStores = allStoresResult;

      if (allStores.length === 0) {
        return NextResponse.json({
          success: false,
          error: 'لا توجد متاجر لهذا المدير'
        }, { status: 404 });
      }

      // 3. Update each store individually
      for (const storeItem of allStores) {
        const updateQuery = `
          UPDATE stores 
          SET 
            expires_at = expires_at + ($1 || ' days')::INTERVAL,
            updated_at = NOW()
          WHERE id = $2
        `;
        await sql.query(updateQuery, [days, storeItem.id]);
      }

      // 4. Get updated stores
      const storeIds = allStores.map((s: any) => s.id);
      const updatedQuery = `
        SELECT id, name, store_code, expires_at, plan_type
        FROM stores 
        WHERE id = ANY($1)
        ORDER BY name ASC
      `;
      const updatedStores = await sql.query(updatedQuery, [storeIds]);

      return NextResponse.json({
        success: true,
        message: `تم تمديد اشتراك ${allStores.length} متجر بـ ${days} يوم`,
        stores: updatedStores,
        count: updatedStores.length,
        manager_id: manager.manager_id,
      });

    } else {
      // ✅ EXTEND ONLY THIS STORE
      const updateQuery = `
        UPDATE stores 
        SET 
          expires_at = expires_at + ($1 || ' days')::INTERVAL,
          updated_at = NOW()
        WHERE id = $2
      `;
      await sql.query(updateQuery, [days, store_id]);

      const updatedQuery = `
        SELECT id, name, store_code, expires_at, plan_type
        FROM stores 
        WHERE id = $1
      `;
      const updatedResult = await sql.query(updatedQuery, [store_id]);
      const updated = updatedResult[0];

      return NextResponse.json({
        success: true,
        message: `تم تمديد اشتراك ${store.name} بـ ${days} يوم`,
        store: updated,
        count: 1,
      });
    }

  } catch (error: any) {
    logger.error('Extend plan route failure', { message: error.message });
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}