// lib/types.ts — core entities, mirroring the backend contracts

export type UserType = "manager" | "employee" | "client";

export interface SessionUser {
  id: string;
  fullName?: string;
  full_name?: string;
  name?: string;
  phone?: string;
  email?: string | null;
  userType: UserType;
  role?: string;
  storeName?: string;
  storeCode?: string | null;
  planType?: string | null;
}

export interface Session {
  token: string;
  user: SessionUser;
  storeId: string;
  planType?: string;
  expiresAt?: string;
}

export interface Product {
  id: string;
  name: string;
  barcode: string | null;
  category: string | null;
  image_url: string | null;
  is_archived: boolean;
  min_stock_alert: number;
  created_at: string;
  updated_at?: string;
  current_stock: number;
  latest_cost_price: number;
  similarity_score?: number;
}

export interface StockBatch {
  id: string;
  store_id: string;
  product_id: string;
  product_name?: string;
  product_category?: string;
  cost_price: number;
  initial_quantity: number;
  current_quantity: number;
  status: "active" | "empty" | "returned";
  supplier: string | null;
  invoice_ref: string | null;
  date_received: string;
  created_at: string;
}

export interface StockMovement {
  id: string;
  store_id: string;
  product_id: string;
  product_name?: string;
  employee_name?: string | null;
  movement_type: string;
  quantity: number;
  reason?: string | null;
  created_at: string;
}

export interface Damage {
  id: string;
  product_id: string;
  product_name?: string;
  quantity: number;
  reason: string;
  notes?: string | null;
  cost_price?: number;
  occurred_at: string;
  created_at?: string;
}

export interface Sale {
  id: string;
  store_id: string;
  product_id: string;
  product_name?: string;
  employee_name?: string;
  quantity_sold: number;
  selling_price: number;
  cost_price?: number;
  total_amount: number;
  profit: number;
  payment_method?: string;
  sold_at: string;
  client_name?: string | null;
  batch_id?: string;
  debt_id?: string | null;
}

export interface Debt {
  id: string;
  store_id: string;
  customer_name: string;
  customer_phone: string | null;
  total_amount: number;
  paid_amount?: number;
  remaining_balance: number;
  status: "active" | "paid" | "overdue" | "cancelled" | "waiting";
  due_date: string | null;
  notes: string | null;
  created_at: string;
  created_by_name?: string;
  created_by_phone?: string;
}

export interface DebtPayment {
  id: string;
  debt_id: string;
  amount_paid: number;
  payment_method: string;
  paid_at: string;
}

export interface Employee {
  id: string;
  store_id: string;
  full_name: string;
  phone: string;
  access_code?: string;
  access_code_masked?: string;
  daily_salary: number;
  is_active: boolean;
  created_at: string;
  last_login_at?: string | null;
  sales_count?: number;
  today_sales?: number;
}

export interface Client {
  id: string;
  store_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
  orders_count?: number;
  total_spent?: number;
}

export interface OrderItem {
  id?: string;
  product_id?: string | null;
  product_name: string;
  quantity: number;
  unit_price?: number;
  total_price?: number;
}

export interface Order {
  id: string;
  store_id: string;
  order_number?: string;
  order_type?: "client" | "flat" | "sub" | string;
  parent_order_id?: string | null;
  customer_name: string;
  customer_phone: string;
  customer_address?: string | null;
  status: string;
  total_amount: number;
  delivery_fee?: number;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
  items?: OrderItem[];
  items_count?: number;
}

export interface Store {
  id: string;
  name: string;
  owner_name?: string;
  phone?: string;
  email?: string | null;
  address?: string | null;
  store_code?: string | null;
  plan_type: string;
  expires_at: string;
  is_active: boolean;
  is_primary?: boolean;
  is_current?: boolean;
  product_count?: number;
  employee_count?: number;
  min_order_amount?: number;
  delivery_fee?: number;
  estimated_prep_time?: number;
  is_accepting_orders?: boolean;
  orders_enabled?: boolean;
  order_cutoff_time?: string | null;
  created_at?: string;
}

export interface DashboardStats {
  products_count: number;
  employees_count: number;
  clients_count: number;
  today_revenue: number;
  today_profit: number;
  today_sales: number;
  pending_orders: number;
  total_debts: number;
  total_salaries: number;
  today_losses: number;
  today_losses_cost: number;
  today_net_profit: number;
  today_gross_profit: number;
}

export interface Permissions {
  canViewDashboard: boolean;
  canViewSales: boolean;
  canViewProducts: boolean;
  canViewOrders: boolean;
  canViewStock: boolean;
  canViewDamage: boolean;
  canSell: boolean;
  canManageStock: boolean;
  canViewDebts: boolean;
  canManageEmployees: boolean;
  canViewReports: boolean;
  canViewFinancials: boolean;
  canExportReports: boolean;
  canCreateStores: boolean;
  canViewGlobalDashboard: boolean;
  canViewAnalytics: boolean;
  canViewClients: boolean;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  count: number;
}
