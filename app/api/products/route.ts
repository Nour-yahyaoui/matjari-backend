// app/api/products/route.ts
// COMPLETE PRODUCTS CRUD - GET, POST, PUT, DELETE
// FULLY FIXED - No iteration errors

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { withTransaction, getRows, getCount, getFirstRow } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { cache, cacheKeys, invalidate } from '@/lib/cache';
import { z } from 'zod';

// ============================================
// VALIDATION SCHEMAS
// ============================================

const CreateProductSchema = z.object({
  name: z.string().min(2, 'اسم المنتج مطلوب'),
  initial_quantity: z.number().int().min(0).default(0),
  cost_price: z.number().positive('سعر الشراء مطلوب'),
  barcode: z.string().optional(),
  category: z.string().optional(),
  min_stock_alert: z.number().int().min(0).default(5),
});

const UpdateProductSchema = z.object({
  name: z.string().min(2).optional(),
  barcode: z.string().optional(),
  category: z.string().optional(),
  min_stock_alert: z.number().int().min(0).optional(),
  image_url: z.string().url().optional(),
});

// ============================================
// GET PRODUCTS (Cached)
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

    const { storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const category = searchParams.get('category');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = (page - 1) * limit;

    let targetStoreId = storeId;
    if (userType === 'client') {
      const storeIdParam = searchParams.get('store_id');
      if (!storeIdParam) {
        return NextResponse.json({ success: true, count: 0, total: 0, products: [] });
      }
      targetStoreId = storeIdParam;
    }

    const cacheKey = cacheKeys.products(targetStoreId, page, search, category || '');
    const cached = await cache.get(cacheKey);
    if (cached) {
      return NextResponse.json({ success: true, fromCache: true, ...cached });
    }

    // ✅ FIXED: Build query with proper template literals
    let query = sql`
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
      WHERE p.store_id = ${targetStoreId} AND p.is_archived = false
    `;

    if (search) {
      query = sql`
        ${query} AND p.name ILIKE ${'%' + search + '%'}
      `;
    }

    if (category) {
      query = sql`
        ${query} AND p.category = ${category}
      `;
    }

    query = sql`
      ${query} 
      ORDER BY p.created_at DESC 
      LIMIT ${limit} OFFSET ${offset}
    `;

    // ✅ FIXED: Use getRows() helper
    const productsResult = await query;
    const products = getRows(productsResult);

    // Count query
    let countQuery = sql`
      SELECT COUNT(*) as total FROM products p
      WHERE p.store_id = ${targetStoreId} AND p.is_archived = false
    `;

    if (search) {
      countQuery = sql`
        ${countQuery} AND p.name ILIKE ${'%' + search + '%'}
      `;
    }

    if (category) {
      countQuery = sql`
        ${countQuery} AND p.category = ${category}
      `;
    }

    const countResult = await countQuery;
    const total = getCount(countResult);

    const response = { count: products.length, total, products };
    await cache.set(cacheKey, response, 300);

    return NextResponse.json({ success: true, ...response });

  } catch (error: any) {
    return handleError(error, 'products.get');
  }
}

// ============================================
// CREATE PRODUCT (POST) - Audited
// ============================================

export async function POST(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 50);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير أو الموظف فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid && planCheck.expired) {
      return NextResponse.json({ success: false, error: planCheck.error, expired: true }, { status: 403 });
    }

    const body = await request.json();
    const result = CreateProductSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message,
        errors: result.error.issues
      }, { status: 400 });
    }

    const { name, initial_quantity, cost_price, barcode, category, min_stock_alert } = result.data;

    // ✅ FIXED: Use getFirstRow() helper
    const existingResult = await sql`
      SELECT id, name FROM products 
      WHERE store_id = ${storeId} AND name ILIKE ${name} AND is_archived = false
    `;
    const existing = getFirstRow(existingResult);

    if (existing) {
      const similarResult = await sql`
        SELECT id, name FROM products 
        WHERE store_id = ${storeId} AND name % ${name} AND is_archived = false
        ORDER BY similarity(name, ${name}) DESC LIMIT 1
      `;
      const similar = getFirstRow(similarResult);

      return NextResponse.json({
        success: false,
        error: `منتج "${name}" موجود بالفعل`,
        similarProduct: similar || existing,
        suggestion: 'هل تريد إضافة مخزون للمنتج الموجود؟'
      }, { status: 409 });
    }

    // Create product with transaction
    const productResult = await withTransaction(async (tx) => {
      const newProductResult = await tx`
        INSERT INTO products (store_id, name, barcode, category, min_stock_alert)
        VALUES (${storeId}, ${name}, ${barcode || null}, ${category || null}, ${min_stock_alert || 5})
        RETURNING id, name, barcode, category, image_url, created_at
      `;
      const newProduct = getFirstRow(newProductResult);

      if (initial_quantity > 0) {
        const batchResult = await tx`
          INSERT INTO stock_batches (store_id, product_id, cost_price, initial_quantity, current_quantity, status)
          VALUES (${storeId}, ${newProduct.id}, ${cost_price}, ${initial_quantity}, ${initial_quantity}, 'active')
          RETURNING id
        `;
        const batch = getFirstRow(batchResult);

        if (batch) {
          await tx`
            INSERT INTO stock_movements (store_id, product_id, batch_id, employee_id, movement_type, quantity_change, cost_price, reference_type, reference_id, notes)
            VALUES (${storeId}, ${newProduct.id}, ${batch.id}, ${userType === 'employee' ? userId : null}, 'restock', ${initial_quantity}, ${cost_price}, 'stock_batch', ${batch.id}, 'Initial stock on product creation')
          `;
        }
      }

      return newProduct;
    });

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.PRODUCT_CREATE, 'product', productResult.id, {
      name,
      quantity: initial_quantity,
      cost_price
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم إضافة المنتج بنجاح',
      product: {
        ...productResult,
        initial_quantity,
        cost_price,
        current_stock: initial_quantity || 0
      }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'products.post');
  }
}

// ============================================
// UPDATE PRODUCT (PUT) - Audited
// ============================================

export async function PUT(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 50);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير أو الموظف فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    const { searchParams } = new URL(request.url);
    const productId = searchParams.get('id');

    if (!productId) {
      return NextResponse.json({ success: false, error: 'معرف المنتج مطلوب' }, { status: 400 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid && planCheck.expired) {
      return NextResponse.json({ success: false, error: planCheck.error, expired: true }, { status: 403 });
    }

    // Check product exists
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
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { name, barcode, category, min_stock_alert, image_url } = result.data;

    // ✅ FIXED: Use COALESCE with template literals
    const updatedResult = await sql`
      UPDATE products 
      SET 
        name = COALESCE(${name}, name),
        barcode = COALESCE(${barcode}, barcode),
        category = COALESCE(${category}, category),
        min_stock_alert = COALESCE(${min_stock_alert}, min_stock_alert),
        image_url = COALESCE(${image_url}, image_url),
        updated_at = NOW()
      WHERE id = ${productId} AND store_id = ${storeId}
      RETURNING id, name, barcode, category, image_url, min_stock_alert, updated_at
    `;
    const updated = getFirstRow(updatedResult);

    if (!updated) {
      return NextResponse.json({ success: false, error: 'فشل تحديث المنتج' }, { status: 500 });
    }

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.PRODUCT_UPDATE, 'product', productId, {
      changes: result.data
    });

    await invalidate.product(productId);
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث المنتج بنجاح',
      product: updated
    });

  } catch (error: any) {
    return handleError(error, 'products.put');
  }
}

// ============================================
// DELETE PRODUCT (DELETE) - Soft Delete
// ============================================

export async function DELETE(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    if (userType !== 'manager' && userType !== 'employee') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير أو الموظف فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    const { searchParams } = new URL(request.url);
    const productId = searchParams.get('id');

    if (!productId) {
      return NextResponse.json({ success: false, error: 'معرف المنتج مطلوب' }, { status: 400 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid && planCheck.expired) {
      return NextResponse.json({ success: false, error: planCheck.error, expired: true }, { status: 403 });
    }

    // Check product exists
    const existingResult = await sql`
      SELECT id, name FROM products WHERE id = ${productId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({ success: false, error: 'المنتج غير موجود' }, { status: 404 });
    }

    // Check if product has stock
    const stockResult = await sql`
      SELECT COALESCE(SUM(current_quantity), 0) as total_stock
      FROM stock_batches WHERE product_id = ${productId} AND store_id = ${storeId} AND status = 'active'
    `;
    const stockCheck = getFirstRow(stockResult);
    const totalStock = parseInt(stockCheck?.total_stock || 0);

    if (totalStock > 0) {
      return NextResponse.json({
        success: false,
        error: `لا يمكن حذف المنتج لأنه يحتوي على ${totalStock} قطعة في المخزون. قم ببيعها أو نقلها أولاً.`
      }, { status: 400 });
    }

    // Soft delete
    await sql`
      UPDATE products SET is_archived = true, updated_at = NOW()
      WHERE id = ${productId} AND store_id = ${storeId}
    `;

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.PRODUCT_DELETE, 'product', productId, {
      name: existing.name
    });

    await invalidate.product(productId);
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم أرشفة المنتج بنجاح'
    });

  } catch (error: any) {
    return handleError(error, 'products.delete');
  }
}