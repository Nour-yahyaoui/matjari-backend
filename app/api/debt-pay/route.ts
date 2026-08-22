// app/api/debt-pay/route.ts
// ✅ FIXED: Removed stock_movement for debt payment (not needed)

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';
import { withTransaction, getFirstRow } from '../../../lib/db';
import { rateLimit } from '../../../lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;

    // ✅ Rate limit money-moving actions per user (previously unlimited)
    const rc = await rateLimit(`debt-pay:${userId}`, 60_000, 20);
    if (!rc.allowed) {
      return NextResponse.json({ success: false, error: 'محاولات كثيرة، حاول لاحقاً' }, { status: 429 });
    }
    const { debt_id, amount_paid, payment_method } = await request.json();

    if (!debt_id || !amount_paid || amount_paid <= 0) {
      return NextResponse.json({
        success: false,
        error: 'المبلغ المدفوع مطلوب'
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

    const result = await withTransaction(async (tx) => {
      // ✅ Get debt
      const debtResult = await tx`
        SELECT * FROM debts WHERE id = ${debt_id} AND store_id = ${storeId}
      `;
      const debt = getFirstRow(debtResult);

      if (!debt) {
        throw new Error('الدين غير موجود');
      }

      if (debt.status === 'paid') {
        throw new Error('تم دفع هذا الدين بالكامل');
      }

      const totalAmount = parseFloat(debt.total_amount) || 0;
      const amountPaidSoFar = parseFloat(debt.amount_paid) || 0;
      const remaining = totalAmount - amountPaidSoFar;
      const amountToPay = parseFloat(amount_paid) || 0;

      if (amountToPay > remaining) {
        throw new Error(`المبلغ لا يمكن أن يتجاوز ${remaining.toFixed(3)} د.ت`);
      }

      // ✅ Insert debt payment
      const receivedBy = userType === 'employee' ? userId : null;

      await tx`
        INSERT INTO debt_payments (
          debt_id,
          amount_paid,
          payment_method,
          received_by
        ) VALUES (
          ${debt_id},
          ${amountToPay},
          ${payment_method || 'cash'},
          ${receivedBy}
        )
      `;

      const newAmountPaid = amountPaidSoFar + amountToPay;
      const newRemaining = totalAmount - newAmountPaid;
      const newStatus = newRemaining <= 0 ? 'paid' : 'active';

      await tx`
        UPDATE debts
        SET
          amount_paid = ${newAmountPaid},
          status = ${newStatus},
          updated_at = NOW()
        WHERE id = ${debt_id}
      `;

      // ✅ Update daily financials
      const today = new Date().toISOString().split('T')[0];

      const existingFinancialResult = await tx`
        SELECT id FROM daily_financials
        WHERE store_id = ${storeId} AND date = ${today}::DATE
      `;
      const existingFinancial = getFirstRow(existingFinancialResult);

      if (existingFinancial) {
        await tx`
          UPDATE daily_financials
          SET
            total_revenue = total_revenue + ${amountToPay},
            total_profit = total_profit + ${amountToPay},
            debts_collected = COALESCE(debts_collected, 0) + ${amountToPay},
            updated_at = NOW()
          WHERE store_id = ${storeId} AND date = ${today}::DATE
        `;
      } else {
        await tx`
          INSERT INTO daily_financials (
            store_id,
            date,
            total_revenue,
            total_profit,
            debts_collected,
            created_at,
            updated_at
          ) VALUES (
            ${storeId},
            ${today}::DATE,
            ${amountToPay},
            ${amountToPay},
            ${amountToPay},
            NOW(),
            NOW()
          )
        `;
      }

      // ✅ ✅ ✅ REMOVED: stock_movements insert (causes product_id null error)
      // Debt payments are not stock movements, they are financial transactions
      // The daily_financials update is enough

      const updatedDebtResult = await tx`
        SELECT * FROM debts WHERE id = ${debt_id}
      `;
      const updatedDebt = getFirstRow(updatedDebtResult);

      return { debt: updatedDebt, amountPaid: amountToPay };
    });

    return NextResponse.json({
      success: true,
      message: 'تم تسجيل الدفعة بنجاح',
      debt: result.debt,
      amount_paid: result.amountPaid
    });

  } catch (error: any) {
    console.error('Debt pay error:', error.message);
    return NextResponse.json({
      success: false,
      error: 'حدث خطأ في تسجيل الدفعة'
    }, { status: 500 });
  }
}