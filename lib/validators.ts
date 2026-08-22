// lib/validators.ts
// Zod validation schemas for all API endpoints

import { z } from 'zod';

// ============================================
// PHONE VALIDATION
// ============================================

export const PhoneSchema = z.string()
  .regex(/^\+216\d{8}$/, 'صيغة الهاتف: +216XXXXXXXX');

// ============================================
// EMAIL VALIDATION
// ============================================

export const EmailSchema = z.string()
  .email('صيغة البريد الإلكتروني غير صحيحة')
  .optional()
  .or(z.literal(''));

// ============================================
// NAME VALIDATION
// ============================================

export const NameSchema = z.string()
  .min(2, 'الاسم يجب أن يكون 2 أحرف على الأقل')
  .max(100, 'الاسم يجب أن لا يتجاوز 100 حرف');

// ============================================
// PASSWORD VALIDATION
// ============================================

export const PasswordSchema = z.string()
  .min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');

// ============================================
// QUANTITY VALIDATION
// ============================================

export const QuantitySchema = z.number()
  .int('الكمية يجب أن تكون عدد صحيح')
  .positive('الكمية يجب أن تكون أكبر من صفر');

// ============================================
// PRICE VALIDATION
// ============================================

export const PriceSchema = z.number()
  .positive('السعر يجب أن يكون أكبر من صفر');

export const PriceOptionalSchema = z.number()
  .min(0, 'السعر لا يمكن أن يكون سالب')
  .optional();

// ============================================
// ACCESS CODE VALIDATION
// ============================================

export const AccessCodeSchema = z.string()
  .regex(/^\d{6}$/, 'رمز الدخول يجب أن يكون 6 أرقام');

// ============================================
// LOGIN SCHEMAS
// ============================================

export const LoginSchema = z.object({
  login_type: z.enum(['manager', 'employee', 'client']),
  phone: PhoneSchema,
  password: z.string().optional(),
  access_code: AccessCodeSchema.optional(),
});

export const ManagerLoginSchema = z.object({
  login_type: z.literal('manager'),
  phone: PhoneSchema,
  password: PasswordSchema,
});

export const EmployeeLoginSchema = z.object({
  login_type: z.literal('employee'),
  phone: PhoneSchema,
  access_code: AccessCodeSchema,
});

export const ClientLoginSchema = z.object({
  login_type: z.literal('client'),
  phone: PhoneSchema,
  password: PasswordSchema,
});

// ============================================
// STORE SCHEMAS
// ============================================

export const CreateStoreSchema = z.object({
  store_name: NameSchema,
  owner_name: NameSchema,
  phone: PhoneSchema,
  password: PasswordSchema,
  email: EmailSchema,
  address: z.string().optional(),
});

export const StoreSettingsSchema = z.object({
  orders_enabled: z.boolean().default(false),
  min_order_amount: z.number().min(0).default(0),
  delivery_fee: z.number().min(0).default(0),
  is_accepting_orders: z.boolean().default(true),
  order_cutoff_time: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).optional(),
  estimated_prep_time: z.number().int().min(0).optional(),
});

// ============================================
// PRODUCT SCHEMAS
// ============================================

export const CreateProductSchema = z.object({
  name: NameSchema,
  initial_quantity: z.number().int().min(0).default(0),
  cost_price: PriceSchema,
  barcode: z.string().optional(),
  category: z.string().optional(),
  min_stock_alert: z.number().int().min(0).default(5),
});

export const UpdateProductSchema = z.object({
  name: NameSchema.optional(),
  image_url: z.string().url().optional(),
  barcode: z.string().optional(),
  category: z.string().optional(),
  min_stock_alert: z.number().int().min(0).optional(),
});

// ============================================
// ORDER SCHEMAS
// ============================================

export const OrderItemSchema = z.object({
  product_id: z.string().uuid().optional(),
  product_name: z.string().min(1),
  quantity: z.number().int().positive(),
  unit_price: PriceOptionalSchema.default(0),
});

export const CreateOrderSchema = z.object({
  customer_name: NameSchema,
  customer_phone: PhoneSchema,
  customer_address: z.string().optional(),
  items: z.array(OrderItemSchema).min(1, 'أضف منتجات إلى الطلب'),
  store_id: z.string().uuid().optional(),
  delivery_fee: z.number().min(0).default(0),
  notes: z.string().optional(),
});

export const FlatOrderSchema = z.object({
  customer_name: NameSchema,
  customer_phone: PhoneSchema,
  customer_address: z.string().optional(),
  items: z.array(OrderItemSchema).min(1, 'أضف منتجات إلى الطلب'),
  notes: z.string().optional(),
  delivery_fee: z.number().min(0).default(0),
});

export const OrderPriceSchema = z.object({
  items: z.array(z.object({
    id: z.string().uuid(),
    unit_price: PriceSchema,
  })),
  delivery_fee: z.number().min(0).default(0),
});

export const OrderStatusSchema = z.object({
  order_id: z.string().uuid(),
  status: z.enum(['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled']),
});

// ============================================
// SALE SCHEMAS
// ============================================

export const CreateSaleSchema = z.object({
  product_id: z.string().uuid(),
  quantity: z.number().int().positive(),
  selling_price: PriceSchema,
});

export const UpdateSaleSchema = z.object({
  sale_id: z.string().uuid(),
  quantity_sold: z.number().int().positive(),
  selling_price: PriceSchema,
});

// ============================================
// DEBT SCHEMAS
// ============================================

export const CreateDebtSchema = z.object({
  customer_name: NameSchema,
  customer_phone: z.string().optional(),
  total_amount: PriceSchema,
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sale_id: z.string().uuid().optional(),
  notes: z.string().optional(),
});

export const UpdateDebtSchema = z.object({
  debt_id: z.string().uuid(),
  customer_name: NameSchema,
  customer_phone: z.string().optional(),
  total_amount: PriceSchema,
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().optional(),
});

export const DebtPaymentSchema = z.object({
  debt_id: z.string().uuid(),
  amount_paid: PriceSchema,
  payment_method: z.enum(['cash', 'card', 'transfer', 'flouci']).default('cash'),
});

// ============================================
// EMPLOYEE SCHEMAS
// ============================================

export const CreateEmployeeSchema = z.object({
  full_name: NameSchema,
  phone: PhoneSchema,
  access_code: AccessCodeSchema,
  daily_salary: z.number().min(0).default(0),
});

// ============================================
// CLIENT SCHEMAS
// ============================================

export const ClientRegisterSchema = z.object({
  full_name: NameSchema,
  phone: PhoneSchema,
  password: PasswordSchema,
  email: EmailSchema,
  address: z.string().optional(),
});

// ============================================
// STOCK SCHEMAS
// ============================================

export const AddStockSchema = z.object({
  product_id: z.string().uuid(),
  cost_price: PriceSchema,
  quantity: z.number().int().positive(),
});

export const DamageStockSchema = z.object({
  product_id: z.string().uuid(),
  batch_id: z.string().uuid().optional(),
  quantity: z.number().int().positive(),
  reason: z.enum(['damaged', 'stolen', 'lost', 'expired', 'other']),
  notes: z.string().optional(),
});