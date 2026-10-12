// TEMPORARY self-test: validates the demo engine against the real route contracts.
import { NextResponse } from "next/server";
import { mockRequest } from "@/lib/mock";

export const dynamic = "force-dynamic";

export async function GET() {
  // Dev-only harness: never expose the demo engine probe in production builds.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ success: false, error: "غير متاح في الإنتاج" }, { status: 404 });
  }
  const results: Array<{ call: string; status: number; ok: boolean; note?: string }> = [];
  let token: string | null = null;

  const call = async (label: string, path: string, method = "GET", body?: any, query: Record<string, any> = {}) => {
    try {
      const { status, body: payload } = await mockRequest({ path, method, query, body, token });
      const ok = status < 400 && payload?.success !== false;
      results.push({
        call: `${method} ${path}`,
        status,
        ok,
        note: ok ? undefined : JSON.stringify(payload).slice(0, 120),
      });
      return payload;
    } catch (error: any) {
      results.push({ call: `${method} ${path}`, status: 0, ok: false, note: error?.message });
      return null;
    }
  };

  const login = await call("login", "/auth/login", "POST", { login_type: "manager", phone: "+21620123456", password: "123456" });
  token = login?.token ?? null;

  const stats = await call("stats", "/dashboard/stats");
  const products = await call("products", "/products", "GET", undefined, { limit: 5 });
  const created = await call("create product", "/products", "POST", { name: "منتج اختبار", cost_price: 3.5, initial_quantity: 10, barcode: "9999999999999" });
  await call("barcode", "/barcode", "GET", undefined, { barcode: "9999999999999" });
  await call("barcode miss", "/barcode", "GET", undefined, { barcode: "0000000000000" });
  await call("search", "/products/search", "GET", undefined, { q: "منتج" });
  const sale = await call("sale", "/sales", "POST", { product_id: created?.product?.id, quantity: 2, selling_price: 5 });
  await call("sales list", "/sales", "GET", undefined, { limit: 3 });
  await call("sale edit", `/sales/${created?.product ? sale?.sale?.sales_ids?.[0] : "x"}`, "PUT", { quantity_sold: 1, selling_price: 5 });
  await call("debts", "/debts", "GET", undefined, { limit: 3 });
  const debt = await call("create debt", "/debts", "POST", { customer_name: "عميل اختبار", total_amount: 50, due_date: "2026-12-01" });
  await call("pay debt", `/debts/${debt?.debt?.id}/pay`, "POST", { amount_paid: 20, payment_method: "cash" });
  await call("debts export", "/debts/export");
  await call("orders", "/orders", "GET", undefined, { limit: 3 });
  const order = await call("create order", "/orders/flat", "POST", { customer_name: "عميل طلب", customer_phone: "+21620111222", items: [{ product_name: "سكر", quantity: 1 }], delivery_fee: 3 });
  await call("price get", `/orders/${order?.order?.id}/price`);
  await call("price put", `/orders/${order?.order?.id}/price`, "PUT", { items: [{ product_name: "سكر", quantity: 2, unit_price: 3 }], delivery_fee: 3 });
  await call("confirm order", `/orders/${order?.order?.id}/confirm`, "POST");
  await call("deliver order", "/orders/deliver", "POST", { order_id: order?.order?.id });
  await call("suborder", "/orders/suborder", "POST", { parent_order_id: order?.order?.id, customer_name: "فرعي", customer_phone: "+21620111333", items: [{ product_name: "زيت", quantity: 1 }], reason: "نقص" });
  await call("order status", "/order-status", "PUT", { order_id: order?.order?.id, status: "preparing" });
  await call("stock", "/stock", "GET", undefined, { limit: 5 });
  await call("stock post", "/stock", "POST", { product_id: created?.product?.id, quantity: 5, cost_price: 3.6 });
  await call("damage", "/stock/damage", "POST", { product_id: created?.product?.id, quantity: 1, reason: "broken" });
  await call("damage list", "/stock/damage-list");
  await call("movements", "/stock/movements");
  const employee = await call("employee post", "/employees", "POST", { full_name: "موظف اختبار", phone: "+21627111222", access_code: "654321", daily_salary: 20 });
  await call("employee patch", "/employees", "PATCH", { action: "deactivate" }, { id: employee?.employee?.id });
  await call("employees", "/employees", "GET", undefined, { limit: 5 });
  await call("clients", "/clients", "GET", undefined, { limit: 5 });
  await call("stores", "/stores", "GET", undefined, { limit: 5 });
  await call("store settings", "/stores/11111111-1111-4111-8111-111111111111/settings");
  await call("store switch", "/stores/11111111-1111-4111-8111-111111111111/switch", "POST");
  await call("financials", "/financials/summary", "GET", undefined, { days: 7 });
  await call("daily", "/financials/daily");
  await call("report", "/reports/daily");
  await call("global", "/dashboard/global");
  await call("validate", "/auth/validate-session");
  await call("push token", "/push-token", "POST", { token: "ExponentPushToken[test]" });
  await call("health", "/health");
  await call("test", "/test");
  const admin = await call("admin auth", "/admin/auth", "POST", { phone: "x", password: "y" });
  const adminToken = admin?.token ?? null;
  token = adminToken;
  await call("admin stores", "/admin/stores", "GET", undefined, { page: 1, limit: 10 });
  await call("admin plan", "/admin/change-plan", "POST", { store_id: "11111111-1111-4111-8111-111111111111", plan_type: "premium" });
  await call("admin extend", "/admin/extend-plan", "POST", { store_id: "11111111-1111-4111-8111-111111111111", days: 30 });
  await call("admin expire", "/admin/expire-store", "POST", { store_id: "11111111-1111-4111-8111-111111111111", days_ago: 1 });
  await call("admin password", "/admin/reset-password", "POST", { store_id: "11111111-1111-4111-8111-111111111111", new_password: "newpass123" });

  const failed = results.filter((row) => !row.ok);
  return NextResponse.json({
    total: results.length,
    passed: results.length - failed.length,
    failed,
    statsKeys: Object.keys(stats?.stats ?? {}).length,
    productsReturned: products?.products?.length ?? 0,
  });
}
