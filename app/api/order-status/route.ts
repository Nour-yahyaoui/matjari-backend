// app/api/order-status/route.ts
// ✅ COMPLETE - Working with all status transitions

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';
import { getRows, getFirstRow, withTransaction } from '../../../lib/db';

export async function PUT(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    // ✅ SECURITY FIX: this route had no role check at all — any
    // authenticated client (trivial to obtain via normal registration)
    // could call it directly (bypassing the app's UI, which only exposes
    // this to the staff-facing OrdersScreen) and mark/cancel any order in
    // their store, including triggering the 'delivered' flow that creates
    // sales and deducts stock, without being staff. Restricted to
    // manager/employee, matching the sibling orders/[id]/status route.
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح' }, { status: 403 });
    }

    const body = await request.json();
    const { order_id, status } = body;

    if (!order_id || !status) {
      return NextResponse.json({
        success: false,
        error: 'معرف الطلب والحالة مطلوبان'
      }, { status: 400 });
    }

    const validStatuses = ['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({
        success: false,
        error: 'حالة غير صالحة'
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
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

    // Get order
    const orderResult = await sql`
      SELECT * FROM orders WHERE id = ${order_id} AND store_id = ${storeId}
    `;
    const order = getFirstRow(orderResult);

    if (!order) {
      return NextResponse.json({
        success: false,
        error: 'الطلب غير موجود'
      }, { status: 404 });
    }

    // Client can only cancel
    if (userType === 'client') {
      if (status === 'cancelled' && order.status !== 'pending') {
        return NextResponse.json({
          success: false,
          error: 'لا يمكن إلغاء الطلب بعد تأكيده'
        }, { status: 400 });
      }
      if (status !== 'cancelled') {
        return NextResponse.json({
          success: false,
          error: 'يمكنك فقط إلغاء الطلب'
        }, { status: 403 });
      }
    }

    // Check price set before confirming
    if (status === 'confirmed' && !order.is_price_set) {
      return NextResponse.json({
        success: false,
        error: 'يجب تحديد الأسعار قبل تأكيد الطلب'
      }, { status: 400 });
    }

    // Block delivery if price not set
    if (status === 'delivered' && !order.is_price_set) {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن تسليم الطلب بدون تحديد الأسعار أولاً'
      }, { status: 400 });
    }

    // Status transition validation
    const allowedTransitions: Record<string, string[]> = {
      'pending': ['confirmed', 'cancelled'],
      'confirmed': ['preparing', 'cancelled'],
      'preparing': ['ready', 'cancelled'],
      'ready': ['delivered', 'cancelled'],
      'delivered': [],
      'cancelled': []
    };

    if (!allowedTransitions[order.status]?.includes(status)) {
      return NextResponse.json({
        success: false,
        error: `لا يمكن تغيير الحالة من ${order.status} إلى ${status}`
      }, { status: 400 });
    }

    let salesCreated: string[] = [];
    let totalRevenue = 0;
    let totalCost = 0;
    let totalProfit = 0;

    // ✅ FIX: the entire delivery flow — creating sales for every item,
    // deducting stock across (potentially several) batches per item, logging
    // stock movements, then updating the order and its status history — was
    // previously a long sequence of independent HTTP-driver statements with
    // NO atomicity and NO row locking. A failure partway through (e.g. after
    // creating sales for item 1 but before item 2) left the order half
    // "delivered": some stock deducted, some not, sales created for only
    // some items, and the order status never actually updated to match. Two
    // simultaneous deliveries of orders sharing a product could also both
    // read the same stock_batches row and oversell it.
    //
    // Now: one real transaction for the whole operation, with
    // `FOR UPDATE` locks on the stock batch rows being consumed so
    // concurrent deliveries can't race on the same batch.
    class DeliveryError extends Error {
      constructor(message: string) {
        super(message);
      }
    }

    try {
      await withTransaction(async (tx) => {
        if (status === 'delivered') {
          const itemsResult = await tx`
            SELECT * FROM order_items WHERE order_id = ${order_id}
          `;
          const items = getRows(itemsResult);

          if (items.length === 0) {
            throw new DeliveryError('لا توجد منتجات في الطلب');
          }

          for (const item of items) {
            if (!item.product_id) continue;

            // ✅ Real row lock — was previously just a comment with no
            // FOR UPDATE clause.
            const batchesResult = await tx`
              SELECT id, cost_price, current_quantity
              FROM stock_batches
              WHERE product_id = ${item.product_id}
                AND store_id = ${storeId}
                AND status = 'active'
                AND current_quantity > 0
              ORDER BY date_received ASC
              FOR UPDATE
            `;
            const batches = getRows(batchesResult);

            if (batches.length === 0) {
              throw new DeliveryError(`لا يوجد مخزون كافي للمنتج: ${item.product_name}`);
            }

            let totalStock = 0;
            for (const batch of batches) {
              totalStock += batch.current_quantity;
            }

            if (totalStock < item.quantity) {
              throw new DeliveryError(`المخزون غير كافي للمنتج: ${item.product_name}`);
            }

            let remaining = item.quantity;
            for (const batch of batches) {
              if (remaining <= 0) break;

              const take = Math.min(remaining, batch.current_quantity);
              remaining -= take;

              const unitPrice = parseFloat(item.unit_price) || 0;
              const costPrice = parseFloat(batch.cost_price) || 0;
              const revenue = take * unitPrice;
              const cost = take * costPrice;
              const profit = revenue - cost;

              totalRevenue += revenue;
              totalCost += cost;
              totalProfit += profit;

              // Insert sale
              const saleResult = await tx`
                INSERT INTO sales (
                  store_id, product_id, batch_id, employee_id, manager_id, client_id,
                  quantity_sold, selling_price, cost_price, sale_type, payment_status, order_id
                ) VALUES (
                  ${storeId}, ${item.product_id}, ${batch.id},
                  ${userType === 'employee' ? userId : null},
                  ${userType === 'manager' ? userId : null},
                  ${order.client_id || null},
                  ${take}, ${unitPrice}, ${costPrice}, 'order', 'paid', ${order_id}
                )
                RETURNING id
              `;
              const sale = getFirstRow<any>(saleResult);
              if (sale) salesCreated.push(sale.id);

              // Update stock - NO updated_at
              await tx`
                UPDATE stock_batches
                SET
                  current_quantity = current_quantity - ${take},
                  status = CASE
                    WHEN current_quantity - ${take} <= 0 THEN 'empty'
                    ELSE 'active'
                  END
                WHERE id = ${batch.id}
              `;

              // Create stock movement
              await tx`
                INSERT INTO stock_movements (
                  store_id, product_id, batch_id, employee_id, movement_type,
                  quantity_change, cost_price, selling_price, reference_type, reference_id, notes
                ) VALUES (
                  ${storeId}, ${item.product_id}, ${batch.id},
                  ${userType === 'employee' ? userId : null}, 'sale',
                  ${-take}, ${costPrice}, ${unitPrice},
                  'order', ${order_id}, ${`تم بيع ${take} قطعة من الطلب`}
                )
              `;
            }
          }

          // Update order with totals
          await tx`
            UPDATE orders
            SET
              payment_status = 'paid',
              total_amount = ${totalRevenue},
              profit = ${totalProfit},
              updated_at = NOW()
            WHERE id = ${order_id}
          `;
        }

        // Update order status
        await tx`
          UPDATE orders
          SET
            status = ${status},
            updated_at = NOW()
          WHERE id = ${order_id}
        `;

        // Log status change
        await tx`
          INSERT INTO order_status_history (
            order_id, store_id, status, changed_by, notes
          ) VALUES (
            ${order_id}, ${storeId}, ${status}, ${userId},
            ${status === 'delivered' ? `تم تسليم الطلب وتم إنشاء ${salesCreated.length} عملية بيع` : null}
          )
        `;
      });
    } catch (err) {
      if (err instanceof DeliveryError) {
        return NextResponse.json({ success: false, error: err.message }, { status: 400 });
      }
      throw err;
    }

    // Get updated order
    const updatedResult = await sql`
      SELECT * FROM orders WHERE id = ${order_id}
    `;
    const updatedOrder = getFirstRow(updatedResult);

    const statusLabels: Record<string, string> = {
      'pending': 'قيد الانتظار',
      'confirmed': 'مؤكد',
      'preparing': 'قيد التحضير',
      'ready': 'جاهز',
      'delivered': 'تم التوصيل',
      'cancelled': 'ملغي'
    };

    return NextResponse.json({
      success: true,
      message: status === 'delivered'
        ? `تم تسليم الطلب وتم إنشاء ${salesCreated.length} عملية بيع`
        : `تم تحديث حالة الطلب إلى ${statusLabels[status] || status}`,
      order: updatedOrder,
      sales: salesCreated.length > 0 ? salesCreated : undefined,
      summary: status === 'delivered' ? {
        total_revenue: totalRevenue,
        total_cost: totalCost,
        total_profit: totalProfit,
        sales_count: salesCreated.length
      } : undefined
    });

  } catch (error: any) {
    console.error('Order status error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}