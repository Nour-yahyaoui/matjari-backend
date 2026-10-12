// lib/nav.ts — single source of truth for navigation (desktop sidebar + mobile drawer)

import type { DictKey } from "./i18n";

export interface NavItem {
  href: string;
  labelKey: DictKey;
  icon: string;
  /** permission key returned by /api/dashboard/stats → permissions */
  permission?: string;
  /** which roles can see it at all */
  roles: Array<"manager" | "employee" | "client">;
  /** shown in the mobile bottom bar */
  bottom?: boolean;
}

export interface NavGroup {
  titleKey: DictKey;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    titleKey: "nav_main",
    items: [
      { href: "/dashboard", labelKey: "dashboard", icon: "gauge", roles: ["manager", "employee"], bottom: true },
      { href: "/pos", labelKey: "pos", icon: "scan", roles: ["manager", "employee"], bottom: true, permission: "canSell" },
    ],
  },
  {
    titleKey: "nav_sales_group",
    items: [
      { href: "/sales", labelKey: "sales", icon: "cart", roles: ["manager", "employee"], bottom: true, permission: "canViewSales" },
      { href: "/orders", labelKey: "orders", icon: "box", roles: ["manager", "employee"], bottom: true, permission: "canViewOrders" },
      { href: "/debts", labelKey: "debts", icon: "wallet", roles: ["manager", "employee"], permission: "canViewDebts" },
    ],
  },
  {
    titleKey: "nav_stock_group",
    items: [
      { href: "/products", labelKey: "products", icon: "tag", roles: ["manager", "employee"], permission: "canViewProducts" },
      { href: "/stock", labelKey: "stock", icon: "layers", roles: ["manager", "employee"], permission: "canViewStock" },
    ],
  },
  {
    titleKey: "nav_manage",
    items: [
      { href: "/employees", labelKey: "employees", icon: "users", roles: ["manager"], permission: "canManageEmployees" },
      { href: "/clients", labelKey: "clients", icon: "heart", roles: ["manager"], permission: "canViewClients" },
      { href: "/financials", labelKey: "financials", icon: "chart", roles: ["manager"], permission: "canViewFinancials" },
      { href: "/stores", labelKey: "stores", icon: "store", roles: ["manager"] },
    ],
  },
  {
    titleKey: "nav_system",
    items: [
      { href: "/settings", labelKey: "settings", icon: "cog", roles: ["manager", "employee", "client"] },
      { href: "/api-console", labelKey: "apiConsole", icon: "terminal", roles: ["manager", "employee", "client"] },
      { href: "/admin", labelKey: "admin", icon: "shield", roles: ["manager", "employee", "client"] },
    ],
  },
];

export const ALL_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);
export const BOTTOM_ITEMS: NavItem[] = ALL_ITEMS.filter((i) => i.bottom).slice(0, 4);
