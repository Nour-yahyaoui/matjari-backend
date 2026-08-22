// app/api/admin/stores/route.ts
// ✅ ONLY PRIMARY STORES

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/auth';
import { createLogger } from '@/lib/logger';

const logger = createLogger('admin.stores');

export async function GET(request: NextRequest) {
  try {
    const admin = await verifyAdminAuth(request);
    if (!admin.success) {
      return NextResponse.json({ success: false, error: admin.error }, { status: admin.status || 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const page = Math.max(1, parseInt(searchParams.get('page') || '1') || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '10') || 10));
    const search = searchParams.get('search') || '';
    
    const offset = (page - 1) * limit;

    if (!process.env.DATABASE_URL) {
      logger.error('DATABASE_URL is not set');
      return NextResponse.json({ 
        success: false, 
        error: 'حدث خطأ في إعدادات النظام' 
      }, { status: 500 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Build WHERE clause - ONLY PRIMARY STORES
    let whereClause = 'WHERE s.is_deleted = false AND so.is_primary = true';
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

    // ✅ Count query - Only primary stores
    const countQuery = `
      SELECT COUNT(*) as total
      FROM stores s
      INNER JOIN store_ownership so ON so.store_id = s.id
      ${whereClause}
    `;
    
    const countResult = await sql.query(countQuery, params);
    const total = parseInt(countResult[0]?.total || '0');
    const totalPages = Math.ceil(total / limit);

    // ✅ Main query - Only primary stores with is_primary = true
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
        TRUE as is_primary
      FROM stores s
      INNER JOIN store_ownership so ON so.store_id = s.id
      ${whereClause}
      ORDER BY s.created_at DESC
      LIMIT $${paramIndex} 
      OFFSET $${paramIndex + 1}
    `;

    const allParams = [...params, limit, offset];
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
    logger.error('Admin stores route failure', { message: error.message });
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم',
    }, { status: 500 });
  }
}