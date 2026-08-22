// app/api/clients/route.ts
// CLIENTS - GET only (Manager view)
// With Rate Limiting and Error Handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getCount } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';

// ============================================
// GET CLIENTS (Manager only)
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

    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير فقط' }, { status: 403 });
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

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');

    let query = sql`
      SELECT 
        id,
        full_name,
        phone,
        email,
        address,
        is_active,
        last_login_at,
        created_at
      FROM clients
      WHERE store_id = ${storeId}
    `;

    if (search) {
      query = sql`
        ${query} AND (full_name ILIKE ${'%' + search + '%'} OR phone ILIKE ${'%' + search + '%'})
      `;
    }

    query = sql`${query} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;
    const clientsResult = await query;
    const clients = getRows(clientsResult);

    const countResult = await sql`
      SELECT COUNT(*) as total FROM clients WHERE store_id = ${storeId}
      ${search ? sql`AND (full_name ILIKE ${'%' + search + '%'} OR phone ILIKE ${'%' + search + '%'})` : sql``}
    `;
    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: clients.length,
      total,
      clients
    });

  } catch (error: any) {
    return handleError(error, 'clients.get');
  }
}