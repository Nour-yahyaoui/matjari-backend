"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  AsyncState,
  Badge,
  Button,
  CardsSkeleton,
  Card,
  EmptyState,
  Progress,
  Segmented,
  Skeleton,
  StatCard,
  StatsSkeleton,
  StatusBadge,
  PageHeader,
} from "@/components/ui";
import { BarChart, Donut, LineChart } from "@/components/charts";
import { useSession } from "@/components/providers";
import { useApi } from "@/lib/api";
import { compact, dateShort, daysUntil, money, num, planLabel, relative } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function DashboardPage() {
  const { t } = useI18n();
  const { user, planType, expiresAt, permissions } = useSession();
  const [range, setRange] = useState<"7" | "14" | "30">("7");

  const stats = useApi<any>("/dashboard/stats");
  const summary = useApi<any>("/financials/summary", { query: { days: range } });
  const report = useApi<any>("/reports/daily");
  const products = useApi<any>("/products", { query: { limit: 100 } });
  const sales = useApi<any>("/sales", { query: { limit: 6 } });
  const orders = useApi<any>("/orders", { query: { status: "pending", limit: 5 } });
  const global = useApi<any>("/dashboard/global", {
    enabled: permissions ? permissions.canViewGlobalDashboard : true,
  });

  const s = stats.data?.stats ?? {};
  const days = useMemo(() => (stats.data?.expiresAt ? daysUntil(stats.data.expiresAt) : daysUntil(expiresAt)), [stats.data, expiresAt]);

  const trend = useMemo(() => {
    const rows: any[] = summary.data?.trend ?? [];
    return rows.map((row) => ({
      label: dateShort(row.date).slice(0, 5),
      value: Number(row.revenue ?? 0),
      profit: Number(row.profit ?? 0),
      count: Number(row.sales_count ?? 0),
    }));
  }, [summary.data]);

  const lowStock = useMemo(() => {
    const list: any[] = products.data?.products ?? [];
    return list
      .filter((product) => (product.current_stock ?? 0) <= (product.min_stock_alert ?? 5))
      .sort((a, b) => (a.current_stock ?? 0) - (b.current_stock ?? 0))
      .slice(0, 6);
  }, [products.data]);

  const topProducts = report.data?.top_products ?? [];
  const pendingOrders = orders.data?.orders ?? [];
  const recentSales = sales.data?.sales ?? [];
  const globalStores = global.data?.stores ?? [];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={`${t("dashboard")}`}
          subtitle={`${user?.fullName ?? ""} — ${user?.storeName ?? ""}`}
          icon="gauge"
          actions={
            <>
              <Badge tone="cyan" icon="sparkles">
                {planLabel(planType ?? stats.data?.planType)}
                {days !== null && ` · ${days > 0 ? `${days} ${t("daysLeft")}` : t("expired")}`}
              </Badge>
              <Button variant="ghost" icon="refresh" loading={stats.refreshing} onClick={stats.reload}>
                {t("refresh")}
              </Button>
              <Link href="/pos">
                <Button variant="primary" icon="scan">
                  {t("pos")}
                </Button>
              </Link>
            </>
          }
        />

        {/* ── HERO ─────────────────────────────────────────────────────── */}
        <section className="hero-card mb-5 enter">
          <div className="row-between flex-wrap gap-4">
            <div className="stack-sm">
              <span className="eyebrow">{t("today")} · {new Date().toLocaleDateString("ar-TN", { weekday: "long", day: "numeric", month: "long" })}</span>
              {stats.loading ? (
                <Skeleton width={260} height={54} radius={14} />
              ) : (
                <div className="hero num">{money(s.today_revenue ?? 0)}</div>
              )}
              <div className="row-wrap gap-3">
                <Badge tone="neon" icon="trendUp">
                  {t("todayProfit")}: {money(s.today_profit ?? 0)}
                </Badge>
                <Badge tone="cyan" icon="receipt">
                  {t("todaySales")}: {num(s.today_sales ?? 0)}
                </Badge>
                <Badge tone="amber" icon="box">
                  {t("pendingOrders")}: {num(s.pending_orders ?? 0)}
                </Badge>
              </div>
            </div>

            <div className="row-wrap gap-3">
              <Link href="/pos">
                <Button variant="primary" size="lg" icon="scan">
                  {t("quickActions")}
                </Button>
              </Link>
              <Link href="/products?new=1">
                <Button size="lg" icon="plus">
                  {t("newProduct")}
                </Button>
              </Link>
            </div>
          </div>

          {stats.error && (
            <div className="mt-4">
              <Button size="sm" variant="outline" icon="refresh" onClick={stats.reload}>
                {t("retry")}
              </Button>
              <span className="small muted" style={{ marginInlineStart: 8 }}>
                {stats.error.message}
              </span>
            </div>
          )}
        </section>

        {/* ── KPI GRID ─────────────────────────────────────────────────── */}
        <section className="mb-5">
          {stats.loading ? (
            <StatsSkeleton count={8} />
          ) : stats.error ? (
            <Card>
              <EmptyState
                title={stats.error.message}
                icon={stats.error.isNetwork ? "wifiOff" : "alert"}
                action={
                  <Button variant="primary" icon="refresh" onClick={stats.reload}>
                    {t("retry")}
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="stat-grid">
              <StatCard label={t("todayRevenue")} value={money(s.today_revenue ?? 0)} icon="coins" tone="neon" foot={`${s.today_sales ?? 0} ${t("todaySales")}`} />
              <StatCard label={t("todayProfit")} value={money(s.today_profit ?? 0)} icon="trendUp" tone="cyan" foot={`${t("netProfit")}: ${money(s.today_net_profit ?? 0)}`} />
              <StatCard label={t("pendingOrders")} value={num(s.pending_orders ?? 0)} icon="box" tone="violet" foot="بحاجة للمعالجة" />
              <StatCard label={t("totalDebts")} value={money(s.total_debts ?? 0)} icon="wallet" tone="amber" foot={`${t("salaries")}: ${money(s.total_salaries ?? 0)}`} />
              <StatCard label={t("productsCount")} value={num(s.products_count ?? 0)} icon="tag" tone="neon" foot={`${lowStock.length} ${t("lowStock")}`} />
              <StatCard label={t("employeesCount")} value={num(s.employees_count ?? 0)} icon="users" tone="cyan" foot={t("active")} />
              <StatCard label={t("clientsCount")} value={num(s.clients_count ?? 0)} icon="heart" tone="magenta" foot={t("clients")} />
              <StatCard label={t("todayLosses")} value={money(s.today_losses_cost ?? 0)} icon="alert" tone="red" foot={`${num(s.today_losses ?? 0)} حالة تلف`} />
            </div>
          )}
        </section>

        {/* ── TREND ────────────────────────────────────────────────────── */}
        <section className="grid grid-2 mb-5" style={{ gridTemplateColumns: "minmax(0, 1.6fr) minmax(0, 1fr)" }}>
          <Card
            title={t("trend")}
            subtitle={`${t("revenue")} · ${t("profit")}`}
            action={
              <Segmented<"7" | "14" | "30">
                value={range}
                onChange={setRange}
                options={[
                  { value: "7", label: t("last7days") },
                  { value: "14", label: `14 ${t("days")}` },
                  { value: "30", label: t("last30days") },
                ]}
              />
            }
          >
            <AsyncState
              loading={summary.loading}
              error={summary.error}
              onRetry={summary.reload}
              skeleton={<Skeleton width="100%" height={200} radius={14} />}
              isEmpty={trend.length === 0}
              empty={<EmptyState title={t("noData")} hint="لا توجد مبيعات في هذه الفترة" icon="chart" />}
            >
              <div className="stack-lg">
                <LineChart
                  series={[
                    { name: t("revenue"), tone: "neon", points: trend.map((point) => point.value) },
                    { name: t("profit"), tone: "violet", points: trend.map((point) => point.profit) },
                  ]}
                  formatValue={(value) => compact(value)}
                />
                <div>
                  <div className="row-between mb-2">
                    <span className="small muted">{t("todaySales")}</span>
                    <span className="small bold">{num(trend.reduce((sum, point) => sum + point.count, 0))}</span>
                  </div>
                  <BarChart
                    data={trend.map((point) => ({ label: point.label, value: point.count }))}
                    height={110}
                    tone="cyan"
                    formatValue={(value) => num(value)}
                  />
                </div>
              </div>
            </AsyncState>
          </Card>

          <Card
            title={t("topProducts")}
            subtitle={t("dailyReport")}
            action={
              <Link href="/financials">
                <Button variant="ghost" size="sm" iconEnd="chevronLeft">
                  {t("details")}
                </Button>
              </Link>
            }
          >
            <AsyncState
              loading={report.loading}
              error={report.error}
              onRetry={report.reload}
              skeleton={<CardsSkeleton count={4} />}
              isEmpty={topProducts.length === 0}
              empty={<EmptyState title="لا مبيعات اليوم" icon="tag" />}
            >
              <Donut
                slices={topProducts.slice(0, 5).map((row: any) => ({ name: row.name, value: Number(row.total_revenue ?? 0) }))}
                centerValue={money(report.data?.report?.total_revenue ?? 0).replace(" TND", "")}
                centerLabel="TND"
              />
            </AsyncState>
          </Card>
        </section>

        {/* ── ALERTS + RECENT ──────────────────────────────────────────── */}
        <section className="grid grid-2 mb-5">
          <Card
            title={t("stockAlerts")}
            subtitle={`${lowStock.length} منتج`}
            action={
              <Link href="/stock">
                <Button variant="ghost" size="sm" iconEnd="chevronLeft">
                  {t("stock")}
                </Button>
              </Link>
            }
          >
            <AsyncState
              loading={products.loading}
              error={products.error}
              onRetry={products.reload}
              skeleton={<CardsSkeleton count={3} />}
              isEmpty={lowStock.length === 0}
              empty={<EmptyState title="المخزون في وضع جيد" hint="لا توجد منتجات تحت حد التنبيه" icon="check" />}
            >
              <div className="list">
                {lowStock.map((product) => {
                  const out = (product.current_stock ?? 0) <= 0;
                  const threshold = product.min_stock_alert || 5;
                  return (
                    <div className="list-row" key={product.id}>
                      <span className="stat-ico" style={{ background: out ? "color-mix(in oklab, var(--red) 18%, transparent)" : "color-mix(in oklab, var(--amber) 18%, transparent)", color: out ? "var(--red)" : "var(--amber)" }}>
                        <Icon name={out ? "wifiOff" : "alert"} size={19} />
                      </span>
                      <div className="list-main">
                        <span className="list-title truncate">{product.name}</span>
                        <span className="list-sub">
                          {out ? t("outOfStock") : `${t("stockLeft")}: ${product.current_stock}`} · {t("minStock")}: {threshold}
                        </span>
                        <div className="mt-2">
                          <Progress
                            value={product.current_stock ?? 0}
                            max={Math.max(threshold * 2, 1)}
                            tone={out ? "red" : "amber"}
                          />
                        </div>
                      </div>
                      <Link href="/stock?add=1">
                        <Button size="sm" variant="outline" icon="plus">
                          {t("addStock")}
                        </Button>
                      </Link>
                    </div>
                  );
                })}
              </div>
            </AsyncState>
          </Card>

          <Card
            title={t("pendingOrders")}
            subtitle={`${pendingOrders.length} طلب`}
            action={
              <Link href="/orders">
                <Button variant="ghost" size="sm" iconEnd="chevronLeft">
                  {t("orders")}
                </Button>
              </Link>
            }
          >
            <AsyncState
              loading={orders.loading}
              error={orders.error}
              onRetry={orders.reload}
              skeleton={<CardsSkeleton count={3} />}
              isEmpty={pendingOrders.length === 0}
              empty={<EmptyState title="لا طلبات معلّقة" hint="كل الطلبات معالجة" icon="check" />}
            >
              <div className="list">
                {pendingOrders.map((order: any) => (
                  <Link className="list-row" href="/orders" key={order.id}>
                    <span className="avatar avatar-sm">{order.customer_name?.slice(0, 2)}</span>
                    <div className="list-main">
                      <span className="list-title truncate">{order.customer_name}</span>
                      <span className="list-sub mono" dir="ltr">
                        {order.customer_phone}
                      </span>
                    </div>
                    <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                      <StatusBadge status={order.status} />
                      <span className="small bold">{money(order.total_amount)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </AsyncState>
          </Card>
        </section>

        {/* ── RECENT SALES ─────────────────────────────────────────────── */}
        <section className="grid grid-2 mb-5">
          <Card
            title={t("recentActivity")}
            subtitle={t("sales")}
            action={
              <Link href="/sales">
                <Button variant="ghost" size="sm" iconEnd="chevronLeft">
                  {t("sales")}
                </Button>
              </Link>
            }
          >
            <AsyncState
              loading={sales.loading}
              error={sales.error}
              onRetry={sales.reload}
              skeleton={<CardsSkeleton count={4} />}
              isEmpty={recentSales.length === 0}
              empty={<EmptyState title="لا مبيعات بعد" hint="ابدأ من نقطة البيع" icon="cart" />}
            >
              <div className="list">
                {recentSales.map((sale: any) => (
                  <div className="list-row" key={sale.id}>
                    <span className="stat-ico">
                      <Icon name="cart" size={19} />
                    </span>
                    <div className="list-main">
                      <span className="list-title truncate">{sale.product_name}</span>
                      <span className="list-sub">
                        {relative(sale.sold_at)} · {sale.employee_name ?? "—"}
                      </span>
                    </div>
                    <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                      <span className="bold">{money(sale.total_amount)}</span>
                      <span className="tiny neon text-neon">+{money(sale.profit)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </AsyncState>
          </Card>

          {/* global multi-store overview */}
          <Card
            title={t("globalDashboard")}
            subtitle={t("allStores")}
            action={
              <Link href="/stores">
                <Button variant="ghost" size="sm" iconEnd="chevronLeft">
                  {t("stores")}
                </Button>
              </Link>
            }
          >
            <AsyncState
              loading={global.loading}
              error={global.error}
              onRetry={global.reload}
              skeleton={<CardsSkeleton count={2} />}
              isEmpty={globalStores.length === 0}
              empty={
                <EmptyState
                  title={t("planRequired")}
                  hint="لوحة كل المتاجر متوفرة في خطة بريميوم"
                  icon="lock"
                  action={
                    <Link href="/stores">
                      <Button size="sm" variant="primary" icon="sparkles">
                        {t("upgrade")}
                      </Button>
                    </Link>
                  }
                />
              }
            >
              <div className="stack">
                <div className="row-wrap gap-3">
                  <Badge tone="neon" icon="store">
                    {num(global.data?.total?.stores_count ?? 0)} {t("stores")}
                  </Badge>
                  <Badge tone="cyan" icon="coins">
                    {money(global.data?.total?.total_revenue ?? 0)}
                  </Badge>
                  <Badge tone="amber" icon="wallet">
                    {money(global.data?.total?.total_debts ?? 0)}
                  </Badge>
                </div>
                <div className="grid grid-2">
                  {globalStores.map((store: any) => (
                    <div className="panel" key={store.id}>
                      <div className="row-between">
                        <span className="bold truncate">{store.name}</span>
                        <Badge tone={store.is_active ? "neon" : "red"}>{store.is_active ? t("active") : t("inactive")}</Badge>
                      </div>
                      <div className="small muted mt-2 mono">{store.store_code}</div>
                      <div className="row-between mt-3">
                        <span className="tiny muted">{planLabel(store.plan_type)}</span>
                        <span className="small bold">{money(store.today_revenue ?? 0)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </AsyncState>
          </Card>
        </section>

        <p className="tiny faint text-center" style={{ paddingBottom: "var(--s-4)" }}>
          متجري · واجهة حديثة لتطبيق إدارة المتاجر
        </p>
      </AppShell>
    </RequireAuth>
  );
}
