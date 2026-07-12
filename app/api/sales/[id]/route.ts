// app/api/sales/[id]/route.ts - Edit & Delete Sale
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { withTransaction, getFirstRow } from '@/lib/db'; // ✅ Use helpers

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    const saleId = params.id;
    const { quantity_sold, selling_price } = await request.json();

    if (!quantity_sold && !selling_price) {
      return NextResponse.json({ success: false, error: 'الكمية أو السعر مطلوب' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ FIXED: Use getFirstRow() helper
    const saleResult = await sql`SELECT * FROM sales WHERE id = ${saleId} AND store_id = ${storeId}`;
    const sale = getFirstRow(saleResult);
    
    if (!sale) return NextResponse.json({ success: false, error: 'البيع غير موجود' }, { status: 404 });

    // Employees can only edit their own sales, managers can edit any
    if (userType === 'employee' && sale.employee_id !== userId) {
      return NextResponse.json({ success: false, error: 'يمكنك تعديل مبيعاتك فقط' }, { status: 403 });
    }

    // Only allow editing sales from today
    const saleDate = new Date(sale.sold_at).toDateString();
    const today = new Date().toDateString();
    if (saleDate !== today) {
      return NextResponse.json({ success: false, error: 'يمكن تعديل مبيعات اليوم فقط' }, { status: 400 });
    }

    const newQuantity = quantity_sold || sale.quantity_sold;
    const newPrice = selling_price || sale.selling_price;

    if (newQuantity <= 0 || newPrice <= 0) {
      return NextResponse.json({ success: false, error: 'قيم غير صالحة' }, { status: 400 });
    }

    // ✅ FIXED: Use transaction for stock adjustment
    await withTransaction(async (tx) => {
      // Update the sale
      await tx`UPDATE sales SET quantity_sold = ${newQuantity}, selling_price = ${newPrice} WHERE id = ${saleId}`;

      // Adjust stock - return old quantity, deduct new quantity
      const quantityDiff = sale.quantity_sold - newQuantity;
      if (quantityDiff > 0) {
        // Return items to stock
        await tx`UPDATE stock_batches SET current_quantity = current_quantity + ${quantityDiff}, status = 'active' WHERE id = ${sale.batch_id}`;
      } else if (quantityDiff < 0) {
        // Deduct more from stock
        const extraNeeded = Math.abs(quantityDiff);
        // ✅ FIXED: Use getFirstRow()
        const batchResult = await tx`SELECT current_quantity FROM stock_batches WHERE id = ${sale.batch_id}`;
        const batch = getFirstRow(batchResult);
        
        if (!batch) {
          throw new Error('دفعة المخزون غير موجودة');
        }
        if (batch.current_quantity < extraNeeded) {
          throw new Error('المخزون غير كافي للكمية الجديدة');
        }
        await tx`UPDATE stock_batches SET current_quantity = current_quantity - ${extraNeeded} WHERE id = ${sale.batch_id}`;
      }

      // Log the edit
      await tx`
        INSERT INTO stock_movements (store_id, product_id, batch_id, employee_id, movement_type, quantity_change, cost_price, selling_price, reference_type, reference_id)
        VALUES (${storeId}, ${sale.product_id}, ${sale.batch_id}, ${userId}, 'adjustment', ${quantityDiff}, ${sale.cost_price}, ${newPrice}, 'sale_edit', ${saleId})
      `;
    });

    // ✅ FIXED: Use getFirstRow()
    const updatedResult = await sql`SELECT * FROM sales WHERE id = ${saleId}`;
    const updated = getFirstRow(updatedResult);

    return NextResponse.json({ success: true, message: 'تم تعديل البيع', sale: updated });
  } catch (error: any) {
    if (error.message === 'المخزون غير كافي للكمية الجديدة') {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if (error.message === 'دفعة المخزون غير موجودة') {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    console.error('Sale edit error:', error.message);
    return NextResponse.json({ success: false, error: error.message || 'حدث خطأ في الخادم' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    const saleId = params.id;

    const sql = neon(process.env.DATABASE_URL!);
    
    // ✅ FIXED: Use getFirstRow()
    const saleResult = await sql`SELECT * FROM sales WHERE id = ${saleId} AND store_id = ${storeId}`;
    const sale = getFirstRow(saleResult);
    
    if (!sale) return NextResponse.json({ success: false, error: 'البيع غير موجود' }, { status: 404 });

    // Only allow deleting today's sales
    const saleDate = new Date(sale.sold_at).toDateString();
    const today = new Date().toDateString();
    if (saleDate !== today) {
      return NextResponse.json({ success: false, error: 'يمكن حذف مبيعات اليوم فقط' }, { status: 400 });
    }

    // ✅ FIXED: Use transaction
    await withTransaction(async (tx) => {
      // Return items to stock
      await tx`UPDATE stock_batches SET current_quantity = current_quantity + ${sale.quantity_sold}, status = 'active' WHERE id = ${sale.batch_id}`;

      // Log the deletion
      await tx`
        INSERT INTO stock_movements (store_id, product_id, batch_id, employee_id, movement_type, quantity_change, cost_price, selling_price, reference_type, reference_id)
        VALUES (${storeId}, ${sale.product_id}, ${sale.batch_id}, ${userId}, 'return', ${sale.quantity_sold}, ${sale.cost_price}, ${sale.selling_price}, 'sale_delete', ${saleId})
      `;

      // Delete the sale
      await tx`DELETE FROM sales WHERE id = ${saleId}`;
    });

    return NextResponse.json({ success: true, message: 'تم حذف البيع وإرجاع المخزون' });
  } catch (error: any) {
    console.error('Sale delete error:', error.message);
    return NextResponse.json({ success: false, error: error.message || 'حدث خطأ في الخادم' }, { status: 500 });
  }
}