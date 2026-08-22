// app/api/products/[id]/route.ts
// ✅ FIXED: Properly handle sales deletion before product deletion

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getFirstRow, withTransaction } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';

const UpdateProductSchema = z.object({
  name: z.string().min(2, 'اسم المنتج مطلوب').optional(),
  barcode: z.string().optional(),
  category: z.string().optional(),
  min_stock_alert: z.number().int().min(0).optional(),
  image_url: z.string().url().optional(),
});

// ============================================
// GET SINGLE PRODUCT
// ============================================
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const productResult = await sql`
      SELECT 
        p.id,
        p.name,
        p.barcode,
        p.category,
        p.image_url,
        p.is_archived,
        p.min_stock_alert,
        p.created_at,
        p.updated_at,
        COALESCE(
          (SELECT SUM(sb.current_quantity) 
           FROM stock_batches sb 
           WHERE sb.product_id = p.id AND sb.status = 'active'), 
          0
        ) as current_stock,
        (SELECT sb.cost_price 
         FROM stock_batches sb 
         WHERE sb.product_id = p.id AND sb.status = 'active' 
         ORDER BY sb.date_received DESC LIMIT 1) as latest_cost_price
      FROM products p
      WHERE p.id = ${productId} AND p.store_id = ${storeId} AND p.is_archived = false
    `;

    const product = getFirstRow(productResult);

    if (!product) {
      return NextResponse.json({ success: false, error: 'المنتج غير موجود' }, { status: 404 });
    }

    const batchesResult = await sql`
      SELECT 
        id,
        cost_price,
        initial_quantity,
        current_quantity,
        status,
        date_received,
        supplier,
        invoice_ref
      FROM stock_batches
      WHERE product_id = ${productId} AND store_id = ${storeId}
      ORDER BY date_received DESC
    `;

    const batches = getRows(batchesResult);

    return NextResponse.json({
      success: true,
      product,
      batches,
    });
  } catch (error: any) {
    return handleError(error, 'product.get');
  }
}

// ============================================
// UPDATE PRODUCT
// ============================================
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId, userType } = auth.payload;

    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير أو الموظف فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false,
      }, { status: 403 });
    }

    const existingResult = await sql`
      SELECT id, name FROM products WHERE id = ${productId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({ success: false, error: 'المنتج غير موجود' }, { status: 404 });
    }

    const body = await request.json();
    const result = UpdateProductSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message,
      }, { status: 400 });
    }

    const { name, barcode, category, min_stock_alert, image_url } = result.data;

    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(name);
    }
    if (barcode !== undefined) {
      updates.push(`barcode = $${paramIndex++}`);
      values.push(barcode);
    }
    if (category !== undefined) {
      updates.push(`category = $${paramIndex++}`);
      values.push(category);
    }
    if (min_stock_alert !== undefined) {
      updates.push(`min_stock_alert = $${paramIndex++}`);
      values.push(min_stock_alert);
    }
    if (image_url !== undefined) {
      updates.push(`image_url = $${paramIndex++}`);
      values.push(image_url);
    }

    if (updates.length === 0) {
      return NextResponse.json({ success: false, error: 'لا توجد بيانات للتحديث' }, { status: 400 });
    }

    updates.push(`updated_at = NOW()`);

    const query = `
      UPDATE products 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex} AND store_id = $${paramIndex + 1}
      RETURNING id, name, barcode, category, image_url, min_stock_alert, updated_at
    `;

    values.push(productId, storeId);

    const updatedResult = await sql.query(query, values);
    const updated = getFirstRow(updatedResult);

    await audit(request, auth.payload, AUDIT_ACTIONS.PRODUCT_UPDATE, 'product', productId, {
      changes: result.data,
    });

    await invalidate.product(productId);
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث المنتج بنجاح',
      product: updated,
    });
  } catch (error: any) {
    return handleError(error, 'product.put');
  }
}

// ============================================
// ✅ FIXED: DELETE PRODUCT - Handles sales constraint
// ============================================
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId, userType, userId } = auth.payload;

    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير أو الموظف فقط',
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false,
      }, { status: 403 });
    }

    // Check product exists
    const existingResult = await sql`
      SELECT id, name FROM products WHERE id = ${productId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({ success: false, error: 'المنتج غير موجود' }, { status: 404 });
    }

    // ✅ FIX: previously used sql`BEGIN`/COMMIT/ROLLBACK against the HTTP
    // driver, which opens a new connection per statement — none of this
    // cascade delete was actually atomic; a failure partway through (e.g.
    // after deleting sales but before deleting the product) left orphaned
    // partial state with no real rollback. Now uses a real pooled
    // transaction via withTransaction().
    await withTransaction(async (tx) => {
      // 1. Get all stock batches for this product
      const batchesResult = await tx`
        SELECT id FROM stock_batches 
        WHERE product_id = ${productId} AND store_id = ${storeId}
      `;
      const batches = getRows(batchesResult);
      const batchIds = batches.map((b: any) => b.id);

      if (batchIds.length > 0) {
        // 2. ✅ DELETE sales that reference these batches first
        //    (Since sales.batch_id has NOT NULL constraint)
        await tx`
          DELETE FROM sales 
          WHERE batch_id = ANY(${batchIds})
        `;

        // 3. Delete losses referencing these batches
        await tx`
          DELETE FROM losses 
          WHERE batch_id = ANY(${batchIds})
        `;

        // 4. Delete stock movements referencing these batches
        await tx`
          DELETE FROM stock_movements 
          WHERE batch_id = ANY(${batchIds})
        `;

        // 5. Now delete the stock batches
        await tx`
          DELETE FROM stock_batches 
          WHERE product_id = ${productId} AND store_id = ${storeId}
        `;
      }

      // 6. Delete order items
      await tx`
        DELETE FROM order_items 
        WHERE product_id = ${productId} AND store_id = ${storeId}
      `;

      // 7. Delete any remaining sales (if batch_id was null somehow)
      await tx`
        DELETE FROM sales 
        WHERE product_id = ${productId} AND store_id = ${storeId}
      `;

      // 8. Finally, delete the product
      await tx`
        DELETE FROM products 
        WHERE id = ${productId} AND store_id = ${storeId}
      `;
    });

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.PRODUCT_DELETE, 'product', productId, {
      name: existing.name,
      force_delete: true,
    });

    await invalidate.product(productId);
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم حذف المنتج وجميع البيانات المرتبطة به بنجاح',
    });
  } catch (error: any) {
    console.error('Delete product error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في حذف المنتج',
    }, { status: 500 });
  }
}