// app/api/orders/route.ts
// Orders CRUD with Caching, Audit, and Error Handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { getRows, getCount } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { cache, cacheKeys, invalidate } from '@/lib/cache';
import { sendOrderNotification } from '@/lib/notifications';
import { z } from 'zod';

const OrderItemSchema = z.object({
  product_id: z.string().uuid().optional(),
  product_name: z.string().min(1),
  quantity: z.number().int().positive(),
});

const CreateOrderSchema = z.object({
  customer_name: z.string().min(2, 'اسم العميل مطلوب'),
  customer_phone: z.string().regex(/^\+216\d{8}$/),
  customer_address: z.string().optional(),
  items: z.array(OrderItemSchema).min(1, 'أضف منتجات إلى الطلب'),
  store_id: z.string().uuid('معرف المتجر مطلوب'),
  notes: z.string().optional(),
});

// ============================================
// GET ORDERS (Cached)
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
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = (page - 1) * limit;

    // ✅ Cache check
    const cacheKey = cacheKeys.orders(storeId, status || 'all', page);
    const cached = await cache.get(cacheKey);
    if (cached) {
      return NextResponse.json({ success: true, fromCache: true, ...cached });
    }

    let query = sql`
      SELECT o.*, COALESCE((SELECT json_agg(oi.*) FROM order_items oi WHERE oi.order_id = o.id), '[]'::json) as items
      FROM orders o WHERE 1=1
    `;

    if (userType === 'client') {
      query = sql`${query} AND o.client_id = ${userId}`;
    } else {
      query = sql`${query} AND o.store_id = ${storeId}`;
    }

    if (status) query = sql`${query} AND o.status = ${status}`;

    query = sql`${query} ORDER BY o.created_at DESC LIMIT ${limit} OFFSET ${offset}`;
    const ordersResult = await query;
    const orders = getRows(ordersResult);

    const countResult = await sql`
      SELECT COUNT(*) as total FROM orders WHERE 1=1
      ${userType === 'client' ? sql`AND client_id = ${userId}` : sql`AND store_id = ${storeId}`}
      ${status ? sql`AND status = ${status}` : sql``}
    `;
    const total = getCount(countResult);

    const response = { count: orders.length, total, orders };
    await cache.set(cacheKey, response, 300);

    return NextResponse.json({ success: true, ...response });

  } catch (error: any) {
    return handleError(error, 'orders.get');
  }
}

// ============================================
// CREATE ORDER (Audited)
// ============================================

export async function POST(request: NextRequest) {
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

    const body = await request.json();
    const result = CreateOrderSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error.issues[0].message }, { status: 400 });
    }

    const { customer_name, customer_phone, customer_address, items, notes, store_id: targetStoreId } = result.data;
    const orderStoreId = targetStoreId || storeId;

    // ✅ Check store accepts orders
    const [storeCheck] = await sql`
      SELECT s.id, s.is_active, sos.orders_enabled, sos.is_accepting_orders
      FROM stores s LEFT JOIN store_order_settings sos ON s.id = sos.store_id
      WHERE s.id = ${orderStoreId} AND s.is_deleted = false
    `;

    if (!storeCheck || !storeCheck.is_active) {
      return NextResponse.json({ success: false, error: 'المتجر غير موجود أو غير مفعل' }, { status: 404 });
    }

    if (userType === 'client' && (!storeCheck.orders_enabled || !storeCheck.is_accepting_orders)) {
      return NextResponse.json({ success: false, error: 'هذا المتجر لا يقبل الطلبات حالياً' }, { status: 403 });
    }

    const clientId = userType === 'client' ? userId : null;

    // ✅ Create order
    const [order] = await sql`
      INSERT INTO orders (store_id, client_id, customer_name, customer_phone, customer_address, notes, status, payment_status, order_type, is_price_set, created_by_type, created_by_id, total_amount)
      VALUES (${orderStoreId}, ${clientId}, ${customer_name}, ${customer_phone}, ${customer_address || null}, ${notes || null}, 'pending', 'pending', 'request', false, ${userType}, ${userId}, 0)
      RETURNING id, created_at
    `;

    for (const item of items) {
      await sql`
        INSERT INTO order_items (order_id, store_id, product_id, product_name, quantity, unit_price, is_price_manually_set)
        VALUES (${order.id}, ${orderStoreId}, ${item.product_id || null}, ${item.product_name}, ${item.quantity}, 0, false)
      `;
    }

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.ORDER_CREATE, 'order', order.id, { customer_name, items: items.length });

    // ✅ Invalidate cache
    await invalidate.store(orderStoreId);

    // ✅ Send notification
    try {
      await sendOrderNotification(orderStoreId, order.id, customer_name, items.length);
    } catch (e) { /* ignore */ }

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء الطلب بنجاح',
      order: { id: order.id, created_at: order.created_at }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'orders.post');
  }
}