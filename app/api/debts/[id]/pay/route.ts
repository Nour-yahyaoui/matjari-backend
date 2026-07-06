// app/api/debts/[id]/pay/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const { amount_paid, payment_method } = await request.json();

    if (!amount_paid || amount_paid <= 0) {
      return NextResponse.json({ success: false, error: 'المبلغ المدفوع مطلوب' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    const [debt] = await sql`SELECT * FROM debts WHERE id = ${params.id} AND store_id = ${storeId}`;
    if (!debt) return NextResponse.json({ success: false, error: 'الدين غير موجود' }, { status: 404 });
    if (debt.status === 'paid') return NextResponse.json({ success: false, error: 'تم دفع هذا الدين بالكامل' }, { status: 400 });

    await sql`INSERT INTO debt_payments (debt_id, amount_paid, payment_method, received_by) VALUES (${params.id}, ${amount_paid}, ${payment_method || 'cash'}, ${userId})`;
    await sql`UPDATE debts SET amount_paid = amount_paid + ${amount_paid}, updated_at = NOW() WHERE id = ${params.id}`;

    const [updated] = await sql`SELECT * FROM debts WHERE id = ${params.id}`;

    return NextResponse.json({ success: true, debt: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}