// lib/env.ts
// Environment variables validation with Zod

import { z } from 'zod';

// ============================================
// 📋 ENVIRONMENT SCHEMA
// ============================================

const EnvSchema = z.object({
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid URL'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  REDIS_URL: z.string().url().optional(),
  EXPO_ACCESS_TOKEN: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  LOG_DIR: z.string().default('logs'),
  API_URL: z.string().url().optional(),
  IMGBB_API_KEY: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
});

// ============================================
// ✅ FIXED: Parse environment with proper Zod error handling
// ============================================

const parseEnv = () => {
  try {
    return EnvSchema.parse(process.env);
  } catch (error) {
    if (error instanceof z.ZodError) {
      // ✅ FIXED: Access error.issues (not error.errors)
      const issues = error.issues.map((issue) => {
        const path = issue.path.join('.') || 'root';
        return `  - ${path}: ${issue.message}`;
      });
      throw new Error(`❌ Environment validation failed:\n${issues.join('\n')}`);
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
// ✅ VALIDATE REQUIRED ENV VARIABLES
// ============================================

export const validateEnv = (): void => {
  const required = [
    'DATABASE_URL',
    'JWT_SECRET',
  ];

  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    console.warn('⚠️ Missing required environment variables:');
    missing.forEach((key) => console.warn(`  - ${key}`));
  }

  // Warn about short JWT_SECRET
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) {
    console.warn('⚠️ JWT_SECRET is less than 32 characters. This is insecure.');
  }

  // Warn about default values in production
  if (isProduction) {
    if (process.env.JWT_SECRET === 'your-secret-key') {
      console.error('❌ Cannot use default JWT_SECRET in production!');
      process.exit(1);
    }
  }
};

// ============================================
// 🔧 GET ENV VARIABLE WITH TYPE
// ============================================

export function getEnv<T>(key: string, defaultValue?: T): T | undefined {
  const value = process.env[key];
  if (value === undefined) {
    return defaultValue;
  }
  // Try to parse JSON if it looks like JSON
  if (value.startsWith('{') || value.startsWith('[')) {
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as unknown as T;
    }
  }
  return value as unknown as T;
}