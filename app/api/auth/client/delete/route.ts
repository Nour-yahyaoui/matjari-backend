// app/api/auth/client/delete/route.ts
// ✅ FIXED: Returns proper response for logout

import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth';
import { withTransaction, getFirstRow } from '@/lib/db';

export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { userId, userType } = auth.payload;

    // ✅ Only clients can delete themselves
    if (userType !== 'client') {
      return NextResponse.json({
        success: false,
        error: 'غير مصرح - فقط العملاء يمكنهم حذف حساباتهم'
      }, { status: 403 });
    }

    const sql = neon(process.env.DATABASE_URL!);

    const result = await withTransaction(async (tx) => {
      // ✅ 1. Get client data first
      const clientResult = await tx`
        SELECT id, full_name, phone, store_id FROM clients WHERE id = ${userId}
      `;
      const client = getFirstRow(clientResult);

      if (!client) {
        throw new Error('الحساب غير موجود');
      }

      // ✅ 2. Anonymize orders
      await tx`
        UPDATE orders 
        SET 
          client_id = NULL,
          customer_name = 'عميل محذوف',
          customer_phone = '00000000',
          customer_address = NULL
        WHERE client_id = ${userId}
      `;

      // ✅ 3. Anonymize sales
      await tx`
        UPDATE sales 
        SET 
          client_id = NULL
        WHERE client_id = ${userId}
      `;

      // ✅ 4. Anonymize debts
      await tx`
        UPDATE debts 
        SET 
          client_id = NULL,
          customer_name = 'عميل محذوف',
          customer_phone = '00000000'
        WHERE client_id = ${userId}
      `;

      // ✅ 5. Remove push tokens
      await tx`
        DELETE FROM push_tokens 
        WHERE user_id = ${userId} AND user_type = 'client'
      `;

      // ✅ 6. Remove client sessions
      await tx`
        DELETE FROM client_sessions 
        WHERE client_id = ${userId}
      `;

      // ✅ 7. Delete the client
      await tx`
        DELETE FROM clients 
        WHERE id = ${userId}
      `;

      return { clientName: client.full_name };
    });

    // ✅ Return success with clear message
    return NextResponse.json({
      success: true,
      message: 'تم حذف حسابك بنجاح',
      // ✅ Add a flag to indicate logout is required
      shouldLogout: true
    });

  } catch (error: any) {
    console.error('Client delete account error:', error.message);
    return NextResponse.json({
      success: false,
      error: error.message || 'حدث خطأ في حذف الحساب'
    }, { status: 500 });
  }
}