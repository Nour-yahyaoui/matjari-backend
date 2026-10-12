"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Field, Input, Segmented } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useSession, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { apiError, request } from "@/lib/api";
import { isValidTunisianPhone, normalizePhone } from "@/lib/format";
import type { UserType } from "@/lib/types";

// Only staff log in. Clients do not have app access — orders are created by
// the manager or employees on the counter.
type LoginType = "manager" | "employee";

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { login } = useSession();

  const [type, setType] = useState<LoginType>("manager");
  const [phone, setPhone] = useState("+216");
  const [password, setPassword] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (override?: { type?: LoginType }) => {
    const loginType = override?.type ?? type;
    setError(null);
    setBusy(true);

    try {
      const body =
        loginType === "employee"
          ? { login_type: loginType, phone: phone.trim(), access_code: accessCode }
          : {
              login_type: loginType,
              phone: phone.trim(),
              password,
            };

      const data = await request<any>("/auth/login", { method: "POST", body, auth: "none" });
      const user = data.user ?? {};
      login({
        token: data.token,
        user: {
          id: user.id ?? "me",
          fullName: user.fullName ?? user.full_name ?? "مستخدم",
          phone: user.phone ?? phone,
          email: user.email ?? null,
          userType: (user.userType ?? loginType) as UserType,
          storeName: user.storeName ?? user.store_name ?? null,
        },
      });
      toast.success(t("welcomeBack"));
      router.replace("/dashboard");
    } catch (err) {
      // On 403 (bad password) or 503 (backend unreachable) we show the error.
      // We NEVER silently fall back to a demo account — this is a production tool.
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const validate = () => {
    if (!isValidTunisianPhone(phone.trim())) {
      setError(t("phoneFormat"));
      return;
    }
    if (type === "employee") {
      if (!/^\d{6}$/.test(accessCode)) {
        setError(t("accessCodeRequired"));
        return;
      }
    } else if (password.length < 6) {
      setError(t("passwordRequired"));
      return;
    }
    submit();
  };

  return (
    <div className="auth">
      {/* Bismillah — top of page */}
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 50, background: "var(--surface)", borderBottom: "var(--border)" }}>
        <div className="bismillah" style={{ padding: "12px 16px 4px" }}>{t("bismillah")}</div>
        <div className="bismillah-sub" style={{ paddingBottom: "10px" }}>{t("tawakkul")}</div>
      </div>

      {/* marketing aside — desktop only */}
      <aside className="auth-aside stack-lg" style={{ marginTop: "80px" }}>
        <div className="brand">
          <span className="brand-mark" style={{ width: 40, height: 40 }}>
            <Icon name="store" size={20} />
          </span>
          <div>
            <div className="brand-name" style={{ fontSize: "var(--fs-lg)" }}>
              {t("appName")}
            </div>
            <div className="brand-sub">{t("appTagline")}</div>
          </div>
        </div>

        <h1 className="hero">
          {t("loginHero")}
        </h1>
        <p className="lead" style={{ maxWidth: 440 }}>
          {t("loginHeroSub")}
        </p>

        <div className="grid grid-2">
          {[
            { icon: "scan", label: t("featurePos") },
            { icon: "box", label: t("featureOrders") },
            { icon: "wallet", label: t("featureDebts") },
            { icon: "chart", label: t("featureReports") },
          ].map((feature) => (
            <div className="panel row gap-3" key={feature.label}>
              <span className="stat-ico">
                <Icon name={feature.icon as any} size={18} />
              </span>
              <span className="bold small">{feature.label}</span>
            </div>
          ))}
        </div>
      </aside>

      {/* form */}
      <div className="auth-panel">
        <div className="auth-card enter">
          <div className="row-between mb-5">
            <div>
              <h2 style={{ fontSize: "var(--fs-xl)" }}>{t("welcomeBack")}</h2>
              <p className="small muted mt-1">{t("loginSubtitle")}</p>
            </div>
            <span className="brand-mark mobile-only">
              <Icon name="store" size={18} />
            </span>
          </div>

          <Segmented<LoginType>
            value={type}
            onChange={(value) => {
              setType(value);
              setError(null);
            }}
            options={[
              { value: "manager", label: t("manager"), icon: "shield" },
              { value: "employee", label: t("employee"), icon: "users" },
            ]}
          />

          <div className="stack mt-5">
            <Field label={t("phone")} required>
              <Input
                className="input-lg"
                value={phone}
                onChange={(event) => setPhone(normalizePhone(event.target.value))}
                onBlur={() => setPhone(normalizePhone(phone))}
                inputMode="tel"
                autoComplete="tel"
                placeholder="+21620123456"
                dir="ltr"
                style={{ textAlign: "start" }}
              />
            </Field>

            {type === "employee" ? (
              <Field label={t("accessCode")} hint={t("accessCodeHint")} required>
                <Input
                  className="input-lg mono"
                  value={accessCode}
                  onChange={(event) => setAccessCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  dir="ltr"
                  style={{ textAlign: "start", letterSpacing: "0.3em" }}
                />
              </Field>
            ) : (
              <Field label={t("password")} required>
                <Input
                  className="input-lg"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••"
                  onKeyDown={(event) => event.key === "Enter" && validate()}
                />
              </Field>
            )}

            {error && <Alert kind="error" title={error} />}

            <Button variant="primary" size="lg" block loading={busy} onClick={validate}>
              {busy ? t("signingIn") : t("signIn")}
            </Button>

            <div className="divider" />

            <div className="row-between flex-wrap gap-3">
              <span className="small muted">{t("noAccount")}</span>
              <Link href="/register">
                <Button variant="outline" size="sm" icon="plus">
                  {t("register")}
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Powered by footer */}
      <div className="powered-by" style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: "var(--surface)", borderTop: "var(--border)", padding: "8px 0" }}>
        powered by nour-yahyaoui
      </div>
    </div>
  );
}
