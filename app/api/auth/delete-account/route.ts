// app/api/auth/delete-account/route.ts
// ✅ THE REAL FIX

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { withTransaction } from '@/lib/db';

export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, storeId, userType } = auth.payload;
    const sql = neon(process.env.DATABASE_URL!);

    await withTransaction(async (tx) => {
      // ✅ DELETE SALES FIRST (removes manager_id references)
      await tx`DELETE FROM sales WHERE store_id = ${storeId}`;
      
      // ✅ NOW DELETE EVERYTHING ELSE
      await tx`DELETE FROM debt_payments WHERE debt_id IN (SELECT id FROM debts WHERE store_id = ${storeId})`;
      await tx`DELETE FROM sale_payments WHERE store_id = ${storeId}`;
      await tx`DELETE FROM stock_movements WHERE store_id = ${storeId}`;
      await tx`DELETE FROM losses WHERE store_id = ${storeId}`;
      await tx`DELETE FROM debts WHERE store_id = ${storeId}`;
      await tx`DELETE FROM order_items WHERE store_id = ${storeId}`;
      await tx`DELETE FROM order_status_history WHERE store_id = ${storeId}`;
      await tx`DELETE FROM orders WHERE store_id = ${storeId}`;
      await tx`DELETE FROM stock_batches WHERE store_id = ${storeId}`;
      await tx`DELETE FROM products WHERE store_id = ${storeId}`;
      await tx`DELETE FROM employees WHERE store_id = ${storeId}`;
      await tx`DELETE FROM clients WHERE store_id = ${storeId}`;
      await tx`DELETE FROM store_order_settings WHERE store_id = ${storeId}`;
      await tx`DELETE FROM store_ownership WHERE store_id = ${storeId}`;
      await tx`DELETE FROM push_tokens WHERE store_id = ${storeId}`;
      await tx`DELETE FROM audit_logs WHERE store_id = ${storeId}`;
      await tx`DELETE FROM daily_financials WHERE store_id = ${storeId}`;
      await tx`DELETE FROM plan_payments WHERE store_id = ${storeId}`;
      await tx`DELETE FROM subscription_orders WHERE store_id = ${storeId}`;
      await tx`UPDATE renewal_codes SET is_used = false, used_by_store_id = NULL WHERE used_by_store_id = ${storeId}`;
      
      // ✅ NOW DELETE THE MANAGER (sales are already gone)
      if (userType === 'manager') {
        await tx`DELETE FROM managers WHERE id = ${userId}`;
      }
      
      // ✅ FINALLY DELETE THE STORE
      await tx`DELETE FROM stores WHERE id = ${storeId}`;
    });

    return NextResponse.json({
      success: true,
      message: '✅ تم حذف الحساب وجميع البيانات المرتبطة به بنجاح'
    });

  } catch (error: any) {
    console.error('Delete account error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في حذف الحساب'
    }, { status: 500 });
  }
}