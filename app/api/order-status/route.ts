// app/api/order-status/route.ts
// ✅ COMPLETE - Working with all status transitions

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';
import { getRows, getFirstRow } from '../../../lib/db';

export async function PUT(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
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

    // Handle delivery - create sales and deduct stock
    if (status === 'delivered') {
      try {
        const itemsResult = await sql`
          SELECT * FROM order_items WHERE order_id = ${order_id}
        `;
        const items = getRows(itemsResult);

        if (items.length === 0) {
          return NextResponse.json({
            success: false,
            error: 'لا توجد منتجات في الطلب'
          }, { status: 400 });
        }

        for (const item of items) {
          if (!item.product_id) continue;

          const batchesResult = await sql`
            SELECT id, cost_price, current_quantity
            FROM stock_batches
            WHERE product_id = ${item.product_id}
              AND store_id = ${storeId}
              AND status = 'active'
              AND current_quantity > 0
            ORDER BY date_received ASC
          `;
          const batches = getRows(batchesResult);

          if (batches.length === 0) {
            return NextResponse.json({
              success: false,
              error: `لا يوجد مخزون كافي للمنتج: ${item.product_name}`
            }, { status: 400 });
          }

          let totalStock = 0;
          for (const batch of batches) {
            totalStock += batch.current_quantity;
          }

          if (totalStock < item.quantity) {
            return NextResponse.json({
              success: false,
              error: `المخزون غير كافي للمنتج: ${item.product_name}`
            }, { status: 400 });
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
            const saleResult = await sql`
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
            const sale = getFirstRow(saleResult);
            if (sale) salesCreated.push(sale.id);

            // Update stock - NO updated_at
            await sql`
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
            await sql`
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
        await sql`
          UPDATE orders
          SET
            payment_status = 'paid',
            total_amount = ${totalRevenue},
            profit = ${totalProfit},
            updated_at = NOW()
          WHERE id = ${order_id}
        `;

      } catch (deliveryError: any) {
        console.error('Delivery processing error:', deliveryError.message);
        return NextResponse.json({
          success: false,
          error: deliveryError.message || 'حدث خطأ في معالجة التسليم'
        }, { status: 500 });
      }
    }

    // Update order status
    await sql`
      UPDATE orders
      SET
        status = ${status},
        updated_at = NOW()
      WHERE id = ${order_id}
    `;

    // Log status change
    await sql`
      INSERT INTO order_status_history (
        order_id, store_id, status, changed_by, notes
      ) VALUES (
        ${order_id}, ${storeId}, ${status}, ${userId},
        ${status === 'delivered' ? `تم تسليم الطلب وتم إنشاء ${salesCreated.length} عملية بيع` : null}
      )
    `;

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
      error: error.message || 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}