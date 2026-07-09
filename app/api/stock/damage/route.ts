// app/api/stock/damage/route.ts - COMPLETE FIX with batch handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { withTransaction, getRows, getFirstRow } from '@/lib/db';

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

    // ✅ 1. Get product name first
    const productResult = await sql`
      SELECT id, name FROM products 
      WHERE id = ${product_id} AND store_id = ${storeId} AND is_archived = false
    `;
    const product = getFirstRow(productResult);

    if (!product) {
      return NextResponse.json({
        success: false,
        error: 'المنتج غير موجود'
      }, { status: 404 });
    }

    // ✅ 2. Check if specific batch is requested
    let batches = [];
    
    if (batch_id) {
      // Check specific batch
      const batchResult = await sql`
        SELECT * FROM stock_batches 
        WHERE id = ${batch_id} AND store_id = ${storeId} AND product_id = ${product_id}
      `;
      const batch = getFirstRow(batchResult);
      
      if (!batch) {
        return NextResponse.json({
          success: false,
          error: 'دفعة المخزون غير موجودة'
        }, { status: 404 });
      }
      
      batches = [batch];
    } else {
      // Get ALL active batches for this product (FIFO order)
      const batchesResult = await sql`
        SELECT id, cost_price, current_quantity 
        FROM stock_batches 
        WHERE product_id = ${product_id} 
          AND store_id = ${storeId} 
          AND status = 'active' 
          AND current_quantity > 0 
        ORDER BY date_received ASC
      `;
      batches = getRows(batchesResult);
    }

    if (batches.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'لا يوجد مخزون متاح لهذا المنتج'
      }, { status: 400 });
    }

    // ✅ 3. Calculate total available stock
    let totalAvailable = 0;
    for (const batch of batches) {
      totalAvailable += batch.current_quantity;
    }

    if (totalAvailable < quantity) {
      return NextResponse.json({
        success: false,
        error: `المخزون غير كافي. المتاح: ${totalAvailable}، المطلوب: ${quantity}`
      }, { status: 400 });
    }

    // ✅ 4. Process damage with transaction - deduct from batches (FIFO)
    const result = await withTransaction(async (tx) => {
      let remaining = quantity;
      let totalCost = 0;
      let damagesCreated = [];

      for (const batch of batches) {
        if (remaining <= 0) break;

        const take = Math.min(remaining, batch.current_quantity);
        remaining -= take;

        const costPrice = parseFloat(batch.cost_price) || 0;
        totalCost += take * costPrice;

        // ✅ FIXED: Set reported_by - NULL for managers, employee ID for employees
        let reportedBy = null;
        if (userType === 'employee') {
          const employeeResult = await tx`
            SELECT id FROM employees WHERE id = ${userId} AND store_id = ${storeId}
          `;
          const employee = getFirstRow(employeeResult);
          if (employee) {
            reportedBy = userId;
          }
        }

        // ✅ Insert loss record
        const lossInsert = await tx`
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
            ${take}, 
            ${costPrice}, 
            ${reason}, 
            ${reportedBy}, 
            ${notes || null}
          )
          RETURNING id
        `;
        const loss = getFirstRow(lossInsert);
        if (loss) {
          damagesCreated.push(loss.id);
        }

        // ✅ FIXED: Update stock batch - NO updated_at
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

        // ✅ Create stock movement
        await tx`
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
            ${-take}, 
            ${costPrice}, 
            'loss',
            ${`تسجيل عطل - ${take} قطعة من ${product.name} (${reason})`}
          )
        `;
      }

      return {
        damagesCreated,
        totalQuantity: quantity,
        totalCost: totalCost,
        batchesUsed: damagesCreated.length
      };
    });

    return NextResponse.json({ 
      success: true, 
      message: `تم تسجيل عطل ${quantity} قطعة من ${product.name} بنجاح`,
      loss: { 
        product_id, 
        product_name: product.name,
        quantity, 
        total_cost: result.totalCost,
        reason,
        batches_used: result.batchesUsed
      } 
    }, { status: 201 });

  } catch (error: any) {
    console.error('Damage error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في تسجيل العطل' 
    }, { status: 500 });
  }
}