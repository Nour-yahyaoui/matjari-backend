// lib/audit.ts
// Audit logging for sensitive actions - Production Ready

import { NextRequest } from 'next/server';
import { getDb, getFirstRow, getRows, getCount } from './db';
import { AuthPayload } from './auth';

// ============================================
// 📋 AUDIT ACTIONS CONSTANTS
// ============================================

export const AUDIT_ACTIONS = {
  // Authentication
  LOGIN: 'LOGIN',
  LOGOUT: 'LOGOUT',
  REGISTER: 'REGISTER',
  PASSWORD_CHANGE: 'PASSWORD_CHANGE',
  PASSWORD_RESET: 'PASSWORD_RESET',
  
  // Store Management
  STORE_CREATE: 'STORE_CREATE',
  STORE_UPDATE: 'STORE_UPDATE',
  STORE_DELETE: 'STORE_DELETE',
  STORE_SWITCH: 'STORE_SWITCH',
  
  // Product Management
  PRODUCT_CREATE: 'PRODUCT_CREATE',
  PRODUCT_UPDATE: 'PRODUCT_UPDATE',
  PRODUCT_DELETE: 'PRODUCT_DELETE',
  
  // Order Management
  ORDER_CREATE: 'ORDER_CREATE',
  ORDER_UPDATE: 'ORDER_UPDATE',
  ORDER_CANCEL: 'ORDER_CANCEL',
  ORDER_DELIVER: 'ORDER_DELIVER',
  ORDER_PRICE_SET: 'ORDER_PRICE_SET',
  
  // Sales
  SALE_CREATE: 'SALE_CREATE',
  SALE_UPDATE: 'SALE_UPDATE',
  SALE_DELETE: 'SALE_DELETE',
  
  // Stock
  STOCK_ADD: 'STOCK_ADD',
  STOCK_ADJUST: 'STOCK_ADJUST',
  STOCK_LOSS: 'STOCK_LOSS',
  
  // Debt
  DEBT_CREATE: 'DEBT_CREATE',
  DEBT_UPDATE: 'DEBT_UPDATE',
  DEBT_DELETE: 'DEBT_DELETE',
  DEBT_PAYMENT: 'DEBT_PAYMENT',
  
  // Employee
  EMPLOYEE_CREATE: 'EMPLOYEE_CREATE',
  EMPLOYEE_UPDATE: 'EMPLOYEE_UPDATE',
  EMPLOYEE_DELETE: 'EMPLOYEE_DELETE',
  
  // Client
  CLIENT_CREATE: 'CLIENT_CREATE',
  CLIENT_UPDATE: 'CLIENT_UPDATE',
  CLIENT_DELETE: 'CLIENT_DELETE',
} as const;

export type AuditAction = typeof AUDIT_ACTIONS[keyof typeof AUDIT_ACTIONS];

// ============================================
// 📝 AUDIT LOG INTERFACE
// ============================================

export interface AuditLog {
  storeId: string;
  userId: string;
  userType: string;
  action: AuditAction | string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}

// ============================================
// 🗄️ LOG AUDIT TO DATABASE
// ============================================

export const logAudit = async (log: AuditLog): Promise<void> => {
  try {
    const sql = getDb();
    
    await sql`
      INSERT INTO audit_logs (
        store_id,
        user_id,
        user_type,
        action,
        resource_type,
        resource_id,
        details,
        ip_address,
        user_agent,
        created_at
      ) VALUES (
        ${log.storeId}::UUID,
        ${log.userId}::UUID,
        ${log.userType},
        ${log.action},
        ${log.resourceType},
        ${log.resourceId ? log.resourceId + '::UUID' : null},
        ${log.details ? JSON.stringify(log.details) : null}::JSONB,
        ${log.ipAddress || null},
        ${log.userAgent || null},
        NOW()
      )
    `;
  } catch (error) {
    // ✅ NEVER throw - just log the error so it doesn't break the main operation
    console.error('Failed to log audit:', error);
  }
};

// ============================================
// 🧰 AUDIT MIDDLEWARE
// ============================================

export const audit = async (
  request: NextRequest,
  auth: AuthPayload,
  action: AuditAction | string,
  resourceType: string,
  resourceId?: string,
  details?: Record<string, any>
): Promise<void> => {
  // Skip audit in development if DISABLE_AUDIT is set
  if (process.env.NODE_ENV === 'development' && process.env.DISABLE_AUDIT === 'true') {
    return;
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 
              request.headers.get('x-real-ip') || 
              'unknown';
  
  const userAgent = request.headers.get('user-agent') || 'unknown';
  
  await logAudit({
    storeId: auth.storeId,
    userId: auth.userId,
    userType: auth.userType,
    action,
    resourceType,
    resourceId,
    details,
    ipAddress: ip,
    userAgent,
  });
};

// ============================================
// 🔍 GET AUDIT LOGS (For Managers)
// ============================================

export const getAuditLogs = async (
  storeId: string,
  options: {
    userId?: string;
    action?: AuditAction | string;
    resourceType?: string;
    startDate?: Date;
    endDate?: Date;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{ logs: any[]; total: number }> => {
  try {
    const sql = getDb();
    const { userId, action, resourceType, startDate, endDate, limit = 50, offset = 0 } = options;

    let query = sql`
      SELECT 
        id,
        user_id,
        user_type,
        action,
        resource_type,
        resource_id,
        details,
        ip_address,
        user_agent,
        created_at
      FROM audit_logs
      WHERE store_id = ${storeId}
    `;

    if (userId) {
      query = sql`
        ${query} AND user_id = ${userId}::UUID
      `;
    }

    if (action) {
      query = sql`
        ${query} AND action = ${action}
      `;
    }

    if (resourceType) {
      query = sql`
        ${query} AND resource_type = ${resourceType}
      `;
    }

    if (startDate) {
      query = sql`
        ${query} AND created_at >= ${startDate.toISOString()}::TIMESTAMP
      `;
    }

    if (endDate) {
      query = sql`
        ${query} AND created_at <= ${endDate.toISOString()}::TIMESTAMP
      `;
    }

    // ✅ FIXED: Get total count using getCount helper
    const countResult = await sql`
      SELECT COUNT(*) as total FROM (${query}) as subquery
    `;
    const total = getCount(countResult);

    // ✅ FIXED: Get paginated results using getRows helper
    const logsResult = await sql`
      ${query}
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    const logs = getRows(logsResult);

    return {
      logs,
      total,
    };
  } catch (error) {
    console.error('Failed to get audit logs:', error);
    return { logs: [], total: 0 };
  }
};

// ============================================
// 🧹 CLEANUP OLD AUDIT LOGS
// ============================================

export const cleanupAuditLogs = async (daysToKeep: number = 90): Promise<number> => {
  try {
    const sql = getDb();
    
    const result = await sql`
      DELETE FROM audit_logs 
      WHERE created_at < NOW() - INTERVAL '${daysToKeep} days'
    `;
    
    // ✅ FIXED: Get count from result safely
    const count = getCount(result);
    console.log(`🧹 Cleaned up ${count} old audit logs`);
    return count;
  } catch (error) {
    console.error('Failed to cleanup audit logs:', error);
    return 0;
  }
};