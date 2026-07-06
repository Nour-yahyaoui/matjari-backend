// app/api/sale-delete/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../lib/auth';

export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    const { sale_id } = await request.json();

    if (!sale_id) {
      return NextResponse.json({ success: false, error: 'معرف البيع مطلوب' }, { status: 400 });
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

    // Get the sale
    const [sale] = await sql`
      SELECT * FROM sales WHERE id = ${sale_id} AND store_id = ${storeId}
    `;

    if (!sale) {
      return NextResponse.json({ success: false, error: 'البيع غير موجود' }, { status: 404 });
    }

    // ✅ Check if this sale has a debt
    const [debt] = await sql`
      SELECT * FROM debts WHERE sale_id = ${sale_id} AND store_id = ${storeId}
    `;

    // ✅ If debt exists, keep it and remove sale reference
    if (debt) {
      await sql`
        UPDATE debts 
        SET 
          sale_id = NULL,
          notes = CONCAT(
            COALESCE(notes, ''),
            ' (تم حذف عملية البيع المرتبطة)'
          ),
          updated_at = NOW()
        WHERE id = ${debt.id}
      `;

      console.log(`✅ Debt ${debt.id} kept, sale reference removed`);
    }

    // ✅ Return items to stock
    await sql`
      UPDATE stock_batches 
      SET current_quantity = current_quantity + ${sale.quantity_sold}
      WHERE id = ${sale.batch_id}
    `;

    // ✅ Delete the sale
    await sql`
      DELETE FROM sales WHERE id = ${sale_id}
    `;

    return NextResponse.json({
      success: true,
      message: debt 
        ? 'تم حذف البيع. تم الاحتفاظ بالدين المرتبط (تم إزالة الربط بالبيع).' 
        : 'تم حذف البيع وإرجاع المخزون'
    });

  } catch (error: any) {
    console.error('Sale delete error:', error.message);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'حدث خطأ في حذف البيع' 
    }, { status: 500 });
  }
}