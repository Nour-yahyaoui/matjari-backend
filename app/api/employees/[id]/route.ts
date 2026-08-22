// app/api/employees/[id]/route.ts
// ✅ COMPLETE: GET, PUT, DELETE employee by ID

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getFirstRow } from '@/lib/db';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';

const UpdateEmployeeSchema = z.object({
  full_name: z.string().min(2, 'الاسم مطلوب').optional(),
  daily_salary: z.number().min(0).optional(),
  is_active: z.boolean().optional(),
});

// ============================================
// GET EMPLOYEE
// ============================================
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { storeId, userType } = auth.payload;
    const employeeId = params.id;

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

    const employeeResult = await sql`
      SELECT id, full_name, phone, daily_salary, is_active, created_at, updated_at
      FROM employees
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;
    const employee = getFirstRow(employeeResult);

    if (!employee) {
      return NextResponse.json({ success: false, error: 'الموظف غير موجود' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      employee
    });

  } catch (error: any) {
    console.error('Get employee error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}

// ============================================
// UPDATE EMPLOYEE (PUT)
// ============================================
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const employeeId = params.id;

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

    // Check employee exists
    const existingResult = await sql`
      SELECT id, full_name FROM employees 
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'الموظف غير موجود'
      }, { status: 404 });
    }

    const body = await request.json();
    const result = UpdateEmployeeSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { full_name, daily_salary, is_active } = result.data;

    // Build dynamic update
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (full_name !== undefined) {
      updates.push(`full_name = $${paramIndex++}`);
      values.push(full_name);
    }
    if (daily_salary !== undefined) {
      updates.push(`daily_salary = $${paramIndex++}`);
      values.push(daily_salary);
    }
    if (is_active !== undefined) {
      updates.push(`is_active = $${paramIndex++}`);
      values.push(is_active);
    }

    if (updates.length === 0) {
      return NextResponse.json({ success: false, error: 'لا توجد بيانات للتحديث' }, { status: 400 });
    }

    updates.push('updated_at = NOW()');

    const query = `
      UPDATE employees 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex} AND store_id = $${paramIndex + 1}
      RETURNING id, full_name, phone, daily_salary, is_active, updated_at
    `;

    values.push(employeeId, storeId);

    const updatedResult = await sql.query(query, values);
    const updated = getFirstRow(updatedResult);

    if (!updated) {
      return NextResponse.json({ success: false, error: 'فشل تحديث الموظف' }, { status: 500 });
    }

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_UPDATE, 'employee', employeeId, {
      changes: result.data
    });

    // Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث الموظف بنجاح',
      employee: updated
    });

  } catch (error: any) {
    console.error('Update employee error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}

// ============================================
// DELETE EMPLOYEE - Soft Delete
// ============================================
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const employeeId = params.id;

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

    // Check employee exists
    const existingResult = await sql`
      SELECT id, full_name FROM employees 
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'الموظف غير موجود'
      }, { status: 404 });
    }

    // Soft delete
    await sql`
      UPDATE employees 
      SET is_active = false, updated_at = NOW()
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_DELETE, 'employee', employeeId, {
      name: existing.full_name
    });

    // Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم حذف الموظف بنجاح'
    });

  } catch (error: any) {
    console.error('Delete employee error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}