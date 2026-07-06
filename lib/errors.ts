// lib/errors.ts
// 🔥 PRODUCTION-SAFE ERROR HANDLING - NO INTERNAL DETAILS LEAKED

import { NextResponse } from 'next/server';
import { createLogger } from './logger';

const isDev = process.env.NODE_ENV === 'development';

// ✅ Map error types to user-friendly messages (NO internal details)
const USER_MESSAGES: Record<string, string> = {
  '23505': 'هذا العنصر موجود بالفعل',
  '23503': 'لا يمكن حذف هذا العنصر لأنه مرتبط بعناصر أخرى',
  '42P01': 'حدث خطأ في النظام',
  '42703': 'حدث خطأ في النظام',
  'auth/invalid-credentials': 'بيانات الدخول غير صحيحة',
  'auth/expired': 'انتهت الجلسة',
  'auth/unauthorized': 'غير مصرح',
  'auth/forbidden': 'ليس لديك صلاحية',
  'validation/error': 'بيانات غير صحيحة',
  'stock/insufficient': 'المخزون غير كافي',
  'plan/expired': 'انتهى الاشتراك',
  'not-found': 'العنصر غير موجود',
};

// ✅ Generate unique error ID for tracking (without exposing details)
const generateErrorId = () => {
  return Math.random().toString(36).substring(2, 10).toUpperCase();
};

export const handleError = (error: any, context: string): NextResponse => {
  const errorId = generateErrorId();
  const logger = createLogger(context);

  // ✅ Log internally with sanitized details (NOT in response)
  logger.error(`Error ${errorId}: ${error.message || 'Unknown error'}`, {
    code: error.code,
    status: error.status,
    // ❌ NEVER log stack traces in production
    ...(isDev && { stack: error.stack }),
  });

  // ✅ Determine user-friendly message
  let message = 'حدث خطأ في الخادم. يرجى المحاولة لاحقاً.';
  let status = error.status || 500;

  // ✅ Known error codes
  if (error.code && USER_MESSAGES[error.code]) {
    message = USER_MESSAGES[error.code];
    status = error.code === '23505' ? 409 : 400;
  }

  // ✅ Known error types
  if (error.type && USER_MESSAGES[error.type]) {
    message = USER_MESSAGES[error.type];
    status = error.status || 400;
  }

  // ✅ Validation errors
  if (error.name === 'ZodError') {
    return NextResponse.json(
      {
        success: false,
        error: 'بيانات غير صحيحة',
        errors: error.errors?.map((e: any) => ({
          field: e.path?.join('.') || 'unknown',
          message: e.message,
        })),
      },
      { status: 400 }
    );
  }

  // ✅ Development: include error ID for debugging
  const response: any = {
    success: false,
    error: message,
    ...(isDev && { 
      errorId,
      details: error.message,
      code: error.code,
    }),
  };

  return NextResponse.json(response, { status });
};

export const createError = (
  message: string,
  type: string = 'server-error',
  status: number = 400
): Error => {
  const error = new Error(message) as any;
  error.type = type;
  error.status = status;
  return error;
};