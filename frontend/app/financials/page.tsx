"use client";

import { useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import {
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  Progress,
  Segmented,
  Skeleton,
  StatCard,
  Tabs,
  type Column,
} from "@/components/ui";
import { BarChart, Donut, LineChart, Sparkline } from "@/components/charts";
import { apiError, pickList, pickTotal, request, useApi } from "@/lib/api";
import { compact, dateShort, money, num } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/components/providers";

type Days = "7" | "14" | "30";
type Tab = "overview" | "daily" | "report";

export default function FinancialsPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [days, setDays] = useState<Days>("7");
  const [tab, setTab] = useState<Tab>("overview");
  const [page, setPage] = useState(1);
  const [limit] = useState(14);

  const summary = useApi<any>("/financials/summary", { query: { days } });
  const daily = useApi<any>("/financials/daily", { query: { page, limit } });
  const report = useApi<any>("/reports/daily");

  const trend = useMemo(() => {
    const rows: any[] = summary.data?.trend ?? [];
    return rows.map((row) => ({
      label: dateShort(row.date).slice(0, 5),
      revenue: Number(row.revenue ?? 0),
      profit: Number(row.profit ?? 0),
      count: Number(row.sales_count ?? 0),
      losses: Number(row.losses ?? 0),
    }));
  }, [summary.data]);

  const s = summary.data?.summary ?? {};
  const dailyRows = pickList<any>(daily.data, "financials", "daily");
  const reportData = report.data?.report ?? {};
  const topProducts = report.data?.top_products ?? [];
  const employees = report.data?.employees ?? [];

  const exportReport = async () => {
    try {
      const blob = new Blob(
        [
          `تقرير يومي — ${dateShort(new Date())}\n` +
            `الإيرادات,${reportData.total_revenue ?? 0}\n` +
            `الأرباح,${reportData.total_profit ?? 0}\n` +
            `عدد المبيعات,${reportData.total_sales ?? 0}\n` +
            `القطع المباعة,${reportData.items_sold ?? 0}\n`,
        ],
        { type: "text/csv;charset=utf-8" }
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `report-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t("savedOk"));
    } catch (error) {
      toast.error(apiError(error));
    }
  };

  const dailyColumns: Column<any>[] = [
    {
      key: "date",
      header: t("date"),
      render: (row) => <span className="bold">{dateShort(row.date)}</span>,
    },
    { key: "revenue", header: t("revenue"), align: "end", render: (row) => money(row.revenue ?? row.total_revenue ?? 0) },
    { key: "profit", header: t("profit"), align: "end", render: (row) => <span className="text-success">{money(row.profit ?? row.total_profit ?? 0)}</span> },
    { key: "losses", header: t("losses"), align: "end", render: (row) => <span className="text-red">{money(row.losses ?? row.total_losses ?? 0)}</span> },
    {
      key: "net_profit",
      header: t("netProfit"),
      align: "end",
      render: (row) => <span className="bold">{money(row.net_profit ?? row.profit ?? 0)}</span>,
    },
    {
      key: "sales_count",
      header: t("todaySales"),
      align: "center",
      render: (row) => num(row.sales_count ?? 0),
    },
  ];

  const maxProduct = Math.max(...topProducts.map((row: any) => Number(row.total_revenue ?? 0)), 1);

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("financials")}
          subtitle="الأرباح، الخسائر، التقارير اليومية"
          icon="chart"
          actions={
            <>
              <Segmented<Days>
                value={days}
                onChange={setDays}
                options={[
                  { value: "7", label: t("last7days") },
                  { value: "14", label: `14 ${t("days")}` },
                  { value: "30", label: t("last30days") },
                ]}
              />
              <button className="btn btn-ghost" onClick={exportReport}>
                {t("exportCsv")}
              </button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard
            label={t("revenue")}
            value={summary.loading ? "—" : money(s.total_revenue ?? 0)}
            icon="coins"
            tone="success"
            loading={summary.loading}
            foot={`${days} ${t("days")}`}
          />
          <StatCard
            label={t("profit")}
            value={money(s.total_profit ?? 0)}
            icon="trendUp"
            tone="info"
            loading={summary.loading}
          />
          <StatCard
            label={t("losses")}
            value={money(s.total_losses ?? 0)}
            icon="alert"
            tone="danger"
            loading={summary.loading}
          />
          <StatCard
            label={t("totalDebts")}
            value={money(s.total_debts ?? 0)}
            icon="wallet"
            tone="warning"
            loading={summary.loading}
          />
        </div>

        <div className="mb-4">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: "overview", label: t("summary"), icon: "chart" },
              { value: "daily", label: t("daily"), icon: "calendar" },
              { value: "report", label: t("dailyReport"), icon: "receipt" },
            ]}
          />
        </div>

        {tab === "overview" && (
          <div className="stack-lg">
            <Card title={t("trend")} subtitle={`${t("revenue")} · ${t("profit")} · ${t("losses")}`}>
              {summary.loading ? (
                <Skeleton width="100%" height={220} radius={14} />
              ) : summary.error ? (
                <EmptyState
                  title={summary.error.message}
                  icon="alert"
                  action={
                    <button className="btn btn-primary" onClick={summary.reload}>
                      {t("retry")}
                    </button>
                  }
                />
              ) : (
                <div className="stack-lg">
                  <LineChart
                    series={[
                      { name: t("revenue"), tone: "success", points: trend.map((point) => point.revenue) },
                      { name: t("profit"), tone: "info", points: trend.map((point) => point.profit) },
                      { name: t("losses"), tone: "danger", points: trend.map((point) => point.losses) },
                    ]}
                    formatValue={(value) => compact(value)}
                  />
                  <BarChart
                    data={trend.map((point) => ({ label: point.label, value: point.count }))}
                    tone="info"
                    showValues
                    formatValue={(value) => num(value)}
                  />
                </div>
              )}
            </Card>

            <div className="grid grid-2">
              <Card title={t("topProducts")} subtitle="حسب الإيرادات">
                {report.loading ? (
                  <Skeleton width="100%" height={180} radius={14} />
                ) : topProducts.length === 0 ? (
                  <EmptyState title="لا مبيعات اليوم" icon="tag" />
                ) : (
                  <Donut
                    slices={topProducts.slice(0, 5).map((row: any) => ({
                      name: row.name,
                      value: Number(row.total_revenue ?? 0),
                    }))}
                    centerValue={compact(reportData.total_revenue ?? 0)}
                    centerLabel="TND"
                  />
                )}
              </Card>

              <Card title={t("employees")} subtitle="مبيعات اليوم لكل موظف">
                {report.loading ? (
                  <Skeleton width="100%" height={180} radius={14} />
                ) : employees.length === 0 ? (
                  <EmptyState title="لا بيانات لليوم" icon="users" />
                ) : (
                  <div className="list">
                    {employees.map((employee: any) => (
                      <div className="list-row" key={employee.full_name}>
                        <span className="avatar avatar-sm">{employee.full_name?.slice(0, 2)}</span>
                        <div className="list-main">
                          <span className="list-title">{employee.full_name}</span>
                          <span className="list-sub">{num(employee.sales_count ?? 0)} {t("todaySales")}</span>
                          <div className="mt-2">
                            <Progress value={Number(employee.total_revenue ?? 0)} max={Number(employees[0]?.total_revenue ?? 1)} />
                          </div>
                        </div>
                        <span className="bold nowrap">{money(employee.total_revenue ?? 0)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {tab === "daily" && (
          <DataTable<any>
            columns={dailyColumns}
            rows={dailyRows}
            rowKey={(row) => String(row.date ?? row.id)}
            loading={daily.loading}
            error={daily.error}
            onRetry={daily.reload}
            empty={{ title: "لا بيانات مالية", hint: "ستظهر هنا ملخصات الأيام", icon: "calendar" }}
            footer={
              <Pagination page={page} limit={limit} total={pickTotal(daily.data, dailyRows.length)} onPage={setPage} />
            }
          />
        )}

        {tab === "report" && (
          <div className="stack-lg">
            <Card title={t("dailyReport")} subtitle={dateShort(new Date())}>
              {report.loading ? (
                <Skeleton width="100%" height={120} radius={14} />
              ) : report.error ? (
                <EmptyState
                  title={report.error.message}
                  icon="alert"
                  action={
                    <button className="btn btn-primary" onClick={report.reload}>
                      {t("retry")}
                    </button>
                  }
                />
              ) : (
                <div className="stat-grid">
                  <StatCard label={t("revenue")} value={money(reportData.total_revenue ?? 0)} icon="coins" tone="success" />
                  <StatCard label={t("profit")} value={money(reportData.total_profit ?? 0)} icon="trendUp" tone="info" />
                  <StatCard label={t("todaySales")} value={num(reportData.total_sales ?? 0)} icon="receipt" tone="info" />
                  <StatCard label={t("itemsSold")} value={num(reportData.items_sold ?? 0)} icon="box" tone="warning" />
                </div>
              )}
            </Card>

            <Card title={t("topProducts")} subtitle={t("dailyReport")}>
              {topProducts.length === 0 ? (
                <EmptyState title="لا مبيعات اليوم" icon="tag" />
              ) : (
                <div className="list">
                  {topProducts.map((row: any) => (
                    <div className="list-row" key={row.name}>
                      <div className="list-main">
                        <span className="list-title truncate">{row.name}</span>
                        <span className="list-sub">
                          {num(row.total_quantity ?? 0)} {t("quantity")}
                        </span>
                        <div className="mt-2">
                          <Progress value={Number(row.total_revenue ?? 0)} max={maxProduct} />
                        </div>
                      </div>
                      <span className="bold nowrap">{money(row.total_revenue ?? 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </AppShell>
    </RequireAuth>
  );
}
