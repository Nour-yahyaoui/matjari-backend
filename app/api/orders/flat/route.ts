// app/api/orders/flat/route.ts
// Create flat order (manual order by manager/employee)

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { sendOrderNotification } from '../../../../lib/notifications';
import { withTransaction, getFirstRow } from '../../../../lib/db';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMA
// ============================================

const FlatOrderItemSchema = z.object({
  product_id: z.string().uuid().optional(),
  product_name: z.string().min(1),
  quantity: z.number().int().positive(),
});

const FlatOrderSchema = z.object({
  customer_name: z.string().min(2, 'اسم العميل مطلوب'),
  customer_phone: z.string().regex(/^\+216\d{8}$/, 'صيغة الهاتف: +216XXXXXXXX'),
  customer_address: z.string().optional(),
  items: z.array(FlatOrderItemSchema).min(1, 'أضف منتجات إلى الطلب'),
  notes: z.string().optional(),
  delivery_fee: z.number().min(0).default(0),
});

// ============================================
// CREATE FLAT ORDER
// ============================================

export async function POST(request: NextRequest) {
  try {
    // 1. Verify auth
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error
      }, { status: auth.status });
    }

    // 2. Extract payload
    const { userId, storeId, userType } = auth.payload;

    // 3. Only manager or employee can create flat orders
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير أو الموظف فقط'
      }, { status: 403 });
    }

    // 4. Get database connection
    const sql = neon(process.env.DATABASE_URL!);

    // 5. Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // 6. Validate request body
    const body = await request.json();
    const result = FlatOrderSchema.safeParse(body);
    
    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message,
        errors: result.error.issues
      }, { status: 400 });
    }

    const { customer_name, customer_phone, customer_address, items, notes, delivery_fee } = result.data;

    // ✅ FIX: order + line items now atomic (same gap as app/api/orders/route.ts)
    let order: any;
    await withTransaction(async (tx) => {
      // 7. Create order
      const orderResult = await tx`
        INSERT INTO orders (
          store_id,
          customer_name,
          customer_phone,
          customer_address,
          notes,
          status,
          payment_status,
          order_type,
          is_price_set,
          delivery_fee,
          created_by_type,
          created_by_id,
          total_amount
        ) VALUES (
          ${storeId},
          ${customer_name},
          ${customer_phone},
          ${customer_address || null},
          ${notes || null},
          'pending',
          'pending',
          'flat',
          false,
          ${delivery_fee || 0},
          ${userType},
          ${userId},
          0
        )
        RETURNING id, created_at
      `;
      order = getFirstRow(orderResult);

      if (!order) {
        throw new Error('فشل في إنشاء الطلب');
      }

      // 8. Insert order items
      for (const item of items) {
        await tx`
          INSERT INTO order_items (
            order_id,
            store_id,
            product_id,
            product_name,
            quantity,
            unit_price,
            is_price_manually_set
          ) VALUES (
            ${order.id},
            ${storeId},
            ${item.product_id || null},
            ${item.product_name},
            ${item.quantity},
            0,
            false
          )
        `;
      }
    });

    // 9. Send notification
    try {
      await sendOrderNotification(storeId, order.id, customer_name, items.length);
    } catch (notifyError) {
      console.error('Failed to send notification:', notifyError);
    }

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء الطلب اليدوي بنجاح',
      order: {
        id: order.id,
        created_at: order.created_at
      }
    }, { status: 201 });

  } catch (error: any) {
    console.error('Flat order error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}