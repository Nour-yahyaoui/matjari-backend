// app/api/orders/cancel/route.ts
// Complete order cancellation with stock return

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { sendOrderStatusNotification } from '../../../../lib/notifications';
import { rateLimit } from '../../../../lib/rate-limit';
import { withTransaction, getRows } from '../../../../lib/db';
import { z } from 'zod';

const CancelOrderSchema = z.object({
  order_id: z.string().uuid('معرف الطلب غير صحيح'),
});

// ============================================
// CANCEL ORDER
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

    const rc = await rateLimit(`orders-cancel:${userId}`, 60_000, 20);
    if (!rc.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة، حاول لاحقاً' }, { status: 429 });
    }

    // 3. Get database
    const sql = neon(process.env.DATABASE_URL!);

    // 4. Check plan expiry (skip for clients)
    if (userType !== 'client') {
      const planCheck = await checkPlanExpiry(sql, storeId);
      if (!planCheck.valid) {
        return NextResponse.json({
          success: false,
          error: planCheck.error,
          expired: planCheck.expired || false
        }, { status: 403 });
      }
    }

    // 5. Validate request
    const body = await request.json();
    const result = CancelOrderSchema.safeParse(body);
    
    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { order_id } = result.data;

    // 6. Get order
    const [order] = await sql`
      SELECT * FROM orders 
      WHERE id = ${order_id} 
        AND store_id = ${storeId}
    `;

    if (!order) {
      return NextResponse.json({
        success: false,
        error: 'الطلب غير موجود'
      }, { status: 404 });
    }

    // 7. Check if order can be cancelled
    if (order.status === 'delivered') {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن إلغاء طلب تم تسليمه'
      }, { status: 400 });
    }

    if (order.status === 'cancelled') {
      return NextResponse.json({
        success: false,
        error: 'الطلب ملغي بالفعل'
      }, { status: 400 });
    }

    // 8. Check if order has sub-orders
    const [subOrder] = await sql`
      SELECT id FROM orders 
      WHERE parent_order_id = ${order_id} 
        AND status != 'cancelled'
      LIMIT 1
    `;

    if (subOrder) {
      return NextResponse.json({
        success: false,
        error: 'يجب إلغاء الطلبات الفرعية أولاً'
      }, { status: 400 });
    }

    // 9. Client can only cancel pending/confirmed
    if (userType === 'client' && !['pending', 'confirmed'].includes(order.status)) {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن إلغاء الطلب بعد تأكيده'
      }, { status: 400 });
    }

    // 10. Process cancellation with transaction
    let salesReversed = 0;

    // ✅ FIX: previously used sql`BEGIN`/COMMIT/ROLLBACK against the HTTP
    // driver — this is the highest-stakes one in the app: it reverses sales,
    // returns stock, logs a stock movement, and updates order status. None
    // of that was actually atomic before; a mid-loop failure (e.g. after
    // returning stock for sale #1 but before deleting it) could double-count
    // stock or leave a half-cancelled order. Now uses a real pooled
    // transaction.
    await withTransaction(async (tx) => {
      // Find sales for this order
      const salesResult = await tx`
        SELECT * FROM sales WHERE order_id = ${order_id}
      `;
      const sales = getRows(salesResult);

      for (const sale of sales) {
        // Return stock to batch
        await tx`
          UPDATE stock_batches 
          SET 
            current_quantity = current_quantity + ${sale.quantity_sold},
            status = 'active'
          WHERE id = ${sale.batch_id}
        `;

        // Create stock movement for return
        await tx`
          INSERT INTO stock_movements (
            store_id,
            product_id,
            batch_id,
            employee_id,
            movement_type,
            quantity_change,
            cost_price,
            selling_price,
            reference_type,
            reference_id,
            notes
          ) VALUES (
            ${storeId},
            ${sale.product_id},
            ${sale.batch_id},
            ${userType === 'employee' ? userId : null},
            'return',
            ${sale.quantity_sold},
            ${sale.cost_price},
            ${sale.selling_price},
            'order_cancel',
            ${order_id},
            ${`تم إرجاع المخزون من الطلب الملغي #${order_id.slice(-6)}`}
          )
        `;

        // Delete the sale
        await tx`
          DELETE FROM sales WHERE id = ${sale.id}
        `;
        
        salesReversed++;
      }

      // Update order status
      await tx`
        UPDATE orders 
        SET 
          status = 'cancelled',
          total_amount = 0,
          profit = 0,
          updated_at = NOW()
        WHERE id = ${order_id}
      `;

      // Insert status history
      await tx`
        INSERT INTO order_status_history (
          order_id,
          store_id,
          status,
          changed_by,
          notes
        ) VALUES (
          ${order_id},
          ${storeId},
          'cancelled',
          ${userId},
          ${`تم إلغاء الطلب وتم إرجاع ${salesReversed} عملية بيع`}
        )
      `;
    });

    // 11. Send notification
    try {
      await sendOrderStatusNotification(storeId, order_id, 'cancelled', order.customer_name);
    } catch (notifyError) {
      console.error('Failed to send notification:', notifyError);
    }

    return NextResponse.json({
      success: true,
      message: `تم إلغاء الطلب وإرجاع ${salesReversed} عملية بيع`,
      sales_reversed: salesReversed
    });

  } catch (error: any) {
    console.error('Order cancellation error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في إلغاء الطلب'
    }, { status: 500 });
  }
}