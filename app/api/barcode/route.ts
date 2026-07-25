// app/api/barcode/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { getRows, getFirstRow } from '@/lib/db';

// ============================================
// TYPES
// ============================================
type Action = 'search' | 'pos-add' | 'check' | 'details' | 'stock-check' | 'info';

// ============================================
// MAIN HANDLER
// ============================================
export async function GET(request: NextRequest) {
  const startTime = Date.now();

  try {
    console.log('📡 Barcode API called');
    
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error || 'Unauthorized',
        code: 'UNAUTHORIZED',
      }, { status: 401 });
    }

    const { storeId, userId, userType } = auth.payload;
    
    if (!storeId) {
      return NextResponse.json({
        success: false,
        error: 'Store not found',
        code: 'STORE_NOT_FOUND',
      }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const barcode = searchParams.get('barcode');
    const action = (searchParams.get('action') as Action) || 'search';
    const quantity = parseInt(searchParams.get('quantity') || '1');

    if (!barcode) {
      return NextResponse.json({
        success: false,
        error: 'Barcode is required',
        code: 'BARCODE_REQUIRED',
      }, { status: 400 });
    }

    console.log('🔍 Searching for barcode:', barcode);
    console.log('📦 Store ID:', storeId);

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ STEP 1: Check if any product exists with this barcode
    // ✅ FORCE TEXT COMPARISON - NO UUID CASTING
    const checkResult = await sql`
      SELECT 
        p.id,
        p.name,
        p.barcode,
        p.category,
        p.image_url,
        p.min_stock_alert,
        p.is_archived,
        p.created_at
      FROM products p
      WHERE p.store_id = ${storeId}::UUID
        AND p.barcode IS NOT NULL
        AND p.barcode != ''
        AND p.barcode::TEXT = ${barcode}::TEXT
        AND p.is_archived = false
      LIMIT 1
    `;

    console.log('📦 SQL Query Result rows:', checkResult?.length || 0);

    const product = getFirstRow(checkResult);

    // ✅ If product not found by barcode, try searching by name (fallback for debugging)
    if (!product) {
      console.log('❌ Product not found for barcode:', barcode);
      
      // ✅ FOR DEBUGGING: Return all products so we can see what's in the DB
      const allProductsResult = await sql`
        SELECT id, name, barcode 
        FROM products 
        WHERE store_id = ${storeId}::UUID 
          AND is_archived = false
        LIMIT 10
      `;
      const allProducts = getRows(allProductsResult);
      console.log('📦 All products in DB:', allProducts);

      return NextResponse.json({
        success: false,
        error: `المنتج بالباركود "${barcode}" غير موجود`,
        code: 'PRODUCT_NOT_FOUND',
        debug: {
          searched_barcode: barcode,
          barcode_type: typeof barcode,
          available_products: allProducts.map(p => ({
            id: p.id,
            name: p.name,
            barcode: p.barcode,
          })),
        },
      }, { status: 404 });
    }

    console.log('✅ Found product:', product.name, product.id);

    // ✅ Get stock info
    const stockResult = await sql`
      SELECT 
        COALESCE(SUM(sb.current_quantity), 0) as total_stock,
        (
          SELECT sb.cost_price 
          FROM stock_batches sb 
          WHERE sb.product_id = ${product.id}::UUID
            AND sb.store_id = ${storeId}::UUID
            AND sb.status = 'active'
          ORDER BY sb.date_received DESC 
          LIMIT 1
        ) as latest_cost_price
      FROM stock_batches sb
      WHERE sb.product_id = ${product.id}::UUID
        AND sb.store_id = ${storeId}::UUID
        AND sb.status = 'active'
    `;

    const stock = getFirstRow(stockResult);

    const resultData = {
      found: true,
      product: {
        id: product.id,
        name: product.name,
        barcode: product.barcode,
        category: product.category,
        image_url: product.image_url,
        min_stock_alert: parseInt(product.min_stock_alert || 5),
        is_archived: product.is_archived,
        total_stock: parseInt(stock?.total_stock || 0),
        latest_cost_price: parseFloat(stock?.latest_cost_price || 0),
      },
    };

    // ✅ Log scan
    try {
      await logBarcodeScan(sql, storeId, userId, userType, barcode, product.id, action, true);
    } catch (_) {}

    const duration = Date.now() - startTime;
    console.log('✅ Barcode scan success in', duration, 'ms');
    
    return NextResponse.json({
      success: true,
      data: resultData,
      meta: {
        action,
        timestamp: new Date().toISOString(),
        duration_ms: duration,
      },
    });

  } catch (error: any) {
    const duration = Date.now() - startTime;
    console.error('❌ Barcode scan error:', error.message);
    console.error('❌ Stack:', error.stack);
    
    return NextResponse.json({
      success: false,
      error: error.message || 'Internal server error',
      code: 'INTERNAL_ERROR',
      meta: {
        timestamp: new Date().toISOString(),
        duration_ms: duration,
      },
    }, { status: 500 });
  }
}

// ============================================
// POS ADD - For adding to cart
// ============================================
export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({
        success: false,
        error: auth.error || 'Unauthorized',
      }, { status: 401 });
    }

    const { storeId } = auth.payload;
    const body = await request.json();
    const { barcode, quantity = 1 } = body;

    if (!barcode) {
      return NextResponse.json({
        success: false,
        error: 'Barcode is required',
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ FORCE TEXT COMPARISON
    const productResult = await sql`
      SELECT 
        p.id,
        p.name,
        p.barcode,
        p.category,
        COALESCE(SUM(sb.current_quantity), 0) as total_stock,
        (
          SELECT sb.cost_price 
          FROM stock_batches sb 
          WHERE sb.product_id = p.id 
            AND sb.store_id = ${storeId}::UUID
            AND sb.status = 'active'
          ORDER BY sb.date_received ASC 
          LIMIT 1
        ) as cost_price
      FROM products p
      LEFT JOIN stock_batches sb ON sb.product_id = p.id 
        AND sb.store_id = ${storeId}::UUID
        AND sb.status = 'active'
      WHERE p.store_id = ${storeId}::UUID
        AND p.barcode::TEXT = ${barcode}::TEXT
        AND p.is_archived = false
      GROUP BY p.id
    `;

    const product = getFirstRow(productResult);

    if (!product) {
      return NextResponse.json({
        success: false,
        error: `المنتج بالباركود "${barcode}" غير موجود`,
        code: 'PRODUCT_NOT_FOUND',
      }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        product: {
          id: product.id,
          name: product.name,
          barcode: product.barcode,
          category: product.category,
          current_stock: parseInt(product.total_stock || 0),
          cost_price: parseFloat(product.cost_price || 0),
          quantity: quantity,
        },
        stock_available: parseInt(product.total_stock || 0) > 0,
      },
    });

  } catch (error: any) {
    console.error('❌ POST Barcode error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'Internal server error',
    }, { status: 500 });
  }
}

// ============================================
// HELPERS
// ============================================

async function logBarcodeScan(
  sql: any,
  storeId: string,
  userId: string,
  userType: string,
  barcode: string,
  productId: string | null,
  action: string,
  success: boolean
): Promise<void> {
  try {
    await sql`
      INSERT INTO barcode_scans (
        store_id, user_id, user_type, barcode, product_id, action, success
      ) VALUES (
        ${storeId}::UUID, 
        ${userId}::UUID, 
        ${userType}, 
        ${barcode}, 
        ${productId}::UUID, 
        ${action}, 
        ${success}
      )
    `;
  } catch (_) {
    // Silently fail
  }
}