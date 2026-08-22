// app/api/debts/export/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth, checkPlanExpiry } from '../../../../lib/auth';

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const sql = neon(process.env.DATABASE_URL!);

    const planCheck = await checkPlanExpiry(sql, storeId);
    if (!planCheck.valid) {
      return NextResponse.json({
        success: false,
        error: planCheck.error,
        expired: planCheck.expired || false
      }, { status: 403 });
    }

    const debts = await sql`
      SELECT 
        customer_name,
        customer_phone,
        total_amount,
        amount_paid,
        remaining_balance,
        status,
        due_date,
        created_at,
        notes
      FROM debts 
      WHERE store_id = ${storeId}
      ORDER BY created_at DESC
    `;

    // Create CSV
    let csv = 'العميل,الهاتف,المبلغ,المدفوع,المتبقي,الحالة,تاريخ الاستحقاق,تاريخ الإنشاء,ملاحظات\n';
    
    for (const debt of debts) {
      const row = [
        `"${debt.customer_name || ''}"`,
        `"${debt.customer_phone || ''}"`,
        debt.total_amount || 0,
        debt.amount_paid || 0,
        debt.remaining_balance || 0,
        debt.status || '',
        debt.due_date || '',
        debt.created_at ? new Date(debt.created_at).toLocaleDateString('ar-TN') : '',
        `"${(debt.notes || '').replace(/"/g, '""')}"`
      ];
      csv += row.join(',') + '\n';
    }

    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename=debts-${new Date().toISOString().split('T')[0]}.csv`,
      },
    });

  } catch (error: any) {
    console.error('Export debts error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}