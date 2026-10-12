"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useSession, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { apiError, request } from "@/lib/api";
import { isValidTunisianPhone, normalizePhone } from "@/lib/format";
import type { UserType } from "@/lib/types";

export default function RegisterPage() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { login } = useSession();

  const [form, setForm] = useState({
    store_name: "",
    owner_name: "",
    phone: "+216",
    password: "",
    email: "",
    address: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async () => {
    setError(null);
    const phone = normalizePhone(form.phone);

    if (!isValidTunisianPhone(phone)) return setError(t("phoneFormat"));
    if (form.password.length < 6) return setError(t("passwordRequired"));
    if (!form.store_name || !form.owner_name) return setError(t("storeOwnerRequired"));

    setBusy(true);
    try {
      const body = {
        store_name: form.store_name,
        owner_name: form.owner_name,
        phone,
        password: form.password,
        email: form.email || undefined,
        address: form.address || undefined,
      };

      const data = await request<any>("/auth/manager/register", { method: "POST", body, auth: "none" });
      if (data.token) {
        login({
          token: data.token,
          user: {
            id: data.user?.id ?? "me",
            fullName: data.user?.full_name ?? form.owner_name,
            phone,
            userType: "manager" as UserType,
            storeName: data.store?.name ?? form.store_name,
          },
        });
        toast.success(data.message ?? t("accountCreated"));
        router.replace("/dashboard");
      } else {
        toast.success(data.message ?? t("accountCreatedLogin"));
        router.replace("/login");
      }
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      {/* Bismillah — top of page */}
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 50, background: "var(--surface)", borderBottom: "var(--border)" }}>
        <div className="bismillah" style={{ padding: "12px 16px 4px" }}>{t("bismillah")}</div>
        <div className="bismillah-sub" style={{ paddingBottom: "10px" }}>{t("tawakkul")}</div>
      </div>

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
        <h1 className="hero">{t("registerHero")}</h1>
        <p className="lead" style={{ maxWidth: 440 }}>
          {t("registerHeroSub")}
        </p>
        <div className="stack-sm">
          {[t("noCardNeeded"), t("fullArabicSupport"), t("phoneAndDesktop")].map((line) => (
            <div className="row gap-3" key={line}>
              <span className="stat-ico" style={{ width: 28, height: 28 }}>
                <Icon name="check" size={14} strokeWidth={3} />
              </span>
              <span className="small bold">{line}</span>
            </div>
          ))}
        </div>
      </aside>

      <div className="auth-panel">
        <div className="auth-card enter">
          <div className="row-between mb-5">
            <div>
              <h2 style={{ fontSize: "var(--fs-xl)" }}>{t("createAccount")}</h2>
              <p className="small muted mt-1">{t("registerSubtitle")}</p>
            </div>
          </div>

          <div className="stack mt-5">
            <Field label={t("storeName")} required>
              <Input className="input-lg" value={form.store_name} onChange={update("store_name")} placeholder="متجر النور" />
            </Field>
            <Field label={t("ownerName")} required>
              <Input className="input-lg" value={form.owner_name} onChange={update("owner_name")} placeholder="نور اليحياوي" />
            </Field>

            <Field label={t("phone")} hint={t("phoneHint")} required>
              <Input
                className="input-lg"
                value={form.phone}
                onChange={(event) => setForm((c) => ({ ...c, phone: normalizePhone(event.target.value) }))}
                inputMode="tel"
                dir="ltr"
                style={{ textAlign: "start" }}
              />
            </Field>

            <Field label={t("password")} required hint={t("passwordHint")}>
              <Input className="input-lg" type="password" value={form.password} onChange={update("password")} placeholder="••••••" />
            </Field>

            <Field label={`${t("email")} (${t("optional")})`}>
              <Input className="input-lg" type="email" value={form.email} onChange={update("email")} placeholder="name@mail.tn" dir="ltr" style={{ textAlign: "start" }} />
            </Field>

            <Field label={`${t("address")} (${t("optional")})`}>
              <Textarea value={form.address} onChange={update("address")} placeholder="المنستير، شارع الحبيب بورقيبة" />
            </Field>

            {error && <Alert kind="error" title={error} />}

            <Button variant="primary" size="lg" block loading={busy} onClick={submit}>
              {busy ? t("creating") : t("createStore")}
            </Button>

            <div className="divider" />

            <div className="row-between flex-wrap gap-3">
              <span className="small muted">{t("haveAccount")}</span>
              <Link href="/login">
                <Button variant="outline" size="sm" icon="logout">
                  {t("signIn")}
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
