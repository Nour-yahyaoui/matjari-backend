// components/providers.tsx — theme, i18n, session, toasts, confirm dialog
"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { I18nProvider } from "@/lib/i18n";
import { ApiError, authStore, request, type ApiMode } from "@/lib/api";
import type { Permissions, SessionUser, UserType } from "@/lib/types";
import { Icon, type IconName } from "./icons";
import { Button, Modal } from "./ui";

/* ------------------------------------------------------------------ theme */

type ThemeChoice = "system" | "dark" | "light";
const THEME_KEY = "matjari.theme";

interface ThemeValue {
  choice: ThemeChoice;
  resolved: "dark" | "light";
  setChoice: (choice: ThemeChoice) => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>("dark");
  const [resolved, setResolved] = useState<"dark" | "light">("dark");

  const apply = useCallback((value: ThemeChoice) => {
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = value === "system" ? (systemDark ? "dark" : "light") : value;
    document.documentElement.setAttribute("data-theme", next);
    setResolved(next);
  }, []);

  useEffect(() => {
    const stored = (localStorage.getItem(THEME_KEY) as ThemeChoice | null) ?? "dark";
    setChoiceState(stored);
    apply(stored);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      if ((localStorage.getItem(THEME_KEY) as ThemeChoice | null) === "system") apply("system");
    };
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [apply]);

  const setChoice = useCallback(
    (value: ThemeChoice) => {
      setChoiceState(value);
      localStorage.setItem(THEME_KEY, value);
      apply(value);
    },
    [apply]
  );

  const toggle = useCallback(() => {
    setChoice(resolved === "dark" ? "light" : "dark");
  }, [resolved, setChoice]);

  const value = useMemo(() => ({ choice, resolved, setChoice, toggle }), [choice, resolved, setChoice, toggle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme outside provider");
  return ctx;
}

/* ------------------------------------------------------------------ toast */

interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  message: string;
  hint?: string;
}

interface ToastValue {
  push: (kind: Toast["kind"], message: string, hint?: string) => void;
  success: (message: string, hint?: string) => void;
  error: (message: string, hint?: string) => void;
  info: (message: string, hint?: string) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((kind: Toast["kind"], message: string, hint?: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, kind, message, hint }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4200);
  }, []);

  const value = useMemo<ToastValue>(
    () => ({
      push,
      success: (message, hint) => push("success", message, hint),
      error: (message, hint) => push("error", message, hint),
      info: (message, hint) => push("info", message, hint),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((toast) => {
          const icon: IconName = toast.kind === "success" ? "check" : toast.kind === "error" ? "alert" : "info";
          const color = toast.kind === "success" ? "var(--neon)" : toast.kind === "error" ? "var(--red)" : "var(--cyan)";
          return (
            <div className="toast" data-kind={toast.kind} key={toast.id}>
              <span className="toast-ico" style={{ color }}>
                <Icon name={icon} size={20} />
              </span>
              <div className="flex-1">
                <div>{toast.message}</div>
                {toast.hint && <div className="tiny muted mt-1">{toast.hint}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast outside provider");
  return ctx;
}

/* ---------------------------------------------------------------- confirm */

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
}

interface ConfirmValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmValue | null>(null);

function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (value: boolean) => void }) | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setState({ ...options, resolve });
      }),
    []
  );

  const close = (result: boolean) => {
    state?.resolve(result);
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={state?.title ?? ""}
        subtitle={state?.message}
        footer={
          <>
            <Button variant="ghost" onClick={() => close(false)}>
              إلغاء
            </Button>
            <Button variant={state?.danger ? "danger" : "primary"} onClick={() => close(true)}>
              {state?.confirmLabel ?? "تأكيد"}
            </Button>
          </>
        }
      >
        <p className="muted small">لا يمكن التراجع عن هذا الإجراء.</p>
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm outside provider");
  return ctx.confirm;
}

/* ---------------------------------------------------------------- session */

interface SessionValue {
  ready: boolean;
  token: string | null;
  user: SessionUser | null;
  storeId: string | null;
  planType: string | null;
  expiresAt: string | null;
  setExpiresAt: (value: string | null) => void;
  permissions: Permissions | null;
  mode: ApiMode;
  setMode: (mode: ApiMode) => void;
  login: (payload: { token: string; user: SessionUser; storeId?: string | null; planType?: string | null }) => void;
  logout: () => void;
  setPermissions: (permissions: Permissions | null) => void;
  refreshSession: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

/** decode the JWT payload (no verification — the backend is the source of truth) */
function decodeToken(token: string): Record<string, any> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(decodeURIComponent(escape(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")))));
    return payload;
  } catch {
    return null;
  }
}

function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [mode, setModeState] = useState<ApiMode>("live");

  // hydrate from localStorage + JWT
  useEffect(() => {
    const storedToken = authStore.token();
    const storedMode = authStore.mode();
    setModeState(storedMode);
    if (storedToken) {
      const payload = decodeToken(storedToken) ?? {};
      setToken(storedToken);
      setUser({
        id: payload.userId ?? payload.id ?? "me",
        userType: (payload.userType as UserType) ?? (payload.role === "admin" ? "manager" : "manager"),
        fullName: payload.fullName ?? payload.full_name ?? payload.storeName ?? "مستخدم",
        phone: payload.phone,
        email: payload.email,
        storeName: payload.storeName,
      });
    }
    setReady(true);
  }, []);

  const login = useCallback(
    (payload: { token: string; user: SessionUser; storeId?: string | null; planType?: string | null }) => {
      authStore.setToken(payload.token);
      setToken(payload.token);
      const decoded = decodeToken(payload.token) ?? {};
      const normalized: SessionUser = {
        ...payload.user,
        fullName: payload.user.fullName ?? (payload.user as any).full_name ?? (payload.user as any).name ?? "مستخدم",
        userType: (payload.user.userType as UserType) ?? (decoded.userType as UserType) ?? "manager",
      };
      // remember the profile so it survives a reload (JWT only carries ids)
      try {
        localStorage.setItem("matjari.user", JSON.stringify(normalized));
      } catch {}
      setUser(normalized);
      setPermissions(null);
    },
    []
  );

  // restore the stored profile
  useEffect(() => {
    if (!ready || user) return;
    try {
      const raw = localStorage.getItem("matjari.user");
      if (raw) setUser(JSON.parse(raw) as SessionUser);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  const logout = useCallback(() => {
    authStore.setToken(null);
    authStore.setAdminToken(null);
    try {
      localStorage.removeItem("matjari.user");
    } catch {}
    setToken(null);
    setUser(null);
    setPermissions(null);
  }, []);

  const setMode = useCallback((next: ApiMode) => {
    authStore.setMode(next);
    setModeState(next);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      await request("/auth/validate-session");
    } catch (error) {
      if (error instanceof ApiError && (error.isAuth || error.deactivated || error.deleted)) {
        logout();
      }
      throw error;
    }
  }, [logout]);

  const value = useMemo<SessionValue>(() => {
    const decoded = token ? decodeToken(token) : null;
    return {
      ready,
      token,
      user,
      storeId: decoded?.storeId ?? null,
      planType: decoded?.planType ?? user?.planType ?? null,
      expiresAt,
      setExpiresAt,
      permissions,
      mode,
      setMode,
      login,
      logout,
      setPermissions,
      refreshSession,
    };
  }, [ready, token, user, permissions, expiresAt, mode, setMode, login, logout, refreshSession]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession outside provider");
  return ctx;
}

/* ------------------------------------------------------------------- root */

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <SessionProvider>
          <ToastProvider>
            <ConfirmProvider>{children}</ConfirmProvider>
          </ToastProvider>
        </SessionProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
