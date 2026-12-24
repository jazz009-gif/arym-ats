"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import {
  apiFetch,
  getStoredToken,
  getStoredRefreshToken,
  getStoredUser,
  setAuth,
  clearAuth,
  type AuthUser,
} from "@/lib/api-client";
import { mockApi, IS_MOCK } from "@/lib/mock-db";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const token = getStoredToken();
    const storedUser = getStoredUser();
    if (token && storedUser) {
      if (IS_MOCK) {
        // Sandbox: use mock adapter
        Promise.resolve().then(() => {
          if (cancelled) return;
          try {
            let u: ReturnType<typeof mockApi.auth.me>;
            try {
              u = mockApi.auth.me();
            } catch {
              // Fresh tab — the mock store is empty. Restore the session from the
              // stored refresh token (same behaviour as the production refresh flow),
              // then re-validate. This is what makes /candidate/:id new-tab profiles work.
              const rt = getStoredRefreshToken();
              if (rt) mockApi.auth.refresh(rt);
              u = mockApi.auth.me();
            }
            const authUser: AuthUser = {
              id: u.id, email: u.email, first_name: u.first_name, last_name: u.last_name,
              role: u.role, organization_id: u.organization_id, organization_name: u.organization_name, is_active: u.is_active,
              // v135 — the effective permission map rides along (nav gating)
              permissions: u.permissions,
              // v139 — the secondary-admin flag rides along (admin row + admin overview)
              is_secondary_admin: (u as { is_secondary_admin?: boolean }).is_secondary_admin,
            };
            setUser(authUser);
            setLoading(false);
          } catch {
            clearAuth();
            setUser(null);
            setLoading(false);
          }
        });
      } else {
        // Production: call FastAPI
        apiFetch<AuthUser>("/api/v1/auth/me")
          .then((u) => {
            if (cancelled) return;
            const authUser: AuthUser = {
              id: (u as any).id, email: (u as any).email, first_name: (u as any).first_name,
              last_name: (u as any).last_name, role: (u as any).role,
              organization_id: (u as any).organization_id, organization_name: (u as any).organization_name,
              is_active: (u as any).is_active,
              permissions: (u as any).permissions,
              // v139 — the secondary-admin flag rides along (admin row + admin overview)
              is_secondary_admin: (u as any).is_secondary_admin,
            };
            setUser(authUser);
            setLoading(false);
          })
          .catch(() => { if (cancelled) return; clearAuth(); setUser(null); setLoading(false); });
      }
    } else {
      Promise.resolve().then(() => { if (!cancelled) setLoading(false); });
    }
    return () => { cancelled = true; };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    if (IS_MOCK) {
      // Sandbox: use mock adapter — v133: the mock throws {status, detail}
      // objects (deactivated / revoked accounts now too); map the detail
      // onto a real Error so the login form can show WHY it failed.
      const data = (() => {
        try {
          return mockApi.auth.login(email, password);
        } catch (e) {
          throw new Error((e as { detail?: string })?.detail || "Login failed");
        }
      })();
      const authUser: AuthUser = {
        id: data.user.id, email: data.user.email, first_name: data.user.first_name,
        last_name: data.user.last_name, role: data.user.role,
        organization_id: data.user.organization_id, organization_name: data.user.organization_name,
        is_active: data.user.is_active,
        // v135 — the effective permission map rides along (nav gating)
        permissions: data.user.permissions,
        // v139 — the secondary-admin flag rides along (admin row + admin overview)
        is_secondary_admin: (data.user as { is_secondary_admin?: boolean }).is_secondary_admin,
      };
      setAuth(data.access_token, data.refresh_token, authUser);
      setUser(authUser);
    } else {
      // Production: call FastAPI
      const { API_BASE } = await import("@/lib/mock-db");
      const resp = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({} as { detail?: string }));
        // A 5xx answer without a detail from the API means the web server could
        // not reach the backend (it is not running). Say that — the same way
        // api-client does — instead of a bare "Login failed".
        const detail =
          body.detail ||
          (resp.status >= 500
            ? `The API server did not answer (HTTP ${resp.status}).` +
              (process.env.NODE_ENV === "development" ? " Start the app with: npm run dev" : "")
            : "Login failed");
        throw new Error(detail);
      }
      const data = await resp.json();
      const authUser: AuthUser = {
        id: data.user.id, email: data.user.email, first_name: data.user.first_name,
        last_name: data.user.last_name, role: data.user.role,
        organization_id: data.user.organization_id, organization_name: data.user.organization_name,
        is_active: data.user.is_active,
        permissions: (data.user as { permissions?: Record<string, boolean> }).permissions,
        // v139 — the secondary-admin flag rides along (admin row + admin overview)
        is_secondary_admin: (data.user as { is_secondary_admin?: boolean }).is_secondary_admin,
      };
      setAuth(data.access_token, data.refresh_token, authUser);
      setUser(authUser);
    }
  }, []);

  const logout = useCallback(() => {
    clearAuth();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
