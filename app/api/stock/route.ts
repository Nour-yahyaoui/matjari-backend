// app/api/stock/route.ts
// ✅ COMPLETE: Stock management with increased rate limits

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getCount, getFirstRow, withTransaction } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMA
// ============================================

const AddStockSchema = z.object({
  product_id: z.string().uuid('معرف المنتج غير صحيح'),
  cost_price: z.number().positive('سعر الشراء مطلوب'),
  quantity: z.number().int().positive('الكمية مطلوبة'),
  supplier: z.string().optional(),
  invoice_ref: z.string().optional(),
});

// ============================================
// GET STOCK BATCHES - RATE LIMIT: 300/min
// ============================================

export async function GET(request: NextRequest) {
  try {
    // ✅ Increased rate limit for stock - 300 requests per minute
    const rateCheck = await rateLimit(`api:stock:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 300);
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

    const { storeId } = auth.payload;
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
    const productId = searchParams.get('product_id');
    const limit = Math.min(parseInt(searchParams.get('limit') || '100'), 200);
    const offset = parseInt(searchParams.get('offset') || '0');

    let query = sql`
      SELECT 
        sb.*, 
        p.name as product_name,
        p.category as product_category
      FROM stock_batches sb 
      JOIN products p ON sb.product_id = p.id 
      WHERE sb.store_id = ${storeId} 
        AND sb.status = 'active' 
        AND sb.current_quantity > 0 
    `;

    if (productId) {
      query = sql`${query} AND sb.product_id = ${productId}`;
    }

    query = sql`${query} ORDER BY sb.date_received DESC LIMIT ${limit} OFFSET ${offset}`;
    const batchesResult = await query;
    const batches = getRows(batchesResult);

    const countResult = await sql`
      SELECT COUNT(*) as total FROM stock_batches
      WHERE store_id = ${storeId} AND status = 'active' AND current_quantity > 0
      ${productId ? sql`AND product_id = ${productId}` : sql``}
    `;
    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: batches.length,
      total,
      batches
    });

  } catch (error: any) {
    return handleError(error, 'stock.get');
  }
}

// ============================================
// ADD STOCK (POST) - Audited - RATE LIMIT: 60/min
// ============================================

export async function POST(request: NextRequest) {
  try {
    // ✅ Increased rate limit for stock add - 60 per minute
    const rateCheck = await rateLimit(`api:stock:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 60);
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

    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير أو الموظف فقط'
      }, { status: 403 });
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

    const body = await request.json();
    const result = AddStockSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { product_id, cost_price, quantity, supplier, invoice_ref } = result.data;

    // Check product exists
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

    // ✅ FIX: stock batch insert + stock movement log are now atomic —
    // previously a failure after creating the batch but before logging the
    // movement left stock added with no audit trail of where it came from.
    let batch: any;
    await withTransaction(async (tx) => {
      const batchResult = await tx`
        INSERT INTO stock_batches (
          store_id,
          product_id,
          cost_price,
          initial_quantity,
          current_quantity,
          status,
          supplier,
          invoice_ref,
          received_by
        ) VALUES (
          ${storeId},
          ${product_id},
          ${cost_price},
          ${quantity},
          ${quantity},
          'active',
          ${supplier || null},
          ${invoice_ref || null},
          ${userType === 'employee' ? userId : null}
        )
        RETURNING id, cost_price, initial_quantity, current_quantity
      `;
      batch = getFirstRow(batchResult);

      if (!batch) {
        throw new Error('فشل في إضافة المخزون');
      }

      // Log stock movement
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
          reference_id,
          notes
        ) VALUES (
          ${storeId},
          ${product_id},
          ${batch.id},
          ${userType === 'employee' ? userId : null},
          'restock',
          ${quantity},
          ${cost_price},
          'stock_batch',
          ${batch.id},
          ${`إضافة مخزون - ${quantity} قطعة من ${product.name}`}
        )
      `;
    });

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.STOCK_ADD, 'stock', batch.id, {
      product_id,
      product_name: product.name,
      quantity,
      cost_price,
      supplier
    });

    // Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تمت إضافة المخزون بنجاح',
      batch: {
        id: batch.id,
        product_id,
        product_name: product.name,
        cost_price: batch.cost_price,
        initial_quantity: batch.initial_quantity,
        current_quantity: batch.current_quantity,
        supplier,
        invoice_ref
      }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'stock.post');
  }
}