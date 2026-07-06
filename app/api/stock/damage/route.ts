// app/api/stock/damage/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    const { product_id, batch_id, quantity, reason, notes } = await request.json();

    if (!product_id || !quantity || !reason) {
      return NextResponse.json({ 
        success: false, 
        error: 'المنتج والكمية والسبب مطلوبان' 
      }, { status: 400 });
    }

    const validReasons = ['damaged', 'stolen', 'lost', 'expired', 'other'];
    if (!validReasons.includes(reason)) {
      return NextResponse.json({ 
        success: false, 
        error: 'سبب غير صالح' 
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Get batch
    let batch;
    if (batch_id) {
      [batch] = await sql`
        SELECT * FROM stock_batches 
        WHERE id = ${batch_id} AND store_id = ${storeId} AND product_id = ${product_id}
      `;
    } else {
      // Get oldest active batch
      [batch] = await sql`
        SELECT * FROM stock_batches 
        WHERE product_id = ${product_id} 
          AND store_id = ${storeId} 
          AND status = 'active' 
          AND current_quantity > 0 
        ORDER BY date_received ASC LIMIT 1
      `;
    }

    if (!batch) {
      return NextResponse.json({ 
        success: false, 
        error: 'لا يوجد مخزون متاح' 
      }, { status: 400 });
    }

    if (batch.current_quantity < quantity) {
      return NextResponse.json({ 
        success: false, 
        error: 'المخزون غير كافي' 
      }, { status: 400 });
    }

    // ✅ Deduct from batch
    await sql`
      UPDATE stock_batches 
      SET current_quantity = current_quantity - ${quantity} 
      WHERE id = ${batch.id}
    `;

    await sql`
      UPDATE stock_batches 
      SET status = 'empty' 
      WHERE id = ${batch.id} AND current_quantity <= 0
    `;

    // ✅ FIX: Only set reported_by for employees, NULL for managers
    let reportedBy = null;
    if (userType === 'employee') {
      // Check if the employee exists
      const [employee] = await sql`
        SELECT id FROM employees WHERE id = ${userId} AND store_id = ${storeId}
      `;
      if (employee) {
        reportedBy = userId;
      }
    }
    // For managers, reported_by remains NULL

    // ✅ Record loss with corrected reported_by
    await sql`
      INSERT INTO losses (
        store_id, 
        product_id, 
        batch_id, 
        quantity, 
        cost_price, 
        reason, 
        reported_by, 
        notes
      ) VALUES (
        ${storeId}, 
        ${product_id}, 
        ${batch.id}, 
        ${quantity}, 
        ${batch.cost_price}, 
        ${reason}, 
        ${reportedBy}, 
        ${notes || null}
      )
    `;

    // ✅ Log movement
    await sql`
      INSERT INTO stock_movements (
        store_id, 
        product_id, 
        batch_id, 
        employee_id, 
        movement_type, 
        quantity_change, 
        cost_price, 
        reference_type,
        notes
      ) VALUES (
        ${storeId}, 
        ${product_id}, 
        ${batch.id}, 
        ${userType === 'employee' ? userId : null}, 
        'loss', 
        ${-quantity}, 
        ${batch.cost_price}, 
        'loss',
        ${`تسجيل عطل بواسطة ${userType === 'employee' ? 'موظف' : 'مدير'}`}
      )
    `;

    return NextResponse.json({ 
      success: true, 
      message: 'تم تسجيل العطل', 
      loss: { 
        product_id, 
        quantity, 
        cost_price: batch.cost_price, 
        reason,
        reported_by: reportedBy
      } 
    }, { status: 201 });

  } catch (error: any) {
    console.error('Damage error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}