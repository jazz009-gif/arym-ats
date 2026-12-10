"use client";

import { useEffect } from "react";
import { Wrench as WrenchIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { canSeeView } from "@/lib/view-perms";
import { Topbar } from "@/components/ats/topbar";
import { Dashboard } from "@/components/ats/dashboard";
import { ManagerDashboard } from "@/components/ats/manager-dashboard";
// ARYM Bench — the freelance recruiter network (manager console + the
// freelancer's restricted portal). The star of the preview.
import { NetworkPage } from "@/components/ats/network";
// Bench v2 — the freelancer's three-tab portal (Dashboard earnings board /
// Jobs feed with weekly pay + client notes / Submissions) and the poster's
// bench inbox (admin overview).
import { FreelancerDashboard, FreelancerJobs, FreelancerSubmissions } from "@/components/ats/freelancer-views";
import { AdminOverview } from "@/components/ats/bench-inbox";
import { Skeleton } from "@/components/ui/skeleton";

/** PREVIEW build — the recruiter/manager core (dashboard + bench) runs REAL
 *  against the FastAPI backend; views whose components are not bundled in the
 *  preview (funnel/stage lists, admin & super consoles, settings, candidate
 *  detail) render the PreviewPlaceholder. */

function PreviewPlaceholder({ view }: { view: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center mt-10">
      <p className="text-sm font-semibold text-slate-700">{view}</p>
      <p className="mt-2 text-xs text-muted-foreground">
        This page is not bundled in the preview build. Login, Dashboard, and the
        ARYM Bench (manager console + freelancer portal) are fully live against
        the real backend.
      </p>
    </div>
  );
}

export function AppShell() {
  useEffect(() => {
    const report = (message: string, source: "window_error" | "unhandled_rejection") => {
      try {
        void apiFetch("/api/v1/super/crash", { method: "POST", body: JSON.stringify({ message, source, page: useAppStore.getState().view || "unknown" }) }).catch(() => {});
      } catch { /* never let reporting crash the app */ }
    };
    const onError = (e: ErrorEvent) => report(e.message || "Window error", "window_error");
    const onRejection = (e: PromiseRejectionEvent) =>
      report(String((e.reason as any)?.message || e.reason || "Unhandled rejection"), "unhandled_rejection");
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const { user } = useAuth();
  const { view } = useAppStore();
  const superOrg = useAppStore((s) => s.superOrg);
  const navigate = useAppStore((s) => s.navigate);

  useEffect(() => {
    if (!user) return;
    if (user.role === "freelancer") {
      // Bench v2 — the freelancer's three tabs; anything else snaps back
      if (view !== "dashboard" && view !== "jobs" && view !== "submissions") navigate("dashboard");
      return;
    }
    if (user.role === "admin" || user.role === "superadmin") return;
    if (view.startsWith("super-")) {
      navigate("dashboard");
      return;
    }
    if (!canSeeView(view, user.permissions)) navigate("dashboard");
  }, [view, user, navigate]);

  if (!user) return null;

  const isAdmin = user.role === "admin";
  const isSecondaryAdmin = user.is_secondary_admin === true;
  const isManager = user.role === "manager";
  const isEmployee = user.role === "employee";
  const isSuper = user.role === "superadmin";
  const isFreelancer = user.role === "freelancer";
  const inOrgMode = isSuper && !!superOrg;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background">
      <Topbar />
      <main className="flex-1 overflow-hidden">
        <div className="h-full overflow-y-scroll scrollbar-premium">
          <div className="mx-auto w-full max-w-none px-[5%] py-4 md:py-6">
            {(!isSuper || inOrgMode) && <MaintenanceBanner />}
            <div key={view} className="animate-rise">
              {view === "dashboard" &&
                (isFreelancer ? (
                  <FreelancerDashboard />
                ) : isSuper ? (
                  inOrgMode ? <AdminOverview /> : <PreviewPlaceholder view="Super admin overview" />
                ) : isAdmin || isSecondaryAdmin ? (
                  <AdminOverview />
                ) : isManager || isEmployee ? (
                  <ManagerDashboard />
                ) : (
                  <Dashboard />
                ))}
              {view === "network" && !isFreelancer && <NetworkPage />}
              {view === "jobs" && isFreelancer && <FreelancerJobs />}
              {view === "submissions" && isFreelancer && <FreelancerSubmissions />}
              {view !== "dashboard" && view !== "network" &&
                !(isFreelancer && (view === "jobs" || view === "submissions")) && (
                  <PreviewPlaceholder view={view} />
                )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function MaintenanceBanner() {
  useEffect(() => {
    const load = () =>
      apiFetch<{ maintenance: boolean; message: string }>("/api/v1/admin/platform-status")
        .catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="mb-4 hidden items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
      <WrenchIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="text-[13px] font-medium">Scheduled maintenance</p>
    </div>
  );
}

// Skeleton kept referenced to preserve the ui import used by previews
void Skeleton;
