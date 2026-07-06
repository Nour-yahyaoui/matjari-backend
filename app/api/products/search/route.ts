// app/api/products/search/route.ts
// Product search for duplicate prevention

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { withStoreContext } from '../../../../middleware/store-context';

// ============================================
// SEARCH PRODUCTS (Fuzzy Match)
// ============================================

export async function GET(request: NextRequest) {
  try {
    const response = await withStoreContext(request, async (req) => {
      const storeId = req.storeId;
      const sql = neon(process.env.DATABASE_URL!);

      const { searchParams } = new URL(request.url);
      const q = searchParams.get('q') || '';
      const limit = parseInt(searchParams.get('limit') || '10');

      if (!q || q.length < 2) {
        return NextResponse.json({
          success: true,
          products: []
        });
      }

      // Use fuzzy search with pg_trgm
      const products = await sql`
        SELECT 
          p.id,
          p.name,
          p.barcode,
          p.category,
          p.image_url,
          similarity(p.name, ${q}) as similarity_score,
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
        WHERE p.store_id = ${storeId}
          AND p.is_archived = false
          AND similarity(p.name, ${q}) > 0.2
        ORDER BY similarity_score DESC
        LIMIT ${limit}
      `;

      return NextResponse.json({
        success: true,
        count: products.length,
        products
      });
    });

    return response;
  } catch (error: any) {
    console.error('Product search error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في البحث عن المنتجات'
    }, { status: 500 });
  }
}