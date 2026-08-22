// app/api/push-token/route.ts
import { neon } from '@neondatabase/serverless';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '../../../lib/auth';

// ============================================
// SAVE PUSH TOKEN (Direct implementation)
// ============================================
export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const storeId = auth.payload.storeId as string;
    const userId = auth.payload.userId as string;
    const userType = auth.payload.userType as string;
    
    const { token, device_platform } = await request.json();

    if (!token) {
      return NextResponse.json({ success: false, error: 'Push token is required' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    
    // Check if token already exists
    const [existing] = await sql`
      SELECT id FROM push_tokens 
      WHERE token = ${token} AND store_id = ${storeId}
    `;

    if (existing) {
      // Update existing token
      await sql`
        UPDATE push_tokens 
        SET updated_at = NOW() 
        WHERE id = ${existing.id}
      `;
    } else {
      // Insert new token
      await sql`
        INSERT INTO push_tokens (store_id, user_id, user_type, token, device_platform)
        VALUES (${storeId}, ${userId}, ${userType}, ${token}, ${device_platform || 'unknown'})
      `;
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Save push token error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}

// ============================================
// REMOVE PUSH TOKEN (Direct implementation)
// ============================================
export async function DELETE(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { token } = await request.json();
    if (!token) {
      return NextResponse.json({ success: false, error: 'Push token is required' }, { status: 400 });
    }

    const sql = neon(process.env.DATABASE_URL!);
    
    await sql`
      DELETE FROM push_tokens WHERE token = ${token}
    `;

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Remove push token error:', error.message);
    return NextResponse.json({ success: false, error: 'حدث خطأ في الخادم'}, { status: 500 });
  }
}