"use client";

import { useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import {
  Alert,
  Badge,
  Button,
  Card,
  Chip,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  StatCard,
  type Column,
} from "@/components/ui";
import { useConfirm, useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi } from "@/lib/api";
import { dateShort, isoDaysAgo, money, num, relative, timeOnly, todayISO } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Sale } from "@/lib/types";

type RangeKey = "today" | "7" | "30" | "all";

export default function SalesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();

  const [range, setRange] = useState<RangeKey>("7");
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  const [editing, setEditing] = useState<Sale | null>(null);
  const [editForm, setEditForm] = useState({ quantity_sold: "", selling_price: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dates = useMemo(() => {
    if (range === "today") return { startDate: todayISO(), endDate: todayISO() };
    if (range === "7") return { startDate: isoDaysAgo(6), endDate: todayISO() };
    if (range === "30") return { startDate: isoDaysAgo(29), endDate: todayISO() };
    return { startDate: undefined, endDate: undefined };
  }, [range]);

  const list = useApi<any>("/sales", {
    query: { limit, offset: (page - 1) * limit, startDate: dates.startDate, endDate: dates.endDate },
  });

  const sales: Sale[] = useMemo(() => pickList<Sale>(list.data, "sales"), [list.data]);
  const total = pickTotal(list.data, sales.length);

  const totals = useMemo(() => {
    const revenue = sales.reduce((sum, sale) => sum + Number(sale.total_amount ?? 0), 0);
    const profit = sales.reduce((sum, sale) => sum + Number(sale.profit ?? 0), 0);
    const quantity = sales.reduce((sum, sale) => sum + Number(sale.quantity_sold ?? 0), 0);
    return list.data?.totals ?? { revenue, profit, quantity };
  }, [sales, list.data]);

  const openEdit = (sale: Sale) => {
    setEditing(sale);
    setEditForm({
      quantity_sold: String(sale.quantity_sold ?? ""),
      selling_price: String(sale.selling_price ?? ""),
    });
    setError(null);
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      await request(`/sales/${editing.id}`, {
        method: "PUT",
        body: {
          quantity_sold: Number(editForm.quantity_sold),
          selling_price: Number(editForm.selling_price),
        },
      });
      toast.success(t("savedOk"));
      setEditing(null);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (sale: Sale) => {
    const ok = await confirm({
      title: `${t("deleteSale")}: ${sale.product_name ?? ""}?`,
      message: "سيتم إرجاع الكمية إلى المخزون.",
      danger: true,
      confirmLabel: t("delete"),
    });
    if (!ok) return;
    try {
      await request(`/sales/${sale.id}`, { method: "DELETE" });
      toast.success(t("deletedOk"));
      list.reload();
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const columns: Column<Sale>[] = [
    {
      key: "product_name",
      header: t("products"),
      render: (sale) => (
        <div className="stack-sm">
          <span className="bold">{sale.product_name ?? "—"}</span>
          <span className="tiny faint">{relative(sale.sold_at)}</span>
        </div>
      ),
    },
    {
      key: "employee_name",
      header: t("soldBy"),
      render: (sale) => sale.employee_name ?? <span className="faint">—</span>,
    },
    { key: "quantity_sold", header: t("quantity"), align: "center", render: (sale) => num(sale.quantity_sold) },
    { key: "selling_price", header: t("price"), align: "end", render: (sale) => money(sale.selling_price) },
    {
      key: "total_amount",
      header: t("total"),
      align: "end",
      render: (sale) => <span className="bold">{money(sale.total_amount)}</span>,
    },
    {
      key: "profit",
      header: t("profit"),
      align: "end",
      render: (sale) => <span className="text-success bold">{money(sale.profit)}</span>,
    },
    {
      key: "sold_at",
      header: t("date"),
      align: "end",
      render: (sale) => (
        <span className="tiny muted nowrap">
          {dateShort(sale.sold_at)} · {timeOnly(sale.sold_at)}
        </span>
      ),
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("sales")}
          subtitle={`${num(total)} ${t("todaySales")}`}
          icon="cart"
          actions={
            <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
              {t("refresh")}
            </Button>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("revenue")} value={money(totals.revenue ?? 0)} icon="coins" tone="success" foot={`${sales.length} ${t("todaySales")}`} />
          <StatCard label={t("profit")} value={money(totals.profit ?? 0)} icon="trendUp" tone="info" />
          <StatCard label={t("itemsSold")} value={num(totals.quantity ?? 0)} icon="box" tone="info" />
          <StatCard
            label={t("average")}
            value={money(sales.length ? (totals.revenue ?? 0) / sales.length : 0)}
            icon="chart"
            tone="warning"
            foot="متوسط الفاتورة"
          />
        </div>

        <div className="scroll-x mb-4">
          <div className="row gap-2" style={{ minWidth: "min-content" }}>
            {([
              ["today", t("today")],
              ["7", t("last7days")],
              ["30", t("last30days")],
              ["all", t("all")],
            ] as Array<[RangeKey, string]>).map(([key, label]) => (
              <Chip
                key={key}
                label={label}
                active={range === key}
                icon="calendar"
                onClick={() => {
                  setRange(key);
                  setPage(1);
                }}
              />
            ))}
          </div>
        </div>

        <DataTable<Sale>
          columns={columns}
          rows={sales}
          rowKey={(sale) => sale.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={{
            title: "لا مبيعات في هذه الفترة",
            hint: "ابدأ البيع من نقطة البيع",
            icon: "cart",
          }}
          actions={(sale) => (
            <>
              <Button size="sm" variant="ghost" icon="edit" onClick={() => openEdit(sale)} aria-label={t("edit")} />
              <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(sale)} aria-label={t("delete")} />
            </>
          )}
          footer={<Pagination page={page} limit={limit} total={total} onPage={setPage} />}
        />

        <Modal
          open={!!editing}
          onClose={() => setEditing(null)}
          title={t("editSale")}
          subtitle={editing?.product_name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditing(null)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={saveEdit} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <div className="panel">
              <div className="kv">
                <span className="kv-key">{t("date")}</span>
                <span className="kv-val">{dateShort(editing?.sold_at)}</span>
              </div>
              <div className="kv">
                <span className="kv-key">{t("soldBy")}</span>
                <span className="kv-val">{editing?.employee_name ?? "—"}</span>
              </div>
              <div className="kv">
                <span className="kv-key">{t("total")}</span>
                <span className="kv-val">{money(editing?.total_amount ?? 0)}</span>
              </div>
            </div>

            <div className="grid grid-2">
              <Field label={t("quantity")} required>
                <Input
                  className="input-lg"
                  value={editForm.quantity_sold}
                  onChange={(event) => setEditForm((current) => ({ ...current, quantity_sold: event.target.value }))}
                  inputMode="numeric"
                />
              </Field>
              <Field label={t("sellingPrice")} required hint="سعر القطعة الواحدة">
                <Input
                  className="input-lg"
                  value={editForm.selling_price}
                  onChange={(event) => setEditForm((current) => ({ ...current, selling_price: event.target.value }))}
                  inputMode="decimal"
                />
              </Field>
            </div>

            <div className="row-between panel">
              <span className="muted small">الإجمالي الجديد</span>
              <span className="bold" style={{ fontSize: "var(--fs-lg)" }}>
                {money(Number(editForm.quantity_sold || 0) * Number(editForm.selling_price || 0))}
              </span>
            </div>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
