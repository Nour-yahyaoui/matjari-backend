// app/api/sale-edit/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';

export async function PUT(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    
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

    // Update sale
    await sql`
      UPDATE sales 
      SET 
        quantity_sold = ${newQuantity},
        selling_price = ${newPrice}
      WHERE id = ${sale_id}
    `;

    // Adjust stock
    const quantityDiff = oldQuantity - newQuantity;
    
    if (quantityDiff > 0) {
      await sql`
        UPDATE stock_batches 
        SET current_quantity = current_quantity + ${quantityDiff}
        WHERE id = ${sale.batch_id}
      `;
    } else if (quantityDiff < 0) {
      const extraNeeded = Math.abs(quantityDiff);
      
      const [batch] = await sql`
        SELECT current_quantity FROM stock_batches 
        WHERE id = ${sale.batch_id}
      `;
      
      if (!batch) {
        return NextResponse.json({ 
          success: false, 
          error: 'دفعة المخزون غير موجودة' 
        }, { status: 404 });
      }
      
      if (batch.current_quantity < extraNeeded) {
        return NextResponse.json({ 
          success: false, 
          error: `المخزون غير كافي. متبقي فقط ${batch.current_quantity} قطعة` 
        }, { status: 400 });
      }
      
      await sql`
        UPDATE stock_batches 
        SET current_quantity = current_quantity - ${extraNeeded}
        WHERE id = ${sale.batch_id}
      `;
    }

    // ✅ FIX: Only set employee_id if user is actually an employee
    // stock_movements.employee_id references employees(id)
    const employeeId = userType === 'employee' ? userId : null;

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
        reference_id
      ) VALUES (
        ${storeId}, 
        ${sale.product_id}, 
        ${sale.batch_id}, 
        ${employeeId},          -- ✅ NULL for managers
        'adjustment', 
        ${quantityDiff}, 
        ${sale.cost_price}, 
        ${newPrice}, 
        'sale_edit', 
        ${sale_id}
      )
    `;

    const [updated] = await sql`
      SELECT * FROM sales WHERE id = ${sale_id}
    `;

    return NextResponse.json({
      success: true,
      message: 'تم تعديل البيع بنجاح',
      sale: updated
    });

  } catch (error: any) {
    console.error('Sale edit error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}