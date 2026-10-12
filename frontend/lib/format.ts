// lib/format.ts — Tunisian formatting helpers (TND, dates, Arabic numerals)

const TND = new Intl.NumberFormat("fr-TN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

export function money(value: number | string | null | undefined, withCurrency = true): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (n === null || n === undefined || Number.isNaN(n)) return withCurrency ? "0 TND" : "0";
  const formatted = TND.format(n);
  return withCurrency ? `${formatted} TND` : formatted;
}

export function num(value: number | string | null | undefined, digits = 0): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (n === null || n === undefined || Number.isNaN(n)) return "0";
  return new Intl.NumberFormat("fr-TN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function percent(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return "0%";
  return `${value.toFixed(digits)}%`;
}

export function compact(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return TND.format(value);
}

export function dateShort(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-TN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

export function dateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-TN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function timeOnly(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-TN", { hour: "2-digit", minute: "2-digit" }).format(d);
}

export function dayName(value: string | Date): string {
  const d = new Date(value);
  return new Intl.DateTimeFormat("ar-TN", { weekday: "short" }).format(d);
}

export function relative(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value).getTime();
  if (Number.isNaN(d)) return "—";
  const diff = Date.now() - d;
  const mins = Math.round(diff / 60000);
  if (Math.abs(mins) < 1) return "الآن";
  if (Math.abs(mins) < 60) return mins > 0 ? `قبل ${mins} د` : `خلال ${-mins} د`;
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 24) return hours > 0 ? `قبل ${hours} س` : `خلال ${-hours} س`;
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return days > 0 ? `قبل ${days} ي` : `خلال ${-days} ي`;
  return dateShort(value);
}

export function daysUntil(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  const d = new Date(value).getTime();
  if (Number.isNaN(d)) return null;
  return Math.ceil((d - Date.now()) / 86400000);
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function initials(name?: string | null): string {
  if (!name) return "؟";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("");
}

export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    pending: "قيد الانتظار",
    confirmed: "مؤكد",
    preparing: "قيد التحضير",
    ready: "جاهز",
    delivered: "تم التسليم",
    cancelled: "ملغى",
    active: "نشط",
    paid: "مدفوع",
    overdue: "متأخر",
    waiting: "معلّق",
    empty: "فارغ",
    returned: "مرتجع",
  };
  return map[status] ?? status;
}

export function statusTone(status: string): string {
  const map: Record<string, string> = {
    pending: "warning",
    confirmed: "info",
    preparing: "info",
    ready: "blue",
    delivered: "success",
    paid: "success",
    active: "info",
    overdue: "danger",
    cancelled: "danger",
  };
  return map[status] ?? "";
}

export function planLabel(plan?: string | null): string {
  const map: Record<string, string> = {
    trial: "تجريبي",
    basic: "أساسي",
    medium: "متوسط",
    premium: "بريميوم",
    pro: "احترافي",
    enterprise: "مؤسسات",
    none: "بدون",
  };
  return map[(plan ?? "").toLowerCase()] ?? plan ?? "—";
}

export function normalizePhone(input: string): string {
  let v = input.replace(/[^\d+]/g, "");
  if (v.startsWith("216")) v = `+${v}`;
  else if (v.startsWith("00216")) v = `+${v.slice(2)}`;
  else if (!v.startsWith("+")) v = `+216${v}`;
  return v;
}

export function isValidTunisianPhone(input: string): boolean {
  return /^\+216\d{8}$/.test(input);
}
