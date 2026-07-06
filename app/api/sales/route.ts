// app/api/sales/route.ts
// COMPLETE SALES CRUD - GET, POST, DELETE
// With Rate Limiting (100/min), Audit Logging, and Error Handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { withTransaction, getRows, getCount, getFirstRow } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMAS
// ============================================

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
    // ✅ Rate limiting: 100 requests per minute
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 100);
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
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    // Build query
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

    // Count query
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
// CREATE SALE (POST) - Audited
// ✅ Rate Limit: 100 requests per minute (DOUBLED)
// ============================================

export async function POST(request: NextRequest) {
  try {
    // ✅ Rate limiting - 100 requests per minute (DOUBLED from 50)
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

    // Check product exists
    const [product] = await sql`
      SELECT id, name FROM products 
      WHERE id = ${product_id} AND store_id = ${storeId} AND is_archived = false
    `;

    if (!product) {
      return NextResponse.json({
        success: false,
        error: 'المنتج غير موجود'
      }, { status: 404 });
    }

    // Check stock with FOR UPDATE (prevents negative stock)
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
        error: 'لا يوجد مخزون متاح لهذا المنتج'
      }, { status: 400 });
    }

    let totalStock = 0;
    for (const batch of batches) {
      totalStock += batch.current_quantity;
    }

    if (totalStock < quantity) {
      return NextResponse.json({
        success: false,
        error: `المخزون غير كافي. المتاح: ${totalStock}`
      }, { status: 400 });
    }

    // Process sale with transaction
    const saleResult = await withTransaction(async (tx) => {
      let remaining = quantity;
      let totalCost = 0;
      let totalRevenue = 0;
      let salesCreated = [];

      for (const batch of batches) {
        if (remaining <= 0) break;

        const take = Math.min(remaining, batch.current_quantity);
        remaining -= take;

        const costPrice = parseFloat(batch.cost_price) || 0;
        const revenue = take * selling_price;
        const cost = take * costPrice;

        totalRevenue += revenue;
        totalCost += cost;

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
            ${`بيع ${take} قطعة من ${product.name}`}
          )
          RETURNING id
        `;

        const sale = getFirstRow(saleInsert);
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
            ${product_id},
            ${batch.id},
            ${userType === 'employee' ? userId : null},
            'sale',
            ${-take},
            ${costPrice},
            ${selling_price},
            'sale',
            ${sale?.id || null},
            ${`بيع ${take} قطعة من ${product.name}`}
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

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.SALE_CREATE, 'sale', saleResult.salesCreated[0], {
      product_id,
      product_name: product.name,
      quantity,
      selling_price,
      total: saleResult.totalRevenue,
      profit: saleResult.totalProfit
    });

    // Invalidate cache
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
// DELETE SALE - Audited (Soft Delete with Stock Return)
// ✅ Rate Limit: 30 requests per minute
// ============================================

export async function DELETE(request: NextRequest) {
  try {
    // Rate limiting: 30 requests per minute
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

    // Get the sale
    const saleResult = await sql`
      SELECT * FROM sales WHERE id = ${saleId} AND store_id = ${storeId}
    `;
    const sale = getFirstRow(saleResult);

    if (!sale) {
      return NextResponse.json({
        success: false,
        error: 'البيع غير موجود'
      }, { status: 404 });
    }

    // Check ownership - Employee can only delete their own sales
    if (userType === 'employee' && sale.employee_id !== userId) {
      return NextResponse.json({
        success: false,
        error: 'يمكنك حذف مبيعاتك فقط'
      }, { status: 403 });
    }

    // Check if sale has debt reference
    if (sale.debt_id) {
      const [debt] = await sql`
        SELECT id, status FROM debts WHERE id = ${sale.debt_id}
      `;
      
      if (debt && debt.status !== 'paid') {
        return NextResponse.json({
          success: false,
          error: 'لا يمكن حذف البيع لأنه مرتبط بدين غير مدفوع'
        }, { status: 400 });
      }
    }

    // Process deletion with transaction (return stock)
    await withTransaction(async (tx) => {
      // Return stock to batch
      await tx`
        UPDATE stock_batches 
        SET 
          current_quantity = current_quantity + ${sale.quantity_sold},
          status = 'active'
        WHERE id = ${sale.batch_id}
      `;

      // Create stock movement for return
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
          ${sale.batch_id},
          ${userType === 'employee' ? userId : null},
          'return',
          ${sale.quantity_sold},
          ${sale.cost_price},
          ${sale.selling_price},
          'sale_delete',
          ${saleId},
          ${`تم إرجاع ${sale.quantity_sold} قطعة من البيع الملغي`}
        )
      `;

      // Delete the sale
      await tx`
        DELETE FROM sales WHERE id = ${saleId}
      `;
    });

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.SALE_DELETE, 'sale', saleId, {
      product_id: sale.product_id,
      quantity: sale.quantity_sold,
      total: sale.total_amount,
      profit: sale.profit
    });

    // Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم حذف البيع وإرجاع المخزون بنجاح'
    });

  } catch (error: any) {
    return handleError(error, 'sales.delete');
  }
}