// lib/api.ts — single API client for the whole app
// ─ talks to the backend ONLY through the local proxy (/api/*) → no CORS, no localhost from the browser
// ─ auto-retry on network hiccups, manual retry exposed to the UI
// ─ demo mode with sample data so the UI is fully explorable without a backend
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mockRequest } from "./mock";

export type ApiMode = "live" | "demo";

export class ApiError extends Error {
  status: number;
  code?: string;
  expired?: boolean;
  deactivated?: boolean;
  deleted?: boolean;
  payload?: unknown;

  constructor(message: string, status = 0, opts: Partial<ApiError> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    Object.assign(this, opts);
  }

  get isNetwork() {
    return this.code === "BACKEND_UNREACHABLE" || this.status === 0;
  }
  get isAuth() {
    return this.status === 401;
  }
  get isPlan() {
    return this.status === 403 && !!this.expired;
  }
  get isRateLimited() {
    return this.status === 429;
  }
}

/* ------------------------------------------------------------------ store */

const TOKEN_KEY = "matjari.token";
const ADMIN_TOKEN_KEY = "matjari.adminToken";
const MODE_KEY = "matjari.mode";

const hasWindow = () => typeof window !== "undefined";

export const authStore = {
  token(): string | null {
    return hasWindow() ? localStorage.getItem(TOKEN_KEY) : null;
  },
  setToken(token: string | null) {
    if (!hasWindow()) return;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  },
  adminToken(): string | null {
    return hasWindow() ? localStorage.getItem(ADMIN_TOKEN_KEY) : null;
  },
  setAdminToken(token: string | null) {
    if (!hasWindow()) return;
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else localStorage.removeItem(ADMIN_TOKEN_KEY);
  },
  mode(): ApiMode {
    if (!hasWindow()) return "live";
    return (localStorage.getItem(MODE_KEY) as ApiMode | null) ?? "live";
  },
  setMode(mode: ApiMode) {
    if (!hasWindow()) return;
    localStorage.setItem(MODE_KEY, mode);
  },
};

/* ---------------------------------------------------------------- request */

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  auth?: "user" | "admin" | "none";
  signal?: AbortSignal;
  /** internal: number of automatic retries left for network failures */
  _retries?: number;
}

function buildUrl(path: string, query?: RequestOptions["query"]) {
  const qs = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      qs.set(key, String(value));
    }
  }
  const suffix = qs.toString();
  return `/api${path}${suffix ? `?${suffix}` : ""}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Slow-connection tracker: components can subscribe via useSlowConnection().
// Incremented when a request takes > SLOW_THRESHOLD_MS; decremented when it completes.
let _slowRequests = 0;
const SLOW_THRESHOLD_MS = 3000;
const listeners = new Set<(n: number) => void>();
export function useSlowConnection() {
  if (typeof window === "undefined") return 0;
  return _slowRequests;
}
export function onSlowChange(fn: (n: number) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notifySlow() { listeners.forEach((l) => l(_slowRequests)); }

export async function request<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = "GET", query, body, auth = "user", signal } = opts;
  const retries = opts._retries ?? (method === "GET" ? 2 : 1);

  const run = async (): Promise<T> => {
    // ── demo mode ─────────────────────────────────────────────────────────
    // Compile-time gated: in production NEXT_PUBLIC_DEMO is not set, so this
    // branch is never entered. Developers can opt in with NEXT_PUBLIC_DEMO=true.
    const demoEnabled =
      typeof process !== "undefined" &&
      typeof process.env !== "undefined" &&
      process.env.NEXT_PUBLIC_DEMO === "true";
    if (demoEnabled && authStore.mode() === "demo") {
      await sleep(140 + Math.random() * 220); // feel like a real request
      const { status, body: payload } = await mockRequest({
        path,
        method,
        query: query ?? {},
        body,
        token: auth === "admin" ? authStore.adminToken() : authStore.token(),
      });
      return normalize<T>(payload, status);
    }

    // ── live mode (through the local proxy) ───────────────────────────────
    const startedAt = Date.now();
    let slowTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      _slowRequests++;
      notifySlow();
    }, SLOW_THRESHOLD_MS);
    let response: Response;
    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      const token = auth === "admin" ? authStore.adminToken() : authStore.token();
      if (token && auth !== "none") headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers["Content-Type"] = "application/json";

      response = await fetch(buildUrl(path, query), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        cache: "no-store",
      });
    } catch (err: any) {
      if (err?.name === "AbortError") throw err;
      if (retries > 0) {
        const backoff = 500 * Math.pow(2, 2 - retries); // 500ms → 1000ms
        await sleep(backoff);
        return request<T>(path, { ...opts, _retries: retries - 1 });
      }
      throw new ApiError(
        "تعذّر الاتصال بالخادم. جاري إعادة المحاولة… إن استمرت المشكلة تحقّق من الإنترنت ومن عنوان BACKEND_URL.",
        0,
        { code: "BACKEND_UNREACHABLE" }
      );
    }

    if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; }
    const elapsed = Date.now() - startedAt;
    if (elapsed >= SLOW_THRESHOLD_MS && _slowRequests > 0) {
      _slowRequests = Math.max(0, _slowRequests - 1);
      notifySlow();
    }
    const isJson = (response.headers.get("content-type") ?? "").includes("json");
    let payload: any = null;
    try {
      payload = isJson ? await response.json() : await response.text();
    } catch {
      payload = null;
    }

    if (response.status === 502 || response.status === 503 || response.status === 504) {
      const message = isJson && payload?.error ? payload.error : "الخادم غير متاح حالياً";
      if (retries > 0) {
        const backoff = 500 * Math.pow(2, 2 - retries); // 500ms → 1000ms
        await sleep(backoff);
        return request<T>(path, { ...opts, _retries: retries - 1 });
      }
      throw new ApiError(message, response.status, { code: "BACKEND_UNREACHABLE", payload });
    }

    return normalize<T>(payload, response.status);
  };

  return run();
}

function normalize<T>(payload: any, status: number): T {
  if (status >= 400 || (payload && typeof payload === "object" && payload.success === false)) {
    const message = payload?.error || payload?.message || `خطأ ${status}`;
    throw new ApiError(message, status, {
      code: payload?.code,
      expired: payload?.expired,
      deactivated: payload?.deactivated,
      deleted: payload?.deleted,
      payload,
    });
  }
  return payload as T;
}

/** Pull the first array we find under one of the known keys (backend uses different names). */
export function pickList<T = any>(payload: any, ...keys: string[]): T[] {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload as T[];
  const candidates = [...keys, "items", "data", "rows", "results"];
  for (const key of candidates) {
    const value = payload[key];
    if (Array.isArray(value)) return value as T[];
  }
  if (payload.data && typeof payload.data === "object") {
    for (const key of candidates) {
      const value = payload.data[key];
      if (Array.isArray(value)) return value as T[];
    }
  }
  return [];
}

export function pickTotal(payload: any, fallback: number): number {
  const raw = payload?.total ?? payload?.count ?? payload?.pagination?.total;
  const n = typeof raw === "string" ? parseInt(raw, 10) : raw;
  return Number.isFinite(n) ? Number(n) : fallback;
}

/* ------------------------------------------------------------------ hooks */

export interface ApiState<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  refreshing: boolean;
  reload: () => void;
}

/**
 * GET hook with loading / error / manual retry.
 * `path === null` disables the request (useful for permission gating).
 */
export function useApi<T = any>(
  path: string | null,
  opts: Omit<RequestOptions, "method" | "body"> & { deps?: unknown[]; enabled?: boolean } = {}
): ApiState<T> {
  const { deps = [], enabled = true, ...rest } = opts;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path && enabled);
  const [refreshing, setRefreshing] = useState(false);
  const first = useRef(true);
  const alive = useRef(true);

  const key = JSON.stringify({ path, query: rest.query ?? null });

  const load = useCallback(
    async (isRefresh: boolean) => {
      if (!path || !enabled) {
        setLoading(false);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await request<T>(path, rest as RequestOptions);
        if (!alive.current) return;
        setData(result);
        setError(null);
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        if (!alive.current) return;
        setError(err instanceof ApiError ? err : new ApiError(err?.message ?? "خطأ غير متوقع", 0));
      } finally {
        if (alive.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, enabled]
  );

  useEffect(() => {
    alive.current = true;
    if (!path || !enabled) {
      setLoading(false);
      return () => {
        alive.current = false;
      };
    }
    load(!first.current);
    first.current = false;
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, ...deps]);

  const reload = useCallback(() => {
    load(true);
  }, [load]);

  return { data, error, loading, refreshing, reload };
}

/** Imperative helper for actions (POST/PUT/DELETE) with busy + error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

export function useDebounced<T>(value: T, delay = 350): T {  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Human-readable message from anything that was thrown. */
export function apiError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "حدث خطأ غير متوقع";
}
