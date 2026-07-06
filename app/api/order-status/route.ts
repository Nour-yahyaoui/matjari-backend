// app/api/order-status/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';

export async function PUT(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const userType = auth.payload.userType as string;
    const userId = auth.payload.userId as string;
    const storeId = auth.payload.storeId as string;
    const { order_id, status } = await request.json();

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

    // Check plan expiry for non-clients
    if (userType !== 'client') {
      const planCheck = await checkPlanExpiry(sql, storeId);
      if (!planCheck.valid) {
        return NextResponse.json({ 
          success: false, 
          error: planCheck.error, 
          expired: planCheck.expired 
        }, { status: 403 });
      }
    }

    // Get order with items
    const [order] = await sql`
      SELECT o.*, 
             json_agg(oi.*) as items 
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.id = ${order_id}
      GROUP BY o.id
    `;

    if (!order) {
      return NextResponse.json({ 
        success: false, 
        error: 'الطلب غير موجود' 
      }, { status: 404 });
    }

    // ✅ Clients can only cancel if order is still pending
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

    // ✅ Check if price is set before confirming
    if (status === 'confirmed' && !order.is_price_set) {
      return NextResponse.json({ 
        success: false, 
        error: 'يجب تحديد الأسعار قبل تأكيد الطلب' 
      }, { status: 400 });
    }

    // ✅ 🚫 BLOCK DELIVERY IF PRICE IS NOT SET
    if (status === 'delivered' && !order.is_price_set) {
      return NextResponse.json({ 
        success: false, 
        error: '🚫 لا يمكن تسليم الطلب بدون تحديد الأسعار أولاً' 
      }, { status: 400 });
    }

    // ✅ Status transition validation
    const allowedTransitions: Record<string, string[]> = {
      'pending': ['confirmed', 'cancelled'],
      'confirmed': ['preparing', 'cancelled'],
      'preparing': ['ready', 'cancelled'],
      'ready': ['delivered', 'cancelled'],
      'delivered': [],
      'cancelled': []
    };

    // Check if transition is allowed
    if (!allowedTransitions[order.status]?.includes(status)) {
      return NextResponse.json({ 
        success: false, 
        error: `لا يمكن تغيير الحالة من ${order.status} إلى ${status}` 
      }, { status: 400 });
    }

    // ============================================
    // 🚚 WHEN DELIVERED: Create sales and deduct inventory
    // ============================================
    let salesCreated: string[] = [];
    let totalRevenue = 0;
    let totalCost = 0;
    let totalProfit = 0;

    if (status === 'delivered') {
      // ✅ Get order items
      const items = await sql`
        SELECT * FROM order_items WHERE order_id = ${order_id}
      `;

      if (items.length === 0) {
        return NextResponse.json({ 
          success: false, 
          error: 'لا توجد منتجات في الطلب' 
        }, { status: 400 });
      }

      // ✅ Process each item
      for (const item of items) {
        // Skip if no product_id (flat orders)
        if (!item.product_id) {
          console.log(`⚠️ Skipping item ${item.id} - no product_id`);
          continue;
        }

        // ✅ Get available batches (FIFO)
        const batches = await sql`
          SELECT id, cost_price, current_quantity 
          FROM stock_batches 
          WHERE product_id = ${item.product_id} 
            AND store_id = ${order.store_id} 
            AND status = 'active' 
            AND current_quantity > 0 
          ORDER BY date_received ASC
        `;

        if (batches.length === 0) {
          return NextResponse.json({ 
            success: false, 
            error: `لا يوجد مخزون كافي للمنتج: ${item.product_name}` 
          }, { status: 400 });
        }

        // ✅ Check total stock
        let totalStock = 0;
        for (const batch of batches) {
          totalStock += batch.current_quantity;
        }

        if (totalStock < item.quantity) {
          return NextResponse.json({ 
            success: false, 
            error: `المخزون غير كافي للمنتج: ${item.product_name}. المتاح: ${totalStock}, المطلوب: ${item.quantity}` 
          }, { status: 400 });
        }

        // ✅ Deduct from batches (FIFO)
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

          // ✅ Create sale record
          const [sale] = await sql`
            INSERT INTO sales (
              store_id,
              product_id,
              batch_id,
              employee_id,
              manager_id,
              client_id,
              quantity_sold,
              selling_price,
              cost_price,
              sale_type,
              payment_status,
              order_id
            ) VALUES (
              ${order.store_id},
              ${item.product_id},
              ${batch.id},
              ${order.employee_id || null},
              ${order.manager_id || null},
              ${order.client_id || null},
              ${take},
              ${unitPrice},
              ${costPrice},
              'order',
              'paid',
              ${order_id}
            )
            RETURNING id
          `;

          salesCreated.push(sale.id);

          // ✅ Update stock batch
          await sql`
            UPDATE stock_batches 
            SET current_quantity = current_quantity - ${take} 
            WHERE id = ${batch.id}
          `;

          // ✅ Mark batch as empty if needed
          await sql`
            UPDATE stock_batches 
            SET status = 'empty' 
            WHERE id = ${batch.id} AND current_quantity <= 0
          `;

          // ✅ Log stock movement
          await sql`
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
              ${order.store_id},
              ${item.product_id},
              ${batch.id},
              ${order.employee_id || null},
              'sale',
              ${-take},
              ${costPrice},
              ${unitPrice},
              'order',
              ${order_id},
              ${`تم بيع ${take} قطعة من الطلب #${order_id.slice(-6)}`}
            )
          `;
        }
      }

      // ✅ Update order payment status
      await sql`
        UPDATE orders 
        SET 
          payment_status = 'paid',
          total_amount = ${totalRevenue},
          profit = ${totalProfit},
          updated_at = NOW()
        WHERE id = ${order_id}
      `;

      console.log(`✅ Order ${order_id} delivered: ${salesCreated.length} sales created, ${totalRevenue} TND revenue, ${totalProfit} TND profit`);
    }

    // ✅ Update order status
    await sql`
      UPDATE orders 
      SET 
        status = ${status}, 
        updated_at = NOW() 
      WHERE id = ${order_id}
    `;

    // ✅ Log status change
    await sql`
      INSERT INTO order_status_history (
        order_id,
        status,
        changed_by,
        notes
      ) VALUES (
        ${order_id},
        ${status},
        ${userId},
        ${status === 'delivered' ? `تم تسليم الطلب وتم إنشاء ${salesCreated.length} عملية بيع` : null}
      )
    `;

    // ✅ Get updated order
    const [updatedOrder] = await sql`
      SELECT * FROM orders WHERE id = ${order_id}
    `;

    // ✅ Get created sales
    let sales: any[] = [];
    if (salesCreated.length > 0) {
      sales = await sql`
        SELECT * FROM sales WHERE id = ANY(${salesCreated})
      `;
    }

    // ✅ Status labels for response
    const statusLabels: Record<string, string> = {
      'pending': 'قيد الانتظار',
      'confirmed': 'مؤكد',
      'preparing': 'قيد التحضير',
      'ready': 'جاهز',
      'delivered': 'تم التوصيل',
      'cancelled': 'ملغي'
    };

    // ✅ Send response
    return NextResponse.json({
      success: true,
      message: status === 'delivered' 
        ? `تم تسليم الطلب وتم إنشاء ${salesCreated.length} عملية بيع`
        : `تم تحديث حالة الطلب إلى ${statusLabels[status] || status}`,
      order: updatedOrder,
      sales: sales.length > 0 ? sales : undefined,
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