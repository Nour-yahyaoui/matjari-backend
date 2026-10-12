"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, Field, Input, Segmented, Textarea } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useSession, useToast } from "@/components/providers";
import { useI18n } from "@/lib/i18n";
import { apiError, request } from "@/lib/api";
import { isValidTunisianPhone, normalizePhone } from "@/lib/format";
import type { UserType } from "@/lib/types";

type Kind = "store" | "client";

export default function RegisterPage() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { login } = useSession();

  const [kind, setKind] = useState<Kind>("store");
  const [form, setForm] = useState({
    store_name: "",
    owner_name: "",
    full_name: "",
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

    if (!isValidTunisianPhone(phone)) return setError("صيغة الهاتف: +216XXXXXXXX");
    if (form.password.length < 6) return setError("كلمة المرور 6 أحرف على الأقل");
    if (kind === "store" && (!form.store_name || !form.owner_name)) return setError("اسم المتجر واسم المالك مطلوبان");
    if (kind === "client" && !form.full_name) return setError("الاسم الكامل مطلوب");

    setBusy(true);
    try {
      const path = kind === "store" ? "/auth/manager/register" : "/auth/client/register";
      const body =
        kind === "store"
          ? {
              store_name: form.store_name,
              owner_name: form.owner_name,
              phone,
              password: form.password,
              email: form.email || undefined,
              address: form.address || undefined,
            }
          : {
              full_name: form.full_name,
              phone,
              password: form.password,
              email: form.email || undefined,
              address: form.address || undefined,
            };

      const data = await request<any>(path, { method: "POST", body, auth: "none" });
      if (data.token) {
        login({
          token: data.token,
          user: {
            id: data.user?.id ?? "me",
            fullName: data.user?.full_name ?? form.owner_name ?? form.full_name,
            phone,
            userType: (kind === "store" ? "manager" : "client") as UserType,
            storeName: data.store?.name ?? form.store_name,
          },
        });
        toast.success(data.message ?? "تم إنشاء الحساب");
        router.replace("/dashboard");
      } else {
        toast.success(data.message ?? "تم إنشاء الحساب، يمكنك تسجيل الدخول");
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
          14 يوماً <span className="grad-text">مجاناً</span>
        </h1>
        <p className="lead" style={{ maxWidth: 460 }}>
          أنشئ متجرك في دقيقة: نقطة بيع، مخزون، طلبات، ديون وتقارير — كل شيء جاهز للعمل من الهاتف.
        </p>
        <div className="stack-sm">
          {["بدون بطاقة بنكية", "دعم كامل للعربية", "يعمل على الهاتف والحاسوب"].map((line) => (
            <div className="row gap-3" key={line}>
              <span className="stat-ico" style={{ width: 30, height: 30, borderRadius: 10 }}>
                <Icon name="check" size={16} strokeWidth={3} />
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
              <p className="small muted mt-1">
                {kind === "store" ? "أنشئ متجرك وابدأ البيع" : "أنشئ حساب عميل للطلب من المتاجر"}
              </p>
            </div>
            <Badge tone="neon" icon="sparkles">
              14 {t("days")}
            </Badge>
          </div>

          <Segmented<Kind>
            value={kind}
            onChange={(value) => {
              setKind(value);
              setError(null);
            }}
            options={[
              { value: "store", label: t("newStore"), icon: "store" },
              { value: "client", label: t("client"), icon: "heart" },
            ]}
          />

          <div className="stack mt-5">
            {kind === "store" ? (
              <>
                <Field label={t("storeName")} required>
                  <Input className="input-lg" value={form.store_name} onChange={update("store_name")} placeholder="متجر النور" />
                </Field>
                <Field label={t("ownerName")} required>
                  <Input className="input-lg" value={form.owner_name} onChange={update("owner_name")} placeholder="نور اليحياوي" />
                </Field>
              </>
            ) : (
              <Field label={t("fullName")} required>
                <Input className="input-lg" value={form.full_name} onChange={update("full_name")} placeholder="محمد الجريء" />
              </Field>
            )}

            <Field label={t("phone")} hint="صيغة تونسية: +216XXXXXXXX" required>
              <Input
                className="input-lg"
                value={form.phone}
                onChange={(event) => setForm((c) => ({ ...c, phone: normalizePhone(event.target.value) }))}
                inputMode="tel"
                dir="ltr"
                style={{ textAlign: "start" }}
              />
            </Field>

            <Field label={t("password")} required hint="6 أحرف على الأقل">
              <Input className="input-lg" type="password" value={form.password} onChange={update("password")} placeholder="••••••" />
            </Field>

            <Field label={`${t("email")} (${t("optional")})`}>
              <Input className="input-lg" type="email" value={form.email} onChange={update("email")} placeholder="name@mail.tn" dir="ltr" style={{ textAlign: "start" }} />
            </Field>

            <Field label={`${t("address")} (${t("optional")})`}>
              <Textarea value={form.address} onChange={update("address")} placeholder="المنستير، شارع الحبيب بورقيبة" />
            </Field>

            {error && <Alert kind="error" title={error} />}

            <Button variant="primary" size="lg" block loading={busy} onClick={submit} icon="sparkles">
              {kind === "store" ? t("newStore") : t("createAccount")}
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
    </div>
  );
}
