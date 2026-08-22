// app/api/health/route.ts
import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getRedis } from '@/lib/redis';
import { env } from '@/lib/env';

export async function GET() {
  const checks = {
    database: false,
    redis: false,
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
  };

  try {
    const sql = getDb();
    await sql`SELECT 1`;
    checks.database = true;
  } catch (error) {
    // Database check failed
  }

  try {
    const redis = getRedis();
    if (redis) {
      await redis.ping();
      checks.redis = true;
    } else {
      checks.redis = true;
    }
  } catch (error) {
    // Redis check failed
  }

  const isHealthy = checks.database === true;

  return NextResponse.json(
    {
      status: isHealthy ? 'healthy' : 'unhealthy',
      checks,
    },
    { status: isHealthy ? 200 : 503 }
  );
}