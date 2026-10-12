// lib/mock.ts — stateful demo backend (demo mode)
// Answers the same contracts as the real API, with in-memory Arabic sample data,
// so every screen is fully usable before a backend/database is wired up.

import {
  DEMO_SECOND_STORE_ID,
  DEMO_STORE_ID,
  demoBatches,
  demoClients,
  demoDamages,
  demoDebtPayments,
  demoDebts,
  demoEmployees,
  demoMovements,
  demoOrders,
  demoProducts,
  demoSales,
  demoStores,
} from "./demo-data";
import type { Client, Debt, DebtPayment, Employee, Order, Product, Sale, StockBatch, Store } from "./types";

/* ------------------------------------------------------------------ state */

const db = {
  stores: [...demoStores] as Store[],
  products: [...demoProducts] as Product[],
  batches: [...demoBatches] as StockBatch[],
  sales: [...demoSales] as Sale[],
  debts: [...demoDebts] as Debt[],
  debtPayments: [...demoDebtPayments] as DebtPayment[],
  orders: [...demoOrders] as Order[],
  employees: [...demoEmployees] as Employee[],
  clients: [...demoClients] as Client[],
  damages: [...demoDamages],
  movements: [...demoMovements],
  pushTokens: [] as Array<{ token: string; device_platform: string }>,
};


/* ------------------------------------------------------- demo JWT helpers */
// Demo tokens are real-shaped JWTs (header.payload.sig) so the frontend can read
// userId / storeId / userType / planType exactly like it does with a live token.

function b64url(value: string): string {
  return btoa(unescape(encodeURIComponent(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function demoToken(payload: Record<string, any>): string {
  const header = { alg: "HS256", typ: "JWT" };
  const body = { exp: Math.floor(Date.now() / 1000) + 7 * 86400, ...payload };
  return `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(body))}.demo`;
}

function readToken(token: string | null): Record<string, any> {
  if (!token) return {};
  try {
    const part = token.split(".")[1];
    if (!part) return {};
    const json = decodeURIComponent(escape(atob(part.replace(/-/g, "+").replace(/_/g, "/"))));
    return JSON.parse(json);
  } catch {
    return {};
  }
}

const STORE = () => db.stores.find((s) => s.id === DEMO_STORE_ID)!;
const OTHER = () => db.stores.find((s) => s.id === DEMO_SECOND_STORE_ID)!;

let seq = 9000;
const uid = (prefix: string) => `${prefix}${String(++seq).padStart(4, "0")}-0000-4000-8000-000000000000`;

const money = (n: number) => Math.round(n * 1000) / 1000;
const todayKey = (iso: string) => iso.slice(0, 10);
const TODAY = new Date().toISOString().slice(0, 10);

const storeSales = () => db.sales;

function stock(productId: string) {
  return db.batches
    .filter((b) => b.product_id === productId && b.status === "active")
    .reduce((sum, b) => sum + b.current_quantity, 0);
}

function withStock(product: Product): Product {
  return { ...product, current_stock: stock(product.id) };
}

function stats() {
  const todays = db.sales.filter((s) => todayKey(s.sold_at) === TODAY);
  const revenue = todays.reduce((sum, s) => sum + s.total_amount, 0);
  const profit = todays.reduce((sum, s) => sum + s.profit, 0);
  const losses = db.damages.filter((d) => todayKey(d.occurred_at) === TODAY);
  const debtsTotal = db.debts
    .filter((d) => d.status === "active" || d.status === "overdue" || d.status === "waiting")
    .reduce((sum, d) => sum + d.remaining_balance, 0);
  return {
    products_count: db.products.filter((p) => !p.is_archived).length,
    employees_count: db.employees.filter((e) => e.is_active).length,
    clients_count: db.clients.filter((c) => c.is_active).length,
    today_revenue: money(revenue),
    today_profit: money(profit),
    today_sales: todays.length,
    pending_orders: db.orders.filter((o) => ["pending", "confirmed", "preparing"].includes(o.status)).length,
    total_debts: money(debtsTotal),
    total_salaries: db.employees.filter((e) => e.is_active).reduce((sum, e) => sum + e.daily_salary, 0),
    today_losses: losses.length,
    today_losses_cost: money(losses.reduce((sum, d) => sum + (d.cost_price ?? 0) * d.quantity, 0)),
    today_net_profit: money(profit),
    today_gross_profit: money(profit),
  };
}

const PREMIUM_PERMISSIONS = {
  canViewDashboard: true,
  canViewSales: true,
  canViewProducts: true,
  canViewOrders: true,
  canViewStock: true,
  canViewDamage: true,
  canSell: true,
  canManageStock: true,
  canViewDebts: true,
  canManageEmployees: true,
  canViewReports: true,
  canViewFinancials: true,
  canExportReports: true,
  canCreateStores: true,
  canViewGlobalDashboard: true,
  canViewAnalytics: true,
  canViewClients: true,
};

function paginate<T>(list: T[], query: Record<string, any>) {
  const limit = Math.min(parseInt(String(query.limit ?? 20), 10) || 20, 200);
  const offset = parseInt(String(query.offset ?? 0), 10) || 0;
  const page = parseInt(String(query.page ?? 0), 10) || 0;
  const start = page > 0 ? (page - 1) * limit : offset;
  return { slice: list.slice(start, start + limit), total: list.length };
}

/* ------------------------------------------------------------- dispatch */

interface MockArgs {
  path: string;
  method: string;
  query: Record<string, any>;
  body: any;
  token: string | null;
}

const ok = (body: any, status = 200) => ({ status, body });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => ({
  status,
  body: { success: false, error, ...extra },
});

export async function mockRequest(args: MockArgs): Promise<{ status: number; body: any }> {
  const { path, method, query, body } = args;

  /* ------------------------------------------------------------ helpers */

  const requireAdmin = () =>
    args.token ? null : fail(401, "غير مصرح - يرجى تسجيل دخول المشرف");
  const requireUser = () => (args.token ? null : fail(401, "غير مصرح"));

  /* --------------------------------------------------------------- auth */

  if (path === "/auth/login" && method === "POST") {
    const phone: string = body?.phone ?? "";
    const type = body?.login_type ?? "manager";
    if (!/^\+216\d{8}$/.test(phone)) {
      return fail(400, "صيغة الهاتف: +216XXXXXXXX");
    }
    if (type === "employee" && !/^\d{6}$/.test(body?.access_code ?? "")) {
      return fail(400, "رمز الدخول 6 أرقام");
    }
    if (type === "manager" || type === "client") {
      if ((body?.password ?? "").length < 6) return fail(400, "كلمة المرور 6 أحرف على الأقل");
    }
    const store = STORE();
    const user =
      type === "manager"
        ? { id: uid("mgr"), full_name: store.owner_name!, phone }
        : type === "employee"
          ? { id: db.employees[0].id, full_name: db.employees[0].full_name, phone }
          : { id: db.clients[0].id, full_name: db.clients[0].full_name, phone };

    return ok({
      success: true,
      token: demoToken({ userId: user.id, storeId: type === "client" ? null : store.id, userType: type, storeName: store.name, planType: store.plan_type }),
      user: {
        id: user.id,
        fullName: user.full_name,
        full_name: user.full_name,
        phone,
        userType: type,
        storeId: type === "client" ? null : store.id,
        storeName: type === "client" ? null : store.name,
        store_code: store.store_code,
        planType: store.plan_type,
      },
    });
  }

  if (path === "/auth/validate-session" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const type = (readToken(args.token).userType as string) ?? "manager";
    const store = STORE();
    const user =
      type === "employee"
        ? db.employees[0]
        : type === "client"
          ? db.clients[0]
          : { id: "mgr-demo", full_name: store.owner_name!, phone: store.phone! };
    return ok({
      success: true,
      valid: true,
      user: {
        id: user.id,
        full_name: user.full_name,
        phone: user.phone,
        userType: type,
        storeId: store.id,
        storeName: store.name,
        planType: store.plan_type,
      },
      userType: type,
      store: {
        id: store.id,
        name: store.name,
        plan_type: store.plan_type,
        expires_at: store.expires_at,
        is_active: store.is_active,
      },
      permissions: PREMIUM_PERMISSIONS,
    });
  }

  if ((path === "/auth/manager/register" || path === "/auth/manager") && method === "POST") {
    const { store_name, owner_name, phone, password } = body ?? {};
    if (!store_name || !owner_name || !phone || !password) return fail(400, "جميع الحقول مطلوبة");
    if (!/^\+216\d{8}$/.test(phone)) return fail(400, "صيغة الهاتف: +216XXXXXXXX");
    if (password.length < 6) return fail(400, "كلمة المرور 6 أحرف على الأقل");
    return ok({
      success: true,
      message: "تم إنشاء المتجر بنجاح — 14 يوم تجريبي",
      token: demoToken({ userId: uid("mgr"), storeId: uid("st"), userType: "manager", planType: "trial" }),
      store: { id: uid("st"), name: store_name, store_code: "STNEW01", plan_type: "trial", expires_at: new Date(Date.now() + 14 * 86400000).toISOString() },
      user: { id: uid("mgr"), full_name: owner_name, phone, userType: "manager" },
    });
  }

  if (path === "/auth/client/register" && method === "POST") {
    const { full_name, phone } = body ?? {};
    if (!full_name || !/^\+216\d{8}$/.test(phone ?? "")) return fail(400, "بيانات غير صحيحة");
    const client: Client = {
      id: uid("cli"),
      store_id: DEMO_STORE_ID,
      full_name,
      phone,
      email: body.email ?? null,
      address: body.address ?? null,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    db.clients.push(client);
    return ok({ success: true, message: "تم إنشاء الحساب", token: `demo.client.${Date.now()}`, client });
  }

  if ((path === "/auth/delete-account" || path === "/auth/client/delete") && method === "DELETE") {
    const guard = requireUser();
    if (guard) return guard;
    return ok({ success: true, message: "تم حذف الحساب" });
  }

  if (path === "/auth/logout") {
    // the backend has no logout route yet — mirror reality instead of inventing one
    return fail(404, "Not Found");
  }

  /* ---------------------------------------------------------- dashboard */

  if (path === "/dashboard/stats" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const store = STORE();
    return ok({
      success: true,
      fromCache: false,
      planType: store.plan_type,
      expiresAt: store.expires_at,
      storeName: store.name,
      stats: stats(),
      permissions: PREMIUM_PERMISSIONS,
      rate_limit: { remaining: 9, limit: 10, reset_after: 60 },
    });
  }

  if (path === "/dashboard/global" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const stores = db.stores.map((s) => ({
      id: s.id,
      name: s.name,
      store_code: s.store_code,
      plan_type: s.plan_type,
      is_active: s.is_active,
      products: db.products.length,
      employees: db.employees.length,
      today_revenue: s.id === DEMO_STORE_ID ? stats().today_revenue : 0,
      today_profit: s.id === DEMO_STORE_ID ? stats().today_profit : 0,
      total_debts: s.id === DEMO_STORE_ID ? stats().total_debts : 0,
    }));
    return ok({
      success: true,
      stores,
      total: {
        stores_count: db.stores.length,
        total_revenue: stats().today_revenue,
        total_profit: stats().today_profit,
        total_sales: stats().today_sales,
        total_employees: db.employees.length,
        total_products: db.products.length,
        total_debts: stats().total_debts,
      },
    });
  }

  /* --------------------------------------------------------- products */

  if (path === "/products" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = db.products.filter((p) => !p.is_archived);
    if (query.search) {
      const term = String(query.search).toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(term) || (p.barcode ?? "").includes(term));
    }
    if (query.category) list = list.filter((p) => p.category === query.category);
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, products: slice.map(withStock) });
  }

  if (path === "/products" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const { name, barcode, category, cost_price, initial_quantity = 0, min_stock_alert = 5 } = body ?? {};
    if (!name || String(name).trim().length < 2) return fail(400, "اسم المنتج مطلوب");
    if (!(cost_price > 0)) return fail(400, "سعر الشراء مطلوب");
    if (barcode && db.products.some((p) => p.barcode === barcode)) return fail(409, "الباركود مستعمل مسبقاً");
    const product: Product = {
      id: uid("prod"),
      name: String(name).trim(),
      barcode: barcode || null,
      category: category || null,
      image_url: null,
      is_archived: false,
      min_stock_alert: Number(min_stock_alert) || 5,
      created_at: new Date().toISOString(),
      current_stock: Number(initial_quantity) || 0,
      latest_cost_price: Number(cost_price),
    };
    db.products.unshift(product);
    if (initial_quantity > 0) {
      db.batches.unshift({
        id: uid("batch"),
        store_id: DEMO_STORE_ID,
        product_id: product.id,
        product_name: product.name,
        cost_price: Number(cost_price),
        initial_quantity: Number(initial_quantity),
        current_quantity: Number(initial_quantity),
        status: "active",
        supplier: null,
        invoice_ref: null,
        date_received: new Date().toISOString(),
        created_at: new Date().toISOString(),
      });
    }
    return ok({ success: true, message: "تمت إضافة المنتج بنجاح", product: withStock(product) }, 201);
  }

  if (path === "/products" && (method === "PUT" || method === "PATCH")) {
    const guard = requireUser();
    if (guard) return guard;
    const product = db.products.find((p) => p.id === (body?.id ?? query.id));
    if (!product) return fail(404, "المنتج غير موجود");
    Object.assign(product, clean(body, ["name", "barcode", "category", "min_stock_alert", "image_url"]));
    return ok({ success: true, message: "تم تحديث المنتج", product: withStock(product) });
  }

  if (path === "/products" && method === "DELETE") {
    const guard = requireUser();
    if (guard) return guard;
    const product = db.products.find((p) => p.id === (query.id ?? body?.id));
    if (!product) return fail(404, "المنتج غير موجود");
    product.is_archived = true;
    return ok({ success: true, message: "تم أرشفة المنتج" });
  }

  if (path === "/products/search" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const q = String(query.q ?? "").toLowerCase();
    if (q.length < 2) return ok({ success: true, products: [] });
    const found = db.products
      .filter((p) => !p.is_archived && (p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q)))
      .slice(0, parseInt(String(query.limit ?? 10), 10) || 10)
      .map((p) => ({ ...withStock(p), similarity_score: 0.82 }));
    return ok({ success: true, count: found.length, products: found });
  }

  const productById = /^\/products\/([^/]+)$/.exec(path);
  // NOTE: "/products/search" is handled above so it never reaches this matcher
  if (productById && productById[1] === "search") {
    return fail(405, "استعمل GET /products/search للبحث");
  }
  if (productById) {
    const guard = requireUser();
    if (guard) return guard;
    const product = db.products.find((p) => p.id === productById[1]);
    if (!product) return fail(404, "المنتج غير موجود");
    if (method === "GET") {
      const batches = db.batches.filter((b) => b.product_id === product.id);
      return ok({ success: true, product: withStock(product), batches });
    }
    if (method === "PUT" || method === "PATCH") {
      Object.assign(product, clean(body, ["name", "barcode", "category", "min_stock_alert", "image_url"]));
      return ok({ success: true, message: "تم تحديث المنتج", product: withStock(product) });
    }
    if (method === "DELETE") {
      product.is_archived = true;
      return ok({ success: true, message: "تم حذف المنتج" });
    }
  }

  /* ----------------------------------------------------------- barcode */

  if (path === "/barcode") {
    const guard = requireUser();
    if (guard) return guard;
    const barcode = String(method === "POST" ? body?.barcode ?? "" : query.barcode ?? "");
    if (!barcode) return fail(400, "Barcode is required");
    const product = db.products.find((p) => p.barcode === barcode && !p.is_archived);
    if (!product) {
      return fail(404, `المنتج بالباركود "${barcode}" غير موجود`, {
        code: "PRODUCT_NOT_FOUND",
        debug: { searched_barcode: barcode, available_products: db.products.slice(0, 5).map((p) => ({ id: p.id, name: p.name, barcode: p.barcode })) },
      });
    }
    const enriched = withStock(product);
    if (method === "POST") {
      return ok({
        success: true,
        data: {
          product: {
            id: product.id,
            name: product.name,
            barcode: product.barcode,
            category: product.category,
            current_stock: enriched.current_stock,
            cost_price: product.latest_cost_price,
            quantity: Number(body?.quantity ?? 1),
          },
          stock_available: enriched.current_stock > 0,
        },
      });
    }
    return ok({
      success: true,
      data: {
        found: true,
        product: {
          id: product.id,
          name: product.name,
          barcode: product.barcode,
          category: product.category,
          image_url: product.image_url,
          min_stock_alert: product.min_stock_alert,
          is_archived: product.is_archived,
          total_stock: enriched.current_stock,
          latest_cost_price: product.latest_cost_price,
        },
      },
      meta: { action: query.action ?? "search", timestamp: new Date().toISOString(), duration_ms: 12 },
    });
  }

  /* ------------------------------------------------------------- sales */

  if (path === "/sales" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = [...db.sales].sort((a, b) => +new Date(b.sold_at) - +new Date(a.sold_at));
    if (query.startDate) list = list.filter((s) => s.sold_at.slice(0, 10) >= String(query.startDate));
    if (query.endDate) list = list.filter((s) => s.sold_at.slice(0, 10) <= String(query.endDate));
    if (query.id) list = list.filter((s) => s.id === query.id);
    const totals = {
      revenue: money(list.reduce((sum, s) => sum + s.total_amount, 0)),
      profit: money(list.reduce((sum, s) => sum + s.profit, 0)),
      quantity: list.reduce((sum, s) => sum + s.quantity_sold, 0),
    };
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, sales: slice, totals });
  }

  if (path === "/sales" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const { product_id, quantity, selling_price, payment_method = "cash", client_name } = body ?? {};
    const product = db.products.find((p) => p.id === product_id);
    if (!product) return fail(404, "المنتج غير موجود");
    if (!(quantity > 0)) return fail(400, "الكمية يجب أن تكون أكبر من صفر");
    if (!(selling_price > 0)) return fail(400, "سعر البيع مطلوب");
    const available = stock(product_id);
    if (available < quantity) {
      return fail(400, `المخزون غير كافٍ — المتوفر ${available}`, { code: "INSUFFICIENT_STOCK" });
    }
    const sale: Sale = {
      id: uid("sale"),
      store_id: DEMO_STORE_ID,
      product_id,
      product_name: product.name,
      employee_name: "أحمد بن صالح",
      quantity_sold: Number(quantity),
      selling_price: Number(selling_price),
      cost_price: product.latest_cost_price,
      total_amount: money(Number(quantity) * Number(selling_price)),
      profit: money((Number(selling_price) - product.latest_cost_price) * Number(quantity)),
      payment_method,
      client_name: client_name ?? null,
      sold_at: new Date().toISOString(),
    };
    db.sales.unshift(sale);
    deductStock(product_id, Number(quantity));
    return ok(
      {
        success: true,
        message: "تمت عملية البيع بنجاح",
        sale: {
          quantity: sale.quantity_sold,
          selling_price: sale.selling_price,
          total: sale.total_amount,
          cost: money(sale.cost_price! * sale.quantity_sold),
          profit: sale.profit,
          sales_ids: [sale.id],
        },
      },
      201
    );
  }

  if (path === "/sales" && method === "DELETE") {
    const guard = requireUser();
    if (guard) return guard;
    const id = String(query.id ?? body?.id ?? "");
    const index = db.sales.findIndex((s) => s.id === id);
    if (index < 0) return fail(404, "البيع غير موجود");
    const [removed] = db.sales.splice(index, 1);
    restoreStock(removed.product_id, removed.quantity_sold);
    return ok({ success: true, message: `تم حذف البيع وإرجاع ${removed.quantity_sold} قطعة إلى المخزون`, stock_returned: removed.quantity_sold });
  }

  const saleById = /^\/sales\/([^/]+)$/.exec(path);
  if (saleById && (method === "PUT" || method === "DELETE")) {
    const guard = requireUser();
    if (guard) return guard;
    const sale = db.sales.find((s) => s.id === saleById[1]);
    if (!sale) return fail(404, "البيع غير موجود");
    if (method === "DELETE") {
      db.sales = db.sales.filter((s) => s.id !== sale.id);
      restoreStock(sale.product_id, sale.quantity_sold);
      return ok({ success: true, message: "تم حذف البيع بنجاح" });
    }
    return ok({ success: true, message: "تم تحديث البيع", sale: applySaleEdit(sale, body) });
  }

  if (path === "/sale-edit" && method === "PUT") {
    const guard = requireUser();
    if (guard) return guard;
    const sale = db.sales.find((s) => s.id === body?.sale_id);
    if (!sale) return fail(404, "البيع غير موجود");
    return ok({ success: true, message: "تم تعديل البيع بنجاح", sale: applySaleEdit(sale, body) });
  }

  if (path === "/sale-delete" && method === "DELETE") {
    const guard = requireUser();
    if (guard) return guard;
    const sale = db.sales.find((s) => s.id === body?.sale_id);
    if (!sale) return fail(404, "البيع غير موجود");
    db.sales = db.sales.filter((s) => s.id !== sale.id);
    restoreStock(sale.product_id, sale.quantity_sold);
    return ok({ success: true, message: "تم حذف البيع بنجاح" });
  }

  /* ------------------------------------------------------------- stock */

  if (path === "/stock" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = db.batches.filter((b) => b.status === "active" && b.current_quantity > 0);
    if (query.product_id) list = list.filter((b) => b.product_id === query.product_id);
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, batches: slice });
  }

  if (path === "/stock" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const { product_id, cost_price, quantity, supplier, invoice_ref } = body ?? {};
    const product = db.products.find((p) => p.id === product_id);
    if (!product) return fail(404, "المنتج غير موجود");
    if (!(quantity > 0)) return fail(400, "الكمية مطلوبة");
    if (!(cost_price > 0)) return fail(400, "سعر الشراء مطلوب");
    const batch: StockBatch = {
      id: uid("batch"),
      store_id: DEMO_STORE_ID,
      product_id,
      product_name: product.name,
      cost_price: Number(cost_price),
      initial_quantity: Number(quantity),
      current_quantity: Number(quantity),
      status: "active",
      supplier: supplier ?? null,
      invoice_ref: invoice_ref ?? null,
      date_received: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    db.batches.unshift(batch);
    product.latest_cost_price = Number(cost_price);
    db.movements.unshift({
      id: uid("mov"),
      store_id: DEMO_STORE_ID,
      product_id,
      product_name: product.name,
      employee_name: "نور اليحياوي",
      movement_type: "in",
      quantity: Number(quantity),
      reason: "توريد جديد",
      created_at: new Date().toISOString(),
    });
    return ok({ success: true, message: "تمت إضافة المخزون بنجاح", batch }, 201);
  }

  if (path === "/stock/movements" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const limit = parseInt(String(query.limit ?? 50), 10) || 50;
    return ok({ success: true, count: db.movements.length, movements: db.movements.slice(0, limit) });
  }

  if (path === "/stock/damage" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const { product_id, quantity, reason, notes, batch_id } = body ?? {};
    const product = db.products.find((p) => p.id === product_id);
    if (!product) return fail(404, "المنتج غير موجود");
    if (!(quantity > 0)) return fail(400, "الكمية مطلوبة");
    const available = stock(product_id);
    if (available < quantity) return fail(400, `المخزون غير كافٍ — المتوفر ${available}`);
    db.damages.unshift({
      id: uid("dmg"),
      product_id,
      product_name: product.name,
      quantity: Number(quantity),
      reason: reason ?? "other",
      notes: notes ?? null,
      cost_price: product.latest_cost_price,
      occurred_at: new Date().toISOString(),
    });
    deductStock(product_id, Number(quantity), batch_id);
    db.movements.unshift({
      id: uid("mov"),
      store_id: DEMO_STORE_ID,
      product_id,
      product_name: product.name,
      employee_name: "نور اليحياوي",
      movement_type: "damage",
      quantity: Number(quantity),
      reason: "تلف",
      created_at: new Date().toISOString(),
    });
    return ok({ success: true, message: "تم تسجيل التلف بنجاح" }, 201);
  }

  if (path === "/stock/damage-list" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = [...db.damages];
    if (query.reason) list = list.filter((d) => d.reason === query.reason);
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, losses: slice, damages: slice });
  }

  /* ------------------------------------------------------------ orders */

  if (path === "/orders" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = [...db.orders].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    if (query.status) list = list.filter((o) => o.status === query.status);
    if (query.order_type) list = list.filter((o) => o.order_type === query.order_type);
    if (query.id) list = list.filter((o) => o.id === query.id);
    if (query.search) {
      const term = String(query.search).toLowerCase();
      list = list.filter((o) => o.customer_name.toLowerCase().includes(term) || o.customer_phone.includes(term));
    }
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, orders: slice });
  }

  if (path === "/orders" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const created = createOrder(body, "client");
    if ("error" in created) return fail(400, created.error as string);
    return ok({ success: true, message: "تم إنشاء الطلب بنجاح", order: { id: created.order.id, created_at: created.order.created_at } }, 201);
  }

  if (path === "/orders/flat" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const created = createOrder(body, "flat");
    if ("error" in created) return fail(400, created.error as string);
    return ok({ success: true, message: "تم إنشاء الطلب المباشر بنجاح", order: created.order }, 201);
  }

  if (path === "/orders" && method === "PUT") {
    const guard = requireUser();
    if (guard) return guard;
    const order = db.orders.find((o) => o.id === body?.id);
    if (!order) return fail(404, "الطلب غير موجود");
    if (body?.status) order.status = body.status;
    if (body?.notes !== undefined) order.notes = body.notes;
    order.updated_at = new Date().toISOString();
    return ok({ success: true, message: "تم تحديث الطلب", order });
  }

  if (path === "/orders" && method === "DELETE") {
    const guard = requireUser();
    if (guard) return guard;
    const id = String(query.id ?? body?.id ?? "");
    const index = db.orders.findIndex((o) => o.id === id);
    if (index < 0) return fail(404, "الطلب غير موجود");
    db.orders.splice(index, 1);
    return ok({ success: true, message: "تم حذف الطلب" });
  }

  if (path === "/orders/cancel" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const order = db.orders.find((o) => o.id === body?.order_id);
    if (!order) return fail(404, "الطلب غير موجود");
    order.status = "cancelled";
    order.updated_at = new Date().toISOString();
    return ok({ success: true, message: "تم إلغاء الطلب" });
  }

  if (path === "/orders/deliver" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const order = db.orders.find((o) => o.id === body?.order_id);
    if (!order) return fail(404, "الطلب غير موجود");
    order.status = "delivered";
    order.updated_at = new Date().toISOString();
    return ok({ success: true, message: "تم تسليم الطلب بنجاح" });
  }

  if (path === "/order-status" && method === "PUT") {
    const guard = requireUser();
    if (guard) return guard;
    const order = db.orders.find((o) => o.id === body?.order_id);
    if (!order) return fail(404, "الطلب غير موجود");
    order.status = body.status;
    order.updated_at = new Date().toISOString();
    return ok({ success: true, message: "تم تحديث حالة الطلب" });
  }

  if (path === "/orders/suborder") {
    const guard = requireUser();
    if (guard) return guard;
    if (method === "GET") {
      const list = db.orders.filter((o) => o.order_type === "sub" || o.parent_order_id === query.parent_order_id);
      return ok({ success: true, count: list.length, orders: list });
    }
    if (method === "POST") {
      const parent = db.orders.find((o) => o.id === body?.parent_order_id);
      if (!parent) return fail(404, "الطلب الأصلي غير موجود");
      const created = createOrder({ ...body, _parent: { id: parent.id, name: parent.customer_name, address: parent.customer_address ?? "" } }, "sub");
      if ("error" in created) return fail(400, created.error as string);
      return ok({ success: true, message: "تم إنشاء الطلب الفرعي", order: created.order }, 201);
    }
    if (method === "DELETE") {
      const index = db.orders.findIndex((o) => o.id === body?.sub_order_id);
      if (index < 0) return fail(404, "الطلب الفرعي غير موجود");
      db.orders.splice(index, 1);
      return ok({ success: true, message: "تم حذف الطلب الفرعي" });
    }
  }

  const orderAction = /^\/orders\/([^/]+)\/(price|status|confirm)$/.exec(path);
  if (orderAction) {
    const guard = requireUser();
    if (guard) return guard;
    const order = db.orders.find((o) => o.id === orderAction[1]);
    if (!order) return fail(404, "الطلب غير موجود");
    const action = orderAction[2];

    if (action === "price" && method === "GET") {
      const items = (order.items ?? []).map((item) => ({
        ...item,
        unit_price: item.unit_price ?? 0,
        total_price: money((item.unit_price ?? 0) * item.quantity),
      }));
      return ok({
        success: true,
        order: { id: order.id, customer_name: order.customer_name, status: order.status, delivery_fee: order.delivery_fee ?? 0 },
        items,
        subtotal: money(items.reduce((sum, i) => sum + (i.total_price ?? 0), 0)),
      });
    }
    if (action === "price" && method === "PUT") {
      const items = (body?.items ?? []) as Array<{ product_name: string; quantity: number; unit_price: number }>;
      order.items = items.map((item) => ({
        product_id: null,
        product_name: item.product_name,
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price),
        total_price: money(Number(item.quantity) * Number(item.unit_price)),
      }));
      order.delivery_fee = Number(body?.delivery_fee ?? order.delivery_fee ?? 0);
      order.total_amount = money(
        order.items.reduce((sum, i) => sum + (i.total_price ?? 0), 0) + order.delivery_fee
      );
      order.status = "confirmed";
      order.updated_at = new Date().toISOString();
      return ok({ success: true, message: "تم تأكيد التسعير", order });
    }
    if (action === "status" && method === "PUT") {
      order.status = body?.status ?? order.status;
      order.updated_at = new Date().toISOString();
      return ok({ success: true, message: "تم تحديث الحالة", order });
    }
    if (action === "confirm" && method === "POST") {
      order.status = "confirmed";
      order.updated_at = new Date().toISOString();
      return ok({ success: true, message: "تم تأكيد الطلب", order });
    }
  }

  /* ------------------------------------------------------------- debts */

  if (path === "/debts" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = [...db.debts].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    if (query.status) list = list.filter((d) => d.status === query.status);
    if (query.customer_name) {
      const term = String(query.customer_name).toLowerCase();
      list = list.filter((d) => d.customer_name.toLowerCase().includes(term));
    }
    if (query.id) list = list.filter((d) => d.id === query.id);
    const summary = {
      total: money(list.reduce((sum, d) => sum + d.total_amount, 0)),
      remaining: money(list.reduce((sum, d) => sum + d.remaining_balance, 0)),
      paid: money(list.reduce((sum, d) => sum + (d.paid_amount ?? 0), 0)),
    };
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, debts: slice, summary });
  }

  if (path === "/debts" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const { customer_name, customer_phone, total_amount, due_date, notes } = body ?? {};
    if (!customer_name || String(customer_name).trim().length < 2) return fail(400, "اسم العميل مطلوب");
    if (!(total_amount > 0)) return fail(400, "المبلغ مطلوب");
    const debt: Debt = {
      id: uid("debt"),
      store_id: DEMO_STORE_ID,
      customer_name: String(customer_name).trim(),
      customer_phone: customer_phone || null,
      total_amount: Number(total_amount),
      paid_amount: 0,
      remaining_balance: Number(total_amount),
      status: "active",
      due_date: due_date || null,
      notes: notes || null,
      created_at: new Date().toISOString(),
      created_by_name: "نور اليحياوي",
      created_by_phone: "+21620123456",
    };
    db.debts.unshift(debt);
    return ok({ success: true, message: "تم إنشاء الدين بنجاح", debt }, 201);
  }

  if (path === "/debts" && method === "PUT") {
    const guard = requireUser();
    if (guard) return guard;
    const debt = db.debts.find((d) => d.id === (body?.id ?? body?.debt_id));
    if (!debt) return fail(404, "الدين غير موجود");
    Object.assign(debt, clean(body, ["customer_name", "customer_phone", "due_date", "notes", "status"]));
    if (body?.total_amount) {
      debt.total_amount = Number(body.total_amount);
      debt.remaining_balance = money(debt.total_amount - (debt.paid_amount ?? 0));
    }
    return ok({ success: true, message: "تم تحديث الدين بنجاح", debt });
  }

  if (path === "/debts" && method === "DELETE") {
    const guard = requireUser();
    if (guard) return guard;
    const id = String(query.id ?? body?.id ?? "");
    const index = db.debts.findIndex((d) => d.id === id);
    if (index < 0) return fail(404, "الدين غير موجود");
    db.debts.splice(index, 1);
    return ok({ success: true, message: "تم حذف الدين بنجاح" });
  }

  if (path === "/debts/export" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const header = "العميل,الهاتف,الإجمالي,المدفوع,المتبقي,الحالة,الاستحقاق\n";
    const rows = db.debts
      .map((d) => [d.customer_name, d.customer_phone ?? "", d.total_amount, d.paid_amount ?? 0, d.remaining_balance, d.status, d.due_date ?? ""].join(","))
      .join("\n");
    return ok(header + rows, 200);
  }

  const debtById = /^\/debts\/([^/]+)$/.exec(path);
  if (debtById) {
    const guard = requireUser();
    if (guard) return guard;
    const debt = db.debts.find((d) => d.id === debtById[1]);
    if (!debt) return fail(404, "الدين غير موجود");
    if (method === "GET") {
      const payments = db.debtPayments.filter((p) => p.debt_id === debt.id);
      return ok({ success: true, debt, payments });
    }
    if (method === "PUT") {
      Object.assign(debt, clean(body, ["customer_name", "customer_phone", "due_date", "notes", "status"]));
      if (body?.total_amount) debt.total_amount = Number(body.total_amount);
      debt.remaining_balance = money(debt.total_amount - (debt.paid_amount ?? 0));
      return ok({ success: true, message: "تم تحديث الدين", debt });
    }
    if (method === "DELETE") {
      db.debts = db.debts.filter((d) => d.id !== debt.id);
      return ok({ success: true, message: "تم حذف الدين" });
    }
  }

  const debtPay = /^\/debts\/([^/]+)\/pay$/.exec(path);
  if (debtPay && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const debt = db.debts.find((d) => d.id === debtPay[1]);
    if (!debt) return fail(404, "الدين غير موجود");
    return ok(payDebt(debt, body));
  }

  if (path === "/debt-pay" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const debt = db.debts.find((d) => d.id === body?.debt_id);
    if (!debt) return fail(404, "الدين غير موجود");
    return ok(payDebt(debt, body));
  }

  if (path === "/debt-update" && (method === "PUT" || method === "DELETE")) {
    const guard = requireUser();
    if (guard) return guard;
    const debt = db.debts.find((d) => d.id === body?.debt_id);
    if (!debt) return fail(404, "الدين غير موجود");
    if (method === "DELETE") {
      db.debts = db.debts.filter((d) => d.id !== debt.id);
      return ok({ success: true, message: "تم حذف الدين بنجاح" });
    }
    Object.assign(debt, clean(body, ["customer_name", "customer_phone", "due_date", "notes", "status"]));
    if (body?.total_amount) {
      debt.total_amount = Number(body.total_amount);
      debt.remaining_balance = money(debt.total_amount - (debt.paid_amount ?? 0));
    }
    return ok({ success: true, message: "تم تحديث الدين بنجاح", debt });
  }

  /* --------------------------------------------------------- employees */

  if (path === "/employees") {
    const guard = requireUser();
    if (guard) return guard;

    if (method === "GET") {
      let list = [...db.employees];
      if (query.search) {
        const term = String(query.search).toLowerCase();
        list = list.filter((e) => e.full_name.toLowerCase().includes(term) || e.phone.includes(term));
      }
      if (query.is_active === "true") list = list.filter((e) => e.is_active);
      if (query.is_active === "false") list = list.filter((e) => !e.is_active);
      if (query.id) list = list.filter((e) => e.id === query.id);
      const { slice, total } = paginate(list, query);
      const enriched = slice.map((e) => ({
        ...e,
        sales_count: db.sales.filter((s) => s.employee_name === e.full_name).length,
        today_sales: money(
          db.sales.filter((s) => s.employee_name === e.full_name && s.sold_at.slice(0, 10) === TODAY).reduce((sum, s) => sum + s.total_amount, 0)
        ),
      }));
      return ok({ success: true, count: enriched.length, total, employees: enriched });
    }

    if (method === "POST") {
      const { action } = body ?? {};
      if (action === "toggle_active" || action === "toggle") {
        const employee = db.employees.find((e) => e.id === (body?.employee_id ?? body?.id));
        if (!employee) return fail(404, "الموظف غير موجود");
        employee.is_active = !employee.is_active;
        return ok({ success: true, message: "تم تحديث حالة الموظف", employee: { id: employee.id, is_active: employee.is_active } });
      }
      const { full_name, phone, access_code, daily_salary = 0 } = body ?? {};
      if (!full_name || String(full_name).trim().length < 2) return fail(400, "الاسم مطلوب");
      if (!/^\+216\d{8}$/.test(phone ?? "")) return fail(400, "صيغة الهاتف: +216XXXXXXXX");
      if (!/^\d{6}$/.test(access_code ?? "")) return fail(400, "رمز الدخول 6 أرقام");
      if (db.employees.some((e) => e.phone === phone)) return fail(409, "هذا الرقم مستعمل مسبقاً");
      const employee: Employee = {
        id: uid("emp"),
        store_id: DEMO_STORE_ID,
        full_name: String(full_name).trim(),
        phone,
        access_code_masked: `••••${String(access_code).slice(-2)}`,
        daily_salary: Number(daily_salary) || 0,
        is_active: true,
        created_at: new Date().toISOString(),
      };
      db.employees.push(employee);
      return ok({ success: true, message: "تم إضافة الموظف بنجاح", employee: { ...employee, access_code } }, 201);
    }

    if (method === "PATCH") {
      // real contract: PATCH /employees?id=<id> with { action: 'activate' | 'deactivate' }
      const employeeId = String(query.id ?? body?.employee_id ?? body?.id ?? "");
      const action = String(body?.action ?? "");
      if (!["activate", "deactivate"].includes(action)) {
        return fail(400, "الإجراء غير صالح. استخدم deactivate أو activate");
      }
      const employee = db.employees.find((e) => e.id === employeeId);
      if (!employee) return fail(404, "الموظف غير موجود");
      employee.is_active = action === "activate";
      return ok({
        success: true,
        message: employee.is_active ? "تم تفعيل الموظف بنجاح" : "تم إلغاء تفعيل الموظف بنجاح",
        employee: { id: employee.id, is_active: employee.is_active },
      });
    }

    if (method === "PUT") {
      const employee = db.employees.find((e) => e.id === (body?.id ?? body?.employee_id));
      if (!employee) return fail(404, "الموظف غير موجود");
      Object.assign(employee, clean(body, ["full_name", "daily_salary", "is_active"]));
      if (body?.access_code && /^\d{6}$/.test(body.access_code)) {
        employee.access_code_masked = `••••${String(body.access_code).slice(-2)}`;
      }
      return ok({ success: true, message: "تم تحديث الموظف بنجاح", employee });
    }

    if (method === "DELETE") {
      const id = String(query.id ?? body?.id ?? body?.employee_id ?? "");
      const index = db.employees.findIndex((e) => e.id === id);
      if (index < 0) return fail(404, "الموظف غير موجود");
      db.employees.splice(index, 1);
      return ok({ success: true, message: "تم حذف الموظف بنجاح" });
    }
  }

  const employeeById = /^\/employees\/([^/]+)$/.exec(path);
  if (employeeById) {
    const guard = requireUser();
    if (guard) return guard;
    const employee = db.employees.find((e) => e.id === employeeById[1]);
    if (!employee) return fail(404, "الموظف غير موجود");
    if (method === "GET") {
      const daySales = db.sales.filter((s) => s.employee_name === employee.full_name && s.sold_at.slice(0, 10) === TODAY);
      return ok({
        success: true,
        employee,
        stats: {
          sales_count: db.sales.filter((s) => s.employee_name === employee.full_name).length,
          today_revenue: money(daySales.reduce((sum, s) => sum + s.total_amount, 0)),
          today_profit: money(daySales.reduce((sum, s) => sum + s.profit, 0)),
        },
      });
    }
    if (method === "PUT" || method === "PATCH") {
      Object.assign(employee, clean(body, ["full_name", "daily_salary", "is_active"]));
      if (body?.access_code && /^\d{6}$/.test(body.access_code)) {
        employee.access_code_masked = `••••${String(body.access_code).slice(-2)}`;
      }
      return ok({ success: true, message: "تم تحديث الموظف بنجاح", employee });
    }
    if (method === "DELETE") {
      db.employees = db.employees.filter((e) => e.id !== employee.id);
      return ok({ success: true, message: "تم حذف الموظف بنجاح" });
    }
  }

  /* ----------------------------------------------------------- clients */

  if (path === "/clients" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = [...db.clients];
    if (query.search) {
      const term = String(query.search).toLowerCase();
      list = list.filter((c) => c.full_name.toLowerCase().includes(term) || c.phone.includes(term));
    }
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, clients: slice });
  }

  /* ------------------------------------------------------------ stores */

  if (path === "/stores" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    let list = [...db.stores];
    if (query.search) {
      const term = String(query.search).toLowerCase();
      list = list.filter((s) => s.name.toLowerCase().includes(term));
    }
    const { slice, total } = paginate(list, query);
    return ok({ success: true, count: slice.length, total, stores: slice });
  }

  if (path === "/stores" && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const { name, owner_name, phone, address, email } = body ?? {};
    if (!name || String(name).trim().length < 2) return fail(400, "اسم المتجر مطلوب");
    const store: Store = {
      id: uid("store"),
      name: String(name).trim(),
      owner_name: owner_name ?? STORE().owner_name,
      phone: phone ?? "",
      email: email ?? null,
      address: address ?? null,
      store_code: `ST${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      plan_type: "trial",
      expires_at: new Date(Date.now() + 14 * 86400000).toISOString(),
      is_active: true,
      product_count: 0,
      employee_count: 0,
      created_at: new Date().toISOString(),
    };
    db.stores.push(store);
    return ok({ success: true, message: "تم إنشاء المتجر بنجاح", store }, 201);
  }

  const storeSwitch = /^\/stores\/([^/]+)\/switch$/.exec(path);
  if (storeSwitch && method === "POST") {
    const guard = requireUser();
    if (guard) return guard;
    const store = db.stores.find((s) => s.id === storeSwitch[1]);
    if (!store) return fail(404, "المتجر غير موجود");
    db.stores.forEach((s) => (s.is_current = s.id === store.id));
    return ok({
      success: true,
      message: `تم التبديل إلى ${store.name}`,
      token: demoToken({ userId: readToken(args.token).userId, storeId: store.id, userType: "manager", storeName: store.name, planType: store.plan_type }),
      currentStore: {
        id: store.id,
        name: store.name,
        planType: store.plan_type,
        expiresAt: store.expires_at,
        storeCode: store.store_code,
        phone: store.phone,
        address: store.address,
        email: store.email,
        isActive: store.is_active,
      },
    });
  }

  const storeSettings = /^\/stores\/([^/]+)\/settings$/.exec(path);
  if (storeSettings) {
    const guard = requireUser();
    if (guard) return guard;
    const store = db.stores.find((s) => s.id === storeSettings[1]);
    if (!store) return fail(404, "المتجر غير موجود");
    if (method === "GET") {
      return ok({
        success: true,
        settings: {
          orders_enabled: store.orders_enabled ?? false,
          is_accepting_orders: store.is_accepting_orders ?? true,
          min_order_amount: store.min_order_amount ?? 0,
          delivery_fee: store.delivery_fee ?? 0,
          order_cutoff_time: store.order_cutoff_time ?? null,
          estimated_prep_time: store.estimated_prep_time ?? 0,
        },
      });
    }
    if (method === "PUT") {
      Object.assign(store, {
        orders_enabled: body?.orders_enabled ?? store.orders_enabled,
        is_accepting_orders: body?.is_accepting_orders ?? store.is_accepting_orders,
        min_order_amount: body?.min_order_amount ?? store.min_order_amount,
        delivery_fee: body?.delivery_fee ?? store.delivery_fee,
        order_cutoff_time: body?.order_cutoff_time ?? store.order_cutoff_time,
        estimated_prep_time: body?.estimated_prep_time ?? store.estimated_prep_time,
      });
      return ok({ success: true, message: "تم حفظ الإعدادات", settings: store });
    }
  }

  const storeById = /^\/stores\/([^/]+)$/.exec(path);
  if (storeById && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const store = db.stores.find((s) => s.id === storeById[1]);
    if (!store) return fail(404, "المتجر غير موجود");
    return ok({ success: true, store });
  }

  /* -------------------------------------------------------- financials */

  if (path === "/financials/summary" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const days = parseInt(String(query.days ?? 7), 10) || 7;
    const trend = buildTrend(days);
    const summary = {
      total_revenue: money(trend.reduce((sum, d) => sum + d.revenue, 0)),
      total_profit: money(trend.reduce((sum, d) => sum + d.profit, 0)),
      total_losses: money(db.damages.reduce((sum, d) => sum + (d.cost_price ?? 0) * d.quantity, 0)),
      total_sales: trend.reduce((sum, d) => sum + d.sales_count, 0),
      total_debts: stats().total_debts,
      net_profit: money(trend.reduce((sum, d) => sum + d.profit, 0)),
    };
    return ok({ success: true, summary, trend });
  }

  if (path === "/financials/daily" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const limit = parseInt(String(query.limit ?? 14), 10) || 14;
    const trend = buildTrend(limit).reverse();
    const { slice, total } = paginate(trend, { ...query, limit });
    return ok({ success: true, count: slice.length, total, financials: slice, daily: slice });
  }

  if (path === "/reports/daily" && method === "GET") {
    const guard = requireUser();
    if (guard) return guard;
    const todays = db.sales.filter((s) => s.sold_at.slice(0, 10) === TODAY);
    const byProduct = groupSum(todays, (s) => s.product_name ?? "—", (s) => s.total_amount);
    const byEmployee = groupSum(todays, (s) => s.employee_name ?? "—", (s) => s.total_amount);
    return ok({
      success: true,
      report: {
        total_revenue: money(todays.reduce((sum, s) => sum + s.total_amount, 0)),
        total_profit: money(todays.reduce((sum, s) => sum + s.profit, 0)),
        total_sales: todays.length,
        items_sold: todays.reduce((sum, s) => sum + s.quantity_sold, 0),
        active_employees: new Set(todays.map((s) => s.employee_name)).size,
        active_clients: new Set(todays.map((s) => s.client_name).filter(Boolean)).size,
      },
      top_products: byProduct.slice(0, 5),
      employees: byEmployee,
      date: TODAY,
    });
  }

  /* -------------------------------------------------------------- admin */

  if (path === "/admin/auth" && method === "POST") {
    const { phone, password } = body ?? {};
    if (!phone || !password) return fail(400, "الحقول مطلوبة");
    return ok({ success: true, token: demoToken({ isAdmin: true, role: "admin" }), message: "تم تسجيل الدخول بنجاح" });
  }

  if (path === "/admin/stores" && method === "GET") {
    const guard = requireAdmin();
    if (guard) return guard;
    let list = [...db.stores];
    if (query.search) {
      const term = String(query.search).toLowerCase();
      list = list.filter((s) => s.name.toLowerCase().includes(term) || (s.store_code ?? "").toLowerCase().includes(term));
    }
    const { slice, total } = paginate(list, query);
    return ok({
      success: true,
      count: slice.length,
      total,
      totalPages: Math.max(1, Math.ceil(total / (parseInt(String(query.limit ?? 10), 10) || 10))),
      stores: slice.map((s) => ({
        ...s,
        owner_name: s.owner_name ?? "—",
        phone: s.phone ?? "—",
        is_primary: true,
        products: db.products.length,
        employees: db.employees.length,
      })),
    });
  }

  if (path === "/admin/change-plan" && method === "POST") {
    const guard = requireAdmin();
    if (guard) return guard;
    const { store_id, plan_type } = body ?? {};
    const valid = ["trial", "basic", "medium", "premium"];
    if (!valid.includes(plan_type)) return fail(400, "خطة غير صالحة. الخطط المتاحة: trial, basic, medium, premium");
    const store = db.stores.find((s) => s.id === store_id);
    if (!store) return fail(404, "المتجر غير موجود");
    const previous = store.plan_type;
    store.plan_type = plan_type;
    return ok({ success: true, message: `تم تغيير خطة المتجر ${store.name} من ${previous} إلى ${plan_type}`, old_plan: previous, new_plan: plan_type });
  }

  if (path === "/admin/extend-plan" && method === "POST") {
    const guard = requireAdmin();
    if (guard) return guard;
    const { store_id, days, update_all = false } = body ?? {};
    if (!(days > 0)) return fail(400, "عدد الأيام مطلوب");
    const target = db.stores.find((s) => s.id === store_id);
    if (!target) return fail(404, "المتجر غير موجود");
    const extend = (store: Store) => {
      const base = new Date(store.expires_at).getTime() > Date.now() ? new Date(store.expires_at).getTime() : Date.now();
      store.expires_at = new Date(base + Number(days) * 86400000).toISOString();
      store.is_active = true;
    };
    if (update_all) db.stores.forEach(extend);
    else extend(target);
    return ok({
      success: true,
      message: update_all ? `تم تمديد ${db.stores.length} متجر بـ ${days} يوم` : `تم تمديد المتجر ${target.name} بـ ${days} يوم`,
      updated: update_all ? db.stores.length : 1,
      expires_at: target.expires_at,
    });
  }

  if (path === "/admin/expire-store" && method === "POST") {
    const guard = requireAdmin();
    if (guard) return guard;
    const { store_id, days_ago = 1 } = body ?? {};
    const store = db.stores.find((s) => s.id === store_id);
    if (!store) return fail(404, "المتجر غير موجود");
    store.expires_at = new Date(Date.now() - Number(days_ago) * 86400000).toISOString();
    return ok({ success: true, message: `تم إنهاء اشتراك ${store.name}`, expires_at: store.expires_at });
  }

  if (path === "/admin/reset-password" && method === "POST") {
    const guard = requireAdmin();
    if (guard) return guard;
    const { store_id, new_password } = body ?? {};
    if (!new_password || String(new_password).length < 6) return fail(400, "كلمة المرور 6 أحرف على الأقل");
    const store = db.stores.find((s) => s.id === store_id);
    if (!store) return fail(404, "المتجر غير موجود");
    return ok({ success: true, message: `تم تغيير كلمة مرور مدير ${store.name}` });
  }

  /* --------------------------------------------------- misc / infra */

  if (path === "/push-token" && (method === "POST" || method === "DELETE")) {
    const guard = requireUser();
    if (guard) return guard;
    const token = body?.token;
    if (!token) return fail(400, "الرمز مطلوب");
    if (method === "POST") {
      db.pushTokens.push({ token, device_platform: body?.device_platform ?? "unknown" });
      return ok({ success: true, message: "تم تسجيل رمز الإشعارات" }, 201);
    }
    db.pushTokens = db.pushTokens.filter((t) => t.token !== token);
    return ok({ success: true, message: "تم إزالة رمز الإشعارات" });
  }

  if (path === "/health" && method === "GET") {
    return ok({
      status: "healthy",
      checks: { database: true, redis: true, uptime: 4210.5, timestamp: new Date().toISOString(), environment: "demo" },
    });
  }

  if (path === "/test" && method === "GET") {
    return ok({ success: true, message: "demo mode", store: STORE().name, other: OTHER().name, timestamp: new Date().toISOString() });
  }

  return fail(404, `المسار غير موجود في وضع العرض: ${method} ${path}`);
}

/* ------------------------------------------------------------- helpers */

function clean<T extends Record<string, any>>(source: any, keys: string[]): Partial<T> {
  const out: Record<string, any> = {};
  for (const key of keys) {
    if (source && source[key] !== undefined) out[key] = source[key];
  }
  return out as Partial<T>;
}

function deductStock(productId: string, quantity: number, batchId?: string) {
  let left = quantity;
  const batches = db.batches
    .filter((b) => b.product_id === productId && b.status === "active" && b.current_quantity > 0 && (!batchId || b.id === batchId))
    .sort((a, b) => +new Date(a.date_received) - +new Date(b.date_received));
  for (const batch of batches) {
    if (left <= 0) break;
    const take = Math.min(batch.current_quantity, left);
    batch.current_quantity -= take;
    left -= take;
    if (batch.current_quantity === 0) batch.status = "empty";
  }
}

function restoreStock(productId: string, quantity: number) {
  const batch = db.batches.find((b) => b.product_id === productId);
  if (batch) {
    batch.current_quantity += quantity;
    if (batch.status === "empty" && batch.current_quantity > 0) batch.status = "active";
  }
}

function applySaleEdit(sale: Sale, body: any): Sale {
  const quantity = Number(body?.quantity_sold ?? sale.quantity_sold);
  const selling = Number(body?.selling_price ?? sale.selling_price);
  const delta = quantity - sale.quantity_sold;
  if (delta > 0) deductStock(sale.product_id, delta);
  else if (delta < 0) restoreStock(sale.product_id, -delta);
  sale.quantity_sold = quantity;
  sale.selling_price = selling;
  sale.total_amount = money(quantity * selling);
  sale.profit = money((selling - (sale.cost_price ?? 0)) * quantity);
  return sale;
}

function payDebt(debt: Debt, body: any) {
  const amount = Number(body?.amount_paid ?? 0);
  if (!(amount > 0)) return { success: false, error: "المبلغ غير صحيح" };
  if (amount > debt.remaining_balance) {
    return { success: false, error: `المبلغ أكبر من المتبقي (${debt.remaining_balance})` };
  }
  const method = body?.payment_method ?? "cash";
  const payment: DebtPayment = {
    id: uid("pay"),
    debt_id: debt.id,
    amount_paid: amount,
    payment_method: method,
    paid_at: new Date().toISOString(),
  };
  db.debtPayments.unshift(payment);
  debt.paid_amount = money((debt.paid_amount ?? 0) + amount);
  debt.remaining_balance = money(debt.total_amount - debt.paid_amount);
  debt.status = debt.remaining_balance <= 0 ? "paid" : debt.status === "overdue" ? "overdue" : "active";
  return {
    success: true,
    message: debt.status === "paid" ? "تم تسديد الدين بالكامل" : "تم تسجيل الدفعة",
    payment,
    debt,
  };
}

function createOrder(body: any, type: "client" | "flat" | "sub") {
  const { customer_name, customer_phone, customer_address, items, notes, delivery_fee = 0, store_id } = body ?? {};
  if (!customer_name || String(customer_name).trim().length < 2) return { error: "اسم العميل مطلوب" };
  if (!/^\+216\d{8}$/.test(customer_phone ?? "")) return { error: "صيغة الهاتف: +216XXXXXXXX" };
  if (!Array.isArray(items) || items.length === 0) return { error: "أضف منتجات إلى الطلب" };
  if (type === "client" && !store_id && !body?._parent) return { error: "معرف المتجر مطلوب" };

  const priced = items.map((item: any) => {
    const product = item.product_id ? db.products.find((p) => p.id === item.product_id) : undefined;
    const fallbackPrice = product ? product.latest_cost_price * 1.3 : 0;
    const unitPrice = Number(item.unit_price ?? fallbackPrice);
    return {
      product_id: item.product_id ?? null,
      product_name: item.product_name || product?.name || "—",
      quantity: Number(item.quantity) || 1,
      unit_price: money(unitPrice),
      total_price: money(unitPrice * (Number(item.quantity) || 1)),
    };
  });
  const subtotal = priced.reduce((sum, item) => sum + (item.total_price ?? 0), 0);
  const order: Order = {
    id: uid("ord"),
    store_id: store_id ?? DEMO_STORE_ID,
    order_number: `ORD-${1050 + db.orders.length}`,
    order_type: type,
    parent_order_id: body?._parent?.id ?? null,
    customer_name: String(customer_name).trim(),
    customer_phone,
    customer_address: customer_address ?? body?._parent?.address ?? null,
    status: "pending",
    delivery_fee: Number(delivery_fee) || 0,
    total_amount: money(subtotal + (Number(delivery_fee) || 0)),
    notes: notes ?? null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    items: priced,
    items_count: priced.length,
  };
  db.orders.unshift(order);
  return { order };
}

function buildTrend(days: number) {
  const out: Array<{ date: string; revenue: number; profit: number; sales_count: number; losses: number; net_profit: number }> = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const daySales = db.sales.filter((s) => s.sold_at.slice(0, 10) === key);
    const losses = db.damages.filter((d) => d.occurred_at.slice(0, 10) === key);
    const revenue = money(daySales.reduce((sum, s) => sum + s.total_amount, 0));
    const profit = money(daySales.reduce((sum, s) => sum + s.profit, 0));
    out.push({
      date: key,
      revenue,
      profit,
      sales_count: daySales.length,
      losses: money(losses.reduce((sum, d) => sum + (d.cost_price ?? 0) * d.quantity, 0)),
      net_profit: profit,
    });
  }
  return out;
}

function groupSum<T>(rows: T[], keyOf: (row: T) => string, valueOf: (row: T) => number) {
  const map = new Map<string, { name: string; total_revenue: number; total_quantity: number; count: number }>();
  for (const row of rows) {
    const key = keyOf(row);
    const entry = map.get(key) ?? { name: key, total_revenue: 0, total_quantity: 0, count: 0 };
    entry.total_revenue = money(entry.total_revenue + valueOf(row));
    entry.total_quantity += 1;
    entry.count += 1;
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => b.total_revenue - a.total_revenue);
}
