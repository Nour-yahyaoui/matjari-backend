// backend/src/app/api/test/route.ts
import { getDb } from '../../../lib/db';
import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const sql = getDb();
    const result = await sql`
      SELECT 1
    `;
    
    return NextResponse.json({
      success: true,
      message: 'Backend is running!',
      stats: result[0]
    });
  } catch (error: any) {
    return NextResponse.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
}