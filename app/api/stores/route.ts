// app/api/stores/route.ts
// ✅ COMPLETE FIXED - All stores under same manager share the SAME expiry date
// If main store expires in 4 days, ALL stores expire in 4 days

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../lib/auth';
import { getRows, getCount, getFirstRow } from '../../../lib/db';
import { handleError } from '@/lib/errors';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMA
// ============================================

const CreateStoreSchema = z.object({
  name: z.string().min(2, 'اسم المتجر مطلوب'),
  address: z.string().optional(),
  email: z.string().email('بريد إلكتروني غير صحيح').optional(),
  plan_type: z.enum(['trial', 'basic', 'premium', 'enterprise']).default('premium'),
});

// ============================================
// GET STORES
// ============================================

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');

    let stores = [];
    let total = 0;

    // ============================================
    // CLIENT: Only stores that accept orders
    // ============================================
    if (userType === 'client') {
      const storesResult = await sql`
        SELECT 
          s.id, 
          s.name, 
          s.address, 
          s.phone,
          sos.min_order_amount,
          sos.delivery_fee,
          sos.estimated_prep_time,
          (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_archived = false) as product_count
        FROM stores s
        INNER JOIN store_order_settings sos ON s.id = sos.store_id
        WHERE s.is_deleted = false 
          AND s.is_active = true
          AND s.orders_enabled = true
          AND sos.is_accepting_orders = true
        ORDER BY s.name ASC
        LIMIT ${limit} OFFSET ${offset}
      `;

      stores = getRows(storesResult);

      const countResult = await sql`
        SELECT COUNT(*) as total
        FROM stores s
        INNER JOIN store_order_settings sos ON s.id = sos.store_id
        WHERE s.is_deleted = false 
          AND s.is_active = true
          AND s.orders_enabled = true
          AND sos.is_accepting_orders = true
      `;

      total = getCount(countResult);

      return NextResponse.json({
        success: true,
        count: stores.length,
        total: total,
        stores
      });
    }

    // ============================================
    // MANAGER: All stores they own
    // ============================================
    if (userType === 'manager') {
      const storesResult = await sql`
        SELECT 
          s.id, 
          s.name, 
          s.address, 
          s.phone, 
          s.email,
          s.store_code,
          s.plan_type,
          s.expires_at,
          s.is_active,
          s.created_at,
          s.orders_enabled,
          so.is_primary,
          CASE WHEN s.id = ${storeId} THEN true ELSE false END as is_current,
          sos.min_order_amount,
          sos.delivery_fee,
          sos.is_accepting_orders,
          sos.order_cutoff_time,
          sos.estimated_prep_time,
          (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_archived = false) as product_count,
          (SELECT COUNT(*) FROM employees e WHERE e.store_id = s.id AND e.is_active = true) as employee_count
        FROM stores s
        INNER JOIN store_ownership so ON so.store_id = s.id
        LEFT JOIN store_order_settings sos ON s.id = sos.store_id
        WHERE so.manager_id = ${userId}
          AND s.is_deleted = false
          AND so.is_active = true
        ORDER BY so.is_primary DESC, s.created_at ASC
        LIMIT ${limit} OFFSET ${offset}
      `;

      stores = getRows(storesResult);

      const countResult = await sql`
        SELECT COUNT(*) as total
        FROM store_ownership
        WHERE manager_id = ${userId} AND is_active = true
      `;

      total = getCount(countResult);

      return NextResponse.json({
        success: true,
        count: stores.length,
        total: total,
        stores
      });
    }

    // ============================================
    // EMPLOYEE: Only their assigned store
    // ============================================
    if (userType === 'employee') {
      const storesResult = await sql`
        SELECT 
          s.id, 
          s.name, 
          s.address, 
          s.phone,
          s.plan_type,
          s.orders_enabled,
          sos.min_order_amount,
          sos.delivery_fee,
          sos.is_accepting_orders,
          (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_archived = false) as product_count
        FROM stores s
        LEFT JOIN store_order_settings sos ON s.id = sos.store_id
        WHERE s.id = ${storeId}
          AND s.is_deleted = false
      `;

      stores = getRows(storesResult);
      total = stores.length;

      return NextResponse.json({
        success: true,
        count: stores.length,
        total: total,
        stores
      });
    }

    return NextResponse.json({
      success: false,
      error: 'نوع المستخدم غير معروف'
    }, { status: 400 });

  } catch (error: any) {
    console.error('Stores GET error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل المتاجر'
    }, { status: 500 });
  }
}

// ============================================
// ✅ FIXED: CREATE STORE - Shares SAME expiry as main store
// ============================================

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط يمكنه إنشاء متاجر'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    const body = await request.json();
    const result = CreateStoreSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { name, address, email, plan_type } = result.data;

    // ============================================
    // 1. GET MANAGER INFO
    // ============================================
    const managerResult = await sql`
      SELECT id, full_name, phone, current_store_id FROM managers WHERE id = ${userId}
    `;
    const manager = getFirstRow(managerResult);

    if (!manager) {
      return NextResponse.json({
        success: false,
        error: 'المدير غير موجود'
      }, { status: 404 });
    }

    // ============================================
    // 2. ✅ GET MAIN STORE EXPIRY (The key fix!)
    // ============================================
    const mainStoreResult = await sql`
      SELECT id, expires_at, plan_type FROM stores WHERE id = ${manager.current_store_id}
    `;
    const mainStore = getFirstRow(mainStoreResult);

    // If manager has a main store, use its expiry
    // Otherwise, give 14 days trial
    let expiryDate;
    let planTypeToUse = plan_type;

    if (mainStore) {
      // ✅ ALL stores use the SAME expiry as the main store
      expiryDate = mainStore.expires_at;
      // ✅ ALL stores use the SAME plan type as the main store
      planTypeToUse = mainStore.plan_type;
    } else {
      // Fallback: 14 days trial if no main store exists
      expiryDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    }

    console.log('📅 New store expiry:', expiryDate);
    console.log('📅 Main store expiry:', mainStore?.expires_at);

    // ============================================
    // 3. CHECK PLAN LIMITS
    // ============================================
    const storeCountResult = await sql`
      SELECT COUNT(*) as count FROM store_ownership
      WHERE manager_id = ${userId} AND is_active = true
    `;
    const storeCount = getFirstRow(storeCountResult);
    const currentStores = parseInt(storeCount?.count || 0);
    
    const planLimits: Record<string, number> = {
      trial: 1,
      basic: 1,
      premium: 10,
      enterprise: 999
    };

    const maxStores = planLimits[planTypeToUse] || 1;
    
    if (currentStores >= maxStores) {
      return NextResponse.json({
        success: false,
        error: `خطتك (${planTypeToUse}) تسمح بـ ${maxStores} متجر فقط`
      }, { status: 403 });
    }

    // ============================================
    // 4. GENERATE STORE CODE
    // ============================================
    const storeCode = 'ST' + Date.now().toString(36).toUpperCase().slice(-6);

    // ============================================
    // 5. ✅ CREATE STORE WITH MAIN STORE EXPIRY
    // ============================================
    let store;
    try {
      await sql`BEGIN`;

      const newStoreResult = await sql`
        INSERT INTO stores (
          name,
          address,
          phone,
          email,
          store_code,
          plan_type,
          expires_at,
          owner_name,
          orders_enabled
        ) VALUES (
          ${name},
          ${address || null},
          ${manager.phone},
          ${email || null},
          ${storeCode},
          ${planTypeToUse},           // ✅ SAME plan as main store
          ${expiryDate},              // ✅ SAME expiry as main store
          ${manager.full_name},
          false
        )
        RETURNING id, name, phone, store_code, plan_type, expires_at, created_at
      `;

      store = getFirstRow(newStoreResult);

      if (!store) {
        throw new Error('Failed to create store');
      }

      // ============================================
      // 6. LINK MANAGER TO STORE
      // ============================================
      await sql`
        INSERT INTO store_ownership (
          store_id,
          manager_id,
          is_primary,
          is_active
        ) VALUES (
          ${store.id},
          ${userId},
          ${currentStores === 0},
          true
        )
      `;

      // ============================================
      // 7. UPDATE MANAGER'S CURRENT STORE
      // ============================================
      await sql`
        UPDATE managers 
        SET store_id = ${store.id},
            current_store_id = ${store.id}
        WHERE id = ${userId}
      `;

      // ============================================
      // 8. CREATE DEFAULT ORDER SETTINGS
      // ============================================
      await sql`
        INSERT INTO store_order_settings (
          store_id,
          orders_enabled,
          is_accepting_orders,
          min_order_amount,
          delivery_fee
        ) VALUES (
          ${store.id},
          false,
          true,
          0,
          0
        )
      `;

      await sql`COMMIT`;

    } catch (error: any) {
      await sql`ROLLBACK`;
      throw error;
    }

    // ============================================
    // 9. RESPONSE
    // ============================================
    return NextResponse.json({
      success: true,
      message: 'تم إنشاء المتجر بنجاح',
      store: {
        ...store,
        is_primary: currentStores === 0,
        // ✅ Include expiry info in response
        shared_expiry: expiryDate,
        shared_plan: planTypeToUse
      }
    }, { status: 201 });

  } catch (error: any) {
    console.error('Create store error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في إنشاء المتجر'
    }, { status: 500 });
  }
}