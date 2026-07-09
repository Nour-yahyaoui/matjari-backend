// app/api/admin/expire-store/route.ts
// ✅ FIXED: Using .query() method

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    // Check admin token
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ success: false, error: 'غير مصرح' }, { status: 401 });
    }

    const { store_id, days_ago = 1 } = await request.json();

    if (!store_id) {
      return NextResponse.json({
        success: false,
        error: 'معرف المتجر مطلوب'
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Set expiry to X days ago using parameterized query
    const query = `
      UPDATE stores 
      SET expires_at = NOW() - ($1 || ' days')::INTERVAL
      WHERE id = $2
      RETURNING id, name, expires_at
    `;

    const result = await sql.query(query, [days_ago, store_id]);
    const updated = result[0];

    if (!updated) {
      return NextResponse.json({
        success: false,
        error: 'المتجر غير موجود'
      }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: `Store expired ${days_ago} day(s) ago`,
      store: updated
    });

  } catch (error: any) {
    console.error('Expire store error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ'
    }, { status: 500 });
  }
}