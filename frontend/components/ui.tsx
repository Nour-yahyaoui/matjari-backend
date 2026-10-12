// components/ui.tsx — shared UI kit (buttons, forms, tables, skeletons, retry states)
"use client";

import React from "react";
import { Icon, type IconName } from "./icons";
import type { ApiError } from "@/lib/api";
import { statusLabel, statusTone } from "@/lib/format";

/* --------------------------------------------------------------- buttons */

type ButtonVariant = "primary" | "default" | "ghost" | "outline" | "danger";

export function Button({
  children,
  variant = "default",
  size = "md",
  loading = false,
  icon,
  iconEnd,
  block,
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: IconName;
  iconEnd?: IconName;
  block?: boolean;
}) {
  const classes = [
    "btn",
    variant === "primary" ? "btn-primary" : "",
    variant === "ghost" ? "btn-ghost" : "",
    variant === "outline" ? "btn-outline" : "",
    variant === "danger" ? "btn-danger" : "",
    size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "",
    block ? "btn-block" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button className={classes} disabled={rest.disabled || loading} {...rest}>
      {loading ? <span className="spinner" /> : icon ? <Icon name={icon} size={size === "sm" ? 17 : 19} /> : null}
      {children}
      {iconEnd && !loading ? <Icon name={iconEnd} size={size === "sm" ? 17 : 19} /> : null}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  active,
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; active?: boolean }) {
  return (
    <button
      className={`icon-btn ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={active ? "true" : undefined}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
}

/* ------------------------------------------------------------------ cards */

export function Card({
  children,
  className = "",
  title,
  subtitle,
  action,
  flush,
  tone,
  ...rest
}: Omit<React.HTMLAttributes<HTMLDivElement>, "title"> & {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  flush?: boolean;
  tone?: "neon" | "cyan" | "violet" | "amber" | "red";
}) {
  return (
    <div className={`card ${flush ? "card-flush" : ""} ${className}`} {...rest}>
      {(title || action) && (
        <div className={`card-head ${flush ? "p-0" : ""}`} style={flush ? { padding: "var(--s-5) var(--s-5) 0", marginBottom: 0 } : undefined}>
          <div>
            <div className="card-title">
              {reportTone(tone)}
              {title}
            </div>
            {subtitle && <div className="small muted mt-1">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

function reportTone(tone?: string) {
  if (!tone) return null;
  const color = `var(--${tone})`;
  return <span className="dot" style={{ background: color, color }} />;
}

export function StatCard({
  label,
  value,
  icon,
  tone = "neon",
  foot,
  loading,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  icon: IconName;
  tone?: "neon" | "cyan" | "violet" | "amber" | "red" | "magenta";
  foot?: React.ReactNode;
  loading?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      className={`stat ${onClick ? "card-hover pointer" : ""}`}
      data-tone={tone}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      <div className="stat-ico">
        <Icon name={icon} size={21} />
      </div>
      <div className="stat-label">{label}</div>
      {loading ? (
        <Skeleton width="70%" height={30} />
      ) : (
        <div className="stat-value">{value}</div>
      )}
      {foot && <div className="stat-foot">{foot}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ forms */

export function Field({
  label,
  hint,
  error,
  children,
  required,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <div className="field">
      {label && (
        <label className="label">
          {label} {required && <span className="text-red">*</span>}
        </label>
      )}
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = "", ...rest }, ref) {
    return <input ref={ref} className={`input ${className}`} {...rest} />;
  }
);

export function Select({
  className = "",
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`select ${className}`} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className = "", ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`textarea ${className}`} {...rest} />;
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="row gap-3"
      onClick={() => onChange(!checked)}
      aria-checked={checked}
      role="switch"
      style={{ minHeight: 44 }}
    >
      <span className="switch" aria-checked={checked} />
      {label && <span className="label" style={{ marginBottom: 0 }}>{label}</span>}
    </button>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="row gap-3"
      onClick={() => onChange(!checked)}
      role="checkbox"
      aria-checked={checked}
      style={{ minHeight: 44 }}
    >
      <span className="checkbox" aria-checked={checked}>
        <Icon name="check" size={18} strokeWidth={3} />
      </span>
      {label && <span style={{ textAlign: "start" }}>{label}</span>}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; icon?: IconName }>;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          className="segment"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
        >
          <span className="row gap-2" style={{ justifyContent: "center" }}>
            {option.icon && <Icon name={option.icon} size={17} />}
            {option.label}
          </span>
        </button>
      ))}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  onClear,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onClear?: () => void;
}) {
  return (
    <div className="search">
      <span className="search-ico">
        <Icon name="search" size={20} />
      </span>
      <input
        className="input"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        inputMode="search"
      />
      {value && (
        <button
          type="button"
          className="icon-btn"
          style={{ position: "absolute", insetInlineEnd: 4 }}
          onClick={() => {
            onChange("");
            onClear?.();
          }}
          aria-label="مسح"
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}

export function Chip({
  label,
  active,
  onClick,
  icon,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
  icon?: IconName;
}) {
  return (
    <button type="button" className="chip" aria-pressed={active} onClick={onClick}>
      {icon && <Icon name={icon} size={16} />}
      {label}
    </button>
  );
}

/* ---------------------------------------------------------------- surface */

export function Badge({
  children,
  tone = "default",
  icon,
}: {
  children: React.ReactNode;
  tone?: "default" | "neon" | "cyan" | "violet" | "amber" | "red" | "blue" | "solid";
  icon?: IconName;
}) {
  return (
    <span className={`badge ${tone === "default" ? "" : `badge-${tone}`}`}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = statusTone(status) as any;
  return <Badge tone={tone || "default"}>{statusLabel(status)}</Badge>;
}

export function Alert({
  kind = "info",
  title,
  children,
  action,
}: {
  kind?: "info" | "warn" | "error" | "ok";
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const icon: IconName = kind === "warn" ? "alert" : kind === "error" ? "alert" : kind === "ok" ? "check" : "info";
  const color = kind === "warn" ? "var(--amber)" : kind === "error" ? "var(--red)" : kind === "ok" ? "var(--neon)" : "var(--cyan)";
  return (
    <div className="alert" data-kind={kind} role={kind === "error" ? "alert" : undefined}>
      <span className="alert-ico" style={{ color }}>
        <Icon name={icon} size={20} />
      </span>
      <div className="flex-1 stack-sm">
        {title && <strong>{title}</strong>}
        {children && <div className="stack-sm">{children}</div>}
        {action}
      </div>
    </div>
  );
}

export function Progress({ value, max = 100, tone }: { value: number; max?: number; tone?: "amber" | "red" }) {
  const pct = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="progress" data-tone={tone}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Avatar({ name, size = "md" }: { name?: string | null; size?: "sm" | "md" | "lg" }) {
  const label = (name ?? "؟").trim().slice(0, 2);
  return <span className={`avatar ${size === "sm" ? "avatar-sm" : size === "lg" ? "avatar-lg" : ""}`}>{label || "؟"}</span>;
}

export function KV({ k, v }: { k: React.ReactNode; v: React.ReactNode }) {
  return (
    <div className="kv">
      <span className="kv-key">{k}</span>
      <span className="kv-val">{v}</span>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  icon,
  actions,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: IconName;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <div className="page-title">
          {icon && (
            <span className="stat-ico" style={{ width: 46, height: 46, borderRadius: 14 }}>
              <Icon name={icon} size={23} />
            </span>
          )}
          <h1 style={{ fontSize: "var(--fs-2xl)" }}>{title}</h1>
        </div>
        {subtitle && <p className="muted mt-2">{subtitle}</p>}
      </div>
      {actions && <div className="row-wrap">{actions}</div>}
    </div>
  );
}

/* -------------------------------------------------------------- skeleton */

export function Skeleton({
  width,
  height = 14,
  radius,
  className = "",
}: {
  width?: number | string;
  height?: number;
  radius?: number;
  className?: string;
}) {
  return (
    <span
      className={`skeleton ${className}`}
      style={{ display: "block", width: width ?? "100%", height, borderRadius: radius }}
    />
  );
}

export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="stat-grid">
      {Array.from({ length: count }).map((_, index) => (
        <div className="stat" key={index}>
          <Skeleton width={40} height={40} radius={12} />
          <Skeleton width="60%" height={16} />
          <Skeleton width="45%" height={30} />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="stack-sm" style={{ padding: "var(--s-4)" }}>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="row gap-4"
          style={{
            padding: "var(--s-3)",
            borderRadius: "var(--r)",
            background: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          {Array.from({ length: cols }).map((_, colIndex) => (
            <Skeleton key={colIndex} width={colIndex === 0 ? "34%" : "16%"} height={16} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="list">
      {Array.from({ length: count }).map((_, index) => (
        <div className="list-row" key={index}>
          <Skeleton width={46} height={46} radius={999} />
          <div className="list-main">
            <Skeleton width="55%" height={16} />
            <Skeleton width="35%" height={13} />
          </div>
          <Skeleton width={70} height={22} />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="stack-lg">
      <div className="stack-sm">
        <Skeleton width={220} height={34} />
        <Skeleton width={160} height={16} />
      </div>
      <StatsSkeleton />
      <CardsSkeleton count={4} />
    </div>
  );
}

/* ------------------------------------------------------- states + retry */

export function ErrorState({
  error,
  onRetry,
  title,
}: {
  error: ApiError | null;
  onRetry?: () => void;
  title?: string;
}) {
  const network = error?.isNetwork;
  const plan = error?.isPlan;
  return (
    <div className="empty">
      <span className="empty-ico" style={{ color: "var(--red)" }}>
        <Icon name={network ? "wifiOff" : "alert"} size={34} />
      </span>
      <div className="empty-title">
        {title ?? (network ? "تعذّر الاتصال بالخادم" : plan ? "انتهى الاشتراك" : "حدث خطأ")}
      </div>
      <p className="muted" style={{ maxWidth: 460 }}>
        {error?.message ?? "خطأ غير معروف"}
      </p>
      {network && (
        <p className="tiny faint" style={{ maxWidth: 460 }}>
          تأكّد من عنوان الباك-إند: المنفذ <span className="mono">3001</span> في التشغيل المحلي، أو اضبط{" "}
          <span className="mono">BACKEND_URL</span> للإشارة إلى عنوان آخر.
        </p>
      )}
      <div className="row-wrap center">
        {onRetry && (
          <Button variant="primary" icon="refresh" onClick={onRetry}>
            إعادة المحاولة
          </Button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  icon = "box",
  action,
}: {
  title: string;
  hint?: string;
  icon?: IconName;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-ico">
        <Icon name={icon} size={34} />
      </span>
      <div className="empty-title">{title}</div>
      {hint && <p className="muted" style={{ maxWidth: 420 }}>{hint}</p>}
      {action}
    </div>
  );
}

/**
 * Renders skeleton → error(+retry) → children. One call per page keeps
 * loading and retry behaviour identical everywhere.
 */
export function AsyncState({
  loading,
  error,
  onRetry,
  skeleton,
  isEmpty,
  empty,
  children,
}: {
  loading?: boolean;
  error?: ApiError | null;
  onRetry?: () => void;
  skeleton?: React.ReactNode;
  isEmpty?: boolean;
  empty?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (loading) return <>{skeleton ?? <CardsSkeleton />}</>;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (isEmpty && empty) return <>{empty}</>;
  return <>{children}</>;
}

/* ------------------------------------------------------------ data table */

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  align?: "start" | "end" | "center";
  width?: string;
  render?: (row: T) => React.ReactNode;
  /** what to show for this column in the mobile card */
  mobile?: (row: T) => React.ReactNode;
  hideOnMobile?: boolean;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  onRowClick,
  actions,
  mobileCard,
  footer,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: ApiError | null;
  onRetry?: () => void;
  empty?: { title: string; hint?: string; icon?: IconName; action?: React.ReactNode };
  onRowClick?: (row: T) => void;
  actions?: (row: T) => React.ReactNode;
  mobileCard?: (row: T) => React.ReactNode;
  footer?: React.ReactNode;
}) {
  if (loading) {
    return (
      <div className="card card-flush">
        <TableSkeleton rows={6} cols={Math.min(columns.length + 1, 5)} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="card">
        <ErrorState error={error} onRetry={onRetry} />
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title={empty?.title ?? "لا توجد بيانات"}
          hint={empty?.hint}
          icon={empty?.icon ?? "box"}
          action={empty?.action}
        />
      </div>
    );
  }

  return (
    <div className="card card-flush">
      {/* desktop */}
      <div className="table-wrap mobile-only-hide" data-desktop-table>
        <table className="table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} style={{ textAlign: column.align ?? "start", width: column.width }}>
                  {column.header}
                </th>
              ))}
              {actions && <th style={{ textAlign: "end", width: 150 }}>إجراءات</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                style={onRowClick ? { cursor: "pointer" } : undefined}
              >
                {columns.map((column) => (
                  <td key={column.key} style={{ textAlign: column.align ?? "start" }}>
                    {column.render ? column.render(row) : String((row as any)[column.key] ?? "—")}
                  </td>
                ))}
                {actions && (
                  <td>
                    <div className="td-actions" onClick={(event) => event.stopPropagation()}>
                      {actions(row)}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* mobile */}
      <div className="list" style={{ padding: "var(--s-4)" }} data-mobile-list>
        {rows.map((row) =>
          mobileCard ? (
            <div key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined}>
              {mobileCard(row)}
            </div>
          ) : (
            <div
              key={rowKey(row)}
              className="list-row"
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              style={{ flexDirection: "column", alignItems: "stretch" }}
            >
              <div className="row-between">
                <div className="list-main">
                  <div className="list-title">{columns[0]?.render ? columns[0].render(row) : String((row as any)[columns[0]?.key] ?? "—")}</div>
                </div>
                {actions && <div className="row gap-2">{actions(row)}</div>}
              </div>
              <div className="stack-sm mt-1">
                {columns.slice(1).filter((column) => !column.hideOnMobile).map((column) => (
                  <div className="kv" key={column.key}>
                    <span className="kv-key">{column.header}</span>
                    <span className="kv-val">
                      {column.mobile
                        ? column.mobile(row)
                        : column.render
                          ? column.render(row)
                          : String((row as any)[column.key] ?? "—")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        )}
      </div>

      {footer && <div style={{ padding: "var(--s-4)", borderTop: "1px solid var(--border)" }}>{footer}</div>}
    </div>
  );
}

export function Pagination({
  page,
  limit,
  total,
  onPage,
}: {
  page: number;
  limit: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total === 0) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  return (
    <div className="row-between flex-wrap gap-3">
      <span className="small muted">
        عرض {from}–{to} من {total}
      </span>
      <div className="row gap-2">
        <IconButton
          icon="chevronRight"
          label="السابق"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        />
        <span className="small bold nowrap" style={{ padding: "0 var(--s-2)" }}>
          {page} / {pages}
        </span>
        <IconButton
          icon="chevronLeft"
          label="التالي"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ modal */

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg";
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="modal"
        style={size === "lg" ? { maxWidth: 860 } : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-handle mobile-only" style={{ marginBottom: "var(--s-3)" }} />
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {subtitle && <div className="small muted mt-1">{subtitle}</div>}
          </div>
          <IconButton icon="close" label="إغلاق" onClick={onClose} />
        </div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; icon?: IconName; count?: number }>;
}) {
  return (
    <div className="scroll-x" style={{ paddingBottom: 4 }}>
      <div className="row gap-2" style={{ minWidth: "min-content" }}>
        {options.map((option) => (
          <Chip
            key={option.value}
            label={option.count === undefined ? option.label : `${option.label} · ${option.count}`}
            icon={option.icon}
            active={value === option.value}
            onClick={() => onChange(option.value)}
          />
        ))}
      </div>
    </div>
  );
}

export function Toolbar({ children }: { children: React.ReactNode }) {
  return (
    <div className="row-wrap gap-3" style={{ marginBottom: "var(--s-4)" }}>
      {children}
    </div>
  );
}

export function Tone({
  value,
  tone = "neon",
  children,
}: {
  value?: React.ReactNode;
  tone?: "neon" | "cyan" | "violet" | "amber" | "red" | "magenta";
  children?: React.ReactNode;
}) {
  return (
    <span className="row gap-2 nowrap" style={{ justifyContent: "inherit", color: `var(--${tone})`, fontWeight: 750 }}>
      {children}
      {value}
    </span>
  );
}
