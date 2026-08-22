// app/api/stock/damage-list/route.ts
// ✅ GET damaged/lost items list

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { getRows, getCount } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';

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
    const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 100);
    const offset = parseInt(searchParams.get('offset') || '0');
    const reason = searchParams.get('reason');

    let query = sql`
      SELECT 
        l.id,
        l.product_id,
        l.batch_id,
        l.quantity,
        l.cost_price,
        l.reason,
        l.notes,
        l.occurred_at,
        l.created_at,
        p.name as product_name,
        p.category as product_category,
        e.full_name as reported_by_name,
        COALESCE(
          (SELECT SUM(sb.current_quantity) 
           FROM stock_batches sb 
           WHERE sb.product_id = l.product_id AND sb.status = 'active'), 
          0
        ) as current_stock
      FROM losses l
      JOIN products p ON l.product_id = p.id
      LEFT JOIN employees e ON l.reported_by = e.id
      WHERE l.store_id = ${storeId}
    `;

    if (reason) {
      query = sql`${query} AND l.reason = ${reason}`;
    }

    query = sql`
      ${query}
      ORDER BY l.occurred_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;

    const lossesResult = await query;
    const losses = getRows(lossesResult);

    const countResult = await sql`
      SELECT COUNT(*) as total FROM losses
      WHERE store_id = ${storeId}
      ${reason ? sql`AND reason = ${reason}` : sql``}
    `;
    const total = getCount(countResult);

    // ✅ Get summary stats
    const summaryResult = await sql`
      SELECT 
        COUNT(*) as total_count,
        COALESCE(SUM(quantity), 0) as total_quantity,
        COALESCE(SUM(quantity * cost_price), 0) as total_cost,
        COUNT(*) FILTER (WHERE reason = 'damaged') as damaged_count,
        COUNT(*) FILTER (WHERE reason = 'stolen') as stolen_count,
        COUNT(*) FILTER (WHERE reason = 'lost') as lost_count,
        COUNT(*) FILTER (WHERE reason = 'expired') as expired_count,
        COUNT(*) FILTER (WHERE reason = 'other') as other_count
      FROM losses
      WHERE store_id = ${storeId}
    `;
    const summary = getRows(summaryResult)[0] || {};

    return NextResponse.json({
      success: true,
      count: losses.length,
      total,
      losses,
      summary: {
        total_count: parseInt(summary.total_count || 0),
        total_quantity: parseInt(summary.total_quantity || 0),
        total_cost: parseFloat(summary.total_cost || 0),
        damaged: parseInt(summary.damaged_count || 0),
        stolen: parseInt(summary.stolen_count || 0),
        lost: parseInt(summary.lost_count || 0),
        expired: parseInt(summary.expired_count || 0),
        other: parseInt(summary.other_count || 0),
      }
    });

  } catch (error: any) {
    return handleError(error, 'damage-list.get');
  }
}