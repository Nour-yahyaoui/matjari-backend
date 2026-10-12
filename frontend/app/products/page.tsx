"use client";

import { useEffect, useMemo, useState } from "react";
import { useDeepLinkParams } from "@/lib/use-deep-link";
import { AppShell, RequireAuth } from "@/components/shell";
import {
  Alert,
  AsyncState,
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Toolbar,
  StatCard,
  type Column,
} from "@/components/ui";
import { useConfirm, useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi, useDebounced } from "@/lib/api";
import { money, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Product } from "@/lib/types";

const emptyForm = {
  name: "",
  barcode: "",
  category: "",
  cost_price: "",
  initial_quantity: "",
  min_stock_alert: "5",
  image_url: "",
};

export default function ProductsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const params = useDeepLinkParams();

  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const debounced = useDebounced(search, 320);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [stockForm, setStockForm] = useState({ quantity: "", cost_price: "", supplier: "", invoice_ref: "" });

  const list = useApi<any>("/products", {
    query: { page, limit, search: debounced || undefined, category: category || undefined },
  });

  const products: Product[] = useMemo(() => pickList<Product>(list.data, "products"), [list.data]);
  const total = pickTotal(list.data, products.length);

  const categories = useMemo(
    () => [...new Set(products.map((product) => product.category).filter(Boolean))] as string[],
    [products]
  );

  // deep link: /products?new=1 opens the create modal
  useEffect(() => {
    if (params.get("new") === "1") {
      setEditing(null);
      setForm(emptyForm);
      setFormOpen(true);
    }
  }, [params]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    setForm({
      name: product.name,
      barcode: product.barcode ?? "",
      category: product.category ?? "",
      cost_price: String(product.latest_cost_price ?? ""),
      initial_quantity: "",
      min_stock_alert: String(product.min_stock_alert ?? 5),
      image_url: product.image_url ?? "",
    });
    setFormError(null);
    setFormOpen(true);
  };

  const submit = async () => {
    setFormError(null);
    if (form.name.trim().length < 2) return setFormError("اسم المنتج مطلوب (حرفان على الأقل)");

    setBusy(true);
    try {
      if (editing) {
        await request(`/products/${editing.id}`, {
          method: "PUT",
          body: {
            name: form.name.trim(),
            barcode: form.barcode.trim() || undefined,
            category: form.category.trim() || undefined,
            min_stock_alert: Number(form.min_stock_alert) || 0,
            image_url: form.image_url.trim() || undefined,
          },
        });
        toast.success(t("savedOk"));
      } else {
        if (!(Number(form.cost_price) > 0)) {
          setBusy(false);
          return setFormError("سعر الشراء مطلوب");
        }
        await request("/products", {
          method: "POST",
          body: {
            name: form.name.trim(),
            barcode: form.barcode.trim() || undefined,
            category: form.category.trim() || undefined,
            cost_price: Number(form.cost_price),
            initial_quantity: Number(form.initial_quantity) || 0,
            min_stock_alert: Number(form.min_stock_alert) || 5,
          },
        });
        toast.success(t("savedOk"));
      }
      setFormOpen(false);
      list.reload();
    } catch (error) {
      setFormError(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const archive = async (product: Product) => {
    const ok = await confirm({ title: `${t("archive")}: ${product.name}?`, danger: true });
    if (!ok) return;
    try {
      await request(`/products/${product.id}`, { method: "DELETE" });
      toast.success(t("deletedOk"));
      list.reload();
    } catch (error) {
      toast.error(apiError(error));
    }
  };

  const addStock = async () => {
    if (!stockFor) return;
    setBusy(true);
    try {
      await request("/stock", {
        method: "POST",
        body: {
          product_id: stockFor.id,
          quantity: Number(stockForm.quantity),
          cost_price: Number(stockForm.cost_price) || Number(stockFor.latest_cost_price),
          supplier: stockForm.supplier || undefined,
          invoice_ref: stockForm.invoice_ref || undefined,
        },
      });
      toast.success(t("savedOk"));
      setStockFor(null);
      setStockForm({ quantity: "", cost_price: "", supplier: "", invoice_ref: "" });
      list.reload();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Product>[] = [
    {
      key: "name",
      header: t("name"),
      render: (product) => (
        <div className="stack-sm">
          <span className="bold">{product.name}</span>
          <span className="tiny faint mono" dir="ltr">
            {product.barcode ?? "—"}
          </span>
        </div>
      ),
    },
    {
      key: "category",
      header: t("category"),
      render: (product) => product.category ?? <span className="faint">—</span>,
    },
    {
      key: "cost",
      header: t("cost"),
      align: "end",
      render: (product) => money(product.latest_cost_price),
    },
    {
      key: "stock",
      header: t("stock"),
      align: "center",
      render: (product) => {
        const low = (product.current_stock ?? 0) <= (product.min_stock_alert || 5);
        const out = (product.current_stock ?? 0) <= 0;
        return (
          <Badge tone={out ? "danger" : low ? "warning" : "success"}>
            {num(product.current_stock ?? 0)} {t("quantity")}
          </Badge>
        );
      },
    },
    {
      key: "min_stock_alert",
      header: t("minStock"),
      align: "center",
      render: (product) => <span className="muted">{num(product.min_stock_alert ?? 5)}</span>,
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("products")}
          subtitle={`${num(total)} ${t("productsCount")}`}
          icon="tag"
          actions={
            <>
              <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
                {t("refresh")}
              </Button>
              <Button variant="primary" icon="plus" onClick={openCreate}>
                {t("newProduct")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("productsCount")} value={num(total)} icon="tag" tone="success" />
          <StatCard
            label={t("lowStock")}
            value={num(products.filter((product) => (product.current_stock ?? 0) <= (product.min_stock_alert || 5)).length)}
            icon="alert"
            tone="warning"
            foot="منتجات تحت حد التنبيه"
          />
          <StatCard
            label={t("outOfStock")}
            value={num(products.filter((product) => (product.current_stock ?? 0) <= 0).length)}
            icon="wifiOff"
            tone="danger"
          />
          <StatCard
            label={t("stock")}
            value={num(products.reduce((sum, product) => sum + (product.current_stock ?? 0), 0))}
            icon="layers"
            tone="info"
            foot="قطعة في المخزون"
          />
        </div>

        <Toolbar>
          <div style={{ flex: 1, minWidth: 240 }}>
            <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("products")}…`} />
          </div>
          <Select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            style={{ minWidth: 170 }}
            aria-label={t("category")}
          >
            <option value="">{t("all")}</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
          {(search || category) && (
            <Button
              variant="ghost"
              icon="close"
              onClick={() => {
                setSearch("");
                setCategory("");
              }}
            >
              {t("close")}
            </Button>
          )}
        </Toolbar>

        <DataTable<Product>
          columns={columns}
          rows={products}
          rowKey={(product) => product.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={{
            title: t("noResults"),
            hint: search ? "جرّب كلمة أخرى" : "أضف أول منتج لمتجرك",
            icon: "tag",
            action: (
              <Button variant="primary" icon="plus" onClick={openCreate}>
                {t("newProduct")}
              </Button>
            ),
          }}
          actions={(product) => (
            <>
              <Button size="sm" variant="outline" icon="plus" onClick={() => { setStockFor(product); setStockForm({ quantity: "", cost_price: String(product.latest_cost_price ?? ""), supplier: "", invoice_ref: "" }); }}>
                {t("addStock")}
              </Button>
              <Button size="sm" variant="ghost" icon="edit" onClick={() => openEdit(product)} aria-label={t("edit")} />
              <Button size="sm" variant="ghost" icon="trash" onClick={() => archive(product)} aria-label={t("delete")} />
            </>
          )}
          footer={
            <Pagination page={page} limit={limit} total={total} onPage={setPage} />
          }
        />

        {/* create / edit */}
        <Modal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          title={editing ? t("editProduct") : t("newProduct")}
          subtitle={editing ? editing.name : "أضف منتجاً جديداً إلى متجرك"}
          footer={
            <>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={submit} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("name")} required>
              <Input
                className="input-lg"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="زيت زيتون بكر 1 ل"
              />
            </Field>

            <div className="grid grid-2">
              <Field label={t("barcode")} hint="امسح أو اكتب الباركود">
                <Input
                  value={form.barcode}
                  onChange={(event) => setForm((current) => ({ ...current, barcode: event.target.value }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                  placeholder="6191234567890"
                  inputMode="numeric"
                />
              </Field>
              <Field label={t("category")}>
                <Input
                  value={form.category}
                  onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                  placeholder="مواد غذائية"
                />
              </Field>
            </div>

            <div className="grid grid-2">
              <Field label={t("cost")} required>
                <Input
                  value={form.cost_price}
                  onChange={(event) => setForm((current) => ({ ...current, cost_price: event.target.value }))}
                  inputMode="decimal"
                  placeholder="18.500"
                />
              </Field>
              {!editing && (
                <Field label={t("initialQty")}>
                  <Input
                    value={form.initial_quantity}
                    onChange={(event) => setForm((current) => ({ ...current, initial_quantity: event.target.value }))}
                    inputMode="numeric"
                    placeholder="24"
                  />
                </Field>
              )}
              <Field label={t("minStock")}>
                <Input
                  value={form.min_stock_alert}
                  onChange={(event) => setForm((current) => ({ ...current, min_stock_alert: event.target.value }))}
                  inputMode="numeric"
                />
              </Field>
            </div>

            {editing && (
              <Field label={t("imageUrl")} hint="اختياري — رابط صورة المنتج">
                <Input
                  value={form.image_url}
                  onChange={(event) => setForm((current) => ({ ...current, image_url: event.target.value }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                  placeholder="https://…"
                />
              </Field>
            )}

            {formError && <Alert kind="error" title={formError} />}
          </div>
        </Modal>

        {/* add stock */}
        <Modal
          open={!!stockFor}
          onClose={() => setStockFor(null)}
          title={t("addStock")}
          subtitle={stockFor?.name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setStockFor(null)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={addStock} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <div className="grid grid-2">
              <Field label={t("quantity")} required>
                <Input
                  className="input-lg"
                  value={stockForm.quantity}
                  onChange={(event) => setStockForm((current) => ({ ...current, quantity: event.target.value }))}
                  inputMode="numeric"
                  placeholder="24"
                />
              </Field>
              <Field label={t("cost")} required>
                <Input
                  className="input-lg"
                  value={stockForm.cost_price}
                  onChange={(event) => setStockForm((current) => ({ ...current, cost_price: event.target.value }))}
                  inputMode="decimal"
                />
              </Field>
            </div>
            <Field label={`${t("supplier")} (${t("optional")})`}>
              <Input
                value={stockForm.supplier}
                onChange={(event) => setStockForm((current) => ({ ...current, supplier: event.target.value }))}
                placeholder="شركة الأمل للتوزيع"
              />
            </Field>
            <Field label={`${t("invoiceRef")} (${t("optional")})`}>
              <Input
                value={stockForm.invoice_ref}
                onChange={(event) => setStockForm((current) => ({ ...current, invoice_ref: event.target.value }))}
                placeholder="FA-2451"
              />
            </Field>
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
