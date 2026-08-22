// app/api/admin/reset-password/route.ts
// ✅ RESET MANAGER PASSWORD - ADMIN ONLY

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import * as bcrypt from 'bcryptjs';
import { verifyAdminAuth } from '@/lib/auth';
import { createLogger } from '@/lib/logger';

const logger = createLogger('admin.reset-password');

export async function POST(request: NextRequest) {
  try {
    const admin = await verifyAdminAuth(request);
    if (!admin.success) {
      return NextResponse.json({ success: false, error: admin.error }, { status: admin.status || 401 });
    }

    const { store_id, new_password } = await request.json();

    if (!store_id) {
      return NextResponse.json({ 
        success: false, 
        error: 'معرف المتجر مطلوب' 
      }, { status: 400 });
    }

    if (!new_password || new_password.length < 6) {
      return NextResponse.json({ 
        success: false, 
        error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' 
      }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Get the manager for this store (primary manager)
    const managerQuery = `
      SELECT m.id, m.full_name, m.phone, m.store_id
      FROM managers m
      INNER JOIN store_ownership so ON so.manager_id = m.id
      WHERE so.store_id = $1 AND so.is_primary = true
      LIMIT 1
    `;
    
    const managerResult = await sql.query(managerQuery, [store_id]);
    const manager = managerResult[0];

    if (!manager) {
      return NextResponse.json({ 
        success: false, 
        error: 'لم يتم العثور على مدير لهذا المتجر' 
      }, { status: 404 });
    }

    // Hash the new password
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(new_password, saltRounds);

    // Update the password
    const updateQuery = `
      UPDATE managers 
      SET 
        password_hash = $1,
        updated_at = NOW()
      WHERE id = $2
      RETURNING id, full_name, phone, store_id
    `;
    
    const updateResult = await sql.query(updateQuery, [passwordHash, manager.id]);
    const updatedManager = updateResult[0];

    logger.warn('Admin reset a manager password', { managerId: manager.id, storeId: store_id });

    return NextResponse.json({
      success: true,
      message: `تم إعادة تعيين كلمة المرور بنجاح للمدير ${manager.full_name}`,
      manager: {
        id: updatedManager.id,
        full_name: updatedManager.full_name,
        phone: updatedManager.phone,
        store_id: updatedManager.store_id
      }
    });

  } catch (error: any) {
    logger.error('Reset password route failure', { message: error.message });
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في الخادم'
    }, { status: 500 });
  }
}