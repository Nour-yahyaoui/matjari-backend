// components/shell.tsx — app chrome: topbar, sidebar, bottom tabs, drawer, FAB, guards
"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "./icons";
import { Badge, Button, Modal, Skeleton } from "./ui";
import { useSession, useTheme, useToast } from "./providers";
import { useI18n } from "@/lib/i18n";
import { apiError, onSlowChange, request } from "@/lib/api";
import { BOTTOM_ITEMS, PRIMARY_NAV, MORE_NAV, type NavItem } from "@/lib/nav";
import type { Permissions } from "@/lib/types";
import { daysUntil, planLabel } from "@/lib/format";

/* --------------------------------------------------------------- guards */

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { ready, token } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (ready && !token) router.replace("/login");
  }, [ready, token, router]);

  if (!ready || !token) {
    return (
      <div className="container stack-lg" style={{ paddingTop: "var(--s-8)" }}>
        <Skeleton width={220} height={34} />
        <Skeleton width="100%" height={120} radius={18} />
        <Skeleton width="100%" height={220} radius={18} />
      </div>
    );
  }
  return <>{children}</>;
}

/* ---------------------------------------------------------- mode banner */

function ModeBanner() {
  const { mode, setMode } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      await request("/health", { auth: "none" });
      setReachable(true);
    } catch {
      setReachable(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (mode === "demo") return;
    let cancelled = false;
    (async () => {
      try {
        await request("/health", { auth: "none" });
        if (!cancelled) setReachable(true);
      } catch {
        if (!cancelled) setReachable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode]);

  if (mode === "demo") {
    return (
      <div className="container" style={{ paddingTop: "var(--s-4)" }}>
        <div className="banner" data-kind="warn">
          <Badge tone="amber" icon="flask">
            {t("demoMode")}
          </Badge>
          <span className="flex-1 small">{t("demoBanner")}</span>
          <Button
            size="sm"
            variant="outline"
            icon="power"
            onClick={() => {
              setMode("live");
              toast.info("تم الرجوع إلى الوضع الحقيقي");
            }}
          >
            {t("backToLive")}
          </Button>
        </div>
      </div>
    );
  }

  if (reachable === false) {
    return (
      <div className="container" style={{ paddingTop: "var(--s-4)" }}>
        <div className="banner">
          <Badge tone="red" icon="wifiOff">
            {t("backendUnreachable")}
          </Badge>
          <span className="flex-1 small muted">{t("backendHint")}</span>
          <Button size="sm" variant="outline" icon="refresh" loading={checking} onClick={check}>
            {t("retry")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon="flask"
            onClick={() => {
              setMode("demo");
              toast.info("تم تفعيل وضع العرض ببيانات وهمية");
            }}
          >
            {t("tryDemo")}
          </Button>
        </div>
      </div>
    );
  }

  return null;
}


/* -------------------------------------------------- slow connection banner */

function SlowConnectionBanner() {
  const { t } = useI18n();
  const [slow, setSlow] = useState(0);

  useEffect(() => {
    const unsub = onSlowChange((n) => setSlow(n));
    return () => { unsub(); };
  }, []);

  if (slow <= 0) return null;

  return (
    <div className="container" style={{ paddingTop: "var(--s-3)" }}>
      <div className="banner" style={{ borderColor: "var(--danger)" }}>
        <Badge tone="red" icon="alert">
          {t("slowConnection")}
        </Badge>
        <span className="flex-1 small muted">{t("slowConnectionHint")}</span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------- store switcher */

function StoreSwitcher() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [stores, setStores] = useState<any[]>([]);
  const [current, setCurrent] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const data = await request<any>("/stores", { query: { limit: 50 } });
      const list = data.stores ?? data.items ?? [];
      setStores(list);
      setCurrent(list.find((store: any) => store.is_current) ?? list[0] ?? null);
    } catch {
      /* silent — the switcher is optional */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!current) return null;

  const switchTo = async (id: string) => {
    if (id === current.id) {
      setOpen(false);
      return;
    }
    setBusy(id);
    try {
      const data = await request<any>(`/stores/${id}/switch`, { method: "POST" });
      if (data.token) {
        localStorage.setItem("matjari.token", data.token);
      }
      toast.success(data.message ?? "تم تبديل المتجر");
      setOpen(false);
      window.location.reload();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <button className="chip hide-mobile" onClick={() => setOpen(true)} title={t("switchStore")}>
        <Icon name="store" size={17} />
        <span className="truncate" style={{ maxWidth: 150 }}>
          {current.name}
        </span>
        <Icon name="chevronDown" size={15} />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={t("switchStore")} subtitle={t("currentStore")}>
        <div className="list">
          {stores.map((store) => (
            <button
              key={store.id}
              className="list-row"
              onClick={() => switchTo(store.id)}
              disabled={busy === store.id}
            >
              <span className="avatar">{store.name?.slice(0, 2)}</span>
              <span className="list-main">
                <span className="list-title row gap-2">
                  {store.name}
                  {store.is_current && <Badge tone="neon">{t("currentStore")}</Badge>}
                </span>
                <span className="list-sub">
                  {planLabel(store.plan_type)} · {store.store_code} · {store.product_count ?? 0} منتج
                </span>
              </span>
              {busy === store.id ? <span className="spinner" /> : <Icon name="chevronLeft" size={18} />}
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}

/* -------------------------------------------------------------- topbar */

function Topbar({ onOpenDrawer }: { onOpenDrawer: () => void }) {
  const { t, lang, toggleLang } = useI18n();
    const { user, logout, mode } = useSession();
  const [menu, setMenu] = useState(false);
  const router = useRouter();
  const toast = useToast();

  return (
    <header className="topbar">
      <Link href="/dashboard" className="brand">
        <span className="brand-mark">
          <Icon name="store" size={22} />
        </span>
        <span className="flex-col" style={{ minWidth: 0 }}>
          <span className="brand-name">{t("appName")}</span>
          <span className="brand-sub truncate hide-mobile">{user?.storeName ?? t("appTagline")}</span>
        </span>
      </Link>

      <div className="topbar-actions">
        <PlanPill />
        <StoreSwitcher />

        <button className="icon-btn hide-mobile" onClick={toggleLang} aria-label={t("language")} title={t("language")}>
          <span className="row gap-1 bold" style={{ fontSize: 13 }}>
            <Icon name="globe" size={19} />
            {lang === "ar" ? "ع" : "EN"}
          </span>
        </button>

        <button className="icon-btn mobile-only" onClick={onOpenDrawer} aria-label={t("nav_more")}>
          <Icon name="grid" />
        </button>

        <button className="icon-btn" onClick={() => setMenu(true)} aria-label={t("account")}>
          <span className="avatar avatar-sm">{user?.fullName?.slice(0, 2) ?? "؟"}</span>
        </button>
      </div>

      <Modal
        open={menu}
        onClose={() => setMenu(false)}
        title={user?.fullName ?? t("account")}
        subtitle={
          <span className="row gap-2 flex-wrap">
            <Badge tone="cyan">{user?.userType === "manager" ? t("manager") : user?.userType === "employee" ? t("employee") : t("client")}</Badge>
            {mode === "demo" && <Badge tone="violet">{t("demoMode")}</Badge>}
          </span>
        }
        footer={
          <>
            <Button variant="ghost" icon="settings" onClick={() => router.push("/settings")}>
              {t("settings")}
            </Button>
            <Button
              variant="danger"
              icon="logout"
              onClick={() => {
                logout();
                toast.success(t("logoutDone"));
                router.push("/login");
              }}
            >
              {t("logout")}
            </Button>
          </>
        }
      >
        <div className="stack-sm">
          <div className="kv">
            <span className="kv-key">{t("phone")}</span>
            <span className="kv-val mono">{user?.phone ?? "—"}</span>
          </div>
          <div className="kv">
            <span className="kv-key">{t("email")}</span>
            <span className="kv-val">{user?.email ?? "—"}</span>
          </div>
          <div className="kv">
            <span className="kv-key">{t("storeName")}</span>
            <span className="kv-val">{user?.storeName ?? "—"}</span>
          </div>
        </div>
      </Modal>
    </header>
  );
}

/* ------------------------------------------------------------ nav items */

function NavLink({
  item,
  locked,
  onNavigate,
}: {
  item: NavItem;
  locked?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const pathname = usePathname();
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <Link
      href={locked ? "/stores" : item.href}
      className="nav-item"
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      style={locked ? { opacity: 0.6 } : undefined}
    >
      <span className="nav-ico">
        <Icon name={item.icon as IconName} />
      </span>
      <span className="nav-label">{t(item.labelKey)}</span>
      {locked && (
        <span className="nav-lock" title={t("planRequired")}>
          <Icon name="lock" size={16} />
        </span>
      )}
    </Link>
  );
}

function Sidebar({ onOpenMore }: { onOpenMore: () => void }) {
  const { t } = useI18n();
  const { permissions, user } = useSession();

  const isLocked = (item: NavItem) => {
    if (user?.userType === "client") return true;
    if (!item.permission) return false;
    if (!permissions) return false;
    return (permissions as any)[item.permission] === false;
  };

  const visiblePrimary = PRIMARY_NAV.filter((item) =>
    item.roles.includes(user?.userType as any)
  );

  return (
    <aside className="sidebar">
      {visiblePrimary.map((item) => (
        <NavLink key={item.href} item={item} locked={isLocked(item)} />
      ))}
      {/* "More" — reveals the rest without overwhelming the user */}
      <button className="nav-item" onClick={onOpenMore}>
        <span className="nav-ico"><Icon name="grid" /></span>
        <span className="nav-label">{t("nav_more")}</span>
      </button>
    </aside>
  );
}

function BottomNav({ onOpenDrawer }: { onOpenDrawer: () => void }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const { permissions, user } = useSession();

  const visiblePrimary = PRIMARY_NAV.filter((item) =>
    item.roles.includes(user?.userType as any)
  );

  return (
    <nav className="bottomnav">
      {visiblePrimary.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const locked = item.permission ? (permissions as any)?.[item.permission] === false : false;
        return (
          <Link
            key={item.href}
            href={locked ? "/stores" : item.href}
            className="bottomnav-item"
            aria-current={active ? "page" : undefined}
          >
            <Icon name={item.icon as IconName} size={23} />
            <span>{t(item.labelKey)}</span>
          </Link>
        );
      })}
      <button className="bottomnav-item" onClick={onOpenDrawer}>
        <Icon name="more" size={23} />
        <span>{t("nav_more")}</span>
      </button>
    </nav>
  );
}

function Drawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { permissions, user } = useSession();
  if (!open) return null;

  const visible = MORE_NAV.filter((item) =>
    item.roles.includes(user?.userType as any)
  );

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <div className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-handle" />
        <div className="row-between mb-4">
          <div className="card-title">{t("more_actions")}</div>
          <button className="icon-btn" onClick={onClose} aria-label={t("close")}>
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-grid">
          {visible.map((item) => {
            const locked = item.permission
              ? (permissions as any)?.[item.permission] === false
              : false;
            return (
              <Link
                key={item.href}
                href={locked ? "/stores" : item.href}
                className="drawer-tile"
                onClick={onClose}
                style={locked ? { opacity: 0.5 } : undefined}
              >
                <Icon name={item.icon as IconName} size={22} />
                <span>{t(item.labelKey)}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------- FAB */

function QuickActions() {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  const router = useRouter();

  const actions = [
    { label: t("pos"), icon: "scan" as IconName, href: "/pos", tone: "neon" },
    { label: t("newProduct"), icon: "tag" as IconName, href: "/products?new=1", tone: "cyan" },
    { label: t("newDebt"), icon: "wallet" as IconName, href: "/debts?new=1", tone: "amber" },
    { label: t("newOrder"), icon: "box" as IconName, href: "/orders?new=1", tone: "violet" },
  ];

  return (
    <>
      <button className="fab" onClick={() => setOpen(true)} aria-label={t("quickActions")}>
        <Icon name="plus" size={26} strokeWidth={2.4} />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("quickActions")}>
        <div className="grid grid-2">
          {actions.map((action) => (
            <button
              key={action.href}
              className="panel row gap-3"
              style={{ minHeight: 78, textAlign: "start" }}
              onClick={() => {
                setOpen(false);
                router.push(action.href);
              }}
            >
              <span className="stat-ico" style={{ background: `color-mix(in oklab, var(--${action.tone}) 16%, transparent)`, color: `var(--${action.tone})` }}>
                <Icon name={action.icon} />
              </span>
              <span className="bold">{action.label}</span>
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}

/* ---------------------------------------------------------------- header */

function PlanPill() {
  const { planType, expiresAt } = useSession();
  const { t } = useI18n();
  const days = daysUntil(expiresAt);

  return (
    <span className="badge badge-cyan hide-mobile">
      <Icon name="sparkles" size={14} />
      {planLabel(planType)}
      {days !== null && <span className="faint">· {days > 0 ? `${days} ${t("daysLeft")}` : t("expired")}</span>}
    </span>
  );
}

/** Loads plan permissions once per mount and keeps them in the session context. */
function usePermissionsBootstrap() {
  const { token, setPermissions, setExpiresAt } = useSession();

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await request<any>("/dashboard/stats");
        if (cancelled) return;
        setPermissions((data.permissions as Permissions) ?? null);
        setExpiresAt(data.expiresAt ?? null);
      } catch {
        /* permissions stay null → nothing is locked; pages surface real errors */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, setPermissions, setExpiresAt]);
}

/* ------------------------------------------------------------------ shell */

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  usePermissionsBootstrap();

  // close the drawer whenever the route changes
  useEffect(() => {
    setDrawer(false);
  }, [pathname]);

  return (
    <div className="app">
      {/* Bismillah banner — top of every authenticated page */}
      <div style={{ background: "var(--surface)", borderBottom: "var(--border)", padding: "8px 0" }}>
        <div className="bismillah" style={{ padding: "4px 16px", fontSize: "18px" }}>{t("bismillah")}</div>
        <div className="bismillah-sub" style={{ padding: "0 16px 4px", fontSize: "12px" }}>{t("tawakkul")}</div>
      </div>

      <Topbar onOpenDrawer={() => setDrawer(true)} />
      <ModeBanner />
        <SlowConnectionBanner />
      <div className="shell-body">
        <Sidebar onOpenMore={() => setDrawer(true)} />
        <main className="main">
          <div className="container" style={{ padding: 0 }}>
            {children}
          </div>
        </main>
      </div>

      {/* Powered by footer */}
      <div className="powered-by">powered by nour-yahyaoui</div>

      <QuickActions />
      <BottomNav onOpenDrawer={() => setDrawer(true)} />
      <Drawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}
