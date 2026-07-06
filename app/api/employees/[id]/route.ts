// app/api/employees/[id]/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const storeId = auth.payload.storeId as string;
    const { full_name, daily_salary, is_active } = await request.json();
    const sql = neon(process.env.DATABASE_URL!);

    const [employee] = await sql`
      UPDATE employees SET 
        full_name = COALESCE(${full_name}, full_name), 
        daily_salary = COALESCE(${daily_salary}, daily_salary), 
        is_active = COALESCE(${is_active}, is_active), 
        updated_at = NOW() 
      WHERE id = ${params.id} AND store_id = ${storeId} 
      RETURNING id, full_name, phone, daily_salary, is_active
    `;

    if (!employee) return NextResponse.json({ success: false, error: 'الموظف غير موجود' }, { status: 404 });

    return NextResponse.json({ success: true, employee });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}