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
  Progress,
  SearchInput,
  Segmented,
  StatCard,
  StatusBadge,
  Textarea,
  type Column,
} from "@/components/ui";
import { useConfirm, useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi, useDebounced } from "@/lib/api";
import { dateShort, daysUntil, money, num, todayISO } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Debt } from "@/lib/types";

type StatusFilter = "all" | "active" | "overdue" | "paid";

export default function DebtsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const params = useDeepLinkParams();

  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 320);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  const [payFor, setPayFor] = useState<Debt | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash" });
  const [detail, setDetail] = useState<any | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Debt | null>(null);
  const [form, setForm] = useState({
    customer_name: "",
    customer_phone: "+216",
    total_amount: "",
    due_date: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useApi<any>("/debts", {
    query: {
      limit,
      offset: (page - 1) * limit,
      status: status === "all" ? undefined : status,
      customer_name: debounced || undefined,
    },
  });

  const debts: Debt[] = useMemo(() => pickList<Debt>(list.data, "debts"), [list.data]);
  const total = pickTotal(list.data, debts.length);

  const summary = useMemo(() => {
    const remaining = debts.reduce((sum, debt) => sum + Number(debt.remaining_balance ?? 0), 0);
    const paid = debts.reduce((sum, debt) => sum + Number(debt.paid_amount ?? 0), 0);
    return (
      list.data?.summary ?? {
        total: remaining + paid,
        remaining,
        paid,
      }
    );
  }, [debts, list.data]);

  useEffect(() => {
    if (params.get("new") === "1") {
      setEditing(null);
      setForm({ customer_name: "", customer_phone: "+216", total_amount: "", due_date: "", notes: "" });
      setFormOpen(true);
    }
  }, [params]);

  const openCreate = () => {
    setEditing(null);
    setForm({ customer_name: "", customer_phone: "+216", total_amount: "", due_date: "", notes: "" });
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (debt: Debt) => {
    setEditing(debt);
    setForm({
      customer_name: debt.customer_name,
      customer_phone: debt.customer_phone ?? "+216",
      total_amount: String(debt.total_amount ?? ""),
      due_date: debt.due_date?.slice(0, 10) ?? "",
      notes: debt.notes ?? "",
    });
    setError(null);
    setFormOpen(true);
  };

  const submitForm = async () => {
    setError(null);
    setBusy(true);
    try {
      const body = {
        customer_name: form.customer_name.trim(),
        customer_phone: form.customer_phone.trim() || undefined,
        total_amount: Number(form.total_amount),
        due_date: form.due_date || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editing) {
        await request("/debts", { method: "PUT", body: { id: editing.id, ...body } });
        toast.success(t("savedOk"));
      } else {
        await request("/debts", { method: "POST", body });
        toast.success(t("savedOk"));
      }
      setFormOpen(false);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (debt: Debt) => {
    const ok = await confirm({
      title: `${t("delete")} ${debt.customer_name}?`,
      message: `${money(debt.remaining_balance)} ${t("remaining")}`,
      danger: true,
      confirmLabel: t("delete"),
    });
    if (!ok) return;
    try {
      await request("/debts", { method: "DELETE", query: { id: debt.id } });
      toast.success(t("deletedOk"));
      list.reload();
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const openPay = (debt: Debt) => {
    setPayFor(debt);
    setPayForm({ amount: String(debt.remaining_balance ?? ""), method: "cash" });
    setError(null);
  };

  const pay = async () => {
    if (!payFor) return;
    setBusy(true);
    setError(null);
    try {
      const data = await request<any>(`/debts/${payFor.id}/pay`, {
        method: "POST",
        body: { amount_paid: Number(payForm.amount), payment_method: payForm.method },
      });
      toast.success(data?.message ?? t("savedOk"), money(payForm.amount));
      setPayFor(null);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (debt: Debt) => {
    setDetail({ loading: true, debt });
    try {
      const data = await request<any>(`/debts/${debt.id}`);
      setDetail({ loading: false, debt: data.debt ?? debt, payments: data.payments ?? [] });
    } catch {
      setDetail({ loading: false, debt, payments: [] });
    }
  };

  const exportCsv = async () => {
    try {
      const csv = await request<string>("/debts/export");
      const blob = new Blob([typeof csv === "string" ? csv : JSON.stringify(csv)], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `debts-${todayISO()}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(t("exportCsv"));
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const columns: Column<Debt>[] = [
    {
      key: "customer_name",
      header: t("customerName"),
      render: (debt) => (
        <div className="stack-sm">
          <span className="bold">{debt.customer_name}</span>
          <span className="tiny faint mono" dir="ltr">
            {debt.customer_phone ?? "—"}
          </span>
        </div>
      ),
    },
    { key: "total_amount", header: t("totalAmount"), align: "end", render: (debt) => money(debt.total_amount) },
    { key: "paid_amount", header: t("paidAmount"), align: "end", render: (debt) => <span className="text-success">{money(debt.paid_amount ?? 0)}</span> },
    {
      key: "remaining_balance",
      header: t("remaining"),
      align: "end",
      render: (debt) => (
        <div className="stack-sm" style={{ alignItems: "flex-end", minWidth: 120 }}>
          <span className="bold">{money(debt.remaining_balance)}</span>
          <div style={{ width: 110 }}>
            <Progress
              value={Number(debt.paid_amount ?? 0)}
              max={Math.max(Number(debt.total_amount ?? 1), 1)}
              tone={debt.status === "overdue" ? "danger" : undefined}
            />
          </div>
        </div>
      ),
    },
    { key: "status", header: t("status"), align: "center", render: (debt) => <StatusBadge status={debt.status} /> },
    {
      key: "due_date",
      header: t("dueDate"),
      align: "end",
      render: (debt) => {
        if (!debt.due_date) return <span className="faint">—</span>;
        const days = daysUntil(debt.due_date);
        const late = days !== null && days < 0 && debt.status !== "paid";
        return (
          <div className="stack-sm" style={{ alignItems: "flex-end" }}>
            <span className="tiny nowrap">{dateShort(debt.due_date)}</span>
            {days !== null && debt.status !== "paid" && (
              <Badge tone={late ? "danger" : days <= 3 ? "warning" : "default"}>
                {late ? `متأخر ${Math.abs(days)} يوم` : `${days} يوم`}
              </Badge>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("debts")}
          subtitle={`${num(total)} ${t("debts")}`}
          icon="wallet"
          actions={
            <>
              <Button variant="ghost" icon="download" onClick={exportCsv}>
                {t("exportCsv")}
              </Button>
              <Button variant="primary" icon="plus" onClick={openCreate}>
                {t("newDebt")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("totalAmount")} value={money(summary.total ?? 0)} icon="coins" tone="info" />
          <StatCard label={t("remaining")} value={money(summary.remaining ?? 0)} icon="wallet" tone="warning" />
          <StatCard label={t("paidAmount")} value={money(summary.paid ?? 0)} icon="check" tone="success" />
          <StatCard
            label={t("overdue")}
            value={num(debts.filter((debt) => debt.status === "overdue").length)}
            icon="alert"
            tone="danger"
            foot="ديون متأخرة"
          />
        </div>

        <div className="row-wrap gap-3 mb-4">
          <div style={{ flex: 1, minWidth: 220 }}>
            <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("customerName")}…`} />
          </div>
          <Segmented<StatusFilter>
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: "all", label: t("all") },
              { value: "active", label: "نشط" },
              { value: "overdue", label: "متأخر" },
              { value: "paid", label: "مدفوع" },
            ]}
          />
        </div>

        <DataTable<Debt>
          columns={columns}
          rows={debts}
          rowKey={(debt) => debt.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          onRowClick={openDetail}
          empty={{
            title: "لا ديون",
            hint: "سجّل ديناً جديداً للعملاء الذين يشترون بالأجل",
            icon: "wallet",
            action: (
              <Button variant="primary" icon="plus" onClick={openCreate}>
                {t("newDebt")}
              </Button>
            ),
          }}
          actions={(debt) => (
            <>
              {debt.status !== "paid" && (
                <Button size="sm" variant="primary" icon="coins" onClick={() => openPay(debt)}>
                  {t("payDebt")}
                </Button>
              )}
              <Button size="sm" variant="ghost" icon="edit" onClick={() => openEdit(debt)} aria-label={t("edit")} />
              <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(debt)} aria-label={t("delete")} />
            </>
          )}
          footer={<Pagination page={page} limit={limit} total={total} onPage={setPage} />}
        />

        {/* payment */}
        <Modal
          open={!!payFor}
          onClose={() => setPayFor(null)}
          title={t("collectPayment")}
          subtitle={payFor?.customer_name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPayFor(null)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={pay} icon="check">
                {t("payDebt")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <div className="panel">
              <KV k={t("totalAmount")} v={money(payFor?.total_amount ?? 0)} />
              <KV k={t("paidAmount")} v={money(payFor?.paid_amount ?? 0)} />
              <KV k={t("remaining")} v={<span className="text-warning bold">{money(payFor?.remaining_balance ?? 0)}</span>} />
            </div>

            <Field label={t("amount")} required hint={`الحد الأقصى: ${money(payFor?.remaining_balance ?? 0)}`}>
              <Input
                className="input-lg"
                value={payForm.amount}
                onChange={(event) => setPayForm((current) => ({ ...current, amount: event.target.value }))}
                inputMode="decimal"
              />
            </Field>

            <Segmented<"cash" | "transfer">
              value={payForm.method as "cash" | "transfer"}
              onChange={(value) => setPayForm((current) => ({ ...current, method: value }))}
              options={[
                { value: "cash", label: t("cash"), icon: "coins" },
                { value: "transfer", label: t("transfer"), icon: "wallet" },
              ]}
            />

            <div className="row-wrap gap-2">
              {[0.25, 0.5, 1].map((fraction) => (
                <Button
                  key={fraction}
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setPayForm((current) => ({
                      ...current,
                      amount: String(Math.round(Number(payFor?.remaining_balance ?? 0) * fraction * 1000) / 1000),
                    }))
                  }
                >
                  {fraction === 1 ? "المبلغ كاملاً" : `${fraction * 100}%`}
                </Button>
              ))}
            </div>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>

        {/* create / edit */}
        <Modal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          title={editing ? t("edit") : t("newDebt")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={submitForm} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("customerName")} required>
              <Input
                className="input-lg"
                value={form.customer_name}
                onChange={(event) => setForm((current) => ({ ...current, customer_name: event.target.value }))}
                placeholder="محمد الجريء"
              />
            </Field>
            <div className="grid grid-2">
              <Field label={t("customerPhone")}>
                <Input
                  className="input-lg"
                  value={form.customer_phone}
                  onChange={(event) => setForm((current) => ({ ...current, customer_phone: event.target.value }))}
                  dir="ltr"
                  style={{ textAlign: "start" }}
                />
              </Field>
              <Field label={t("totalAmount")} required>
                <Input
                  className="input-lg"
                  value={form.total_amount}
                  onChange={(event) => setForm((current) => ({ ...current, total_amount: event.target.value }))}
                  inputMode="decimal"
                  placeholder="240"
                />
              </Field>
            </div>
            <Field label={`${t("dueDate")} (${t("optional")})`}>
              <Input
                className="input-lg"
                type="date"
                value={form.due_date}
                onChange={(event) => setForm((current) => ({ ...current, due_date: event.target.value }))}
              />
            </Field>
            <Field label={`${t("notes")} (${t("optional")})`}>
              <Textarea
                value={form.notes}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                placeholder="دين شهر أكتوبر…"
              />
            </Field>
            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>

        {/* detail + payment history */}
        <Modal
          open={!!detail}
          onClose={() => setDetail(null)}
          title={detail?.debt?.customer_name ?? t("details")}
          subtitle={<StatusBadge status={detail?.debt?.status ?? "active"} />}
          footer={
            <>
              <Button variant="ghost" icon="edit" onClick={() => { const debt = detail?.debt; setDetail(null); if (debt) openEdit(debt); }}>
                {t("edit")}
              </Button>
              <Button variant="primary" icon="coins" onClick={() => { const debt = detail?.debt; setDetail(null); if (debt) openPay(debt); }}>
                {t("collectPayment")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <div className="panel">
              <KV k={t("customerPhone")} v={<span className="mono" dir="ltr">{detail?.debt?.customer_phone ?? "—"}</span>} />
              <KV k={t("totalAmount")} v={money(detail?.debt?.total_amount ?? 0)} />
              <KV k={t("paidAmount")} v={money(detail?.debt?.paid_amount ?? 0)} />
              <KV k={t("remaining")} v={<span className="bold text-warning">{money(detail?.debt?.remaining_balance ?? 0)}</span>} />
              <KV k={t("dueDate")} v={detail?.debt?.due_date ? dateShort(detail.debt.due_date) : "—"} />
              <KV k={t("notes")} v={detail?.debt?.notes ?? "—"} />
            </div>

            <div>
              <div className="card-title mb-3">سجل الدفعات</div>
              {detail?.loading ? (
                <Alert kind="info" title={t("loading")} />
              ) : (detail?.payments ?? []).length === 0 ? (
                <EmptyState title="لا دفعات بعد" hint="لم يسدّد العميل أي مبلغ" icon="coins" />
              ) : (
                <div className="list">
                  {detail.payments.map((payment: any) => (
                    <div className="list-row" key={payment.id}>
                      <span className="stat-ico">
                        <Icon name="coins" size={19} />
                      </span>
                      <div className="list-main">
                        <span className="list-title">{money(payment.amount_paid)}</span>
                        <span className="list-sub">
                          {payment.payment_method === "cash" ? t("cash") : t("transfer")} · {dateShort(payment.paid_at)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
