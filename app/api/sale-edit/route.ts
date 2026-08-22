// app/api/sale-edit/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';
import { rateLimit } from '../../../lib/rate-limit';
import { withTransaction, getFirstRow } from '../../../lib/db';

export async function PUT(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;

    const rc = await rateLimit(`sale-edit:${userId}`, 60_000, 20);
    if (!rc.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة، حاول لاحقاً' }, { status: 429 });
    }
    
    if (!storeId) {
      return NextResponse.json({ success: false, error: 'معرف المتجر مطلوب' }, { status: 400 });
    }

    const { sale_id, quantity_sold, selling_price } = await request.json();

    if (!sale_id) {
      return NextResponse.json({ success: false, error: 'معرف البيع مطلوب' }, { status: 400 });
    }
    if (!quantity_sold || quantity_sold <= 0) {
      return NextResponse.json({ success: false, error: 'الكمية يجب أن تكون أكبر من صفر' }, { status: 400 });
    }
    if (!selling_price || selling_price <= 0) {
      return NextResponse.json({ success: false, error: 'سعر البيع يجب أن يكون أكبر من صفر' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const [sale] = await sql`
      SELECT * FROM sales WHERE id = ${sale_id} AND store_id = ${storeId}
    `;

    if (!sale) {
      return NextResponse.json({ success: false, error: 'البيع غير موجود' }, { status: 404 });
    }

    // Ownership check
    const isOwner = (
      (sale.employee_id && sale.employee_id === userId) ||
      (sale.manager_id && sale.manager_id === userId) ||
      (!sale.employee_id && !sale.manager_id && userType === 'manager')
    );

    if (!isOwner) {
      return NextResponse.json({ 
        success: false, 
        error: 'يمكنك تعديل مبيعاتك فقط' 
      }, { status: 403 });
    }

    const oldQuantity = sale.quantity_sold;
    const newQuantity = parseInt(quantity_sold);
    const newPrice = parseFloat(selling_price);
    const quantityDiff = oldQuantity - newQuantity;
    const employeeId = userType === 'employee' ? userId : null;

    // ✅ FIX: the sale update, stock batch adjustment, and stock movement
    // insert are now one real transaction (previously three+ separate
    // HTTP-driver statements — a failure partway through could update the
    // sale without ever adjusting stock, or vice versa). The stock batch
    // row is also now locked with SELECT ... FOR UPDATE while checking
    // availability, so two concurrent edits against the same batch can't
    // both pass the "enough stock" check and oversell it.
    //
    // Guard failures are signaled by THROWING inside the callback (never by
    // `return`) — withTransaction only rolls back on a thrown error, so an
    // early `return` here would let the earlier sale UPDATE commit while
    // silently skipping the stock adjustment.
    class GuardError extends Error {
      constructor(public kind: 'missing' | 'insufficient', public available?: number) {
        super('__GUARD__');
      }
    }

    let updated: any;

    try {
      await withTransaction(async (tx) => {
        // Update sale
        await tx`
          UPDATE sales 
          SET 
            quantity_sold = ${newQuantity},
            selling_price = ${newPrice}
          WHERE id = ${sale_id}
        `;

        // Adjust stock
        if (quantityDiff > 0) {
          await tx`
            UPDATE stock_batches 
            SET current_quantity = current_quantity + ${quantityDiff}
            WHERE id = ${sale.batch_id}
          `;
        } else if (quantityDiff < 0) {
          const extraNeeded = Math.abs(quantityDiff);

          const batchResult = await tx`
            SELECT current_quantity FROM stock_batches 
            WHERE id = ${sale.batch_id}
            FOR UPDATE
          `;
          const batch = getFirstRow<any>(batchResult);

          if (!batch) {
            throw new GuardError('missing');
          }

          if (batch.current_quantity < extraNeeded) {
            throw new GuardError('insufficient', batch.current_quantity);
          }

          await tx`
            UPDATE stock_batches 
            SET current_quantity = current_quantity - ${extraNeeded}
            WHERE id = ${sale.batch_id}
          `;
        }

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
            reference_id
          ) VALUES (
            ${storeId}, 
            ${sale.product_id}, 
            ${sale.batch_id}, 
            ${employeeId},
            'adjustment', 
            ${quantityDiff}, 
            ${sale.cost_price}, 
            ${newPrice}, 
            'sale_edit', 
            ${sale_id}
          )
        `;

        const updatedResult = await tx`
          SELECT * FROM sales WHERE id = ${sale_id}
        `;
        updated = getFirstRow(updatedResult);
      });
    } catch (err) {
      if (err instanceof GuardError) {
        if (err.kind === 'missing') {
          return NextResponse.json({ success: false, error: 'دفعة المخزون غير موجودة' }, { status: 404 });
        }
        return NextResponse.json({
          success: false,
          error: `المخزون غير كافي. متبقي فقط ${err.available} قطعة`
        }, { status: 400 });
      }
      throw err;
    }

    return NextResponse.json({
      success: true,
      message: 'تم تعديل البيع بنجاح',
      sale: updated
    });

  } catch (error: any) {
    console.error('Sale edit error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}