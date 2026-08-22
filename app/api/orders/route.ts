// app/api/orders/route.ts
// ✅ COMPLETE: Orders CRUD with Search, Pagination, Filtering

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { getRows, getCount, withTransaction } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { cache, cacheKeys, invalidate } from '@/lib/cache';
import { sendOrderNotification } from '@/lib/notifications';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMAS
// ============================================

const OrderItemSchema = z.object({
  product_id: z.string().uuid().optional(),
  product_name: z.string().min(1),
  quantity: z.number().int().positive(),
});

const CreateOrderSchema = z.object({
  customer_name: z.string().min(2, 'اسم العميل مطلوب'),
  customer_phone: z.string().regex(/^\+216\d{8}$/, 'صيغة الهاتف: +216XXXXXXXX'),
  customer_address: z.string().optional(),
  items: z.array(OrderItemSchema).min(1, 'أضف منتجات إلى الطلب'),
  store_id: z.string().uuid('معرف المتجر مطلوب'),
  notes: z.string().optional(),
});

// ============================================
// GET ORDERS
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

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const orderType = searchParams.get('order_type');
    const search = searchParams.get('search');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = (page - 1) * limit;

    // Build query
    let query = sql`
      SELECT 
        o.*, 
        COALESCE((SELECT json_agg(oi.*) FROM order_items oi WHERE oi.order_id = o.id), '[]'::json) as items
      FROM orders o 
      WHERE 1=1
    `;

    if (userType === 'client') {
      query = sql`${query} AND o.client_id = ${userId}`;
    } else {
      query = sql`${query} AND o.store_id = ${storeId}`;
    }

    if (status) {
      query = sql`${query} AND o.status = ${status}`;
    }

    if (orderType && orderType !== 'all') {
      query = sql`${query} AND o.order_type = ${orderType}`;
    }

    // ✅ SEARCH: by customer_name, customer_phone, or customer_address
    if (search && search.trim()) {
      query = sql`
        ${query} AND (
          o.customer_name ILIKE ${'%' + search.trim() + '%'} 
          OR o.customer_phone ILIKE ${'%' + search.trim() + '%'}
          OR o.customer_address ILIKE ${'%' + search.trim() + '%'}
        )
      `;
    }

    query = sql`
      ${query}
      ORDER BY o.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;

    const ordersResult = await query;
    const orders = getRows(ordersResult);

    // ✅ Count query with search
    let countQuery = sql`
      SELECT COUNT(*) as total FROM orders o
      WHERE 1=1
    `;

    if (userType === 'client') {
      countQuery = sql`${countQuery} AND o.client_id = ${userId}`;
    } else {
      countQuery = sql`${countQuery} AND o.store_id = ${storeId}`;
    }

    if (status) {
      countQuery = sql`${countQuery} AND o.status = ${status}`;
    }

    if (orderType && orderType !== 'all') {
      countQuery = sql`${countQuery} AND o.order_type = ${orderType}`;
    }

    if (search && search.trim()) {
      countQuery = sql`
        ${countQuery} AND (
          o.customer_name ILIKE ${'%' + search.trim() + '%'} 
          OR o.customer_phone ILIKE ${'%' + search.trim() + '%'}
          OR o.customer_address ILIKE ${'%' + search.trim() + '%'}
        )
      `;
    }

    const countResult = await countQuery;
    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: orders.length,
      total,
      orders
    });

  } catch (error: any) {
    return handleError(error, 'orders.get');
  }
}

// ============================================
// CREATE ORDER - Audited
// ============================================

export async function POST(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 50);
    if (!rateCheck.allowed) {
      return NextResponse.json({ 
        success: false, 
        error: 'محاولات كثيرة. حاول بعد دقيقة' 
      }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const body = await request.json();
    const result = CreateOrderSchema.safeParse(body);
    
    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { customer_name, customer_phone, customer_address, items, notes, store_id } = result.data;

    // ✅ Check store exists and accepts orders
    const storeCheckResult = await sql`
      SELECT 
        s.id, 
        s.name,
        s.is_active, 
        s.orders_enabled,
        COALESCE(sos.is_accepting_orders, true) as is_accepting_orders
      FROM stores s
      LEFT JOIN store_order_settings sos ON s.id = sos.store_id
      WHERE s.id = ${store_id}::UUID AND s.is_deleted = false
    `;
    const store = getRows(storeCheckResult)[0];

    if (!store) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    if (!store.is_active) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير مفعل'
      }, { status: 403 });
    }

    if (!store.orders_enabled) {
      return NextResponse.json({
        success: false,
        error: 'هذا المتجر لا يقبل الطلبات حالياً'
      }, { status: 403 });
    }

    if (!store.is_accepting_orders) {
      return NextResponse.json({
        success: false,
        error: 'هذا المتجر لا يقبل الطلبات حالياً'
      }, { status: 403 });
    }

    // ✅ For clients, set client_id
    const clientId = userType === 'client' ? userId : null;

    // ✅ FIX: order + its line items are now created atomically —
    // previously a failure partway through the items loop left an order
    // with only some of its items saved (or none), with no way to detect it
    // had happened.
    let order: any;
    await withTransaction(async (tx) => {
      // ✅ Create order
      const orderResult = await tx`
        INSERT INTO orders (
          store_id,
          client_id,
          customer_name,
          customer_phone,
          customer_address,
          notes,
          status,
          payment_status,
          order_type,
          is_price_set,
          created_by_type,
          created_by_id,
          total_amount
        ) VALUES (
          ${store_id}::UUID,
          ${clientId},
          ${customer_name},
          ${customer_phone},
          ${customer_address || null},
          ${notes || null},
          'pending',
          'pending',
          'request',
          false,
          ${userType},
          ${userId},
          0
        )
        RETURNING id, created_at
      `;
      order = getRows(orderResult)[0];

      if (!order) {
        throw new Error('فشل في إنشاء الطلب');
      }

      // ✅ Insert order items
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
            ${store_id}::UUID,
            ${item.product_id || null},
            ${item.product_name},
            ${item.quantity},
            0,
            false
          )
        `;
      }
    });

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.ORDER_CREATE, 'order', order.id, {
      customer_name,
      items: items.length,
      store_id
    });

    // ✅ Invalidate cache
    await invalidate.store(store_id);

    // ✅ Send notification (silent fail)
    try {
      await sendOrderNotification(store_id, order.id, customer_name, items.length);
    } catch (e) {
      // Silent fail - notification not critical
    }

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء الطلب بنجاح',
      order: {
        id: order.id,
        created_at: order.created_at
      }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'orders.post');
  }
}

// ============================================
// UPDATE ORDER - Audited
// ============================================

export async function PUT(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 50);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('id');

    if (!orderId) {
      return NextResponse.json({
        success: false,
        error: 'معرف الطلب مطلوب'
      }, { status: 400 });
    }

    const body = await request.json();
    const { status, notes } = body;

    // ✅ Check order exists
    const orderResult = await sql`
      SELECT * FROM orders WHERE id = ${orderId} AND store_id = ${storeId}
    `;
    const order = getRows(orderResult)[0];

    if (!order) {
      return NextResponse.json({
        success: false,
        error: 'الطلب غير موجود'
      }, { status: 404 });
    }

    // ✅ Build update query
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (status !== undefined) {
      updates.push(`status = $${paramIndex++}`);
      values.push(status);
    }

    if (notes !== undefined) {
      updates.push(`notes = $${paramIndex++}`);
      values.push(notes);
    }

    if (updates.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'لا توجد بيانات للتحديث'
      }, { status: 400 });
    }

    updates.push(`updated_at = NOW()`);

    const query = `
      UPDATE orders 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex} AND store_id = $${paramIndex + 1}
      RETURNING *
    `;

    values.push(orderId, storeId);

    const updatedResult = await sql.query(query, values);
    const updatedOrder = getRows(updatedResult)[0];

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.ORDER_UPDATE, 'order', orderId, {
      changes: body
    });

    // ✅ Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث الطلب بنجاح',
      order: updatedOrder
    });

  } catch (error: any) {
    return handleError(error, 'orders.put');
  }
}

// ============================================
// DELETE ORDER - Audited
// ============================================

export async function DELETE(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('id');

    if (!orderId) {
      return NextResponse.json({
        success: false,
        error: 'معرف الطلب مطلوب'
      }, { status: 400 });
    }

    // ✅ Check order exists and belongs to store
    const orderResult = await sql`
      SELECT * FROM orders WHERE id = ${orderId} AND store_id = ${storeId}
    `;
    const order = getRows(orderResult)[0];

    if (!order) {
      return NextResponse.json({
        success: false,
        error: 'الطلب غير موجود'
      }, { status: 404 });
    }

    // ✅ Only allow deletion of pending orders
    if (order.status !== 'pending') {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن حذف طلب تم تأكيده'
      }, { status: 400 });
    }

    // ✅ Delete order items first
    await sql`
      DELETE FROM order_items WHERE order_id = ${orderId}
    `;

    // ✅ Delete order
    await sql`
      DELETE FROM orders WHERE id = ${orderId} AND store_id = ${storeId}
    `;

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.ORDER_DELETE, 'order', orderId, {
      customer_name: order.customer_name
    });

    // ✅ Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم حذف الطلب بنجاح'
    });

  } catch (error: any) {
    return handleError(error, 'orders.delete');
  }
}