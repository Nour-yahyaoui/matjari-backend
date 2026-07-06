// app/api/stores/route.ts
// Complete stores route - GET shows ALL stores manager owns

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../lib/auth';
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

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50); // Max 50
    const offset = parseInt(searchParams.get('offset') || '0');

    let stores = [];

    // ============================================
    // CLIENT: Only stores that accept orders
    // ============================================
    if (userType === 'client') {
      // ✅ Only select what client needs
      stores = await sql`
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
          AND sos.orders_enabled = true
          AND sos.is_accepting_orders = true
        ORDER BY s.name ASC
        LIMIT ${limit} OFFSET ${offset}
      `;

      // Count total for pagination
      const [countResult] = await sql`
        SELECT COUNT(*) as total
        FROM stores s
        INNER JOIN store_order_settings sos ON s.id = sos.store_id
        WHERE s.is_deleted = false 
          AND s.is_active = true
          AND sos.orders_enabled = true
          AND sos.is_accepting_orders = true
      `;

      const total = parseInt(countResult?.total || 0);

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
      const { userId } = auth.payload;

      stores = await sql`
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
          so.is_primary,
          CASE WHEN s.id = ${auth.payload.storeId} THEN true ELSE false END as is_current,
          sos.orders_enabled,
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
      `;

      return NextResponse.json({
        success: true,
        count: stores.length,
        stores
      });
    }

    // ============================================
    // EMPLOYEE: Only their assigned store
    // ============================================
    if (userType === 'employee') {
      stores = await sql`
        SELECT 
          s.id, 
          s.name, 
          s.address, 
          s.phone,
          s.plan_type,
          sos.orders_enabled,
          sos.min_order_amount,
          sos.delivery_fee,
          sos.is_accepting_orders,
          (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_archived = false) as product_count
        FROM stores s
        LEFT JOIN store_order_settings sos ON s.id = sos.store_id
        WHERE s.id = ${auth.payload.storeId}
          AND s.is_deleted = false
      `;

      return NextResponse.json({
        success: true,
        count: stores.length,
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
// CREATE STORE (Auto uses manager's phone)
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

    // Get manager's phone
    const [manager] = await sql`
      SELECT id, full_name, phone FROM managers WHERE id = ${userId}
    `;

    if (!manager) {
      return NextResponse.json({
        success: false,
        error: 'المدير غير موجود'
      }, { status: 404 });
    }

    // Check plan limits
    const [storeCount] = await sql`
      SELECT COUNT(*) as count FROM store_ownership
      WHERE manager_id = ${userId} AND is_active = true
    `;

    const currentStores = parseInt(storeCount?.count || 0);
    
    const planLimits: Record<string, number> = {
      trial: 1,
      basic: 1,
      premium: 10,
      enterprise: 999
    };

    const maxStores = planLimits[plan_type] || 1;
    
    if (currentStores >= maxStores) {
      return NextResponse.json({
        success: false,
        error: `خطتك (${plan_type}) تسمح بـ ${maxStores} متجر فقط`
      }, { status: 403 });
    }

    // Generate store code
    const storeCode = 'ST' + Date.now().toString(36).toUpperCase().slice(-6);

    let store;
    try {
      await sql`BEGIN`;

      const [newStore] = await sql`
        INSERT INTO stores (
          name,
          address,
          phone,
          email,
          store_code,
          plan_type,
          expires_at,
          owner_name
        ) VALUES (
          ${name},
          ${address || null},
          ${manager.phone},
          ${email || null},
          ${storeCode},
          ${plan_type},
          NOW() + INTERVAL '14 days',
          ${manager.full_name}
        )
        RETURNING id, name, phone, store_code, plan_type, expires_at, created_at
      `;

      store = newStore;

      // ✅ ADD TO store_ownership
      await sql`
        INSERT INTO store_ownership (
          store_id,
          manager_id,
          is_primary,
          is_active
        ) VALUES (
          ${store.id},
          ${userId},
          ${currentStores === 0},  // First store is primary
          true
        )
      `;

      // Update manager's current store
      await sql`
        UPDATE managers 
        SET store_id = ${store.id},
            current_store_id = ${store.id}
        WHERE id = ${userId}
      `;

      // Create default order settings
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

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء المتجر بنجاح',
      store: {
        ...store,
        is_primary: currentStores === 0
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