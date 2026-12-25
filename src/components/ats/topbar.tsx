"use client";

import { useAuth } from "@/lib/auth-context";
import { useAppStore, type ViewType } from "@/lib/app-store";
import { canSeeView } from "@/lib/view-perms";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Bell,
  Settings,
  Stethoscope,
  Power,
  Send,
  FileText,
  UserPlus,
  ArrowRight,
  CalendarClock,
  Undo2,
  Monitor,
  ChevronLeft,
  ChevronRight,
  Inbox,
  ListTodo,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useEffect, useState, useCallback, useRef } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { apiFetch, type Activity } from "@/lib/api-client";
import { formatDistanceToNow } from "date-fns";
import { LayoutDashboard, Users, Briefcase, Building2, ShieldCheck, BarChart3, Network, FileSpreadsheet, KeyRound, History, CreditCard, Filter, Bug } from "lucide-react";
import { UsersRound, UserCog, ArrowLeft, HelpCircle, DollarSign, Check, Percent } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

// v48 — role-aware nav: the manager sees Dashboard → Jobs → Candidates → My Team
// v139 — ONE TAB UNIVERSE FOR EVERY STAFF ROLE: the employee, the manager and
// the recruiter all ride this same 10-tab pool ("sab me secondary admin ho
// manager ho recruiter ho — har ek ko permission tab ki h"). The tabs each
// person actually sees are filtered by canSeeView with THEIR permission map,
// so defaults stay the role matrices' job: the manager's row is still
// [Dashboard · Submission · Jobs · Candidates · My Team], the recruiter's row
// is [Dashboard · Submission · Candidates · Jobs] (view_funnel is granted →
// the Submission tab shows; one switch in their dialog removes it), and the
// employee's row adds Reports / Deal Sheets (their v135 workspace grants).
// v180 FIX — the Freelancers directory tab is NO LONGER part of the staff
// pool: it made the bench pool visible to every recruiter/employee and each
// open hit a bench endpoint the staff role can't use. The directory is a
// MANAGER/ADMIN surface — it is appended to their rows below.
const NAV_ITEMS_STAFF: { view: ViewType; label: string; icon: React.ElementType }[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { view: "submissions", label: "Submission", icon: Send },
  { view: "jobs", label: "Jobs", icon: Briefcase },
  { view: "candidates", label: "Candidates", icon: Users },
  { view: "my-team", label: "My Team", icon: UsersRound },
  { view: "admin-pipeline", label: "Pipeline", icon: Filter },
  { view: "admin-clients", label: "Clients", icon: Building2 },
  { view: "admin-team", label: "Team", icon: UsersRound },
  // v145 — same order as the admin row (Team → Deal Sheets → Reports). Only
  // roles GRANTED these tabs ever see the tail — the manager's five-tab row is untouched.
  { view: "admin-dealsheets", label: "Deal Sheets", icon: FileSpreadsheet },
  { view: "admin-reports", label: "Reports", icon: BarChart3 },
];

// v91 — the admin console nav restructured to EXACTLY the console sections the
// app is built around — the SAME shell the recruiter and the manager get:
// Dashboard / Jobs / Pipeline / Clients / Team / Reports / Deal Sheets /
// Settings. The old Overview / Users / VMS / Permissions / Audit
// views still render (Users lives on as the Team page; VMS / Permissions /
// Audit Log are reachable from Settings) — ADDITIVE, nothing removed.
// v139 — the SECONDARY ADMIN rides this same row ("isko default me dashboard
// admin wala, jobs, pipeline, clients, team, report"): their permissions
// gate it like everyone else, so their default row is exactly
// [Dashboard · Jobs · Pipeline · Clients · Team · Reports · Deal Sheets] —
// Settings stays OFF until the main admin grants them.
// v157 — Billing moved into Settings; v157 — BACK AS A TOP-LEVEL TAB
// ("billing ko upar tab me leke jao"): Billing sits on this row again,
// between Reports and Settings — the admin always sees it, and the
// secondary admin only when the view_billing grant is on ("billing
// optional"). Settings itself no longer carries a billing section.
export const NAV_ITEMS_ADMIN: { view: ViewType; label: string; icon: React.ElementType }[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { view: "jobs", label: "Jobs", icon: Briefcase },
  { view: "admin-pipeline", label: "Pipeline", icon: Filter },
  { view: "admin-clients", label: "Clients", icon: Building2 },
  { view: "admin-team", label: "Team", icon: UsersRound },
  // v145 — mirrors the sidebar: Deal Sheets right after Team, Reports last
  { view: "admin-dealsheets", label: "Deal Sheets", icon: FileSpreadsheet },
  { view: "admin-reports", label: "Reports", icon: BarChart3 },
  // v157 — the Billing tab is back on the row
  { view: "admin-billing", label: "Billing", icon: CreditCard },
  { view: "settings", label: "Settings", icon: Settings },
  // v163 — the Audit tab is GONE again: "usko dashboard ke andr rakho —
  // dashboard wala tab rahe aur back kr sake". The audit log is a DASHBOARD
  // CHILD now — the dashboard card's "Open audit log" opens it, Dashboard
  // stays highlighted in the nav (activeView mapping below) and the page
  // carries a "Back to dashboard" link.
];

// v89 — the SUPER ADMIN platform nav (superadmin@example.com only).
// Shown while the super admin is in their PLATFORM console; the moment they
// switch into an organization the row swaps to NAV_ITEMS_ADMIN (ADDITIVE —
// the admin row itself is untouched).
export const NAV_ITEMS_SUPER: { view: ViewType; label: string; icon: React.ElementType }[] = [
  // v164 — "overview hta kr, dashboard kro": the owner's landing page IS a
  // dashboard now (org health, money, crashes — not a static overview)
  { view: "dashboard", label: "Dashboard", icon: ShieldCheck },
  { view: "super-orgs", label: "Organizations", icon: Building2 },
  // v170 — integrations page hat gaya; uski jagah platform-wide crashes, org ke hisab se
  { view: "super-crashes", label: "Crashes", icon: Bug },
  // v94 — platform Clients: API / webhook integrations per client (super admin edits, admins read-only)
  { view: "super-audit", label: "Audit Log", icon: History },
  // v90 — ADDITIVE: platform billing (MRR, subscriptions, invoices) —
  // v170: the owner's cost book now lives INSIDE this page
  { view: "super-billing", label: "Billings & Invoices", icon: CreditCard },
];

// Bench v2 — the freelancer rides the STANDARD three-tab row: Dashboard (the
// earnings board), Jobs (the shared feed — weekly pay + client notes), and
// Submissions (the manager-style stage view of their own rows). The Bench
// console stays with the manager/admin; the backend still refuses a
// freelancer on every other endpoint, so even a stale store view shows no
// agency data.
export const NAV_ITEMS_FREELANCER: { view: ViewType; label: string; icon: React.ElementType }[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { view: "jobs", label: "Jobs", icon: Briefcase },
  { view: "submissions", label: "Submissions", icon: Send },
];

// v70/v71 — "Submission" stays in the manager's top bar, but it now opens its
// OWN page (view "submissions" — subtitle "Every recruiter's submissions, all
// teams", no back link) — the dashboard's Submitted card still opens the team
// stage page (view "submitted") exactly like before
// v139 — the manager's FIXED 5-tab pool is retired: they ride NAV_ITEMS_STAFF
// (the same universe as the recruiter and the employee) filtered by their
// permission map — the matrix grants exactly the same five tabs, so their
// row is byte-identical to before, and a granted console tab now shows for a
// manager too ("har ek ko permission tab ki h").

// v44/45 — one icon + tone per notification kind (submissions, notes on my
// candidates, funnel adds, stage moves, extensions, withdrawals)
const NOTIF_META: Record<string, { icon: React.ElementType; cls: string }> = {
  submission: { icon: Send, cls: "bg-blue-100 text-blue-700" },
  note: { icon: FileText, cls: "bg-slate-100 text-slate-600" },
  funnel: { icon: UserPlus, cls: "bg-emerald-100 text-emerald-700" },
  stage: { icon: ArrowRight, cls: "bg-violet-100 text-violet-700" },
  extension: { icon: CalendarClock, cls: "bg-amber-100 text-amber-700" },
  withdraw: { icon: Undo2, cls: "bg-red-100 text-red-700" },
  // v48 — manager assignments
  job_assign: { icon: Briefcase, cls: "bg-emerald-100 text-emerald-700" },
  cand_assign: { icon: UserPlus, cls: "bg-emerald-100 text-emerald-700" },
  // v55 — the manager assigned the recruiter a task from a note card
  task_assign: { icon: ListTodo, cls: "bg-violet-100 text-violet-700" },
  // Bench v2 — questions, weekly-gross negotiations, responses, stage moves
  // and split agreements (the freelancer's bell + the poster's bell)
  "bench.question": { icon: HelpCircle, cls: "bg-amber-100 text-amber-700" },
  "bench.negotiation": { icon: DollarSign, cls: "bg-indigo-100 text-indigo-700" },
  "bench.response": { icon: Check, cls: "bg-emerald-100 text-emerald-700" },
  "bench.stage_moved": { icon: ArrowRight, cls: "bg-violet-100 text-violet-700" },
  "bench.split_recorded": { icon: Percent, cls: "bg-emerald-100 text-emerald-700" },
};

// v45 — a bell item enriched by the mock backend
interface NotifItem extends Activity {
  view?: "funnel" | "submitted" | "onboarding" | "placement";
  q?: string;
  read?: boolean;
  mass_count?: number;
  mass_channel?: string;
}

/** Desktop-notification preference — persisted; email is OFF the table (costs money). */
function desktopPrefOn(): boolean {
  try { return typeof window !== "undefined" && localStorage.getItem("ats_desktop_notif") !== "off"; } catch { return false; }
}
function setDesktopPref(on: boolean) {
  try { localStorage.setItem("ats_desktop_notif", on ? "on" : "off"); } catch { /* ignore */ }
}
function fireDesktopNotification(title: string, body?: string) {
  try {
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body: body || "" });
    }
  } catch { /* ignore */ }
}

export function Topbar() {
  const { user, logout } = useAuth();
  const { view, navigate } = useAppStore();
  // v89 — super admin org mode (which org's admin console is open, if any)
  const { superOrg, setSuperOrg } = useAppStore();
  const [notifications, setNotifications] = useState<NotifItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  // v45 — 10 per page with real pagination
  const [page, setPage] = useState(1);
  // Desktop preference — read lazily so no effect needs to sync it (avoids the
  // synchronous-setState-in-effect lint error)
  const [desktopNotif, setDesktopNotif] = useState<boolean>(() => desktopPrefOn());
  const knownIdsRef = useRef<Set<string> | null>(null);
  const desktopPrefRef = useRef(true);

  const NOTIF_PAGE_SIZE = 10;

  // Fetch the feed (own actions hidden, scoped to my candidates)
  const fetchFeed = useCallback(async () => {
    try {
      const d = await apiFetch<{ items: NotifItem[]; unread_count: number }>("/api/v1/notifications");
      setNotifications(d.items);
      setUnreadCount(d.unread_count);
      return d;
    } catch { return null; }
  }, []);

  // v45 — desktop notifications: poll the feed every 15s; brand-new items fire a
  // real browser notification when the Desktop preference is on + permission granted.
  useEffect(() => {
    if (!user) return;
    desktopPrefRef.current = desktopPrefOn();
    let cancelled = false;
    const poll = async () => {
      const d = await fetchFeed();
      if (!d || cancelled) return;
      const ids = new Set(d.items.map((n) => n.id));
      if (knownIdsRef.current === null) {
        // First load — baseline, never fire for history
        knownIdsRef.current = ids;
        return;
      }
      const fresh = d.items.filter((n) => !knownIdsRef.current!.has(n.id));
      knownIdsRef.current = ids;
      if (fresh.length && desktopPrefRef.current) {
        fresh.slice(0, 3).forEach((n) => fireDesktopNotification(n.title, n.description || undefined));
      }
    };
    poll();
    const t = setInterval(poll, 15000);
    return () => { cancelled = true; clearInterval(t); };
  }, [user, fetchFeed]);

  // v45 — opening the bell clears EVERYTHING unread and refetches so the badge
  // disappears while the list stays browsable.
  const handleNotifOpen = useCallback(async (open: boolean) => {
    setNotifOpen(open);
    if (open) {
      setPage(1);
      await fetchFeed();
      try { await apiFetch("/api/v1/notifications/read-all", { method: "POST" }); } catch { /* ignore */ }
      setUnreadCount(0);
      // keep the list — items just render as read now
    }
  }, [fetchFeed]);

  const toggleDesktopNotif = useCallback(async (on: boolean) => {
    setDesktopNotif(on);
    setDesktopPref(on);
    desktopPrefRef.current = on;
    if (on && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
  }, []);

  // v45 — click routing: NEVER the profile — open the LIST page where the
  // candidate is NOW, with their name searched:
  //   funnel add  → dashboard Funnel page
  //   note        → the candidate's current stage list (funnel / submitted /
  //                 onboarding / placement) with the name searched
  //   submission / stage / extension / withdraw → Submitted page, name searched
  const openNotification = useCallback((n: NotifItem) => {
    if (n.view) {
      navigate(n.view, n.q ? { q: n.q } : undefined);
    } else if (n.candidate_id) {
      navigate("funnel");
    }
    setNotifOpen(false);
  }, [navigate]);

  if (!user) return null;

  const initials = `${user.first_name[0] || ""}${user.last_name[0] || ""}`.toUpperCase();
  // v139 — the SECONDARY ADMIN: a promoted user (stored role stays recruiter)
  // who rides the ADMIN row, permission-gated like every other non-admin
  const isSecondaryAdmin = user.is_secondary_admin === true;
  const isAdmin = user.role === "admin"; // v86
  // v89 — the super admin: platform console by default, the org's ADMIN row
  // while switched into an organization ("org mode")
  const isSuper = user.role === "superadmin";
  const inOrgMode = isSuper && !!superOrg;
  // ARYM Bench — freelancers get the restricted portal row (Bench only); the
  // backend refuses a freelancer on every other endpoint. Managers and admins
  // get the Bench tab appended (invite, share jobs, accept/reject); recruiters
  // and employees keep their exact existing row.
  const isFreelancer = user.role === "freelancer";
  let NAV_ITEMS = isFreelancer
    ? NAV_ITEMS_FREELANCER
    : isSuper
    ? (inOrgMode ? NAV_ITEMS_ADMIN : NAV_ITEMS_SUPER)
    : isAdmin || isSecondaryAdmin
    ? NAV_ITEMS_ADMIN
    : // v139 — employee / manager / recruiter: ONE staff universe, each
      // filtered by their own permission map
      NAV_ITEMS_STAFF;
  if (!isFreelancer && (isAdmin || isSecondaryAdmin || user.role === "manager")) {
    NAV_ITEMS = [...NAV_ITEMS, { view: "network", label: "Network", icon: Network }];
  }
  // v135 — REAL permission effect ("manager ko permission nhi di toh kya upar
  // ki tab gyb hogi"): YES — the tab DISAPPEARS. The logged-in user's
  // effective permission map (role matrix + per-person overrides, delivered
  // at login) filters the nav: no permission → no tab. The MAIN ADMIN and
  // the super admin are never gated — their console is always complete. The
  // SECONDARY ADMIN stays gated (their console is the granted subset).
  const gated = !isSuper && !isAdmin && !isFreelancer;
  let VISIBLE_NAV = gated ? NAV_ITEMS.filter((item) => canSeeView(item.view, user.permissions)) : NAV_ITEMS;
  // the manager's Bench tab must survive the permission filter even if a
  // stale matrix hides it — the backend still enforces every endpoint
  if (!isFreelancer && user.role === "manager" && !VISIBLE_NAV.some((item) => item.view === "network")) {
    VISIBLE_NAV = [...VISIBLE_NAV, { view: "network", label: "Network", icon: Network }];
  }
  // v180 FIX — the Freelancers directory is a MANAGER/ADMIN surface (the bench
  // pool + the bench console): the tab is appended to the admin/manager rows
  // and to NOBODY else. Recruiters and employees keep their exact existing
  // row — the v172 force-append that put the directory (and its bench-only
  // endpoint) on every staff nav is gone.
  if (!isFreelancer && !inOrgMode && (isAdmin || isSecondaryAdmin || user.role === "manager") && !VISIBLE_NAV.some((item) => item.view === "freelancers")) {
    VISIBLE_NAV = [...VISIBLE_NAV, { view: "freelancers", label: "Freelancers", icon: UserPlus }];
  }
  // v69/v71 — the manager's Funnel / Submitted / Onboarding / Placement pages
  // (all opened from the dashboard's cards) keep DASHBOARD highlighted, exactly
  // as before. The top-bar "Submission" item owns its own page (view
  // "submissions") which highlights SUBMISSION; the recruiter's Submitted page
  // still lights up Dashboard.
  // v108 — the organisation management page highlights "Organizations" (it is
  // a detail screen of that section).
  const activeView: ViewType =
    // v163 — the audit page highlights DASHBOARD (it is a dashboard child)
    (view === "funnel" || view === "submitted" || view === "onboarding" || view === "placement" || view === "admin-audit")
      ? "dashboard"
      : view === "candidate-detail" || view === "candidate-add"
      ? "candidates"
      : view === "job-create"
      ? "jobs"
      : view === "super-org"
      ? "super-orgs"
      : view;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
      {/* Top row: LEFT recruiter avatar+name, CENTER company logo, RIGHT notification + user menu */}
      <div className="flex h-16 items-center justify-between px-4 md:px-6">
        {/* LEFT: Recruiter avatar + name */}
        <div className="flex items-center gap-2.5 flex-1">
          <Avatar className="h-9 w-9 border border-emerald-100">
            <AvatarFallback className="bg-emerald-50 text-sm font-bold text-emerald-700">{initials}</AvatarFallback>
          </Avatar>
          <div className="hidden sm:block">
            <p className="text-sm font-bold text-slate-900 leading-tight">
              {user.first_name} {user.last_name}
            </p>
            <p className="text-xs text-muted-foreground leading-tight capitalize">
              {user.role}
            </p>
          </div>
          {/* v91 — the standalone "Admin" settings button is GONE: Settings is
              now a proper item in the admin nav row (same as every other role) */}
          {/* v89 — ADDITIVE: super admin exits org mode back to the platform console */}
          {inOrgMode && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                // v165 — "jab wapis krta hu toh wahi organisation wale page
                // wapis au": exit lands on THIS org's management page
                const backOrgId = superOrg?.id;
                setSuperOrg(null);
                if (backOrgId) navigate("super-org", { org_id: backOrgId });
                else navigate("dashboard");
              }}
              className="ml-2 h-8 text-indigo-600 hover:bg-indigo-50 hover:text-indigo-700"
            >
              <ArrowLeft className="mr-1 h-4 w-4" />
              Super Admin
            </Button>
          )}
        </div>

        {/* CENTER: Company logo */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl brand-gradient text-white shadow-md shadow-emerald-600/25">
            <Stethoscope className="h-5 w-5" />
          </div>
          <div className="hidden sm:block">
            <p className="text-sm font-bold tracking-tight text-slate-900 leading-tight">
              {/* v89 — in org mode show the switched-into organization */}
              {superOrg?.name || user.organization_name}
            </p>
          </div>
        </div>

        {/* RIGHT: notifications + user menu */}
        <div className="flex flex-1 items-center justify-end gap-1.5">
          {/* Notification bell */}
          <DropdownMenu open={notifOpen} onOpenChange={handleNotifOpen}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="relative">
                <Bell className="h-5 w-5 text-slate-600" />
                {unreadCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-96">
              <DropdownMenuLabel>Notifications</DropdownMenuLabel>
              {/* Delivery preference — Desktop only */}
              <div className="flex items-center gap-4 border-b border-slate-100 px-3 py-2">
                <label
                  className="flex cursor-pointer items-center gap-2"
                  onClick={(e) => { e.preventDefault(); toggleDesktopNotif(!desktopNotif); }}
                >
                  <Checkbox checked={desktopNotif} className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
                  <Monitor className="h-3.5 w-3.5 text-slate-500" />
                  <span className="text-xs font-medium text-slate-700">Desktop notifications</span>
                </label>
              </div>
              <DropdownMenuSeparator />
              <div className="max-h-96 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="flex flex-col items-center gap-1 py-6 text-center">
                    <Inbox className="h-5 w-5 text-slate-300" />
                    <p className="text-sm text-muted-foreground">No notifications yet</p>
                  </div>
                ) : (
                  <>
                    {notifications
                      .slice((page - 1) * NOTIF_PAGE_SIZE, page * NOTIF_PAGE_SIZE)
                      .map((n) => {
                        const meta = NOTIF_META[n.type] || NOTIF_META.note;
                        const Icon = meta.icon;
                        return (
                          <DropdownMenuItem
                            key={n.id}
                            className="flex-col items-start py-3 cursor-pointer"
                            onClick={() => openNotification(n)}
                          >
                            <div className="flex w-full items-start gap-2">
                              <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", meta.cls)}>
                                <Icon className="h-3 w-3" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-slate-900 leading-snug">{n.title}</p>
                                {n.description && (
                                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.description}</p>
                                )}
                                <p className="text-xs text-muted-foreground mt-1">
                                  {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                                </p>
                              </div>
                            </div>
                          </DropdownMenuItem>
                        );
                      })}
                  </>
                )}
              </div>
              {/* v45 — real pagination: 10 per page, Prev / Next + page count */}
              {notifications.length > NOTIF_PAGE_SIZE && (
                <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2">
                  <button
                    onClick={(e) => { e.stopPropagation(); setPage((p) => Math.max(1, p - 1)); }}
                    disabled={page === 1}
                    className="flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev
                  </button>
                  <span className="text-xs text-muted-foreground">
                    Page {page} of {Math.ceil(notifications.length / NOTIF_PAGE_SIZE)}
                  </span>
                  <button
                    onClick={(e) => { e.stopPropagation(); setPage((p) => Math.min(Math.ceil(notifications.length / NOTIF_PAGE_SIZE), p + 1)); }}
                    disabled={page >= Math.ceil(notifications.length / NOTIF_PAGE_SIZE)}
                    className="flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* v54 — direct Sign out button (switch-off icon) — the three-dot menu
              is gone; one click signs the user out */}
          <button
            onClick={() => logout()}
            title={`Sign out — ${user.first_name} ${user.last_name} (${user.email})`}
            aria-label="Sign out"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600"
          >
            <Power className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Bottom row: Navigation — centered tile style */}
      <div className="flex items-center justify-center gap-1.5 border-t border-slate-100 px-4 py-2">
        {VISIBLE_NAV.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.view;
          return (
            <button
              key={item.view}
              onClick={() => navigate(item.view)}
              className={cn(
                "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all",
                isActive
                  ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/25"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>
    </header>
  );
}
