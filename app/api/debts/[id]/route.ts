// app/api/debts/[id]/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';
import { withTransaction } from '../../../../lib/db';

// ============================================
// GET DEBT DETAILS
// ============================================
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const debtId = params.id;

    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const [debt] = await sql`
      SELECT 
        d.*,
        c.full_name as customer_full_name,
        c.phone as customer_phone,
        c.email as customer_email
      FROM debts d
      LEFT JOIN clients c ON d.client_id = c.id
      WHERE d.id = ${debtId} AND d.store_id = ${storeId}
    `;

    if (!debt) {
      return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    }

    const payments = await sql`
      SELECT * FROM debt_payments 
      WHERE debt_id = ${debtId}
      ORDER BY payment_date DESC
    `;

    return NextResponse.json({
      success: true,
      debt,
      payments
    });

  } catch (error: any) {
    console.error('Get debt error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}

// ============================================
// UPDATE DEBT
// ============================================
export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    const debtId = params.id;

    // Only manager can edit debts
    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'المدير فقط يمكنه تعديل الديون' }, { status: 403 });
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

    const [existing] = await sql`
      SELECT * FROM debts WHERE id = ${debtId} AND store_id = ${storeId}
    `;

    if (!existing) {
      return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    }

    if (existing.status === 'paid') {
      return NextResponse.json({ success: false, error: 'لا يمكن تعديل دين مدفوع' }, { status: 400 });
    }

    const {
      customer_name,
      customer_phone,
      total_amount,
      due_date,
      notes,
      status
    } = await request.json();

    if (!customer_name) {
      return NextResponse.json({ success: false, error: 'اسم العميل مطلوب' }, { status: 400 });
    }
    if (!total_amount || total_amount <= 0) {
      return NextResponse.json({ success: false, error: 'المبلغ مطلوب' }, { status: 400 });
    }

    // Calculate new remaining balance
    const newTotal = parseFloat(total_amount);
    const currentPaid = parseFloat(existing.amount_paid) || 0;
    let newAmountPaid = currentPaid;
    let newStatus = status || existing.status;

    // If total_amount is less than amount_paid, adjust amount_paid
    if (currentPaid > newTotal) {
      newAmountPaid = newTotal;
    }

    // If newTotal equals amount_paid, mark as paid
    if (newTotal <= currentPaid) {
      newStatus = 'paid';
    }

    await sql`
      UPDATE debts 
      SET 
        customer_name = ${customer_name},
        customer_phone = ${customer_phone || null},
        total_amount = ${newTotal},
        amount_paid = ${newAmountPaid},
        due_date = ${due_date || null},
        notes = ${notes || null},
        status = ${newStatus},
        updated_at = NOW()
      WHERE id = ${debtId} AND store_id = ${storeId}
    `;

    const [updated] = await sql`
      SELECT * FROM debts WHERE id = ${debtId}
    `;

    return NextResponse.json({
      success: true,
      message: 'تم تحديث الدين بنجاح',
      debt: updated
    });

  } catch (error: any) {
    console.error('Update debt error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}

// ============================================
// DELETE DEBT
// ============================================
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userType = auth.payload.userType as string;
    const debtId = params.id;

    // Only manager can delete debts
    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'المدير فقط يمكنه حذف الديون' }, { status: 403 });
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

    const [existing] = await sql`
      SELECT * FROM debts WHERE id = ${debtId} AND store_id = ${storeId}
    `;

    if (!existing) {
      return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    }

    // ✅ FIX: now atomic — was two separate HTTP-driver statements before.
    await withTransaction(async (tx) => {
      // Delete debt payments first
      await tx`
        DELETE FROM debt_payments WHERE debt_id = ${debtId}
      `;

      // Delete debt
      await tx`
        DELETE FROM debts WHERE id = ${debtId} AND store_id = ${storeId}
      `;
    });

    return NextResponse.json({
      success: true,
      message: 'تم حذف الدين بنجاح'
    });

  } catch (error: any) {
    console.error('Delete debt error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}