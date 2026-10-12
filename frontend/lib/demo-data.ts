// lib/demo-data.ts — realistic Arabic sample data for demo mode

import type {
  Client,
  Damage,
  Debt,
  DebtPayment,
  Employee,
  Order,
  Product,
  Sale,
  StockBatch,
  StockMovement,
  Store,
} from "./types";

const now = Date.now();
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();
const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();

export const DEMO_STORE_ID = "11111111-1111-4111-8111-111111111111";
export const DEMO_SECOND_STORE_ID = "22222222-2222-4222-8222-222222222222";

export const demoStores: Store[] = [
  {
    id: DEMO_STORE_ID,
    name: "متجر النور",
    owner_name: "نور اليحياوي",
    phone: "+21620123456",
    email: "nour@matjari.tn",
    address: "شارع الحبيب بورقيبة، المنستير",
    store_code: "STN7K2P",
    plan_type: "premium",
    expires_at: daysAgo(-180),
    is_active: true,
    is_primary: true,
    is_current: true,
    product_count: 12,
    employee_count: 3,
    min_order_amount: 10,
    delivery_fee: 3.5,
    estimated_prep_time: 30,
    is_accepting_orders: true,
    orders_enabled: true,
    order_cutoff_time: "22:00",
    created_at: daysAgo(420),
  },
  {
    id: DEMO_SECOND_STORE_ID,
    name: "بقالة الأمانة",
    owner_name: "نور اليحياوي",
    phone: "+21620987654",
    address: "حي الرياض، سوسة",
    store_code: "STA3M9Q",
    plan_type: "medium",
    expires_at: daysAgo(-64),
    is_active: true,
    is_current: false,
    product_count: 6,
    employee_count: 2,
    min_order_amount: 15,
    delivery_fee: 4,
    estimated_prep_time: 25,
    is_accepting_orders: false,
    orders_enabled: false,
    created_at: daysAgo(210),
  },
];

const p = (
  i: number,
  name: string,
  barcode: string,
  category: string,
  cost: number,
  stock: number,
  minStock = 5
): Product => ({
  id: `p0000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`,
  name,
  barcode,
  category,
  image_url: null,
  is_archived: false,
  min_stock_alert: minStock,
  created_at: daysAgo(60 + i),
  updated_at: daysAgo(i),
  current_stock: stock,
  latest_cost_price: cost,
});

export const demoProducts: Product[] = [
  p(1, "زيت زيتون بكر 1 ل", "6191234567890", "مواد غذائية", 18.5, 24),
  p(2, "سكر 1 كغ", "6191234567891", "مواد غذائية", 2.1, 48),
  p(3, "دقيق فاخر 5 كغ", "6191234567892", "مواد غذائية", 6.4, 3),
  p(4, "حليب دليس 1 ل", "6191234567893", "مشروبات", 1.9, 60, 12),
  p(5, "قهوة بن 250 غ", "6191234567894", "مشروبات", 7.2, 9),
  p(6, "شاي أخضر 200 غ", "6191234567895", "مشروبات", 5.3, 14),
  p(7, "ماء معدني 1.5 ل", "6191234567896", "مشروبات", 0.7, 120, 24),
  p(8, "صابون مرسيليا", "6191234567897", "منظفات", 2.8, 32),
  p(9, "جافيل 1 ل", "6191234567898", "منظفات", 1.5, 2),
  p(10, "ياغورت 125 غ", "6191234567899", "مشروبات", 0.9, 40, 10),
  p(11, "بسكويت شوكولاتة", "6191234567900", "حلويات", 1.3, 55, 12),
  p(12, "عصير برتقال 1 ل", "6191234567901", "مشروبات", 2.4, 18),
];

export const demoBatches: StockBatch[] = demoProducts.map((product, index) => ({
  id: `b0000000-0000-4000-8000-0000000000${String(index + 1).padStart(2, "0")}`,
  store_id: DEMO_STORE_ID,
  product_id: product.id,
  product_name: product.name,
  product_category: product.category ?? undefined,
  cost_price: product.latest_cost_price,
  initial_quantity: product.current_stock + 6,
  current_quantity: product.current_stock,
  status: "active",
  supplier: index % 3 === 0 ? "شركة الأمل للتوزيع" : index % 3 === 1 ? "سوق الجملة المنستير" : null,
  invoice_ref: `FA-${2400 + index}`,
  date_received: daysAgo(index % 9),
  created_at: daysAgo(index % 9),
}));

export const demoEmployees: Employee[] = [
  {
    id: "e0000000-0000-4000-8000-000000000001",
    store_id: DEMO_STORE_ID,
    full_name: "أحمد بن صالح",
    phone: "+21622111222",
    access_code_masked: "••••42",
    daily_salary: 25,
    is_active: true,
    created_at: daysAgo(300),
    last_login_at: hoursAgo(3),
  },
  {
    id: "e0000000-0000-4000-8000-000000000002",
    store_id: DEMO_STORE_ID,
    full_name: "سامية الطرابلسي",
    phone: "+21622333444",
    access_code_masked: "••••18",
    daily_salary: 22,
    is_active: true,
    created_at: daysAgo(180),
    last_login_at: hoursAgo(26),
  },
  {
    id: "e0000000-0000-4000-8000-000000000003",
    store_id: DEMO_STORE_ID,
    full_name: "مهدي العياري",
    phone: "+21622555666",
    access_code_masked: "••••07",
    daily_salary: 20,
    is_active: false,
    created_at: daysAgo(90),
    last_login_at: daysAgo(14),
  },
];

export const demoClients: Client[] = [
  {
    id: "c0000000-0000-4000-8000-000000000001",
    store_id: DEMO_STORE_ID,
    full_name: "محمد الجريء",
    phone: "+21624111222",
    email: "med@gmx.tn",
    address: "المنستير المدينة",
    is_active: true,
    created_at: daysAgo(120),
    orders_count: 14,
    total_spent: 486.5,
  },
  {
    id: "c0000000-0000-4000-8000-000000000002",
    store_id: DEMO_STORE_ID,
    full_name: "فاطمة الزهراء",
    phone: "+21624222333",
    email: null,
    address: "سقانص",
    is_active: true,
    created_at: daysAgo(64),
    orders_count: 6,
    total_spent: 178.25,
  },
  {
    id: "c0000000-0000-4000-8000-000000000003",
    store_id: DEMO_STORE_ID,
    full_name: "يوسف المناعي",
    phone: "+21624333444",
    email: "youssef@mail.tn",
    address: "بنبلات",
    is_active: true,
    created_at: daysAgo(22),
    orders_count: 3,
    total_spent: 92,
  },
];

/* -------- sales spread over the last 14 days so charts look alive -------- */
function buildSales(): Sale[] {
  const sales: Sale[] = [];
  let n = 0;
  for (let day = 13; day >= 0; day--) {
    const count = 4 + ((day * 7) % 5) + (day < 3 ? 4 : 0);
    for (let i = 0; i < count; i++) {
      const product = demoProducts[(day + i * 3) % demoProducts.length];
      const qty = 1 + ((day + i) % 3);
      const selling = Math.round((product.latest_cost_price * (1.28 + ((i % 3) * 0.06))) * 1000) / 1000;
      const cost = product.latest_cost_price;
      n++;
      sales.push({
        id: `s0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
        store_id: DEMO_STORE_ID,
        product_id: product.id,
        product_name: product.name,
        employee_name: demoEmployees[(day + i) % 2].full_name,
        quantity_sold: qty,
        selling_price: selling,
        cost_price: cost,
        total_amount: Math.round(selling * qty * 1000) / 1000,
        profit: Math.round((selling - cost) * qty * 1000) / 1000,
        payment_method: (i % 4 === 0 ? "credit" : "cash") as string,
        sold_at: new Date(now - day * 86_400_000 + (9 + (i % 9)) * 3_600_000).toISOString(),
      });
    }
  }
  return sales;
}
export const demoSales: Sale[] = buildSales();

export const demoDebts: Debt[] = [
  {
    id: "d0000000-0000-4000-8000-000000000001",
    store_id: DEMO_STORE_ID,
    customer_name: "محمد الجريء",
    customer_phone: "+21624111222",
    total_amount: 240,
    paid_amount: 90,
    remaining_balance: 150,
    status: "active",
    due_date: daysAgo(-6).slice(0, 10),
    notes: "دين شهر أكتوبر",
    created_at: daysAgo(24),
    created_by_name: "نور اليحياوي",
    created_by_phone: "+21620123456",
  },
  {
    id: "d0000000-0000-4000-8000-000000000002",
    store_id: DEMO_STORE_ID,
    customer_name: "فاطمة الزهراء",
    customer_phone: "+21624222333",
    total_amount: 86.5,
    paid_amount: 0,
    remaining_balance: 86.5,
    status: "overdue",
    due_date: daysAgo(4).slice(0, 10),
    notes: null,
    created_at: daysAgo(34),
    created_by_name: "أحمد بن صالح",
    created_by_phone: "+21622111222",
  },
  {
    id: "d0000000-0000-4000-8000-000000000003",
    store_id: DEMO_STORE_ID,
    customer_name: "يوسف المناعي",
    customer_phone: "+21624333444",
    total_amount: 120,
    paid_amount: 120,
    remaining_balance: 0,
    status: "paid",
    due_date: daysAgo(9).slice(0, 10),
    notes: "تم التسديد نقداً",
    created_at: daysAgo(48),
    created_by_name: "نور اليحياوي",
    created_by_phone: "+21620123456",
  },
];

export const demoDebtPayments: DebtPayment[] = [
  {
    id: "dp000000-0000-4000-8000-000000000001",
    debt_id: demoDebts[0].id,
    amount_paid: 60,
    payment_method: "cash",
    paid_at: daysAgo(10),
  },
  {
    id: "dp000000-0000-4000-8000-000000000002",
    debt_id: demoDebts[0].id,
    amount_paid: 30,
    payment_method: "transfer",
    paid_at: daysAgo(2),
  },
  {
    id: "dp000000-0000-4000-8000-000000000003",
    debt_id: demoDebts[2].id,
    amount_paid: 120,
    payment_method: "cash",
    paid_at: daysAgo(9),
  },
];

const ORDERS: Array<Partial<Order> & { customer_name: string }> = [
  {
    customer_name: "محمد الجريء",
    customer_phone: "+21624111222",
    customer_address: "المنستير المدينة، قرب البريد",
    status: "pending",
    items: [
      { product_name: "زيت زيتون بكر 1 ل", quantity: 2, unit_price: 24.9 },
      { product_name: "حليب دليس 1 ل", quantity: 6, unit_price: 2.4 },
    ],
    notes: "يرجى الاتصال قبل التوصيل",
  },
  {
    customer_name: "فاطمة الزهراء",
    customer_phone: "+21624222333",
    customer_address: "سقانص، شارع المقبرة",
    status: "confirmed",
    items: [
      { product_name: "دقيق فاخر 5 كغ", quantity: 1, unit_price: 8.2 },
      { product_name: "سكر 1 كغ", quantity: 3, unit_price: 2.9 },
    ],
  },
  {
    customer_name: "يوسف المناعي",
    customer_phone: "+21624333444",
    customer_address: "بنبلات، نهج الجمهورية",
    status: "preparing",
    items: [{ product_name: "ماء معدني 1.5 ل", quantity: 12, unit_price: 1.1 }],
    notes: "طلب للمقهى",
  },
  {
    customer_name: "أمينة التونسي",
    customer_phone: "+21624444555",
    customer_address: "الوردانين",
    status: "delivered",
    items: [
      { product_name: "بسكويت شوكولاتة", quantity: 4, unit_price: 1.9 },
      { product_name: "ياغورت 125 غ", quantity: 8, unit_price: 1.4 },
    ],
  },
  {
    customer_name: "مروان القصري",
    customer_phone: "+21624555666",
    customer_address: "طبلبة",
    status: "cancelled",
    items: [{ product_name: "جافيل 1 ل", quantity: 2, unit_price: 2.2 }],
    notes: "العميل ألغى الطلب",
  },
];

export const demoOrders: Order[] = ORDERS.map((order, index) => {
  const items = (order.items ?? []).map((item, itemIndex) => ({
    id: `oi${String(index)}${String(itemIndex)}`,
    product_id: null,
    ...item,
    total_price: Math.round(item.quantity * (item.unit_price ?? 0) * 1000) / 1000,
  }));
  const subtotal = items.reduce((sum, item) => sum + (item.total_price ?? 0), 0);
  const delivery = index % 2 === 0 ? 3.5 : 0;
  return {
    id: `o0000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    store_id: DEMO_STORE_ID,
    order_number: `ORD-${1040 + index}`,
    order_type: index === 2 ? "sub" : "client",
    customer_name: order.customer_name,
    customer_phone: order.customer_phone!,
    customer_address: order.customer_address ?? null,
    status: order.status!,
    delivery_fee: delivery,
    total_amount: Math.round((subtotal + delivery) * 1000) / 1000,
    notes: order.notes ?? null,
    created_at: hoursAgo(index * 9 + 2),
    updated_at: hoursAgo(index * 9),
    items,
    items_count: items.length,
  } satisfies Order;
});

export const demoMovements: StockMovement[] = [
  ...demoProducts.slice(0, 8).map((product, index) => ({
    id: `m0000000-0000-4000-8000-0000000000${String(index + 1).padStart(2, "0")}`,
    store_id: DEMO_STORE_ID,
    product_id: product.id,
    product_name: product.name,
    employee_name: demoEmployees[index % 2].full_name,
    movement_type: index % 3 === 0 ? "in" : "out",
    quantity: (index % 4) + 1,
    reason: index % 3 === 0 ? "توريد من المورد" : "بيع في نقطة البيع",
    created_at: hoursAgo(index * 5 + 1),
  })),
];

export const demoDamages: Damage[] = [
  {
    id: "dm000000-0000-4000-8000-000000000001",
    product_id: demoProducts[2].id,
    product_name: demoProducts[2].name,
    quantity: 2,
    reason: "expired",
    notes: "انتهت صلاحية العبوة",
    cost_price: demoProducts[2].latest_cost_price,
    occurred_at: daysAgo(2),
  },
  {
    id: "dm000000-0000-4000-8000-000000000002",
    product_id: demoProducts[8].id,
    product_name: demoProducts[8].name,
    quantity: 1,
    reason: "broken",
    notes: "كسر أثناء الترتيب",
    cost_price: demoProducts[8].latest_cost_price,
    occurred_at: daysAgo(6),
  },
];
