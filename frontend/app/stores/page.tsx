"use client";

import { useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  AsyncState,
  Badge,
  Button,
  Card,
  CardsSkeleton,
  EmptyState,
  Field,
  Input,
  KV,
  Modal,
  PageHeader,
  Progress,
  SearchInput,
  StatCard,
  Switch,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { apiError, pickList, request, useApi, useDebounced } from "@/lib/api";
import { dateShort, daysUntil, money, num, planLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Store } from "@/lib/types";

export default function StoresPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 320);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: "", owner_name: "", phone: "+216", email: "", address: "" });
  const [settingsFor, setSettingsFor] = useState<Store | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useApi<any>("/stores", { query: { limit: 50, search: debounced || undefined } });
  const stores: Store[] = useMemo(() => pickList<Store>(list.data, "stores"), [list.data]);

  const openSettings = async (store: Store) => {
    setSettingsFor(store);
    setSettings(null);
    setError(null);
    try {
      const data = await request<any>(`/stores/${store.id}/settings`);
      setSettings(data.settings ?? data);
    } catch (err) {
      toast.error(apiError(err));
      setSettings({
        orders_enabled: store.orders_enabled ?? false,
        is_accepting_orders: store.is_accepting_orders ?? true,
        min_order_amount: store.min_order_amount ?? 0,
        delivery_fee: store.delivery_fee ?? 0,
        order_cutoff_time: store.order_cutoff_time ?? "",
        estimated_prep_time: store.estimated_prep_time ?? 0,
      });
    }
  };

  const saveSettings = async () => {
    if (!settingsFor || !settings) return;
    setBusy(true);
    setError(null);
    try {
      await request(`/stores/${settingsFor.id}/settings`, { method: "PUT", body: settings });
      toast.success(t("savedOk"));
      setSettingsFor(null);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const switchStore = async (store: Store) => {
    setBusy(true);
    try {
      const data = await request<any>(`/stores/${store.id}/switch`, { method: "POST" });
      if (data.token) localStorage.setItem("matjari.token", data.token);
      toast.success(data.message ?? t("switchStore"));
      window.location.reload();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const createStore = async () => {
    setError(null);
    setBusy(true);
    try {
      await request("/stores", {
        method: "POST",
        body: {
          name: form.name.trim(),
          owner_name: form.owner_name.trim() || undefined,
          phone: form.phone.trim() || undefined,
          email: form.email.trim() || undefined,
          address: form.address.trim() || undefined,
        },
      });
      toast.success(t("savedOk"));
      setCreateOpen(false);
      setForm({ name: "", owner_name: "", phone: "+216", email: "", address: "" });
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const current = stores.find((store) => store.is_current) ?? stores[0];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("stores")}
          subtitle={`${num(stores.length)} ${t("stores")}`}
          icon="store"
          actions={
            <>
              <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
                {t("refresh")}
              </Button>
              <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                {t("newStore")}
              </Button>
            </>
          }
        />

        {/* current store hero */}
        {current && (
          <section className="hero-card mb-5 enter">
            <div className="row-between flex-wrap gap-4">
              <div className="stack-sm">
                <span className="eyebrow">{t("currentStore")}</span>
                <h2 style={{ fontSize: "var(--fs-2xl)" }}>{current.name}</h2>
                <div className="row-wrap gap-2">
                  <Badge tone="info" icon="sparkles">
                    {planLabel(current.plan_type)}
                  </Badge>
                  <Badge tone="success" icon="store">
                    {current.store_code}
                  </Badge>
                  {(() => {
                    const days = daysUntil(current.expires_at);
                    return (
                      <Badge tone={days !== null && days <= 7 ? "warning" : "default"} icon="calendar">
                        {days !== null ? (days > 0 ? `${days} ${t("daysLeft")}` : t("expired")) : "—"}
                      </Badge>
                    );
                  })()}
                </div>
              </div>
              <div className="row-wrap gap-3">
                <Button variant="primary" icon="cog" onClick={() => openSettings(current)}>
                  {t("storeSettings")}
                </Button>
              </div>
            </div>

            <div className="stat-grid mt-5">
              <StatCard label={t("productsCount")} value={num(current.product_count ?? 0)} icon="tag" tone="success" />
              <StatCard label={t("employeesCount")} value={num(current.employee_count ?? 0)} icon="users" tone="info" />
              <StatCard label={t("minOrderAmount")} value={money(current.min_order_amount ?? 0)} icon="coins" tone="info" />
              <StatCard label={t("deliveryFee")} value={money(current.delivery_fee ?? 0)} icon="box" tone="warning" />
            </div>
          </section>
        )}

        <div className="mb-4">
          <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("stores")}…`} />
        </div>

        <AsyncState
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          skeleton={<CardsSkeleton count={3} />}
          isEmpty={stores.length === 0}
          empty={
            <Card>
              <EmptyState
                title="لا متاجر"
                hint="أنشئ متجراً جديداً لتبدأ"
                icon="store"
                action={
                  <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                    {t("newStore")}
                  </Button>
                }
              />
            </Card>
          }
        >
          <div className="grid grid-2">
            {stores.map((store) => {
              const days = daysUntil(store.expires_at);
              return (
                <Card key={store.id} className="card-hover">
                  <div className="row-between mb-3">
                    <div className="row gap-3">
                      <span className="stat-ico" style={{ width: 46, height: 46, borderRadius: 14 }}>
                        <Icon name="store" size={22} />
                      </span>
                      <div>
                        <div className="bold" style={{ fontSize: "var(--fs-lg)" }}>
                          {store.name}
                        </div>
                        <div className="tiny faint mono">{store.store_code ?? "—"}</div>
                      </div>
                    </div>
                    <Badge tone={store.is_current ? "success" : store.is_active ? "info" : "danger"}>
                      {store.is_current ? t("currentStore") : store.is_active ? t("active") : t("inactive")}
                    </Badge>
                  </div>

                  <div className="panel">
                    <KV k={t("phone")} v={<span className="mono" dir="ltr">{store.phone ?? "—"}</span>} />
                    <KV k={t("address")} v={store.address ?? "—"} />
                    <KV k={t("planInfo")} v={planLabel(store.plan_type)} />
                    <KV
                      k={t("expires")}
                      v={
                        <span className={days !== null && days <= 7 ? "text-warning" : undefined}>
                          {dateShort(store.expires_at)} {days !== null && days > 0 ? `(${days} ${t("daysLeft")})` : ""}
                        </span>
                      }
                    />
                  </div>

                  <div className="mt-3">
                    <div className="row-between mb-2">
                      <span className="tiny muted">
                        {num(store.product_count ?? 0)} {t("productsCount")} · {num(store.employee_count ?? 0)} {t("employeesCount")}
                      </span>
                      <span className="tiny muted">{money(store.min_order_amount ?? 0)}</span>
                    </div>
                    <Progress value={store.employee_count ?? 0} max={Math.max(store.employee_count ?? 1, 10)} />
                  </div>

                  <div className="row-wrap gap-2 mt-4">
                    {!store.is_current && (
                      <Button size="sm" variant="primary" icon="power" loading={busy} onClick={() => switchStore(store)}>
                        {t("switchStore")}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" icon="cog" onClick={() => openSettings(store)}>
                      {t("storeSettings")}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </AsyncState>

        {/* store settings */}
        <Modal
          open={!!settingsFor}
          onClose={() => setSettingsFor(null)}
          title={t("storeSettings")}
          subtitle={settingsFor?.name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setSettingsFor(null)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} disabled={!settings} onClick={saveSettings} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          {!settings ? (
            <CardsSkeleton count={3} />
          ) : (
            <div className="stack">
              <div className="panel stack">
                <Switch
                  checked={!!settings.orders_enabled}
                  onChange={(value) => setSettings((current: any) => ({ ...current, orders_enabled: value }))}
                  label={t("ordersEnabled")}
                />
                <Switch
                  checked={!!settings.is_accepting_orders}
                  onChange={(value) => setSettings((current: any) => ({ ...current, is_accepting_orders: value }))}
                  label={t("acceptingOrders")}
                />
              </div>

              <div className="grid grid-2">
                <Field label={t("minOrderAmount")}>
                  <Input
                    className="input-lg"
                    value={settings.min_order_amount ?? 0}
                    inputMode="decimal"
                    onChange={(event) =>
                      setSettings((current: any) => ({ ...current, min_order_amount: Number(event.target.value) || 0 }))
                    }
                  />
                </Field>
                <Field label={t("deliveryFee")}>
                  <Input
                    className="input-lg"
                    value={settings.delivery_fee ?? 0}
                    inputMode="decimal"
                    onChange={(event) =>
                      setSettings((current: any) => ({ ...current, delivery_fee: Number(event.target.value) || 0 }))
                    }
                  />
                </Field>
                <Field label={t("prepTime")}>
                  <Input
                    className="input-lg"
                    value={settings.estimated_prep_time ?? 0}
                    inputMode="numeric"
                    onChange={(event) =>
                      setSettings((current: any) => ({ ...current, estimated_prep_time: Number(event.target.value) || 0 }))
                    }
                  />
                </Field>
                <Field label={t("cutoffTime")}>
                  <Input
                    className="input-lg"
                    type="time"
                    value={settings.order_cutoff_time ?? ""}
                    onChange={(event) =>
                      setSettings((current: any) => ({ ...current, order_cutoff_time: event.target.value || undefined }))
                    }
                  />
                </Field>
              </div>

              {error && <Alert kind="error" title={error} />}
            </div>
          )}
        </Modal>

        {/* create store */}
        <Modal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          title={t("newStore")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreateOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={createStore} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("storeName")} required>
              <Input
                className="input-lg"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="بقالة الأمانة"
              />
            </Field>
            <Field label={`${t("ownerName")} (${t("optional")})`}>
              <Input
                className="input-lg"
                value={form.owner_name}
                onChange={(event) => setForm((current) => ({ ...current, owner_name: event.target.value }))}
              />
            </Field>
            <div className="grid grid-2">
              <Field label={t("phone")}>
                <Input
                  className="input-lg"
                  value={form.phone}
                  onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                />
              </Field>
              <Field label={t("email")}>
                <Input
                  className="input-lg"
                  value={form.email}
                  onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                />
              </Field>
            </div>
            <Field label={t("address")}>
              <Textarea
                value={form.address}
                onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
              />
            </Field>
            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
