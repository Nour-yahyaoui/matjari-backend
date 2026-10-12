"use client";

import { useEffect, useMemo, useState } from "react";
import { useDeepLinkParams } from "@/lib/use-deep-link";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  KV,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  StatCard,
  StatusBadge,
  Textarea,
  type Column,
} from "@/components/ui";
import { useConfirm, useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi, useDebounced } from "@/lib/api";
import { dateTime, money, normalizePhone, num, relative } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Order } from "@/lib/types";

type StatusFilter = "all" | "pending" | "confirmed" | "preparing" | "delivered" | "cancelled";
type OrderKind = "client" | "flat";

export default function OrdersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const params = useDeepLinkParams();

  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 320);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  const [detail, setDetail] = useState<Order | null>(null);
  const [pricing, setPricing] = useState<any | null>(null);
  const [pricingRows, setPricingRows] = useState<Array<{ product_name: string; quantity: number; unit_price: number }>>([]);
  const [deliveryFee, setDeliveryFee] = useState("0");

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    customer_name: "",
    customer_phone: "+216",
    customer_address: "",
    notes: "",
    order_type: "client" as OrderKind,
    items: [{ product_name: "", quantity: "1" }],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { storeId } = useSessionStoreId();

  const list = useApi<any>("/orders", {
    query: {
      page,
      limit,
      status: status === "all" ? undefined : status,
      search: debounced || undefined,
    },
  });

  const orders: Order[] = useMemo(() => pickList<Order>(list.data, "orders"), [list.data]);
  const total = pickTotal(list.data, orders.length);

  useEffect(() => {
    if (params.get("new") === "1") setFormOpen(true);
  }, [params]);

  const setOrderStatus = async (order: Order, next: string, action?: "confirm" | "deliver" | "cancel") => {
    try {
      if (action === "confirm") {
        await request(`/orders/${order.id}/confirm`, { method: "POST" });
      } else if (action === "deliver") {
        await request("/orders/deliver", { method: "POST", body: { order_id: order.id } });
      } else if (action === "cancel") {
        await request("/orders/cancel", { method: "POST", body: { order_id: order.id } });
      } else {
        await request(`/orders/${order.id}/status`, { method: "PUT", body: { status: next } });
      }
      toast.success(t("savedOk"));
      list.reload();
      setDetail(null);
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const openPricing = async (order: Order) => {
    try {
      const data = await request<any>(`/orders/${order.id}/price`);
      const rows = (data.items ?? []).map((item: any) => ({
        product_name: item.product_name,
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price ?? 0),
      }));
      setPricingRows(rows.length ? rows : (order.items ?? []).map((item) => ({
        product_name: item.product_name,
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price ?? 0),
      })));
      setDeliveryFee(String(order.delivery_fee ?? 0));
      setPricing(order);
      setError(null);
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const savePricing = async () => {
    if (!pricing) return;
    setBusy(true);
    setError(null);
    try {
      await request(`/orders/${pricing.id}/price`, {
        method: "PUT",
        body: { items: pricingRows, delivery_fee: Number(deliveryFee) || 0 },
      });
      toast.success(t("confirmPrice"));
      setPricing(null);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const removeOrder = async (order: Order) => {
    const ok = await confirm({ title: `${t("delete")} ${order.order_number ?? order.id.slice(0, 8)}?`, danger: true });
    if (!ok) return;
    try {
      await request("/orders", { method: "DELETE", query: { id: order.id } });
      toast.success(t("deletedOk"));
      list.reload();
      setDetail(null);
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const createOrder = async () => {
    setError(null);
    const items = form.items
      .filter((item) => item.product_name.trim().length > 0)
      .map((item) => ({
        product_name: item.product_name.trim(),
        quantity: Number(item.quantity) || 1,
      }));

    if (form.customer_name.trim().length < 2) return setError("اسم العميل مطلوب");
    if (!/^\+216\d{8}$/.test(normalizePhone(form.customer_phone))) return setError("صيغة الهاتف: +216XXXXXXXX");
    if (items.length === 0) return setError("أضف منتجات إلى الطلب");

    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        customer_name: form.customer_name.trim(),
        customer_phone: normalizePhone(form.customer_phone),
        customer_address: form.customer_address.trim() || undefined,
        items,
        notes: form.notes.trim() || undefined,
      };
      if (form.order_type === "client") {
        body.store_id = storeId;
        await request("/orders", { method: "POST", body });
      } else {
        await request("/orders/flat", { method: "POST", body });
      }
      toast.success(t("savedOk"));
      setFormOpen(false);
      setForm({
        customer_name: "",
        customer_phone: "+216",
        customer_address: "",
        notes: "",
        order_type: "client",
        items: [{ product_name: "", quantity: "1" }],
      });
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Order>[] = [
    {
      key: "customer_name",
      header: t("customerName"),
      render: (order) => (
        <div className="stack-sm">
          <span className="bold">{order.customer_name}</span>
          <span className="tiny faint mono" dir="ltr">
            {order.customer_phone}
          </span>
        </div>
      ),
    },
    {
      key: "order_number",
      header: "رقم الطلب",
      render: (order) => (
        <div className="stack-sm">
          <span className="mono small">{order.order_number ?? order.id.slice(0, 8)}</span>
          <Badge tone={order.order_type === "sub" ? "violet" : order.order_type === "flat" ? "cyan" : "default"}>
            {order.order_type === "sub" ? t("subOrder") : order.order_type === "flat" ? t("flatOrder") : t("clientOrder")}
          </Badge>
        </div>
      ),
    },
    { key: "items_count", header: t("orderItems"), align: "center", render: (order) => num(order.items_count ?? order.items?.length ?? 0) },
    { key: "total_amount", header: t("total"), align: "end", render: (order) => <span className="bold">{money(order.total_amount)}</span> },
    { key: "status", header: t("status"), align: "center", render: (order) => <StatusBadge status={order.status} /> },
    {
      key: "created_at",
      header: t("date"),
      align: "end",
      render: (order) => <span className="tiny muted nowrap">{relative(order.created_at)}</span>,
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("orders")}
          subtitle={`${num(total)} طلب`}
          icon="box"
          actions={
            <>
              <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
                {t("refresh")}
              </Button>
              <Button variant="primary" icon="plus" onClick={() => setFormOpen(true)}>
                {t("newOrder")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("orders")} value={num(total)} icon="box" tone="violet" />
          <StatCard
            label={t("pendingOrders")}
            value={num(orders.filter((order) => ["pending", "confirmed", "preparing"].includes(order.status)).length)}
            icon="clock"
            tone="amber"
          />
          <StatCard
            label="تم التسليم"
            value={num(orders.filter((order) => order.status === "delivered").length)}
            icon="check"
            tone="neon"
          />
          <StatCard
            label={t("revenue")}
            value={money(orders.reduce((sum, order) => sum + Number(order.total_amount ?? 0), 0))}
            icon="coins"
            tone="cyan"
            foot="قيمة الطلبات المعروضة"
          />
        </div>

        <div className="row-wrap gap-3 mb-4">
          <div style={{ flex: 1, minWidth: 220 }}>
            <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("customerName")}…`} />
          </div>
        </div>

        <div className="scroll-x mb-4">
          <Segmented<StatusFilter>
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: "all", label: t("all") },
              { value: "pending", label: "قيد الانتظار" },
              { value: "confirmed", label: "مؤكد" },
              { value: "preparing", label: "قيد التحضير" },
              { value: "delivered", label: "تم التسليم" },
              { value: "cancelled", label: "ملغى" },
            ]}
          />
        </div>

        <DataTable<Order>
          columns={columns}
          rows={orders}
          rowKey={(order) => order.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          onRowClick={setDetail}
          empty={{ title: "لا طلبات", hint: "أنشئ طلباً جديداً للعملاء", icon: "box" }}
          actions={(order) => (
            <>
              {order.status === "pending" && (
                <Button size="sm" variant="primary" icon="check" onClick={() => openPricing(order)}>
                  {t("confirmPrice")}
                </Button>
              )}
              {["confirmed", "preparing", "ready"].includes(order.status) && (
                <Button size="sm" variant="outline" icon="box" onClick={() => setOrderStatus(order, "delivered", "deliver")}>
                  {t("deliverOrder")}
                </Button>
              )}
              {!["delivered", "cancelled"].includes(order.status) && (
                <Button size="sm" variant="ghost" icon="close" onClick={() => setOrderStatus(order, "cancelled", "cancel")} aria-label={t("cancelOrder")} />
              )}
              <Button size="sm" variant="ghost" icon="trash" onClick={() => removeOrder(order)} aria-label={t("delete")} />
            </>
          )}
          footer={<Pagination page={page} limit={limit} total={total} onPage={setPage} />}
        />

        {/* order detail */}
        <Modal
          open={!!detail}
          onClose={() => setDetail(null)}
          title={detail?.order_number ?? t("details")}
          subtitle={
            <span className="row gap-2 flex-wrap">
              <StatusBadge status={detail?.status ?? "pending"} />
              <Badge tone="cyan">{detail?.order_type === "sub" ? t("subOrder") : detail?.order_type === "flat" ? t("flatOrder") : t("clientOrder")}</Badge>
            </span>
          }
          footer={
            <>
              {detail?.status === "pending" && (
                <Button variant="primary" icon="coins" onClick={() => { const order = detail; setDetail(null); if (order) openPricing(order); }}>
                  {t("confirmPrice")}
                </Button>
              )}
              {detail && ["confirmed", "preparing", "ready"].includes(detail.status) && (
                <Button variant="primary" icon="box" onClick={() => setOrderStatus(detail, "delivered", "deliver")}>
                  {t("deliverOrder")}
                </Button>
              )}
              {detail && !["delivered", "cancelled"].includes(detail.status) && (
                <Button variant="danger" icon="close" onClick={() => setOrderStatus(detail, "cancelled", "cancel")}>
                  {t("cancelOrder")}
                </Button>
              )}
            </>
          }
        >
          {detail && (
            <div className="stack">
              <div className="panel">
                <KV k={t("customerName")} v={detail.customer_name} />
                <KV k={t("customerPhone")} v={<span className="mono" dir="ltr">{detail.customer_phone}</span>} />
                <KV k={t("customerAddress")} v={detail.customer_address ?? "—"} />
                <KV k={t("date")} v={dateTime(detail.created_at)} />
                <KV k={t("deliverFee")} v={money(detail.delivery_fee ?? 0)} />
                <KV k={t("total")} v={<span className="bold">{money(detail.total_amount)}</span>} />
                {detail.notes && <KV k={t("notes")} v={detail.notes} />}
              </div>

              <div>
                <div className="card-title mb-3">{t("orderItems")}</div>
                <div className="list">
                  {(detail.items ?? []).map((item, index) => (
                    <div className="list-row" key={item.id ?? index}>
                      <span className="stat-ico">
                        <Icon name="tag" size={18} />
                      </span>
                      <div className="list-main">
                        <span className="list-title">{item.product_name}</span>
                        <span className="list-sub">× {item.quantity}</span>
                      </div>
                      <span className="bold">{money(item.total_price ?? (item.unit_price ?? 0) * item.quantity)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Modal>

        {/* pricing */}
        <Modal
          open={!!pricing}
          onClose={() => setPricing(null)}
          title={t("confirmPrice")}
          subtitle={pricing?.customer_name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPricing(null)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={savePricing} icon="check">
                {t("confirm")}
              </Button>
            </>
          }
        >
          <div className="stack">
            {pricingRows.map((row, index) => (
              <div className="panel" key={index}>
                <div className="row-between mb-2">
                  <span className="bold truncate">{row.product_name}</span>
                  <Badge>× {row.quantity}</Badge>
                </div>
                <Field label={t("sellingPrice")}>
                  <Input
                    value={row.unit_price}
                    inputMode="decimal"
                    onChange={(event) =>
                      setPricingRows((rows) =>
                        rows.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, unit_price: Number(event.target.value) || 0 } : item
                        )
                      )
                    }
                  />
                </Field>
                <div className="row-between mt-2">
                  <span className="small muted">{t("total")}</span>
                  <span className="bold">{money(row.unit_price * row.quantity)}</span>
                </div>
              </div>
            ))}

            <Field label={t("deliverFee")}>
              <Input className="input-lg" value={deliveryFee} onChange={(event) => setDeliveryFee(event.target.value)} inputMode="decimal" />
            </Field>

            <div className="row-between panel">
              <span className="bold">{t("total")}</span>
              <span className="bold" style={{ fontSize: "var(--fs-xl)" }}>
                {money(pricingRows.reduce((sum, row) => sum + row.unit_price * row.quantity, 0) + (Number(deliveryFee) || 0))}
              </span>
            </div>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>

        {/* create */}
        <Modal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          title={t("newOrder")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={createOrder} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Segmented<OrderKind>
              value={form.order_type}
              onChange={(value) => setForm((current) => ({ ...current, order_type: value }))}
              options={[
                { value: "client", label: t("clientOrder"), icon: "heart" },
                { value: "flat", label: t("flatOrder"), icon: "box" },
              ]}
            />
            <p className="tiny faint">
              {form.order_type === "client"
                ? "طلب عميل مرتبط بالمتجر الحالي (يتطلّب store_id)."
                : "طلب مباشر سريع بدون ربط المتجر."}
            </p>

            <div className="grid grid-2">
              <Field label={t("customerName")} required>
                <Input
                  className="input-lg"
                  value={form.customer_name}
                  onChange={(event) => setForm((current) => ({ ...current, customer_name: event.target.value }))}
                  placeholder="محمد الجريء"
                />
              </Field>
              <Field label={t("customerPhone")} required>
                <Input
                  className="input-lg"
                  value={form.customer_phone}
                  onChange={(event) => setForm((current) => ({ ...current, customer_phone: event.target.value }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                  inputMode="tel"
                />
              </Field>
            </div>

            <Field label={`${t("customerAddress")} (${t("optional")})`}>
              <Input
                value={form.customer_address}
                onChange={(event) => setForm((current) => ({ ...current, customer_address: event.target.value }))}
                placeholder="المنستير، شارع الحبيب بورقيبة"
              />
            </Field>

            <div>
              <div className="row-between mb-2">
                <span className="label">{t("orderItems")}</span>
                <Button
                  size="sm"
                  variant="outline"
                  icon="plus"
                  onClick={() => setForm((current) => ({ ...current, items: [...current.items, { product_name: "", quantity: "1" }] }))}
                >
                  {t("add")}
                </Button>
              </div>
              <div className="stack-sm">
                {form.items.map((item, index) => (
                  <div className="row gap-2" key={index}>
                    <Input
                      value={item.product_name}
                      placeholder={`${t("selectProduct")}…`}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          items: current.items.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, product_name: event.target.value } : row
                          ),
                        }))
                      }
                    />
                    <Input
                      value={item.quantity}
                      inputMode="numeric"
                      style={{ width: 90, textAlign: "center" }}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          items: current.items.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, quantity: event.target.value } : row
                          ),
                        }))
                      }
                    />
                    {form.items.length > 1 && (
                      <Button
                        variant="ghost"
                        icon="close"
                        onClick={() =>
                          setForm((current) => ({ ...current, items: current.items.filter((_, rowIndex) => rowIndex !== index) }))
                        }
                        aria-label={t("delete")}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <Field label={`${t("notes")} (${t("optional")})`}>
              <Textarea
                value={form.notes}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                placeholder="يرجى الاتصال قبل التوصيل…"
              />
            </Field>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}

/** storeId comes from the JWT payload (session) — needed by POST /orders. */
function useSessionStoreId() {
  const [storeId, setStoreId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const token = localStorage.getItem("matjari.token");
      const part = token?.split(".")[1];
      if (!part) return;
      const payload = JSON.parse(decodeURIComponent(escape(atob(part.replace(/-/g, "+").replace(/_/g, "/")))));
      setStoreId(payload.storeId ?? null);
    } catch {
      setStoreId(null);
    }
  }, []);
  return { storeId };
}
