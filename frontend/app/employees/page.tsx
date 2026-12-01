"use client";

import { useMemo, useState } from "react";
import { AppShell, RequireAuth } from "@/components/shell";
import {
  Alert,
  Badge,
  Button,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Segmented,
  StatCard,
  StatusBadge,
  Switch,
  type Column,
} from "@/components/ui";
import { useConfirm, useToast } from "@/components/providers";
import { apiError, pickList, pickTotal, request, useApi, useDebounced } from "@/lib/api";
import { dateShort, money, num, relative } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Employee } from "@/lib/types";

type Filter = "all" | "active" | "inactive";

export default function EmployeesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search, 320);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState({ full_name: "", phone: "+216", access_code: "", daily_salary: "" });
  const [createdCode, setCreatedCode] = useState<{ name: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useApi<any>("/employees", {
    query: {
      limit,
      offset: (page - 1) * limit,
      search: debounced || undefined,
      is_active: filter === "all" ? undefined : filter === "active",
    },
  });

  const employees: Employee[] = useMemo(() => pickList<Employee>(list.data, "employees"), [list.data]);
  const total = pickTotal(list.data, employees.length);

  const openCreate = () => {
    setEditing(null);
    setForm({ full_name: "", phone: "+216", access_code: "", daily_salary: "" });
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (employee: Employee) => {
    setEditing(employee);
    setForm({
      full_name: employee.full_name,
      phone: employee.phone,
      access_code: "",
      daily_salary: String(employee.daily_salary ?? ""),
    });
    setError(null);
    setFormOpen(true);
  };

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (editing) {
        await request("/employees", {
          method: "PUT",
          body: {
            id: editing.id,
            full_name: form.full_name.trim(),
            daily_salary: Number(form.daily_salary) || 0,
            access_code: /^\d{6}$/.test(form.access_code) ? form.access_code : undefined,
          },
        });
        toast.success(t("savedOk"));
      } else {
        const data = await request<any>("/employees", {
          method: "POST",
          body: {
            full_name: form.full_name.trim(),
            phone: form.phone.trim(),
            access_code: form.access_code,
            daily_salary: Number(form.daily_salary) || 0,
          },
        });
        setCreatedCode({ name: form.full_name, code: data?.employee?.access_code ?? form.access_code });
        toast.success(t("savedOk"));
      }
      setFormOpen(false);
      list.reload();
    } catch (err) {
      setError(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (employee: Employee) => {
    const action = employee.is_active ? "deactivate" : "activate";
    try {
      await request("/employees", { method: "PATCH", query: { id: employee.id }, body: { action } });
      toast.success(t("savedOk"));
      list.reload();
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const remove = async (employee: Employee) => {
    const ok = await confirm({
      title: `${t("delete")} ${employee.full_name}?`,
      message: "سيفقد الموظف إمكانية الدخول إلى المتجر.",
      danger: true,
      confirmLabel: t("delete"),
    });
    if (!ok) return;
    try {
      await request("/employees", { method: "DELETE", query: { id: employee.id } });
      toast.success(t("deletedOk"));
      list.reload();
    } catch (err) {
      toast.error(apiError(err));
    }
  };

  const columns: Column<Employee>[] = [
    {
      key: "full_name",
      header: t("fullName"),
      render: (employee) => (
        <div className="row gap-3">
          <span className="avatar avatar-sm">{employee.full_name?.slice(0, 2)}</span>
          <div className="stack-sm">
            <span className="bold">{employee.full_name}</span>
            <span className="tiny faint mono" dir="ltr">
              {employee.phone}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "access_code_masked",
      header: t("accessCode"),
      align: "center",
      render: (employee) => <span className="mono muted">{employee.access_code_masked ?? "••••••"}</span>,
    },
    {
      key: "daily_salary",
      header: t("dailySalary"),
      align: "end",
      render: (employee) => money(employee.daily_salary ?? 0),
    },
    {
      key: "sales_count",
      header: t("sales"),
      align: "center",
      render: (employee) => num(employee.sales_count ?? 0),
    },
    {
      key: "today_sales",
      header: t("todayRevenue"),
      align: "end",
      render: (employee) => money(employee.today_sales ?? 0),
    },
    {
      key: "is_active",
      header: t("status"),
      align: "center",
      render: (employee) => (
        <Badge tone={employee.is_active ? "success" : "danger"}>{employee.is_active ? t("active") : t("inactive")}</Badge>
      ),
    },
    {
      key: "last_login_at",
      header: "آخر دخول",
      align: "end",
      render: (employee) => <span className="tiny muted">{employee.last_login_at ? relative(employee.last_login_at) : "—"}</span>,
    },
  ];

  return (
    <RequireAuth>
      <AppShell>
        <PageHeader
          title={t("employees")}
          subtitle={`${num(total)} ${t("employees")}`}
          icon="users"
          actions={
            <>
              <Button variant="ghost" icon="refresh" loading={list.refreshing} onClick={list.reload}>
                {t("refresh")}
              </Button>
              <Button variant="primary" icon="plus" onClick={openCreate}>
                {t("newEmployee")}
              </Button>
            </>
          }
        />

        <div className="stat-grid mb-5">
          <StatCard label={t("employees")} value={num(total)} icon="users" tone="info" />
          <StatCard label={t("active")} value={num(employees.filter((e) => e.is_active).length)} icon="check" tone="success" />
          <StatCard label={t("inactive")} value={num(employees.filter((e) => !e.is_active).length)} icon="power" tone="danger" />
          <StatCard
            label={t("salaries")}
            value={money(employees.filter((e) => e.is_active).reduce((sum, e) => sum + Number(e.daily_salary ?? 0), 0))}
            icon="coins"
            tone="warning"
            foot="مجموع الرواتب اليومية"
          />
        </div>

        <div className="row-wrap gap-3 mb-4">
          <div style={{ flex: 1, minWidth: 220 }}>
            <SearchInput value={search} onChange={setSearch} placeholder={`${t("search")} ${t("employees")}…`} />
          </div>
          <Segmented<Filter>
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setPage(1);
            }}
            options={[
              { value: "all", label: t("all") },
              { value: "active", label: t("active") },
              { value: "inactive", label: t("inactive") },
            ]}
          />
        </div>

        <DataTable<Employee>
          columns={columns}
          rows={employees}
          rowKey={(employee) => employee.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={{
            title: "لا موظفين",
            hint: "أضف موظفاً ليتمكن من البيع عبر رمز الدخول",
            icon: "users",
            action: (
              <Button variant="primary" icon="plus" onClick={openCreate}>
                {t("newEmployee")}
              </Button>
            ),
          }}
          actions={(employee) => (
            <>
              <Switch checked={employee.is_active} onChange={() => toggle(employee)} />
              <Button size="sm" variant="ghost" icon="edit" onClick={() => openEdit(employee)} aria-label={t("edit")} />
              <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(employee)} aria-label={t("delete")} />
            </>
          )}
          footer={<Pagination page={page} limit={limit} total={total} onPage={setPage} />}
        />

        <Modal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          title={editing ? `${t("edit")} ${editing.full_name}` : t("newEmployee")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setFormOpen(false)}>
                {t("cancel")}
              </Button>
              <Button variant="primary" loading={busy} onClick={submit} icon="check">
                {t("save")}
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label={t("fullName")} required>
              <Input
                className="input-lg"
                value={form.full_name}
                onChange={(event) => setForm((current) => ({ ...current, full_name: event.target.value }))}
                placeholder="أحمد بن صالح"
              />
            </Field>

            <Field label={t("phone")} required hint="يُستعمل للدخول إلى التطبيق">
              <Input
                className="input-lg"
                value={form.phone}
                onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
                dir="ltr"
                style={{ textAlign: "start" }}
                inputMode="tel"
              />
            </Field>

            <Field
              label={t("accessCode")}
              hint={editing ? "اتركه فارغاً إن لم ترغب في تغييره" : t("accessCodeHint")}
              required={!editing}
            >
              <Input
                className="input-lg mono"
                value={form.access_code}
                onChange={(event) =>
                  setForm((current) => ({ ...current, access_code: event.target.value.replace(/\D/g, "").slice(0, 6) }))
                }
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                dir="ltr"
                style={{ textAlign: "start", letterSpacing: "0.35em" }}
              />
            </Field>

            <Field label={t("dailySalary")} hint="المبلغ بالدينار التونسي">
              <Input
                className="input-lg"
                value={form.daily_salary}
                onChange={(event) => setForm((current) => ({ ...current, daily_salary: event.target.value }))}
                inputMode="decimal"
                placeholder="25"
              />
            </Field>

            {error && <Alert kind="error" title={error} />}
          </div>
        </Modal>

        <Modal
          open={!!createdCode}
          onClose={() => setCreatedCode(null)}
          title="تم إنشاء الموظف"
          subtitle={createdCode?.name}
          footer={
            <Button variant="primary" onClick={() => setCreatedCode(null)} icon="check">
              {t("confirm")}
            </Button>
          }
        >
          <Alert kind="ok" title="رمز الدخول الخاص بالموظف">
            <div className="row-between panel mt-2">
              <span className="mono" style={{ fontSize: "var(--fs-2xl)", letterSpacing: "0.3em" }} dir="ltr">
                {createdCode?.code}
              </span>
              <Button
                size="sm"
                variant="outline"
                icon="copy"
                onClick={() => {
                  navigator.clipboard?.writeText(createdCode?.code ?? "");
                  toast.success(t("copied"));
                }}
              >
                {t("copy")}
              </Button>
            </div>
            <p className="small muted">يستعمل الموظف هذا الرمز مع رقم هاتفه لتسجيل الدخول.</p>
          </Alert>
        </Modal>
      </AppShell>
    </RequireAuth>
  );
}
