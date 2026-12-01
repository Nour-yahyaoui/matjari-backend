"use client";

import { useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  KV,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  StatCard,
  type Column,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { apiError, authStore, request, useApi, useDebounced } from "@/lib/api";
import { dateShort, daysUntil, money, num, planLabel, relative } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Store } from "@/lib/types";

type AdminAction = "plan" | "extend" | "expire" | "password";

export default function AdminPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [adminToken, setAdminToken] = useState<string | null>(authStore.adminToken());
  const [credentials, setCredentials] = useState({ phone: "", password: "" });
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 320);

  const [action, setAction] = useState<AdminAction | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [form, setForm] = useState({ plan_type: "premium", days: "30", days_ago: "1", new_password: "", update_all: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useApi<any>("/admin/stores", {
    query: { page, limit, search: debounced || undefined },
    enabled: !!adminToken,
  });

  const stores: Store[] = useMemo(() => list.data?.stores ?? [], [list.data]);
  const total = Number(list.data?.total ?? stores.length);

  const login = async () => {
    setLoginError(null);
    setLoggingIn(true);
    try {
      const data = await request<any>("/admin/auth", {
        method: "POST",
        body: credentials,
        auth: "none",
      });
      authStore.setAdminToken(data.token);
      setAdminToken(data.token);
      toast.success(data.message ?? t("adminLogin"));
      list.reload();
    } catch (err) {
      setLoginError(apiError(err));
    } finally {
      setLoggingIn(false);
    }
  };

  const logoutAdmin = () => {
    authStore.setAdminToken(null);
    setAdminToken(null);
    toast.info(t("logout"));
  };

  const openAction = (nextAction: AdminAction, target: Store) => {
    setAction(nextAction);
    setStore(target);
    setForm({
      plan_type: ["trial", "basic", "premium"].includes(target.plan_type) ? target.plan_type : "premium",
      days: "30",
      days_ago: "1",
      new_password: "",
      update_all: false,
    });
    setError(null);
  };

  const submitAction = async () => {
    if (!action || !store) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "plan") {
        const data = await request<any>("/admin/change-plan", {
          method: "POST",
          body: { store_id: store.id, plan_type: form.plan_type },
          auth: "admin",
        });
        toast.success(data.message ?? t("savedOk"));
      } else if (action === "extend") {
        const data = await request<any>("/admin/extend-plan", {
          method: "POST",
          body: { store_id: store.id, days: Number(form.days), update_all: form.update_all },
          auth: "admin",
        });
        toast.success(data.message ?? t("savedOk"));
      } else if (action === "expire") {
        const data = await request<any>("/admin/expire-store", {
          method: "POST",
          body: { store_id: store.id, days_ago: Number(form.days_ago) },
          auth: "admin",
        });
        toast.success(data.message ?? t("savedOk"));
      } else {
        const data = await request<any>("/admin/reset-password", {
          method: "POST",
          body: { store_id: store.id, new_password: form.new_password },
          auth: "admin",
        });
        toast.success(data.message ?? t("savedOk"));
      }
      setAction(null);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Store>[] = [
    {
      key: "name",
      header: t("storeName"),
      render: (row) => (
        <div className="stack-sm">
          <span className="bold">{row.name}</span>
          <span className="tiny faint mono">{row.store_code ?? "—"}</span>
        </div>
      ),
    },
    { key: "owner_name", header: t("ownerName"), render: (row) => row.owner_name ?? "—" },
    {
      key: "phone",
      header: t("phone"),
      render: (row) => <span className="mono tiny" dir="ltr">{row.phone ?? "—"}</span>,
    },
    {
      key: "plan_type",
      header: t("planInfo"),
      align: "center",
      render: (row) => <Badge tone={row.plan_type === "premium" ? "success" : row.plan_type === "trial" ? "warning" : "info"}>{planLabel(row.plan_type)}</Badge>,
    },
    {
      key: "expires_at",
      header: t("expires"),
      align: "center",
      render: (row) => {
        const days = daysUntil(row.expires_at);
        const expired = days !== null && days <= 0;
        return (
          <div className="stack-sm" style={{ alignItems: "center" }}>
            <span className="tiny nowrap">{dateShort(row.expires_at)}</span>
            <Badge tone={expired ? "danger" : days !== null && days <= 7 ? "warning" : "success"}>
              {expired ? t("expired") : `${days} ${t("daysLeft")}`}
            </Badge>
          </div>
        );
      },
    },
    {
      key: "is_active",
      header: t("status"),
      align: "center",
      render: (row) => <Badge tone={row.is_active ? "success" : "danger"}>{row.is_active ? t("active") : t("inactive")}</Badge>,
    },
  ];

  /* ------------------------------------------------------ admin sign-in */

  if (!adminToken) {
    return (
      <RequireAuth>
        <AppShell>
          <PageHeader title={t("admin")} subtitle={t("adminLogin")} icon="shield" />
          <div className="container-sm" style={{ padding: 0, maxWidth: 560 }}>
            <Card title={t("adminLogin")} subtitle="بيانات المشرف مُعرّفة في متغيّرات البيئة ADMIN_PHONE / ADMIN_PASSWORD">
              <div className="stack">
                <Field label={t("phone")} required>
                  <Input
                    className="input-lg"
                    value={credentials.phone}
                    onChange={(event) => setCredentials((current) => ({ ...current, phone: event.target.value }))}
                    dir="ltr"
                    style={{ textAlign: "start" }}
                    placeholder="+216…"
                  />
                </Field>
                <Field label={t("password")} required>
                  <Input
                    className="input-lg"
                    type="password"
                    value={credentials.password}
                    onChange={(event) => setCredentials((current) => ({ ...current, password: event.target.value }))}
                    onKeyDown={(event) => event.key === "Enter" && login()}
                  />
                </Field>
                {loginError && <Alert kind="error" title={loginError} />}
                <Button variant="primary" size="lg" block icon="shield" loading={loggingIn} onClick={login}>
                  {t("adminLogin")}
                </Button>
                <p className="tiny faint">
                  رمز المشرف صالح 24 ساعة ويُستعمل في مسارات <span className="mono">/api/admin/*</span> فقط.
                </p>
              </div>
            </Card>
          </div>
        </AppShell>
      </RequireAuth>
    );
  }

  /* ---------------------------------------------------------- dashboard */

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("admin")}
          subtitle={`${num(total)} ${t("stores")}`}
          icon="shield"
          actions={
            <>
              <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
                {t("refresh")}
              </Button>
              <Button variant="danger" icon="logout" onClick={logoutAdmin}>
                {t("logout")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("storesList")} value={num(total)} icon="store" tone="success" />
          <StatCard
            label="بريميوم"
            value={num(stores.filter((row) => row.plan_type === "premium").length)}
            icon="sparkles"
            tone="info"
          />
          <StatCard
            label="تجريبي"
            value={num(stores.filter((row) => row.plan_type === "trial").length)}
            icon="flask"
            tone="warning"
          />
          <StatCard
            label={t("expired")}
            value={num(stores.filter((row) => (daysUntil(row.expires_at) ?? 1) <= 0).length)}
            icon="alert"
            tone="danger"
          />
        </div>

        <div className="mb-4">
          <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("stores")}…`} />
        </div>

        <DataTable<Store>
          columns={columns}
          rows={stores}
          rowKey={(row) => row.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={{ title: "لا متاجر", icon: "store" }}
          actions={(row) => (
            <>
              <Button size="sm" variant="outline" icon="sparkles" onClick={() => openAction("plan", row)}>
                {t("changePlan")}
              </Button>
              <Button size="sm" variant="ghost" icon="calendar" onClick={() => openAction("extend", row)} aria-label={t("extendPlan")} />
              <Button size="sm" variant="ghost" icon="clock" onClick={() => openAction("expire", row)} aria-label={t("expireStore")} />
              <Button size="sm" variant="ghost" icon="lock" onClick={() => openAction("password", row)} aria-label={t("resetPassword")} />
            </>
          )}
          mobileCard={(row) => {
            const days = daysUntil(row.expires_at);
            const expired = days !== null && days <= 0;
            return (
              <Card className="card-hover">
                <div className="row-between mb-3">
                  <div className="row gap-3">
                    <span className="stat-ico" style={{ width: 44, height: 44, borderRadius: 14 }}>
                      <Icon name="store" size={21} />
                    </span>
                    <div>
                      <div className="bold">{row.name}</div>
                      <div className="tiny faint mono">{row.store_code ?? "—"}</div>
                    </div>
                  </div>
                  <Badge tone={expired ? "danger" : row.is_active ? "success" : "warning"}>
                    {expired ? t("expired") : planLabel(row.plan_type)}
                  </Badge>
                </div>
                <div className="panel">
                  <KV k={t("ownerName")} v={row.owner_name ?? "—"} />
                  <KV k={t("phone")} v={<span className="mono" dir="ltr">{row.phone ?? "—"}</span>} />
                  <KV k={t("expires")} v={dateShort(row.expires_at)} />
                  <KV k={t("status")} v={row.is_active ? t("active") : t("inactive")} />
                </div>
                <div className="row-wrap gap-2 mt-3">
                  <Button size="sm" variant="primary" icon="sparkles" onClick={() => openAction("plan", row)}>
                    {t("changePlan")}
                  </Button>
                  <Button size="sm" variant="outline" icon="calendar" onClick={() => openAction("extend", row)}>
                    {t("extendPlan")}
                  </Button>
                  <Button size="sm" variant="ghost" icon="lock" onClick={() => openAction("password", row)}>
                    {t("resetPassword")}
                  </Button>
                </div>
              </Card>
            );
          }}
          footer={<Pagination page={page} limit={limit} total={total} onPage={setPage} />}
        />

        {/* actions modal */}
        <Modal
          open={!!action}
          onClose={() => setAction(null)}
          title={
            action === "plan"
              ? t("changePlan")
              : action === "extend"
                ? t("extendPlan")
                : action === "expire"
                  ? t("expireStore")
                  : t("resetPassword")
          }
          subtitle={store?.name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAction(null)}>
                {t("cancel")}
              </Button>
              <Button
                variant={action === "expire" ? "danger" : "primary"}
                loading={busy}
                onClick={submitAction}
                icon="check"
              >
                {t("confirm")}
              </Button>
            </>
          }
        >
          <div className="stack">
            {store && (
              <div className="panel">
                <KV k={t("planInfo")} v={planLabel(store.plan_type)} />
                <KV k={t("expires")} v={`${dateShort(store.expires_at)} (${daysUntil(store.expires_at)} ${t("daysLeft")})`} />
                <KV k={t("status")} v={store.is_active ? t("active") : t("inactive")} />
              </div>
            )}

            {action === "plan" && (
              <>
                <Segmented<"trial" | "basic" | "premium">
                  value={form.plan_type as "trial" | "basic" | "premium"}
                  onChange={(value) => setForm((current) => ({ ...current, plan_type: value }))}
                  options={[
                    { value: "trial", label: "تجريبي" },
                    { value: "basic", label: "أساسي" },
                    { value: "premium", label: "بريميوم" },
                  ]}
                />
                <Alert kind="warn" title="ملاحظة عن الباك-إند">
                  مسار change-plan يقبل أيضاً <span className="mono">medium</span>، لكن قيد قاعدة البيانات
                  (<span className="mono">stores_plan_type_check</span>) لا يسمح به → سيفشل الطلب. الخيارات أعلاه آمنة.
                </Alert>
              </>
            )}

            {action === "extend" && (
              <>
                <Field label={t("days")} required>
                  <Input
                    className="input-lg"
                    value={form.days}
                    onChange={(event) => setForm((current) => ({ ...current, days: event.target.value }))}
                    inputMode="numeric"
                  />
                </Field>
                <div className="row-wrap gap-2">
                  {["7", "30", "90", "365"].map((value) => (
                    <Button key={value} size="sm" variant="outline" onClick={() => setForm((current) => ({ ...current, days: value }))}>
                      {value} {t("days")}
                    </Button>
                  ))}
                </div>
              </>
            )}

            {action === "expire" && (
              <Field label="إنهاء الاشتراك قبل (أيام)" hint="1 = منتهٍ منذ الأمس">
                <Input
                  className="input-lg"
                  value={form.days_ago}
                  onChange={(event) => setForm((current) => ({ ...current, days_ago: event.target.value }))}
                  inputMode="numeric"
                />
              </Field>
            )}

            {action === "password" && (
              <Field label="كلمة المرور الجديدة" required hint="6 أحرف على الأقل">
                <Input
                  className="input-lg"
                  value={form.new_password}
                  onChange={(event) => setForm((current) => ({ ...current, new_password: event.target.value }))}
                  placeholder="newpass123"
                />
              </Field>
            )}

            {error && <Alert kind="error" title={error} />}

            {store?.created_at && (
              <p className="tiny faint">
                أُنشئ المتجر {relative(store.created_at)} · الإيراد المسجّل {money(0)}
              </p>
            )}
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
