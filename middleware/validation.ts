// middleware/validation.ts
// Request validation middleware with Zod

import { NextRequest, NextResponse } from 'next/server';
import { ZodSchema, ZodError } from 'zod';

export interface ValidationResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  errors?: Record<string, string[]>;
}

// ============================================
// VALIDATE REQUEST BODY
// ============================================

export async function validateRequest<T>(
  request: NextRequest,
  schema: ZodSchema<T>,
  handler: (data: T, request: NextRequest) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    const body = await request.json();
    const validated = schema.parse(body);
    return await handler(validated, request);
  } catch (error: any) {
    if (error instanceof ZodError) {
      const errors: Record<string, string[]> = {};
      for (const issue of error.issues) {
        const path = issue.path.join('.');
        if (!errors[path]) errors[path] = [];
        errors[path].push(issue.message);
      }
      
      return NextResponse.json(
        {
          success: false,
          error: 'بيانات غير صحيحة',
          errors,
        },
        { status: 400 }
      );
    }
    
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'حدث خطأ في التحقق',
      },
      { status: 400 }
    );
  }
}

// ============================================
// VALIDATE QUERY PARAMETERS
// ============================================

export async function validateQuery<T>(
  request: NextRequest,
  schema: ZodSchema<T>,
  handler: (data: T, request: NextRequest) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    const url = new URL(request.url);
    const params: Record<string, string> = {};
    
    for (const [key, value] of url.searchParams.entries()) {
      params[key] = value;
    }
    
    const validated = schema.parse(params);
    return await handler(validated, request);
  } catch (error: any) {
    if (error instanceof ZodError) {
      const errors: Record<string, string[]> = {};
      for (const issue of error.issues) {
        const path = issue.path.join('.');
        if (!errors[path]) errors[path] = [];
        errors[path].push(issue.message);
      }
      
      return NextResponse.json(
        {
          success: false,
          error: 'بيانات غير صحيحة',
          errors,
        },
        { status: 400 }
      );
    }
    
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'حدث خطأ في التحقق',
      },
      { status: 400 }
    );
  }
}

// ============================================
// VALIDATE REQUEST WITH AUTH
// ============================================

import { verifyAuth } from '../lib/auth';

export async function validateWithAuth<T>(
  request: NextRequest,
  schema: ZodSchema<T>,
  handler: (data: T, auth: any, request: NextRequest) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    // Verify auth
    const auth = await verifyAuth(request);
    if (!auth.success) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status || 401 }
      );
    }

    // ✅ Store isolation is enforced by the handler filtering queries on
    // auth.payload.storeId — see note in middleware/store-context.ts for why
    // per-request session RLS was removed (it never worked against the HTTP
    // driver in the first place).

    // Validate body
    const body = await request.json();
    const validated = schema.parse(body);
    
    return await handler(validated, auth.payload, request);
  } catch (error: any) {
    if (error instanceof ZodError) {
      const errors: Record<string, string[]> = {};
      for (const issue of error.issues) {
        const path = issue.path.join('.');
        if (!errors[path]) errors[path] = [];
        errors[path].push(issue.message);
      }
      
      return NextResponse.json(
        {
          success: false,
          error: 'بيانات غير صحيحة',
          errors,
        },
        { status: 400 }
      );
    }
    
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'حدث خطأ في الخادم',
      },
      { status: 500 }
    );
  }
}

// ============================================
// VALIDATE STORE ACCESS
// ============================================

export async function validateStoreAccess(
  request: NextRequest,
  storeId: string
): Promise<{ success: boolean; error?: string }> {
  const auth = await verifyAuth(request);
  if (!auth.success) {
    return { success: false, error: auth.error };
  }

  // Client can access any store (for order placement)
  if (auth.payload!.userType === 'client') {
    return { success: true };
  }

  // Manager/Employee must have matching storeId
  if (auth.payload!.storeId !== storeId) {
    return { success: false, error: 'غير مصرح بالوصول إلى هذا المتجر' };
  }

  return { success: true };
}

// ============================================
// HELPER: GET VALIDATION ERRORS
// ============================================

export function formatZodErrors(error: ZodError): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.');
    if (!errors[path]) errors[path] = [];
    errors[path].push(issue.message);
  }
  return errors;
}

// ============================================
// HELPER: CREATE VALIDATION RESPONSE
// ============================================

export function validationErrorResponse(
  error: ZodError
): NextResponse {
  const errors = formatZodErrors(error);
  return NextResponse.json(
    {
      success: false,
      error: 'بيانات غير صحيحة',
      errors,
    },
    { status: 400 }
  );
}

export function successResponse<T>(
  data: T,
  message?: string,
  status: number = 200
): NextResponse {
  return NextResponse.json(
    {
      success: true,
      message: message || 'تم بنجاح',
      ...data,
    },
    { status }
  );
}

export function errorResponse(
  error: string,
  status: number = 400,
  details?: any
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error,
      ...(details && { details }),
    },
    { status }
  );
}