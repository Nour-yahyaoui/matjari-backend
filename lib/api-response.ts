// lib/api-response.ts
import { NextResponse } from 'next/server';

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
  meta?: {
    count: number;
    total: number;
    limit: number;
    offset?: number;
    page?: number;
    pages?: number;
  };
  fromCache?: boolean;
}

export const successResponse = <T>(
  data: T,
  options?: {
    message?: string;
    meta?: ApiResponse['meta'];
    status?: number;
    fromCache?: boolean;
  }
): NextResponse => {
  const { message, meta, status = 200, fromCache } = options || {};

  const response: ApiResponse<T> = {
    success: true,
    message: message || 'تم بنجاح',
    data,
    ...(meta && { meta }),
    ...(fromCache && { fromCache: true }),
  };

  return NextResponse.json(response, { status });
};

export const errorResponse = (
  error: string,
  status: number = 400,
  details?: any
): NextResponse => {
  const isDev = process.env.NODE_ENV === 'development';

  const response: ApiResponse = {
    success: false,
    error,
    ...(isDev && details && { details }),
  };

  return NextResponse.json(response, { status });
};

export const paginatedResponse = <T>(
  data: T[],
  total: number,
  options: {
    limit: number;
    offset?: number;
    page?: number;
    message?: string;
  }
): NextResponse => {
  const { limit, offset, page, message } = options;
  const count = data.length;
  const pages = Math.ceil(total / limit);

  return NextResponse.json({
    success: true,
    message: message || 'تم بنجاح',
    data,
    meta: {
      count,
      total,
      limit,
      pages,
      ...(offset !== undefined && { offset }),
      ...(page !== undefined && { page }),
    },
  });
};

export const noContentResponse = (): NextResponse => {
  return new NextResponse(null, { status: 204 });
};