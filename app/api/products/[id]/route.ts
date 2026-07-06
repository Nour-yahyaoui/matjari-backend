// app/api/products/[id]/route.ts
// Complete product CRUD - GET (single), PUT (update), DELETE (archive)
// Allow both Manager and Employee

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMA
// ============================================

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
      return NextResponse.json({
        success: false,
        error: auth.error
      }, { status: auth.status });
    }

    const { storeId } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const [product] = await sql`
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

    if (!product) {
      return NextResponse.json({
        success: false,
        error: 'المنتج غير موجود'
      }, { status: 404 });
    }

    // Get stock batches for this product
    const batches = await sql`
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

    return NextResponse.json({
      success: true,
      product,
      batches
    });

  } catch (error: any) {
    console.error('Get product error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل المنتج'
    }, { status: 500 });
  }
}

// ============================================
// UPDATE PRODUCT (Manager OR Employee)
// ============================================

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error
      }, { status: auth.status });
    }

    const { storeId, userType } = auth.payload;

    // ✅ ALLOW: Manager OR Employee
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير أو الموظف فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Check product exists
    const [existing] = await sql`
      SELECT id, name FROM products 
      WHERE id = ${productId} AND store_id = ${storeId}
    `;

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'المنتج غير موجود'
      }, { status: 404 });
    }

    const body = await request.json();
    const result = UpdateProductSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { name, barcode, category, min_stock_alert, image_url } = result.data;

    // Build update query dynamically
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
      return NextResponse.json({
        success: false,
        error: 'لا توجد بيانات للتحديث'
      }, { status: 400 });
    }

    updates.push(`updated_at = NOW()`);

    const query = `
      UPDATE products 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex} AND store_id = $${paramIndex + 1}
      RETURNING id, name, barcode, category, image_url, min_stock_alert, updated_at
    `;

    values.push(productId, storeId);

    const [updated] = await sql.query(query, values);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث المنتج بنجاح',
      product: updated
    });

  } catch (error: any) {
    console.error('Update product error:', error.message);
    
    if (error.name === 'ZodError') {
      return NextResponse.json({
        success: false,
        error: 'بيانات غير صحيحة',
        errors: error.errors
      }, { status: 400 });
    }

    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحديث المنتج'
    }, { status: 500 });
  }
}

// ============================================
// DELETE PRODUCT (Soft Delete - Archive)
// Manager OR Employee
// ============================================

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productId } = await params;

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error
      }, { status: auth.status });
    }

    const { storeId, userType } = auth.payload;

    // ✅ ALLOW: Manager OR Employee
    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير أو الموظف فقط'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Check product exists
    const [existing] = await sql`
      SELECT id, name FROM products 
      WHERE id = ${productId} AND store_id = ${storeId}
    `;

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'المنتج غير موجود'
      }, { status: 404 });
    }

    // Check if product has stock
    const [stockCheck] = await sql`
      SELECT SUM(current_quantity) as total_stock
      FROM stock_batches
      WHERE product_id = ${productId} AND store_id = ${storeId} AND status = 'active'
    `;

    const totalStock = parseInt(stockCheck?.total_stock || 0);

    if (totalStock > 0) {
      return NextResponse.json({
        success: false,
        error: `لا يمكن حذف المنتج لأنه يحتوي على ${totalStock} قطعة في المخزون. قم ببيعها أو نقلها أولاً.`
      }, { status: 400 });
    }

    // Soft delete (archive)
    await sql`
      UPDATE products 
      SET is_archived = true, updated_at = NOW()
      WHERE id = ${productId} AND store_id = ${storeId}
    `;

    return NextResponse.json({
      success: true,
      message: 'تم أرشفة المنتج بنجاح'
    });

  } catch (error: any) {
    console.error('Delete product error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في حذف المنتج'
    }, { status: 500 });
  }
}