// app/api/debt-pay/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const payload = auth.payload;
    if (!payload) {
      return NextResponse.json({ success: false, error: 'غير مصرح' }, { status: 401 });
    }

    const storeId = payload.storeId as string;
    const userId = payload.userId as string;
    const userType = payload.userType as string;
    
    if (!storeId) {
      return NextResponse.json({ success: false, error: 'معرف المتجر مطلوب' }, { status: 400 });
    }

    const { debt_id, amount_paid, payment_method } = await request.json();

    if (!debt_id) {
      return NextResponse.json({ success: false, error: 'معرف الدين مطلوب' }, { status: 400 });
    }
    if (!amount_paid || amount_paid <= 0) {
      return NextResponse.json({ success: false, error: 'المبلغ المدفوع يجب أن يكون أكبر من صفر' }, { status: 400 });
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

    const [debt] = await sql`
      SELECT * FROM debts WHERE id = ${debt_id} AND store_id = ${storeId}
    `;
    
    if (!debt) {
      return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    }
    if (debt.status === 'paid') {
      return NextResponse.json({ success: false, error: 'تم دفع هذا الدين بالكامل' }, { status: 400 });
    }

    const totalAmount = parseFloat(debt.total_amount) || 0;
    const amountPaidSoFar = parseFloat(debt.amount_paid) || 0;
    const remaining = totalAmount - amountPaidSoFar;
    const amountToPay = parseFloat(amount_paid) || 0;
    
    if (amountToPay > remaining) {
      return NextResponse.json({ 
        success: false, 
        error: `المبلغ لا يمكن أن يتجاوز ${remaining.toFixed(3)} د.ت` 
      }, { status: 400 });
    }

    // ✅ FIX: received_by references employees(id), so only set for employees
    const receivedBy = userType === 'employee' ? userId : null;

    await sql`
      INSERT INTO debt_payments (
        debt_id, 
        amount_paid, 
        payment_method, 
        received_by
      ) VALUES (
        ${debt_id}, 
        ${amountToPay}, 
        ${payment_method || 'cash'}, 
        ${receivedBy}    -- ✅ NULL for managers
      )
    `;
    
    const newAmountPaid = amountPaidSoFar + amountToPay;
    const newRemaining = totalAmount - newAmountPaid;
    const newStatus = newRemaining <= 0 ? 'paid' : 'active';
    
    await sql`
      UPDATE debts 
      SET 
        amount_paid = ${newAmountPaid},
        status = ${newStatus}
      WHERE id = ${debt_id}
    `;

    const [updated] = await sql`
      SELECT * FROM debts WHERE id = ${debt_id}
    `;
    
    return NextResponse.json({ 
      success: true, 
      message: 'تم تسجيل الدفعة بنجاح',
      debt: updated 
    });
    
  } catch (error: any) {
    console.error('Debt pay error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في الخادم' 
    }, { status: 500 });
  }
}