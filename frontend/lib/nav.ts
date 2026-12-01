// lib/nav.ts — simplified navigation for non-technical users
// Primary items (always visible) + "More" for the rest

import type { DictKey } from "./i18n";

export interface NavItem {
  href: string;
  labelKey: DictKey;
  icon: string;
  permission?: string;
  roles: Array<"manager" | "employee">;
}

// The 4-5 things the seller does every day. Always visible in the sidebar.
export const PRIMARY_NAV: NavItem[] = [
  { href: "/pos", labelKey: "pos", icon: "scan", roles: ["manager", "employee"], permission: "canSell" },
  { href: "/products", labelKey: "products", icon: "tag", roles: ["manager", "employee"], permission: "canViewProducts" },
  { href: "/stock", labelKey: "stock", icon: "layers", roles: ["manager", "employee"], permission: "canViewStock" },
  { href: "/debts", labelKey: "debts", icon: "wallet", roles: ["manager", "employee"], permission: "canViewDebts" },
];

// Everything else — tucked behind "More" so users aren't overwhelmed.
export const MORE_NAV: NavItem[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: "gauge", roles: ["manager", "employee"] },
  { href: "/sales", labelKey: "sales", icon: "cart", roles: ["manager", "employee"], permission: "canViewSales" },
  { href: "/orders", labelKey: "orders", icon: "box", roles: ["manager", "employee"], permission: "canViewOrders" },
  { href: "/employees", labelKey: "employees", icon: "users", roles: ["manager"], permission: "canManageEmployees" },
  { href: "/financials", labelKey: "financials", icon: "chart", roles: ["manager"], permission: "canViewFinancials" },
  { href: "/stores", labelKey: "stores", icon: "store", roles: ["manager"] },
  { href: "/settings", labelKey: "settings", icon: "cog", roles: ["manager", "employee"] },
];

// Legacy shape kept for code that still iterates NAV.
export const NAV = [
  { titleKey: "nav_main" as DictKey, items: PRIMARY_NAV },
  { titleKey: "nav_more" as DictKey, items: MORE_NAV },
];

export const ALL_ITEMS: NavItem[] = [...PRIMARY_NAV, ...MORE_NAV];
// Bottom mobile bar: the same 4 primary items
export const BOTTOM_ITEMS: NavItem[] = PRIMARY_NAV.slice(0, 4);
