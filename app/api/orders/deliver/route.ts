// app/api/orders/deliver/route.ts
// ✅ COMPLETE FIXED - Order delivery with stock check and sale creation

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getFirstRow, withTransaction } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { sendOrderStatusNotification } from '@/lib/notifications';
import { rateLimit } from '@/lib/rate-limit';

// ============================================
// DELIVER ORDER
// ============================================

export async function POST(request: NextRequest) {
  try {
    // 1. Verify authentication
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const rc = await rateLimit(`orders-deliver:${userId}`, 60_000, 20);
    if (!rc.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة، حاول لاحقاً' }, { status: 429 });
    }

    // 2. Check plan expiry
    if (userType !== 'client') {
      const planCheck = await checkPlanExpiry(sql, storeId);
      if (!planCheck.valid) {
        return NextResponse.json({
          success: false,
          error: planCheck.error,
          expired: planCheck.expired || false,
        }, { status: 403 });
      }
    }

    // 3. Get order ID from request
    const { order_id } = await request.json();
    if (!order_id) {
      return NextResponse.json({
        success: false,
        error: 'معرف الطلب مطلوب',
      }, { status: 400 });
    }

    // 4. Get order with items - ✅ FIXED: use getRows()
    const orderResult = await sql`
      SELECT 
        o.*,
        COALESCE(
          (SELECT json_agg(oi.*) FROM order_items oi WHERE oi.order_id = o.id),
          '[]'::json
        ) as items
      FROM orders o
      WHERE o.id = ${order_id} 
        AND o.store_id = ${storeId}
        AND o.status = 'ready'
        AND o.is_price_set = true
      GROUP BY o.id
    `;
    
    const orders = getRows(orderResult);
    const order = orders.length > 0 ? orders[0] : null;

    if (!order) {
      return NextResponse.json({
        success: false,
        error: 'الطلب غير موجود أو غير جاهز للتسليم',
      }, { status: 404 });
    }

    // 5. Get items safely - ✅ FIXED: items is already an array
    const items = order.items || [];
    if (items.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'لا توجد منتجات في الطلب',
      }, { status: 400 });
    }

    // 6. Check stock availability
    const stockIssues = [];
    let hasStockIssue = false;

    for (const item of items) {
      if (!item.product_id) continue;

      // ✅ FIXED: Use getRows() for stock check
      const stockResult = await sql`
        SELECT COALESCE(SUM(current_quantity), 0) as total
        FROM stock_batches
        WHERE product_id = ${item.product_id}
          AND store_id = ${storeId}
          AND status = 'active'
          AND current_quantity > 0
      `;
      
      const stockRows = getRows(stockResult);
      const total = stockRows.length > 0 ? parseInt(stockRows[0].total || 0) : 0;
      const requested = parseInt(item.quantity);

      if (total < requested) {
        hasStockIssue = true;
        stockIssues.push({
          product_id: item.product_id,
          product_name: item.product_name,
          requested: requested,
          available: total,
          needs_restock: requested - total,
        });
      }
    }

    if (hasStockIssue) {
      return NextResponse.json({
        success: false,
        error: 'المخزون غير كافي للمنتجات التالية',
        items: stockIssues,
        action: 'restock',
      }, { status: 400 });
    }

    // 7. Process delivery with transaction
    const result = await withTransaction(async (tx) => {
      let totalRevenue = 0;
      let totalCost = 0;
      let totalProfit = 0;
      const salesCreated = [];

      for (const item of items) {
        if (!item.product_id) continue;

        let remaining = parseInt(item.quantity);
        const unitPrice = parseFloat(item.unit_price) || 0;

        // ✅ FIXED: Get batches with getRows()
        const batchesResult = await tx`
          SELECT id, cost_price, current_quantity 
          FROM stock_batches 
          WHERE product_id = ${item.product_id} 
            AND store_id = ${storeId} 
            AND status = 'active' 
            AND current_quantity > 0 
          ORDER BY date_received ASC
        `;
        const batches = getRows(batchesResult);

        for (const batch of batches) {
          if (remaining <= 0) break;

          const take = Math.min(remaining, batch.current_quantity);
          remaining -= take;

          const costPrice = parseFloat(batch.cost_price) || 0;
          const revenue = take * unitPrice;
          const cost = take * costPrice;
          const profit = revenue - cost;

          totalRevenue += revenue;
          totalCost += cost;
          totalProfit += profit;

          // ✅ FIXED: Insert sale and get result with getFirstRow()
          const saleInsertResult = await tx`
            INSERT INTO sales (
              store_id,
              product_id,
              batch_id,
              employee_id,
              client_id,
              quantity_sold,
              selling_price,
              cost_price,
              sale_type,
              payment_status,
              order_id,
              profit
            ) VALUES (
              ${storeId},
              ${item.product_id},
              ${batch.id},
              ${userType === 'employee' ? userId : null},
              ${order.client_id || null},
              ${take},
              ${unitPrice},
              ${costPrice},
              'order',
              'paid',
              ${order_id},
              ${profit}
            )
            RETURNING id
          `;
          const sale = getFirstRow(saleInsertResult);
          if (sale) {
            salesCreated.push(sale.id);
          }

          // Update stock batch
          await tx`
            UPDATE stock_batches 
            SET 
              current_quantity = current_quantity - ${take},
              status = CASE WHEN current_quantity - ${take} <= 0 THEN 'empty' ELSE 'active' END
            WHERE id = ${batch.id}
          `;

          // Create stock movement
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
              ${item.product_id},
              ${batch.id},
              ${userType === 'employee' ? userId : null},
              'sale',
              ${-take},
              ${costPrice},
              ${unitPrice},
              'order',
              ${order_id},
              ${`تم تسليم ${take} قطعة من الطلب #${order_id.slice(-6)}`}
            )
          `;
        }

        if (remaining > 0) {
          throw new Error(`Failed to fulfill quantity for product: ${item.product_name}`);
        }
      }

      // Update order
      await tx`
        UPDATE orders 
        SET 
          status = 'delivered',
          total_amount = ${totalRevenue},
          profit = ${totalProfit},
          payment_status = 'paid',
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
          'delivered',
          ${userId},
          ${`تم تسليم الطلب وتم إنشاء ${salesCreated.length} عملية بيع`}
        )
      `;

      return {
        salesCreated,
        totalRevenue,
        totalCost,
        totalProfit,
      };
    });

    // 8. Send notification
    try {
      await sendOrderStatusNotification(
        storeId,
        order_id,
        'delivered',
        order.customer_name
      );
    } catch (error) {
      // Silent fail - notification not critical
    }

    // 9. Return success response
    return NextResponse.json({
      success: true,
      message: `تم تسليم الطلب وتم إنشاء ${result.salesCreated.length} عملية بيع`,
      summary: {
        total_revenue: result.totalRevenue,
        total_cost: result.totalCost,
        total_profit: result.totalProfit,
        sales_count: result.salesCreated.length,
      },
    });

  } catch (error: any) {
    console.error('Order delivery error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في تسليم الطلب',
    }, { status: 500 });
  }
}