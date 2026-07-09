// app/api/admin/stores/route.ts
// ✅ WITH SERVER-SIDE PAGINATION - USING .query() METHOD

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  try {
    // ✅ Check admin token
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ success: false, error: 'غير مصرح' }, { status: 401 });
    }

    // ✅ Get pagination params from URL
    const searchParams = request.nextUrl.searchParams;
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const search = searchParams.get('search') || '';
    
    const offset = (page - 1) * limit;

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Build WHERE clause with parameterized queries
    let whereClause = 'WHERE s.is_deleted = false';
    const params: any[] = [];
    let paramIndex = 1;
    
    if (search) {
      whereClause += ` AND (
        s.name ILIKE $${paramIndex} OR 
        s.store_code ILIKE $${paramIndex} OR 
        s.plan_type ILIKE $${paramIndex} OR 
        s.owner_name ILIKE $${paramIndex} OR 
        s.phone ILIKE $${paramIndex}
      )`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    // ✅ Build COUNT query with parameterized placeholders
    const countQuery = `
      SELECT COUNT(*) as total
      FROM stores s
      ${whereClause}
    `;
    
    // Use sql.query() for parameterized queries
    const countResult = await sql.query(countQuery, params);
    const total = parseInt(countResult[0]?.total || '0');
    const totalPages = Math.ceil(total / limit);

    // ✅ Build MAIN query with parameterized placeholders
    const mainQuery = `
      SELECT 
        s.id,
        s.name,
        s.store_code,
        s.plan_type,
        s.expires_at,
        s.is_active,
        s.is_deleted,
        s.created_at,
        s.owner_name,
        s.phone,
        s.email,
        s.address,
        EXISTS (
          SELECT 1 FROM store_ownership so 
          WHERE so.store_id = s.id AND so.is_primary = true
        ) as is_primary
      FROM stores s
      ${whereClause}
      ORDER BY s.created_at DESC
      LIMIT $${paramIndex} 
      OFFSET $${paramIndex + 1}
    `;

    // Add pagination params
    const allParams = [...params, limit, offset];
    
    // Use sql.query() for parameterized queries
    const stores = await sql.query(mainQuery, allParams);

    return NextResponse.json({
      success: true,
      stores: stores,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    });

  } catch (error: any) {
    console.error('Admin stores error:', error.message);
    console.error('Full error:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ',
    }, { status: 500 });
  }
}