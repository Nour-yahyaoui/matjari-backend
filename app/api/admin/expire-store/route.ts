// app/api/admin/expire-store/route.ts
// ✅ FIXED: Using .query() method

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/auth';
import { createLogger } from '@/lib/logger';

const logger = createLogger('admin.expire-store');

// ⚠️ This is a testing/debug utility (artificially expires a store's plan).
// It's disabled outside development even for authenticated admins — there's
// no legitimate production use for force-expiring a paying store's plan
// through an API call, and it's a needless blast-radius risk to leave live.
export async function POST(request: NextRequest) {
  try {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'غير متاح في هذه البيئة' }, { status: 403 });
    }

    const admin = await verifyAdminAuth(request);
    if (!admin.success) {
      return NextResponse.json({ success: false, error: admin.error }, { status: admin.status || 401 });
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
    logger.error('Expire store route failure', { message: error.message });
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}