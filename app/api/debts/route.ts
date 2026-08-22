// app/api/debts/route.ts
// ✅ FIXED: Customer name is REQUIRED, added phone + created_by + audit

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '@/lib/auth';
import { getRows, getCount, getFirstRow, withTransaction } from '@/lib/db';
import { handleError } from '@/lib/errors';
import { rateLimit } from '@/lib/redis';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { invalidate } from '@/lib/cache';
import { z } from 'zod';

// ============================================
// ✅ VALIDATION SCHEMA - Customer name REQUIRED
// ============================================

const CreateDebtSchema = z.object({
  customer_name: z.string().min(2, 'اسم العميل مطلوب'),
  customer_phone: z.string().optional(), // ✅ Optional
  total_amount: z.number().positive('المبلغ مطلوب'),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sale_id: z.string().uuid().optional(),
  notes: z.string().optional(), // ✅ Optional
});

const UpdateDebtSchema = z.object({
  customer_name: z.string().min(2).optional(),
  customer_phone: z.string().optional(),
  total_amount: z.number().positive().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().optional(),
  status: z.enum(['active', 'paid', 'overdue', 'cancelled']).optional(),
});

// ============================================
// GET DEBTS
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
    const status = searchParams.get('status');
    const customer_name = searchParams.get('customer_name');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 50);
    const offset = parseInt(searchParams.get('offset') || '0');

    let query = sql`
      SELECT 
        d.*,
        m.full_name as created_by_name,
        m.phone as created_by_phone
      FROM debts d
      LEFT JOIN managers m ON d.created_by = m.id
      WHERE d.store_id = ${storeId}
    `;

    if (status) {
      query = sql`${query} AND d.status = ${status}`;
    }

    if (customer_name) {
      query = sql`${query} AND d.customer_name ILIKE ${'%' + customer_name + '%'}`;
    }

    query = sql`
      ${query}
      ORDER BY d.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;

    const debtsResult = await query;
    const debts = getRows(debtsResult);

    // Count query
    let countQuery = sql`
      SELECT COUNT(*) as total FROM debts
      WHERE store_id = ${storeId}
    `;

    if (status) {
      countQuery = sql`${countQuery} AND status = ${status}`;
    }

    if (customer_name) {
      countQuery = sql`${countQuery} AND customer_name ILIKE ${'%' + customer_name + '%'}`;
    }

    const countResult = await countQuery;
    const total = getCount(countResult);

    return NextResponse.json({
      success: true,
      count: debts.length,
      total,
      debts
    });

  } catch (error: any) {
    return handleError(error, 'debts.get');
  }
}

// ============================================
// ✅ CREATE DEBT - Customer name REQUIRED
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

    const body = await request.json();
    const result = CreateDebtSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { customer_name, customer_phone, total_amount, due_date, sale_id, notes } = result.data;

    // ✅ FIX: debt insert + linked sale update are now atomic — previously
    // a failure between the two left a debt with no linked sale, or a sale
    // marked 'partial' with no matching debt record.
    let debt: any;
    await withTransaction(async (tx) => {
      const debtResult = await tx`
        INSERT INTO debts (
          store_id,
          customer_name,
          customer_phone,
          total_amount,
          due_date,
          sale_id,
          notes,
          created_by,
          status
        ) VALUES (
          ${storeId},
          ${customer_name},
          ${customer_phone || null},
          ${total_amount},
          ${due_date || null},
          ${sale_id || null},
          ${notes || null},
          ${userId},
          'active'
        )
        RETURNING *
      `;
      debt = getFirstRow(debtResult);

      if (!debt) {
        throw new Error('فشل إنشاء الدين');
      }

      // If sale_id provided, update sale payment status
      if (sale_id) {
        await tx`
          UPDATE sales 
          SET payment_status = 'partial', debt_id = ${debt.id}
          WHERE id = ${sale_id} AND store_id = ${storeId}
        `;
      }
    });

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.DEBT_CREATE, 'debt', debt.id, {
      customer_name,
      customer_phone,
      total_amount,
      due_date,
      created_by: userId
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم إنشاء الدين بنجاح',
      debt: {
        ...debt,
        created_by_name: 'مدير', // Will be populated in GET
      }
    }, { status: 201 });

  } catch (error: any) {
    return handleError(error, 'debts.post');
  }
}

// ============================================
// UPDATE DEBT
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
    const debtId = searchParams.get('id');

    if (!debtId) {
      return NextResponse.json({ success: false, error: 'معرف الدين مطلوب' }, { status: 400 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Check debt exists
    const existingResult = await sql`
      SELECT * FROM debts WHERE id = ${debtId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'الدين غير موجود'
      }, { status: 404 });
    }

    if (existing.status === 'paid') {
      return NextResponse.json({
        success: false,
        error: 'لا يمكن تعديل دين مدفوع'
      }, { status: 400 });
    }

    const body = await request.json();
    const result = UpdateDebtSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error.issues[0].message
      }, { status: 400 });
    }

    const { customer_name, customer_phone, total_amount, due_date, notes, status } = result.data;

    const updatedResult = await sql`
      UPDATE debts 
      SET 
        customer_name = COALESCE(${customer_name}, customer_name),
        customer_phone = COALESCE(${customer_phone}, customer_phone),
        total_amount = COALESCE(${total_amount}, total_amount),
        due_date = COALESCE(${due_date}, due_date),
        notes = COALESCE(${notes}, notes),
        status = COALESCE(${status}, status),
        updated_at = NOW()
      WHERE id = ${debtId} AND store_id = ${storeId}
      RETURNING *
    `;
    const updated = getFirstRow(updatedResult);

    if (!updated) {
      return NextResponse.json({ success: false, error: 'فشل تحديث الدين' }, { status: 500 });
    }

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.DEBT_UPDATE, 'debt', debtId, {
      changes: result.data
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم تحديث الدين بنجاح',
      debt: updated
    });

  } catch (error: any) {
    return handleError(error, 'debts.put');
  }
}

// ============================================
// DELETE DEBT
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
    const debtId = searchParams.get('id');

    if (!debtId) {
      return NextResponse.json({ success: false, error: 'معرف الدين مطلوب' }, { status: 400 });
    }

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Check debt exists
    const existingResult = await sql`
      SELECT * FROM debts WHERE id = ${debtId} AND store_id = ${storeId}
    `;
    const existing = getFirstRow(existingResult);

    if (!existing) {
      return NextResponse.json({
        success: false,
        error: 'الدين غير موجود'
      }, { status: 404 });
    }

    // ✅ FIX: debt_payments delete, sale unlink, and debt delete are now
    // atomic — previously a failure partway through could leave orphaned
    // debt_payments rows or a sale still pointing at a deleted debt.
    await withTransaction(async (tx) => {
      // Delete debt payments first
      await tx`
        DELETE FROM debt_payments WHERE debt_id = ${debtId}
      `;

      // Clear sale reference
      await tx`
        UPDATE sales SET debt_id = NULL WHERE debt_id = ${debtId}
      `;

      // Delete debt
      await tx`
        DELETE FROM debts WHERE id = ${debtId} AND store_id = ${storeId}
      `;
    });

    // ✅ Audit
    await audit(request, auth.payload, AUDIT_ACTIONS.DEBT_DELETE, 'debt', debtId, {
      customer_name: existing.customer_name,
      total_amount: existing.total_amount
    });

    await invalidate.store(storeId);

    return NextResponse.json({
      success: true,
      message: 'تم حذف الدين بنجاح'
    });

  } catch (error: any) {
    return handleError(error, 'debts.delete');
  }
}