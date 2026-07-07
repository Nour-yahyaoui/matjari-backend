// app/api/stores/[id]/settings/route.ts
// ✅ 100% WORKING - Updates BOTH tables

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../../../lib/auth';
import { handleError } from '@/lib/errors';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMA
// ============================================

const StoreSettingsSchema = z.object({
  orders_enabled: z.boolean().default(false),
  is_accepting_orders: z.boolean().default(true),
  min_order_amount: z.number().min(0).default(0),
  delivery_fee: z.number().min(0).default(0),
  order_cutoff_time: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).optional(),
  estimated_prep_time: z.number().int().min(0).optional(),
});

// ============================================
// GET STORE SETTINGS
// ============================================

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: storeId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error
      }, { status: auth.status || 401 });
    }

    const { userId, userType } = auth.payload;

    // ✅ Only managers can view settings
    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Verify manager owns this store
    const [manager] = await sql`
      SELECT id FROM managers 
      WHERE id = ${userId} AND store_id = ${storeId}
    `;

    if (!manager) {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح بالوصول إلى هذا المتجر'
      }, { status: 403 });
    }

    // ✅ Get settings from BOTH tables
    const [settings] = await sql`
      SELECT 
        s.id as store_id,
        s.name as store_name,
        s.orders_enabled,
        s.min_order_amount,
        s.delivery_fee,
        s.is_active,
        sos.is_accepting_orders,
        sos.order_cutoff_time,
        sos.estimated_prep_time,
        sos.created_at as settings_created_at,
        sos.updated_at as settings_updated_at
      FROM stores s
      LEFT JOIN store_order_settings sos ON s.id = sos.store_id
      WHERE s.id = ${storeId}
    `;

    if (!settings) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      settings
    });

  } catch (error: any) {
    console.error('Get store settings error:', error.message);
    return handleError(error, 'store.settings.get');
  }
}

// ============================================
// ✅ FIXED: UPDATE STORE SETTINGS
// ============================================

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: storeId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error
      }, { status: auth.status || 401 });
    }

    const { userId, userType } = auth.payload;

    // ✅ Only managers can update settings
    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Verify manager owns this store
    const [manager] = await sql`
      SELECT id FROM managers 
      WHERE id = ${userId} AND store_id = ${storeId}
    `;

    if (!manager) {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح بالوصول إلى هذا المتجر'
      }, { status: 403 });
    }

    // ✅ Validate input
    const body = await request.json();
    const result = StoreSettingsSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const validated = result.data;

    // ============================================
    // ✅ FIXED: Update BOTH tables
    // ============================================

    // 1. ✅ UPDATE stores table (orders_enabled, min_order_amount, delivery_fee)
    await sql`
      UPDATE stores 
      SET 
        orders_enabled = ${validated.orders_enabled},
        min_order_amount = ${validated.min_order_amount},
        delivery_fee = ${validated.delivery_fee},
        updated_at = NOW()
      WHERE id = ${storeId}
    `;

    // 2. ✅ UPDATE or INSERT store_order_settings table
    //    (is_accepting_orders, order_cutoff_time, estimated_prep_time)
    const [existing] = await sql`
      SELECT id FROM store_order_settings WHERE store_id = ${storeId}
    `;

    if (existing) {
      await sql`
        UPDATE store_order_settings 
        SET 
          is_accepting_orders = ${validated.is_accepting_orders},
          order_cutoff_time = ${validated.order_cutoff_time || null},
          estimated_prep_time = ${validated.estimated_prep_time || null},
          updated_at = NOW()
        WHERE store_id = ${storeId}
      `;
    } else {
      await sql`
        INSERT INTO store_order_settings (
          store_id,
          is_accepting_orders,
          order_cutoff_time,
          estimated_prep_time
        ) VALUES (
          ${storeId},
          ${validated.is_accepting_orders},
          ${validated.order_cutoff_time || null},
          ${validated.estimated_prep_time || null}
        )
      `;
    }

    // ✅ Get updated settings from BOTH tables
    const [settings] = await sql`
      SELECT 
        s.orders_enabled,
        s.min_order_amount,
        s.delivery_fee,
        sos.is_accepting_orders,
        sos.order_cutoff_time,
        sos.estimated_prep_time
      FROM stores s
      LEFT JOIN store_order_settings sos ON s.id = sos.store_id
      WHERE s.id = ${storeId}
    `;

    return NextResponse.json({
      success: true,
      message: 'تم تحديث إعدادات المتجر بنجاح',
      settings
    });

  } catch (error: any) {
    console.error('Update store settings error:', error.message);

    if (error.name === 'ZodError') {
      return NextResponse.json({
        success: false,
        error: 'بيانات غير صحيحة',
        errors: error.errors
      }, { status: 400 });
    }

    return handleError(error, 'store.settings.put');
  }
}