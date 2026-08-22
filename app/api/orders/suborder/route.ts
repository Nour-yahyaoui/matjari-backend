// app/api/orders/suborder/route.ts
// Complete suborder management with pagination and store isolation

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { withTransaction, getFirstRow } from '../../../../lib/db';
import { z } from 'zod';

// ============================================
// HELPERS
// ============================================

function getRows<T = any>(result: any): T[] {
  if (!result) return [];
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && 'rows' in result) {
    return result.rows || [];
  }
  return [];
}

function getCount(result: any): number {
  if (!result) return 0;
  if (Array.isArray(result) && result.length > 0) {
    const first = result[0];
    if (first && typeof first === 'object' && 'total' in first) {
      return parseInt(first.total) || 0;
    }
    return result.length;
  }
  return 0;
}

// ============================================
// VALIDATION SCHEMA
// ============================================

const SubOrderItemSchema = z.object({
  product_id: z.string().uuid().optional(),
  product_name: z.string().min(1),
  quantity: z.number().int().positive(),
});

const CreateSubOrderSchema = z.object({
  parent_order_id: z.string().uuid('معرف الطلب الأصلي مطلوب'),
  customer_name: z.string().min(2, 'اسم العميل مطلوب'),
  customer_phone: z.string().regex(/^\+216\d{8}$/, 'صيغة الهاتف: +216XXXXXXXX'),
  items: z.array(SubOrderItemSchema).min(1, 'المنتجات مطلوبة'),
  reason: z.string().min(1, 'السبب مطلوب'),
  notes: z.string().optional(),
});

// ============================================
// CREATE SUB-ORDER
// ============================================

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    // Only manager, employee, or client can create sub-orders
    if (userType !== 'manager' && userType !== 'employee' && userType !== 'client') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح'
      }, { status: 403 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const body = await request.json();
    const result = CreateSubOrderSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { parent_order_id, customer_name, customer_phone, items, reason, notes } = result.data;

    // Check if parent order exists AND belongs to this store
    const [parentOrder] = await sql`
      SELECT * FROM orders 
      WHERE id = ${parent_order_id} 
        AND store_id = ${storeId}  -- ✅ Store isolation
    `;

    if (!parentOrder) {
      return NextResponse.json({
        success: false,
        error: 'الطلب الأصلي غير موجود'
      }, { status: 404 });
    }

    // ✅ Client can only create sub-orders for their own orders
    if (userType === 'client' && parentOrder.client_id !== userId) {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - هذا ليس طلبك'
      }, { status: 403 });
    }

    // ✅ Can't create sub-order for cancelled or delivered orders
    if (parentOrder.status === 'cancelled' || parentOrder.status === 'delivered') {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن إنشاء طلب فرعي لطلب ملغي أو تم تسليمه'
      }, { status: 400 });
    }

    const clientId = userType === 'client' ? userId : null;

    // ✅ FIX: sub-order + its items now atomic (same order+items gap as the
    // other order-creation routes).
    let subOrder: any;
    await withTransaction(async (tx) => {
      // Insert sub-order
      const subOrderResult = await tx`
        INSERT INTO orders (
          store_id,
          client_id,
          customer_name,
          customer_phone,
          notes,
          status,
          payment_status,
          order_type,
          parent_order_id,
          is_suborder,
          is_price_set,
          created_by_type,
          created_by_id,
          total_amount
        ) VALUES (
          ${storeId},
          ${clientId},
          ${customer_name},
          ${customer_phone},
          ${notes || `طلب فرعي: ${reason}`},
          'pending',
          'pending',
          'sub',
          ${parent_order_id},
          true,
          false,
          ${userType},
          ${userId},
          0
        )
        RETURNING id, created_at
      `;
      subOrder = getFirstRow(subOrderResult);

      if (!subOrder) {
        throw new Error('فشل في إنشاء الطلب الفرعي');
      }

      // Insert items
      for (const item of items) {
        await tx`
          INSERT INTO order_items (
            order_id,
            store_id,  -- ✅ Store isolation
            product_id,
            product_name,
            quantity,
            unit_price,
            is_price_manually_set
          ) VALUES (
            ${subOrder.id},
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

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء الطلب الفرعي بنجاح',
      order: {
        id: subOrder.id,
        created_at: subOrder.created_at
      }
    }, { status: 201 });

  } catch (error: any) {
    console.error('Sub-order error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}

// ============================================
// GET SUB-ORDERS (With Pagination & Store Isolation)
// ============================================

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const parentOrderId = searchParams.get('parent_order_id');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');

    if (!parentOrderId) {
      return NextResponse.json({
        success: false,
        error: 'معرف الطلب الأصلي مطلوب'
      }, { status: 400 });
    }

    // ✅ Check parent order exists and belongs to this store
    const [parentOrder] = await sql`
      SELECT id, client_id FROM orders 
      WHERE id = ${parentOrderId} AND store_id = ${storeId}
    `;

    if (!parentOrder) {
      return NextResponse.json({
        success: false,
        error: 'الطلب الأصلي غير موجود'
      }, { status: 404 });
    }

    // ✅ Clients can only see sub-orders for their own orders
    if (userType === 'client' && parentOrder.client_id !== userId) {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح'
      }, { status: 403 });
    }

    // ✅ Get sub-orders with pagination and store isolation
    const subOrdersResult = await sql`
      SELECT 
        o.*,
        COALESCE(
          (SELECT json_agg(oi.*) FROM order_items oi WHERE oi.order_id = o.id),
          '[]'::json
        ) as items
      FROM orders o
      WHERE o.parent_order_id = ${parentOrderId}
        AND o.is_suborder = true
        AND o.store_id = ${storeId}  -- ✅ Store isolation
      ORDER BY o.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;

    const subOrders = getRows(subOrdersResult);

    // ✅ Count query
    const [countResult] = await sql`
      SELECT COUNT(*) as total
      FROM orders
      WHERE parent_order_id = ${parentOrderId}
        AND is_suborder = true
        AND store_id = ${storeId}  -- ✅ Store isolation
    `;

    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: subOrders.length,
      total: total,
      limit: limit,
      offset: offset,
      subOrders
    });

  } catch (error: any) {
    console.error('Get sub-orders error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في تحميل الطلبات الفرعية'
    }, { status: 500 });
  }
}

// ============================================
// DELETE SUB-ORDER (With Store Isolation)
// ============================================

export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const { sub_order_id } = await request.json();

    // Only manager can delete sub-orders
    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'المدير فقط يمكنه حذف الطلبات الفرعية'
      }, { status: 403 });
    }

    if (!sub_order_id) {
      return NextResponse.json({
        success: false,
        error: 'معرف الطلب الفرعي مطلوب'
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Check if sub-order exists AND belongs to this store
    const [subOrder] = await sql`
      SELECT id, status FROM orders 
      WHERE id = ${sub_order_id} 
        AND store_id = ${storeId}  -- ✅ Store isolation
        AND is_suborder = true
    `;

    if (!subOrder) {
      return NextResponse.json({
        success: false,
        error: 'الطلب الفرعي غير موجود'
      }, { status: 404 });
    }

    if (subOrder.status !== 'pending') {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن حذف طلب فرعي تم تأكيده'
      }, { status: 400 });
    }

    // ✅ FIX: item delete + order delete now atomic — previously a failure
    // between the two could leave orphaned order_items with no parent order.
    await withTransaction(async (tx) => {
      // ✅ Delete order items first
      await tx`
        DELETE FROM order_items WHERE order_id = ${sub_order_id}
      `;

      // ✅ Delete sub-order
      await tx`
        DELETE FROM orders WHERE id = ${sub_order_id} AND store_id = ${storeId}
      `;
    });

    return NextResponse.json({
      success: true,
      message: 'تم حذف الطلب الفرعي بنجاح'
    });

  } catch (error: any) {
    console.error('Delete sub-order error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}