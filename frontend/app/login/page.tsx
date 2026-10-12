"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Field, Input, Segmented } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useSession, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { apiError, authStore, request } from "@/lib/api";
import { isValidTunisianPhone, normalizePhone } from "@/lib/format";
import type { UserType } from "@/lib/types";

type LoginType = "manager" | "employee" | "client";

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { login, setMode, mode } = useSession();

  const [type, setType] = useState<LoginType>("manager");
  const [phone, setPhone] = useState("+216");
  const [password, setPassword] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (override?: { type?: LoginType; demo?: boolean }) => {
    const loginType = override?.type ?? type;
    setError(null);
    setBusy(true);

    try {
      const isDemo = override?.demo ?? mode === "demo";
      if (override?.demo) setMode("demo");

      const body =
        loginType === "employee"
          ? { login_type: loginType, phone: phone.trim(), access_code: isDemo ? "123456" : accessCode }
          : {
              login_type: loginType,
              phone: isDemo && phone.trim().length < 6 ? "+21620123456" : phone.trim(),
              password: isDemo ? "demo123" : password,
            };

      if (isDemo) {
        authStore.setMode("demo");
      }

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
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const validate = () => {
    if (!isValidTunisianPhone(phone.trim())) {
      setError("صيغة الهاتف: +216XXXXXXXX");
      return;
    }
    if (type === "employee") {
      if (!/^\d{6}$/.test(accessCode)) {
        setError("رمز الدخول 6 أرقام");
        return;
      }
    } else if (password.length < 6) {
      setError("كلمة المرور 6 أحرف على الأقل");
      return;
    }
    submit();
  };

  return (
    <div className="auth">
      {/* marketing aside — desktop only */}
      <aside className="auth-aside stack-lg">
        <div className="brand">
          <span className="brand-mark" style={{ width: 54, height: 54, borderRadius: 16 }}>
            <Icon name="store" size={28} />
          </span>
          <div>
            <div className="brand-name" style={{ fontSize: "var(--fs-xl)" }}>
              {t("appName")}
            </div>
            <div className="brand-sub">{t("appTagline")}</div>
          </div>
        </div>

        <h1 className="hero">
          كل متجرك، <span className="grad-text">في مكان واحد</span>
        </h1>
        <p className="lead" style={{ maxWidth: 460 }}>
          نقطة بيع سريعة، مخزون بالباركود، طلبات العملاء، ديون، رواتب، وتقارير مالية يومية —
          بلوحة قيادة تعمل على الهاتف والحاسوب.
        </p>

        <div className="grid grid-2">
          {[
            { icon: "scan", label: "نقطة بيع بالباركود" },
            { icon: "box", label: "طلبات وطلبات فرعية" },
            { icon: "wallet", label: "ديون وتسديدات" },
            { icon: "chart", label: "تقارير وأرباح" },
          ].map((feature) => (
            <div className="panel row gap-3" key={feature.label}>
              <span className="stat-ico">
                <Icon name={feature.icon as any} size={20} />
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
              <Icon name="store" size={20} />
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
              { value: "client", label: t("client"), icon: "heart" },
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
                  style={{ textAlign: "start", letterSpacing: "0.4em" }}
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

        <div className="banner mt-4" style={{ marginTop: "var(--s-4)" }}>
          <Badge tone="violet" icon="flask">
            {t("demoMode")}
          </Badge>
          <span className="flex-1 small muted">
            جرّب كل الشاشات ببيانات وهمية — بدون خادم أو قاعدة بيانات.
          </span>
          <Button size="sm" variant="primary" icon="sparkles" loading={busy} onClick={() => submit({ demo: true })}>
            تجربة سريعة
          </Button>
        </div>
      </div>
    </div>
  );
}
