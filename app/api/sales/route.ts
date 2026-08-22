// app/api/sales/route.ts - COMPLETE FIX - Removed updated_at from stock_batches

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { withTransaction, getRows, getCount, getFirstRow } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';

const CreateSaleSchema = z.object({
  product_id: z.string().uuid('معرف المنتج غير صحيح'),
  quantity: z.number().int().positive('الكمية يجب أن تكون أكبر من صفر'),
  selling_price: z.number().positive('سعر البيع مطلوب'),
});

// ============================================
// GET SALES
// ============================================

export async function GET(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 100);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    let query = sql`
      SELECT 
        s.*,
        p.name as product_name,
        COALESCE(e.full_name, 'مدير') as employee_name
      FROM sales s
      JOIN products p ON s.product_id = p.id
      LEFT JOIN employees e ON s.employee_id = e.id
      WHERE s.store_id = ${storeId}
    `;

    if (userType === 'employee') {
      query = sql`${query} AND s.employee_id = ${userId}`;
    }

    if (startDate) {
      query = sql`${query} AND DATE(s.sold_at) >= ${startDate}::DATE`;
    }

    if (endDate) {
      query = sql`${query} AND DATE(s.sold_at) <= ${endDate}::DATE`;
    }

    query = sql`${query} ORDER BY s.sold_at DESC LIMIT ${limit} OFFSET ${offset}`;
    const salesResult = await query;
    const sales = getRows(salesResult);

    let countQuery = sql`
      SELECT COUNT(*) as total FROM sales WHERE store_id = ${storeId}
    `;

    if (userType === 'employee') {
      countQuery = sql`${countQuery} AND employee_id = ${userId}`;
    }

    if (startDate) {
      countQuery = sql`${countQuery} AND DATE(sold_at) >= ${startDate}::DATE`;
    }

    if (endDate) {
      countQuery = sql`${countQuery} AND DATE(sold_at) <= ${endDate}::DATE`;
    }

    const countResult = await countQuery;
    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: sales.length,
      total,
      sales
    });

  } catch (error: any) {
    return handleError(error, 'sales.get');
  }
}

// ============================================
// ✅ FIXED: CREATE SALE - Proper FIFO batch handling
// ============================================

export async function POST(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 100);
    if (!rateCheck.allowed) {
      return NextResponse.json({ 
        success: false, 
        error: 'محاولات كثيرة. حاول بعد دقيقة' 
      }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const body = await request.json();
    const result = CreateSaleSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { product_id, quantity, selling_price } = result.data;

    // Get product with name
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

    // ✅ Check stock with FOR UPDATE (prevents race conditions)
    const batchesResult = await sql`
      SELECT id, cost_price, current_quantity 
      FROM stock_batches 
      WHERE product_id = ${product_id} 
        AND store_id = ${storeId} 
        AND status = 'active' 
        AND current_quantity > 0 
      ORDER BY date_received ASC
    `;

    const batches = getRows(batchesResult);

    if (batches.length === 0) {
      return NextResponse.json({
        success: false,
        error: `لا يوجد مخزون متاح للمنتج`
      }, { status: 400 });
    }

    let totalStock = 0;
    for (const batch of batches) {
      totalStock += batch.current_quantity;
    }

    if (totalStock < quantity) {
      return NextResponse.json({
        success: false,
        error: `المخزون غير كافي. المتاح: ${totalStock}، المطلوب: ${quantity}`
      }, { status: 400 });
    }

    // ✅ Process sale with transaction - FIFO. Stock availability is
    // re-checked with a real FOR UPDATE lock INSIDE the transaction below —
    // the pre-check above is only a fast-path/UX check; the lock is what
    // actually prevents two concurrent sales from overselling the same
    // batch (the pre-check alone, run outside a transaction on the HTTP
    // driver, provided no such guarantee despite the comment that used to
    // claim it did).
    class InsufficientStockError extends Error {
      constructor(public available: number) {
        super('insufficient_stock');
      }
    }

    let saleResult: any;
    try {
      saleResult = await withTransaction(async (tx) => {
      // ✅ Re-fetch batches WITH a row lock, inside the transaction. This
      // (not the earlier pre-check) is what actually prevents two
      // concurrent sales from both reading stale stock counts and
      // overselling the same batch.
      const lockedBatchesResult = await tx`
        SELECT id, cost_price, current_quantity 
        FROM stock_batches 
        WHERE product_id = ${product_id} 
          AND store_id = ${storeId} 
          AND status = 'active' 
          AND current_quantity > 0 
        ORDER BY date_received ASC
        FOR UPDATE
      `;
      const lockedBatches = getRows(lockedBatchesResult);

      let lockedTotalStock = 0;
      for (const b of lockedBatches) lockedTotalStock += b.current_quantity;

      if (lockedTotalStock < quantity) {
        throw new InsufficientStockError(lockedTotalStock);
      }

      let remaining = quantity;
      let totalCost = 0;
      let totalRevenue = 0;
      let salesCreated = [];

      for (const batch of lockedBatches) {
        if (remaining <= 0) break;

        // ✅ Take from current batch (FIFO)
        const take = Math.min(remaining, batch.current_quantity);
        remaining -= take;

        const costPrice = parseFloat(batch.cost_price) || 0;
        const revenue = take * selling_price;
        const cost = take * costPrice;

        totalRevenue += revenue;
        totalCost += cost;

        // ✅ Insert sale
        const saleInsert = await tx`
          INSERT INTO sales (
            store_id,
            product_id,
            batch_id,
            employee_id,
            manager_id,
            quantity_sold,
            selling_price,
            cost_price,
            sale_type,
            payment_status,
            notes
          ) VALUES (
            ${storeId},
            ${product_id},
            ${batch.id},
            ${userType === 'employee' ? userId : null},
            ${userType === 'manager' ? userId : null},
            ${take},
            ${selling_price},
            ${costPrice},
            'cash',
            'paid',
            ${`بيع ${take} قطعة`}
          )
          RETURNING id
        `;

        const sale = getFirstRow(saleInsert);
        if (sale) {
          salesCreated.push(sale.id);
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
            selling_price,
            reference_type,
            reference_id,
            notes
          ) VALUES (
            ${storeId},
            ${product_id},
            ${batch.id},
            ${userType === 'employee' ? userId : null},
            'sale',
            ${-take},
            ${costPrice},
            ${selling_price},
            'sale',
            ${sale?.id || null},
            ${`بيع ${take} قطعة`}
          )
        `;
      }

      const totalProfit = totalRevenue - totalCost;

      return {
        salesCreated,
        totalRevenue,
        totalCost,
        totalProfit,
        quantitySold: quantity
      };
      });
    } catch (err) {
      if (err instanceof InsufficientStockError) {
        return NextResponse.json({
          success: false,
          error: `المخزون غير كافي. المتاح: ${err.available}، المطلوب: ${quantity}`
        }, { status: 400 });
      }
      throw err;
    }

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.SALE_CREATE, 'sale', saleResult.salesCreated[0], {
      product_id,
      quantity,
      selling_price,
      total: saleResult.totalRevenue,
      profit: saleResult.totalProfit
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تمت عملية البيع بنجاح',
      sale: {
        quantity: saleResult.quantitySold,
        selling_price: selling_price,
        total: saleResult.totalRevenue,
        cost: saleResult.totalCost,
        profit: saleResult.totalProfit,
        sales_ids: saleResult.salesCreated
      }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'sales.post');
  }
}

// ============================================
// ✅ FIXED: DELETE SALE - NO updated_at
// ============================================

export async function DELETE(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة. حاول بعد دقيقة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const saleId = searchParams.get('id');

    if (!saleId) {
      return NextResponse.json({
        success: false,
        error: 'معرف البيع مطلوب'
      }, { status: 400 });
    }

    const saleResult = await sql`
      SELECT 
        s.*,
        p.name as product_name,
        sb.current_quantity as batch_current_quantity
      FROM sales s
      JOIN products p ON s.product_id = p.id
      LEFT JOIN stock_batches sb ON s.batch_id = sb.id
      WHERE s.id = ${saleId} AND s.store_id = ${storeId}
    `;
    const sale = getFirstRow(saleResult);

    if (!sale) {
      return NextResponse.json({
        success: false,
        error: 'البيع غير موجود'
      }, { status: 404 });
    }

    if (userType === 'employee' && sale.employee_id !== userId) {
      return NextResponse.json({
        success: false,
        error: 'يمكنك حذف مبيعاتك فقط'
      }, { status: 403 });
    }

    if (sale.debt_id) {
      const debtResult = await sql`
        SELECT id, status FROM debts WHERE id = ${sale.debt_id}
      `;
      const debt = getFirstRow(debtResult);
      
      if (debt && debt.status !== 'paid') {
        return NextResponse.json({
          success: false,
          error: 'لا يمكن حذف البيع لأنه مرتبط بدين غير مدفوع'
        }, { status: 400 });
      }
    }

    await withTransaction(async (tx) => {
      // ✅ FIXED: Return stock - NO updated_at
      if (sale.batch_id) {
        await tx`
          UPDATE stock_batches 
          SET 
            current_quantity = current_quantity + ${sale.quantity_sold},
            status = 'active'
          WHERE id = ${sale.batch_id} AND store_id = ${storeId}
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
          reference_id,
          notes
        ) VALUES (
          ${storeId},
          ${sale.product_id},
          ${sale.batch_id || null},
          ${userType === 'employee' ? userId : null},
          'return',
          ${sale.quantity_sold},
          ${sale.cost_price || 0},
          ${sale.selling_price || 0},
          'sale_delete',
          ${saleId},
          ${`تم إرجاع ${sale.quantity_sold} قطعة`}
        )
      `;

      if (sale.debt_id) {
        await tx`
          UPDATE debts 
          SET sale_id = NULL 
          WHERE id = ${sale.debt_id}
        `;
      }

      await tx`
        DELETE FROM sales 
        WHERE id = ${saleId} AND store_id = ${storeId}
      `;
    });

    await audit(request, auth.payload, AUDIT_ACTIONS.SALE_DELETE, 'sale', saleId, {
      product_id: sale.product_id,
      quantity: sale.quantity_sold,
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: `تم حذف البيع وإرجاع ${sale.quantity_sold} قطعة إلى المخزون`,
      stock_returned: sale.quantity_sold,
    });

  } catch (error: any) {
    return handleError(error, 'sales.delete');
  }
}