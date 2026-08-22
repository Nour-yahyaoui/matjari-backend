// lib/logger.ts
// Structured logging - NEVER log raw errors in production

import winston from 'winston';
import path from 'path';

const isDev = process.env.NODE_ENV === 'development';
const logDir = process.env.LOG_DIR || 'logs';

// ✅ Define sensitive keys to NEVER log
const SENSITIVE_KEYS = ['password', 'token', 'access_code', 'authorization', 'cookie', 'secret', 'key'];

// ✅ Sanitize objects before logging
const sanitize = (obj: any): any => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitize);
  
  const sanitized: any = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.some(k => key.toLowerCase().includes(k))) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object') {
      sanitized[key] = sanitize(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
};

// ✅ Winston configuration
const logger = winston.createLogger({
  level: isDev ? 'debug' : 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: false }),
    winston.format.json(),
  ),
  defaultMeta: { 
    service: 'store-api',
    environment: process.env.NODE_ENV || 'development',
  },
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, 'error.log'),
      level: 'error',
      maxsize: 5242880,
      maxFiles: 5,
    }),
    new winston.transports.File({
      filename: path.join(logDir, 'combined.log'),
      maxsize: 5242880,
      maxFiles: 5,
    }),
  ],
});

// Console logging - ONLY in development
if (isDev) {
  logger.add(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.timestamp({ format: 'HH:mm:ss' }),
        winston.format.printf(({ timestamp, level, message, context, ...meta }) => {
          const contextStr = context ? `[${context}]` : '';
          const sanitizedMeta = sanitize(meta);
          const metaStr = Object.keys(sanitizedMeta).length ? ` ${JSON.stringify(sanitizedMeta)}` : '';
          return `${timestamp} ${level} ${contextStr} ${message}${metaStr}`;
        })
      ),
    })
  );
}

// ============================================
// ✅ PUBLIC LOGGING API (Safe for Production)
// ============================================

export const createLogger = (context: string) => {
  return {
    info: (message: string, meta?: any) => {
      logger.info(message, { context, ...sanitize(meta) });
    },
    warn: (message: string, meta?: any) => {
      logger.warn(message, { context, ...sanitize(meta) });
    },
    error: (message: string, meta?: any) => {
      const errorMeta = sanitize(meta || {});
      delete errorMeta.stack;
      delete errorMeta.details;
      logger.error(message, { context, ...errorMeta });
    },
    debug: (message: string, meta?: any) => {
      if (isDev) {
        logger.debug(message, { context, ...sanitize(meta) });
      }
    },
  };
};

export default logger;