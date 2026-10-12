"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  KV,
  PageHeader,
  Segmented,
  Skeleton,
  Switch,
} from "@/components/ui";
import { useConfirm, useSession, useTheme, useToast } from "@/components/providers";
import { apiError, authStore, request } from "@/lib/api";
import { dateTime, planLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { choice, setChoice, resolved } = useTheme();
  const { user, planType, logout, mode, setMode, refreshSession } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();

  const [health, setHealth] = useState<any>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState<any>(null);
  const [pushToken, setPushToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await request<any>("/health", { auth: "none" });
        setHealth(data);
        setHealthError(null);
      } catch (err) {
        setHealth(null);
        setHealthError(apiError(err));
      }
    })();
  }, []);

  const validate = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await request<any>("/auth/validate-session");
      setSessionInfo(data);
      toast.success(data.valid ? "الجلسة صالحة" : "الجلسة غير صالحة");
      await refreshSession();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const registerPush = async () => {
    setError(null);
    setBusy(true);
    try {
      await request("/push-token", {
        method: "POST",
        body: { token: pushToken.trim(), device_platform: "web" },
      });
      toast.success(t("savedOk"));
      setPushToken("");
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const removePush = async () => {
    setError(null);
    setBusy(true);
    try {
      await request("/push-token", { method: "DELETE", body: { token: pushToken.trim() } });
      toast.success(t("deletedOk"));
      setPushToken("");
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    const ok = await confirm({
      title: t("deleteAccount"),
      message: "سيتم حذف حسابك نهائياً. لا يمكن التراجع.",
      danger: true,
      confirmLabel: t("delete"),
    });
    if (!ok) return;
    try {
      await request("/auth/delete-account", { method: "DELETE" });
      toast.success(t("deletedOk"));
      logout();
      router.push("/login");
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader title={t("settings")} subtitle={t("account")} icon="cog" />

        <div className="grid grid-2" style={{ alignItems: "start" }}>
          {/* account */}
          <Card
            title={t("account")}
            action={<Badge tone="info">{user?.userType === "manager" ? t("manager") : user?.userType === "employee" ? t("employee") : t("client")}</Badge>}
          >
            <div className="row gap-3 mb-4">
              <span className="avatar avatar-lg">{user?.fullName?.slice(0, 2) ?? "؟"}</span>
              <div className="stack-sm">
                <span className="bold" style={{ fontSize: "var(--fs-lg)" }}>
                  {user?.fullName ?? "—"}
                </span>
                <span className="small muted mono" dir="ltr">
                  {user?.phone ?? "—"}
                </span>
                {user?.storeName && <span className="small muted">{user.storeName}</span>}
              </div>
            </div>

            <div className="panel">
              <KV k={t("email")} v={user?.email ?? "—"} />
              <KV k={t("planInfo")} v={planLabel(planType)} />
              <KV k={t("session")} v={<span className="mono tiny">{authStore.token()?.slice(0, 18) ?? "—"}…</span>} />
            </div>

            <div className="row-wrap gap-2 mt-4">
              <Button variant="outline" icon="refresh" loading={busy} onClick={validate}>
                {t("validateSession")}
              </Button>
              <Button
                variant="ghost"
                icon="logout"
                onClick={() => {
                  logout();
                  toast.success(t("logoutDone"));
                  router.push("/login");
                }}
              >
                {t("logout")}
              </Button>
            </div>

            {sessionInfo && (
              <div className="mt-4">
                <Alert kind="ok" title="نتيجة التحقق من الجلسة">
                  <pre className="code code-lg">{JSON.stringify(sessionInfo, null, 2)}</pre>
                </Alert>
              </div>
            )}
          </Card>

          {/* appearance */}
          <div className="stack">
            <Card title={t("theme")} subtitle={t("language")}>
              <div className="stack">
                <Segmented<"dark" | "light" | "system">
                  value={choice}
                  onChange={(value) => setChoice(value)}
                  options={[
                    { value: "dark", label: t("dark"), icon: "moon" },
                    { value: "light", label: t("light"), icon: "sun" },
                    { value: "system", label: "النظام", icon: "grid" },
                  ]}
                />
                <div className="panel row-between">
                  <span className="small muted">المظهر الفعّال</span>
                  <Badge tone="success" icon={resolved === "dark" ? "moon" : "sun"}>
                    {resolved === "dark" ? t("dark") : t("light")}
                  </Badge>
                </div>

                <div className="divider" />

                <Segmented<"ar" | "en">
                  value={lang}
                  onChange={setLang}
                  options={[
                    { value: "ar", label: "العربية" },
                    { value: "en", label: "English" },
                  ]}
                />
              </div>
            </Card>

            <Card title={t("pushToken")} subtitle="Expo push token للإشعارات">
              <div className="stack">
                <Field label="Push token" hint="مثال: ExponentPushToken[xxxxxxxx]">
                  <Input
                    value={pushToken}
                    onChange={(event) => setPushToken(event.target.value)}
                    dir="ltr"
                    style={{ textAlign: "start" }}
                    placeholder="ExponentPushToken[…]"
                  />
                </Field>
                <div className="row-wrap gap-2">
                  <Button variant="primary" icon="bell" loading={busy} disabled={pushToken.trim().length < 8} onClick={registerPush}>
                    {t("registerPushToken")}
                  </Button>
                  <Button variant="ghost" icon="trash" loading={busy} disabled={!pushToken.trim()} onClick={removePush}>
                    {t("removePushToken")}
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* system */}
        <div className="grid grid-2 mt-5" style={{ alignItems: "start" }}>
          <Card title="حالة النظام" subtitle="GET /api/health">
            {!health && !healthError ? (
              <Skeleton width="100%" height={120} radius={14} />
            ) : healthError ? (
              <Alert kind="error" title={t("backendUnreachable")}>
                <p className="small">{healthError}</p>
                <div className="row-wrap mt-3">
                  <Button size="sm" variant="primary" icon="refresh" onClick={() => window.location.reload()}>
                    {t("retry")}
                  </Button>
                  <Button size="sm" variant="outline" icon="flask" onClick={() => setMode("demo")}>
                    {t("tryDemo")}
                  </Button>
                </div>
              </Alert>
            ) : (
              <div className="panel">
                <KV k="الحالة" v={<Badge tone={health?.status === "healthy" ? "success" : "danger"}>{health?.status}</Badge>} />
                <KV k="قاعدة البيانات" v={health?.checks?.database ? "✅ متصلة" : "❌ غير متصلة"} />
                <KV k="Redis" v={health?.checks?.redis ? "✅ يعمل" : "⚠️ غير متاح"} />
                <KV k="البيئة" v={health?.checks?.environment ?? "—"} />
                <KV k="مدة التشغيل" v={`${Math.round(health?.checks?.uptime ?? 0)}s`} />
                <KV k="آخر تحديث" v={dateTime(health?.checks?.timestamp)} />
              </div>
            )}
          </Card>

          <Card title="وضع البيانات" subtitle={mode === "demo" ? t("demoMode") : t("liveMode")}>
            <div className="stack">
              <Alert kind={mode === "demo" ? "warn" : "ok"} title={mode === "demo" ? t("demoBanner") : t("liveBanner")}>
                <p className="small">
                  وضع العرض يشتغل ببيانات وهمية داخل المتصفح — لا يتصل بالخادم ولا يعدّل أي شيء.
                </p>
              </Alert>
              <Switch
                checked={mode === "demo"}
                onChange={(value) => {
                  setMode(value ? "demo" : "live");
                  toast.info(value ? t("demoMode") : t("liveMode"));
                }}
                label={t("demoMode")}
              />
            </div>
          </Card>
        </div>

        {/* danger */}
        <Card title={t("dangerZone")} tone="danger" className="mt-5">
          <div className="row-between flex-wrap gap-3">
            <div>
              <div className="bold">{t("deleteAccount")}</div>
              <p className="small muted mt-1">
                يحذف حسابك وكل بياناته من الخادم. استعمل هذا الإجراء فقط إذا كنت متأكداً.
              </p>
            </div>
            <Button variant="danger" icon="trash" onClick={deleteAccount}>
              {t("deleteAccount")}
            </Button>
          </div>
        </Card>

        {error && (
          <div className="mt-4">
            <Alert kind="error" title={error} />
          </div>
        )}

        <p className="tiny faint text-center mt-5" style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center" }}>
          <Icon name="sparkles" size={14} /> متجري — واجهة Next.js 16 · بدون أي تعديل على الباك-إند
        </p>
      </AppShell>
    </RequireAuth>
  );
}
