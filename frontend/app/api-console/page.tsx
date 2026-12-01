"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import { Icon } from "@/components/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  SearchInput,
  Segmented,
  Textarea,
} from "@/components/ui";
import { useSession, useToast } from "@/components/providers";
import { apiError, authStore, request } from "@/lib/api";
import { ENDPOINTS, ENDPOINT_GROUPS, type EndpointSpec } from "@/lib/endpoints";
import { useI18n } from "@/lib/i18n";

interface RunResult {
  status: number;
  ok: boolean;
  ms: number;
  at: string;
  body: unknown;
  raw: string;
}

export default function ApiConsolePage() {
  const { t } = useI18n();
  const toast = useToast();
  const { mode, setMode } = useSession();

  const [filter, setFilter] = useState("");
  const [group, setGroup] = useState<string>("الكل");
  const [selected, setSelected] = useState<EndpointSpec>(ENDPOINTS[0]);
  const [pathParam, setPathParam] = useState("");
  const [queryText, setQueryText] = useState(JSON.stringify(ENDPOINTS[0].query ?? {}, null, 2));
  const [bodyText, setBodyText] = useState(ENDPOINTS[0].body ? JSON.stringify(ENDPOINTS[0].body, null, 2) : "");
  const [useAdminToken, setUseAdminToken] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return ENDPOINTS.filter((endpoint) => {
      const inGroup = group === "الكل" || endpoint.group === group;
      const matches =
        !term ||
        endpoint.path.toLowerCase().includes(term) ||
        endpoint.method.toLowerCase().includes(term) ||
        endpoint.title.toLowerCase().includes(term) ||
        endpoint.group.includes(term);
      return inGroup && matches;
    });
  }, [filter, group]);

  const choose = (endpoint: EndpointSpec) => {
    setSelected(endpoint);
    setPathParam("");
    setQueryText(JSON.stringify(endpoint.query ?? {}, null, 2));
    setBodyText(endpoint.body ? JSON.stringify(endpoint.body, null, 2) : "");
    setUseAdminToken(endpoint.auth === "admin");
    setResult(null);
  };

  const resolvedPath = useMemo(() => {
    if (!selected.path.includes("[id]")) return selected.path;
    return selected.path.replace("[id]", pathParam.trim() || "{id}");
  }, [selected, pathParam]);

  const run = async () => {
    setBusy(true);
    setResult(null);
    const started = performance.now();
    try {
      let query: Record<string, string> = {};
      try {
        query = queryText.trim() ? JSON.parse(queryText) : {};
      } catch {
        throw new Error("معاملات الاستعلام ليست JSON صالحاً");
      }
      if (resolvedPath.includes("{id}")) {
        throw new Error("أدخل قيمة المعرّف [id] أولاً");
      }

      let body: unknown;
      if (bodyText.trim() && selected.method !== "GET" && selected.method !== "DELETE") {
        try {
          body = JSON.parse(bodyText);
        } catch {
          throw new Error("جسم الطلب ليس JSON صالحاً");
        }
      }
      if (selected.method === "DELETE" && bodyText.trim() && !queryText.trim().includes("{")) {
        try {
          body = JSON.parse(bodyText);
        } catch {
          /* ignore */
        }
      }

      const data = await request<any>(resolvedPath, {
        method: selected.method,
        query,
        body,
        auth: selected.auth === "none" ? "none" : useAdminToken ? "admin" : "user",
      });

      setResult({
        status: 200,
        ok: true,
        ms: Math.round(performance.now() - started),
        at: new Date().toLocaleTimeString("ar-TN"),
        body: data,
        raw: typeof data === "string" ? data : JSON.stringify(data, null, 2),
      });
    } catch (error: any) {
      const status = typeof error?.status === "number" ? error.status : 0;
      setResult({
        status,
        ok: false,
        ms: Math.round(performance.now() - started),
        at: new Date().toLocaleTimeString("ar-TN"),
        body: error?.payload ?? null,
        raw:
          typeof error?.payload === "string"
            ? error.payload
            : JSON.stringify(
                {
                  error: apiError(error),
                  code: error?.code,
                  status,
                  ...(error?.payload ? { payload: error.payload } : {}),
                },
                null,
                2
              ),
      });
      if (status === 0) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  // The curl shown to the user must hit THIS deployment (the same-origin proxy),
  // not a hardcoded localhost. Read it after mount so SSR/hydration match.
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const curl = useMemo(() => {
    const token = useAdminToken ? authStore.adminToken() : authStore.token();
    const query = (() => {
      try {
        const parsed = JSON.parse(queryText || "{}");
        const qs = new URLSearchParams(
          Object.entries(parsed).filter(([, value]) => value !== "" && value !== null && value !== undefined) as [string, string][]
        ).toString();
        return qs ? `?${qs}` : "";
      } catch {
        return "";
      }
    })();
    const hasBody = bodyText.trim() && !["GET", "DELETE"].includes(selected.method);
    return [
      `curl -X ${selected.method} "${origin}/api${resolvedPath}${query}" \\`,
      `  -H "Authorization: Bearer ${token ? `${token.slice(0, 12)}…` : "<token>"}" \\`,
      `  -H "Content-Type: application/json"`,
      hasBody ? `  -d '${bodyText.replace(/\s+/g, " ").trim()}'` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }, [selected, resolvedPath, queryText, bodyText, useAdminToken, origin]);

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("apiConsole")}
          subtitle={`كل مسارات الباك-إند (${ENDPOINTS.length} مسار/طريقة) — جرّبها مباشرة`}
          icon="terminal"
          actions={
            <>
              <Badge tone={mode === "demo" ? "info" : "success"} icon={mode === "demo" ? "flask" : "database"}>
                {mode === "demo" ? t("demoMode") : t("liveMode")}
              </Badge>
              <Button variant="ghost" icon="flask" onClick={() => setMode(mode === "demo" ? "live" : "demo")}>
                {mode === "demo" ? t("backToLive") : t("tryDemo")}
              </Button>
            </>
          }
        />

        {mode === "demo" && (
          <div className="mb-4">
            <Alert kind="warn" title={t("demoBanner")}>
              الردود في وضع العرض تأتي من محرّك وهمي داخل المتصفح يقلّد نفس العقود — لجرّب واجهة الاستكشاف بدون خادم.
            </Alert>
          </div>
        )}

        <div className="console-grid">
          {/* list */}
          <Card title={t("endpoint")} subtitle={`${filtered.length} / ${ENDPOINTS.length}`} className="sticky-top">
            <div className="stack">
              <SearchInput value={filter} onChange={setFilter} placeholder="ابحث: منتجات، orders، debts…" />
              <div className="scroll-x">
                <div className="row gap-2" style={{ minWidth: "min-content" }}>
                  {["الكل", ...ENDPOINT_GROUPS].map((name) => (
                    <button
                      key={name}
                      className="chip"
                      aria-pressed={group === name}
                      onClick={() => setGroup(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="stack-sm" style={{ maxHeight: 520, overflowY: "auto" }}>
                {filtered.map((endpoint) => (
                  <button
                    key={endpoint.id}
                    className="list-row"
                    style={
                      selected.id === endpoint.id
                        ? { borderColor: "var(--border-2)", boxShadow: "var(--glow-soft)" }
                        : undefined
                    }
                    onClick={() => choose(endpoint)}
                  >
                    <span className={`method method-${endpoint.method}`}>{endpoint.method}</span>
                    <span className="list-main">
                      <span className="list-title mono" style={{ fontSize: "var(--fs-sm)" }} dir="ltr">
                        {endpoint.path}
                      </span>
                      <span className="list-sub truncate">{endpoint.title}</span>
                    </span>
                    {endpoint.auth !== "none" && (
                      <span className="faint" title={endpoint.auth === "admin" ? "admin token" : "user token"}>
                        <Icon name={endpoint.auth === "admin" ? "shield" : "lock"} size={16} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          {/* runner */}
          <div className="stack">
            <Card
              title={
                <span className="row gap-2">
                  <span className={`method method-${selected.method}`}>{selected.method}</span>
                  <span className="mono" dir="ltr">
                    {selected.path}
                  </span>
                </span>
              }
              subtitle={selected.title}
            >
              <div className="stack">
                {selected.note && <Alert kind="info" title="ملاحظة" children={selected.note} />}

                {selected.path.includes("[id]") && (
                  <Field label="قيمة [id]" required hint="انسخ معرّفاً من جداول الصفحات (منتج، بيع، طلب، دين…)">
                    <Input
                      value={pathParam}
                      onChange={(event) => setPathParam(event.target.value)}
                      placeholder="uuid…"
                      dir="ltr"
                      style={{ textAlign: "start" }}
                    />
                  </Field>
                )}

                {selected.method !== "GET" && (
                  <Segmented<"user" | "admin">
                    value={useAdminToken ? "admin" : "user"}
                    onChange={(value) => setUseAdminToken(value === "admin")}
                    options={[
                      { value: "user", label: "رمز المستخدم", icon: "lock" },
                      { value: "admin", label: "رمز المشرف", icon: "shield" },
                    ]}
                  />
                )}

                <Field label={t("queryParams")} hint="JSON — اتركه فارغاً إن لم يكن مطلوباً">
                  <Textarea
                    value={queryText}
                    onChange={(event) => setQueryText(event.target.value)}
                    className="mono"
                    style={{ minHeight: 96, direction: "ltr", textAlign: "start" }}
                  />
                </Field>

                {selected.method !== "GET" && (
                  <Field label={t("requestBody")}>
                    <Textarea
                      value={bodyText}
                      onChange={(event) => setBodyText(event.target.value)}
                      className="mono"
                      style={{ minHeight: 160, direction: "ltr", textAlign: "start" }}
                      placeholder="{ }"
                    />
                  </Field>
                )}

                <div className="row-wrap gap-2">
                  <Button variant="primary" size="lg" icon="zap" loading={busy} onClick={run}>
                    {t("run")}
                  </Button>
                  <Button
                    variant="ghost"
                    icon="copy"
                    onClick={() => {
                      navigator.clipboard?.writeText(curl);
                      toast.success(t("copied"));
                    }}
                  >
                    curl
                  </Button>
                  <Button
                    variant="ghost"
                    icon="refresh"
                    onClick={() => {
                      setQueryText(JSON.stringify(selected.query ?? {}, null, 2));
                      setBodyText(selected.body ? JSON.stringify(selected.body, null, 2) : "");
                      setResult(null);
                    }}
                  >
                    {t("retry")}
                  </Button>
                </div>
              </div>
            </Card>

            <Card
              title={<span className="row gap-2">
                <Icon name="terminal" size={19} />
                {t("response")}
              </span>}
              action={
                result ? (
                  <div className="row gap-2">
                    <Badge tone={result.ok ? "success" : result.status === 0 ? "danger" : "warning"}>
                      {result.status || "network"}
                    </Badge>
                    <Badge tone="info">{result.ms} ms</Badge>
                  </div>
                ) : undefined
              }
            >
              {!result ? (
                <div className="empty">
                  <span className="empty-ico">
                    <Icon name="terminal" size={30} />
                  </span>
                  <div className="empty-title">لم يُنفّذ أي طلب بعد</div>
                  <p className="muted small">اختر مساراً واضغط «{t("run")}» لعرض النتيجة هنا.</p>
                </div>
              ) : (
                <div className="stack">
                  {!result.ok && (
                    <Alert kind="error" title={result.status === 0 ? t("backendUnreachable") : `HTTP ${result.status}`}>
                      <p className="small">{apiError(new Error((result.body as any)?.error ?? ""))}</p>
                    </Alert>
                  )}
                  <pre className="code code-lg" dir="ltr">
                    {result.raw}
                  </pre>
                  <div className="row-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      icon="copy"
                      onClick={() => {
                        navigator.clipboard?.writeText(result.raw);
                        toast.success(t("copied"));
                      }}
                    >
                      {t("copy")}
                    </Button>
                    <span className="small muted">{result.at}</span>
                  </div>
                </div>
              )}
            </Card>

            <Card title="سطر أوامر مكافئ" subtitle="نفّذ نفس الطلب من الطرفية">
              <pre className="code" dir="ltr">
                {curl}
              </pre>
            </Card>
          </div>
        </div>
      </AppShell>
    </RequireAuth>
  );
}
