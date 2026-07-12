// app/api/employees/route.ts
// ✅ COMPLETE: GET, POST, PUT, PATCH, DELETE with proper error handling

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getCount, getFirstRow } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';
import bcrypt from 'bcryptjs';

// ============================================
// VALIDATION SCHEMAS
// ============================================

const CreateEmployeeSchema = z.object({
  full_name: z.string().min(2, 'الاسم مطلوب'),
  phone: z.string().regex(/^\+216\d{8}$/, 'صيغة الهاتف: +216XXXXXXXX'),
  access_code: z.string().regex(/^\d{6}$/, 'رمز الدخول 6 أرقام'),
  daily_salary: z.number().min(0).default(0),
});

const UpdateEmployeeSchema = z.object({
  full_name: z.string().min(2).optional(),
  daily_salary: z.number().min(0).optional(),
  is_active: z.boolean().optional(),
  access_code: z.string().regex(/^\d{6}$/, 'رمز الدخول 6 أرقام').optional(),
});

// ============================================
// GET EMPLOYEES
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
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');
    const isActive = searchParams.get('is_active');
    const search = searchParams.get('search') || '';

    let query = sql`
      SELECT 
        id,
        full_name,
        phone,
        daily_salary,
        is_active,
        access_code_hash,
        last_login_at,
        created_at,
        updated_at
      FROM employees
      WHERE store_id = ${storeId}
    `;

    if (search) {
      query = sql`
        ${query} AND (
          full_name ILIKE ${'%' + search + '%'} 
          OR phone ILIKE ${'%' + search + '%'}
        )
      `;
    }

    if (isActive !== null) {
      query = sql`${query} AND is_active = ${isActive === 'true'}`;
    }

    query = sql`${query} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;
    const employeesResult = await query;
    const employees = getRows(employeesResult);

    // Don't return access_code or hash - just a flag
    const maskedEmployees = employees.map((emp: any) => ({
      id: emp.id,
      full_name: emp.full_name,
      phone: emp.phone,
      daily_salary: emp.daily_salary,
      is_active: emp.is_active,
      has_access_code: !!emp.access_code_hash,
      last_login_at: emp.last_login_at,
      created_at: emp.created_at,
      updated_at: emp.updated_at,
    }));

    let countQuery = sql`
      SELECT COUNT(*) as total FROM employees WHERE store_id = ${storeId}
    `;

    if (search) {
      countQuery = sql`
        ${countQuery} AND (
          full_name ILIKE ${'%' + search + '%'} 
          OR phone ILIKE ${'%' + search + '%'}
        )
      `;
    }

    if (isActive !== null) {
      countQuery = sql`${countQuery} AND is_active = ${isActive === 'true'}`;
    }

    const countResult = await countQuery;
    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: employees.length,
      total,
      employees: maskedEmployees
    });

  } catch (error: any) {
    console.error('❌ GET Employees Error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحميل الموظفين'
    }, { status: 500 });
  }
}

// ============================================
// CREATE EMPLOYEE (POST)
// ============================================

export async function POST(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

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

    if (planCheck.store?.plan_type === 'trial' || planCheck.store?.plan_type === 'basic') {
      return NextResponse.json({
        success: false,
        error: 'الخطة الحالية لا تدعم إضافة موظفين. يرجى الترقية.'
      }, { status: 403 });
    }

    const body = await request.json();
    const result = CreateEmployeeSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { full_name, phone, access_code, daily_salary } = result.data;

    const existingResult = await sql`
      SELECT id FROM employees WHERE store_id = ${storeId} AND phone = ${phone}
    `;
    const existing = getFirstRow(existingResult);

    if (existing) {
      return NextResponse.json({
        success: false,
        error: 'هذا الرقم مسجل مسبقاً'
      }, { status: 409 });
    }

    const codeHash = await bcrypt.hash(access_code, 10);

    const employeeResult = await sql`
      INSERT INTO employees (
        store_id,
        full_name,
        phone,
        access_code_hash,
        daily_salary
      ) VALUES (
        ${storeId},
        ${full_name},
        ${phone},
        ${codeHash},
        ${daily_salary || 0}
      )
      RETURNING id, full_name, phone, daily_salary, is_active, created_at
    `;
    const employee = getFirstRow(employeeResult);

    if (!employee) {
      return NextResponse.json({ success: false, error: 'فشل إنشاء الموظف' }, { status: 500 });
    }

    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_CREATE, 'employee', employee.id, {
      full_name,
      phone,
      daily_salary
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم إضافة الموظف بنجاح',
      employee: {
        ...employee,
        access_code // Return plain code for the modal
      }
    }, { status: 201 });

  } catch (error: any) {
    console.error('❌ POST Employee Error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في إضافة الموظف'
    }, { status: 500 });
  }
}

// ============================================
// UPDATE EMPLOYEE (PUT)
// ============================================

export async function PUT(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const employeeId = searchParams.get('id');

    if (!employeeId) {
      return NextResponse.json({ success: false, error: 'معرف الموظف مطلوب' }, { status: 400 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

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

    const { full_name, daily_salary, is_active, access_code } = result.data;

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
    if (access_code !== undefined) {
      const codeHash = await bcrypt.hash(access_code, 10);
      updates.push(`access_code_hash = $${paramIndex++}`);
      values.push(codeHash);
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

    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_UPDATE, 'employee', employeeId, {
      changes: result.data
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث الموظف بنجاح',
      employee: updated
    });

  } catch (error: any) {
    console.error('❌ PUT Employee Error:', error.message);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// app/api/employees/route.ts - FIXED PATCH handler

// ============================================
// PATCH EMPLOYEE - Toggle Active Status
// ============================================

export async function PATCH(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - المدير فقط'
      }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const employeeId = searchParams.get('id');

    if (!employeeId) {
      return NextResponse.json({
        success: false,
        error: 'معرف الموظف مطلوب'
      }, { status: 400 });
    }

    const body = await request.json();
    const { action } = body; // 'deactivate' or 'activate'

    if (!['deactivate', 'activate'].includes(action)) {
      return NextResponse.json({
        success: false,
        error: 'الإجراء غير صالح. استخدم deactivate أو activate'
      }, { status: 400 });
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
      SELECT id, full_name, is_active FROM employees 
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'الموظف غير موجود'
      }, { status: 404 });
    }

    const isActive = action === 'activate';

    // Toggle active status
    await sql`
      UPDATE employees 
      SET 
        is_active = ${isActive},
        updated_at = NOW()
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;

    // ✅ FIXED: Use EMPLOYEE_UPDATE instead of non-existent constants
    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_UPDATE, 'employee', employeeId, {
      name: existing.full_name,
      action: action,
      previous_status: existing.is_active,
      new_status: isActive
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: isActive ? 'تم تفعيل الموظف بنجاح' : 'تم إلغاء تفعيل الموظف بنجاح',
      employee: {
        id: employeeId,
        is_active: isActive
      }
    });

  } catch (error: any) {
    console.error('PATCH Employee error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في تحديث حالة الموظف'
    }, { status: 500 });
  }
}

// ============================================
// DELETE EMPLOYEE - Soft Delete
// ============================================

export async function DELETE(request: NextRequest) {
  try {
    const rateCheck = await rateLimit(`api:${request.headers.get('x-forwarded-for') || 'anonymous'}`, 60000, 30);
    if (!rateCheck.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة' }, { status: 429 });
    }

    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'غير مصرح - المدير فقط' }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const { searchParams } = new URL(request.url);
    const employeeId = searchParams.get('id');

    if (!employeeId) {
      return NextResponse.json({ success: false, error: 'معرف الموظف مطلوب' }, { status: 400 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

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

    // Soft delete - set inactive
    await sql`
      UPDATE employees 
      SET is_active = false, updated_at = NOW()
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;

    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_DELETE, 'employee', employeeId, {
      name: existing.full_name
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم حذف الموظف بنجاح'
    });

  } catch (error: any) {
    console.error('❌ DELETE Employee Error:', error.message);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}