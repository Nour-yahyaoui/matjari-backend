"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Segmented,
  Skeleton,
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { apiError, request, useApi, useDebounced } from "@/lib/api";
import { money, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Product } from "@/lib/types";

interface CartLine {
  productId: string;
  name: string;
  quantity: number;
  sellingPrice: number;
  costPrice: number;
  stock: number;
  barcode: string | null;
}

export default function PosPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [barcode, setBarcode] = useState("");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [scanning, setScanning] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payment, setPayment] = useState<"cash" | "credit">("cash");
  const [customer, setCustomer] = useState({ name: "", phone: "+216" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);

  const debouncedSearch = useDebounced(search, 300);
  const searchResults = useApi<any>(
    debouncedSearch.trim().length >= 2 ? "/products/search" : null,
    { query: { q: debouncedSearch.trim(), limit: 8 } }
  );

  useEffect(() => {
    barcodeRef.current?.focus();
  }, []);

  const total = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity * line.sellingPrice, 0),
    [cart]
  );
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const estimatedProfit = cart.reduce(
    (sum, line) => sum + (line.sellingPrice - line.costPrice) * line.quantity,
    0
  );

  const addLine = (product: any, quantity = 1) => {
    const stockLeft = Number(product.current_stock ?? product.total_stock ?? 0);
    const cost = Number(product.latest_cost_price ?? product.cost_price ?? 0);
    const price = Number(product.selling_price ?? Math.round(cost * 1.3 * 1000) / 1000);

    setCart((current) => {
      const existing = current.find((line) => line.productId === product.id);
      if (existing) {
        const nextQty = existing.quantity + quantity;
        if (stockLeft > 0 && nextQty > stockLeft) {
          toast.error(`المخزون غير كافٍ — المتوفر ${stockLeft}`);
          return current;
        }
        return current.map((line) =>
          line.productId === product.id ? { ...line, quantity: nextQty } : line
        );
      }
      if (stockLeft <= 0) {
        toast.error(`${product.name}: نفد من المخزون`, "أضف مخزوناً أولاً من صفحة المخزون");
      }
      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          quantity,
          sellingPrice: price,
          costPrice: cost,
          stock: stockLeft,
          barcode: product.barcode ?? null,
        },
      ];
    });
  };

  const scan = async () => {
    const code = barcode.trim();
    if (!code) return;
    setScanning(true);
    setError(null);
    try {
      const data = await request<any>("/barcode", { query: { barcode: code, action: "pos-add" } });
      const product = data?.data?.product;
      if (!product) {
        setError(t("notFoundBarcode"));
        return;
      }
      addLine(
        {
          id: product.id,
          name: product.name,
          barcode: product.barcode,
          current_stock: product.total_stock,
          latest_cost_price: product.latest_cost_price,
          selling_price: Math.round(Number(product.latest_cost_price ?? 0) * 1.3 * 1000) / 1000,
        },
        1
      );
      setBarcode("");
      toast.success(`${product.name} — ${t("addToCart")}`);
    } catch (err) {
      const message = apiError(err);
      setError(message);
      toast.error(message);
    } finally {
      setScanning(false);
      barcodeRef.current?.focus();
    }
  };

  const setQuantity = (productId: string, quantity: number) => {
    setCart((current) =>
      current
        .map((line) => {
          if (line.productId !== productId) return line;
          if (quantity <= 0) return { ...line, quantity: 0 };
          if (line.stock > 0 && quantity > line.stock) {
            toast.error(`المخزون غير كافٍ — المتوفر ${line.stock}`);
            return { ...line, quantity: line.stock };
          }
          return { ...line, quantity };
        })
        .filter((line) => line.quantity > 0)
    );
  };

  const setPrice = (productId: string, price: number) =>
    setCart((current) =>
      current.map((line) => (line.productId === productId ? { ...line, sellingPrice: price } : line))
    );

  const checkout = async () => {
    if (cart.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const created: string[] = [];
      for (const line of cart) {
        const data = await request<any>("/sales", {
          method: "POST",
          body: {
            product_id: line.productId,
            quantity: line.quantity,
            selling_price: line.sellingPrice,
          },
        });
        created.push(...(data?.sale?.sales_ids ?? []));
      }

      if (payment === "credit") {
        if (customer.name.trim().length < 2) {
          throw new Error(t("customerName") + " مطلوب");
        }
        await request("/debts", {
          method: "POST",
          body: {
            customer_name: customer.name.trim(),
            customer_phone: customer.phone.trim() || undefined,
            total_amount: Math.round(total * 1000) / 1000,
            sale_id: created.length === 1 ? created[0] : undefined,
            notes: `بيع على الدين — ${count} قطعة`,
          },
        });
      }

      toast.success(t("saleDone"), `${money(total)} · ${count} ${t("quantity")}`);
      setCart([]);
      setCheckoutOpen(false);
      setCustomer({ name: "", phone: "+216" });
      barcodeRef.current?.focus();
    } catch (err) {
      const message = apiError(err);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("pos")}
          subtitle={t("scanBarcode")}
          icon="scan"
          actions={
            <>
              <Badge tone="success" icon="cart">
                {count} {t("quantity")}
              </Badge>
              <Badge tone="info" icon="coins">
                {money(total)}
              </Badge>
            </>
          }
        />

        <div className="grid" style={{ gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr)", alignItems: "start" }}>
          {/* left: scanner + search */}
          <div className="stack">
            <Card>
              <div className="scanner">
                <span className="search-ico" style={{ position: "static", color: "var(--neon)" }}>
                  <Icon name="scan" size={24} />
                </span>
                <Input
                  ref={barcodeRef}
                  value={barcode}
                  onChange={(event) => setBarcode(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && scan()}
                  placeholder={t("scanBarcode")}
                  inputMode="numeric"
                  aria-label={t("barcode")}
                />
                <Button variant="primary" loading={scanning} onClick={scan} icon="plus">
                  {t("scan")}
                </Button>
              </div>
              {error && (
                <div className="mt-3">
                  <Alert kind="error" title={error} />
                </div>
              )}
              <p className="tiny faint mt-3">
                يعمل مع قارئ الباركود (يرسل Enter تلقائياً) أو بالكتابة اليدوية.
              </p>
            </Card>

            <Card title={t("products")} subtitle={t("search")}>
              <SearchInput value={search} onChange={setSearch} placeholder={t("searchPlaceholder")} />

              <div className="list mt-4">
                {debouncedSearch.trim().length < 2 ? (
                  <EmptyState
                    title={t("search")}
                    hint="اكتب حرفين على الأقل للبحث بالاسم أو الباركود"
                    icon="search"
                  />
                ) : searchResults.loading ? (
                  Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} height={64} radius={14} />)
                ) : searchResults.error ? (
                  <Alert kind="error" title={searchResults.error.message} action={<Button size="sm" onClick={searchResults.reload} icon="refresh">{t("retry")}</Button>} />
                ) : (searchResults.data?.products ?? []).length === 0 ? (
                  <EmptyState title={t("noResults")} icon="tag" />
                ) : (
                  (searchResults.data?.products ?? []).map((product: Product) => (
                    <button className="list-row" key={product.id} onClick={() => addLine(product)}>
                      <span className="stat-ico">
                        <Icon name="tag" size={19} />
                      </span>
                      <span className="list-main">
                        <span className="list-title truncate">{product.name}</span>
                        <span className="list-sub mono" dir="ltr">
                          {product.barcode ?? "—"} · {t("stockLeft")}: {product.current_stock}
                        </span>
                      </span>
                      <span className="stack-sm" style={{ alignItems: "flex-end" }}>
                        <span className="bold">{money(product.latest_cost_price)}</span>
                        <Badge tone={product.current_stock > 0 ? "success" : "danger"}>
                          {product.current_stock > 0 ? t("addToCart") : t("outOfStock")}
                        </Badge>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* right: cart */}
          <div className="stack">
            <Card
              title={t("cart")}
              subtitle={`${count} ${t("quantity")} · ${money(total)}`}
              action={
                cart.length > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    onClick={() => setCart([])}
                  >
                    {t("delete")}
                  </Button>
                ) : undefined
              }
            >
              {cart.length === 0 ? (
                <EmptyState title={t("emptyCart")} hint={t("scanBarcode")} icon="cart" />
              ) : (
                <div className="list">
                  {cart.map((line) => (
                    <div className="cart-item" key={line.productId}>
                      <div className="list-main">
                        <div className="list-title truncate">{line.name}</div>
                        <div className="list-sub">
                          {money(line.costPrice)} → <span className="text-success bold">{money(line.sellingPrice)}</span>
                          {line.stock > 0 && <span className="faint"> · {t("stockLeft")}: {line.stock}</span>}
                        </div>
                        <div className="row gap-2 mt-2">
                          <div className="qty">
                            <button onClick={() => setQuantity(line.productId, line.quantity - 1)} aria-label="-">
                              −
                            </button>
                            <span>{line.quantity}</span>
                            <button onClick={() => setQuantity(line.productId, line.quantity + 1)} aria-label="+">
                              +
                            </button>
                          </div>
                          <Input
                            aria-label={t("sellingPrice")}
                            value={line.sellingPrice}
                            inputMode="decimal"
                            onChange={(event) => setPrice(line.productId, Number(event.target.value) || 0)}
                            style={{ width: 110, minHeight: 44, textAlign: "center" }}
                          />
                        </div>
                      </div>
                      <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                        <span className="bold nowrap">{money(line.quantity * line.sellingPrice)}</span>
                        <button className="icon-btn" style={{ width: 36, height: 36 }} onClick={() => setQuantity(line.productId, 0)} aria-label={t("delete")}>
                          <Icon name="close" size={17} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>

        {/* sticky total bar */}
        {cart.length > 0 && (
          <div className="total-bar mt-4">
            <div className="flex-1">
              <div className="tiny muted">{t("total")}</div>
              <div className="bold" style={{ fontSize: "var(--fs-xl)" }}>
                {money(total)}
              </div>
              <div className="tiny text-success">
                {t("profit")}: {money(estimatedProfit)}
              </div>
            </div>
            <Button variant="primary" size="lg" icon="check" onClick={() => setCheckoutOpen(true)}>
              {t("checkout")}
            </Button>
          </div>
        )}

        <Modal
          open={checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
          title={t("checkout")}
          subtitle={`${count} ${t("quantity")} · ${money(total)}`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCheckoutOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={checkout} icon="check">
                {t("confirm")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Segmented<"cash" | "credit">
              value={payment}
              onChange={setPayment}
              options={[
                { value: "cash", label: t("paid"), icon: "coins" },
                { value: "credit", label: t("onDebt"), icon: "wallet" },
              ]}
            />

            {payment === "credit" && (
              <div className="stack">
                <Field label={t("customerName")} required>
                  <Input
                    className="input-lg"
                    value={customer.name}
                    onChange={(event) => setCustomer((c) => ({ ...c, name: event.target.value }))}
                    placeholder="محمد الجريء"
                  />
                </Field>
                <Field label={`${t("customerPhone")} (${t("optional")})`}>
                  <Input
                    className="input-lg"
                    value={customer.phone}
                    onChange={(event) => setCustomer((c) => ({ ...c, phone: event.target.value }))}
                    dir="ltr"
                    style={{ textAlign: "start" }}
                  />
                </Field>
              </div>
            )}

            <div className="panel">
              {cart.map((line) => (
                <div className="kv" key={line.productId}>
                  <span className="kv-key truncate" style={{ maxWidth: "60%" }}>
                    {line.name} × {line.quantity}
                  </span>
                  <span className="kv-val">{money(line.quantity * line.sellingPrice)}</span>
                </div>
              ))}
              <div className="kv">
                <span className="kv-key bold">{t("total")}</span>
                <span className="kv-val" style={{ fontSize: "var(--fs-lg)" }}>
                  {money(total)}
                </span>
              </div>
            </div>

            <StatusBadge status={payment === "cash" ? "paid" : "pending"} />
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
