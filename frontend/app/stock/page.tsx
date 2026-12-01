"use client";

import { useEffect, useMemo, useState } from "react";
import { useDeepLinkParams } from "@/lib/use-deep-link";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  Badge,
  Button,
  CardsSkeleton,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  Select,
  StatCard,
  StatusBadge,
  Textarea,
  type Column,
} from "@/components/ui";
import { useConfirm, useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi, useDebounced } from "@/lib/api";
import { dateTime, money, num, relative } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Damage, Product, StockBatch, StockMovement } from "@/lib/types";

type Tab = "batches" | "movements" | "damages";

const DAMAGE_REASONS = [
  { value: "expired", label: "انتهت الصلاحية" },
  { value: "broken", label: "مكسور / تالف" },
  { value: "lost", label: "مفقود" },
  { value: "damaged_transport", label: "تلف أثناء النقل" },
  { value: "other", label: "سبب آخر" },
];

export default function StockPage() {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const params = useDeepLinkParams();

  const [tab, setTab] = useState<Tab>("batches");
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  const [addOpen, setAddOpen] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const debouncedProduct = useDebounced(productSearch, 300);
  const [addForm, setAddForm] = useState({
    product_id: "",
    quantity: "",
    cost_price: "",
    supplier: "",
    invoice_ref: "",
  });

  const [damageOpen, setDamageOpen] = useState(false);
  const [damageForm, setDamageForm] = useState({
    product_id: "",
    batch_id: "",
    quantity: "",
    reason: "expired",
    notes: "",
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const batches = useApi<any>("/stock", { query: { limit, offset: (page - 1) * limit } });
  const movements = useApi<any>("/stock/movements", { query: { limit: 50 } });
  const damages = useApi<any>("/stock/damage-list", { query: { limit, offset: (page - 1) * limit } });
  const products = useApi<any>("/products", { query: { limit: 100 } });
  const productResults = useApi<any>(debouncedProduct.trim().length >= 2 ? "/products/search" : null, {
    query: { q: debouncedProduct.trim(), limit: 8 },
  });

  const batchRows: StockBatch[] = useMemo(() => pickList<StockBatch>(batches.data, "batches"), [batches.data]);
  const movementRows: StockMovement[] = useMemo(() => pickList<StockMovement>(movements.data, "movements"), [movements.data]);
  const damageRows: Damage[] = useMemo(() => pickList<Damage>(damages.data, "losses", "damages"), [damages.data]);
  const productRows: Product[] = useMemo(() => pickList<Product>(products.data, "products"), [products.data]);

  const stockValue = batchRows.reduce(
    (sum, batch) => sum + Number(batch.current_quantity ?? 0) * Number(batch.cost_price ?? 0),
    0
  );

  useEffect(() => {
    if (params.get("add") === "1") setAddOpen(true);
    const productId = params.get("product");
    if (productId) {
      setAddForm((current) => ({ ...current, product_id: productId }));
      setAddOpen(true);
    }
  }, [params]);

  const reloadAll = () => {
    batches.reload();
    movements.reload();
    damages.reload();
    products.reload();
  };

  const submitStock = async () => {
    setError(null);
    if (!addForm.product_id) return setError(t("selectProduct"));
    if (!(Number(addForm.quantity) > 0)) return setError("الكمية مطلوبة");
    if (!(Number(addForm.cost_price) > 0)) return setError("سعر الشراء مطلوب");

    setBusy(true);
    try {
      await request("/stock", {
        method: "POST",
        body: {
          product_id: addForm.product_id,
          quantity: Number(addForm.quantity),
          cost_price: Number(addForm.cost_price),
          supplier: addForm.supplier || undefined,
          invoice_ref: addForm.invoice_ref || undefined,
        },
      });
      toast.success(t("savedOk"));
      setAddOpen(false);
      setAddForm({ product_id: "", quantity: "", cost_price: "", supplier: "", invoice_ref: "" });
      setProductSearch("");
      reloadAll();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitDamage = async () => {
    setError(null);
    if (!damageForm.product_id) return setError(t("selectProduct"));
    if (!(Number(damageForm.quantity) > 0)) return setError("الكمية مطلوبة");

    setBusy(true);
    try {
      await request("/stock/damage", {
        method: "POST",
        body: {
          product_id: damageForm.product_id,
          batch_id: damageForm.batch_id || undefined,
          quantity: Number(damageForm.quantity),
          reason: damageForm.reason,
          notes: damageForm.notes || undefined,
        },
      });
      toast.success(t("savedOk"));
      setDamageOpen(false);
      setDamageForm({ product_id: "", batch_id: "", quantity: "", reason: "expired", notes: "" });
      reloadAll();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const batchColumns: Column<StockBatch>[] = [
    {
      key: "product_name",
      header: t("products"),
      render: (batch) => (
        <div className="stack-sm">
          <span className="bold">{batch.product_name ?? "—"}</span>
          <span className="tiny faint">{batch.product_category ?? ""}</span>
        </div>
      ),
    },
    { key: "cost_price", header: t("cost"), align: "end", render: (batch) => money(batch.cost_price) },
    { key: "initial_quantity", header: `الكمية الأولية`, align: "center", render: (batch) => num(batch.initial_quantity) },
    {
      key: "current_quantity",
      header: t("stockLeft"),
      align: "center",
      render: (batch) => <Badge tone={batch.current_quantity > 0 ? "success" : "warning"}>{num(batch.current_quantity)}</Badge>,
    },
    {
      key: "value",
      header: "القيمة",
      align: "end",
      render: (batch) => money(Number(batch.current_quantity ?? 0) * Number(batch.cost_price ?? 0)),
    },
    { key: "supplier", header: t("supplier"), render: (batch) => batch.supplier ?? <span className="faint">—</span> },
    {
      key: "date_received",
      header: t("date"),
      align: "end",
      render: (batch) => <span className="tiny muted nowrap">{relative(batch.date_received)}</span>,
    },
  ];

  const movementColumns: Column<StockMovement>[] = [
    {
      key: "product_name",
      header: t("products"),
      render: (movement) => <span className="bold">{movement.product_name ?? "—"}</span>,
    },
    {
      key: "movement_type",
      header: "النوع",
      align: "center",
      render: (movement) => (
        <Badge tone={movement.movement_type === "in" ? "success" : movement.movement_type === "damage" ? "danger" : "warning"}>
          {movement.movement_type === "in" ? "إدخال" : movement.movement_type === "damage" ? "تلف" : "إخراج"}
        </Badge>
      ),
    },
    { key: "quantity", header: t("quantity"), align: "center", render: (movement) => num(movement.quantity) },
    { key: "reason", header: t("reason"), render: (movement) => movement.reason ?? "—" },
    { key: "employee_name", header: t("soldBy"), render: (movement) => movement.employee_name ?? "—" },
    {
      key: "created_at",
      header: t("date"),
      align: "end",
      render: (movement) => <span className="tiny muted nowrap">{dateTime(movement.created_at)}</span>,
    },
  ];

  const damageColumns: Column<Damage>[] = [
    {
      key: "product_name",
      header: t("products"),
      render: (damage) => <span className="bold">{damage.product_name ?? "—"}</span>,
    },
    { key: "quantity", header: t("quantity"), align: "center", render: (damage) => num(damage.quantity) },
    {
      key: "reason",
      header: t("reason"),
      align: "center",
      render: (damage) => (
        <Badge tone="danger">{DAMAGE_REASONS.find((reason) => reason.value === damage.reason)?.label ?? damage.reason}</Badge>
      ),
    },
    {
      key: "cost",
      header: "تكلفة الخسارة",
      align: "end",
      render: (damage) => money(Number(damage.quantity ?? 0) * Number(damage.cost_price ?? 0)),
    },
    { key: "notes", header: t("notes"), render: (damage) => damage.notes ?? "—" },
    {
      key: "occurred_at",
      header: t("date"),
      align: "end",
      render: (damage) => <span className="tiny muted nowrap">{dateTime(damage.occurred_at)}</span>,
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("stock")}
          subtitle={`${num(batchRows.length)} دفعة · ${num(batchRows.length && batchRows[0] ? batchRows.reduce((s, b) => s + Number(b.current_quantity ?? 0), 0) : 0)} ${t("quantity")}`}
          icon="layers"
          actions={
            <>
              <Button variant="ghost" icon="alert" onClick={() => setDamageOpen(true)}>
                {t("reportDamage")}
              </Button>
              <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)}>
                {t("addStock")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard
            label="قيمة المخزون"
            value={money(stockValue)}
            icon="coins"
            tone="success"
            foot="بسعر الشراء"
          />
          <StatCard
            label={t("stock")}
            value={num(batchRows.reduce((sum, batch) => sum + Number(batch.current_quantity ?? 0), 0))}
            icon="layers"
            tone="info"
            foot={`${num(batchRows.length)} دفعة`}
          />
          <StatCard
            label={t("damages")}
            value={num(damageRows.length)}
            icon="alert"
            tone="danger"
            foot={money(damageRows.reduce((sum, damage) => sum + Number(damage.quantity ?? 0) * Number(damage.cost_price ?? 0), 0))}
          />
          <StatCard
            label={t("movements")}
            value={num(movementRows.length)}
            icon="refresh"
            tone="info"
            foot="آخر الحركات"
          />
        </div>

        <div className="scroll-x mb-4">
          <Segmented<Tab>
            value={tab}
            onChange={(value) => {
              setTab(value);
              setPage(1);
            }}
            options={[
              { value: "batches", label: "الدفعات", icon: "layers" },
              { value: "movements", label: t("movements"), icon: "refresh" },
              { value: "damages", label: t("damages"), icon: "alert" },
            ]}
          />
        </div>

        {tab === "batches" && (
          <DataTable<StockBatch>
            columns={batchColumns}
            rows={batchRows}
            rowKey={(batch) => batch.id}
            loading={batches.loading}
            error={batches.error}
            onRetry={batches.reload}
            empty={{ title: "لا دفعات مخزون", hint: "أضف مخزوناً ليظهر هنا", icon: "layers", action: <Button variant="primary" icon="plus" onClick={() => setAddOpen(true)}>{t("addStock")}</Button> }}
            actions={(batch) => (
              <Button
                size="sm"
                variant="ghost"
                icon="alert"
                onClick={() => {
                  setDamageForm({
                    product_id: batch.product_id,
                    batch_id: batch.id,
                    quantity: "",
                    reason: "expired",
                    notes: "",
                  });
                  setDamageOpen(true);
                }}
                aria-label={t("reportDamage")}
              />
            )}
            footer={<Pagination page={page} limit={limit} total={pickTotal(batches.data, batchRows.length)} onPage={setPage} />}
          />
        )}

        {tab === "movements" && (
          <DataTable<StockMovement>
            columns={movementColumns}
            rows={movementRows}
            rowKey={(movement) => movement.id}
            loading={movements.loading}
            error={movements.error}
            onRetry={movements.reload}
            empty={{ title: "لا حركات", icon: "refresh" }}
          />
        )}

        {tab === "damages" && (
          <DataTable<Damage>
            columns={damageColumns}
            rows={damageRows}
            rowKey={(damage) => damage.id}
            loading={damages.loading}
            error={damages.error}
            onRetry={damages.reload}
            empty={{ title: "لا تلفيات", hint: "ممتاز — لا خسائر مسجلة", icon: "check" }}
            footer={<Pagination page={page} limit={limit} total={pickTotal(damages.data, damageRows.length)} onPage={setPage} />}
          />
        )}

        {/* add stock */}
        <Modal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          title={t("addStock")}
          subtitle="إدخال دفعة جديدة إلى المخزون"
          footer={
            <>
              <Button variant="ghost" onClick={() => setAddOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={submitStock} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("selectProduct")} required>
              <Select
                value={addForm.product_id}
                onChange={(event) => {
                  const product = productRows.find((item) => item.id === event.target.value);
                  setAddForm((current) => ({
                    ...current,
                    product_id: event.target.value,
                    cost_price: String(product?.latest_cost_price ?? current.cost_price),
                  }));
                }}
              >
                <option value="">— اختر منتجاً —</option>
                {productRows.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({product.current_stock})
                  </option>
                ))}
              </Select>
            </Field>

            <SearchInput value={productSearch} onChange={setProductSearch} placeholder="ابحث عن منتج…" />
            {(productResults.data?.products ?? []).length > 0 && (
              <div className="list">
                {productResults.data.products.slice(0, 4).map((product: Product) => (
                  <button
                    className="list-row"
                    key={product.id}
                    onClick={() => {
                      setAddForm((current) => ({
                        ...current,
                        product_id: product.id,
                        cost_price: String(product.latest_cost_price ?? ""),
                      }));
                      setProductSearch("");
                    }}
                  >
                    <span className="list-main">
                      <span className="list-title truncate">{product.name}</span>
                      <span className="list-sub">{money(product.latest_cost_price)}</span>
                    </span>
                    <Icon name="plus" size={18} />
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-2">
              <Field label={t("quantity")} required>
                <Input
                  className="input-lg"
                  value={addForm.quantity}
                  onChange={(event) => setAddForm((current) => ({ ...current, quantity: event.target.value }))}
                  inputMode="numeric"
                  placeholder="24"
                />
              </Field>
              <Field label={t("cost")} required>
                <Input
                  className="input-lg"
                  value={addForm.cost_price}
                  onChange={(event) => setAddForm((current) => ({ ...current, cost_price: event.target.value }))}
                  inputMode="decimal"
                />
              </Field>
            </div>

            <div className="grid grid-2">
              <Field label={`${t("supplier")} (${t("optional")})`}>
                <Input
                  value={addForm.supplier}
                  onChange={(event) => setAddForm((current) => ({ ...current, supplier: event.target.value }))}
                  placeholder="شركة الأمل للتوزيع"
                />
              </Field>
              <Field label={`${t("invoiceRef")} (${t("optional")})`}>
                <Input
                  value={addForm.invoice_ref}
                  onChange={(event) => setAddForm((current) => ({ ...current, invoice_ref: event.target.value }))}
                  placeholder="FA-2451"
                />
              </Field>
            </div>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>

        {/* report damage */}
        <Modal
          open={damageOpen}
          onClose={() => setDamageOpen(false)}
          title={t("reportDamage")}
          subtitle="سيتم خصم الكمية من المخزون وتسجيل الخسارة"
          footer={
            <>
              <Button variant="ghost" onClick={() => setDamageOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="danger" loading={busy} onClick={submitDamage} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("selectProduct")} required>
              <Select
                value={damageForm.product_id}
                onChange={(event) => setDamageForm((current) => ({ ...current, product_id: event.target.value }))}
              >
                <option value="">— اختر منتجاً —</option>
                {batchRows.map((batch) => (
                  <option key={batch.id} value={batch.product_id}>
                    {batch.product_name} ({batch.current_quantity})
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t("batch")} hint="اتركه فارغاً لاستعمال أقدم دفعة">
              <Select
                value={damageForm.batch_id}
                onChange={(event) => setDamageForm((current) => ({ ...current, batch_id: event.target.value }))}
              >
                <option value="">— تلقائي (FIFO) —</option>
                {batchRows
                  .filter((batch) => !damageForm.product_id || batch.product_id === damageForm.product_id)
                  .map((batch) => (
                    <option key={batch.id} value={batch.id}>
                      {batch.product_name} — {num(batch.current_quantity)} قطعة · {batch.invoice_ref ?? batch.id.slice(0, 6)}
                    </option>
                  ))}
              </Select>
            </Field>

            <div className="grid grid-2">
              <Field label={t("quantity")} required>
                <Input
                  className="input-lg"
                  value={damageForm.quantity}
                  onChange={(event) => setDamageForm((current) => ({ ...current, quantity: event.target.value }))}
                  inputMode="numeric"
                />
              </Field>
              <Field label={t("reason")} required>
                <Select
                  value={damageForm.reason}
                  onChange={(event) => setDamageForm((current) => ({ ...current, reason: event.target.value }))}
                >
                  {DAMAGE_REASONS.map((reason) => (
                    <option key={reason.value} value={reason.value}>
                      {reason.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <Field label={`${t("notes")} (${t("optional")})`}>
              <Textarea
                value={damageForm.notes}
                onChange={(event) => setDamageForm((current) => ({ ...current, notes: event.target.value }))}
                placeholder="تفاصيل إضافية…"
              />
            </Field>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
