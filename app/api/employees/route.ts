// app/api/employees/route.ts
// COMPLETE EMPLOYEES CRUD - GET, POST, PUT, DELETE
// With Audit Logging, Rate Limiting, and Error Handling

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

    // Only manager can view employees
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

    if (isActive !== null) {
      query = sql`${query} AND is_active = ${isActive === 'true'}`;
    }

    query = sql`${query} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;
    const employeesResult = await query;
    const employees = getRows(employeesResult);

    // Mask access code for display
    const maskedEmployees = employees.map((emp: any) => ({
      ...emp,
      access_code_masked: emp.access_code_hash ? emp.access_code_hash.substring(0, 4) + '****' : null,
      access_code_hash: undefined, // Remove hash from response
    }));

    const [countResult] = await sql`
      SELECT COUNT(*) as total FROM employees WHERE store_id = ${storeId}
      ${isActive !== null ? sql`AND is_active = ${isActive === 'true'}` : sql``}
    `;
    const total = parseInt(countResult?.total || 0);

    return NextResponse.json({
      success: true,
      count: employees.length,
      total,
      employees: maskedEmployees
    });

  } catch (error: any) {
    return handleError(error, 'employees.get');
  }
}

// ============================================
// CREATE EMPLOYEE (POST) - Audited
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

    // Only manager can create employees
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

    // Check plan supports employees
    if (planCheck.store.plan_type === 'trial' || planCheck.store.plan_type === 'basic') {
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

    // Check if employee already exists
    const [existing] = await sql`
      SELECT id FROM employees WHERE store_id = ${storeId} AND phone = ${phone}
    `;

    if (existing) {
      return NextResponse.json({
        success: false,
        error: 'هذا الرقم مسجل مسبقاً'
      }, { status: 409 });
    }

    // Hash access code
    const codeHash = await bcrypt.hash(access_code, 10);

    const [employee] = await sql`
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
      RETURNING id, full_name, phone, daily_salary, created_at
    `;

    // Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.EMPLOYEE_CREATE, 'employee', employee.id, {
      full_name,
      phone,
      daily_salary
    });

    // Invalidate cache
    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم إضافة الموظف بنجاح',
      employee: {
        ...employee,
        access_code // Return access code for the employee to use
      }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'employees.post');
  }
}

// ============================================
// UPDATE EMPLOYEE (PUT) - Audited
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

    // Check employee exists
    const [existing] = await sql`
      SELECT id, full_name FROM employees 
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;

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
    values.push(employeeId, storeId);

    const query = `
      UPDATE employees 
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex} AND store_id = $${paramIndex + 1}
      RETURNING id, full_name, phone, daily_salary, is_active, updated_at
    `;

    const [updated] = await sql.query(query, values);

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
    return handleError(error, 'employees.put');
  }
}

// ============================================
// DELETE EMPLOYEE (DELETE) - Soft Delete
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

    // Check employee exists
    const [existing] = await sql`
      SELECT id, full_name FROM employees 
      WHERE id = ${employeeId} AND store_id = ${storeId}
    `;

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
    return handleError(error, 'employees.delete');
  }
}