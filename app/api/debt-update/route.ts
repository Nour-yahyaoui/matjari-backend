// app/api/debt-update/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';

// ============================================
// UPDATE DEBT
// ============================================
export async function PUT(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userType = auth.payload.userType as string;
    const { debt_id, customer_name, customer_phone, total_amount, due_date, notes } = await request.json();

    // Only manager can edit debts
    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'المدير فقط يمكنه تعديل الديون' }, { status: 403 });
    }

    if (!debt_id) {
      return NextResponse.json({ success: false, error: 'معرف الدين مطلوب' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Get existing debt
    const [existing] = await sql`
      SELECT * FROM debts WHERE id = ${debt_id} AND store_id = ${storeId}
    `;

    if (!existing) {
      return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    }

    // Validation
    if (!customer_name) {
      return NextResponse.json({ success: false, error: 'اسم العميل مطلوب' }, { status: 400 });
    }
    if (!total_amount || total_amount <= 0) {
      return NextResponse.json({ success: false, error: 'المبلغ مطلوب' }, { status: 400 });
    }

    // Calculate new values
    const newTotal = parseFloat(total_amount);
    const currentPaid = parseFloat(existing.amount_paid) || 0;
    let newAmountPaid = currentPaid;

    // If total_amount is less than amount_paid, adjust
    if (currentPaid > newTotal) {
      newAmountPaid = newTotal;
    }

    // ✅ Status: 'waiting' or 'paid' (now allowed in DB)
    const newStatus = newTotal <= newAmountPaid ? 'paid' : 'waiting';

    // Update debt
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
      WHERE id = ${debt_id} AND store_id = ${storeId}
    `;

    // Get updated debt
    const [updated] = await sql`
      SELECT * FROM debts WHERE id = ${debt_id}
    `;

    return NextResponse.json({
      success: true,
      message: 'تم تحديث الدين بنجاح',
      debt: updated
    });

  } catch (error: any) {
    console.error('Update debt error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في تحديث الدين' 
    }, { status: 500 });
  }
}

// ============================================
// DELETE DEBT
// ============================================
export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userType = auth.payload.userType as string;
    const { debt_id } = await request.json();

    // Only manager can delete debts
    if (userType !== 'manager') {
      return NextResponse.json({ success: false, error: 'المدير فقط يمكنه حذف الديون' }, { status: 403 });
    }

    if (!debt_id) {
      return NextResponse.json({ success: false, error: 'معرف الدين مطلوب' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    // Check plan expiry
    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    // Check if debt exists
    const [existing] = await sql`
      SELECT * FROM debts WHERE id = ${debt_id} AND store_id = ${storeId}
    `;

    if (!existing) {
      return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    }

    // ✅ Step 1: Clear debt_id from sales that reference this debt
    await sql`
      UPDATE sales 
      SET debt_id = NULL 
      WHERE debt_id = ${debt_id} AND store_id = ${storeId}
    `;

    // ✅ Step 2: Delete debt payments
    await sql`
      DELETE FROM debt_payments WHERE debt_id = ${debt_id}
    `;

    // ✅ Step 3: Delete debt
    await sql`
      DELETE FROM debts WHERE id = ${debt_id} AND store_id = ${storeId}
    `;

    return NextResponse.json({
      success: true,
      message: 'تم حذف الدين بنجاح'
    });

  } catch (error: any) {
    console.error('Delete debt error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في حذف الدين' 
    }, { status: 500 });
  }
}