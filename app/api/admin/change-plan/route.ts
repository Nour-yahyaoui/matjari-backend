// app/api/admin/change-plan/route.ts
// ✅ CHANGE STORE PLAN

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/auth';
import { createLogger } from '@/lib/logger';

const logger = createLogger('admin.change-plan');

export async function POST(request: NextRequest) {
  try {
    const admin = await verifyAdminAuth(request);
    if (!admin.success) {
      return NextResponse.json({ success: false, error: admin.error }, { status: admin.status || 401 });
    }

    const { store_id, plan_type } = await request.json();

    if (!store_id) {
      return NextResponse.json({ 
        success: false, 
        error: 'معرف المتجر مطلوب' 
      }, { status: 400 });
    }

    if (!plan_type) {
      return NextResponse.json({ 
        success: false, 
        error: 'نوع الخطة مطلوب' 
      }, { status: 400 });
    }

    // ✅ Validate plan type
    const validPlans = ['trial', 'basic', 'medium', 'premium'];
    if (!validPlans.includes(plan_type)) {
      return NextResponse.json({ 
        success: false, 
        error: 'خطة غير صالحة. الخطط المتاحة: trial, basic, medium, premium' 
      }, { status: 400 });
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ 
        success: false, 
        error: 'Database configuration missing' 
      }, { status: 500 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // ✅ Check if store exists and is primary
    const storeQuery = `
      SELECT s.id, s.name, s.plan_type, s.expires_at
      FROM stores s
      INNER JOIN store_ownership so ON so.store_id = s.id
      WHERE s.id = $1 AND s.is_deleted = false AND so.is_primary = true
    `;
    const storeResult = await sql.query(storeQuery, [store_id]);
    const store = storeResult[0];

    if (!store) {
      return NextResponse.json({ 
        success: false, 
        error: 'المتجر غير موجود أو ليس متجراً رئيسياً' 
      }, { status: 404 });
    }

    // ✅ Update the plan
    const updateQuery = `
      UPDATE stores 
      SET 
        plan_type = $1,
        updated_at = NOW()
      WHERE id = $2
      RETURNING id, name, plan_type, expires_at
    `;
    
    const updateResult = await sql.query(updateQuery, [plan_type, store_id]);
    const updatedStore = updateResult[0];

    return NextResponse.json({
      success: true,
      message: `تم تغيير خطة المتجر ${store.name} من ${store.plan_type} إلى ${plan_type}`,
      store: updatedStore,
      old_plan: store.plan_type,
      new_plan: plan_type
    });

  } catch (error: any) {
    logger.error('Change plan route failure', { message: error.message });
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}