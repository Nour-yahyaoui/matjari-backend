// lib/plans.ts
// ✅ Complete plan configuration with feature flags

export type PlanType = 'basic' | 'medium' | 'pro' | 'trial';

export interface PlanFeatures {
  // Core Features
  canSell: boolean;
  canCreateOrders: boolean;
  canViewSales: boolean;
  canViewProducts: boolean;
  canViewStock: boolean;
  
  // Employee Features
  canManageEmployees: boolean;
  canViewEmployeeReports: boolean;
  canTrackEmployeePerformance: boolean;
  
  // Store Features
  canCreateStores: boolean;
  canViewGlobalDashboard: boolean;
  canViewStoreRevenue: boolean;
  canViewStoreProfit: boolean;
  
  // Advanced Features
  canViewFinancials: boolean;
  canManageDebts: boolean;
  canExportReports: boolean;
  canViewAnalytics: boolean;
  
  // Limits
  maxStores: number;
  maxEmployees: number;
  maxProducts: number;
  maxOrdersPerDay: number;
}

export const PLAN_CONFIG: Record<PlanType, PlanFeatures> = {
  // ============================================
  // BASIC PLAN - Just sell, orders, logs
  // ============================================
  basic: {
    // Core - ✅ Yes
    canSell: true,
    canCreateOrders: true,
    canViewSales: true,
    canViewProducts: true,
    canViewStock: true,
    
    // Employee - ❌ No
    canManageEmployees: false,
    canViewEmployeeReports: false,
    canTrackEmployeePerformance: false,
    
    // Store - ❌ No
    canCreateStores: false,
    canViewGlobalDashboard: false,
    canViewStoreRevenue: false,
    canViewStoreProfit: false,
    
    // Advanced - ❌ No
    canViewFinancials: false,
    canManageDebts: false,
    canExportReports: false,
    canViewAnalytics: false,
    
    // Limits
    maxStores: 1,
    maxEmployees: 0,
    maxProducts: 50,
    maxOrdersPerDay: 50,
  },

  // ============================================
  // MEDIUM PLAN - Employees + Reports
  // ============================================
  medium: {
    // Core - ✅ Yes
    canSell: true,
    canCreateOrders: true,
    canViewSales: true,
    canViewProducts: true,
    canViewStock: true,
    
    // Employee - ✅ Yes
    canManageEmployees: true,
    canViewEmployeeReports: true,
    canTrackEmployeePerformance: true,
    
    // Store - ❌ No (still no stores)
    canCreateStores: false,
    canViewGlobalDashboard: false,
    canViewStoreRevenue: false,
    canViewStoreProfit: false,
    
    // Advanced - ✅ Yes (some)
    canViewFinancials: true,
    canManageDebts: true,
    canExportReports: true,
    canViewAnalytics: false,
    
    // Limits
    maxStores: 1,
    maxEmployees: 10,
    maxProducts: 200,
    maxOrdersPerDay: 200,
  },

  // ============================================
  // PRO PLAN - All features, multiple stores
  // ============================================
  pro: {
    // Core - ✅ Yes
    canSell: true,
    canCreateOrders: true,
    canViewSales: true,
    canViewProducts: true,
    canViewStock: true,
    
    // Employee - ✅ Yes
    canManageEmployees: true,
    canViewEmployeeReports: true,
    canTrackEmployeePerformance: true,
    
    // Store - ✅ Yes (all store features)
    canCreateStores: true,
    canViewGlobalDashboard: true,
    canViewStoreRevenue: true,
    canViewStoreProfit: true,
    
    // Advanced - ✅ Yes (all)
    canViewFinancials: true,
    canManageDebts: true,
    canExportReports: true,
    canViewAnalytics: true,
    
    // Limits
    maxStores: 999,
    maxEmployees: 999,
    maxProducts: 9999,
    maxOrdersPerDay: 9999,
  },

  // ============================================
  // TRIAL PLAN - Full features but limited time
  // ============================================
  trial: {
    // All features available during trial
    canSell: true,
    canCreateOrders: true,
    canViewSales: true,
    canViewProducts: true,
    canViewStock: true,
    
    canManageEmployees: true,
    canViewEmployeeReports: true,
    canTrackEmployeePerformance: true,
    
    canCreateStores: false, // ❌ Can't create stores during trial
    canViewGlobalDashboard: false,
    canViewStoreRevenue: false,
    canViewStoreProfit: false,
    
    canViewFinancials: true,
    canManageDebts: true,
    canExportReports: true,
    canViewAnalytics: true,
    
    maxStores: 1,
    maxEmployees: 3,
    maxProducts: 50,
    maxOrdersPerDay: 30,
  },
};

// ============================================
// Helper Functions
// ============================================

export function getPlanFeatures(planType: string): PlanFeatures {
  return PLAN_CONFIG[planType as PlanType] || PLAN_CONFIG.basic;
}

export function isFeatureAllowed(planType: string, feature: keyof PlanFeatures): boolean {
  const features = getPlanFeatures(planType);
  return features[feature] === true;
}

export function getPlanName(planType: string): string {
  const names: Record<string, string> = {
    basic: 'أساسي',
    medium: 'متوسط',
    pro: 'مميز',
    trial: 'تجريبي',
  };
  return names[planType] || planType;
}

export function getPlanPrice(planType: string): number {
  const prices: Record<string, number> = {
    basic: 29,
    medium: 49,
    pro: 99,
    trial: 0,
  };
  return prices[planType] || 0;
}