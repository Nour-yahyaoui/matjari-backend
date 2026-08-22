// lib/env.ts
// Environment variables validation with Zod
// ✅ PRODUCTION HARDENED: fails fast on missing/weak secrets, no insecure defaults

import { z } from 'zod';

// ============================================
// 📋 ENVIRONMENT SCHEMA
// ============================================

const EnvSchema = z
  .object({
    DATABASE_URL: z.string().url('DATABASE_URL must be a valid URL'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    REDIS_URL: z.string().url().optional(),
    EXPO_ACCESS_TOKEN: z.string().optional(),
    ALLOWED_ORIGINS: z.string().min(1, 'ALLOWED_ORIGINS must be set (comma-separated list, no wildcards)'),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
    LOG_DIR: z.string().default('logs'),
    API_URL: z.string().url().optional(),
    IMGBB_API_KEY: z.string().optional(),
    JWT_REFRESH_SECRET: z.string().optional(),
    // ✅ Admin credentials are now required — no hardcoded fallback anywhere in the app
    ADMIN_PHONE: z.string().min(6, 'ADMIN_PHONE must be set'),
    ADMIN_PASSWORD: z.string().min(12, 'ADMIN_PASSWORD must be at least 12 characters'),
  })
  .superRefine((data, ctx) => {
    // ✅ Reject known-weak / placeholder secrets outright, in every environment
    const weakSecrets = ['your-secret-key', 'admin-secret-key', 'changeme', 'secret', 'password'];
    if (weakSecrets.includes(data.JWT_SECRET.toLowerCase())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['JWT_SECRET'], message: 'JWT_SECRET is a known placeholder value — set a real random secret' });
    }
    if (weakSecrets.includes(data.ADMIN_PASSWORD.toLowerCase()) || data.ADMIN_PASSWORD === 'fac@axios') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ADMIN_PASSWORD'], message: 'ADMIN_PASSWORD is a known placeholder value — set a real strong password' });
    }
    if (data.NODE_ENV === 'production' && data.ALLOWED_ORIGINS.includes('*')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ALLOWED_ORIGINS'], message: 'Wildcard origins are not allowed in production' });
    }
  });

// ============================================
// ✅ Parse environment with proper Zod error handling — throws and stops boot
// ============================================

const parseEnv = () => {
  try {
    return EnvSchema.parse(process.env);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = error.issues.map((issue) => {
        const path = issue.path.join('.') || 'root';
        return `  - ${path}: ${issue.message}`;
      });
      // eslint-disable-next-line no-console
      console.error(`❌ Environment validation failed:\n${issues.join('\n')}`);
      throw new Error(`Environment validation failed:\n${issues.join('\n')}`);
    }
    throw error;
  }
};

export const env = parseEnv();

// ============================================
// 🧰 ENVIRONMENT HELPERS
// ============================================

export const isProduction = env.NODE_ENV === 'production';
export const isDevelopment = env.NODE_ENV === 'development';
export const isTest = env.NODE_ENV === 'test';

// ============================================
// 🔧 GET ENV VARIABLE WITH TYPE
// ============================================

export function getEnv<T>(key: string, defaultValue?: T): T | undefined {
  const value = process.env[key];
  if (value === undefined) {
    return defaultValue;
  }
  if (value.startsWith('{') || value.startsWith('[')) {
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as unknown as T;
    }
  }
  return value as unknown as T;
}
