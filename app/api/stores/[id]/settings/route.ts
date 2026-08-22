// app/api/stores/[id]/settings/route.ts
// ✅ FIXED: Proper authorization check

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../../../lib/auth';
import { getFirstRow, withTransaction } from '../../../../../lib/db';
import { z } from 'zod';

const StoreSettingsSchema = z.object({
  orders_enabled: z.boolean().default(false),
  is_accepting_orders: z.boolean().default(true),
  min_order_amount: z.number().min(0).default(0),
  delivery_fee: z.number().min(0).default(0),
  order_cutoff_time: z.string().optional(),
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

    // ✅ Only managers can access settings
    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Check if user is a manager of this store
    const managerResult = await sql`
      SELECT id FROM managers 
      WHERE id = ${userId} AND store_id = ${storeId}
    `;
    const manager = getFirstRow(managerResult);

    if (!manager) {
      // ✅ Check store_ownership table as fallback
      const ownershipResult = await sql`
        SELECT id FROM store_ownership 
        WHERE store_id = ${storeId} AND manager_id = ${userId} AND is_active = true
      `;
      const ownership = getFirstRow(ownershipResult);

      if (!ownership) {
        return NextResponse.json({
          success: false,
          error: 'غير مصرح بالوصول إلى هذا المتجر'
        }, { status: 403 });
      }
    }

    const settingsResult = await sql`
      SELECT 
        s.id as store_id,
        s.name as store_name,
        s.orders_enabled,
        s.min_order_amount,
        s.delivery_fee,
        s.is_active,
        sos.is_accepting_orders,
        sos.order_cutoff_time,
        sos.estimated_prep_time
      FROM stores s
      LEFT JOIN store_order_settings sos ON s.id = sos.store_id
      WHERE s.id = ${storeId}
    `;
    const settings = getFirstRow(settingsResult);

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
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في تحميل الإعدادات'
    }, { status: 500 });
  }
}

// ============================================
// UPDATE STORE SETTINGS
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

    // ✅ Check if user is a manager of this store
    const managerResult = await sql`
      SELECT id FROM managers 
      WHERE id = ${userId} AND store_id = ${storeId}
    `;
    const manager = getFirstRow(managerResult);

    if (!manager) {
      // ✅ Check store_ownership table as fallback
      const ownershipResult = await sql`
        SELECT id FROM store_ownership 
        WHERE store_id = ${storeId} AND manager_id = ${userId} AND is_active = true
      `;
      const ownership = getFirstRow(ownershipResult);

      if (!ownership) {
        return NextResponse.json({
          success: false,
          error: 'غير مصرح بالوصول إلى هذا المتجر'
        }, { status: 403 });
      }
    }

    const body = await request.json();

    const result = StoreSettingsSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const validated = result.data;

    // ✅ FIX: stores update + store_order_settings upsert now atomic —
    // previously a failure between the two could leave the two settings
    // tables disagreeing with each other.
    let settings: any;
    await withTransaction(async (tx) => {
      // ✅ Update stores table
      await tx`
        UPDATE stores 
        SET 
          orders_enabled = ${validated.orders_enabled},
          min_order_amount = ${validated.min_order_amount},
          delivery_fee = ${validated.delivery_fee},
          updated_at = NOW()
        WHERE id = ${storeId}
      `;

      // ✅ Update or insert store_order_settings
      const existingResult = await tx`
        SELECT id FROM store_order_settings WHERE store_id = ${storeId}
      `;
      const existing = getFirstRow(existingResult);

      if (existing) {
        await tx`
          UPDATE store_order_settings 
          SET 
            is_accepting_orders = ${validated.is_accepting_orders},
            order_cutoff_time = ${validated.order_cutoff_time || null},
            estimated_prep_time = ${validated.estimated_prep_time || null},
            updated_at = NOW()
          WHERE store_id = ${storeId}
        `;
      } else {
        await tx`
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

      // ✅ Get updated settings
      const settingsResult = await tx`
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
      settings = getFirstRow(settingsResult);
    });

    return NextResponse.json({
      success: true,
      message: 'تم تحديث إعدادات المتجر بنجاح',
      settings
    });

  } catch (error: any) {
    console.error('Update store settings error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في حفظ الإعدادات'
    }, { status: 500 });
  }
}