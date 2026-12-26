"use client";

import { useEffect, useState } from "react";
// v169 — the maintenance banner icon
import { Wrench as WrenchIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { canSeeView } from "@/lib/view-perms";
import { Topbar } from "@/components/ats/topbar";
import { Dashboard } from "@/components/ats/dashboard";
import { FunnelList } from "@/components/ats/funnel-list";
import { SubmittedList } from "@/components/ats/submitted-list";
import { OnboardingList } from "@/components/ats/onboarding-list";
import { PlacementList } from "@/components/ats/placement-list";
import { CandidatesList } from "@/components/ats/candidates-list";
import { CandidateDetail } from "@/components/ats/candidate-detail";
import { CandidateForm } from "@/components/ats/candidate-form";
import { JobsList } from "@/components/ats/jobs-list";
import { JobForm } from "@/components/ats/job-form";
import { Settings } from "@/components/ats/settings";
import { ContactTimerCard } from "@/components/ats/contact-timer-card";
import { CommsReminderBlock } from "@/components/ats/comms-reminder-block";
import { ManagerDashboard } from "@/components/ats/manager-dashboard";
import { MyTeam } from "@/components/ats/my-team";
import { AdminOverview, AdminClients } from "@/components/ats/admin-views";
// v87 — admin add-ons (ADDITIVE: the three v86 imports above stay as-is)
import { AdminReports, AdminDealSheets } from "@/components/ats/admin-views";
// v88 — the audit log page (ADDITIVE: everything above stays as-is)
import { AdminAudit } from "@/components/ats/admin-views";
// v91 — the restructured admin console: the org-wide PIPELINE page and the
// My-Team-style TEAM page join the console (ADDITIVE — everything above stays)
import { AdminPipeline, AdminTeam } from "@/components/ats/admin-views";
// v89 — the SUPER ADMIN platform console (ADDITIVE: everything above stays as-is)
import { SuperOverview, SuperOrgs, SuperAdmins, SuperAudit, SuperSettings } from "@/components/ats/super-admin-views";
// v94 — the platform Clients page: API / webhook integrations per client
import { SuperClients } from "@/components/ats/super-admin-views";
// v108 — the DIRECT organisation management page (Organizations → select → manage)
import { SuperOrgManage } from "@/components/ats/super-admin-views";
// v90 — billing pages (ADDITIVE: everything above stays as-is)
import { AdminBilling } from "@/components/ats/admin-views";
import { SuperBilling, SuperCrashes } from "@/components/ats/super-admin-views";
// ARYM Bench — the freelance recruiter network (spec v1): manager console +
// freelancer portal. ADDITIVE: every view above stays exactly as it was.
import { NetworkPage } from "@/components/ats/network";
// Bench v2 — the freelancer's three-tab portal (Dashboard earnings board /
// Jobs feed with weekly pay + client notes / Submissions) and the freelancer
// directory list (PR #2's external-recruiter bench pool). ADDITIVE.
import { FreelancerDashboard, FreelancerJobs, FreelancerSubmissions } from "@/components/ats/freelancer-views";
// v181 — the freelancer's own Settings (profile photo + payout details).
import { FreelancerSettings } from "@/components/ats/freelancer-settings";
import { FreelancersList } from "@/components/ats/freelancers-list";
// Bench v2 — the bench inbox card: the admin dashboard carries it UNDER the
// original AdminOverview (v181 — the full admin dashboard is restored; the
// inbox is an additive card, not a replacement landing).
import { BenchInboxCard } from "@/components/ats/bench-inbox";

export function AppShell() {
  // v164 — GLOBAL CRASH CAPTURE ("kitne baar crash hua"): every runtime
  // crash — window error or unhandled rejection — reports fire-and-forget
  // to the platform's append-only crash ledger (superApi.crash). Reporting
  // itself can never throw, and never blocks the UI.
  useEffect(() => {
    const report = (message: string, source: "window_error" | "unhandled_rejection") => {
      try {
        // v170 — tag the crash with WHERE it happened (the app view)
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
  // v91 — hooks BEFORE the early return: calling useAppStore below the
  // `if (!user)` guard violated the rules of hooks (conditional hook order
  // on logout). Same store slice, just hoisted above the guard.
  const superOrg = useAppStore((s) => s.superOrg);
  const navigate = useAppStore((s) => s.navigate);

  // v135 — REAL permission enforcement (the other half of the top-bar nav
  // filter): a non-admin whose CURRENT view lost its permission (tab hidden
  // while standing on it, or a stale state) is bounced to the dashboard —
  // a hidden tab can never render. The main admin and the super admin are
  // never bounced — their console is always complete.
  useEffect(() => {
    if (!user) return;
    // Bench v2 — the freelancer's own tabs; anything else snaps back
    if (user.role === "freelancer") {
      if (view !== "dashboard" && view !== "jobs" && view !== "submissions" && view !== "freelancer-settings") navigate("dashboard");
      return;
    }
    // ARYM Bench — the Network console is MANAGEMENT-only ("Manager or admin
    // only" on the backend): a recruiter/employee landing on the stale view
    // bounces home instead of staring at the 403 error row.
    if (
      view === "network" &&
      !(user.role === "admin" || user.role === "manager" || user.role === "superadmin" || user.is_secondary_admin === true)
    ) {
      navigate("dashboard");
      return;
    }
    if (user.role === "admin" || user.role === "superadmin") return;
    // v137 — the super-admin PLATFORM views are never for org users: a stale
    // one left in the store by the previous session bounces home.
    if (view.startsWith("super-")) {
      navigate("dashboard");
      return;
    }
    // v138 — the admin- views are now PERMISSION-AWARE instead of hard-bounced:
    // a GRANTED console tab (admin-clients with view_clients…) renders for the
    // employee, everything else (incl. the admin_console pages the map always
    // denies) bounces home — the stale-admin-view blank stays fixed.
    if (!canSeeView(view, user.permissions)) navigate("dashboard");
  }, [view, user, navigate]);

  if (!user) return null;

  // v86 — the admin console: admin lands on Overview instead of the recruiter/manager dashboards
  const isAdmin = user.role === "admin";
  // v139 — the SECONDARY ADMIN: their Dashboard tab is the ADMIN's own
  // overview ("dashboard admin wala") — the same AdminOverview page, fed by
  // the same org-wide endpoints (requireAdmin now answers for them)
  const isSecondaryAdmin = user.is_secondary_admin === true;
  // v49 — the manager gets their OWN dashboard + My Team; everything else
  // (jobs, candidates, candidate detail, add candidate) is SHARED with the
  // recruiter — exactly the same views, no extra changes.
  const isManager = user.role === "manager";
  // v139 — the EMPLOYEE sees the MANAGER's dashboard ("employee me usko
  // dashboard manager ka dikhega") — the same team dashboard the manager
  // opens, no manager-file edits, pure routing.
  const isEmployee = user.role === "employee";
  // v89 — the super admin: platform console by default, an org's admin console
  // while "switched into" an organization (org mode). ADDITIVE.
  const isSuper = user.role === "superadmin";
  // ARYM Bench — the restricted freelancer portal
  const isFreelancer = user.role === "freelancer";
  const inOrgMode = isSuper && !!superOrg;
  // v138 — may a NON-admin render this admin-console view? The granted tabs
  // (per-person Permissions dialog) render the same admin page the admin
  // sees; the super admin in org mode keeps its existing access; the
  // platform-mode super and the unmapped console pages stay closed.
  const consoleTabAllowed = (v: string) =>
    isAdmin || inOrgMode || (user.role !== "superadmin" && canSeeView(v, user.permissions));

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background">
      <Topbar />
      <main className="flex-1 overflow-hidden">
        {/* Plain overflow container — Radix ScrollArea's display:table wrapper
            expands to un-shrinkable wide content (the jobs table), which broke
            mobile layout and clipped the table's own horizontal scrollbar. */}
        <div className="h-full overflow-y-scroll scrollbar-premium">
          {/* Full-width layout with ~5% side margins — table/data fills the screen
              when zooming out instead of shrinking inside a max-width shell. */}
          <div className="mx-auto w-full max-w-none px-[5%] py-4 md:py-6">
            {/* v169 — the maintenance banner: every org console shows it while the
            owner has maintenance ON (the super platform console doesn't) */}
        {(!isSuper || inOrgMode) && <MaintenanceBanner />}
        <div key={view} className="animate-rise">
              {view === "dashboard" &&
                (isFreelancer ? (
                  // Bench v2 — the freelancer's earnings board (no recruiter funnel)
                  <FreelancerDashboard />
                ) : isSuper ? (
                  // v89 — super admin: org's admin console in org mode, platform overview otherwise
                  inOrgMode ? <AdminOverview /> : <SuperOverview />
                ) : isAdmin ? (
                  // v181 — the ORIGINAL admin dashboard is back (owner: "admin ka
                  // dashboard kaha gyab hogya"): the full overview below, and the
                  // bench inbox rides UNDER it as an additive card.
                  <>
                    <AdminOverview />
                    <div className="mt-6"><BenchInboxCard /></div>
                  </>
                ) : isSecondaryAdmin ? (
                  // v139 — the secondary admin's Dashboard tab stays the
                  // original admin overview page
                  <AdminOverview />
                ) : isManager || isEmployee ? (
                  // v49 — the manager's team dashboard · v139 — the employee
                  // sees the manager's dashboard too ("dashboard manager ka")
                  <ManagerDashboard />
                ) : (
                  <Dashboard />
                ))}
              {/* Bench v2 — the freelancer's restricted rows: their own stage view
                  and the shared-jobs feed. Rendered BEFORE the agency pages so a
                  stale store view can never flash agency data. */}
              {isFreelancer && view === "submissions" && <FreelancerSubmissions />}
              {isFreelancer && view === "jobs" && <FreelancerJobs />}
              {isFreelancer && view === "freelancer-settings" && <FreelancerSettings />}
              {/* ARYM Bench — the manager/admin console (invite freelancers, share
                  jobs to the network, review bench submissions with the split). */}
              {!isFreelancer && view === "network" && <NetworkPage />}
              {/* Freelancer directory (PR #2) — the external-recruiter bench pool */}
              {view === "freelancers" && <FreelancersList />}
              {/* v51 — the manager opens the SAME stage pages as the recruiter
                  (same filters, same candidate lists) — team-scoped via teamMode */}
              {isManager && view === "funnel" && <FunnelList teamMode />}
              {/* v71 — TWO different pages: the dashboard's Submitted card opens the
                  team stage page (back link, no subtitle, Dashboard highlighted);
                  the top-bar "Submission" item opens the Submissions page (subtitle,
                  no back link, Submission highlighted) */}
              {isManager && view === "submitted" && <SubmittedList teamMode />}
              {isManager && view === "submissions" && <SubmittedList teamMode submissionPage />}
              {/* v137 — the EMPLOYEE's top-bar Submission tab (permission-gated:
                  view_funnel) opens the SAME page without teamMode — their own
                  submissions list, manager scope nahi */}
              {!isManager && !isFreelancer && view === "submissions" && <SubmittedList submissionPage />}
              {isManager && view === "onboarding" && <OnboardingList teamMode />}
              {isManager && view === "placement" && <PlacementList teamMode />}
              {!isManager && view === "funnel" && <FunnelList />}
              {!isManager && view === "submitted" && <SubmittedList />}
              {!isManager && view === "onboarding" && <OnboardingList />}
              {!isManager && view === "placement" && <PlacementList />}
              {/* v49 — candidates SAME as recruiter for every role */}
              {view === "candidates" && <CandidatesList />}
              {view === "candidate-detail" && <CandidateDetail />}
              {view === "candidate-add" && <CandidateForm />}
              {!isFreelancer && view === "jobs" && <JobsList />}
              {/* v98 — the standalone job-detail page is GONE for every role:
                  job rows expand in place, Edit opens the pre-filled job form
                  and every exit returns to the Jobs list. */}
              {view === "job-create" && <JobForm />}
              {/* v49 — Edit opens the Add-Job page pre-filled */}
              {view === "job-edit" && <JobForm />}
              {view === "settings" && <Settings />}
              {isManager && view === "my-team" && <MyTeam />}
              {/* v137 — the EMPLOYEE's top-bar My Team tab (permission-gated:
                  view_team) renders the same team page — tab permission se
                  aati h, role se nahi */}
              {!isManager && view === "my-team" && <MyTeam />}
              {/* v86 — admin console views */}
              {consoleTabAllowed("admin-clients") && view === "admin-clients" && <AdminClients />}
              {/* v91 — the restructured admin console: the org-wide Pipeline
                  page (every active submission, stage by stage) + the Team page
                  (My-Team-style directory with add member / activate). ADDITIVE.
                  v138 — each console tab also renders for a non-admin GRANTED
                  it (permission-aware — see consoleTabAllowed). */}
              {consoleTabAllowed("admin-pipeline") && view === "admin-pipeline" && <AdminPipeline />}
              {consoleTabAllowed("admin-team") && view === "admin-team" && <AdminTeam />}
              {/* v87 — admin add-on views (ADDITIVE — nothing above changed).
                  v138 — Reports and Deal Sheets also open for a granted tab. */}
              {consoleTabAllowed("admin-reports") && view === "admin-reports" && <AdminReports />}
              {consoleTabAllowed("admin-dealsheets") && view === "admin-dealsheets" && <AdminDealSheets />}
              {/* v88 — the audit log · v162 — the admin nav's last tab ("audit log nav me
                  daalo") + the dashboard's closing card links here. Main admin only. */}
              {isAdmin && view === "admin-audit" && <AdminAudit />}
              {/* v89 — the super admin platform console (ADDITIVE — nothing above changed).
                  In org mode the super admin uses the ADMIN views above instead. */}
              {isSuper && !inOrgMode && view === "super-orgs" && <SuperOrgs />}
              {/* v170 — platform crashes, organisation ke hisab se (integrations page hat gaya) */}
              {isSuper && !inOrgMode && view === "super-crashes" && <SuperCrashes />}
              {/* v108 — selecting an organization lands HERE: its management page
                  (Overview / Clients & integrations / Admin users / Import
                  history & health) — no console hop. */}
              {isSuper && !inOrgMode && view === "super-org" && <SuperOrgManage />}
              {isSuper && !inOrgMode && view === "super-audit" && <SuperAudit />}
              {/* v90 — billing (ADDITIVE): the org admin console page. In org mode
                  the super admin uses the admin views, so billing works for both. */}
              {consoleTabAllowed("admin-billing") && view === "admin-billing" && <AdminBilling />}
              {isSuper && !inOrgMode && view === "super-billing" && <SuperBilling />}
            </div>
          </div>
        </div>
      </main>
      {/* Global 1-minute "Adding to your funnel" timer — survives navigation */}
      <ContactTimerCard />
      {/* Persistent "Add note for {name}" reminder block (stage pages) — survives navigation */}
      <CommsReminderBlock />
    </div>
  );
}

/** v169 — the org-side maintenance banner: polls /admin/platform-status and
 *  shows the owner's maintenance notice while it's ON ("agr maintenance hogi
 *  toh krenge" — done). */
function MaintenanceBanner() {
  const [state, setState] = useState<{ maintenance: boolean; message: string } | null>(null);

  useEffect(() => {
    const load = () =>
      apiFetch<{ maintenance: boolean; message: string }>("/api/v1/admin/platform-status")
        .then(setState)
        .catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  if (!state?.maintenance) return null;
  return (
    <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
      <WrenchIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="text-[13px] font-medium">
        {state.message || "Scheduled maintenance — ARYM platform updates are in progress. Your data is safe; some features may be briefly unavailable."}
      </p>
    </div>
  );
}
