"use client";

import { useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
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
  StatCard,
  Textarea,
  type Column,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi, useDebounced } from "@/lib/api";
import { dateShort, money, normalizePhone, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Client } from "@/lib/types";

export default function ClientsPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 320);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ full_name: "", phone: "+216", password: "", email: "", address: "" });
  const [detail, setDetail] = useState<Client | null>(null);
  const [debtFor, setDebtFor] = useState<Client | null>(null);
  const [debtForm, setDebtForm] = useState({ amount: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useApi<any>("/clients", {
    query: { limit, offset: (page - 1) * limit, search: debounced || undefined },
  });

  const clients: Client[] = useMemo(() => pickList<Client>(list.data, "clients"), [list.data]);
  const total = pickTotal(list.data, clients.length);

  const create = async () => {
    setError(null);
    const phone = normalizePhone(form.phone);
    if (form.full_name.trim().length < 2) return setError("الاسم الكامل مطلوب");
    if (!/^\+216\d{8}$/.test(phone)) return setError("صيغة الهاتف: +216XXXXXXXX");
    if (form.password.length < 6) return setError("كلمة المرور 6 أحرف على الأقل");

    setBusy(true);
    try {
      await request("/auth/client/register", {
        method: "POST",
        body: {
          full_name: form.full_name.trim(),
          phone,
          password: form.password,
          email: form.email.trim() || undefined,
          address: form.address.trim() || undefined,
        },
        auth: "none",
      });
      toast.success(t("savedOk"));
      setFormOpen(false);
      setForm({ full_name: "", phone: "+216", password: "", email: "", address: "" });
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const createDebt = async () => {
    if (!debtFor) return;
    setError(null);
    setBusy(true);
    try {
      await request("/debts", {
        method: "POST",
        body: {
          customer_name: debtFor.full_name,
          customer_phone: debtFor.phone,
          total_amount: Number(debtForm.amount),
          notes: debtForm.notes.trim() || undefined,
        },
      });
      toast.success(t("savedOk"));
      setDebtFor(null);
      setDebtForm({ amount: "", notes: "" });
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Client>[] = [
    {
      key: "full_name",
      header: t("fullName"),
      render: (client) => (
        <div className="row gap-3">
          <span className="avatar avatar-sm">{client.full_name?.slice(0, 2)}</span>
          <div className="stack-sm">
            <span className="bold">{client.full_name}</span>
            <span className="tiny faint mono" dir="ltr">
              {client.phone}
            </span>
          </div>
        </div>
      ),
    },
    { key: "email", header: t("email"), render: (client) => client.email ?? <span className="faint">—</span> },
    { key: "address", header: t("address"), render: (client) => <span className="truncate">{client.address ?? "—"}</span> },
    {
      key: "orders_count",
      header: t("orders_count"),
      align: "center",
      render: (client) => (client.orders_count === undefined ? <span className="faint">—</span> : num(client.orders_count)),
    },
    {
      key: "created_at",
      header: "تاريخ التسجيل",
      align: "end",
      render: (client) => <span className="tiny muted nowrap">{dateShort(client.created_at)}</span>,
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("clients")}
          subtitle={`${num(total)} ${t("clients")}`}
          icon="heart"
          actions={
            <>
              <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
                {t("refresh")}
              </Button>
              <Button variant="primary" icon="plus" onClick={() => setFormOpen(true)}>
                {t("newClient")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("clients")} value={num(total)} icon="heart" tone="magenta" />
          <StatCard label={t("active")} value={num(clients.filter((client) => client.is_active).length)} icon="check" tone="neon" />
          <StatCard
            label={t("orders_count")}
            value={num(clients.reduce((sum, client) => sum + Number(client.orders_count ?? 0), 0))}
            icon="box"
            tone="violet"
          />
          <StatCard
            label={t("totalSpent")}
            value={money(clients.reduce((sum, client) => sum + Number(client.total_spent ?? 0), 0))}
            icon="coins"
            tone="cyan"
          />
        </div>

        <div className="mb-4">
          <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("clients")}…`} />
        </div>

        <DataTable<Client>
          columns={columns}
          rows={clients}
          rowKey={(client) => client.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          onRowClick={setDetail}
          empty={{
            title: "لا عملاء",
            hint: "أنشئ حساب عميل ليطلب من متجرك",
            icon: "heart",
            action: (
              <Button variant="primary" icon="plus" onClick={() => setFormOpen(true)}>
                {t("newClient")}
              </Button>
            ),
          }}
          actions={(client) => (
            <>
              <Button size="sm" variant="outline" icon="wallet" onClick={() => { setDebtFor(client); setDebtForm({ amount: "", notes: "" }); }}>
                {t("newDebt")}
              </Button>
              <Button size="sm" variant="ghost" icon="eye" onClick={() => setDetail(client)} aria-label={t("details")} />
            </>
          )}
          footer={<Pagination page={page} limit={limit} total={total} onPage={setPage} />}
        />

        {/* client detail */}
        <Modal
          open={!!detail}
          onClose={() => setDetail(null)}
          title={detail?.full_name}
          subtitle={
            <span className="row gap-2">
              <Badge tone={detail?.is_active ? "neon" : "red"}>{detail?.is_active ? t("active") : t("inactive")}</Badge>
              {detail?.orders_count !== undefined && <Badge tone="cyan">{detail.orders_count} {t("orders_count")}</Badge>}
            </span>
          }
          footer={
            <>
              <a href={`tel:${detail?.phone ?? ""}`}>
                <Button variant="outline" icon="phone">
                  {t("phone")}
                </Button>
              </a>
              <Button
                variant="primary"
                icon="wallet"
                onClick={() => {
                  const client = detail;
                  setDetail(null);
                  if (client) {
                    setDebtFor(client);
                    setDebtForm({ amount: "", notes: "" });
                  }
                }}
              >
                {t("newDebt")}
              </Button>
            </>
          }
        >
          {detail && (
            <div className="panel">
              <KV k={t("phone")} v={<span className="mono" dir="ltr">{detail.phone}</span>} />
              <KV k={t("email")} v={detail.email ?? "—"} />
              <KV k={t("address")} v={detail.address ?? "—"} />
              <KV k="تاريخ التسجيل" v={dateShort(detail.created_at)} />
              {detail.orders_count !== undefined && <KV k={t("orders_count")} v={num(detail.orders_count)} />}
              {detail.total_spent !== undefined && <KV k={t("totalSpent")} v={money(detail.total_spent)} />}
            </div>
          )}
        </Modal>

        {/* new client */}
        <Modal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          title={t("newClient")}
          subtitle="يستعمل العميل رقم هاتفه وكلمة المرور للطلب من التطبيق"
          footer={
            <>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={create} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("fullName")} required>
              <Input
                className="input-lg"
                value={form.full_name}
                onChange={(event) => setForm((current) => ({ ...current, full_name: event.target.value }))}
                placeholder="سميرة بن عمر"
              />
            </Field>
            <div className="grid grid-2">
              <Field label={t("phone")} required>
                <Input
                  className="input-lg"
                  value={form.phone}
                  onChange={(event) => setForm((current) => ({ ...current, phone: normalizePhone(event.target.value) }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                  inputMode="tel"
                />
              </Field>
              <Field label={t("password")} required hint="6 أحرف على الأقل">
                <Input
                  className="input-lg"
                  type="password"
                  value={form.password}
                  onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
                />
              </Field>
            </div>
            <Field label={`${t("email")} (${t("optional")})`}>
              <Input
                className="input-lg"
                value={form.email}
                onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                dir="ltr"
                style={{ textAlign: "start" }}
                placeholder="client@mail.tn"
              />
            </Field>
            <Field label={`${t("address")} (${t("optional")})`}>
              <Textarea
                value={form.address}
                onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
                placeholder="المنستير، طريق الساحل"
              />
            </Field>
            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>

        {/* debt for client */}
        <Modal
          open={!!debtFor}
          onClose={() => setDebtFor(null)}
          title={t("newDebt")}
          subtitle={debtFor?.full_name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDebtFor(null)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={createDebt} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("totalAmount")} required>
              <Input
                className="input-lg"
                value={debtForm.amount}
                onChange={(event) => setDebtForm((current) => ({ ...current, amount: event.target.value }))}
                inputMode="decimal"
                placeholder="150"
              />
            </Field>
            <Field label={`${t("notes")} (${t("optional")})`}>
              <Textarea
                value={debtForm.notes}
                onChange={(event) => setDebtForm((current) => ({ ...current, notes: event.target.value }))}
              />
            </Field>
            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
