// app/api/orders/[id]/price/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../../lib/auth';
import { withTransaction, getFirstRow, getRows } from '../../../../../lib/db';

export async function GET(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const params = await context.params;
    const orderId = params.id;
    
    if (!orderId) {
      return NextResponse.json({ 
        success: false, 
        error: 'معرف الطلب مطلوب' 
      }, { status: 400 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ 
        success: false, 
        error: auth.error 
      }, { status: auth.status || 401 });
    }

    const storeId = auth.payload?.storeId as string;
    const userType = auth.payload?.userType as string;
    const userId = auth.payload?.userId as string;

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry (skip for clients)
    if (userType !== 'client') {
      const planCheck = await checkPlanExpiry(sql, storeId);
      if (!planCheck.valid) {
        return NextResponse.json({
          success: false,
          error: planCheck.error || 'انتهى الاشتراك',
          expired: planCheck.expired || false
        }, { status: 403 });
      }
    }

    // Get the order
    const [order] = await sql`
      SELECT 
        o.id, 
        o.status, 
        o.total_amount, 
        o.delivery_fee,
        o.is_price_set,
        o.price_set_at,
        o.order_type,
        o.customer_name,
        o.customer_phone,
        o.store_id,
        o.client_id
      FROM orders o
      WHERE o.id = ${orderId}
    `;

    if (!order) {
      return NextResponse.json({ 
        success: false, 
        error: 'الطلب غير موجود' 
      }, { status: 404 });
    }

    // Check access
    let hasAccess = false;
    if (userType === 'client' && order.client_id === userId) {
      hasAccess = true;
    }
    if (userType !== 'client' && order.store_id === storeId) {
      hasAccess = true;
    }

    if (!hasAccess) {
      return NextResponse.json({ 
        success: false, 
        error: 'غير مصرح' 
      }, { status: 403 });
    }

    // Get order items
    const items = await sql`
      SELECT 
        id, 
        product_id,
        product_name, 
        quantity, 
        unit_price,
        total_price,
        is_price_manually_set,
        cost_price
      FROM order_items 
      WHERE order_id = ${orderId}
    `;

    return NextResponse.json({
      success: true,
      order: {
        ...order,
        items
      }
    });

  } catch (error: any) {
    console.error('❌ Get order price error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}

// ============================================
// SET ORDER PRICE (PUT)
// ============================================
export async function PUT(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const params = await context.params;
    const orderId = params.id;
    
    if (!orderId) {
      return NextResponse.json({ 
        success: false, 
        error: 'معرف الطلب مطلوب' 
      }, { status: 400 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ 
        success: false, 
        error: auth.error 
      }, { status: auth.status || 401 });
    }

    const storeId = auth.payload?.storeId as string;
    const userId = auth.payload?.userId as string;
    const userType = auth.payload?.userType as string;

    // Only manager or employee can set prices
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ 
        success: false, 
        error: 'غير مصرح - فقط المدير أو الموظف يمكنه تحديد الأسعار' 
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error || 'انتهى الاشتراك',
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Get the order
    const [order] = await sql`
      SELECT * FROM orders 
      WHERE id = ${orderId} AND store_id = ${storeId}
    `;

    if (!order) {
      return NextResponse.json({ 
        success: false, 
        error: 'الطلب غير موجود' 
      }, { status: 404 });
    }

    // Can only set price if order is pending
    if (order.status !== 'pending') {
      return NextResponse.json({ 
        success: false, 
        error: `لا يمكن تعديل السعر - حالة الطلب حالياً: ${order.status}` 
      }, { status: 400 });
    }

    const { items, delivery_fee } = await request.json();

    if (!items || items.length === 0) {
      return NextResponse.json({ 
        success: false, 
        error: 'المنتجات مطلوبة' 
      }, { status: 400 });
    }

    let totalAmount = 0;

    // ✅ FIX: setting every item's price and updating the order's total are
    // now atomic — previously a failure partway through the items loop
    // could leave some items priced and others not, with the order's
    // total_amount never reflecting the partial state.
    class PriceItemError extends Error {
      constructor(message: string) {
        super(message);
      }
    }

    let updatedOrder: any;
    let updatedItems: any;

    try {
      await withTransaction(async (tx) => {
        // ✅ Update each order item with price
        for (const item of items) {
          if (!item.id || !item.unit_price || item.unit_price <= 0) {
            throw new PriceItemError('السعر غير صحيح للمنتج');
          }

          // Get the order item to get quantity
          const orderItemResult = await tx`
            SELECT quantity FROM order_items 
            WHERE id = ${item.id} AND order_id = ${orderId}
          `;
          const orderItem = getFirstRow<any>(orderItemResult);

          if (!orderItem) {
            throw new PriceItemError(`منتج غير موجود في الطلب: ${item.id}`);
          }

          // Calculate total for the response
          const totalPrice = orderItem.quantity * item.unit_price;
          totalAmount += totalPrice;

          await tx`
            UPDATE order_items 
            SET 
              unit_price = ${item.unit_price},
              is_price_manually_set = true
            WHERE id = ${item.id} AND order_id = ${orderId}
          `;
        }

        // Add delivery fee
        const deliveryFee = parseFloat(delivery_fee) || 0;
        totalAmount += deliveryFee;

        // ✅ FIXED: DO NOT update status to 'confirmed' here
        // The confirm route handles status changes separately
        await tx`
          UPDATE orders 
          SET 
            total_amount = ${totalAmount},
            delivery_fee = ${deliveryFee},
            is_price_set = true,
            price_set_by = ${userId},
            price_set_at = NOW(),
            updated_at = NOW()
          WHERE id = ${orderId} AND store_id = ${storeId}
        `;

        // Get updated order
        const updatedOrderResult = await tx`
          SELECT * FROM orders WHERE id = ${orderId}
        `;
        updatedOrder = getFirstRow(updatedOrderResult);

        // Get updated items
        const updatedItemsResult = await tx`
          SELECT * FROM order_items WHERE order_id = ${orderId}
        `;
        updatedItems = getRows(updatedItemsResult);
      });
    } catch (err) {
      if (err instanceof PriceItemError) {
        return NextResponse.json({ success: false, error: err.message }, { status: 400 });
      }
      throw err;
    }

    return NextResponse.json({
      success: true,
      message: 'تم تحديد الأسعار بنجاح. قم بتأكيد الطلب الآن.',
      order: updatedOrder,
      items: updatedItems
    });

  } catch (error: any) {
    console.error('❌ Set order price error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}