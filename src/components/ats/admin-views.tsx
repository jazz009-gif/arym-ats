"use client";

/**
 * v86 — ADMIN CONSOLE (role: admin, admin@example.com)
 *
 * Three views behind the admin sidebar:
 *  1. AdminOverview — org-wide stats (users / candidates / jobs / submissions /
 *     offers / placements), the pipeline stage breakdown and a merged recent
 *     activity feed (submission notes + notification headlines).
 *  2. AddUserDialog — the ADD USER dialog (recruiter / manager / admin) the
 *     Team page renders (v162 — the old AdminUsers directory page is GONE).
 *  3. AdminClients — per-client rollup: jobs, open jobs, submissions and which
 *     coversheet form is attached for that client (the manager's Coversheet
 *     uploads surface here — e.g. the pre-attached Kaiser/AMN checklist).
 *
 * v87 — ADDITIVE admin sections (the three v86 views above are untouched):
 *  4. AdminReports — org-wide performance: totals, conversion funnel,
 *     8-week submission trend, per-recruiter and per-client tables.
 *  5. (v162 — AdminPermissions GONE: the role matrix lives in the Team page's
 *     per-person Permissions dialog now.)
 *  6. (v162 — AdminVms GONE: the VMS vendors page was removed on the user's
 *     call — "admin vms hta de".)
 *  7. AdminDealSheets — every deal sheet on active submissions with weekly
 *     gross / gross profit / GM% rollups.
 *
 * v88 — COMPLETING THE ADMIN CONSOLE (all ADDITIVE, nothing above changed):
 *  8. AdminAudit — the org trail: who did what & when. Admin console actions
 *     (user add/activate, permission toggles, billing plan/card changes) are
 *     pushed live by the mock endpoints; submission notes + notification
 *     headlines stream in from the pipeline. Category chips + search + CSV.
 *     v162 — it is ALSO the admin dashboard's closing card ("audit log nav
 *     me daalo dashboard me recent activities ke badle") and a top-level
 *     nav tab (see topbar / sidebar / app-shell).
 *  + CSV exports: Reports (recruiter & client tables), Deal Sheets table,
 *    and the Audit Log itself.
 *
 * v90 — BILLING (ADDITIVE, nothing above changed):
 *  9. AdminBilling — the org's subscription: current plan + billing cycle,
 *     self-serve plan switch (issues an invoice), payment method update,
 *     usage vs seats, and the full invoice history with CSV export.
 *     Every change is pushed into the v88 audit trail (category: system).
 *
 * Mock-first via the /api/v1/admin/* mock routes. Additive: nothing in the
 * manager or recruiter consoles is touched.
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
// v145/v148 — deal-sheet math lives in its own lib (shared with the tests);
// v148 adds the effective-bill economics, custom costs and the verdict.
import { DEAL_CALC_DEFAULTS, dealCalcResult, dealSheetVerdict, usd2, type DealCalcInputs, type DealCalcResult, type DealCostItem } from "@/lib/deal-calc";
// v145/v148 — type-only imports from the mock backend (erased at build time)
import type { OrgDealSheetSettings, DealTypeConfig, DealSheetRecord, CommsTemplates } from "@/lib/mock-db";
import { grantableTabsFor } from "@/lib/view-perms";
import { useAuth } from "@/lib/auth-context";
import { Checkbox } from "@/components/ui/checkbox";
// v91 — the admin console navigates like the recruiter/manager consoles
import { useAppStore } from "@/lib/app-store";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
// v148 — the reject-decision note on the deal sheet builder
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
// v122 — the Pipeline toolbar's Filter dropdown (moved OUT of the embedded
// lists' own chrome, which is hidden now) — the same dropdown shape they had.
// v127 — DropdownMenuItem joins for the Team page's per-user powers menu.
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format, formatDistanceToNow } from "date-fns";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarClock,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  DollarSign,
  Eye,
  FileCheck2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Flame,
  Handshake,
  History,
  Hourglass,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Facebook,
  Mail,
  Mailbox,
  MapPin,
  MessageSquare,
  Network,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  TrendingUp,
  Trophy,
  Unlink,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  UsersRound,
  X,
  XCircle,
  Zap,
  Megaphone,
} from "lucide-react";
// v95 — shared add/edit client form (admin + super admin)
import { ClientFormDialog, type ClientFormValues } from "@/components/ats/client-form-dialog";
// v120 — the admin Pipeline's candidate lists ARE the manager's real stage
// pages (the same components the manager's dashboard cards open), embedded
// under the KPI cards via the additive `embed` prop.
import { PlacementList } from "@/components/ats/placement-list";
import { OnboardingList } from "@/components/ats/onboarding-list";
import { SubmittedList } from "@/components/ats/submitted-list";
// v98 — shared Add-Job dialog (Excel upload with column mapping / manual add).
// v109 — the File / Feed source uses the SAME dialog in feed mode.
import { AddJobDialog } from "@/components/ats/add-job-dialog";
// v110 — PHASE 1: the email automation console + setup wizard (shared with
// the super console; the org pin is enforced server-side)
import { EmailAutomationDialog } from "@/components/ats/email-automation";
// v115 — the admin dashboard completes the manager-style layout: the SAME
// Task + AI recommendations panel the recruiter and manager dashboards render
// (shared component — zero changes to the manager console)
import { TaskAiPanel, type TaskGroup, type AiInsight, type DashboardDailyLog } from "@/components/ats/task-ai-panel";

/* ------------------------------------------------------------------ */
/* shared types                                                        */
/* ------------------------------------------------------------------ */

interface AdminOverviewData {
  users_total: number;
  users_active: number;
  recruiters: number;
  managers: number;
  admins: number;
  candidates_total: number;
  jobs_total: number;
  jobs_open: number;
  submissions_total: number;
  offers: number;
  placements: number;
  clients_total: number;
  by_stage: { stage: string; label: string; count: number }[];
  recent: { id: string; who: string; role: string; text: string; at: string; kind: string }[];
  // v92 — dashboard extensions (ADDITIVE — every field above stays):
  // revenue = the money view (weekly, from deal sheets on running placements);
  // funnel = the org-wide snapshot with the SAME sub-statuses the recruiter's
  // Submitted / Onboarding / Placement cards show, plus the manager's
  // onboarding-vs-placement bucket rule.
  revenue: {
    running_deals: number;
    weekly_gross_profit: number;
    weekly_gross_pay: number;
    avg_gm: number;
    pipeline_profit: number;
    offer_sheets: number;
    // v93 — ADDITIVE: monthly (last 6 months) / quarterly (Q1–Q4) gross profit
    // earned per period + per-period entry momentum for the four KPI cards.
    chart: { monthly: { label: string; value: number }[]; quarterly: { label: string; value: number }[] };
    period: {
      weekly: Record<"submissions" | "offers" | "onboarding" | "placements", { count: number; prev: number; pct: number }>;
      monthly: Record<"submissions" | "offers" | "onboarding" | "placements", { count: number; prev: number; pct: number }>;
    };
  };
  funnel: {
    submissions: { count: number; categories: { new: number; review: number; approved: number; feedback: number; interview: number; rejected: number } };
    offers: { count: number; clients: number };
    onboarding: { count: number; categories: { started_onboarding: number; bg_drug: number; license_verification: number; not_responding: number; start_delayed: number; ready_to_start: number } };
    placement: { count: number; categories: { first_day: number; extension: number; terminated: number; end_soon: number; completed: number; rebook: number } };
  };
  // v159 — ADDITIVE: the SUBMISSIONS TREND ("dashboard me monthly, quarterly
  // aur submission ka bhi graph dikha bhai wo daily weekly") — org-wide
  // submissions CREATED per period, four series for the dashboard's trend
  // card: daily (last 14 days), weekly (last 8 weeks), monthly (last 6
  // months), quarterly (Q1–Q4).
  subs_trend: Record<"daily" | "weekly" | "monthly" | "quarterly", { label: string; value: number }[]>;
}

// v115 — org-wide Assigned Clients board rows — the SAME shape the manager
// dashboard's assigned_clients carry (adminClientStats mirrors managerClientStats)
interface AdminAssignedClient {
  client: string;
  jobs_count: number;
  jobs_assigned_today: number;
  subs: number;
  onboarding: number;
  placement: number;
  /** GM in DOLLARS PER HOUR (blended across the client's running deals) */
  gm_hr: number | null;
  weekly_gm: number;
}

// v115 — the /admin/tasks payload — the same shape the manager's /manager/tasks returns
interface AdminTeamTasks {
  task_groups: TaskGroup[];
  ai_recommendations: AiInsight[];
  ai_opportunities: AiInsight[];
  daily_logs: DashboardDailyLog[];
  ignored_insights: string[];
}

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  is_active: boolean;
  organization_name: string;
  candidates_owned: number;
  submissions: number;
}

interface AdminClientRow {
  client: string;
  // v97 — the official record name + the alias used in the job list
  display_name?: string;
  job_list_name?: string;
  client_id: string | null;
  jobs: number;
  open_jobs: number;
  submissions: number;
  coversheet: {
    file_name: string; uploaded_at: string; uploaded_by: string; fillable: boolean;
    // v97 — multi-page coversheet
    pages?: number;
    files?: { id: string; file_name: string; is_default: boolean; uploaded_at: string; uploaded_by: string }[];
  } | null;
  // v94 — expandable rows: the READ-ONLY integration state (kept for backward
  // compatibility). v99 — `feeds` carries the FULL job-feed config: the admin
  // attaches / syncs / detaches the feeds right on this page.
  integrations?: {
    api: boolean; webhook: boolean; gsa_sync: boolean; job_board: boolean;
    email_thread?: boolean;
    // v108 — the mailbox ADDRESS never ships to the admin API; a count only
    email_address?: never;
    email_threads_configured?: number;
    last_sync_at?: string | null;
    sync_error?: string | null;
    faults?: string[];
  };
  // v99 — the complete job-feed setup (API pull · webhook · email thread ·
  // email forward) + per-feed sync health
  feeds?: ClientFeeds;
  // v95 — full production record (status / notes / contacts / details)
  status?: "active" | "paused" | "archived";
  notes?: string;
  // v147 — the client's MSP fee % from its record (null → the deal-type
  // default applies in the Deal Sheets calculator)
  msp_fee_pct?: number | null;
  contacts?: { id: string; name: string; role: string; email: string; phone: string }[];
  industry?: string;
  location?: string;
  website?: string;
  placements?: number;
}

/* v99 — job-feed types (mirror the /admin/clients/feeds payloads)
 * v108 — the THREE integration categories (API · Email · File/Feed); the
 * WhatsApp placeholder type member is gone from the admin UI. */
export type FeedKind = "api" | "webhook" | "email_thread" | "email_inbox" | "file_feed";

/** v104 — per-source live state the row displays (simple statuses only —
 *  the admin never sees parser internals or credentials). */
export interface FeedSourceState {
  last_test?: { at: string; ok: boolean; scenario: string; message: string } | null;
  last_attempt?: string | null;
  last_success?: string | null;
  last_error?: string | null;
  added?: number;
  updated?: number;
  processed_refs?: string[];
  mapping_review?: boolean;
}

/** v108 — one row of the shared IMPORT HISTORY (the Agency Admin's "Recent
 *  imports" and the Super Admin's "Import history & health" read the same
 *  org-scoped store). Accurate results — including skipped-row reasons. */
export interface ImportRunRow {
  id: string;
  org_id: string;
  client: string;
  source: string;
  source_label: string;
  at: string;
  added: number;
  updated: number;
  unchanged: number;
  invalid: number;
  duplicates: number;
  closed: number;
  outcome: "ok" | "partial" | "failed" | "empty";
  invalid_reasons: string[];
  invalid_reasons_total: number;
  source_ref: string | null;
  triggered_by: string;
}

export interface FeedJobDraft {
  key: string;
  ref: string;
  title: string;
  client: string;
  facility: string;
  profession: string;
  specialty: string;
  city: string;
  state: string;
  zipcode: string;
  shift_time: string;
  guaranteed_hours: number;
  bill_rate: number;
  duration_weeks: number;
  start_date: string;
  openings: number;
  is_hot: boolean;
  description: string;
}

export interface ClientFeeds {
  // v108 — ADMIN-SAFE shapes: the API response no longer carries the API key,
  // webhook secret/URL, endpoint URLs or mailbox addresses. Secrets arrive
  // masked ("••••last4") and mailboxes as counts — the technical values live
  // in the SUPER admin console only.
  api: { enabled: boolean; key: string; endpoint_configured: boolean };
  webhook: { enabled: boolean; secret: string; url_configured: boolean };
  email_thread: { enabled: boolean; addresses_configured: number };
  email_inbox: { enabled: boolean; inbox_configured: boolean };
  file_feed?: { enabled: boolean };
  // v110/v111 — the EMAIL SOURCE status (redacted — method/state only, no
  // addresses, no tokens): the admin tile's SINGLE Email card reads this.
  email_automation?: { configured: boolean; connected: boolean; enabled: boolean; method: string | null; health: string; pending: number; held: number; senders?: string[]; provider?: string | null; last_received_at?: string | null; last_processed_at?: string | null; last_failure?: string | null };
  source_state?: Record<string, FeedSourceState>;
  file_feed_mapping?: { version: number; file_type: string; updated_at: string; status: string; headers: string[] } | null;
  last_sync_at: string | null;
  sync_error: string | null;
  feed_sync: Record<string, { at: string; found: number; imported: number }>;
  faults: string[];
}

export interface FeedPreviewData {
  feed: FeedKind;
  label: string;
  source: string;
  checked_at: string;
  jobs: FeedJobDraft[];
}

/** The attachable feeds — v111 (EMAIL UX CONSOLIDATION): the ONE email
 *  surface is the Email card below (the Email Source console). The legacy
 *  "Email thread" row/attach controls were REMOVED — the old feed records
 *  stay readable server-side (never deleted), they are just no longer a
 *  second configuration UI. Only File / Feed remains attachable here; the
 *  API integration is added by the SUPER admin (the admin's tile shows a
 *  single green "API" badge when it is attached). Manual (add job / Excel
 *  upload) needs no attach — it is always available as its own action. */
const FEED_META: { kind: FeedKind; label: string; chip: string; blurb: string }[] = [
  { kind: "file_feed", label: "File / Feed", chip: "File/Feed", blurb: "Ongoing job files (XLSX · CSV) in any layout — the SAME upload dialog as the Excel upload; approve the column mapping once, every later file imports automatically" },
];

/** v109 — the collapsed tile's green "API" badge: the ONE sign the admin sees
 *  of the API integration (either way of it — pull or push — counts). */
const apiIntegrationOn = (f: ClientFeeds | undefined) => !!f && (f.api.enabled || f.webhook.enabled);

const feedIconOf = (kind: FeedKind) =>
  kind === "api" ? KeyRound : kind === "webhook" ? Zap : kind === "email_thread" ? Mail : kind === "file_feed" ? FileSpreadsheet : Mailbox;

function feedEnabled(f: ClientFeeds | undefined, kind: FeedKind): boolean {
  if (!f) return false;
  if (kind === "api") return f.api.enabled;
  if (kind === "webhook") return f.webhook.enabled;
  if (kind === "email_thread") return f.email_thread.enabled;
  if (kind === "file_feed") return !!f.file_feed?.enabled;
  return f.email_inbox.enabled;
}

function feedSummaryOf(f: ClientFeeds | undefined, kind: FeedKind): string {
  if (!f) return "";
  // v109 — the admin's plain-language lines. The API integration is added by
  // the Super Admin; the admin's tile only shows the green API badge (hover
  // says who manages it). NO mailbox addresses anywhere in the admin UI.
  if (kind === "api") return f.api.endpoint_configured ? "Client API — managed on our side" : "Client API — connection details pending (Super Admin)";
  if (kind === "webhook") return f.webhook.url_configured ? "Webhook — managed on our side" : "Webhook — connection details pending (Super Admin)";
  if (kind === "file_feed") {
    const m = f.file_feed_mapping;
    return m ? `Mapping v${m.version} approved · ${m.file_type.toUpperCase()} structure` : "No mapping approved yet — the first file asks once";
  }
  if (kind === "email_thread") {
    const n = f.email_thread.addresses_configured || 0;
    return n > 0 ? `Client email threads (${n} connected) — managed on our side` : "Client email threads — no mailbox connected yet (Super Admin)";
  }
  return f.email_inbox.inbox_configured ? "Forward inbox — managed on our side" : "Forward inbox — no inbox connected yet (Super Admin)";
}

const ROLE_TONE: Record<string, string> = {
  admin: "bg-slate-900 text-white",
  manager: "bg-violet-100 text-violet-700",
  recruiter: "bg-emerald-100 text-emerald-700",
  // v129 — the recruiting-family roles the Add-member dialog offers
  team_lead: "bg-teal-100 text-teal-700",
  senior_recruiter: "bg-cyan-100 text-cyan-700",
  // v134 — plain staff accounts ("employee ka bhi neeche dikhana")
  employee: "bg-sky-100 text-sky-700",
};

/** v129 — human labels for every directory role (a "team_lead" chip should
 *  never read as raw "team_lead"). */
const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  manager: "Manager",
  recruiter: "Recruiter",
  team_lead: "Team lead",
  senior_recruiter: "Senior recruiter",
  employee: "Employee",
};

// v91 — the admin console now wears the SAME header style as the recruiter /
// manager consoles (emerald icon tile + the standard two-line header) instead
// of its old dark-slate block.
function PageHeader({ title, subtitle, icon: Icon }: { title: string; subtitle: string; icon: React.ElementType }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md shadow-emerald-600/25">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 1. OVERVIEW                                                         */
/* ------------------------------------------------------------------ */

/** v159 — the DASHBOARD's SUBMISSIONS TREND ("dashboard me monthly, quarterly
 *  aur submission ka bhi graph dikha bhai wo daily weekly"): one card, four
 *  period chips — Daily (last 14 days), Weekly (last 8 weeks), Monthly (last
 *  6 months), Quarterly (Q1–Q4) — each a bar chart of the org's submissions
 *  CREATED that period. Presentational: the series arrive on the overview
 *  payload (data.subs_trend). */
function SubmissionsTrendCard({ trend }: { trend: AdminOverviewData["subs_trend"] }) {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "quarterly">("weekly");
  const bars = trend[period];
  const max = Math.max(1, ...bars.map((b) => b.value));
  const label = { daily: "Last 14 days", weekly: "Last 8 weeks", monthly: "Last 6 months", quarterly: "This year's quarters" }[period];
  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-slate-900">Submissions trend</p>
            <p className="text-xs text-muted-foreground">Org-wide submissions created per period — {label}</p>
          </div>
          <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Trend period">
            {(["daily", "weekly", "monthly", "quarterly"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors",
                  period === p ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
                )}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 flex h-36 items-stretch gap-1.5 sm:gap-2">
          {bars.map((b) => (
            <div key={b.label} className="flex min-w-0 flex-1 flex-col" title={`${b.label}: ${b.value} submission${b.value === 1 ? "" : "s"}`}>
              <span className="text-center text-[10px] font-bold text-slate-500">{b.value || ""}</span>
              <div className="flex min-h-0 flex-1 items-end">
                <div
                  className={cn("w-full rounded-t-md transition-all", b.value > 0 ? "bg-emerald-500" : "bg-slate-200")}
                  style={{ height: `${Math.max(3, Math.round((b.value / max) * 100))}%` }}
                />
              </div>
              <span className="truncate pt-1 text-center text-[9px] font-semibold text-slate-400">{b.label}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** v167 — the platform owner's announcements (posted from the super console) */
interface AdminNoticeRow {
  id: string;
  kind: "announcement";
  text: string;
  who: string;
  at: string;
  // v171 — platform announcements (audience + schedule) vs the org's own trail
  platform?: boolean;
}

export function AdminOverview() {
  const { navigate } = useAppStore();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  // v167 — the owner talks to the org through these ("Platform notices")
  const [notices, setNotices] = useState<AdminNoticeRow[]>([]);
  // v93 — revMode drives the revenue chart (monthly 6-month trend vs quarterly
  // Q1–Q4). v117 — the Pipeline-momentum KPI cards + their weekly/monthly
  // toggle MOVED to the Pipeline page's top row — the dashboard no longer
  // carries them (the cards now slice the live board there, manager-style).

  const [revMode, setRevMode] = useState<"monthly" | "quarterly">("monthly");

  // v115 — the manager-style completion: the org-wide Task + AI feed loads
  // WITH the overview (the same two-call pattern the manager dashboard uses:
  // dashboard + tasks). reloadKey lets the TaskAiPanel's onReload refresh
  // everything (new notes, ignored cards).
  // v159 — the ASSIGNED CLIENTS board is GONE from the dashboard ("uske
  // neeche clients hta de bhai") — the fetch with it.
  const [tasks, setTasks] = useState<AdminTeamTasks | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // v162 — the dashboard's closing card is the ORG AUDIT TRAIL ("audit log
  // nav me daalo dashboard me recent activities ke badle"): the same merged
  // feed the Audit tab shows (admin actions + notes + notifications),
  // compact — the pipeline events it duplicates live in the bell anyway.
  const [auditRows, setAuditRows] = useState<AdminAuditRow[]>([]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [o, t, a, n] = await Promise.all([
        apiFetch<AdminOverviewData>("/api/v1/admin/overview"),
        apiFetch<AdminTeamTasks>("/api/v1/admin/tasks"),
        // the trail is admin-wide; a role that somehow can't read it just
        // gets an empty card, never a broken dashboard
        apiFetch<AdminAuditRow[]>("/api/v1/admin/audit").catch(() => [] as AdminAuditRow[]),
        // v167 — the platform owner's announcements (super console → here)
        apiFetch<AdminNoticeRow[]>("/api/v1/admin/announcements").catch(() => [] as AdminNoticeRow[]),
      ]);
      setData(o);
      setTasks(t);
      setAuditRows(a || []);
      setNotices(n || []);
    } catch (e: any) {
      toast.error(e?.message || "Failed to load overview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-72" />
        <Skeleton className="h-40" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-52" />)}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!data) return null;

  // v117 — the four pipeline-momentum KPI cards (Submissions / Offers /
  // Onboarding / Placements + the weekly/monthly toggle) now LIVE on the
  // Pipeline page's top row, where clicking one slices the board to exactly
  // those candidates (manager-style). The dashboard keeps the revenue hero,
  // Assigned Clients, the Task + AI panel and the pipeline/activity reference
  // grid. The funnel numbers still arrive on the overview payload (other
  // consumers may use them) — the dashboard simply no longer renders them.

  // v93 — the revenue chart bars for the selected mode; max scales the heights.
  const chartBars = revMode === "monthly" ? data.revenue.chart.monthly : data.revenue.chart.quarterly;
  const chartMax = Math.max(1, ...chartBars.map((b) => b.value));
  const chartValueLabel = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}K` : v > 0 ? `$${v}` : "");

  return (
    <div className="space-y-6">
      {/* Header — the SAME "Welcome back!" block the recruiter / manager get */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back!</h2>
        <p className="text-sm text-muted-foreground">Everything happening across the agency, at a glance</p>
      </div>

      {/* v167 — PLATFORM NOTICES: what the platform owner posted for this org */}
      {notices.length > 0 && (
        <Card className="border-indigo-200 bg-indigo-50/50">
          <CardContent className="p-4">
            <div className="mb-2 flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-indigo-600" />
              <p className="text-sm font-bold text-slate-900">Platform notices</p>
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">{notices.length}</span>
            </div>
            <div className="space-y-2">
              {notices.map((n) => (
                <div key={n.id} className="rounded-lg border border-indigo-100 bg-white px-3 py-2.5">
                  <p className="text-[13px] text-slate-800">{n.text}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {n.platform && (
                      <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">Platform</span>
                    )}
                    {n.who} · {n.at ? format(new Date(n.at), "MMM d, yyyy") : "—"}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* v93 — REVENUE HERO (top par): weekly gross profit from the running
          placements + the Monthly / Quarterly earned-GP chart. The old money
          tiles (weekly gross pay, avg GM, pipeline GP, open roles) are GONE.
          v117 — the four pipeline-momentum KPI cards that used to sit right
          below now LIVE on the Pipeline page's top row. One click on the hero
          opens Deal Sheets. */}
      <Card
        className="premium-card cursor-pointer border-emerald-700/40 bg-gradient-to-r from-emerald-700 via-emerald-600 to-emerald-500 text-white shadow-lg shadow-emerald-600/20 transition-all hover:shadow-xl"
        onClick={() => navigate("admin-dealsheets")}
      >
        <CardContent className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            {/* LEFT — the headline number */}
            <div className="min-w-[240px] flex-1">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/20">
                  <TrendingUp className="h-4 w-4" />
                </div>
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-50/90">Revenue — weekly gross profit</p>
              </div>
              <p className="mt-2.5 text-4xl font-bold tracking-tight">{usd(data.revenue.weekly_gross_profit)}</p>
              <p className="mt-1 text-xs text-emerald-50/90">
                agency margin · {data.revenue.running_deals} running {data.revenue.running_deals === 1 ? "placement" : "placements"} · avg GM {data.revenue.avg_gm}%
              </p>
            </div>
            {/* RIGHT — Monthly / Quarterly chart mode */}
            <div
              className="flex items-center gap-1 rounded-lg bg-white/15 p-1 backdrop-blur-[2px]"
              onClick={(e) => e.stopPropagation()}
            >
              {(["monthly", "quarterly"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setRevMode(m)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-bold capitalize transition-colors",
                    revMode === m ? "bg-white text-emerald-700 shadow-sm" : "text-emerald-50/90 hover:bg-white/10"
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* v93 — the chart: gross profit EARNED per month (last 6) or per
              quarter (Q1–Q4); current period shows earned-to-date */}
          <div className="mt-4 flex h-32 items-stretch gap-2 sm:gap-3">
            {chartBars.map((b) => (
              <div key={b.label} className="flex min-w-0 flex-1 flex-col" title={`${b.label}: ${usd(b.value)} gross profit earned`}>
                <span className="text-center text-[10px] font-bold text-emerald-50/90">{chartValueLabel(b.value)}</span>
                <div className="flex min-h-0 flex-1 items-end">
                  <div
                    className={cn("w-full rounded-t-md transition-all", b.value > 0 ? "bg-white/90" : "bg-white/25")}
                    style={{ height: `${Math.max(4, Math.round((b.value / chartMax) * 100))}%` }}
                  />
                </div>
                <span className="pt-1 text-center text-[10px] font-semibold text-emerald-50/80">{b.label}</span>
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-white/15 pt-2.5 text-[11px] font-semibold text-emerald-50/90">
            Open deal sheets <ArrowRight className="h-3 w-3" />
          </div>
        </CardContent>
      </Card>

      {/* v117 — the "Pipeline momentum" section (toggle + the four KPI cards)
          MOVED to the Pipeline page's top row, where clicking a card now slices
          the live board to exactly those candidates — manager-style. The
          dashboard flows straight from the revenue hero into Assigned Clients. */}

      {/* v159 — "uske neeche clients hta de bhai" + "monthly, quarterly aur
          submission ka bhi graph dikha bhai wo daily weekly": the Assigned
          Clients board is GONE and the SUBMISSIONS TREND card takes its seat —
          Daily / Weekly / Monthly / Quarterly bars of org-wide submissions. */}
      <SubmissionsTrendCard trend={data.subs_trend} />

      {/* v116 — TASK + AI RECOMMENDATIONS — same panel as v115, moved up with the
          clients board to complete the manager order (cards → clients → tasks). */}
      {loading || !tasks ? (
        <Skeleton className="h-72 rounded-xl" />
      ) : (
        <TaskAiPanel
          taskGroups={tasks.task_groups}
          initialInsights={tasks.ai_recommendations || []}
          dailyLogs={tasks.daily_logs || []}
          aiOpportunities={tasks.ai_opportunities || []}
          ignoredInsights={tasks.ignored_insights || []}
          onReload={reload}
          managerMode
        />
      )}

      {/* v162 — "audit log nav me daalo dashboard me recent activities ke
          badle": the Recent activity feed is GONE (pipeline events live in
          the notification bell anyway) — the page closes with the org's
          AUDIT TRAIL instead, newest first, linking into the full Audit tab
          (now the admin nav's last tab). */}
      <Card className="border-slate-200">
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Audit log</p>
              <p className="text-xs text-muted-foreground">Who did what — console actions, notes, notifications</p>
            </div>
            <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={() => navigate("admin-audit")}>
              Open audit log
            </Button>
          </div>
          <div className="mt-3 max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
            {auditRows.slice(0, 12).map((r) => (
              <div key={r.id} className="flex items-start gap-2.5 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                <span className={cn(
                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                  r.category === "users" ? "bg-emerald-500" : r.category === "permissions" ? "bg-violet-500" : r.category === "vms" ? "bg-amber-500" : r.category === "submissions" ? "bg-emerald-400" : "bg-slate-400",
                )} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-slate-800">{r.text}</p>
                  <p className="text-[11px] text-muted-foreground">{r.who} · {r.at ? formatDistanceToNow(new Date(r.at), { addSuffix: true }) : "—"}</p>
                </div>
              </div>
            ))}
            {!auditRows.length && <p className="py-6 text-center text-xs text-muted-foreground">No audit entries yet</p>}
          </div>
        </CardContent>
      </Card>

      {/* v159 — the dashboard now reads: revenue hero → submissions trend →
          Task + AI → recent activity. The pipeline reference grid is gone
          ("pipeline by stage hta de"). */}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. USERS                                                            */
/* ------------------------------------------------------------------ */

function AddUserDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("recruiter");
  // v129 — the Add-member dialog asks for the optional weekly targets too
  // ("add member me bhi target pooch liya kr") — every factor optional.
  const [tgt, setTgt] = useState<TargetDraft>(EMPTY_TARGET_DRAFT);
  // v136 — the BASIS inside the dialog ("add member ke bgl me chahiye weekly
  // or monthly"): the pills sit in the targets block's header; monthly saves
  // the factor labels as $/mo and the account's stored basis as monthly.
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  const per = period === "monthly" ? "mo" : "wk";
  const [saving, setSaving] = useState(false);

  const tgtFields: { key: keyof TargetDraft; label: string }[] = [
    { key: "gm_k", label: `GM $k/${per}` },
    ...(role === "manager"
      ? [{ key: "placements" as keyof TargetDraft, label: `Placements/${per}` }]
      : [
          { key: "subs" as keyof TargetDraft, label: `Subs/${per}` },
          { key: "placements" as keyof TargetDraft, label: `Placements/${per}` },
          { key: "calls" as keyof TargetDraft, label: `Calls/${per}` },
        ]),
  ];

  async function submit() {
    setSaving(true);
    try {
      // v129 — only the factors the admin actually filled go on the wire
      // v134 — employees carry no targets either (plain staff accounts)
      const targets: Record<string, number> = {};
      if (role !== "secondary_admin" && role !== "employee") {
        for (const f of tgtFields) {
          const v = tgt[f.key];
          if (v !== "") targets[f.key] = Number(v);
        }
      }
      await apiFetch("/api/v1/admin/users", { method: "POST", body: JSON.stringify({ first_name: firstName, last_name: lastName, email, role, targets, period }) });
      toast.success(`${firstName} added as ${role.replace(/_/g, " ")} (${period} targets)`);
      onOpenChange(false);
      setFirstName(""); setLastName(""); setEmail(""); setRole("recruiter"); setTgt(EMPTY_TARGET_DRAFT); setPeriod("weekly");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add user");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add workspace user</DialogTitle>
          <DialogDescription>They can sign in right away with any password in the sandbox (mock login).</DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5 py-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[13px]">First name</Label>
              <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Priya" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[13px]">Last name</Label>
              <Input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Sharma" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[13px]">Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="priya@agency.com" />
          </div>
          {/* v129 — EVERY role ("manager, team lead, senior recruiter aur
              recruiter ye sab rakh sakte") — and Secondary admin instead of a
              second Admin ("admins nhi secondary admins add kr") */}
          <div className="space-y-1.5">
            <Label className="text-[13px]">Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="recruiter">Recruiter</SelectItem>
                <SelectItem value="senior_recruiter">Senior recruiter</SelectItem>
                <SelectItem value="team_lead">Team lead</SelectItem>
                <SelectItem value="manager">Manager</SelectItem>
                <SelectItem value="secondary_admin">Secondary admin</SelectItem>
                {/* v134 — "employee ka bhi neeche dikhana sabse better me":
                    the plain staff role, LAST on the list */}
                <SelectItem value="employee">Employee</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {/* v129 — optional targets (hidden for secondary admins — admins
              don't carry a bar; v134 — employees neither); leave a factor
              blank to skip it. v136 — the Weekly / Monthly basis pills live
              right in the block's header ("add member ke bgl me chahiye
              weekly or monthly"). */}
          {role !== "secondary_admin" && role !== "employee" && (
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Targets — optional</p>
                <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Target basis">
                  {(["weekly", "monthly"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors",
                        period === p ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mb-2.5 mt-0.5 text-[11px] text-muted-foreground">
                Leave a factor blank if it has no target — saved on the {period} basis ({period === "monthly" ? "$/mo" : "$/wk"}).
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {tgtFields.map((f) => (
                  <NumField key={f.key} label={f.label} value={tgt[f.key]} onChange={(v) => setTgt({ ...tgt, [f.key]: v })} />
                ))}
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={saving || !firstName.trim() || !email.trim()} className="bg-slate-900 text-white hover:bg-slate-800">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add user
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** v127 — Assign recruiters to a manager (the Team page's manager panel).
 *  v130 — ONE TEAM PER RECRUITER: ticking a recruiter who sits with another
 *  manager MOVES them here (the old team loses them — nobody is ever listed
 *  under two managers). Every tick saves instantly via PATCH /admin/team/assign
 *  (audit-trailed in the mock). */
function AssignRecruitersDialog({
  manager,
  recruiters,
  users,
  open,
  onOpenChange,
  onToggle,
  busyId,
}: {
  manager: TeamUserRow | null;
  recruiters: TeamUserRow[];
  /** v130 — the whole directory: the dialog reads every OTHER manager's
   *  team from here to label recruiters who already have a manager. */
  users: TeamUserRow[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onToggle: (recId: string, next: boolean) => void;
  busyId: string | null;
}) {
  const teamIds = manager?.team_recruiter_ids || [];
  const withManagerOf = (rid: string): TeamUserRow | null =>
    users.find((u) => u.role === "manager" && u.id !== manager?.id && (u.team_recruiter_ids || []).includes(rid)) || null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign recruiters — {manager?.name}</DialogTitle>
          <DialogDescription>
            Tick every recruiter who works under {manager?.name.split(" ")[0] || "this manager"}. A recruiter sits in ONE manager&apos;s team — ticking someone from another manager moves them here.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[46vh] space-y-1.5 overflow-y-auto py-1 scrollbar-premium">
          {recruiters.map((r) => {
            const checked = teamIds.includes(r.id);
            const withMgr = withManagerOf(r.id);
            return (
              <label
                key={r.id}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors",
                  checked ? "border-emerald-300 bg-emerald-50/60" : "border-slate-200 hover:bg-slate-50"
                )}
              >
                <Checkbox checked={checked} disabled={busyId === r.id} onCheckedChange={(v) => onToggle(r.id, v === true)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-slate-900">{r.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.email}</p>
                </div>
                {checked ? (
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">In team</span>
                ) : withMgr ? (
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">With {withMgr.name.split(" ")[0]} — moves here</span>
                ) : null}
              </label>
            );
          })}
          {!recruiters.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">No recruiters in the workspace yet</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** v133 — the manager's ASSIGNED CLIENTS dialog ("manager ko assigned clients
 *  bhi de"): the book of business from /admin/clients, tick the clients this
 *  manager drives, SAVE = one PATCH with the full set (SET semantics). The
 *  manager's row renders the teal "GM in clients" tile from the SAME data the
 *  Assigned Clients board computes (weekly_gm summed over exactly these
 *  clients). */
function AssignClientsDialog({
  manager,
  open,
  onOpenChange,
  onSaved,
}: {
  manager: TeamUserRow | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<{ client: string; jobs: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");

  // Re-seed the ticked set + the client list each time the dialog opens.
  useEffect(() => {
    if (!open || !manager) return;
    setPicked(new Set(manager.client_ids || []));
    setQ("");
    setLoading(true);
    apiFetch<{ client: string; jobs: number }[]>("/api/v1/admin/clients")
      .then((d) => setRows(d || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [open, manager?.id]);

  async function save() {
    if (!manager) return;
    setSaving(true);
    try {
      const ids = [...picked];
      await apiFetch("/api/v1/admin/team/clients", { method: "PATCH", body: JSON.stringify({ manager_id: manager.id, client_ids: ids }) });
      toast.success(ids.length ? `${manager.name.split(" ")[0]} drives ${ids.length} client${ids.length === 1 ? "" : "s"} — ${ids.join(", ")}` : `${manager.name.split(" ")[0]} drives no clients now`);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the assigned clients");
    } finally {
      setSaving(false);
    }
  }

  const visible = rows.filter((r) => !q.trim() || r.client.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assigned clients — {manager?.name}</DialogTitle>
          <DialogDescription>
            Tick every client {manager?.name.split(" ")[0] || "this manager"} drives. Saving replaces the whole set — the row&apos;s teal tile shows the GM running on these clients.
          </DialogDescription>
        </DialogHeader>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients…" className="h-9" />
        <div className="max-h-[42vh] space-y-1.5 overflow-y-auto py-1 scrollbar-premium">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)
            : visible.map((c) => {
                const checked = picked.has(c.client);
                return (
                  <label
                    key={c.client}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors",
                      checked ? "border-teal-300 bg-teal-50/60" : "border-slate-200 hover:bg-slate-50",
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (v === true) next.add(c.client);
                          else next.delete(c.client);
                          return next;
                        })
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-slate-900">{c.client}</p>
                      <p className="text-xs text-muted-foreground">{c.jobs} job{c.jobs === 1 ? "" : "s"}</p>
                    </div>
                    {checked && (
                      <span className="shrink-0 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-700">Assigned</span>
                    )}
                  </label>
                );
              })}
          {!loading && !visible.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">No clients match that search</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || loading} className="bg-teal-600 text-white hover:bg-teal-700">
            {saving ? "Saving…" : `Save clients${picked.size ? ` (${picked.size})` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 3. CLIENTS                                                          */
/* ------------------------------------------------------------------ */

/** v99/v100 — ATTACH / EDIT one job feed for a client.
 *  v111 — the legacy email attach dialog was REMOVED: the ONE email surface
 *  is the Email card → Email Source console (EmailAutomationDialog). File /
 *  Feed opens the shared upload dialog directly. */

/** v99/v100 — the SYNC PREVIEW: the extracted job orders in a table, tick the
 *  ones you want, hit "Import" — only then are the jobs created. */
function ClientFeedPreviewDialog({
  preview,
  onClose,
  onImport,
}: {
  preview: { clientLabel: string; data: FeedPreviewData } | null;
  onClose: () => void;
  onImport: (selected: FeedJobDraft[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);

  // new preview → everything ticked by default
  const [prevStamp, setPrevStamp] = useState("");
  const stamp = preview ? `${preview.clientLabel}|${preview.data.checked_at}` : "";
  if (stamp !== prevStamp) {
    setPrevStamp(stamp);
    setSelected(new Set((preview?.data.jobs || []).map((j) => j.key)));
  }

  const jobs = preview?.data.jobs || [];
  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allOn = jobs.length > 0 && selected.size === jobs.length;

  async function runImport() {
    if (!preview) return;
    const picked = jobs.filter((j) => selected.has(j.key));
    if (!picked.length) { toast.error("Select at least one job order"); return; }
    setImporting(true);
    try {
      await onImport(picked);
    } finally {
      setImporting(false);
    }
  }

  const Icon = preview ? feedIconOf(preview.data.feed) : Eye;

  return (
    <Dialog open={!!preview} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl [&>*]:min-w-0">
        {preview && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200">
                  {jobs.length ? <Icon className="h-4 w-4 text-emerald-700" /> : <Check className="h-4 w-4 text-emerald-700" />}
                </span>
                {jobs.length ? `${preview.data.label} — ${jobs.length} new job order${jobs.length === 1 ? "" : "s"}` : `${preview.data.label} — no new jobs`}
              </DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-600">{preview.clientLabel}</span>
                <span className="text-slate-300">·</span>
                <span className="truncate" title={preview.data.source}>{preview.data.source}</span>
                <span className="text-slate-300">·</span>
                <span>checked {formatDistanceToNow(new Date(preview.data.checked_at), { addSuffix: true })}</span>
              </DialogDescription>
            </DialogHeader>

            {jobs.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm font-semibold text-slate-700">Everything is already up to date</p>
                <p className="mt-1 text-xs text-muted-foreground">No new job orders in this feed — anything new will show up the next time you sync.</p>
              </div>
            ) : (
              <>
                <div className="max-h-[42vh] overflow-y-auto rounded-lg border border-slate-200 scrollbar-premium">
                  <table className="w-full text-left text-[12px]">
                    <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="w-8 px-2 py-2">
                          <Checkbox
                            checked={allOn}
                            onCheckedChange={(v) => setSelected(v ? new Set(jobs.map((j) => j.key)) : new Set())}
                            aria-label="Select all"
                          />
                        </th>
                        <th className="px-2 py-2">Profession + Speciality</th>
                        <th className="px-2 py-2">Job ID</th>
                        <th className="px-2 py-2">Facility name</th>
                        <th className="px-2 py-2">Location</th>
                        <th className="px-2 py-2">Shift</th>
                        <th className="px-2 py-2 text-right">GH</th>
                        <th className="px-2 py-2 text-right">Bill rate</th>
                        <th className="px-2 py-2 text-right">Open</th>
                        <th className="px-2 py-2">Start</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {jobs.map((j) => (
                        <tr key={j.key} className={cn("transition-colors hover:bg-slate-50/60", j.is_hot && "bg-red-50/60")}>
                          <td className="px-2 py-2 align-top">
                            <Checkbox checked={selected.has(j.key)} onCheckedChange={() => toggle(j.key)} aria-label={`Select ${j.title}`} />
                          </td>
                          <td className="max-w-[240px] px-2 py-2 align-top">
                            <p className="truncate font-semibold text-slate-800" title={j.title}>{j.title}</p>
                            {j.is_hot && <p className="text-[10px] font-bold text-red-500">Hot</p>}
                          </td>
                          <td className="px-2 py-2 align-top font-mono text-[11px] font-semibold text-slate-700">{j.ref}</td>
                          <td className="max-w-[180px] px-2 py-2 align-top text-slate-600"><span className="block truncate" title={j.facility}>{j.facility}</span></td>
                          <td className="px-2 py-2 align-top text-slate-600">{j.city}, {j.state}</td>
                          <td className="px-2 py-2 align-top text-slate-600">{j.shift_time}</td>
                          <td className="px-2 py-2 text-right align-top text-slate-600">{j.guaranteed_hours}</td>
                          <td className="px-2 py-2 text-right align-top font-semibold text-slate-800">${j.bill_rate}/hr</td>
                          <td className="px-2 py-2 text-right align-top text-slate-600">{j.openings}</td>
                          <td className="px-2 py-2 align-top text-slate-600">{j.start_date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <DialogFooter className="mt-1 flex items-center gap-2 sm:justify-between">
                  <span className="text-[11px] text-muted-foreground">
                    {selected.size} of {jobs.length} selected — only the ticked rows become jobs
                  </span>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={onClose} disabled={importing}>Cancel</Button>
                    <Button onClick={runImport} disabled={importing || !selected.size} className="bg-emerald-600 text-white hover:bg-emerald-700">
                      {importing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
                      Import {selected.size} job{selected.size === 1 ? "" : "s"}
                    </Button>
                  </div>
                </DialogFooter>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** v108 — RECENT IMPORTS (Agency Admin): the client's last runs from the ONE
 *  shared import-run history — accurate added/updated/unchanged/invalid
 *  numbers plus the skip reasons. The org scope is enforced server-side. */
/** v108 — anyone finishing an import calls this (no prop drilling): every
 *  mounted "Recent imports" panel re-fetches and shows the fresh result. */
function pingRecentImports() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("arym-admin-imports-refresh"));
}

function RecentImportsList({ client }: { client: string }) {
  const [runs, setRuns] = useState<ImportRunRow[] | null>(null);

  const load = useCallback(() => {
    // v109 — only the LATEST run is needed ("last updated" — never a growing
    // list); the full history stays available to the Super Admin's tab
    apiFetch<ImportRunRow[]>(`/api/v1/admin/ingestion/import-history?client=${encodeURIComponent(client)}&limit=1`)
      .then((r) => setRuns(r || []))
      .catch(() => setRuns([]));
  }, [client]);

  useEffect(() => {
    load();
    // v108 — any import/sync/file run pings the panel so "Last updated"
    // shows the fresh, accurate result immediately
    const onPing = () => load();
    if (typeof window !== "undefined") window.addEventListener("arym-admin-imports-refresh", onPing);
    return () => {
      if (typeof window !== "undefined") window.removeEventListener("arym-admin-imports-refresh", onPing);
    };
  }, [load]);

  if (!runs) return <Skeleton className="h-12" />;
  const last = runs[0];
  if (!last) {
    return (
      <p className="rounded-md border border-dashed border-slate-200 px-3 py-3 text-center text-[11px] text-slate-400">
        Nothing imported yet for this client — the last import lands here with its real result.
      </p>
    );
  }
  const OUTCOME: Record<string, { label: string; cls: string }> = {
    ok: { label: "Imported", cls: "bg-emerald-100 text-emerald-700" },
    partial: { label: "Partial", cls: "bg-amber-100 text-amber-700" },
    failed: { label: "Failed", cls: "bg-red-100 text-red-600" },
    empty: { label: "Up to date", cls: "bg-slate-100 text-slate-500" },
  };
  const o = OUTCOME[last.outcome] || OUTCOME.empty;
  // v109 — ONE row: the client's LAST import and its accurate result. Ten
  // imports do not grow a list — the row simply moves forward in time.
  return (
    <div className="rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase", o.cls)}>{o.label}</span>
        <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-700">{last.source_label}</p>
        <p className="text-[10px] text-slate-500">
          {last.added} new · {last.updated} updated · {last.unchanged} unchanged{last.invalid ? ` · ${last.invalid} skipped` : ""}{last.duplicates ? ` · ${last.duplicates} duplicate` : ""}
        </p>
        <span className="shrink-0 text-[10px] font-semibold text-slate-500" title={new Date(last.at).toLocaleString()}>
          Last updated {formatDistanceToNow(new Date(last.at), { addSuffix: true })}
        </span>
      </div>
      {(last.invalid_reasons || []).length > 0 && (
        <p className="mt-1 text-[10px] text-red-500">
          Skipped: {last.invalid_reasons.join(" · ")}{last.invalid_reasons_total > last.invalid_reasons.length ? ` (+${last.invalid_reasons_total - last.invalid_reasons.length} more)` : ""}
        </p>
      )}
    </div>
  );
}

/** v123 — the client-wise cards' mini-tile labels — the dashboard's Assigned
 *  Clients DNA ("Subs / Onboarding / Placement") plus the user's add: Offers. */
const CLIENT_TILE_LABELS: Record<PipelineCardKey, string> = {
  submissions: "Subs",
  onboarding: "Onboarding",
  placements: "Placement",
  offers: "Offers",
};
/** v123 — the mini-tiles' colors — the dashboard's Assigned Clients palette
 *  (Subs amber · Onboarding violet · Placement emerald), Offers added in sky. */
const CLIENT_TILE_TONE: Record<PipelineCardKey, { bg: string; fg: string; label: string }> = {
  submissions: { bg: "bg-amber-50", fg: "text-amber-700", label: "text-amber-600/80" },
  onboarding: { bg: "bg-violet-50", fg: "text-violet-700", label: "text-violet-600/80" },
  placements: { bg: "bg-emerald-50", fg: "text-emerald-700", label: "text-emerald-600/80" },
  offers: { bg: "bg-sky-50", fg: "text-sky-700", label: "text-sky-600/80" },
};

export function AdminClients() {
  const { navigate } = useAppStore();
  const [clients, setClients] = useState<AdminClientRow[]>([]);
  const [loading, setLoading] = useState(true);
  // v94 — expandable rows: click a client to see its jobs + coversheet
  // + the integration status (read-only — only the super admin can change it)
  const [expanded, setExpanded] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // v95 — production CRUD: status filter, add/edit dialog, delete confirm,
  // coversheet upload/replace/remove and an inline client-notes editor
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused" | "archived">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [editTarget, setEditTarget] = useState<AdminClientRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminClientRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  // v97 — multi-page coversheet dialog (upload 2–3 pages + default tick)
  const [coverFor, setCoverFor] = useState<AdminClientRow | null>(null);
  const [coverDraft, setCoverDraft] = useState<{ id: string; file_name: string; data_url: string; is_default: boolean }[]>([]);
  const [coverSaving, setCoverSaving] = useState(false);
  // v98 — "Upload jobs" for THIS client (shared Add-Job dialog, client preset)
  const [uploadFor, setUploadFor] = useState<AdminClientRow | null>(null);
  // v99 — the sync preview (client + data); v111 — the legacy per-feed attach
  // dialog state was removed (email = the Email Source console; file = upload)
  const [preview, setPreview] = useState<{ client: string; clientLabel: string; data: FeedPreviewData } | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null); // `${client}|${kind}` in flight
  // v104 — the File/Feed dialog: upload → plan → mapping review → import
  const [fileFeedFor, setFileFeedFor] = useState<{ client: string; clientLabel: string } | null>(null);
  // v110 — the EMAIL AUTOMATION console (setup wizard + day-2 management)
  const [emailAutoFor, setEmailAutoFor] = useState<{ client: string; clientLabel: string } | null>(null);
  // v124 — the PIPELINE SNAPSHOT now lives INSIDE the unexpanded client tiles
  // (the org-wide cards block that sat above the tiles is GONE): the same
  // /admin/pipeline payload the Pipeline page uses, counted client-side
  // through the SHARED pipelineBucketOf + pipelineEntryAt so the tiles' numbers
  // can never disagree with the Pipeline page's cards. Display-ONLY — nothing
  // on this page is clickable through it and the expanded client view stays
  // byte-identical.
  const [snap, setSnap] = useState<AdminPipelineData | null>(null);
  const [snapPeriod, setSnapPeriod] = useState<"today" | "weekly" | "monthly">("today");
  // v125 — per-page for the tiles list (the Pipeline toolbar's Per page
  // select): 10 / 20 / 50, default 10, with a page state + snap-back to page 1
  // whenever the search / status filter / page size changes.
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);

  const load = useCallback(
    () =>
      apiFetch<AdminClientRow[]>("/api/v1/admin/clients")
        .then(setClients)
        .catch((e) => toast.error(e.message || "Failed to load clients"))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  // the snapshot's data: the org-wide pipeline payload (the SAME endpoint the
  // Pipeline page uses). On failure the tiles simply render without the
  // snapshot strip — everything else on the page is unaffected.
  useEffect(() => {
    apiFetch<AdminPipelineData>("/api/v1/admin/pipeline")
      .then(setSnap)
      .catch(() => setSnap(null));
  }, []);

  // v123 — the dashboard's "Assigned Clients" per-client stats (jobs count /
  // assigned-today / blended GM/hr / weekly GM) — the SAME clientSnapshot
  // endpoint + row shape the dashboard board renders. On failure the chips
  // simply hide; nothing else on the page depends on it.
  const [assigned, setAssigned] = useState<AdminAssignedClient[]>([]);
  useEffect(() => {
    apiFetch<{ clients: AdminAssignedClient[] }>("/api/v1/admin/client-snapshot")
      .then((r) => setAssigned(r.clients || []))
      .catch(() => setAssigned([]));
  }, []);

  const statusOf = (c: AdminClientRow) => c.status || "active";
  const filtered = clients.filter((c) => {
    if (statusFilter !== "all" && statusOf(c) !== statusFilter) return false;
    if (!q.trim()) return true;
    return `${c.client} ${c.client_id || ""}`.toLowerCase().includes(q.toLowerCase().trim());
  });
  const countOf = (s: string) => clients.filter((c) => statusOf(c) === s).length;

  // v125 — the tiles list pagination: clamp the page, slice the filtered rows
  // (filter / search / size changes snap back to page 1 via the effect).
  useEffect(() => {
    setPage(1);
  }, [q, statusFilter, perPage]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * perPage, safePage * perPage);

  function toggleExpand(c: AdminClientRow) {
    setExpanded((prev) => (prev === c.client ? null : c.client));
  }

  function openCreate() {
    setDialogMode("create");
    setEditTarget(null);
    setDialogOpen(true);
  }
  function openEdit(c: AdminClientRow) {
    setDialogMode("edit");
    setEditTarget(c);
    setDialogOpen(true);
  }

  /** Add / Edit save — the dialog stays open on error so nothing is retyped. */
  async function handleDialogSubmit(values: ClientFormValues) {
    setSaving(true);
    try {
      if (dialogMode === "create") {
        await apiFetch("/api/v1/admin/clients", { method: "POST", body: JSON.stringify(values) });
        // v97 — the coversheet pages picked inside the Add-Client dialog ride
        // along (full multi-page set + which page is the default)
        if (values.covers.length > 0) {
          await apiFetch("/api/v1/admin/clients/coversheet-files", {
            method: "POST",
            body: JSON.stringify({ client: values.name, files: values.covers }),
          });
        }
        toast.success(`${values.name} added to clients`);
        setDialogOpen(false);
        setExpanded(values.name);
        load();
      } else if (editTarget) {
        const rec = await apiFetch<{ name?: string }>("/api/v1/admin/clients", {
          method: "PATCH",
          body: JSON.stringify({ client: editTarget.client, ...values }),
        });
        toast.success("Client updated — jobs, coversheets and connections follow the rename");
        setDialogOpen(false);
        setExpanded(rec?.name || editTarget.client);
        load();
      }
    } catch (e: any) {
      toast.error(e.message || "Could not save the client");
    } finally {
      setSaving(false);
    }
  }

  /** Delete — blocked by the API while jobs point at the client (archive instead). */
  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch("/api/v1/admin/clients", { method: "DELETE", body: JSON.stringify({ client: deleteTarget.client }) });
      toast.success(`${deleteTarget.client} deleted`);
      setDeleteTarget(null);
      setExpanded(null);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not delete the client");
    } finally {
      setDeleting(false);
    }
  }

  /** Archive / restore — a soft state; archived clients drop to the bottom. */
  async function setStatus(c: AdminClientRow, status: "active" | "paused" | "archived") {
    try {
      await apiFetch("/api/v1/admin/clients", { method: "PATCH", body: JSON.stringify({ client: c.client, status }) });
      toast.success(status === "archived" ? `${c.client} archived` : status === "paused" ? `${c.client} paused` : `${c.client} restored`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not update the client");
    }
  }

  /** v97 — coversheet upload/REWRITE — a multi-page dialog: pick 2–3 pages of
   *  the same coversheet, tick which one is the default, save as one set. */
  function openCoverDialog(c: AdminClientRow) {
    setCoverFor(c);
    setCoverDraft(
      (c.coversheet?.files || []).map((f) => ({ id: f.id, file_name: f.file_name, data_url: "", is_default: f.is_default })),
    );
  }

  async function pickCoverPages(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (!picked.length) return;
    const pages = await Promise.all(
      picked.map(async (f, i) => ({
        id: `cp-${Date.now()}-${i}`,
        file_name: f.name,
        data_url: await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(r.error);
          r.readAsDataURL(f);
        }),
        is_default: false,
      })),
    );
    setCoverDraft((prev) => {
      const next = [...prev, ...pages].slice(0, 5);
      return next.some((p) => p.is_default) ? next : next.map((p, i) => ({ ...p, is_default: i === 0 }));
    });
  }

  async function saveCoverSet() {
    if (!coverFor) return;
    if (!coverDraft.length) {
      toast.error("Add at least one coversheet page");
      return;
    }
    if (!coverDraft.some((p) => p.is_default)) {
      toast.error("Tick which page is the default");
      return;
    }
    setCoverSaving(true);
    try {
      const d = await apiFetch<{ pages: number; default: string }>("/api/v1/admin/clients/coversheet-files", {
        method: "POST",
        body: JSON.stringify({ client: coverFor.client, files: coverDraft }),
      });
      toast.success(`Coversheet rewritten for ${coverFor.client} — ${d.pages} page${d.pages === 1 ? "" : "s"}, default: ${d.default}`);
      setCoverFor(null);
      load();
    } catch (e: any) {
      toast.error(e.message || "Coversheet upload failed");
    } finally {
      setCoverSaving(false);
    }
  }

  async function removeCoversheet(c: AdminClientRow) {
    try {
      await apiFetch("/api/v1/admin/clients/coversheet", { method: "DELETE", body: JSON.stringify({ client: c.client }) });
      toast.success(`Coversheet removed from ${c.client}`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not remove the coversheet");
    }
  }

  /** v95 — inline client-notes editor REMOVED in v98 (user: notes hata do) —
   *  the expanded tile is now connections + details + contacts + coversheet
   *  plus the "Upload jobs" action. */

  /** v99 — SYNC one attached feed: extract → PREVIEW (nothing imports until
   *  the admin ticks rows in the preview dialog and hits Import). */
  async function syncFeed(c: AdminClientRow, kind: FeedKind) {
    const key = `${c.client}|${kind}`;
    setSyncing(key);
    try {
      const data = await apiFetch<FeedPreviewData>("/api/v1/admin/clients/feeds/preview", {
        method: "POST",
        body: JSON.stringify({ client: c.client, feed: kind }),
      });
      setPreview({ client: c.client, clientLabel: c.display_name || c.client, data });
    } catch (e: any) {
      toast.error(e.message || "Sync failed");
    } finally {
      setSyncing(null);
    }
  }

  /** v110 — EMAIL AUTOMATION Sync Now: processes every pending email of the
   *  client's automation source through the shared pipeline. */
  async function emailSyncNow(c: AdminClientRow) {
    const key = `${c.client}|email_auto`;
    setSyncing(key);
    try {
      const r = await apiFetch<{ message: string; polled: number }>("/api/v1/admin/email/sync", {
        method: "POST",
        body: JSON.stringify({ client: c.job_list_name || c.display_name || c.client }),
      });
      toast.success(r.message || "Email sync complete", { description: r.polled ? undefined : "No pending emails — the schedule advanced." });
      pingRecentImports();
      load();
    } catch (e: any) {
      toast.error(e.message || "Email sync failed");
    } finally {
      setSyncing(null);
    }
  }

  /** v99 — DETACH a feed (attach it again any time). */
  async function detachFeed(c: AdminClientRow, kind: FeedKind) {
    const meta = FEED_META.find((m) => m.kind === kind)!;
    try {
      await apiFetch("/api/v1/admin/clients/feeds", {
        method: "POST",
        body: JSON.stringify({ client: c.client, feeds: { [kind]: { enabled: false } } }),
      });
      toast.success(`${meta.label} detached from ${c.display_name || c.client}`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not detach the feed");
    }
  }

  /** v99 — import the TICKED preview rows as real jobs (v104 — through the
   *  shared pipeline: same Job IDs now UPDATE instead of duplicating). */
  async function importPreview(selected: FeedJobDraft[]) {
    if (!preview) return;
    try {
      const res = await apiFetch<{ created: number; label: string; added?: number; updated?: number; invalid?: number; duplicates?: number; duplicate_ref?: boolean }>('/api/v1/admin/clients/feeds/import', {
        method: "POST",
        body: JSON.stringify({ client: preview.client, feed: preview.data.feed, jobs: selected }),
      });
      if (res.duplicate_ref) {
        toast.info("Duplicate delivery — already processed", { description: "Nothing was imported twice." });
      } else {
        const parts = [`${res.added ?? res.created} new`, res.updated ? `${res.updated} updated` : "", res.invalid ? `${res.invalid} invalid` : ""].filter(Boolean).join(" · ");
        toast.success(`${parts || "0 new"} via ${res.label} — jobs list updated`);
      }
      pingRecentImports();
      setPreview(null);
      load();
    } catch (e: any) {
      toast.error(e.message || "Import failed");
    }
  }

  function ConnChip({ on, label }: { on: boolean; label: string }) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
          on ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-400"
        )}
        title={on ? `${label} attached — sync from the expanded view` : `${label} not attached`}
      >
        <span className={cn("inline-block h-1.5 w-1.5 rounded-full", on ? "bg-emerald-500" : "bg-slate-300")} />
        {label}
      </span>
    );
  }

  const STATUS_CHIP: Record<string, string> = {
    active: "border-emerald-200 bg-emerald-50 text-emerald-700",
    paused: "border-amber-200 bg-amber-50 text-amber-700",
    archived: "border-slate-200 bg-slate-100 text-slate-500",
  };
  const FILTERS: { key: "all" | "active" | "paused" | "archived"; label: string }[] = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "paused", label: "Paused" },
    { key: "archived", label: "Archived" },
  ];

  // v121 — the snapshot's windowing (the SAME windows the overview momentum
  // uses): today = the LOCAL calendar day, weekly = rolling 7 days, monthly =
  // rolling 30 days. The entry date comes from pipelineEntryAt — submissions:
  // the submitted day · offers: the day the offer landed · onboarding: last
  // pipeline activity · placements: the assignment start date.
  const snapItems = snap?.columns.flatMap((c) => c.items) || [];
  const snapInWindow = (iso?: string | null): boolean => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return false;
    if (snapPeriod === "today") return snapDayKey(new Date(t)) === snapDayKey(new Date());
    const days = snapPeriod === "weekly" ? 7 : 30;
    return t >= Date.now() - days * 86400000 && t <= Date.now() + 60000;
  };
  return (
    <div>
      <PageHeader title="Clients" subtitle="The book of business — add, edit, pause or archive clients; jobs, coversheets and connections attach to each row" icon={Building2} />

      {/* v124 — the "Pipeline snapshot" cards block and the "Assigned clients"
          cards board that used to sit here are REMOVED (user: "ye hta de
          clients wale page se") — their information now lives INSIDE the
          unexpanded client tiles below. */}
      {/* v126 — LAYOUT (user): Add client + the All / Active / Paused /
          Archived chips share ONE line; the search bar is stretched wide
          (flex-1) so no dead space sits between it and the Today / Weekly /
          Monthly + Per page group inside the card. */}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setStatusFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                statusFilter === f.key
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
              )}
            >
              {f.label}
              <span className={cn("ml-1.5 font-bold", statusFilter === f.key ? "text-emerald-100" : "text-slate-400")}>
                {f.key === "all" ? clients.length : countOf(f.key)}
              </span>
            </button>
          ))}
        </div>
        <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" /> Add client
        </Button>
      </div>

      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          {/* v125/v126 — the card's top row: a BIG search bar left (it
              stretches to fill the row — no dead gap in the middle); the
              Today / Weekly / Monthly window pills (they govern the snapshot
              tiles inside the client rows — TODAY the default, hidden if the
              snapshot payload failed) + the Per page select (10 / 20 / 50,
              the Pipeline toolbar's own control) on the RIGHT. */}
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3">
            <div className="relative w-full sm:w-auto sm:min-w-0 sm:flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients…" className="h-10 w-full pl-9" />
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {snap &&
                ([
                  ["today", "Today"],
                  ["weekly", "Weekly"],
                  ["monthly", "Monthly"],
                ] as const).map(([p, label]) => (
                  <button
                    key={p}
                    onClick={() => setSnapPeriod(p)}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors",
                      snapPeriod === p
                        ? "bg-slate-900 text-white shadow-sm"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100",
                    )}
                  >
                    {label}
                  </button>
                ))}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-muted-foreground hidden sm:inline">Per page</span>
                <Select value={String(perPage)} onValueChange={(v) => setPerPage(parseInt(v))}>
                  <SelectTrigger className="h-8 w-20 bg-white text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[10, 20, 50].map((s) => (
                      <SelectItem key={s} value={String(s)}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pageItems.map((c) => {
                const isExp = expanded === c.client;
                const status = statusOf(c);
                // v124 — the dashboard's assigned-clients row for THIS client
                // (GM / jobs / assigned-today / weekly-GM chips) — hidden when
                // the snapshot has no row for it.
                const aRow = assigned.find((a) => a.client === c.client);
                return (
                  <div key={c.client}>
                    <button
                      className={cn("flex w-full flex-wrap items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50/70", status === "archived" && "opacity-70")}
                      onClick={() => toggleExpand(c)}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[11px] font-bold text-slate-700">
                        {(c.display_name || c.client).slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        {/* v97 — official name only (no counts, no client ID on the tile) */}
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                          {c.display_name || c.client}
                          <span className={cn("rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide", STATUS_CHIP[status])}>
                            {status}
                          </span>
                          {c.job_list_name && c.display_name && c.job_list_name.toLowerCase() !== c.display_name.toLowerCase() && (
                            <span className="text-[10px] font-medium text-slate-400">In job list: {c.job_list_name}</span>
                          )}
                        </p>
                        {/* v97 — the tile reads like a connection panel: last sync + what's attached + any fault */}
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          <span>
                            {c.integrations?.last_sync_at
                              ? `Last sync ${formatDistanceToNow(new Date(c.integrations.last_sync_at), { addSuffix: true })}`
                              : "Never synced"}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span>
                            {(c.contacts?.length || 0) > 0
                              ? `${c.contacts!.length} contact${c.contacts!.length === 1 ? "" : "s"}`
                              : "No contacts"}
                          </span>
                          {(c.integrations?.faults || []).length > 0 && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                                <AlertTriangle className="h-3 w-3" /> {c.integrations!.faults![0]}
                                {c.integrations!.faults!.length > 1 ? ` +${c.integrations!.faults!.length - 1}` : ""}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      {/* v124 — the snapshot tiles moved INSIDE the unexpanded
                          tile (the boards above are gone): the SAME four
                          mini-tiles the dashboard renders (Subs / Onboarding /
                          Placement / Offers) counted through the SAME snap
                          payload / resolvers / window, plus the dashboard's
                          GM / jobs / assigned-today / weekly-GM chips. Hidden
                          while EXPANDED so the expanded view stays
                          byte-identical. Display-ONLY. */}
                      {!isExp && snap && (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="grid grid-cols-4 gap-1.5">
                            {CLIENTS_CARD_ORDER.map((k) => {
                              const n = snapItems.filter(
                                (i) => i.client === c.client && pipelineBucketOf(i, k, null) && snapInWindow(pipelineEntryAt(i, k)),
                              ).length;
                              return (
                                <div key={k} className={cn("min-w-[54px] rounded-lg px-2 py-1 text-center", CLIENT_TILE_TONE[k].bg)}>
                                  <p className={cn("text-sm font-bold leading-tight", CLIENT_TILE_TONE[k].fg)}>{n}</p>
                                  <p className={cn("text-[9px] font-semibold uppercase tracking-wide leading-tight", CLIENT_TILE_TONE[k].label)}>
                                    {CLIENT_TILE_LABELS[k]}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                          {aRow && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[10px] font-bold",
                                  aRow.gm_hr == null ? "bg-slate-100 text-slate-500" : "bg-emerald-50 text-emerald-700",
                                )}
                              >
                                <DollarSign className="h-3 w-3" />
                                GM {aRow.gm_hr != null ? `$${aRow.gm_hr.toFixed(2)}/hr` : "—"}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                <Briefcase className="h-3 w-3 text-slate-400" /> {aRow.jobs_count} jobs
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                                <CalendarClock className="h-3 w-3" /> {aRow.jobs_assigned_today} assigned today
                              </span>
                              {(aRow.weekly_gm || 0) > 0 && (
                                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  ${aRow.weekly_gm.toLocaleString()}/wk GM
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {/* v111 — the collapsed tile: ONE green "API" badge when
                          the API integration is attached (added by the Super
                          Admin), ONE "Email" badge for the single email
                          surface (the Email Source — or a legacy thread
                          record, read safely until it is migrated), plus
                          File/Feed. No pull/push rows, no second email card. */}
                      {(() => {
                        const apiOn = apiIntegrationOn(c.feeds);
                        const emailOn = !!c.feeds && (c.feeds.email_automation?.configured || c.feeds.email_thread.enabled);
                        const attached = FEED_META.filter((m) => feedEnabled(c.feeds, m.kind));
                        if (!apiOn && !emailOn && !attached.length) {
                          return <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-400">No feeds attached</span>;
                        }
                        return (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {apiOn && <ConnChip on label="API" />}
                            {emailOn && <ConnChip on label="Email" />}
                            {attached.map((m) => (
                              <ConnChip key={m.kind} on label={m.chip} />
                            ))}
                          </div>
                        );
                      })()}
                      {/* v97 — the coversheet is THE green indicator on the tile */}
                      {c.coversheet ? (
                        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5">
                          <FileCheck2 className="h-4 w-4 text-emerald-600" />
                          <div className="text-left">
                            <p className="max-w-[200px] truncate text-xs font-semibold text-emerald-800">{c.coversheet.file_name}</p>
                            <p className="text-[10px] text-emerald-600">
                              coversheet · {c.coversheet.pages || 1} page{(c.coversheet.pages || 1) === 1 ? "" : "s"}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <span className="rounded-lg border border-dashed border-slate-200 px-3 py-1.5 text-xs text-slate-400">No coversheet</span>
                      )}
                      <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", isExp && "rotate-180")} />
                    </button>

                    {isExp && (
                      <div className="border-t border-slate-100 bg-slate-50/40">
                        {/* v95/v97 — client action bar (coversheet = multi-page edit) */}
                        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
                          <Button size="sm" variant="outline" className="h-8" onClick={() => openEdit(c)}>
                            <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit client
                          </Button>
                          <Button size="sm" variant="outline" className="h-8" onClick={() => openCoverDialog(c)}>
                            <Upload className="mr-1.5 h-3.5 w-3.5" /> {c.coversheet ? "Edit coversheet" : "Upload coversheet"}
                          </Button>
                          {/* v112 — "Add jobs" = the shared Add-Job dialog (Excel
                              upload with mapping / manual add). "Set email feed"
                              opens the ONE email console (setup + Job Feed). */}
                          <Button size="sm" variant="outline" className="h-8" onClick={() => setUploadFor(c)}>
                            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Add jobs
                          </Button>
                          <Button size="sm" variant="outline" className="h-8 border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => setEmailAutoFor({ client: c.job_list_name || c.display_name || c.client, clientLabel: c.display_name || c.client })}>
                            <Mailbox className="mr-1.5 h-3.5 w-3.5" /> Set email feed
                          </Button>
                          <div className="flex-1" />
                          {status === "archived" ? (
                            <Button size="sm" variant="outline" className="h-8" onClick={() => setStatus(c, "active")}>
                              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Restore
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-8" onClick={() => setStatus(c, "archived")}>
                              <Archive className="mr-1.5 h-3.5 w-3.5" /> Archive
                            </Button>
                          )}
                          {c.jobs === 0 && (
                            <Button size="sm" variant="outline" className="h-8 border-red-200 text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(c)}>
                              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
                            </Button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-4 px-4 py-4 md:grid-cols-2">
                          {/* v112 — JOB FEEDS is now a pure STATUS list: every
                              connected thing (API · Email feed · File / Feed) with
                              its state and last-sync time. All SETUP lives in the
                              action bar above (Add jobs · Set email feed). */}
                          <div className="rounded-lg border border-slate-200 bg-white p-3 md:col-span-2">
                            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-slate-700">Job feeds — what&apos;s connected</p>
                              <span className="text-[10px] text-muted-foreground">
                                Last sync {c.feeds?.last_sync_at ? formatDistanceToNow(new Date(c.feeds.last_sync_at), { addSuffix: true }) : "never"}
                              </span>
                            </div>
                            <div className="space-y-1.5">
                              {/* v112 — API row (read-only): the admin never configures
                                  it — the Super Admin owns it; the tile shows its state. */}
                              {apiIntegrationOn(c.feeds) && (
                                <div className="rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-2">
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white">
                                      <KeyRound className="h-3.5 text-slate-600" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                                        Client API
                                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">Connected</span>
                                      </p>
                                      <p className="truncate text-[10px] text-slate-400">Managed on our side — nothing to configure</p>
                                    </div>
                                  </div>
                                </div>
                              )}
                              {/* v112 — EMAIL row: the ONE email surface (was the
                                  right-hand card). Connected state + last received /
                                  processed + Sync now + Manage. */}
                              {c.feeds?.email_automation?.configured ? (
                                <div className="rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-2">
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white">
                                      <Mail className="h-3.5 text-slate-600" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                                        Email feed
                                        <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-bold",
                                          c.feeds.email_automation.connected && c.feeds.email_automation.enabled
                                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                            : "border-amber-200 bg-amber-50 text-amber-700")}>
                                          {c.feeds.email_automation.enabled ? (c.feeds.email_automation.connected ? "Connected" : "Needs connection") : "Paused"}
                                        </span>
                                        {(c.feeds.email_automation.held > 0 || c.feeds.email_automation.pending > 0) && (
                                          <span className="rounded-full border border-violet-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-violet-700">
                                            Job Feed: {c.feeds.email_automation.held ? `${c.feeds.email_automation.held} file${c.feeds.email_automation.held === 1 ? "" : "s"} need approval` : `${c.feeds.email_automation.pending} email${c.feeds.email_automation.pending === 1 ? "" : "s"} waiting`}
                                          </span>
                                        )}
                                      </p>
                                      <p className="truncate text-[10px] text-slate-400">
                                        {c.feeds.email_automation.method === "forwarding" ? "Forwarding to ARYM" : "Mailbox connected"}
                                        {(c.feeds.email_automation.senders || []).length ? ` · from ${(c.feeds.email_automation.senders || []).slice(0, 3).join(", ")}${(c.feeds.email_automation.senders || []).length > 3 ? "…" : ""}` : ""}
                                      </p>
                                    </div>
                                    <div className="hidden shrink-0 text-right sm:block">
                                      <p className="text-[10px] text-slate-400">
                                        Last email {c.feeds.email_automation.last_received_at ? formatDistanceToNow(new Date(c.feeds.email_automation.last_received_at), { addSuffix: true }) : "—"}
                                      </p>
                                      <p className="text-[9px] text-slate-300">
                                        Last processed {c.feeds.email_automation.last_processed_at ? formatDistanceToNow(new Date(c.feeds.email_automation.last_processed_at), { addSuffix: true }) : "—"}
                                      </p>
                                    </div>
                                    <Button size="sm" variant="outline" className="h-7 shrink-0 text-[11px]" disabled={syncing === `${c.client}|email_auto`} onClick={() => emailSyncNow(c)}>
                                      {syncing === `${c.client}|email_auto` ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />} Sync now
                                    </Button>
                                    <Button size="sm" variant="outline" className="h-7 shrink-0 text-[11px]" onClick={() => setEmailAutoFor({ client: c.job_list_name || c.display_name || c.client, clientLabel: c.display_name || c.client })}>
                                      <Pencil className="mr-1 h-3 w-3" /> Manage
                                    </Button>
                                  </div>
                                </div>
                              ) : feedEnabled(c.feeds, "email_thread") ? (
                                /* legacy record, read safely — never deleted;
                                   the ONE setup path forward is "Set email feed" */
                                <div className="rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-2">
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white">
                                      <Mail className="h-3.5 text-slate-600" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[12px] font-semibold text-slate-800">
                                        Email
                                        <span className="ml-1.5 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-slate-500">Managed by the ARYM team</span>
                                      </p>
                                      <p className="truncate text-[10px] text-slate-400">Legacy record — set up the email feed to manage it yourself</p>
                                    </div>
                                    <Button size="sm" variant="outline" className="h-7 shrink-0 text-[11px]" onClick={() => setEmailAutoFor({ client: c.job_list_name || c.display_name || c.client, clientLabel: c.display_name || c.client })}>
                                      Set up
                                    </Button>
                                  </div>
                                </div>
                              ) : null}
                              {FEED_META.filter((m) => feedEnabled(c.feeds, m.kind)).map((m) => {
                                  const FIcon = feedIconOf(m.kind);
                                  const sync = c.feeds?.feed_sync?.[m.kind];
                                  const st = c.feeds?.source_state?.[m.kind];
                                  const review = !!st?.mapping_review;
                                  // v108 — the FOUR plain states the Agency Admin reads:
                                  // Mapping review required → Needs attention → Connected →
                                  // Not configured (attached but the first import/test has
                                  // not succeeded yet — honest, no fake green).
                                  const statusChip = review
                                    ? { label: "Mapping review required", cls: "border-violet-200 bg-violet-50 text-violet-700" }
                                    : st?.last_error
                                      ? { label: "Needs attention", cls: "border-amber-200 bg-amber-50 text-amber-700" }
                                      : st?.last_success || st?.last_attempt
                                        ? { label: "Connected", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" }
                                        : { label: "Not configured", cls: "border-slate-200 bg-slate-50 text-slate-500" };
                                  return (
                                    <div key={m.kind} className={cn("rounded-md border px-2.5 py-2", review ? "border-violet-200 bg-violet-50/50" : "border-slate-100 bg-slate-50/60")}>
                                      <div className="flex flex-wrap items-center gap-2.5">
                                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white">
                                          <FIcon className="h-3.5 text-slate-600" />
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                                            {m.label}
                                            <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-bold", statusChip.cls)}>{statusChip.label}</span>
                                            {st?.last_test && (
                                              <span
                                className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-semibold", st.last_test.ok ? "border-emerald-200 bg-white text-emerald-700" : "border-red-200 bg-white text-red-600")}
                                title={`Last test ${formatDistanceToNow(new Date(st.last_test.at), { addSuffix: true })} — ${st.last_test.message}`}
                                              >
                                {st.last_test.ok ? "Test passed" : "Test failed"}
                                              </span>
                                            )}
                                          </p>
                                          <p className="truncate text-[10px] text-slate-400" title={feedSummaryOf(c.feeds, m.kind)}>{feedSummaryOf(c.feeds, m.kind)}</p>
                                        </div>
                                        <div className="hidden shrink-0 text-right sm:block">
                                          <p className="text-[10px] text-slate-400">
                                            {sync?.at ? `Synced ${formatDistanceToNow(new Date(sync.at), { addSuffix: true })}` : st?.last_success ? `Last import ${formatDistanceToNow(new Date(st.last_success), { addSuffix: true })}` : "Never synced"}
                                          </p>
                                          {sync && <p className="text-[9px] text-slate-300">{sync.imported} imported of {sync.found} found</p>}
                                          {st?.last_attempt && (
                                            <p className="text-[9px] text-slate-300">Last attempt {formatDistanceToNow(new Date(st.last_attempt), { addSuffix: true })}</p>
                                          )}
                                        </div>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-7 shrink-0 text-[11px]"
                                          disabled={syncing === `${c.client}|${m.kind}`}
                                          onClick={() => (
                                            m.kind === "file_feed"
                                              ? setFileFeedFor({ client: c.job_list_name || c.display_name || c.client, clientLabel: c.display_name || c.client })
                                              : syncFeed(c, m.kind)
                                          )}
                                        >
                                          {syncing === `${c.client}|${m.kind}`
                                            ? <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                            : <RefreshCw className="mr-1 h-3 w-3" />}
                                          {m.kind === "file_feed" ? "Upload file" : "Sync"}
                                        </Button>
                                        {/* v100 — API/webhook have nothing to edit (managed on
                                            our side); v108 — email feeds are attach-only too;
                                            File/Feed keeps its mapping review */}
                                        {m.kind === "file_feed" && (
                                          <button
                                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white hover:text-slate-700"
                                            title="Review field mapping"
                                            onClick={() => setFileFeedFor({ client: c.job_list_name || c.display_name || c.client, clientLabel: c.display_name || c.client })}
                                          >
                                            <Pencil className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                        <button
                                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white hover:text-red-600"
                                          title={`Detach ${m.label}`}
                                          onClick={() => detachFeed(c, m.kind)}
                                        >
                                          <Unlink className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                      {(st?.last_error || review) && (
                                        <p className={cn("mt-1.5 rounded px-2 py-1 text-[10px] font-medium", review ? "bg-violet-100/70 text-violet-700" : "bg-red-50 text-red-600")}>
                                          {review
                                            ? "The source's structure changed — approve the updated column mapping before importing. Nothing has been mis-mapped."
                                            : st!.last_error}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                                {!apiIntegrationOn(c.feeds) && !c.feeds?.email_automation?.configured && !feedEnabled(c.feeds, "email_thread") && !FEED_META.some((m) => feedEnabled(c.feeds, m.kind)) && (
                                  <p className="rounded-md border border-dashed border-slate-200 px-2.5 py-3 text-center text-[11px] text-slate-400">
                                    Nothing connected yet — use &quot;Set email feed&quot; or &quot;Add jobs&quot; above.
                                  </p>
                                )}
                                {(c.feeds?.faults || []).length > 0 && (
                                  <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700">
                                    <AlertTriangle className="mr-1 inline h-3 w-3" />
                                    {c.feeds!.faults.join(" · ")}
                                  </p>
                                )}
                            </div>
                          </div>

                          {/* v112 — LAST UPDATED: the client's most recent
                              import and its accurate result (new / updated /
                              unchanged / skipped with reasons). A single row
                              that moves forward — never a growing list. */}
                          <div className="rounded-lg border border-slate-200 bg-white p-3 md:col-span-2">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-bold text-slate-700">Last updated</p>
                                <span className="text-[10px] text-muted-foreground">latest import only · sandbox browser data</span>
                              </div>
                              <RecentImportsList client={c.job_list_name || c.display_name || c.client} />
                          </div>

                          {/* v112 — the expanded tile = action bar (Edit client ·
                              Upload coversheet · Add jobs · Set email feed) →
                              Job feeds (status) → Last updated → Details ·
                              Contacts → Coversheet (only when present) */}
                          <div className="rounded-lg border border-slate-200 bg-white p-3">
                            <p className="mb-2 text-xs font-bold text-slate-700">Details</p>
                            <dl className="space-y-1.5 text-[13px]">
                              <div className="flex items-start justify-between gap-2">
                                <dt className="text-slate-400">Status</dt>
                                <dd><span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", STATUS_CHIP[status])}>{status}</span></dd>
                              </div>
                              <div className="flex items-start justify-between gap-2">
                                <dt className="text-slate-400">In job list as</dt>
                                <dd className="max-w-[170px] truncate text-right font-medium text-slate-700">{c.job_list_name || c.client}</dd>
                              </div>
                              <div className="flex items-start justify-between gap-2">
                                <dt className="text-slate-400">Website</dt>
                                <dd className="max-w-[180px] truncate font-medium text-slate-700">{c.website || "—"}</dd>
                              </div>
                            </dl>
                          </div>

                          <div className="rounded-lg border border-slate-200 bg-white p-3">
                            <p className="mb-2 text-xs font-bold text-slate-700">Contacts</p>
                            {(c.contacts || []).length ? (
                              <ul className="space-y-2">
                                {c.contacts!.map((ct) => (
                                  <li key={ct.id} className="rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-1.5">
                                    <p className="text-[13px] font-semibold text-slate-800">
                                      {ct.name || "Unnamed"}{ct.role ? <span className="ml-1.5 text-[11px] font-medium text-slate-500">· {ct.role}</span> : null}
                                    </p>
                                    <p className="flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                                      {ct.email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{ct.email}</span>}
                                      {ct.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{ct.phone}</span>}
                                    </p>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-[11px] text-slate-400">No contacts yet — add them via Edit client.</p>
                            )}
                          </div>

                          {c.coversheet && (
                            <div className="rounded-lg border border-slate-200 bg-white p-3 md:col-span-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-slate-700">Coversheet</p>
                                <Button size="sm" variant="ghost" className="h-7 text-[11px] text-red-600 hover:text-red-700" onClick={() => removeCoversheet(c)}>
                                  <Trash2 className="mr-1 h-3 w-3" /> Remove
                                </Button>
                              </div>
                              {(c.coversheet.files || []).length > 0 ? (
                                <ul className="mt-1.5 grid gap-1 md:grid-cols-2">
                                  {c.coversheet.files!.map((f, i) => (
                                    <li key={f.id} className="flex items-center gap-1.5 text-[11px] text-slate-600">
                                      <FileText className="h-3 w-3 shrink-0 text-slate-400" />
                                      <span className="min-w-0 flex-1 truncate">Page {i + 1} · {f.file_name}</span>
                                      {f.is_default && <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">DEFAULT</span>}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="mt-1 break-words text-[11px] text-slate-500">{c.coversheet.file_name}</p>
                              )}
                              <p className="text-[10px] text-slate-400">uploaded {format(new Date(c.coversheet.uploaded_at), "MMM d, yyyy")} · {c.coversheet.uploaded_by.split("@")[0]}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {!filtered.length && <p className="py-10 text-center text-sm text-muted-foreground">No clients match &ldquo;{q}&rdquo;</p>}
            </div>
          )}
          {/* v125 — the per-page footer: only when the rows actually overflow
              one page — the Pipeline-style "Showing X–Y of Z" + Previous / Next. */}
          {!loading && totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
              <span className="text-xs text-muted-foreground">
                Showing {(safePage - 1) * perPage + 1}–{Math.min(safePage * perPage, filtered.length)} of {filtered.length}
              </span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="h-8" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))}>
                  Previous
                </Button>
                <span className="text-xs font-semibold text-slate-600">Page {safePage} of {totalPages}</span>
                <Button size="sm" variant="outline" className="h-8" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* v97 — add / edit client */}
      <ClientFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        mode={dialogMode}
        busy={saving}
        initial={
          dialogMode === "edit" && editTarget
            ? {
                name: editTarget.client,
                job_list_name: editTarget.job_list_name || "",
                website: editTarget.website || "",
                // v147 — the client's MSP fee prefills from its record
                msp_fee_pct: editTarget.msp_fee_pct != null ? String(editTarget.msp_fee_pct) : "",
                status: (editTarget.status || "active") as ClientFormValues["status"],
                contacts: (editTarget.contacts || []).map((ct) => ({ id: ct.id, name: ct.name, role: ct.role, email: ct.email, phone: ct.phone })),
              }
            : undefined
        }
        onSubmit={handleDialogSubmit}
      />

      {/* v98 — Upload jobs for THIS client: the shared Add-Job dialog with the
          client preset (imported rows without a client + the manual form both
          land on this client). "Add New Job" opens the job form pre-filled. */}
      <AddJobDialog
        open={!!uploadFor}
        onOpenChange={(v) => !v && setUploadFor(null)}
        defaultClient={uploadFor ? uploadFor.job_list_name || uploadFor.display_name || uploadFor.client : undefined}
        onNavigateCreate={() =>
          navigate("job-create", uploadFor ? { client: uploadFor.job_list_name || uploadFor.display_name || uploadFor.client } : undefined)
        }
        onImported={() => {
          setUploadFor(null);
          pingRecentImports(); // v109 — the Last-updated panel must show the fresh run
          load();
        }}
      />

      {/* v111 — the legacy ClientFeedDialog (email_thread attach) was REMOVED:
          the ONE email surface is the EmailAutomationDialog below */}

      {/* v111 — the EMAIL console: simple setup (OAuth + domains) + day-2
          management (Job Feed, approvals, history) */}
      <EmailAutomationDialog
        open={!!emailAutoFor}
        onOpenChange={(v) => !v && setEmailAutoFor(null)}
        client={emailAutoFor?.client || ""}
        clientLabel={emailAutoFor?.clientLabel || ""}
        onSaved={() => { load(); pingRecentImports(); }}
      />

      {/* v99 — the sync PREVIEW: extracted job orders, tick → import */}
      <ClientFeedPreviewDialog preview={preview} onClose={() => setPreview(null)} onImport={importPreview} />

      {/* v109 — FILE / FEED runs through the SAME dialog box as the Excel
          upload (AddJobDialog in feed mode): fingerprint → saved mapping →
          versioned approval → shared pipeline. No second upload dialog. */}
      <AddJobDialog
        open={!!fileFeedFor}
        onOpenChange={(v) => !v && setFileFeedFor(null)}
        defaultClient={fileFeedFor ? fileFeedFor.client : undefined}
        fileFeed={fileFeedFor || undefined}
        onNavigateCreate={() => {}}
        onImported={() => {
          setFileFeedFor(null);
          pingRecentImports(); // v109 — the Last-updated panel must show the fresh run
          load();
        }}
      />

      {/* v97 — multi-page coversheet dialog: 2–3 files form ONE coversheet,
          each page can be ticked as the default; saving REWRITES the set */}
      <Dialog open={!!coverFor} onOpenChange={(v) => !v && setCoverFor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{coverFor?.coversheet ? "Edit coversheet" : "Upload coversheet"} — {coverFor?.display_name || coverFor?.client}</DialogTitle>
            <DialogDescription>
              A coversheet can be 2–3 pages (page 1, page 2…). Upload every page, tick the one that is the default, and save — this rewrites the whole set.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" /> Add pages (PDF / DOC)
              <input type="file" accept=".pdf,.doc,.docx" multiple className="hidden" onChange={pickCoverPages} />
            </label>
            {coverDraft.length > 0 ? (
              <div className="space-y-1.5">
                {coverDraft.map((p, i) => (
                  <div key={p.id} className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/40 px-2.5 py-1.5">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-700" title={p.file_name}>
                      Page {i + 1} · {p.file_name}
                    </span>
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                      <Checkbox
                        checked={p.is_default}
                        onCheckedChange={() => setCoverDraft((prev) => prev.map((x) => ({ ...x, is_default: x.id === p.id })))}
                        className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                      />
                      Make this default
                    </label>
                    <Button
                      variant="ghost" size="icon"
                      className="h-6 w-6 shrink-0 text-slate-400 hover:text-red-600"
                      aria-label="Remove page"
                      onClick={() =>
                        setCoverDraft((prev) => {
                          const next = prev.filter((x) => x.id !== p.id);
                          return next.some((x) => x.is_default) || !next.length ? next : next.map((x, idx) => ({ ...x, is_default: idx === 0 }));
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">
                No pages yet — pick 1 to 5 files. Existing pages are replaced when you save.
              </p>
            )}
          </div>
          <DialogFooter className="mt-2">
            <Button variant="outline" onClick={() => setCoverFor(null)} disabled={coverSaving}>Cancel</Button>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={saveCoverSet} disabled={coverSaving}>
              {coverSaving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
              Save coversheet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v95 — delete confirm (only offered for job-less clients) */}
      <Dialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleteTarget?.client}?</DialogTitle>
            <DialogDescription>
              This removes the client record, its coversheet and its connection config. Clients with jobs cannot be deleted — archive them instead.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button>
            <Button className="bg-red-600 text-white hover:bg-red-700" onClick={confirmDelete} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              Delete client
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. v87 — REPORTS                                                    */
/* ------------------------------------------------------------------ */

/**
 * v142 — REPORTS DATA CONTRACT (the wire shape of GET /api/v1/admin/reports).
 * The v87 keys (totals / funnel / by_stage / weeks / per_recruiter /
 * per_client) keep their names and shapes; every section below is additive.
 * Money fields are OPTIONAL on rows: the API strips them when the viewer's
 * Deal Sheets (financial) permission is off — the UI renders "Restricted".
 */
interface AdminReportsData {
  // v87 contract
  totals: {
    submissions: number; interviews: number; offers: number; placed: number; gm_profit: number; avg_gm: number;
    // v142 additive
    placements_started: number; gross_spread_saved: number; active_jobs: number; active_recruiters: number; active_clients: number; outreach_total: number;
    sub_to_interview_pct: number; interview_to_offer_pct: number; offer_to_placement_pct: number;
    prev: { submissions: number; interviews: number; offers: number; placements_started: number; gross_spread_saved: number } | null;
    delta: { submissions: number | null; placements_started: number | null; gross_spread_saved: number | null } | null;
  };
  funnel: { submissions: number; interviews: number; offers: number; placed: number; conv_interview: number; conv_offer: number; conv_placed: number };
  by_stage: { stage: string; label: string; count: number }[];
  weeks: { week_start: string; count: number }[];
  per_recruiter: any[];
  per_client: any[];
  // v142 sections
  period: { key: string; label: string; prev_label: string | null; start: string | null; end: string; prev_start: string | null; prev_end: string | null; tz_note: string };
  generated_at: string;
  financials_allowed: boolean;
  scope_note: string;
  filters_used: Record<string, string | null>;
  placements_weeks: { week_start: string; count: number }[];
  overview: { rows: { key: string; label: string; current: number; previous: number | null; delta_pct: number | null }[]; conversions: { sub_to_interview: number; interview_to_placement: number; offer_to_placement: number } };
  managers: any[];
  jobs: any;
  pipeline: any;
  financial: any;
  activity: any;
  // v143 — top stat cards (event-dated, absolute deltas; money null when gated)
  cards: {
    submissions_ext: { cur: number; prev: number | null };
    interviews: { cur: number; prev: number | null };
    offers: { cur: number; prev: number | null };
    placements: { cur: number; prev: number | null };
    fallouts: { cur: { count: number; parts: Record<string, number> }; prev: { count: number; parts: Record<string, number> } | null };
    gm_hr: { cur: number | null; prev: number | null };
    revenue_wk: { cur: number | null; prev: number | null };
    clients: { total: number; new_in_period: number; new_prev: number | null };
    recruiters: { total: number; added_in_period: number; added_prev: number | null };
  };
  cards_note: string;
  // v144 — the monthly funnel report (the user's sheet: Month · Total external
  // submissions · Offers received · Offers accepted · Backout candidate/process/
  // client · Total starts · GP $ · Early terminations · Assignments completed ·
  // Total ends · TOA · Incentive) + Grand Total + the honest notes.
  monthly: { rows: any[]; total: any; notes: string[] };
  ai_insights: { id: string; severity: number; title: string; detail: string; metric: string; suggestion: string }[];
  options: any;
  not_tracked: string[];
}

/** v142 — period-over-period delta chip. Zero/missing previous values show an
 * honest "n/a" instead of a fake percentage (spec: handle zero previous correctly). */
function ReportsDeltaChip({ pct }: { pct: number | null | undefined }) {
  if (pct == null) return <span className="text-[10px] font-medium text-muted-foreground">n/a vs prev</span>;
  const up = pct >= 0;
  return (
    <span className={cn("inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold", up ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600")}>
      {up ? "▲" : "▼"} {Math.abs(pct)}%
    </span>
  );
}

/** v143 — the stat-card arrow chip the user asked for: an ABSOLUTE delta with a
 * green ▲+ / red ▼− and the previous window named ("vs yesterday"). Zero shows
 * a neutral ±0; a missing previous window shows n/a. `invert` flips the colours
 * for bad-when-up metrics (Fallouts: MORE fallouts is red, fewer is green).
 * `fmt` lets money cards print +$12.50 style deltas. */
function ReportsArrowChip({ delta, prevLabel, invert, fmt, prev }: { delta: number | null; prevLabel: string | null; invert?: boolean; fmt?: (n: number) => string; prev?: number | null }) {
  if (delta == null) return <span className="text-[10px] font-medium text-muted-foreground">n/a vs prev</span>;
  const good = invert ? delta < 0 : delta > 0;
  const bad = invert ? delta > 0 : delta < 0;
  const txt = delta === 0 ? "± 0" : `${delta > 0 ? "+" : "−"}${fmt ? fmt(Math.abs(delta)) : String(Math.abs(delta))}`;
  return (
    <span
      title={prev != null ? `${prev} in the previous period (${prevLabel || "prev"})` : `${prevLabel || "previous period"} comparison`}
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-bold",
        good ? "bg-emerald-50 text-emerald-700" : bad ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-500",
      )}
    >
      {delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} {txt}
      <span className="ml-1 font-semibold opacity-75">vs {prevLabel || "prev"}</span>
    </span>
  );
}

/** v144 — the monthly funnel report table, the agency's own spreadsheet format
 * (Month · Total external submissions · Offers received · Offers accepted ·
 * Backout candidate / process / client · Total starts · GP $ · Early
 * terminations · Assignments completed · Total ends · TOA · Incentive) with a
 * Grand Total row. Zero / not-tracked cells render as — , exactly like the
 * sheet's dashes; the GP $ column only exists when Deal Sheets access is on. */
function ReportsMonthlySheet({ title, who, log, fin, granularity = "monthly" }: { title: string; who: string; log: { rows: any[]; total: any; notes: string[] }; fin: boolean; granularity?: SheetGranularity }) {
  const meta = SHEET_LOG_META[granularity];
  const dash = <span className="text-slate-300">—</span>;
  const cell = (n: number | null) => (n == null || n === 0 ? dash : n);
  const money = (n: number | null) => (n == null || n === 0 ? dash : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const headCols = [meta.label, "Total external submissions", "Offers received", "Offers accepted", "Backout · candidate", "Backout · process", "Backout · client", "Total starts", ...(fin ? ["GP $"] : []), "Early terminations", "Assignments completed", "Total ends", "TOA", "Incentive"];
  const rowCells = (r: any) => [
    cell(r.ext_submissions), cell(r.offers_received), cell(r.offers_accepted),
    cell(r.backout_candidate), cell(r.backout_process), cell(r.backout_client),
    cell(r.total_starts),
    ...(fin ? [money(r.gp)] : []),
    cell(r.early_term), cell(r.completed), cell(r.total_ends), cell(r.toa), cell(r.incentive),
  ];
  return (
    <Card className="mt-5 border-slate-200/80">
      <CardContent className="p-5">
        <p className="text-sm font-bold text-slate-900">{title}</p>
        <p className="mb-1 text-xs text-muted-foreground">
          {meta.span} + Grand Total — {who}. The period chips drive this table — {meta.chip}; the recruiter / manager / client filters above do.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-500">
                {headCols.map((h, i) => (
                  <th key={h} className={cn("whitespace-nowrap py-2 pr-3 font-semibold", i > 0 ? "text-right" : "text-left")}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {log.rows.map((r: any) => (
                <tr key={r.key}>
                  <td className="whitespace-nowrap py-2 pr-3 font-semibold text-slate-900">{r.label}</td>
                  {rowCells(r).map((v, i) => (
                    <td key={i} className="whitespace-nowrap py-2 pr-3 text-right text-slate-600">{v}</td>
                  ))}
                </tr>
              ))}
              <tr className="border-t-2 border-slate-200 bg-slate-50/80">
                <td className="whitespace-nowrap py-2.5 pr-3 font-bold text-slate-900">Grand Total</td>
                {rowCells(log.total).map((v, i) => (
                  <td key={i} className="whitespace-nowrap py-2.5 pr-3 text-right font-bold text-slate-900">{v}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-3 space-y-0.5">
          {log.notes.map((n: string, i: number) => (
            <p key={i} className="text-[10px] leading-relaxed text-muted-foreground">{n}</p>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** v146 — the recruiter / manager report sheet follows the period chips:
 *  Today + Weekly → trailing 12 weeks, Monthly → trailing 12 months,
 *  Quarterly → trailing 8 quarters. Same columns, same math, same CSV. */
type SheetGranularity = "weekly" | "monthly" | "quarterly";
const SHEET_LOG_META: Record<SheetGranularity, { label: string; span: string; chip: string; csvCol: string }> = {
  weekly: { label: "Week", span: "Trailing 12 weeks (Monday-anchored)", chip: "Today and Weekly show the 12-week log", csvCol: "Week" },
  monthly: { label: "Month", span: "Trailing 12 months", chip: "Monthly shows the 12-month log", csvCol: "Month" },
  quarterly: { label: "Quarter", span: "Trailing 8 quarters", chip: "Quarterly shows the 8-quarter log", csvCol: "Quarter" },
};

const usd = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;

/** v88 — client-side CSV download shared by the admin export buttons */
function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  toast.success(`${filename} downloaded`);
}

export function AdminReports() {
  const [data, setData] = useState<AdminReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  // v143 — the four period chips (Today / Weekly / Monthly / Quarterly — the
  // "All time" option is retired from the UI; the API keeps it for parity) with
  // TODAY as the default view, + just THREE filter dropdowns below the chips
  // (All recruiters · All managers · All clients — server-enforced as before).
  const [period, setPeriod] = useState("today");
  const [filters, setFilters] = useState({ recruiter_id: "", manager_id: "", client: "" });
  // v144 — the report-type row the user asked for: "uske neeche ye wala filter
  // jaha submission fir uski report, recruiter report, manager report select
  // krne pr" — Financial performance and Activities stay; Client breakdown,
  // Job performance and Pipeline are gone.
  const [view, setView] = useState("submissions");
  // refetch indicator (kept async so the effect body stays pure)
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ period });
    Object.entries(filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
    Promise.resolve().then(() => { if (alive) setFetching(true); });
    apiFetch<AdminReportsData>(`/api/v1/admin/reports?${qs.toString()}`)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) toast.error(e.message || "Failed to load reports"); })
      .finally(() => { if (alive) { setFetching(false); setLoading(false); } });
    return () => { alive = false; };
  }, [period, filters]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-72" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!data) return null;

  const fin = data.financials_allowed;
  const maxWeek = Math.max(1, ...data.weeks.map((w) => w.count));
  const maxPlaceWeek = Math.max(1, ...data.placements_weeks.map((w) => w.count));
  const setFilter = (k: string, v: string) => setFilters((f) => ({ ...f, [k]: v === "all" ? "" : v }));
  const hasFilters = Object.values(filters).some(Boolean);
  const activityTrendMax = Math.max(1, ...((data.activity?.trend || []) as any[]).map((b) => b.calls + b.emails + b.sms + b.notes));
  // v144 — lens names for the monthly report subtitles
  const recName = filters.recruiter_id ? (data.options.recruiters.find((r: any) => r.id === filters.recruiter_id)?.name || "selected recruiter") : "all recruiters";
  const mgrName = filters.manager_id ? (data.options.managers.find((m: any) => m.id === filters.manager_id)?.name || "selected manager") : "all managers";

  // v146 — the recruiter / manager report sheet + its CSV now FOLLOW the period
  // chips: Today + Weekly → the 12-week log, Monthly → the 12-month log,
  // Quarterly → the 8-quarter log ("har report me weekly, monthly quarterly
  // report dikhani h — submission, recruiter, manager financial me fit kro").
  const sheetGranularity: SheetGranularity = period === "quarterly" ? "quarterly" : period === "monthly" ? "monthly" : "weekly";
  const sheetLog = (data as any)[sheetGranularity] || data.monthly;

  // v143 — period chips: TODAY / WEEKLY / MONTHLY / QUARTERLY only ("bs" — the
  // user asked for exactly these four; the API's all-time lens stays test-only)
  const PERIODS = [
    { key: "today", label: "Today" },
    { key: "weekly", label: "Weekly" },
    { key: "monthly", label: "Monthly" },
    { key: "quarterly", label: "Quarterly" },
  ];
  const prevVs = ({ today: "yesterday", weekly: "last week", monthly: "last month", quarterly: "last quarter", all: "previous period" } as Record<string, string>)[data.period.key] || "previous period";

  // v143 — the nine top cards. Every delta is ABSOLUTE (cur − prev) with the
  // previous window named on the chip; fallouts INVERT the colours (a rise is
  // bad); the money cards print "Restricted" when Deal Sheets access is off.
  const c = data.cards;
  const dAbs = (cur: number, prev: number | null) => (prev == null ? null : cur - prev);
  const falloutsSub = (() => {
    const p = c.fallouts.cur.parts || {};
    const bits: string[] = [];
    if (p.rejected) bits.push(`${p.rejected} rejected`);
    if (p.withdrawn) bits.push(`${p.withdrawn} withdrew`);
    if (p.ghosted) bits.push(`${p.ghosted} ghosted`);
    if (p.lost_to_offer) bits.push(`${p.lost_to_offer} to another offer`);
    if (p.terminated) bits.push(`${p.terminated} terminated`);
    return bits.length ? bits.join(" · ") : "ghosted · declined · terminated";
  })();
  const stats: { label: string; value: any; icon: any; sub: string; delta: number | null; prev?: number | null; invert?: boolean; fmt?: (n: number) => string }[] = [
    { label: "Submissions", value: c.submissions_ext.cur, icon: Send, sub: "approved & sent to client", delta: dAbs(c.submissions_ext.cur, c.submissions_ext.prev), prev: c.submissions_ext.prev },
    { label: "Interviews", value: c.interviews.cur, icon: UsersRound, sub: "reached interview stage", delta: dAbs(c.interviews.cur, c.interviews.prev), prev: c.interviews.prev },
    { label: "Offers", value: c.offers.cur, icon: Handshake, sub: "offers extended", delta: dAbs(c.offers.cur, c.offers.prev), prev: c.offers.prev },
    { label: "Placements", value: c.placements.cur, icon: BadgeCheck, sub: "started in period", delta: dAbs(c.placements.cur, c.placements.prev), prev: c.placements.prev },
    { label: "Fallouts", value: c.fallouts.cur.count, icon: UserX, sub: falloutsSub, delta: dAbs(c.fallouts.cur.count, c.fallouts.prev?.count ?? null), prev: c.fallouts.prev?.count ?? null, invert: true },
    { label: "GM / hr", value: c.gm_hr.cur != null ? `$${c.gm_hr.cur}` : "Restricted", icon: TrendingUp, sub: "spread ÷ hours, saved sheets", delta: c.gm_hr.cur != null && c.gm_hr.prev != null ? Math.round((c.gm_hr.cur - c.gm_hr.prev) * 100) / 100 : null, prev: c.gm_hr.prev, fmt: (n: number) => `$${n}` },
    { label: "Revenue / wk", value: c.revenue_wk.cur != null ? usd(c.revenue_wk.cur) : "Restricted", icon: DollarSign, sub: "estimated billings, saved sheets", delta: dAbs(c.revenue_wk.cur ?? 0, c.revenue_wk.prev), prev: c.revenue_wk.prev, fmt: (n: number) => `$${n.toLocaleString("en-US")}` },
    { label: "Clients", value: c.clients.total, icon: Building2, sub: "active · new this period", delta: dAbs(c.clients.new_in_period, c.clients.new_prev), prev: c.clients.new_prev },
    { label: "Active recruiters", value: c.recruiters.total, icon: Users, sub: "on the team · added this period", delta: dAbs(c.recruiters.added_in_period, c.recruiters.added_prev), prev: c.recruiters.added_prev },
  ];

  // ===== v144 — CSV exports rebuilt around the report tabs: the Recruiter /
  // Manager reports download THE SAME sheet the tab shows (the user:
  // "csv me bhi aesa hi hoga"), the submissions report downloads the overview +
  // the CURRENT trend granularity (v146); Activity and Financial keep their
  // v142 files. Client / pipeline / jobs exports retired with their sections. =====
  const sheetCsvHeader: (string | number)[] = [
    SHEET_LOG_META[sheetGranularity].csvCol, "Total External Submissions", "Total Offers Received", "Offers Accepted",
    "Backout-Offer Candidate", "Backout-Offer Process", "Backout-Offer Client", "Total Start",
    ...(fin ? ["GP $"] : []),
    "Total Early Termination", "Assignment Completed", "Total Ends", "TOA", "Incentive (As per payout month)",
  ];
  const monthlyCsvRow = (r: any): (string | number)[] => [
    r.label, r.ext_submissions, r.offers_received, r.offers_accepted,
    r.backout_candidate ?? "", r.backout_process ?? "", r.backout_client ?? "", r.total_starts,
    ...(fin ? [r.gp ?? ""] : []),
    r.early_term, r.completed, r.total_ends, r.toa ?? "", r.incentive ?? "",
  ];
  const exportRecruiterReportCsv = () =>
    downloadCsv(`recruiter-report-${sheetGranularity}.csv`, [
      sheetCsvHeader,
      ...sheetLog.rows.map((r: any) => monthlyCsvRow(r)),
      ["Grand Total", ...monthlyCsvRow(sheetLog.total).slice(1)],
    ]);
  const exportManagerReportCsv = () =>
    downloadCsv(`manager-report-${sheetGranularity}.csv`, [
      sheetCsvHeader,
      ...sheetLog.rows.map((r: any) => monthlyCsvRow(r)),
      ["Grand Total", ...monthlyCsvRow(sheetLog.total).slice(1)],
    ]);
  // v146 — the submissions report's trend section matches the chip too:
  // Today / Weekly → per day, Monthly → per week, Quarterly → per month.
  const tb = (data as any).trend_buckets;
  const tbGran: "day" | "week" | "month" = tb?.granularity || "week";
  const exportSubmissionsCsv = () =>
    downloadCsv("submissions-report.csv", [
      ["Metric", "This period", "Previous", "Change %"],
      ...data.overview.rows.map((r: any) => [r.label, r.current, r.previous ?? "", r.delta_pct != null ? `${r.delta_pct}%` : ""]),
      [],
      [tbGran === "day" ? "Day" : tbGran === "week" ? "Week starting" : "Month", "Submissions", "Placements started"],
      ...(tb ? (tb.submissions as any[]).map((w: any, i: number) => [
        tbGran === "month" ? String(w.bucket).slice(0, 7) : String(w.bucket).slice(0, 10),
        w.count,
        tb.placements[i]?.count ?? 0,
      ]) : data.weeks.map((w: any, i: number) => [String(w.week_start).slice(0, 10), w.count, data.placements_weeks[i]?.count ?? 0])),
    ]);
  const exportActivityCsv = () =>
    downloadCsv("activity-productivity.csv", [
      ["User", "Role", "Calls", "Emails", "SMS", "Notes", "Funnel adds", "Submissions", "Deal sheets", "Placements"],
      ...data.activity.per_user.map((u: any) => [u.name, u.role, u.calls, u.emails, u.sms, u.notes, u.funnel_added, u.submissions, u.dealsheets, u.placements]),
    ]);
  const exportFinancialCsv = () => {
    if (!fin) { toast.error("Financial export blocked — the Deal Sheets permission is off for this account"); return; }
    downloadCsv("financial-performance.csv", [
      ["Section", "Key", "Spread saved", "Weekly run rate", "GM %", "Sheets saved"],
      ...data.financial.by_client.map((r: any) => ["Client", r.key, r.spread_saved, r.weekly_run_rate, r.gm_pct ?? "—", r.sheets_saved]),
      ...data.financial.by_recruiter.map((r: any) => ["Recruiter", r.key, r.spread_saved, r.weekly_run_rate, r.gm_pct ?? "—", r.sheets_saved]),
      ...data.financial.by_manager.map((r: any) => ["Manager", r.key, r.spread_saved, r.weekly_run_rate, r.gm_pct ?? "—", r.sheets_saved]),
      ["Disclaimer", "Gross spread / GM are margin indicators from deal sheets — NOT net profit", "", "", "", ""],
    ]);
  };

  const selectCls = "h-9 min-w-[150px] flex-1 text-xs";

  return (
    <div>
      <PageHeader title="Reports" subtitle="Agency performance & business intelligence — every number from your live records" icon={BarChart3} />

      {/* ===== v143 — TOP ROW, the Clients-page pattern: period chips LEFT (the
          same emerald selected-chip styling as the Clients page's All / Active /
          Paused / Archived row), ONE green "Export CSV" dropdown on the right
          (the six exports as menu items — the button row is gone). Periods are
          exactly Today / Weekly / Monthly / Quarterly. ===== */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                period === p.key
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <FileDown className="mr-2 h-4 w-4" />Export CSV
              <ChevronDown className="ml-1 h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onClick={exportRecruiterReportCsv}>
              <FileDown className="mr-2 h-3.5 w-3.5" />Recruiter report ({SHEET_LOG_META[sheetGranularity].label.toLowerCase()} sheet)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportManagerReportCsv}>
              <FileDown className="mr-2 h-3.5 w-3.5" />Manager report ({SHEET_LOG_META[sheetGranularity].label.toLowerCase()} sheet)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportSubmissionsCsv}>
              <FileDown className="mr-2 h-3.5 w-3.5" />Submissions report
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={exportActivityCsv}>
              <FileDown className="mr-2 h-3.5 w-3.5" />Activity & productivity
            </DropdownMenuItem>
            <DropdownMenuItem onClick={exportFinancialCsv} disabled={!fin}>
              <FileDown className="mr-2 h-3.5 w-3.5" />
              {fin ? "Financial performance" : "Financial — permission off"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* ===== v143 — filter row: ONLY the three dropdowns (All recruiters ·
          All managers · All clients), then the selected range pushed right ===== */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Filter className="h-3.5 w-3.5 text-slate-400" />
        <Select value={filters.recruiter_id || "all"} onValueChange={(v) => setFilter("recruiter_id", v)}>
          <SelectTrigger className={selectCls}><SelectValue placeholder="All recruiters" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All recruiters</SelectItem>
            {data.options.recruiters.map((r: any) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {data.options.managers.length > 0 && (
          <Select value={filters.manager_id || "all"} onValueChange={(v) => setFilter("manager_id", v)}>
            <SelectTrigger className={selectCls}><SelectValue placeholder="All managers" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All managers</SelectItem>
              {data.options.managers.map((m: any) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={filters.client || "all"} onValueChange={(v) => setFilter("client", v)}>
          <SelectTrigger className={selectCls}><SelectValue placeholder="All clients" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All clients</SelectItem>
            {data.options.clients.map((cl: string) => <SelectItem key={cl} value={cl}>{cl}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => setFilters({ recruiter_id: "", manager_id: "", client: "" })}>
            <RotateCcw className="mr-1 h-3 w-3" />Clear
          </Button>
        )}
        <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
          <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
          {data.period.label}
          {data.period.prev_label ? <span className="font-normal text-muted-foreground">vs {data.period.prev_label}</span> : <span className="font-normal text-muted-foreground">· all-time view (no previous window)</span>}
          {fetching && data && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
        </span>
      </div>
      <p className="mb-4 text-[11px] text-muted-foreground">
        {data.period.tz_note} Scope: {data.scope_note}. {hasFilters ? "Filters active — every section below uses the same lens." : "No filters active."}
      </p>

      {/* ===== v143 — the nine stat cards, each with the green/red arrow vs the
          immediately preceding equivalent window (yesterday / last week / last
          month / last quarter). Fallouts invert the colours (a rise is bad);
          money cards read "Restricted" without the Deal Sheets permission.
          v144 — the card-math note under the cards is REMOVED (user: "card math
          wala gyan hta de"); the API still ships cards_note for the tests. ===== */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {stats.map((s) => (
          <Card key={s.label} className="border-slate-200/80">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{s.label}</p>
                <s.icon className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{s.value}</p>
              <div className="mt-1">
                <ReportsArrowChip delta={s.delta} prevLabel={prevVs} invert={s.invert} fmt={s.fmt} prev={s.prev} />
              </div>
              <p className="mt-1 text-[11px] leading-tight text-muted-foreground">{s.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ===== v142 AI insights panel REMOVED in v143 (user: "ai hta do yaha se")
          — the engine still computes ai_insights server-side for the tests, the
          page simply no longer shows it. v144 — the conversion funnel card and
          the card-math note are gone too (user: "conversion funnel hta, card
          math wala gyan hta de"). ===== */}

      {/* ===== v144 — REPORT-TYPE ROW: Submissions report · Recruiter report ·
          Manager report · Financial performance · Activities. Client breakdown,
          Job performance and Pipeline are retired (user: "client breakdown, job
          performance hta de, pipeline bhi hta"). The row uses the same pill
          pattern as the period chips, in dark slate so the two rows read as
          period = green, report = dark. ===== */}
      <div className="mt-5 flex flex-wrap items-center gap-1.5">
        {[
          { key: "submissions", label: "Submissions report" },
          { key: "recruiter", label: "Recruiter report" },
          { key: "manager", label: "Manager report" },
          { key: "financial", label: "Financial performance" },
          { key: "activities", label: "Activities" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setView(t.key)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
              view === t.key
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view === "submissions" && (
        <>
      {/* ===== trends — v146: the charts follow the period chip (Today/Weekly →
          per day, Monthly → per week, Quarterly → per month); the v87 8-week
          charts remain the fallback when buckets are missing ===== */}
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-sm font-bold text-slate-900">Submissions per {tbGran === "day" ? "day" : tbGran === "week" ? "week" : "month"}</p>
            <p className="mb-4 text-xs text-muted-foreground">{tb?.note || "Last 8 weeks — every submission created"}</p>
            <div className="flex h-40 items-end gap-2">
              {(tb?.submissions || data.weeks).map((w: any, i: number) => (
                <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-700">{w.count || ""}</span>
                  <div
                    className="w-full rounded-t-md bg-slate-700 transition-all"
                    style={{ height: `${Math.max(4, (w.count / (tb ? Math.max(1, ...(tb.submissions as any[]).map((x: any) => x.count)) : maxWeek)) * 120)}px` }}
                    title={`${w.count} submissions`}
                  />
                  <span className="text-[10px] text-muted-foreground">{tb ? (tbGran === "month" ? format(new Date(w.bucket), "MMM") : format(new Date(w.bucket), "MMM d")) : format(new Date(w.week_start), "MMM d")}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-sm font-bold text-slate-900">Placements per {tbGran === "day" ? "day" : tbGran === "week" ? "week" : "month"}</p>
            <p className="mb-4 text-xs text-muted-foreground">{tb?.note || "Last 8 weeks — placements dated by their recorded start date"}</p>
            <div className="flex h-40 items-end gap-2">
              {(tb?.placements || data.placements_weeks).map((w: any, i: number) => (
                <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[10px] font-bold text-emerald-700">{w.count || ""}</span>
                  <div
                    className="w-full rounded-t-md bg-emerald-600 transition-all"
                    style={{ height: `${Math.max(4, (w.count / (tb ? Math.max(1, ...(tb.placements as any[]).map((x: any) => x.count)) : maxPlaceWeek)) * 120)}px` }}
                    title={`${w.count} placements started`}
                  />
                  <span className="text-[10px] text-muted-foreground">{tb ? (tbGran === "month" ? format(new Date(w.bucket), "MMM") : format(new Date(w.bucket), "MMM d")) : format(new Date(w.week_start), "MMM d")}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ===== v142 — agency overview: current vs previous period ===== */}
      <Card className="mt-5 border-slate-200/80">
        <CardContent className="p-5">
          <p className="text-sm font-bold text-slate-900">Agency overview — {data.period.label}</p>
          <p className="mb-3 text-xs text-muted-foreground">
            Current period vs the immediately preceding equivalent period{data.period.prev_label ? ` (${data.period.prev_label})` : " — all-time view has no previous window"}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Metric</th>
                  <th className="py-2 pr-3 text-right font-semibold">This period</th>
                  <th className="py-2 pr-3 text-right font-semibold">Previous</th>
                  <th className="py-2 text-right font-semibold">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {data.overview.rows.map((r) => (
                  <tr key={r.key}>
                    <td className="py-2.5 pr-3 text-[13px] font-semibold text-slate-900">{r.label}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">{r.current}</td>
                    <td className="py-2.5 pr-3 text-right text-slate-600">{r.previous == null ? "—" : r.previous}</td>
                    <td className="py-2.5 text-right"><ReportsDeltaChip pct={r.delta_pct} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Submission → interview</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{data.overview.conversions.sub_to_interview}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Interview → offer</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{data.totals.interview_to_offer_pct}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Offer → placement</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{data.totals.offer_to_placement_pct}%</p>
            </div>
          </div>
        </CardContent>
      </Card>

      </>
      )}

      {view === "recruiter" && (
        <ReportsMonthlySheet title="Recruiter report" who={recName} log={sheetLog} fin={fin} granularity={sheetGranularity} />
      )}

      {view === "manager" && (
        <ReportsMonthlySheet title="Manager report" who={mgrName} log={sheetLog} fin={fin} granularity={sheetGranularity} />
      )}

      {view === "financial" && (
      <Card className="mt-5 border-slate-200/80">
        <CardContent className="p-5">
          {fin ? (
            <>
              <p className="text-sm font-bold text-slate-900">Financial performance</p>
              <p className="mb-4 text-xs text-muted-foreground">Built from the existing deal-sheet records — gross spread and GM are margin indicators, NOT net profit</p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                {[
                  { label: "Spread saved", value: usd(data.financial.gross_spread_saved), sub: "deals saved in period" },
                  { label: "GM % saved", value: data.financial.gm_pct_saved != null ? `${data.financial.gm_pct_saved}%` : "—", sub: "avg on period's sheets" },
                  { label: "Placement run rate", value: usd(data.financial.placement_run_rate_weekly), sub: "weekly, running placements" },
                  { label: "Avg bill rate", value: data.financial.bill_vs_pay.avg_bill_rate != null ? `$${data.financial.bill_vs_pay.avg_bill_rate}` : "—", sub: "deals saved in period" },
                  { label: "Avg pay / hr", value: data.financial.bill_vs_pay.avg_pay_per_hour != null ? `$${data.financial.bill_vs_pay.avg_pay_per_hour}` : "—", sub: "gross pay ÷ guaranteed hrs" },
                ].map((x) => (
                  <div key={x.label} className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{x.label}</p>
                    <p className="mt-1 text-xl font-bold text-slate-900">{x.value}</p>
                    <p className="text-[10px] text-muted-foreground">{x.sub}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid gap-3 lg:grid-cols-3">
                {[
                  { title: "GM by client", rows: data.financial.by_client },
                  { title: "GM by recruiter", rows: data.financial.by_recruiter },
                  { title: "GM by manager", rows: data.financial.by_manager },
                ].map((tbl) => (
                  <div key={tbl.title} className="rounded-xl border border-slate-200 p-4">
                    <p className="mb-2 text-xs font-bold text-slate-900">{tbl.title}</p>
                    {tbl.rows.length ? (
                      <table className="w-full text-[12px]">
                        <thead>
                          <tr className="border-b border-slate-100 text-left text-[9px] uppercase tracking-wide text-slate-500">
                            <th className="py-1 pr-2 font-semibold">{tbl.title.split(" by ")[1]}</th>
                            <th className="py-1 pr-2 text-right font-semibold">Saved</th>
                            <th className="py-1 pr-2 text-right font-semibold">Run / wk</th>
                            <th className="py-1 text-right font-semibold">GM %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {tbl.rows.slice(0, 8).map((r: any) => (
                            <tr key={r.key}>
                              <td className="py-1.5 pr-2 font-semibold text-slate-800">{r.key}</td>
                              <td className="py-1.5 pr-2 text-right text-slate-600">{usd(r.spread_saved)}</td>
                              <td className="py-1.5 pr-2 text-right text-slate-600">{usd(r.weekly_run_rate)}</td>
                              <td className="py-1.5 text-right text-slate-600">{r.gm_pct != null ? `${r.gm_pct}%` : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="py-3 text-center text-[11px] text-muted-foreground">No deal sheets in this period</p>
                    )}
                  </div>
                ))}
              </div>
              {/* v146 — "financial me fit kro": the GP log follows the same period
                  chips — Weekly chip → GP per week (12 rows), Monthly → per month,
                  Quarterly → per quarter. Same saved-sheets GP the sheet uses. */}
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/30 p-4">
                <p className="mb-2 text-xs font-bold text-slate-900">Gross profit saved — {SHEET_LOG_META[sheetGranularity].span.toLowerCase()}</p>
                <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-6">
                  {sheetLog.rows.map((r: any) => (
                    <div key={r.key} className="flex items-center justify-between border-b border-emerald-100/70 py-1.5 text-[12px]">
                      <span className="font-semibold text-slate-700">{r.label}</span>
                      <span className="font-mono tabular-nums text-slate-900">{fin && r.gp != null ? `$${Number(r.gp).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between py-1.5 text-[12px] font-bold">
                    <span className="text-slate-900">Total</span>
                    <span className="font-mono tabular-nums text-emerald-700">{fin && sheetLog.total.gp != null ? `$${Number(sheetLog.total.gp).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</span>
                  </div>
                </div>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-red-100 bg-red-50/40 p-4">
                  <p className="text-xs font-bold text-slate-900">Negative-margin placements</p>
                  {data.financial.negative_margin.length ? (
                    <ul className="mt-2 space-y-1">
                      {data.financial.negative_margin.map((d: any, i: number) => (
                        <li key={i} className="text-[11px] text-slate-600"><span className="font-bold text-red-600">{d.gm_pct}%</span> · {d.candidate} — {d.client} · {usd(d.gross_profit_weekly)}/wk</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[11px] text-muted-foreground">None running — every live placement clears zero margin</p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 p-4">
                  <p className="text-xs font-bold text-slate-900">Missing financial information</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {data.financial.missing_financials > 0
                      ? `${data.financial.missing_financials} active submissions have no deal sheet or no bill rate${data.financial.missing_financial_names.length ? ` — e.g. ${data.financial.missing_financial_names.join(", ")}` : ""}`
                      : "Every active submission carries a deal sheet with a bill rate"}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-[10px] text-muted-foreground">{data.financial.disclaimer}</p>
            </>
          ) : (
            <div className="flex items-center gap-3 py-6">
              <Lock className="h-5 w-5 text-slate-400" />
              <div>
                <p className="text-sm font-bold text-slate-900">Financial performance — restricted</p>
                <p className="text-xs text-muted-foreground">{data.financial.note}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {view === "activities" && (
      <Card className="mt-5 border-slate-200/80">
        <CardContent className="p-5">
          <p className="text-sm font-bold text-slate-900">Activity & productivity</p>
          <p className="mb-1 text-xs text-muted-foreground">{data.activity.attribution_note}</p>
          <p className="mb-4 text-[11px] text-muted-foreground">{data.activity.trend_note} Follow-ups, task completion and overdue tasks are not tracked as structured data — see the notes below.</p>
          <div className="mb-4 flex flex-wrap gap-2">
            {[
              { label: "Calls", value: data.activity.totals.calls, icon: Phone },
              { label: "Emails", value: data.activity.totals.emails, icon: Mail },
              { label: "SMS", value: data.activity.totals.sms, icon: MessageSquare },
              { label: "Notes", value: data.activity.totals.notes, icon: StickyNote },
              { label: "Funnel adds", value: data.activity.totals.funnel_added, icon: UserPlus },
              { label: "Candidates added", value: data.activity.totals.candidates_added, icon: Users },
              { label: "Submissions created", value: data.activity.totals.submissions, icon: Send },
              { label: "Deal sheets saved", value: data.activity.totals.dealsheets, icon: FileSpreadsheet },
              { label: "Tasks open", value: data.activity.totals.tasks_open, icon: ClipboardCheck },
            ].map((x) => (
              <div key={x.label} className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs">
                <x.icon className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-bold text-slate-900">{x.value}</span>
                <span className="text-muted-foreground">{x.label}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-bold text-slate-900">Activity vs outcome</p>
              <p className="mb-2 text-[10px] text-muted-foreground">High volume alone is not performance — compare outreach with what it produced</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[10px] uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Recruiter</th>
                    <th className="py-2 pr-3 text-right font-semibold">Outreach</th>
                    <th className="py-2 pr-3 text-right font-semibold">Subs</th>
                    <th className="py-2 pr-3 text-right font-semibold">Intv</th>
                    <th className="py-2 pr-3 text-right font-semibold">Placed</th>
                    <th className="py-2 text-right font-semibold">Subs per 10 touches</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {data.activity.activity_vs_outcome.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 text-[13px] font-semibold text-slate-900">{r.name}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{r.outreach}</td>
                      <td className="py-2 pr-3 text-right font-semibold text-slate-900">{r.submissions}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{r.interviews}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{r.placements}</td>
                      <td className="py-2 text-right text-slate-600">{r.subs_per_outreach != null ? (r.subs_per_outreach * 10).toFixed(1) : "—"}</td>
                    </tr>
                  ))}
                  {!data.activity.activity_vs_outcome.length && <tr><td colSpan={6} className="py-4 text-center text-xs text-muted-foreground">No recruiters in scope</td></tr>}
                </tbody>
              </table>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold text-slate-900">Activity trend</p>
              <p className="mb-2 text-[10px] text-muted-foreground">Calls + emails + texts + notes per {((data.activity.trend || [])[0]?.bucket) ? (((data.activity.trend || []).length > 32) ? "week" : "day") : "bucket"}</p>
              <div className="flex h-32 items-end gap-1 overflow-x-auto">
                {(data.activity.trend || []).map((b: any, i: number) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1" title={`${format(new Date(b.bucket), "MMM d")} — ${b.calls + b.emails + b.sms + b.notes} touches`}>
                    <div
                      className="w-full min-w-[6px] rounded-t bg-violet-500/80"
                      style={{ height: `${Math.max(3, ((b.calls + b.emails + b.sms + b.notes) / activityTrendMax) * 90)}px` }}
                    />
                    {((data.activity.trend || []).length <= 32) && <span className="text-[8px] text-muted-foreground">{format(new Date(b.bucket), "d")}</span>}
                  </div>
                ))}
                {!(data.activity.trend || []).length && <p className="py-8 text-center text-xs text-muted-foreground">No activity in this period</p>}
              </div>
            </div>
          </div>

          {/* v146 — "sab dikhe sabki activities wese bhi saari save hi rhti h na
              humare pass": the FULL bench table — recruiters, managers, admins,
              secondary admins, employees — every recorded touch in the window. */}
          <div className="mt-5">
            <p className="mb-2 text-xs font-bold text-slate-900">Every user — recorded activity</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[10px] uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-semibold">User</th>
                    <th className="py-2 pr-3 font-semibold">Role</th>
                    <th className="py-2 pr-3 text-right font-semibold">Calls</th>
                    <th className="py-2 pr-3 text-right font-semibold">Emails</th>
                    <th className="py-2 pr-3 text-right font-semibold">SMS</th>
                    <th className="py-2 pr-3 text-right font-semibold">Notes</th>
                    <th className="py-2 pr-3 text-right font-semibold">Funnel adds</th>
                    <th className="py-2 pr-3 text-right font-semibold">Submissions</th>
                    <th className="py-2 pr-3 text-right font-semibold">Deal sheets</th>
                    <th className="py-2 text-right font-semibold">Placements</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {(data.activity.per_user || []).map((u: any) => (
                    <tr key={u.id}>
                      <td className="py-2 pr-3 text-[13px] font-semibold text-slate-900">{u.name}</td>
                      <td className="py-2 pr-3">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600">{String(u.role || "").replace(/_/g, " ")}</span>
                      </td>
                      <td className="py-2 pr-3 text-right text-slate-600">{u.calls}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{u.emails}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{u.sms}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{u.notes}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{u.funnel_added}</td>
                      <td className="py-2 pr-3 text-right font-semibold text-slate-900">{u.submissions}</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{u.dealsheets}</td>
                      <td className="py-2 text-right text-slate-600">{u.placements}</td>
                    </tr>
                  ))}
                  {!(data.activity.per_user || []).length && (
                    <tr><td colSpan={10} className="py-6 text-center text-xs text-muted-foreground">No users in scope</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </CardContent>
      </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 7. v87 — DEAL SHEETS                                                */
/* ------------------------------------------------------------------ */

interface AdminDealSheetRow {
  submission_id: string;
  job_no: number | null;
  candidate: string;
  job_title: string;
  client: string | null;
  stage: string;
  stage_label: string;
  bill_rate: number;
  guaranteed_hours: number;
  weekly_gross_pay: number;
  gross_profit: number;
  actual_gm: number;
  target_gm: number;
  saved_by: string | null;
  saved_at: string | null;
  changes: number;
}

interface AdminDealSheetsData {
  rows: AdminDealSheetRow[];
  totals: { count: number; weekly_gross: number; gross_profit: number; avg_gm: number };
  // v146 — the approval desk: submissions awaiting approval, saved deal
  // sheets BELOW target ("kisi deal sheet me approval chahiye wo yaha
  // dikhe") and everything currently submitted to clients ("neeche
  // submitted wala submission yaha dikhe").
  pending: { submission_id: string; candidate: string; job_title: string; client: string | null; stage_label: string; recruiter: string | null; created_at: string }[];
  below_target: { submission_id: string; candidate: string; job_title: string; client: string | null; stage_label: string; bill_rate: number; actual_gm: number; target_gm: number; saved_by: string | null }[];
  submitted_live: { submission_id: string; candidate: string; job_title: string; client: string | null; stage_label: string; recruiter: string | null; created_at: string; bill_rate: number | null; actual_gm: number | null; target_gm: number | null }[];
  // v147 — MSP fees live on the CLIENTS PAGE (client records): every org
  // client's msp_fee_pct keyed by record name AND job-list alias. null →
  // the deal-type default applies.
  client_msp_fees?: Record<string, number | null>;
  // v147 — the deal sheet runs on the RIGHT JOB: every open job the
  // calculator can seed from (client, bill rate, GH, weeks, GSA rates, ZIP).
  job_options?: DealSheetJobOption[];
  // v148 — the STANDALONE deal-sheet records (Sections A–F + approval
  // workflow + historical snapshots) + the candidate picker for Section A.
  records?: DealSheetRecord[];
  candidate_options?: { id: string; name: string; recruiter_name: string | null }[];
}

/** v147 — a compact open-job row the deal-sheet calculator seeds from.
 *  v148 — carries the owning manager's name too (Section A). */
interface DealSheetJobOption {
  id: string;
  job_no: number | null;
  title: string;
  client: string | null;
  employment_type: string;
  bill_rate: number | null;
  guaranteed_hours: number | null;
  weeks: number | null;
  gsa_lodging_daily: number | null;
  gsa_meals_daily: number | null;
  zipcode: string | null;
  location: string | null;
  manager_name: string | null;
}

/* ------------------------------------------------------------------ */
/* 7b. v145 — DEAL SHEET CALCULATOR                                    */
/* ------------------------------------------------------------------ */
/* The org's deal-sheet spreadsheet, rebuilt live on top of the Deal
   Sheets tab: pay package (W-2 + tax-free stipends), project P&L over
   the contract, ATS cost deduction and the gross-profit verdict. Pure
   client-side math — nothing is written to a submission; the saved
   table below stays the source of truth. The math itself (inputs,
   defaults, dealCalcResult, usd2) lives in @/lib/deal-calc so the
   tests exercise the EXACT numbers the UI shows. */

function CalcNum({
  label, value, onChange, step = 1, prefix = "$", suffix, invalid, disabled,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  prefix?: string;
  suffix?: string;
  /** v148 — inline validation: red ring while a required input is missing. */
  invalid?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-slate-600">{label}</Label>
      <div className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">{prefix}</span>
        ) : null}
        <Input
          type="number"
          step={step}
          min={0}
          disabled={disabled}
          className={cn("h-9 bg-white", prefix && "pl-7", suffix && "pr-9", invalid && "border-red-400 focus-visible:ring-red-200")}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        />
        {suffix ? (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">{suffix}</span>
        ) : null}
      </div>
    </div>
  );
}

function CalcRow({
  label, value, tone,
}: {
  label: string;
  value: string;
  tone?: "minus" | "strong";
}) {
  return (
    <div className="flex items-center justify-between py-[3px] text-[13px]">
      <span className={tone === "strong" ? "font-semibold text-slate-900" : "text-slate-600"}>{label}</span>
      <span
        className={cn(
          "font-mono tabular-nums",
          tone === "minus" ? "font-medium text-red-600" : tone === "strong" ? "font-bold text-slate-900" : "text-slate-700",
        )}
      >
        {value}
      </span>
    </div>
  );
}

const DEAL_TYPE_OPTIONS: { key: "contract" | "permanent" | "per_diem"; label: string }[] = [
  { key: "contract", label: "Contract" },
  { key: "permanent", label: "Permanent" },
  { key: "per_diem", label: "Per diem" },
];

/* ------------------------------------------------------------------ */
/* 7b. v148 — DEAL SHEET BUILDER + RECORDS (the redesigned tab)        */
/* ------------------------------------------------------------------ */
/* The Staffing Deal Costing & Profitability builder, spec sections
   A–F: deal information pulled from the real job / candidate / client
   records, per-placement compensation inputs (overtime, orientation
   and extras only when enabled), the ADMIN-FED Additional Company
   Costs, a READ-ONLY MSP card resolved from the client record, the
   worker compensation breakdown, the live financial summary and the
   final deal verdict. Saving writes a full DealSheetRecord whose
   numbers the BACKEND computed (deal-calc via mock-db); drafts
   recalculate, approved sheets stay frozen as historical snapshots. */

const DEAL_STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-600" },
  pending_approval: { label: "Pending approval", cls: "bg-amber-50 text-amber-700" },
  approved: { label: "Approved", cls: "bg-emerald-50 text-emerald-700" },
  rejected: { label: "Rejected", cls: "bg-red-50 text-red-600" },
};

const DEAL_VERDICT_LABEL: Record<string, string> = {
  ready: "Approved / Ready",
  needs_review: "Needs review",
  low_margin: "Low margin warning",
  negative_margin: "Negative margin warning",
  missing_info: "Missing information",
};

const COST_FREQ_OPTIONS: { key: DealCostItem["frequency"]; label: string }[] = [
  { key: "one_time", label: "One-time" },
  { key: "per_week", label: "Per week" },
  { key: "per_month", label: "Per month" },
  { key: "per_hour", label: "Per hour" },
];

function InfoField({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="truncate text-[13px] font-semibold text-slate-800" title={text}>{value || "—"}</p>
      {hint && <p className="truncate text-[10px] leading-tight text-muted-foreground" title={hint}>{hint}</p>}
    </div>
  );
}

const CONFIG_TYPE_FIELDS: { key: keyof DealTypeConfig; label: string; suffix?: string; step?: number }[] = [
  { key: "msp_pct", label: "MSP %", suffix: "%", step: 0.5 },
  { key: "ot_multiplier", label: "OT ×", step: 0.1 },
  { key: "guaranteed_hours", label: "GH/wk", suffix: "h", step: 1 },
  { key: "weeks", label: "Weeks", suffix: "w", step: 1 },
  { key: "training_hours", label: "Training", suffix: "h", step: 1 },
  { key: "housing_day", label: "Housing", suffix: "$/d", step: 1 },
  { key: "meals_day", label: "M&I", suffix: "$/d", step: 1 },
  { key: "min_gm_pct", label: "Target GM %", suffix: "%", step: 0.5 },
];

/** v146/147 — job-type presets (contract / permanent / per diem). v151 — the
 *  panels MOVED to Settings → Deal Sheet Financials ("neeche se deal type
 *  calculation hta de") — exported so the Settings card renders them. */
export function DealSheetConfigPanels({ canAdmin }: { canAdmin: boolean }) {
  const [types, setTypes] = useState<OrgDealSheetSettings["types"]>(DEAL_TYPE_FALLBACK);
  const [loaded, setLoaded] = useState(false);
  const [savingTypes, setSavingTypes] = useState(false);

  useEffect(() => {
    apiFetch<OrgDealSheetSettings>("/api/v1/deal-sheet-settings")
      .then((s) => {
        setTypes(s.types);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const setTypeField = (t: "contract" | "permanent" | "per_diem", key: keyof DealTypeConfig, v: number) =>
    setTypes((prev) => ({ ...prev, [t]: { ...prev[t], [key]: v } }));

  const saveTypes = async () => {
    setSavingTypes(true);
    try {
      await apiFetch("/api/v1/deal-sheet-settings", { method: "PATCH", body: JSON.stringify({ types }) });
      toast.success("Deal-type defaults saved — the calculator seeds from these");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save deal-type defaults");
    } finally {
      setSavingTypes(false);
    }
  };

  return (
    <div>
      {/* Deal-type presets */}
      <Card className="border-slate-200/80">
        <CardContent className="p-5">
          <div className="mb-1 flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">Deal types — calculation defaults</h3>
          </div>
          <p className="mb-3 text-xs text-muted-foreground">Contract, permanent and per diem each start their own deal sheet — MSP, OT, hours, weeks, stipends and the target GM you set here. The MSP fee per client lives on the Clients page (Add/Edit client) — the calculator picks it up when you pick the client.{!canAdmin && " Set by the admin — read-only here."}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-slate-100 text-[9px] uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-2 text-left font-semibold">Type</th>
                  {CONFIG_TYPE_FIELDS.map((f) => (
                    <th key={f.key} className="py-2 px-1 text-right font-semibold">{f.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {DEAL_TYPE_OPTIONS.map((t) => (
                  <tr key={t.key}>
                    <td className="py-2 pr-2 font-semibold text-slate-900">{t.label}</td>
                    {CONFIG_TYPE_FIELDS.map((f) => (
                      <td key={f.key} className="px-1 py-1.5">
                        <Input
                          type="number"
                          step={f.step ?? 1}
                          min={0}
                          disabled={!loaded || !canAdmin}
                          value={Number((types as any)[t.key][f.key])}
                          onChange={(e) => setTypeField(t.key, f.key, parseFloat(e.target.value) || 0)}
                          className="h-8 w-[68px] bg-white px-2 text-right text-[12px]"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canAdmin && (
            <div className="mt-3 flex justify-end">
              <Button size="sm" className="h-8 bg-emerald-600 text-white hover:bg-emerald-700" disabled={savingTypes || !loaded} onClick={saveTypes}>
                {savingTypes ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
                Save deal types
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** v146 — client-side fallback so the config table renders before the org
 *  settings land (the fetch replaces it milliseconds later). */
const DEAL_TYPE_FALLBACK: OrgDealSheetSettings["types"] = {
  contract: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 26, training_hours: 16, housing_day: 110, meals_day: 68, min_gm_pct: 15 },
  permanent: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 52, training_hours: 0, housing_day: 0, meals_day: 0, min_gm_pct: 20 },
  per_diem: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 13, training_hours: 0, housing_day: 110, meals_day: 68, min_gm_pct: 15 },
};

/** v151 — "DEAL SHEET CALCULATION" ("Deal sheet calculation bs aur faltu ka
 *  gyan nhi"): ONE admin panel asks the whole fixed set — background check,
 *  credentialing, drug screen, lead fee, overhead $/wk, the ATS cost (+ its
 *  basis), the orientation-hours default, the overtime rule (weekly or
 *  California after-8) and the per-state minimum wage table — plus the
 *  "Add cost" custom-cost library and the GSA rate database. Set ONCE here;
 *  the server forces the same values on every sheet create/update. The MSP
 *  fee is NOT asked — its default IS the client's fee, resolved per deal.
 *  A non-admin tab viewer sees read-only. */
function FixedCostsPanel({ org, onSaved, canAdmin }: { org: OrgDealSheetSettings | null; onSaved: (s: OrgDealSheetSettings) => void; canAdmin: boolean }) {
  const [bg, setBg] = useState(0);
  const [cred, setCred] = useState(0);
  const [drug, setDrug] = useState(0);
  const [lead, setLead] = useState(0);
  const [overhead, setOverhead] = useState(0);
  const [ats, setAts] = useState(0);
  const [atsBasis, setAtsBasis] = useState<"one_time" | "per_week">("one_time");
  const [orientation, setOrientation] = useState(0);
  // v152 — orientation pay: "w2" (same as the W-2 rate) or "custom" —
  // "as per clients", where the RATE is asked right beside it.
  const [orientMode, setOrientMode] = useState<"w2" | "custom">("w2");
  const [orientRate, setOrientRate] = useState(0);
  // v153 — per-client orientation rates ("add orientation hours … iss client
  // ka itna rate") + the collapsible state-wage list.
  const [orientClients, setOrientClients] = useState<Record<string, number>>({});
  const [addOc, setAddOc] = useState(false);
  const [ocName, setOcName] = useState("");
  const [ocRate, setOcRate] = useState(0);
  const [wagesOpen, setWagesOpen] = useState(false);
  const [otRule, setOtRule] = useState<"weekly_40" | "ca_daily_8">("weekly_40");
  const [wages, setWages] = useState<Record<string, number>>({});
  const [minW2, setMinW2] = useState(0);
  const [lib, setLib] = useState<DealCostItem[]>([]);
  const [saving, setSaving] = useState(false);
  // v147 — render-adjustment seeding (no effect): the panel follows the org
  // store — first arrival fills the fields, a save re-fills them with the
  // persisted values.
  const [seededFor, setSeededFor] = useState<OrgDealSheetSettings | null>(null);
  if (org && seededFor !== org) {
    setSeededFor(org);
    setBg(org.background_check_cost || 0);
    setCred(org.credentialing_cost || 0);
    setDrug(org.drug_screen_cost || 0);
    setLead(org.lead_fee || 0);
    setOverhead(org.overhead_weekly || 0);
    setAts(org.ats_cost || 0);
    setAtsBasis(org.ats_basis || "one_time");
    setOrientation(org.orientation_hours_default || 0);
    setOrientMode(org.orientation_pay_mode || "w2");
    setOrientRate(org.orientation_pay_rate || 0);
    setOrientClients({ ...(org.orientation_client_rates || {}) });
    setOtRule(org.overtime_rule || "weekly_40");
    setWages({ ...(org.state_min_wages || {}) });
    setMinW2(org.minimum_w2 || 0);
    setLib((org.company_cost_items || []).map((c) => ({ ...c })));
  }

  // v150 — the shared custom-cost library lives here ("add karne ke liye bhi
  // option de de agar koi naya cost ho"): the admin adds any new cost ONCE
  // and every deal sheet carries it.
  const addLib = () => setLib((p) => [...p, { id: `c-${Date.now().toString(36)}-${p.length}`, label: "", amount: 0, frequency: "one_time" }]);
  const editLib = (i: number, patch: Partial<DealCostItem>) => setLib((p) => p.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  const removeLib = (i: number) => setLib((p) => p.filter((_, idx) => idx !== i));

  const addWage = () => setWages((p) => ({ ...p, "": 0 }));
  const editWage = (oldSt: string, st: string, w: number) =>
    setWages((p) => {
      const next: Record<string, number> = {};
      for (const [k, v] of Object.entries(p)) next[k === oldSt ? st : k] = k === oldSt ? w : v;
      return next;
    });
  const removeWage = (st: string) =>
    setWages((p) => {
      const next = { ...p };
      delete next[st];
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const updated = await apiFetch<OrgDealSheetSettings>("/api/v1/deal-sheet-settings", {
        method: "PATCH",
        body: JSON.stringify({
          background_check_cost: bg,
          credentialing_cost: cred,
          drug_screen_cost: drug,
          lead_fee: lead,
          overhead_weekly: overhead,
          ats_cost: ats,
          ats_basis: atsBasis,
          orientation_hours_default: orientation,
          orientation_pay_mode: orientMode,
          orientation_pay_rate: orientMode === "custom" ? orientRate : null,
          orientation_client_rates: orientClients,
          overtime_rule: otRule,
          state_min_wages: Object.fromEntries(Object.entries(wages).filter(([st]) => /^[A-Za-z]{2}$/.test(st))),
          minimum_w2: minW2,
          company_cost_items: lib,
        }),
      });
      onSaved(updated);
      toast.success("Deal sheet calculation saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the calculation setup");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <CreditCard className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-bold text-slate-900">Deal sheet calculation</h3>
          {!canAdmin && <Badge variant="outline" className="text-[10px] font-semibold text-amber-600 border-amber-300">admin-only setup</Badge>}
          {/* v153 — "upar krdo add orientation hours": the add button sits at
              the top; clicking it asks the CLIENT and ITS rate. */}
          <Button variant="outline" size="sm" className="ml-auto h-7" disabled={addOc} onClick={() => setAddOc(true)}>
            <Plus className="mr-1 h-3 w-3" />Add orientation hours
          </Button>
        </div>
        {addOc && (
          <div className="mb-3 rounded-lg border border-sky-200 bg-sky-50/60 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Client</Label>
                <Input value={ocName} onChange={(e) => setOcName(e.target.value)} placeholder="Client name — e.g. PTA" className="h-9 bg-white" maxLength={80} />
              </div>
              <div className="w-32 space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Rate $/hr</Label>
                <Input type="number" step={0.5} min={0} value={Number.isFinite(ocRate) ? ocRate : 0} onChange={(e) => setOcRate(parseFloat(e.target.value) || 0)} className="h-9 bg-white text-right" />
              </div>
              <Button size="sm" className="h-9 bg-emerald-600 text-white hover:bg-emerald-700" disabled={!ocName.trim()} onClick={() => { setOrientClients((p) => ({ ...p, [ocName.trim()]: ocRate })); setOcName(""); setOcRate(0); setAddOc(false); }}>
                <Check className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400" onClick={() => { setAddOc(false); setOcName(""); setOcRate(0); }}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
        {Object.keys(orientClients).length > 0 && (
          <div className="mb-3 space-y-1.5">
            {Object.entries(orientClients).map(([c, r]) => (
              <div key={c} className="grid grid-cols-[minmax(0,1fr)_112px_32px] items-center gap-2">
                <Input value={c} onChange={(e) => setOrientClients((p) => { const n: Record<string, number> = {}; for (const [k, v] of Object.entries(p)) n[k === c ? e.target.value.slice(0, 80) : k] = v; return n; })} className="h-9 bg-white" maxLength={80} />
                <Input type="number" step={0.5} min={0} value={Number.isFinite(r) ? r : 0} onChange={(e) => setOrientClients((p) => ({ ...p, [c]: parseFloat(e.target.value) || 0 }))} className="h-9 bg-white text-right" />
                <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 hover:text-red-600" onClick={() => setOrientClients((p) => { const n = { ...p }; delete n[c]; return n; })}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
        {canAdmin ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <CalcNum label="Background check $" value={bg} step={5} onChange={setBg} />
              <CalcNum label="Credentialing $" value={cred} step={5} onChange={setCred} />
              <CalcNum label="Drug screen $" value={drug} step={5} onChange={setDrug} />
              <CalcNum label="Lead fee $" value={lead} step={25} onChange={setLead} />
              <CalcNum label="Overhead cost $" value={overhead} step={25} suffix="/wk" onChange={setOverhead} />
              {/* v153 — "ats cost aur uske bgl me ats cost basis": the pair sits
                  in ONE row (col-span-2, two fields side by side). */}
              <div className="grid grid-cols-2 gap-3 sm:col-span-2 lg:col-span-2">
                <CalcNum label="ATS cost $" value={ats} step={10} onChange={setAts} />
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">ATS cost basis</Label>
                  <Select value={atsBasis} onValueChange={(val) => setAtsBasis(val as "one_time" | "per_week")}>
                    <SelectTrigger className="h-9 bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="one_time">One-time (per contract)</SelectItem>
                      <SelectItem value="per_week">Per week</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {/* v153 — "orientation hours me aur uske bgl me orientation pay":
                  the pair sits in ONE row, the rate asked below when custom. */}
              <div className="grid grid-cols-2 gap-3 sm:col-span-2 lg:col-span-2">
                <CalcNum label="Orientation hours (default)" value={orientation} step={1} onChange={setOrientation} />
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Orientation pay</Label>
                  <Select value={orientMode} onValueChange={(val) => setOrientMode(val as "w2" | "custom")}>
                    <SelectTrigger className="h-9 bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="w2">Same as W-2 rate</SelectItem>
                      <SelectItem value="custom">As per clients</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {orientMode === "custom" && <CalcNum label="Orientation rate $" value={orientRate} step={0.5} suffix="/hr" onChange={setOrientRate} />}
              <CalcNum label="Minimum W-2 $" value={minW2} step={0.25} suffix="/hr" onChange={setMinW2} />
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Overtime rule</Label>
                <Select value={otRule} onValueChange={(val) => setOtRule(val as "weekly_40" | "ca_daily_8")}>
                  <SelectTrigger className="h-9 bg-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="weekly_40">Weekly — OT past the sheet&apos;s OT hours</SelectItem>
                    <SelectItem value="ca_daily_8">California — 8hr/day regular, baad OT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {/* v153 — the state-wage list sits COLLAPSED ("list ko collapse
                rakhna"); expanding it keeps every row editable. */}
            <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
              <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setWagesOpen((o) => !o)}>
                <p className="text-[11px] font-semibold text-slate-600">State minimum wages ($/hr) — {Object.keys(wages).length} states (2026)</p>
                <ChevronDown className={`ml-auto h-4 w-4 text-slate-400 transition-transform ${wagesOpen ? "rotate-180" : ""}`} />
              </button>
              {wagesOpen && (
                <>
                  <div className="mb-2 mt-2 flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" className="h-7" onClick={addWage}>
                      <Plus className="mr-1 h-3 w-3" />Add state
                    </Button>
                  </div>
                  {Object.keys(wages).length === 0 && <p className="text-[11px] text-muted-foreground">No state wages on file.</p>}
                  <div className="space-y-2">
                    {Object.entries(wages).map(([st, w]) => (
                      <div key={st || "new"} className="grid grid-cols-[72px_minmax(0,1fr)_32px] items-center gap-2">
                        <Input
                          value={st}
                          onChange={(e) => editWage(st, e.target.value.toUpperCase().slice(0, 2), w)}
                          placeholder="CA"
                          className="h-9 bg-white uppercase"
                          maxLength={2}
                        />
                        <Input
                          type="number"
                          step={0.25}
                          min={0}
                          value={Number.isFinite(w) ? w : 0}
                          onChange={(e) => editWage(st, st, parseFloat(e.target.value) || 0)}
                          className="h-9 bg-white text-right"
                        />
                        <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 hover:text-red-600" onClick={() => removeWage(st)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-semibold text-slate-600">Custom cost lines — apply to every new sheet</p>
                <Button variant="outline" size="sm" className="h-7" disabled={lib.length >= 20} onClick={addLib}>
                  <Plus className="mr-1 h-3 w-3" />Add cost
                </Button>
              </div>
              {lib.length === 0 && <p className="text-[11px] text-muted-foreground">No extra cost lines.</p>}
              <div className="space-y-2">
                {lib.map((c, i) => (
                  <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_104px_128px_32px] items-center gap-2">
                    <Input value={c.label} onChange={(e) => editLib(i, { label: e.target.value })} placeholder="Cost name — e.g. VATS fee" className="h-9 bg-white" maxLength={60} />
                    <Input type="number" step={1} min={0} value={Number.isFinite(c.amount) ? c.amount : 0} onChange={(e) => editLib(i, { amount: parseFloat(e.target.value) || 0 })} className="h-9 bg-white text-right" />
                    <Select value={c.frequency} onValueChange={(val) => editLib(i, { frequency: val as DealCostItem["frequency"] })}>
                      <SelectTrigger className="h-9 bg-white"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {COST_FREQ_OPTIONS.map((f) => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 hover:text-red-600" onClick={() => removeLib(i)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button size="sm" className="h-8 bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving || !org} onClick={save}>
                {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
                Save
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <InfoField label="Background check" value={usd2(org?.background_check_cost || 0)} />
              <InfoField label="Credentialing" value={usd2(org?.credentialing_cost || 0)} />
              <InfoField label="Drug screen" value={usd2(org?.drug_screen_cost || 0)} />
              <InfoField label="Lead fee" value={usd2(org?.lead_fee || 0)} />
              <InfoField label="Overhead cost" value={`${usd2(org?.overhead_weekly || 0)}/wk`} />
              <InfoField label="ATS cost" value={`${usd2(org?.ats_cost || 0)} · ${org?.ats_basis === "per_week" ? "per week" : "one-time"}`} />
              <InfoField label="Orientation hours (default)" value={String(org?.orientation_hours_default || 0)} />
              <InfoField label="Orientation pay" value={org?.orientation_pay_mode === "custom" ? `As per clients · ${usd2(org?.orientation_pay_rate || 0)}/hr` : "Same as W-2 rate"} />
              <InfoField label="Minimum W-2" value={`${usd2(org?.minimum_w2 || 0)}/hr${(org?.minimum_w2 || 0) === 0 ? " (off)" : ""}`} />
              <InfoField label="Overtime rule" value={org?.overtime_rule === "ca_daily_8" ? "California — 8hr/day" : "Weekly — 40hr"} />
              <InfoField label="MSP fee default" value="the client's fee" />
            </div>
            {Object.keys(org?.state_min_wages || {}).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {Object.entries(org?.state_min_wages || {}).map(([st, w]) => (
                  <Badge key={st} variant="outline" className="text-[11px] font-medium text-slate-600">{st} ${w}/hr</Badge>
                ))}
              </div>
            )}
            {(org?.company_cost_items || []).length > 0 && (
              <div className="mt-3 space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-600">Custom cost lines</p>
                {(org?.company_cost_items || []).map((c) => (
                  <div key={c.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-1.5">
                    <span className="truncate text-[11px] font-medium text-slate-700">{c.label || "Cost line"}</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">{usd2(c.amount)} · {COST_FREQ_OPTIONS.find((f) => f.key === c.frequency)?.label || c.frequency}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** v152 — COMMUNICATION TEMPLATES and PIPELINE DAYS are TWO SEPARATE CARDS
 *  ("communication template alag aur pipeline alag h … dono alag kr"):
 *  the templates card keeps the BOLD heading, the dropdown (the four
 *  built-ins plus any template the admin ADDS — "add template ka bhi option
 *  dena") and ONE editor below. Same CommsTemplates store as Settings (the
 *  two stay in sync through the endpoint). ADMIN-ONLY — the write endpoint
 *  403s for anyone else. */

/** v152 — the pipeline-days categories the admin answers — ONLY these three
 *  ("pipeline days me funnel, submitted, inactive bs itna hi pooch baki ka
 *  faltu hta de"): the funnel's own buckets. */
const PIPELINE_DAY_CATEGORIES: { key: string; label: string }[] = [
  { key: "funnel", label: "Funnel" },
  { key: "submitted", label: "Submitted" },
  { key: "inactive", label: "Inactive" },
];

const BUILTIN_TEMPLATES: { key: "offer_email_template" | "termination_email_template" | "facebook_template" | "message_template"; label: string; ph: string }[] = [
  {
    key: "offer_email_template",
    label: "Email template — offer",
    ph: "Hi {{firstName}},\n\nGreat news — {{company}} would like to extend an offer for the {{job_title}} role. Reply here and we'll walk you through the package.",
  },
  {
    key: "termination_email_template",
    label: "Email template — termination",
    ph: "Hi {{firstName}},\n\nWe are ending the assignment effective immediately. Final timesheets and travel arrangements will be handled by {{recruiter_name}} — reach out with any questions.",
  },
  {
    key: "facebook_template",
    label: "Facebook template",
    ph: "Hi {{firstName}}! I recruit for {{company}} — came across your profile and thought of our {{job_title}} opening. Mind if I send the details?",
  },
  {
    key: "message_template",
    label: "Text (SMS) template",
    ph: "Hi {{firstName}}, this is {{recruiter_name}} — quick note about a {{job_title}} role. Free for a 5-min call?",
  },
];

function useCommsTemplates() {
  const [tpl, setTpl] = useState<CommsTemplates | null>(null);
  useEffect(() => {
    apiFetch<CommsTemplates>("/api/v1/settings/comms-templates")
      .then(setTpl)
      .catch(() => setTpl(null));
  }, []);
  return [tpl, setTpl] as const;
}

/** v153 — "template me placeholder toh do … ye theory yaha se select kr sake":
 *  the admin writes freely but INSERTS the {{placeholders}} from this list —
 *  first/last name, company, profession + specialty, weekly pay, guaranteed
 *  hours, shift, duration, email, phone, and the rest the senders fill. */
const TEMPLATE_PLACEHOLDERS: { ph: string; label: string }[] = [
  { ph: "firstName", label: "First name" },
  { ph: "lastName", label: "Last name" },
  { ph: "companyName", label: "Company name" },
  { ph: "professionSpecialty", label: "Profession + specialty" },
  { ph: "profession", label: "Profession" },
  { ph: "specialty", label: "Specialty" },
  { ph: "weeklyPay", label: "Weekly pay" },
  { ph: "guaranteedHours", label: "Guaranteed hours" },
  { ph: "shift", label: "Shift" },
  { ph: "duration", label: "Duration" },
  { ph: "email", label: "Email" },
  { ph: "phone", label: "Phone" },
  { ph: "jobTitle", label: "Job title" },
  { ph: "recruiterName", label: "Recruiter name" },
];

function DealSheetCommsPanel() {
  const [tpl, setTpl] = useCommsTemplates();
  const [saving, setSaving] = useState(false);
  // the picked template: a builtin key or "custom:<key>"
  const [picked, setPicked] = useState<string>("offer_email_template");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const taRef = useRef<HTMLTextAreaElement>(null);

  const customChoices = (tpl?.custom_templates || []).map((t) => ({ key: `custom:${t.key}`, label: t.label }));
  const pickedIsCustom = picked.startsWith("custom:");
  const pickedCustom = pickedIsCustom ? (tpl?.custom_templates || []).find((t) => `custom:${t.key}` === picked) : null;
  const currentBuiltin = BUILTIN_TEMPLATES.find((c) => c.key === picked);

  const addTemplate = () => {
    const label = newName.trim();
    if (!tpl || !label) return;
    const key = `t-${Date.now().toString(36)}`;
    setTpl({ ...tpl, custom_templates: [...(tpl.custom_templates || []), { key, label, body: "" }] });
    setPicked(`custom:${key}`);
    setNewName("");
    setAdding(false);
  };

  const setCustomBody = (key: string, body: string) => {
    if (!tpl) return;
    setTpl({
      ...tpl,
      custom_templates: (tpl.custom_templates || []).map((t) => (t.key === key ? { ...t, body } : t)),
    });
  };

  // v153 — insert a {{placeholder}} at the textarea's cursor.
  const insertPlaceholder = (ph: string) => {
    const ta = taRef.current;
    if (!ta || !tpl) return;
    const s = ta.selectionStart ?? ta.value.length;
    const e = ta.selectionEnd ?? s;
    const token = `{{${ph}}}`;
    const next = ta.value.slice(0, s) + token + ta.value.slice(e);
    if (pickedIsCustom && pickedCustom) setCustomBody(pickedCustom.key, next);
    else setTpl({ ...tpl, [picked]: next });
    const caret = s + token.length;
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(caret, caret); });
  };

  const save = async () => {
    if (!tpl) return;
    setSaving(true);
    try {
      const updated = await apiFetch<CommsTemplates>("/api/v1/settings/comms-templates", {
        method: "PATCH",
        body: JSON.stringify(tpl),
      });
      setTpl(updated);
      toast.success("Templates saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save templates");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <MessageSquare className="h-5 w-5 text-sky-600" />
          <h3 className="text-base font-bold text-slate-900">Communication templates</h3>
        </div>
        {!tpl ? (
          <p className="text-xs text-muted-foreground">Loading templates…</p>
        ) : (
          <>
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Template</Label>
                <Select value={picked} onValueChange={setPicked}>
                  <SelectTrigger className="h-9 bg-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BUILTIN_TEMPLATES.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
                    {customChoices.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {!adding ? (
                <Button variant="outline" size="sm" className="h-9" onClick={() => setAdding(true)}>
                  <Plus className="mr-1 h-3.5 w-3.5" />Add template
                </Button>
              ) : (
                <>
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Template name" className="h-9 w-44 bg-white" maxLength={60} />
                  <Button size="sm" className="h-9 bg-emerald-600 text-white hover:bg-emerald-700" disabled={!newName.trim()} onClick={addTemplate}>
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400" onClick={() => { setAdding(false); setNewName(""); }}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>
            <div className="mt-3 space-y-1.5">
              <Label className="text-xs font-medium text-slate-600">{pickedIsCustom ? pickedCustom?.label : currentBuiltin?.label}</Label>
              {pickedIsCustom ? (
                <Textarea
                  ref={taRef}
                  rows={5}
                  className="text-[13px]"
                  placeholder="Write the template — {{placeholders}} swap in live when it is used."
                  value={pickedCustom?.body || ""}
                  onChange={(e) => pickedCustom && setCustomBody(pickedCustom.key, e.target.value)}
                />
              ) : (
                <Textarea
                  ref={taRef}
                  rows={5}
                  className="text-[13px]"
                  placeholder={currentBuiltin?.ph}
                  value={tpl[picked as keyof Omit<CommsTemplates, "stage_days" | "custom_templates">] as string || ""}
                  onChange={(e) => setTpl({ ...tpl, [picked]: e.target.value })}
                />
              )}
              {/* v153 — the placeholder cheatsheet: click one, it drops into the
                  text at the cursor ("admin likhega pr ye yaha se select kr sake"). */}
              <div className="flex flex-wrap items-center gap-1 pt-1">
                <span className="text-[10px] font-semibold text-slate-400">Insert:</span>
                {TEMPLATE_PLACEHOLDERS.map((p) => (
                  <button
                    key={p.ph}
                    type="button"
                    title={`{{${p.ph}}}`}
                    onClick={() => insertPlaceholder(p.ph)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button size="sm" className="h-8 bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving} onClick={save}>
                {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
                Save
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** v152 — the SEPARATE Pipeline days card: only Funnel / Submitted / Inactive
 *  ("bs itna hi pooch baki ka faltu hta de"). Same store, its own save. */
function DealSheetPipelineDaysPanel() {
  const [tpl, setTpl] = useCommsTemplates();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!tpl) return;
    setSaving(true);
    try {
      const updated = await apiFetch<CommsTemplates>("/api/v1/settings/comms-templates", {
        method: "PATCH",
        body: JSON.stringify({ stage_days: tpl.stage_days }),
      });
      setTpl(updated);
      toast.success("Pipeline days saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save pipeline days");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-violet-600" />
          <h3 className="text-base font-bold text-slate-900">Pipeline days</h3>
        </div>
        {!tpl ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {PIPELINE_DAY_CATEGORIES.map((s) => (
                <div key={s.key} className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">{s.label}</Label>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    className="h-9 bg-white text-right"
                    value={tpl.stage_days?.[s.key] || 0}
                    onChange={(e) => setTpl({ ...tpl, stage_days: { ...(tpl.stage_days || {}), [s.key]: Math.max(0, Math.round(parseFloat(e.target.value) || 0)) } })}
                  />
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <Button size="sm" className="h-8 bg-emerald-600 text-white hover:bg-emerald-700" disabled={saving} onClick={save}>
                {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
                Save
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminDealSheets() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  // the org's deal-sheet settings ride THIS page once (the panel edits them)
  const [org, setOrg] = useState<OrgDealSheetSettings | null>(null);
  // v149 — the calculation setup is ADMIN-ONLY: the same admin set that
  // decides deal sheets. Non-admin tab viewers get read-only panels; the
  // PATCH 403s server-side anyway.
  const canAdminSetup = user?.role === "admin" || user?.role === "superadmin" || (user as any)?.is_secondary_admin === true;

  // v151 — THE PAGE IS THE SETUP ("neeche se deal type calculation hta de …
  // neeche se deal sheet calculator hta de … baaki neeche ka sab hta de"):
  // the job list's own deal-sheet calculator does the per-job math, so this
  // page carries ONLY the org setup — "Deal sheet calculation" + the bold
  // "Communication templates" below it.
  useEffect(() => {
    apiFetch<OrgDealSheetSettings>("/api/v1/deal-sheet-settings")
      .then(setOrg)
      .catch(() => setOrg(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-72" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Deal sheets" subtitle="" icon={FileSpreadsheet} />
      <div className="mb-5">
        <FixedCostsPanel org={org} onSaved={setOrg} canAdmin={canAdminSetup} />
      </div>
      {canAdminSetup && (
        <>
          <div className="mb-5">
            <DealSheetCommsPanel />
          </div>
          {/* v152 — the SEPARATE pipeline-days card ("dono alag kr") */}
          <div className="mb-5">
            <DealSheetPipelineDaysPanel />
          </div>
          {/* v156 — the deal-type presets are BACK on this page ("deal sheet
              finance bhi hta de" removed their Settings home) — they render
              right after the calculation setup so the per-type defaults stay
              editable in one place. */}
          <div className="mb-5">
            <DealSheetConfigPanels canAdmin={canAdminSetup} />
          </div>
        </>
      )}
    </div>
  );
}
interface AdminAuditRow {
  id: string;
  action: string;
  category: "users" | "permissions" | "vms" | "submissions" | "system";
  text: string;
  who: string;
  at: string;
}

const AUDIT_FILTERS: { key: "all" | AdminAuditRow["category"]; label: string; dot: string }[] = [
  { key: "all", label: "All", dot: "bg-slate-900" },
  { key: "users", label: "Users", dot: "bg-violet-500" },
  { key: "permissions", label: "Permissions", dot: "bg-amber-500" },
  { key: "vms", label: "VMS", dot: "bg-sky-500" },
  { key: "submissions", label: "Submissions", dot: "bg-emerald-500" },
  { key: "system", label: "System", dot: "bg-slate-400" },
];

// v163 — the clients-style range pills (Today / Weekly / Monthly language):
// the trail is timestamped, so the page can slice it by window.
const AUDIT_RANGES: { key: "all" | "today" | "week" | "month"; label: string; since: () => number }[] = [
  { key: "all", label: "All time", since: () => 0 },
  { key: "today", label: "Today", since: () => Date.now() - 24 * 3600e3 },
  { key: "week", label: "7 days", since: () => Date.now() - 7 * 24 * 3600e3 },
  { key: "month", label: "30 days", since: () => Date.now() - 30 * 24 * 3600e3 },
];

export function AdminAudit() {
  const { navigate } = useAppStore();
  const [rows, setRows] = useState<AdminAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof AUDIT_FILTERS)[number]["key"]>("all");
  const [q, setQ] = useState("");
  // v163 — the clients-style toolbar (the screenshot the user sent): range
  // pills + Per page + a paginated list ("pages kro na") — the trail only
  // ever grows, so it must page.
  const [range, setRange] = useState<(typeof AUDIT_RANGES)[number]["key"]>("all");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);

  useEffect(() => {
    apiFetch<AdminAuditRow[]>("/api/v1/admin/audit")
      .then(setRows)
      .catch((e) => toast.error(e.message || "Failed to load audit log"))
      .finally(() => setLoading(false));
  }, []);

  // pill counts — per category over the WHOLE trail (like the clients
  // board's All 5 / Active 5), not narrowed by the search or the range
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length };
    for (const f of AUDIT_FILTERS) {
      if (f.key !== "all") c[f.key] = rows.filter((r) => r.category === f.key).length;
    }
    return c;
  }, [rows]);

  const since = (AUDIT_RANGES.find((rg) => rg.key === range) || AUDIT_RANGES[0]).since();
  const filtered = rows.filter((r) => {
    if (filter !== "all" && r.category !== filter) return false;
    if (since && (!r.at || new Date(r.at).getTime() < since)) return false;
    if (!q.trim()) return true;
    return `${r.text} ${r.who} ${r.action}`.toLowerCase().includes(q.toLowerCase().trim());
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, totalPages);
  const pageRows = filtered.slice((current - 1) * pageSize, current * pageSize);

  return (
    <div>
      {/* v163 — a DASHBOARD SUB-VIEW ("usko dashboard ke andr rakho — dashboard
          wala tab rahe aur back kr sake"): the nav highlights Dashboard while
          this page is open (topbar/sidebar activeView mapping) and a back
          link sits on top. Entry points: the dashboard card's "Open audit log". */}
      <button
        onClick={() => navigate("dashboard")}
        className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />Back to dashboard
      </button>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Audit log"
          subtitle="Every action since day one — append-only: nothing can be deleted or edited, only viewed"
          icon={History}
        />
        {/* v88 — ADDITIVE: CSV export of the visible trail (view-only is fine —
            exporting is reading, not mutating) */}
        <Button
          variant="outline"
          className="mb-5"
          disabled={!filtered.length}
          onClick={() =>
            downloadCsv("audit-log.csv", [
              ["When", "Who", "Category", "Action", "What happened"],
              ...filtered.map((r) => [r.at ? format(new Date(r.at), "MMM d, yyyy HH:mm") : "", r.who, r.category, r.action, r.text]),
            ])
          }
        >
          <FileDown className="mr-2 h-4 w-4" />Export CSV
        </Button>
      </div>

      {/* Category pills WITH COUNTS — the same pill language as the clients
          board's All 5 / Active 5 (active = filled emerald, idle = outlined) */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {AUDIT_FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => { setFilter(f.key); setPage(1); }}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all",
              filter === f.key
                ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/25"
                : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300",
            )}
          >
            <span className={cn("h-2 w-2 rounded-full", filter === f.key ? "bg-white" : f.dot)} />
            {f.label}
            <span className={cn("rounded-full px-1.5 text-[10px] font-bold", filter === f.key ? "bg-white/25 text-white" : "bg-slate-100 text-slate-500")}>
              {counts[f.key] ?? 0}
            </span>
          </button>
        ))}
      </div>

      <Card className="border-slate-200/80 shadow-sm">
        <CardContent className="p-3">
          {/* Toolbar row: search + range pills + Per page (the funnel's
              toolbar language) */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder="Search the trail…"
                className="h-9 pl-8"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {AUDIT_RANGES.map((rg) => (
                <button
                  key={rg.key}
                  onClick={() => { setRange(rg.key); setPage(1); }}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-semibold transition-all",
                    range === rg.key
                      ? "bg-slate-900 text-white shadow-sm shadow-slate-900/15"
                      : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300",
                  )}
                >
                  {rg.label}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground hidden sm:inline">Per page</span>
              <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(parseInt(v)); setPage(1); }}>
                <SelectTrigger className="h-9 w-20 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[10, 25, 50].map((ps) => (
                    <SelectItem key={ps} value={String(ps)}>{ps}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4 border-slate-200/80 shadow-sm">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : (
            <>
              <div className="divide-y divide-slate-100">
                {pageRows.map((r) => {
                  const f = AUDIT_FILTERS.find((x) => x.key === r.category);
                  return (
                    <div key={r.id} className="flex items-start gap-3 px-4 py-3">
                      <span className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", f?.dot || "bg-slate-300")} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] text-slate-800">{r.text}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          <span className="font-semibold text-slate-600">{r.who}</span>
                          {" · "}
                          {r.at ? formatDistanceToNow(new Date(r.at), { addSuffix: true }) : "—"}
                          {" · "}
                          <span className="font-mono">{r.action.replace(/_/g, " ")}</span>
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        {r.category}
                      </span>
                    </div>
                  );
                })}
                {!filtered.length && (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {rows.length ? "Nothing matches this filter or range" : "No audit entries yet"}
                  </p>
                )}
              </div>
              {/* v163 — pagination footer (the funnel's Showing X–Y of Z) */}
              {filtered.length > 0 && (
                <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
                  <p className="text-xs text-muted-foreground">
                    Showing {(current - 1) * pageSize + 1}–{Math.min(current * pageSize, filtered.length)} of {filtered.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" className="h-7 px-2" disabled={current <= 1} onClick={() => setPage(current - 1)}>
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <span className="text-xs font-semibold text-slate-600">Page {current} of {totalPages}</span>
                    <Button variant="outline" size="sm" className="h-7 px-2" disabled={current >= totalPages} onClick={() => setPage(current + 1)}>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
/* ------------------------------------------------------------------ */
/* 9. BILLING (v90) — subscription, payment method, usage & invoices   */
/* ------------------------------------------------------------------ */

interface BillingInvoiceVm {
  id: string;
  number: string;
  org_name: string;
  date: string;
  period: string;
  plan: string;
  cycle: string;
  amount: number;
  status: "Paid" | "Due" | "Failed";
  /** v156 — every invoice is issued by ARYM */
  issuer?: string;
}

interface AdminBillingData {
  org_id: string;
  org_name: string;
  plan: string;
  plan_name: string;
  cycle: "monthly" | "yearly";
  price_monthly: number;
  price_yearly: number;
  seats: number;
  renewal: string;
  days_to_renewal: number;
  payment_method: { brand: string; last4: string; expiry: string; holder: string } | null;
  amount_due: number;
  // v170 — reminder banner fields ("sirf admin ko")
  is_trial: boolean;
  trial_days_left: number | null;
  // v156 — usage is TWO numbers ("usage me bs itne dikhao kitne active user h,
  // kitne clients h") — active users + clients
  usage: { active_users: number; clients: number };
  plans: { id: string; name: string; monthly: number; yearly: number; seats: number; blurb: string; features: string[] }[];
  invoices: BillingInvoiceVm[];
}

const INVOICE_TONE: Record<string, string> = {
  Paid: "bg-emerald-100 text-emerald-700",
  Due: "bg-amber-100 text-amber-700",
  Failed: "bg-red-100 text-red-700",
};

const billingUsd = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;

export function AdminBilling() {
  // v170 — "remind krane ke liye sirf admin ko": the trial / payment reminder
  // banner shows ONLY to the primary admin — secondary admins, managers and
  // recruiters never see billing nudges.
  const { user } = useAuth();
  const [data, setData] = useState<AdminBillingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // the cycle the plan cards are PRICED in (preview only — the real cycle
  // changes when a plan/cycle switch is confirmed)
  const [cycleView, setCycleView] = useState<"monthly" | "yearly">("monthly");
  const [cardOpen, setCardOpen] = useState(false);
  const [card, setCard] = useState({ brand: "Visa", last4: "", expiry: "", holder: "" });
  // v156 — the receipt opens INLINE under its invoice row (ARYM-branded,
  // "recipet koi bhi sahi design krna arym ke naam se ayega billing")
  const [receiptOpen, setReceiptOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<AdminBillingData>("/api/v1/admin/billing")
      .then((d) => {
        setData(d);
        setCycleView(d.cycle);
      })
      .catch((e) => toast.error(e.message || "Failed to load billing"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  /** v90 — self-serve plan / cycle switch (issues an invoice today) */
  async function switchPlan(planId: string, cycle: "monthly" | "yearly") {
    if (!data) return;
    const target = data.plans.find((p) => p.id === planId);
    const price = cycle === "yearly" ? target?.yearly : target?.monthly;
    const label = planId === "growth" ? "Growth" : "Enterprise";
    if (!window.confirm(`Switch to the ${label} plan (${cycle} — ${billingUsd(price || 0)}${cycle === "yearly" ? "/yr" : "/mo"})? An invoice is issued today.`)) return;
    setBusy(true);
    try {
      const next = await apiFetch<AdminBillingData>("/api/v1/admin/billing/plan", {
        method: "POST",
        body: JSON.stringify({ plan_id: planId, cycle }),
      });
      setData(next);
      setCycleView(next.cycle);
      toast.success("Subscription updated — a new invoice was issued");
    } catch (e: any) {
      toast.error(e.message || "Could not update the subscription");
    } finally {
      setBusy(false);
    }
  }

  /** v90 — update the card on file */
  async function saveCard() {
    setBusy(true);
    try {
      const next = await apiFetch<AdminBillingData>("/api/v1/admin/billing/payment-method", {
        method: "POST",
        body: JSON.stringify(card),
      });
      setData(next);
      setCardOpen(false);
      setCard({ brand: "Visa", last4: "", expiry: "", holder: "" });
      toast.success("Payment method updated");
    } catch (e: any) {
      toast.error(e.message || "Could not update the card");
    } finally {
      setBusy(false);
    }
  }

  /** v156 — the ARYM receipt renders INLINE (no CSV dump): a designed slip
   *  with the ARYM mark, the billed org, the plan line and the paid stamp. */
  function ReceiptCard({ inv }: { inv: BillingInvoiceVm }) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-3 rounded-t-xl bg-slate-900 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500 text-lg font-black text-white">A</div>
          <div className="min-w-0 flex-1">
            <p className="text-base font-black tracking-tight text-white">ARYM</p>
            <p className="text-[10px] font-medium uppercase tracking-widest text-slate-300">Healthcare Staffing Platform</p>
          </div>
          <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase", INVOICE_TONE[inv.status] || "bg-slate-100 text-slate-600")}>
            {inv.status}
          </span>
        </div>
        <div className="space-y-3 px-5 py-4">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-bold text-slate-900">Receipt</p>
            <p className="font-mono text-xs font-semibold text-slate-500">{inv.number}</p>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span className="text-slate-500">Billed to</span><span className="font-semibold text-slate-800">{inv.org_name}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Date</span><span className="text-slate-700">{format(new Date(inv.date), "MMM d, yyyy")}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Billing period</span><span className="text-slate-700">{inv.period}</span></div>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold capitalize text-slate-900">{inv.plan} plan</p>
                <p className="text-[10px] uppercase tracking-wide text-slate-500">{inv.cycle} billing</p>
              </div>
              <p className="text-lg font-black tracking-tight text-slate-900">{billingUsd(inv.amount)}</p>
            </div>
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-xs">
              <span className="font-semibold text-slate-600">Total {inv.status === "Paid" ? "paid" : "due"}</span>
              <span className="font-bold text-slate-900">{billingUsd(inv.amount)}</span>
            </div>
          </div>
          <p className="pt-1 text-center text-[10px] text-slate-400">Issued by ARYM billing · this receipt was generated by the ARYM platform</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-72" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (!data) return null;

  const cardValid = /^\d{4}$/.test(card.last4) && /^\d{2}\/\d{2}$/.test(card.expiry);

  const trialEnding = data.is_trial && data.trial_days_left !== null && data.trial_days_left <= 7;
  const showReminder = user?.role === "admin" && (trialEnding || data.amount_due > 0);

  return (
    <div>
      <PageHeader title="Billing" subtitle={`Subscription, payment method and invoices — ${data.org_name}`} icon={CreditCard} />

      {/* v170 — the reminder banner: trial ending / invoice due (admin only) */}
      {showReminder && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-[13px] font-medium">
            {trialEnding && (
              <p>
                Trial ends in {data.trial_days_left} day{data.trial_days_left === 1 ? "" : "s"}
                {!data.payment_method && " and there is no card on file"} — pick a plan below to keep the workspace running.
              </p>
            )}
            {data.amount_due > 0 && (
              <p>
                Invoice due — {billingUsd(data.amount_due)} payable by {format(new Date(data.renewal), "MMM d, yyyy")}.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Top row: current plan / payment method / usage */}
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current plan</p>
              <Badge className="bg-emerald-100 text-emerald-700">{data.plan_name}</Badge>
            </div>
            <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {billingUsd(data.cycle === "yearly" ? data.price_yearly : data.price_monthly)}
              <span className="text-sm font-medium text-slate-500">/{data.cycle === "yearly" ? "yr" : "mo"}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {data.plan === "trial"
                ? `Trial — ends ${format(new Date(data.renewal), "MMM d, yyyy")}`
                : `Renews ${format(new Date(data.renewal), "MMM d, yyyy")} · in ${data.days_to_renewal} days`}
            </p>
            {data.amount_due > 0 && (
              <p className="mt-2 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                {billingUsd(data.amount_due)} due
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Payment method</p>
            {data.payment_method ? (
              <div className="mt-3 flex items-center gap-3">
                <div className="flex h-9 w-12 items-center justify-center rounded-md bg-slate-900 text-white">
                  <CreditCard className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {data.payment_method.brand} •••• {data.payment_method.last4}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    Expires {data.payment_method.expiry} · {data.payment_method.holder}
                  </p>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">No card on file.</p>
            )}
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => {
                setCard({
                  brand: data.payment_method?.brand || "Visa",
                  last4: "",
                  expiry: data.payment_method?.expiry || "",
                  holder: data.payment_method?.holder || "",
                });
                setCardOpen(true);
              }}
            >
              <CreditCard className="mr-2 h-3.5 w-3.5" />
              {data.payment_method ? "Update card" : "Add card"}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            {/* v156 — usage is TWO numbers: active users + clients ("usage me
                bs itne dikhao kitne active user h, kitne clients h") */}
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Usage</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-slate-50 px-3 py-3">
                <p className="text-2xl font-black tracking-tight text-slate-900">{data.usage.active_users}</p>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Active users</p>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-3">
                <p className="text-2xl font-black tracking-tight text-slate-900">{data.usage.clients}</p>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Clients</p>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">Active accounts in the workspace and client companies on file.</p>
          </CardContent>
        </Card>
      </div>

      {/* Plan switcher */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Change plan</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Billing cycle</span>
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
            {(["monthly", "yearly"] as const).map((c) => (
              <button
                key={c}
                onClick={() => setCycleView(c)}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-semibold capitalize transition-all",
                  cycleView === c ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                {c}
              </button>
            ))}
          </div>
          {cycleView === "yearly" && (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">2 months free</span>
          )}
        </div>
      </div>

      {/* v156 — ONE paid plan: Growth ($499, AI included) + the dashed Trial
          card. Enterprise is gone ("enterprise mt bna q ki kuch bnaya hi nhi
          maine") — the grid carries exactly two cards now. */}
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {data.plans.map((p) => {
          const isCurrentPlan = data.plan === p.id;
          const isCurrentFull = isCurrentPlan && data.cycle === cycleView;
          const price = cycleView === "yearly" ? p.yearly : p.monthly;
          return (
            <Card key={p.id} className={cn("border-slate-200/80", isCurrentPlan && "ring-2 ring-emerald-600")}>
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-slate-900">{p.name}</p>
                  {isCurrentPlan && <Badge className="bg-emerald-100 text-emerald-700">Current</Badge>}
                </div>
                <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
                  {billingUsd(price)}
                  <span className="text-xs font-medium text-slate-500">/{cycleView === "yearly" ? "yr" : "mo"}</span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{p.blurb}</p>
                <ul className="mt-3 space-y-1.5">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-slate-600">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  className={cn("mt-4 w-full", isCurrentPlan ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-slate-900 hover:bg-slate-800 text-white")}
                  disabled={busy || isCurrentFull}
                  onClick={() => switchPlan(p.id, cycleView)}
                >
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {isCurrentFull ? "Current plan" : isCurrentPlan ? `Switch to ${cycleView} billing` : `Switch to ${p.name}`}
                </Button>
              </CardContent>
            </Card>
          );
        })}
        {/* Trial — informational only (new organizations start here) */}
        <Card className="border-dashed border-slate-300 bg-slate-50/50">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-500">Trial</p>
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-slate-500">
              $0<span className="text-xs font-medium text-slate-400">/14 days</span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">For new organizations only — every workspace starts here before upgrading.</p>
            <ul className="mt-3 space-y-1.5">
              {["3 seats included", "Full pipeline access", "Upgrade anytime"].map((f) => (
                <li key={f} className="flex items-start gap-2 text-xs text-slate-500">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {f}
                </li>
              ))}
            </ul>
            <Button variant="outline" className="mt-4 w-full" disabled>
              Not available as a downgrade
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Invoices */}
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Invoices</p>
              <p className="text-xs text-muted-foreground">{data.invoices.length} total · newest first</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!data.invoices.length}
              onClick={() =>
                downloadCsv("invoices.csv", [
                  ["Invoice", "Organization", "Date", "Period", "Plan", "Cycle", "Amount", "Status"],
                  ...data.invoices.map((i) => [i.number, i.org_name, format(new Date(i.date), "MMM d, yyyy"), i.period, i.plan, i.cycle, i.amount, i.status]),
                ])
              }
            >
              <FileDown className="mr-2 h-4 w-4" />Export CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Period</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.invoices.map((inv) => (
                  <Fragment key={inv.id}>
                    <tr className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-800">{inv.number}</td>
                      <td className="px-4 py-2.5 text-slate-600">{inv.date ? format(new Date(inv.date), "MMM d, yyyy") : "—"}</td>
                      <td className="px-4 py-2.5 text-slate-600">{inv.period}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        <span className="capitalize">{inv.plan}</span>
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{inv.cycle}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{billingUsd(inv.amount)}</td>
                      <td className="px-4 py-2.5">
                        <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", INVOICE_TONE[inv.status] || "bg-slate-100 text-slate-600")}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {/* v156 — the ARYM receipt opens inline under the row */}
                        <button
                          onClick={() => setReceiptOpen(receiptOpen === inv.id ? null : inv.id)}
                          title={`${receiptOpen === inv.id ? "Hide" : "View"} the ${inv.number} receipt`}
                          className={cn(
                            "inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors",
                            receiptOpen === inv.id ? "bg-slate-900 text-white" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
                          )}
                        >
                          <FileDown className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                    {receiptOpen === inv.id && (
                      <tr>
                        <td colSpan={7} className="border-b border-slate-100 bg-slate-50/60 px-4 py-5">
                          <ReceiptCard inv={inv} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {!data.invoices.length && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">No invoices yet</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Update card dialog */}
      <Dialog open={cardOpen} onOpenChange={setCardOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Update payment method</DialogTitle>
            <DialogDescription>The card on file is charged automatically on each renewal.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-1">
            <div className="grid gap-1.5">
              <Label htmlFor="card-brand">Card brand</Label>
              <Select value={card.brand} onValueChange={(v) => setCard({ ...card, brand: v })}>
                <SelectTrigger id="card-brand"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Visa">Visa</SelectItem>
                  <SelectItem value="Mastercard">Mastercard</SelectItem>
                  <SelectItem value="Amex">Amex</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="card-last4">Card number (last 4 digits)</Label>
              <Input
                id="card-last4"
                value={card.last4}
                maxLength={4}
                inputMode="numeric"
                placeholder="4242"
                onChange={(e) => setCard({ ...card, last4: e.target.value.replace(/\D/g, "") })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="card-expiry">Expiry (MM/YY)</Label>
                <Input
                  id="card-expiry"
                  value={card.expiry}
                  maxLength={5}
                  placeholder="09/28"
                  onChange={(e) => setCard({ ...card, expiry: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="card-holder">Cardholder</Label>
                <Input
                  id="card-holder"
                  value={card.holder}
                  placeholder="Admin User"
                  onChange={(e) => setCard({ ...card, holder: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCardOpen(false)}>Cancel</Button>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy || !cardValid} onClick={saveCard}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save card
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 10. v91 — PIPELINE (org-wide)                                       */
/* ------------------------------------------------------------------ */
/* The admin console's Pipeline page. v117–v118 moved the four KPI cards
   here; v119 rebuilds the page around them (user spec):
   • FOUR manager-dashboard funnel cards in the user's order — Placements,
     Onboarding, Offers, Submissions — each with its two sub-rows
     (Placements: End soon / Extension · Onboarding: Ready to start /
     Ghosting · Offers: < 24 hrs / > 24 hrs · Submissions: Offer / Interview).
     No "Pipeline momentum" header, no weekly/monthly toggle, no momentum
     numbers — the badge is the LIVE count, exactly the manager's cards.
   • The GP corner card (the recruiter Placement page's "Total GM" DNA):
     weekly GP running on placements + GP locked on saved offer deal
     sheets, top right, screenshot style.
   • The toolbar swaps the old active/offers/placed chips for the recruiter
     page's shape: recruiter dropdown + clients on the left, then the icon
     search, and Today / Yesterday quick filters in the right corner.
   • PLACEMENTS is the default selected card and the manager-style candidate
     LIST (the stage-page table the manager's cards open) always renders
     below; the old stage-chip + kanban board default is REMOVED.
   v122 — the user's polish pass:
   • the recruiter-page screenshot chrome the embedded lists carried (their
     own "Placement" title + trophy badge + Total GM card + recruiter chips
     + search + Filter + Per page) is GONE — the Pipeline toolbar owns ALL
     the controls; Filter + Per page now sit right beside the Today /
     Yesterday chips, on their left.
   • the KPI cards' sub-rows are CLICKABLE — each drills the list below in
     place to exactly that bucket (End soon = the assignments about to end,
     EVERY one of them, all rows clickable/expandable), never the old
     "Back to all placements" sub-view. */

interface AdminPipelineItem {
  id: string;
  candidate_id: string;
  candidate_name: string;
  candidate_specialty: string | null;
  candidate_location: string | null;
  job_title: string;
  job_no: number | null;
  client: string | null;
  facility: string | null;
  recruiter: string | null;
  submitted_at: string;
  last_activity_at: string | null;
  /** v117 — the submission's own pipeline stage (NEW | REVIEW | … | PLACED) —
   *  the momentum-card slices match on it. ADDITIVE. */
  stage: string;
  // v116 — ADDITIVE board fields: the job's Hot flag + the deal sheet's weekly
  // gross profit (the money sitting on OFFER / PLACED columns).
  is_hot?: boolean;
  gp_weekly?: number | null;
  // v117 — ADDITIVE: start_date slices PLACED into onboarding (future start)
  // vs placement (already started); offer_entered_at powers the < 24 hrs /
  // > 24 hrs offer split. Null when not applicable.
  start_date?: string | null;
  offer_entered_at?: string | null;
  // v118 — ADDITIVE: the PLACED row's sub-statuses (the SAME onboarding_stage /
  // placement_stage the recruiter's cards + the overview funnel count) — powers
  // the momentum cards' sub-rows (Ready to start / Ghosting / End soon /
  // Extension) and their click-through candidate lists.
  onboarding_stage?: string | null;
  placement_stage?: string | null;
}

/** v117 — one momentum window: entries in the window vs the window before it. */
interface AdminPipelineMomentum {
  count: number;
  prev: number;
  pct: number;
}

/** v117 — the moved momentum-card numbers (backend adminApi.pipeline.cards):
 *  the SAME buckets the overview funnel uses + the offers age split.
 *  v118 — offers gains the SAME momentum line the original dashboard card had. */
interface AdminPipelineCards {
  submissions: { live: number; momentum: { weekly: AdminPipelineMomentum; monthly: AdminPipelineMomentum } };
  offers: { live: number; fresh: number; stale: number; momentum?: { weekly: AdminPipelineMomentum; monthly: AdminPipelineMomentum } };
  onboarding: { live: number; momentum: { weekly: AdminPipelineMomentum; monthly: AdminPipelineMomentum } };
  placements: { live: number; momentum: { weekly: AdminPipelineMomentum; monthly: AdminPipelineMomentum } };
}

interface AdminPipelineData {
  columns: { stage: string; label: string; items: AdminPipelineItem[] }[];
  totals: { total: number; placed: number; offers: number };
  cards?: AdminPipelineCards; // v117 (optional — older cached payloads)
}

/** v120 — the pipeline item's OWN day filters were removed with the custom
 *  table (the embedded manager lists filter server-side now). The offers age
 *  split (fresh < 24 hrs) still keys on this. */
function pipelineHoursSince(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.max(0, (Date.now() - t) / 3600000);
}

/** v120 — the ONE bucket resolver, module scope so the Clients page's snapshot
 *  cards count EXACTLY what the Pipeline page's cards count (the v118 rule: a
 *  badge's number can never disagree with the list it opens). Unknown offer
 *  age can't be proven fresh → the > 24 hrs bucket; ready / ghost / end_soon /
 *  extension match the SAME onboarding_stage / placement_stage the overview
 *  funnel counts. */
function pipelineBucketOf(i: AdminPipelineItem, c: PipelineCardKey, r: PipelineRowKey | null): boolean {
  switch (c) {
    case "submissions": {
      // the Offer row counts the OFFER column (the ORIGINAL dashboard card's
      // rule: Offer row = the live offers count, NOT pre-offer only); the card
      // itself (row = null) and the Interview row stay pre-offer.
      if (r === "offer") return i.stage === "OFFER";
      if (!PIPELINE_SUBMISSION_STAGES.includes(i.stage)) return false;
      if (!r) return true;
      return i.stage === "INTERVIEW";
    }
    case "offers": {
      if (i.stage !== "OFFER") return false;
      if (!r) return true;
      const h = pipelineHoursSince(i.offer_entered_at);
      return r === "fresh" ? h != null && h < 24 : h == null || h >= 24;
    }
    case "onboarding": {
      if (!(i.stage === "PLACED" && !!i.start_date && new Date(i.start_date).getTime() > Date.now())) return false;
      if (!r) return true;
      return r === "ready" ? i.onboarding_stage === "ready_to_start" : i.onboarding_stage === "not_responding";
    }
    case "placements": {
      if (!(i.stage === "PLACED" && (!i.start_date || new Date(i.start_date).getTime() <= Date.now()))) return false;
      if (!r) return true;
      return r === "end_soon" ? i.placement_stage === "end_soon" : i.placement_stage === "extension";
    }
    default:
      return false;
  }
}

/** v120 — when did the item ENTER its bucket — the same dates the embedded
 *  lists' Today / Yesterday filters key on (submissions: submitted day ·
 *  offers: the day the offer landed · onboarding: last pipeline activity ·
 *  placements: the start date). Powers the Clients page's Today / Weekly /
 *  Monthly snapshot. */
function pipelineEntryAt(i: AdminPipelineItem, c: PipelineCardKey): string | null {
  switch (c) {
    case "submissions":
      return i.submitted_at || null;
    case "offers":
      return i.offer_entered_at || i.submitted_at || null;
    case "onboarding":
      return i.last_activity_at || i.submitted_at || null;
    case "placements":
      return i.start_date || i.submitted_at || null;
    default:
      return null;
  }
}

/** v121 — the Clients snapshot's LOCAL calendar-day key (yyyy-MM-dd in the
 *  browser's timezone) so "Today" means the admin's today, not UTC's. */
function snapDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** v92 — the 7 pipeline stages, for the Pipeline page's stage-chip filter and
 *  the dashboard's ?stage= deep-links. Mirrors the backend ADMIN_PIPELINE. */
const ADMIN_PIPELINE_STAGES = ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"];

/** v120 — the four KPI cards' STATIC definition (label / blurb / icon / the
 *  two sub-rows) — shared by the Pipeline page and the Clients page's snapshot
 *  so both pages render the same cards from the same words. The per-page
 *  ORDER differs: the Pipeline runs Placements → Onboarding → Offers →
 *  Submissions (the user's order); the Clients snapshot reads Submissions →
 *  Onboarding → Placements → Offers (as the user listed them). */
const PIPELINE_SUBMISSION_STAGES = ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW"];
type PipelineCardKey = "submissions" | "offers" | "onboarding" | "placements";
type PipelineRowKey = "offer" | "interview" | "fresh" | "stale" | "ready" | "ghost" | "end_soon" | "extension";
interface PipelineCardRowDef { label: string; row: PipelineRowKey; color: string }
interface PipelineCardDef {
  key: PipelineCardKey;
  label: string;
  blurb: string;
  icon: React.ElementType;
  rows: PipelineCardRowDef[];
}
const PIPELINE_KPI_CARD_DEFS: Record<PipelineCardKey, PipelineCardDef> = {
  placements: {
    key: "placements", label: "Placements", blurb: "Placed — assignment running", icon: Trophy,
    rows: [
      { label: "End soon", row: "end_soon", color: "text-amber-600" },
      { label: "Extension", row: "extension", color: "text-blue-600" },
    ],
  },
  onboarding: {
    key: "onboarding", label: "Onboarding", blurb: "Placed — start date ahead", icon: ClipboardCheck,
    rows: [
      { label: "Ready to start", row: "ready", color: "text-emerald-600" },
      { label: "Ghosting", row: "ghost", color: "text-red-600" },
    ],
  },
  offers: {
    key: "offers", label: "Offers", blurb: "Sitting at Offer right now", icon: BadgeCheck,
    rows: [
      { label: "Less than 24 hrs", row: "fresh", color: "text-emerald-600" },
      { label: "More than 24 hrs", row: "stale", color: "text-red-600" },
    ],
  },
  submissions: {
    key: "submissions", label: "Submissions", blurb: "Every pre-offer stage, org-wide", icon: Send,
    rows: [
      { label: "Offer", row: "offer", color: "text-emerald-600" },
      { label: "Interview", row: "interview", color: "text-cyan-600" },
    ],
  },
};
const PIPELINE_CARD_ORDER: PipelineCardKey[] = ["placements", "onboarding", "offers", "submissions"];
const CLIENTS_CARD_ORDER: PipelineCardKey[] = ["submissions", "onboarding", "placements", "offers"];
/** v119 — the dashboard's ?stage= deep-links select the card that owns the
 *  stage (pre-offer → Submissions, OFFER → Offers, PLACED → Placements). */
const STAGE_TO_CARD: Record<string, PipelineCardKey> = {
  NEW: "submissions",
  REVIEW: "submissions",
  APPROVED: "submissions",
  FEEDBACK: "submissions",
  INTERVIEW: "submissions",
  OFFER: "offers",
  PLACED: "placements",
};

export function AdminPipeline() {
  const { params } = useAppStore();
  const [data, setData] = useState<AdminPipelineData | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  // v116 — org-wide slicing: recruiter + client filters. v120 — the recruiter
  // options come from the team roster (IDS, not names): the embedded manager
  // lists filter by recruiter id, so the select must send ids too.
  const [rec, setRec] = useState("all");
  const [cli, setCli] = useState("all");
  const [recruiters, setRecruiters] = useState<Array<{ id: string; name: string }>>([]);
  // v119 — the selected KPI card whose candidate list renders below.
  // PLACEMENTS is the default (the old stage-board default view is gone).
  // v120 — the list IS the manager's real stage page now (the embed prop).
  const [open, setOpen] = useState<PipelineCardKey>("placements");
  // v120 — Today / Yesterday: ONLY these two chips, TODAY is the default and
  // one of them is ALWAYS active (no "all" state — the page shows today's or
  // yesterday's people, never everything at once).
  const [day, setDay] = useState<"today" | "yesterday">("today");
  // v122 — the KPI cards' sub-rows are CLICKABLE now (user: "sare ke saare
  // clickable"): clicking one drills the embedded list below IN PLACE — the
  // SAME manager-style list, filtered to that sub-row (End soon / Extension /
  // Ready / Ghosting / < 24 hrs / > 24 hrs / Offer / Interview). NO "Back to
  // all …" view — clicking the card body (or the × chip in the toolbar, or the
  // sub-row again) clears the drill. While a drill is active the Today /
  // Yesterday quick filter stands down for the list, so the drill shows EVERY
  // matching row — the number on the sub-row and the list can never disagree
  // (the v118 rule).
  const [rowDrill, setRowDrill] = useState<{ card: PipelineCardKey; row: PipelineRowKey } | null>(null);
  // v122 — the toolbar's Filter dropdown + Per page select (moved OUT of the
  // embedded lists' own chrome — the recruiter-page screenshot header above
  // the lists is GONE). They drive whichever list is open via the embed prop.
  const [attr, setAttr] = useState<{ professions: string[]; specialties: string[]; states: string[]; sources: string[]; availabilities: string[] }>({
    professions: [], specialties: [], states: [], sources: [], availabilities: [],
  });
  const [pageSize, setPageSize] = useState(20);
  // v122 — the Filter dropdown's options: the SAME attribute values the lists'
  // own dropdowns offer (one cheap probe of the placement list endpoint).
  const [filterOpts, setFilterOpts] = useState<{ professions: string[]; specialties: string[]; states: string[] }>({
    professions: [], specialties: [], states: [],
  });
  useEffect(() => {
    apiFetch<{ filter_options?: { professions?: string[]; specialties?: string[]; states?: string[] } }>("/api/v1/submissions/placement-list?page=1&page_size=1&team=1")
      .then((r) => setFilterOpts({
        professions: r.filter_options?.professions || [],
        specialties: r.filter_options?.specialties || [],
        states: r.filter_options?.states || [],
      }))
      .catch(() => {});
  }, []);

  /** v122 — a sub-row click: select that card AND drill to the row. Clicking
   *  the same row again clears the drill (back to the whole card list). */
  function toggleRowDrill(card: PipelineCardKey, row: PipelineRowKey) {
    setOpen(card);
    setRowDrill((prev) => (prev && prev.card === card && prev.row === row ? null : { card, row }));
  }
  // v92 — the dashboard's stage cards deep-link here with ?stage=NEW|REVIEW|….
  // v119 — a stage param now SELECTS the card that owns the stage. Adjusted
  // during RENDER (the React-recommended "adjust state when a prop changes"
  // pattern) so a fresh navigate() re-selects without an effect.
  const paramStage = params?.stage && ADMIN_PIPELINE_STAGES.includes(params.stage) ? params.stage : null;
  const [seenParam, setSeenParam] = useState<string | null>(paramStage);
  if (paramStage !== seenParam) {
    setSeenParam(paramStage);
    if (paramStage) setOpen(STAGE_TO_CARD[paramStage]);
  }

  useEffect(() => {
    Promise.all([
      apiFetch<AdminPipelineData>("/api/v1/admin/pipeline"),
      apiFetch<{ items: Array<{ id: string; name: string }> }>("/api/v1/manager/recruiters")
        .then((r) => setRecruiters(r.items || []))
        .catch(() => setRecruiters([])),
    ])
      .then(([p]) => setData(p))
      .catch((e) => toast.error(e.message || "Failed to load pipeline"))
      .finally(() => setLoading(false));
  }, []);

  // v120 — the ONE bucket resolver moved to MODULE scope (pipelineBucketOf) so
  // the Clients page's snapshot cards count EXACTLY what these cards count.
  const allItems = data?.columns.flatMap((c) => c.items) || [];
  const bucketCount = (c: PipelineCardKey, r: PipelineRowKey | null): number =>
    allItems.filter((i) => pipelineBucketOf(i, c, r)).length;

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-72" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (!data) return null;

  // v116 — the client filter options: every client that has at least one
  // candidate on the page, alphabetical. (v120 — recruiter options come from
  // the team roster fetched above.)
  const clientOptions = [...new Set(data.columns.flatMap((c) => c.items.map((i) => i.client).filter(Boolean) as string[]))].sort();
  // v119 — org-wide weekly GP for the right-corner card (the recruiter
  // Placement page's "Total GM" DNA): locked on saved OFFER deal sheets,
  // running on PLACED ones.
  const offerItems = data.columns.find((c) => c.stage === "OFFER")?.items || [];
  const placedItems = data.columns.find((c) => c.stage === "PLACED")?.items || [];
  const offerGp = offerItems.reduce((n, i) => n + (i.gp_weekly || 0), 0);
  const placedGp = placedItems.reduce((n, i) => n + (i.gp_weekly || 0), 0);
  const filtered = rec !== "all" || cli !== "all";
  // v122 — the ACTIVE sub-row drill (only applies when its own card's list is
  // the one open below) + its display label for the toolbar chip.
  const drill = rowDrill && rowDrill.card === open ? rowDrill.row : null;
  const drillLabel = rowDrill
    ? PIPELINE_KPI_CARD_DEFS[rowDrill.card].rows.find((r) => r.row === rowDrill.row)?.label || rowDrill.row
    : null;
  const attrCount = attr.professions.length + attr.specialties.length + attr.states.length + attr.sources.length + attr.availabilities.length;

  // v120 — the FOUR KPI cards from the shared defs, in the user's order
  // (Placements / Onboarding / Offers / Submissions). The sub-rows are
  // DISPLAY-ONLY counters (the user removed the drill-down flow — clicking a
  // sub-row must not open a "Back to all …" list view anymore).
  const stageCards = PIPELINE_CARD_ORDER.map((k) => ({
    ...PIPELINE_KPI_CARD_DEFS[k],
    live: bucketCount(k, null),
    rows: PIPELINE_KPI_CARD_DEFS[k].rows.map((r) => ({ ...r, value: bucketCount(k, r.row) })),
  }));

  // v120 — the filters the embedded manager lists receive from THIS page's
  // toolbar: search / recruiter (id) / client / Today-Yesterday. The lists
  // fetch their own org-wide data (team=1) and AND-compose these.
  // v122 — the toolbar's Filter dropdown (attr.*) + Per page ride along too,
  // and while a sub-row drill is active the day quick filter STANDS DOWN (the
  // drill shows EVERY matching row — the card count and the list agree).
  const embedFilters = {
    q,
    recruiterId: rec === "all" ? "" : rec,
    client: cli === "all" ? "" : cli,
    day: drill ? undefined : day,
    professions: attr.professions,
    specialties: attr.specialties,
    states: attr.states,
    sources: attr.sources,
    availabilities: attr.availabilities,
  };
  // v121 — See Profile opened a NEW WINDOW for a while ("see profile krte h
  //  toh nayi window"), but the user's standing spec brings it back IN PAGE:
  //  v132 — profileInPlace rides the embed again, so See Profile navigates
  //  the app IN PLACE (same tab, the candidate-detail page) instead of
  //  spawning browser tabs. The lists' internal "Back to dashboard" link
  //  stays hidden (the Pipeline page IS the context).
  //  v122 — hideChrome: the lists' own header (Placement/Onboarding/Submitted
  //  title + count badge + Total GM card + recruiter chips + search + Filter +
  //  Per page) is OFF — the screenshot chrome the user removed. This toolbar
  //  owns ALL the controls now, and the sub-row drill rides stageFilter /
  //  offerAge into the open list.
  const embed = {
    filters: embedFilters,
    hideBackLink: true,
    hideChrome: true,
    pageSize,
    // v132 — the standing spec: See Profile opens IN PAGE (the lists'
    // built-in profileInPlace path — navigate in the same tab), never a
    // new browser window/tab.
    profileInPlace: true,
    ...(drill ? (open === "offers" ? { offerAge: drill as "fresh" | "stale" } : { stageFilter: drill }) : {}),
  };

  return (
    <div className="space-y-5">
      {/* Header — title left; the GP corner card right (the recruiter Placement
          page's "Total GM — weekly gross" DNA, screenshot style): the weekly
          GP RUNNING on placements is the headline, the GP LOCKED on saved
          offer deal sheets sits on the second line. */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <PageHeader
          title="Pipeline"
          subtitle="Every active submission across the agency — placements, onboarding, offers, submissions"
          icon={Filter}
        />
        <div className="shrink-0 self-start rounded-lg border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white px-4 py-2 text-right shadow-sm">
          <p className="flex items-center justify-end gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-600">
            <TrendingUp className="h-2.5 w-2.5" /> Total GP — weekly gross
          </p>
          <p className="text-xl font-extrabold leading-tight text-emerald-700">
            ${placedGp.toLocaleString()}
            <span className="ml-0.5 text-[11px] font-bold text-emerald-600">/wk</span>
            <span className="ml-1.5 text-[10px] font-semibold text-slate-500">
              GP running • {placedItems.length} placement{placedItems.length === 1 ? "" : "s"}
            </span>
          </p>
          <p className="text-[11px] font-semibold text-amber-600">
            ${offerGp.toLocaleString()}/wk GP locked • {offerItems.length} offer{offerItems.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      {/* v119 — the toolbar, the recruiter page's shape (the old active/offers/
          placed chips are gone): recruiter dropdown + clients on the LEFT, then
          the icon search; Today / Yesterday quick filters sit in the RIGHT
          corner. v120 — ONLY those two chips, TODAY the default, one always
          active; the filters drive the embedded manager lists below. */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={rec} onValueChange={setRec}>
              <SelectTrigger className="h-9 w-[160px] bg-white" aria-label="Filter by recruiter">
                <SelectValue placeholder="All recruiters" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All recruiters</SelectItem>
                {recruiters.map((r) => (
                  <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={cli} onValueChange={setCli}>
              <SelectTrigger className="h-9 w-[150px] bg-white" aria-label="Filter by client">
                <SelectValue placeholder="All clients" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All clients</SelectItem>
                {clientOptions.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {filtered && (
              <button
                onClick={() => { setRec("all"); setCli("all"); }}
                className="text-[11px] font-bold text-emerald-700 underline-offset-2 hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search candidate, job, client…"
              className="h-9 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
            />
          </div>
          <div className="flex items-center gap-1.5 lg:ml-auto">
            {/* v122 — Filter + Per page now sit RIGHT BESIDE the day chips, on
                their left (the user: "filter aur per page ko jaha today
                yesterday h na uske bagl me krde left me"). The same filter
                rows the lists' own dropdowns had — they drive the open list
                through the embed prop. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="relative h-9 shrink-0 border-slate-200 text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-slate-900">
                  <SlidersHorizontal className="mr-1.5 h-4 w-4" /> Filter
                  {attrCount > 0 && (
                    <span className="ml-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
                      {attrCount}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[24rem]" onCloseAutoFocus={(e) => e.preventDefault()}>
                <div className="flex items-center justify-between p-2">
                  <span className="text-xs font-semibold text-slate-700">Filters</span>
                  {attrCount > 0 && (
                    <button
                      onClick={() => setAttr({ professions: [], specialties: [], states: [], sources: [], availabilities: [] })}
                      className="text-xs text-emerald-600 hover:text-emerald-700"
                    >
                      Clear all
                    </button>
                  )}
                </div>
                <div className="border-t border-slate-100" />
                {/* Row 1: Profession | Specialty */}
                <div className="grid grid-cols-2 gap-2 p-2">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">Profession</label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="h-9 w-full justify-between text-xs">
                          <span className="truncate">{attr.professions.length ? attr.professions.join(", ") : "All"}</span>
                          <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-44 p-0">
                        <div className="p-1 max-h-40 overflow-y-auto">
                          {filterOpts.professions.map((p) => (
                            <label key={p} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                              <Checkbox
                                checked={attr.professions.includes(p)}
                                onCheckedChange={(v) => setAttr((s) => ({ ...s, professions: v === true ? [...s.professions, p] : s.professions.filter((x) => x !== p) }))}
                              />
                              <span className="text-sm">{p}</span>
                            </label>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">Specialty</label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="h-9 w-full justify-between text-xs">
                          <span className="truncate">{attr.specialties.length ? attr.specialties.join(", ") : "All"}</span>
                          <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-48 p-0">
                        <div className="max-h-56 overflow-y-auto p-1">
                          {filterOpts.specialties.map((s) => (
                            <label key={s} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                              <Checkbox
                                checked={attr.specialties.includes(s)}
                                onCheckedChange={(v) => setAttr((st) => ({ ...st, specialties: v === true ? [...st.specialties, s] : st.specialties.filter((x) => x !== s) }))}
                              />
                              <span className="text-sm">{s}</span>
                            </label>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
                {/* States */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">States</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs">
                        <span className="truncate">{attr.states.length ? `${attr.states.length} selected` : "All states"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {filterOpts.states.map((s) => (
                          <label key={s} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={attr.states.includes(s)}
                              onCheckedChange={(v) => setAttr((st) => ({ ...st, states: v === true ? [...st.states, s] : st.states.filter((x) => x !== s) }))}
                            />
                            <span className="w-7 text-sm font-medium text-slate-900">{s}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
                {/* Source — the same static row the funnel's filter has */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Source</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs">
                        <span className="truncate">{attr.sources.length ? attr.sources.join(", ") : "All sources"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-52 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Direct", "Other"].map((v) => (
                          <label key={v} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={attr.sources.includes(v)}
                              onCheckedChange={(chk) => setAttr((st) => ({ ...st, sources: chk === true ? [...st.sources, v] : st.sources.filter((x) => x !== v) }))}
                            />
                            <span className="text-sm">{v}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
                {/* Availability chips — the same row the funnel's filter has */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Availability</label>
                  <div className="flex flex-wrap gap-1.5">
                    {["Morning", "Afternoon", "Evening"].map((a) => (
                      <button
                        key={a}
                        onClick={() => setAttr((st) => ({ ...st, availabilities: st.availabilities.includes(a) ? st.availabilities.filter((x) => x !== a) : [...st.availabilities, a] }))}
                        className={cn(
                          "rounded-md border px-2 py-1 text-xs",
                          attr.availabilities.includes(a) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        )}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-muted-foreground hidden sm:inline">Per page</span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(parseInt(v))}>
                <SelectTrigger className="h-8 w-20 bg-white text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[10, 20, 50].map((s) => (
                    <SelectItem key={s} value={String(s)}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* v122 — the ACTIVE sub-row drill, with its × (the sub-row toggles
                off too). While it's on, the day chips stand down — dimmed. */}
            {rowDrill && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 shadow-sm">
                {drillLabel}
                <button onClick={() => setRowDrill(null)} className="text-emerald-500 transition-colors hover:text-emerald-800" aria-label="Clear the sub-row filter">
                  ×
                </button>
              </span>
            )}
            {(["today", "yesterday"] as const).map((d) => (
              <button
                key={d}
                onClick={() => setDay(d)}
                title={rowDrill ? `Showing every “${drillLabel}” row — click × to use ${d === "today" ? "Today" : "Yesterday"} again` : undefined}
                className={cn(
                  "rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors",
                  day === d
                    ? "bg-slate-900 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100",
                  rowDrill && "opacity-50"
                )}
              >
                {d === "today" ? "Today" : "Yesterday"}
              </button>
            ))}
          </div>
        </div>
      </Card>
      {/* v119 — the FOUR KPI cards (the manager dashboard's funnel-card style):
          icon + LIVE count badge + label + blurb + the two sub-rows. v120 —
          the selected card is ringed; clicking a card swaps the candidate list
          below. v122 — the sub-rows are CLICKABLE (user: "sare ke saare
          clickable"): clicking one drills the list below IN PLACE to exactly
          that bucket — every matching row, no "Back to all …" view. The
          drilled row gets a highlighted "showing" state; clicking it again
          (or the card body, or the toolbar ×) clears the drill. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stageCards.map((c) => {
          const Icon = c.icon;
          const isOpenCard = open === c.key;
          return (
            <Card
              key={c.key}
              className={cn(
                "premium-card border border-emerald-200 bg-emerald-50 cursor-pointer transition-all hover:shadow-md",
                isOpenCard && "ring-2 ring-emerald-600 shadow-md"
              )}
              onClick={() => { setOpen(c.key); setRowDrill(null); }}
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
                    <Icon className="h-4 w-4" />
                  </div>
                  <Badge variant="secondary" className="text-lg font-bold bg-white shadow-sm">
                    {c.live}
                  </Badge>
                </div>
                <div className="mt-2">
                  <p className="font-bold text-base text-slate-900">{c.label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{c.blurb}</p>
                </div>
                <div className="mt-3 space-y-1 border-t border-emerald-200/70 pt-3">
                  {c.rows.map((r) => {
                    const isDrilled = !!rowDrill && rowDrill.card === c.key && rowDrill.row === r.row;
                    return (
                      <button
                        key={r.label}
                        onClick={(e) => { e.stopPropagation(); toggleRowDrill(c.key, r.row); }}
                        title={`Show every “${r.label}” candidate${isDrilled ? " — click again to show all" : ""}`}
                        className={cn(
                          "flex w-full items-center justify-between rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-white/80",
                          isDrilled && "bg-white ring-1 ring-emerald-300"
                        )}
                      >
                        <span className={cn("text-[11px] font-medium text-slate-600", isDrilled && "font-bold text-emerald-800")}>
                          {r.label}
                          {isDrilled && <span className="ml-1 text-[9px] font-bold uppercase tracking-wide text-emerald-600">showing</span>}
                        </span>
                        <span className={cn("text-xs font-bold", r.color, isDrilled && "underline decoration-emerald-400 decoration-2 underline-offset-2")}>
                          {r.value}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* v120 — THE CANDIDATE LISTS: the manager's REAL stage pages (the exact
          components the manager's dashboard cards open), embedded below the
          cards via the additive `embed` prop — org-wide data (team scope) and
          this page's toolbar drives their filters. v132 — See Profile opens
          the candidate IN PAGE (the lists' profileInPlace path — same-tab
          navigation), per the standing spec. PLACEMENTS is the default. */}
      {open === "placements" && <PlacementList key="placements" teamMode embed={embed} />}
      {open === "onboarding" && <OnboardingList key="onboarding" teamMode embed={embed} />}
      {open === "offers" && <SubmittedList key="offers" teamMode embed={{ ...embed, initialCategory: "offer" }} />}
      {open === "submissions" && <SubmittedList key="submissions" teamMode embed={embed} />}



    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 11. v91 — TEAM                                                      */
/* ------------------------------------------------------------------ */
/* The admin console's Team page — the SAME look and feel as the manager's
   My Team page (emerald rows, weekly targets under the name, expandable
   TEN-metric activity with a daily / weekly / monthly toggle) plus the
   admin's directory powers: ADD MEMBER and the activate / deactivate
   switch for every workspace user (recruiters, managers, admins). */

interface TeamActivity {
  period: string;
  submitted: number;
  funnel_added: number;
  gm_profit_weekly: number;
  calls: number;
  sms: number;
  emails: number;
  notes: number;
  dealsheets: number;
  placements: number;
  interviews: number;
  offers: number;
  active_candidates: number;
  active_placements: number;
}

interface TeamRecruiterRow {
  id: string;
  name: string;
  email: string;
  initials: string;
  funnel: number;
  submitted: number;
  onboarding: number;
  placement: number;
  total_pipeline: number;
  gm_hr: number;
  weekly_gm: number;
  status?: string;
  // v129 — every target factor OPTIONAL
  targets?: { gm_k?: number; subs?: number; placements?: number; calls?: number };
}

interface TeamUserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  is_active: boolean;
  candidates_owned: number;
  submissions: number;
  // v127 — ADDITIVE directory fields (the Team page's user powers)
  is_secondary_admin?: boolean;
  auth_revoked_at?: string | null;
  /** managers only — the recruiters sitting under them */
  team_recruiter_ids?: string[];
  /** v128 — the user's weekly targets (recruiting family: GM $k · subs ·
   *  placements · calls; managers: their OWN GM $k · placements bar) —
   *  editable from the Team page's per-user settings dialog.
   *  v129 — EVERY factor OPTIONAL ("call aur baki koi factor target me rkhna
   *  ho toh sab optional h") — an unset factor simply shows "—".
   *  v133 — the BASIS rides inside targets ("gm per month krna h"): weekly
   *  (default) or monthly — the tiles read $/WK or $/MO and the actuals come
   *  from the matching activity period. */
  targets?: { gm_k?: number; subs?: number; placements?: number; calls?: number; period?: "weekly" | "monthly" };
  /** v129 — per-person PERMISSION overrides (what THIS manager / secondary
   *  admin can do on top of their role matrix). */
  permissions?: Record<string, boolean>;
  /** v133 — managers only: the ASSIGNED CLIENTS ("manager ko assigned clients
   *  bhi de") — the client names + the GM tile data (the same weekly_gm the
   *  Assigned Clients board computes, summed over exactly these clients). */
  client_ids?: string[];
  /** v135 — items carries ONE entry PER client (name + that client's weekly
   *  GM) so the manager's row renders a GM tile for every assigned client. */
  assigned_clients?: { count: number; gm_weekly: number; items?: { name: string; gm_weekly: number }[] };
}

// v129 — the recruiting-family roles: they all carry targets, activity tiles
// and manager-team assignment ("manager, team lead, senior recruiter aur
// recruiter ye sab rakh sakte").
const RECRUITING_ROLES = ["recruiter", "team_lead", "senior_recruiter"];
const isRecruitingRole = (role: string) => RECRUITING_ROLES.includes(role);

type TeamPeriod = "daily" | "weekly" | "monthly";

const TEAM_PERIOD_LABEL: Record<TeamPeriod, string> = {
  daily: "Today",
  weekly: "This week",
  monthly: "This month",
};

function TeamActTile({
  icon: Icon,
  label,
  value,
  tone = "text-slate-700",
  bg = "bg-white",
}: {
  icon: React.ElementType;
  label: string;
  value: number | string;
  tone?: string;
  bg?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-slate-100 p-3", bg)}>
      <div className="flex items-center justify-between">
        <Icon className={cn("h-4 w-4", tone)} />
        <span className={cn("text-lg font-bold", tone)}>{value}</span>
      </div>
      <p className="mt-1 truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground" title={label}>
        {label}
      </p>
    </div>
  );
}

/** v129 — the recruiter's TARGET tiles — the Clients page's colored
 *  mini-tile DNA (GM emerald · Subs amber · Placements violet · Calls sky),
 *  each reading "actual / target assigned" for the target's period actuals.
 *  v129 — every factor OPTIONAL: an unset target reads "—".
 *  v131 — ONE line, always: the tiles are nowrap so they never stack.
 *  v133 — INLINE with the name ("upar neeche q kar rakha isko ek line me
 *  krde"): no margin, no centering — the tiles ride the name row. The BASIS
 *  follows the target period (weekly default, monthly — "gm per month
 *  krna h"): labels read $/WK or $/MO. */
function RecTargetTiles({ weekly, targets }: { weekly: TeamActivity | null; targets?: { gm_k?: number; subs?: number; placements?: number; calls?: number; period?: "weekly" | "monthly" } }) {
  const per = targets?.period === "monthly" ? "/mo" : "/wk";
  const gmDone = weekly ? weekly.gm_profit_weekly / 1000 : null;
  const subsDone = weekly ? weekly.submitted : null;
  const placeDone = weekly ? weekly.placements : null;
  const callsDone = weekly ? weekly.calls : null;
  const gmTxt = gmDone != null ? (gmDone >= 10 ? `$${Math.round(gmDone)}k` : `$${Math.round(gmDone * 10) / 10}k`) : "—";
  const cells = [
    { label: `GM $${per}`, val: gmTxt, tgt: targets?.gm_k != null ? `/$${targets.gm_k}k` : "/—", bg: "bg-emerald-50", fg: "text-emerald-700", lab: "text-emerald-600/80" },
    { label: `Subs${per}`, val: subsDone != null ? String(subsDone) : "—", tgt: targets?.subs != null ? `/${targets.subs}` : "/—", bg: "bg-amber-50", fg: "text-amber-700", lab: "text-amber-600/80" },
    { label: `Placements${per}`, val: placeDone != null ? String(placeDone) : "—", tgt: targets?.placements != null ? `/${targets.placements}` : "/—", bg: "bg-violet-50", fg: "text-violet-700", lab: "text-violet-600/80" },
    { label: `Calls${per}`, val: callsDone != null ? String(callsDone) : "—", tgt: targets?.calls != null ? `/${targets.calls}` : "/—", bg: "bg-sky-50", fg: "text-sky-700", lab: "text-sky-600/80" },
  ];
  return (
    <div className="flex flex-nowrap items-center gap-1.5">
      {cells.map((c) => (
        // v136 — the Clients page's EXACT tile chrome (min-w-54 · px-2 py-1 ·
        // text-sm value + 9px uppercase label) so the two pages' tiles are
        // pixel-consistent ("tiles jo h wo bhi similar aur consistent lage")
        <div key={c.label} className={cn("min-w-[54px] whitespace-nowrap rounded-lg px-2 py-1 text-center", c.bg)}>
          <p className={cn("text-sm font-bold leading-tight", c.fg)}>
            {c.val}
            <span className={cn("text-[11px] font-semibold opacity-70")}>{c.tgt}</span>
          </p>
          <p className={cn("text-[9px] font-semibold uppercase tracking-wide leading-tight", c.lab)}>{c.label}</p>
        </div>
      ))}
    </div>
  );
}

/** v131 — the manager's OWN bar as the SAME colored tiles the recruiters
 *  carry — GM emerald · placements violet. Target-only: a manager has no
 *  weekly activity stream of his own, so there is no "actual" half.
 *  v133 — INLINE with the name (one line, "upar neeche q kar rakha"), the
 *  BASIS follows the target period (weekly default · monthly — "gm per
 *  month krna h"), and the ASSIGNED CLIENTS tile joins the line: teal, the
 *  GM running on exactly the clients assigned to this manager ("tile me GM
 *  in assigned client"). */
function ManagerTargetTiles({ targets, clients }: { targets?: { gm_k?: number; placements?: number; period?: "weekly" | "monthly" }; clients?: { count: number; gm_weekly: number; items?: { name: string; gm_weekly: number }[] } | null }) {
  // v133 — build the labels as JS strings (JSX text would print the "$"
  // literally — "GM $$/wk"): "GM $/wk" · "Placements/wk" · "$454/wk".
  const perSuffix = targets?.period === "monthly" ? "/mo" : "/wk";
  const gmLabel = `GM $${perSuffix}`;
  const plLabel = `Placements${perSuffix}`;
  // v135 — "manager me har client ka alag se gm dikha with names": ONE tile
  // PER assigned client — the client's OWN weekly (or monthly) GM with its
  // NAME as the label — replaces the single "GM in N clients" roll-up tile.
  // Same teal family, same ONE centered line (the row's 3-zone grid keeps
  // the cluster dead-center; identity truncates, controls stay right).
  const clientTiles = clients?.items || [];
  if (targets?.gm_k == null && targets?.placements == null && clientTiles.length === 0) return null;
  return (
    <div className="flex flex-nowrap items-center gap-1.5">
      {targets?.gm_k != null && (
        <div className="min-w-[54px] whitespace-nowrap rounded-lg bg-emerald-50 px-2 py-1 text-center">
          <p className="text-sm font-bold leading-tight text-emerald-700">${targets.gm_k}k</p>
          <p className="text-[9px] font-semibold uppercase tracking-wide leading-tight text-emerald-600/80">{gmLabel}</p>
        </div>
      )}
      {targets?.placements != null && (
        <div className="min-w-[54px] whitespace-nowrap rounded-lg bg-violet-50 px-2 py-1 text-center">
          <p className="text-sm font-bold leading-tight text-violet-700">{targets.placements}</p>
          <p className="text-[9px] font-semibold uppercase tracking-wide leading-tight text-violet-600/80">{plLabel}</p>
        </div>
      )}
      {clientTiles.map((c) => {
        // v135 — a client can run NEGATIVE weekly GM (seeded HWL does) — read
        // it honestly as "-$53/wk" instead of "$-53/wk"
        const gm = c.gm_weekly || 0;
        const gmTxt = gm < 0 ? `-$${Math.abs(gm).toLocaleString()}` : `$${gm.toLocaleString()}`;
        return (
          <div key={c.name} className="min-w-[64px] max-w-[132px] whitespace-nowrap rounded-lg bg-teal-50 px-2 py-1 text-center">
            <p className="text-sm font-bold leading-tight text-teal-700">
              {gmTxt}
              <span className="text-[11px] font-semibold opacity-70">{perSuffix}</span>
            </p>
            <p className="max-w-[116px] truncate text-[9px] font-semibold uppercase tracking-wide leading-tight text-teal-600/80">{c.name}</p>
          </div>
        );
      })}
    </div>
  );
}

/** v128 — one small labeled number field for the targets dialog. */
function NumField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      <Input type="number" min={0} value={value} onChange={(e) => onChange(e.target.value)} className="h-8" />
    </div>
  );
}

/** v128 — the Team page's per-user SETTINGS dialog. For a recruiter it edits
 *  that recruiter's weekly targets (GM $k · subs · placements · calls — every
 *  recruiter has their OWN). For a manager it edits the manager's OWN bar
 *  (GM $k · placements) PLUS every recruiter target in his team — one place,
 *  exactly as asked ("recruiters ka target set hoga aur manager ka set
 *  hoiga"). Saves one PATCH /admin/users/targets per user.
 *  v129 — EVERY factor OPTIONAL ("sab optional h"): a blank field simply
 *  clears that target — the tile reads "actual / —". */
type TargetDraft = { gm_k: string; subs: string; placements: string; calls: string };
const EMPTY_TARGET_DRAFT: TargetDraft = { gm_k: "", subs: "", placements: "", calls: "" };

function TargetSettingsDialog({
  open,
  user,
  teamRecruiters,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  user: TeamUserRow | null;
  teamRecruiters: TeamUserRow[];
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const isManager = user?.role === "manager";
  const [own, setOwn] = useState<TargetDraft>(EMPTY_TARGET_DRAFT);
  const [recs, setRecs] = useState<Record<string, TargetDraft>>({});
  const [saving, setSaving] = useState(false);
  // v133 — the BASIS ("gm per month krna h — target monthly or weekly basis
  // pr target changes hoinge"): one toggle, applies to EVERY target saved
  // from this dialog (the manager's bar AND his recruiters').
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  const per = period === "monthly" ? "/mo" : "/wk";

  // Re-seed the drafts each time the dialog opens for a user — user input is
  // never clobbered afterwards (deps stay narrow on purpose).
  useEffect(() => {
    if (!open || !user) return;
    const seed = (t?: { gm_k?: number; subs?: number; placements?: number; calls?: number }): TargetDraft => ({
      gm_k: t?.gm_k != null ? String(t.gm_k) : "",
      subs: t?.subs != null ? String(t.subs) : "",
      placements: t?.placements != null ? String(t.placements) : "",
      calls: t?.calls != null ? String(t.calls) : "",
    });
    setOwn(seed(user.targets));
    setPeriod(user.targets?.period === "monthly" ? "monthly" : "weekly");
    const next: Record<string, TargetDraft> = {};
    for (const r of teamRecruiters) next[r.id] = seed(r.targets);
    setRecs(next);
  }, [open, user?.id]);

  /** v129 — only the factors the admin actually filled go on the wire. */
  function draftToTargets(d: TargetDraft): Record<string, number> {
    const t: Record<string, number> = {};
    if (d.gm_k !== "") t.gm_k = Number(d.gm_k);
    if (d.subs !== "") t.subs = Number(d.subs);
    if (d.placements !== "") t.placements = Number(d.placements);
    if (d.calls !== "") t.calls = Number(d.calls);
    return t;
  }

  async function save() {
    if (!user) return;
    setSaving(true);
    try {
      const calls: Promise<unknown>[] = [];
      if (isManager) {
        calls.push(
          apiFetch("/api/v1/admin/users/targets", {
            method: "PATCH",
            body: JSON.stringify({ user_id: user.id, targets: draftToTargets(own), period }),
          })
        );
        for (const r of teamRecruiters) {
          const d = recs[r.id];
          if (!d) continue;
          calls.push(
            apiFetch("/api/v1/admin/users/targets", {
              method: "PATCH",
              body: JSON.stringify({ user_id: r.id, targets: draftToTargets(d), period }),
            })
          );
        }
      } else {
        calls.push(
          apiFetch("/api/v1/admin/users/targets", {
            method: "PATCH",
            body: JSON.stringify({ user_id: user.id, targets: draftToTargets(own), period }),
          })
        );
      }
      await Promise.all(calls);
      toast.success(`Targets saved (${period}) — ${isManager ? `${user.name} + ${teamRecruiters.length} recruiter${teamRecruiters.length === 1 ? "" : "s"}` : user.name}`);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save targets");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Settings — {user?.name}</DialogTitle>
          <DialogDescription>
            {isManager
              ? "The manager's own bar plus every recruiter target in his team — every factor is optional."
              : "Targets — every factor is optional; leave one blank to drop it."}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[52vh] space-y-4 overflow-y-auto py-1 pr-1 scrollbar-premium">
          {/* v133 — the BASIS: weekly or monthly ("gm per month krna h") — the
              tiles on the row read $/WK or $/MO and the actuals follow. */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
            <div>
              <p className="text-[13px] font-semibold text-slate-900">Target basis</p>
              <p className="text-xs text-muted-foreground">Weekly or monthly — targets change on the basis you pick.</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {(["weekly", "monthly"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-[11px] font-bold capitalize transition-colors",
                    period === p ? "bg-slate-900 text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100",
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              {isManager ? `${user?.name.split(" ")[0] || "Manager"}'s own targets` : "Targets"}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <NumField label={`GM $k${per}`} value={own.gm_k} onChange={(v) => setOwn({ ...own, gm_k: v })} />
              {isManager ? (
                <NumField label={`Placements${per}`} value={own.placements} onChange={(v) => setOwn({ ...own, placements: v })} />
              ) : (
                <>
                  <NumField label={`Subs${per}`} value={own.subs} onChange={(v) => setOwn({ ...own, subs: v })} />
                  <NumField label={`Placements${per}`} value={own.placements} onChange={(v) => setOwn({ ...own, placements: v })} />
                  <NumField label={`Calls${per}`} value={own.calls} onChange={(v) => setOwn({ ...own, calls: v })} />
                </>
              )}
            </div>
          </div>
          {isManager && (
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Recruiter targets — {user?.name.split(" ")[0] || "team"}&apos;s team
              </p>
              <div className="space-y-3">
                {teamRecruiters.map((r) => {
                  const d = recs[r.id] || EMPTY_TARGET_DRAFT;
                  return (
                    <div key={r.id} className="rounded-lg bg-slate-50/70 p-2.5">
                      <p className="mb-2 text-[13px] font-semibold text-slate-900">{r.name}</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <NumField label={`GM $k${per}`} value={d.gm_k} onChange={(v) => setRecs((p) => ({ ...p, [r.id]: { ...d, gm_k: v } }))} />
                        <NumField label={`Subs${per}`} value={d.subs} onChange={(v) => setRecs((p) => ({ ...p, [r.id]: { ...d, subs: v } }))} />
                        <NumField label={`Placements${per}`} value={d.placements} onChange={(v) => setRecs((p) => ({ ...p, [r.id]: { ...d, placements: v } }))} />
                        <NumField label={`Calls${per}`} value={d.calls} onChange={(v) => setRecs((p) => ({ ...p, [r.id]: { ...d, calls: v } }))} />
                      </div>
                    </div>
                  );
                })}
                {!teamRecruiters.length && (
                  <p className="py-3 text-center text-xs text-muted-foreground">No recruiters in this team yet — assign recruiters first</p>
                )}
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save targets
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** v129 — the Team page's per-person PERMISSIONS dialog ("manager ye manager
 *  kya kar sakta h · secondary admin kya kya kar sakta h"): the role matrix is
 *  the base, every switch is THIS person's override. One flip = one PATCH.
 *
 *  v139 — THE TAB LIST IS NOW THE ONLY DIALOG, FOR EVERY ROLE ("sab me
 *  secondary admin ho manager ho recruiter ho — har ek ko permission tab ki h
 *  ki agr permission di toh wo tab dikhegi bs"): the secondary admin, the
 *  manager, the recruiter and the employee all get the SAME row shape —
 *  tab NAME + description below + one switch. The 21-switch granular matrix
 *  and the curated v134 secondary list are retired from THIS dialog (the
 *  role-level matrix still lives on the Permissions page). The only role
 *  difference: Billing + Settings rows exist ONLY in the secondary admin's
 *  list ("billing optional, setting bhi optional") — an employee's, a
 *  manager's or a recruiter's dialog never offers them, so those two tabs
 *  can never be granted to staff ("employee me setting aur billing nhi
 *  dikhega"). The main admin's password row stays LOCKED for secondary. */
function UserPermissionsDialog({
  open,
  user,
  matrix,
  onToggleTab,
  onOpenChange,
}: {
  open: boolean;
  user: TeamUserRow | null;
  matrix: Record<string, Record<string, boolean>>;
  onToggleTab: (u: TeamUserRow, tab: { label: string; keys: string[] }, next: boolean) => void;
  onOpenChange: (o: boolean) => void;
}) {
  const roleKey = user?.is_secondary_admin ? "secondary_admin" : user?.role === "manager" ? "manager" : user?.role === "employee" ? "employee" : "recruiter";
  const isSecondaryDialog = roleKey === "secondary_admin";
  // v139 — one TAB LIST for every role; the sensitive rows (Billing /
  // Settings) exist only in the secondary admin's copy.
  const tabs = grantableTabsFor(isSecondaryDialog);
  const base = matrix[roleKey] || {};
  const override = user?.permissions || {};
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Permissions — {user?.name}</DialogTitle>
          <DialogDescription>
            {isSecondaryDialog ? (
              <>Pick the tabs {user?.name.split(" ")[0] || "this secondary admin"} can open — exactly the admin-console row they see at their next login. Billing and Settings stay optional; your own (main admin) password can never be changed from here.</>
            ) : (
              <>Pick the tabs {user?.name.split(" ")[0] || "this user"} can open — what you grant here is exactly the row of tabs they see at their next login. Dashboard is the home tab and always stays.</>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[52vh] space-y-2 overflow-y-auto py-1 pr-1 scrollbar-premium">
          {tabs.map((tab, i) => (
            <div key={tab.label}>
              {tab.adminConsole && !tabs[i - 1]?.adminConsole && (
                <p className="mb-2 mt-3 px-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  {isSecondaryDialog ? "Admin console — optional" : "Admin console"}
                </p>
              )}
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-900">{tab.label}</p>
                  <p className="text-xs text-muted-foreground">{tab.description}</p>
                </div>
                {tab.locked ? (
                  <Badge variant="outline" className="shrink-0 border-emerald-200 bg-emerald-50 text-[10px] font-bold text-emerald-700">Always on</Badge>
                ) : (
                  <Switch
                    checked={tab.keys.some((k) => override[k] ?? Boolean(base[k]))}
                    onCheckedChange={(v) => user && onToggleTab(user, tab, v)}
                    aria-label={`${tab.label} tab — ${user?.name}`}
                  />
                )}
              </div>
            </div>
          ))}
          {/* v134 — the LOCKED row: a secondary admin can never change the MAIN
              ADMIN's own password — there is no switch, this is by design. */}
          {isSecondaryDialog && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900">
                    <Lock className="h-3.5 w-3.5 text-slate-500" /> Change the main admin&apos;s password
                  </p>
                  <p className="text-xs text-muted-foreground">Never — only the main admin can change their own password.</p>
                </div>
                <Lock className="h-4 w-4 shrink-0 text-slate-400" />
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// v136 — the Team page's CLIENTS-STYLE filter chips ("ye page bhi similair
// format me chahaiye aur all manager recruiter employees ex employees
// samjha"): the same rounded-full chip + count the Clients page renders.
// v141 — "secondary admin bhi daldo filter me": the SECONDARY ADMINS chip
// joins the row, right after All (the directory's own order — promoted
// members sit first). Their chip now OWNS promoted users: the role chips
// below stop double-counting them, so All stays perfectly additive
// (All = Secondary Admins + Managers + Recruiters + Employees).
const TEAM_TABS: { key: "all" | "secondary" | "managers" | "recruiters" | "employees" | "former"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "secondary", label: "Secondary Admins" },
  { key: "managers", label: "Managers" },
  { key: "recruiters", label: "Recruiters" },
  { key: "employees", label: "Employees" },
  { key: "former", label: "Ex-employees" },
];
type TeamTabKey = (typeof TEAM_TABS)[number]["key"];

/** v158 — TEAM SESSIONS ("teams me manager secondary admin ya recruiter sabke
 *  active session aur last active session dikhana, IP mil sake toh wo bhi, aur
 *  sab users ka dikhe mujhe admin ko"): one card on the admin's Team page
 *  listing EVERY active org user — manager, secondary admin, recruiter,
 *  employee — with their open session (device · IP · since), the LAST ACTIVE
 *  stamp and an Online/Offline chip. IP comes with the session record; users
 *  with no open session show Offline with dashes. Admin-only card. */
interface TeamSessionRow {
  user_id: string;
  name: string;
  email: string;
  role: string;
  is_secondary_admin: boolean;
  session: { id: string; device: string; ip: string; created_at: string; last_active_at: string } | null;
}

export function TeamSessionsCard() {
  const { user } = useAuth();
  const [rows, setRows] = useState<TeamSessionRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    apiFetch<TeamSessionRow[]>("/api/v1/auth/team-sessions")
      .then(setRows)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, []);

  // "sab users ka dikhe mujhe admin ko" — the main admin only
  if (user?.role !== "admin") return null;

  const online = rows.filter((r) => r.session).length;
  const when = (iso: string) => new Date(iso.endsWith("Z") ? iso : iso + "Z").toLocaleString();

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Activity className="h-5 w-5 text-emerald-600" />
          <h4 className="text-base font-bold text-slate-900">Team sessions</h4>
          <span className="ml-auto text-xs font-medium text-slate-500">
            <span className="text-emerald-600">{online}</span> online · {rows.length} users
          </span>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Every user&apos;s active login — device, IP address, signed-in since and last activity. One login per account: a new sign-in signs the older device out.
        </p>
        {loading ? (
          <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
        ) : (
          /* v159 — scrollable ("scrollable kro"): the board scrolls inside a
             max-height window with the header pinned, so 20+ users never push
             the page into an endless scroll. */
          <div className="max-h-[420px] overflow-y-auto overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0]">
                <tr className="text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="py-2 pr-3 font-semibold">User</th>
                  <th className="py-2 pr-3 font-semibold">Role</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Device</th>
                  <th className="py-2 pr-3 font-semibold">IP</th>
                  <th className="py-2 pr-3 font-semibold">Signed in</th>
                  <th className="py-2 font-semibold">Last active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.user_id} className="text-slate-600">
                    <td className="py-2 pr-3">
                      <p className="font-medium text-slate-900">
                        {r.name}
                        {r.is_secondary_admin && (
                          <Badge variant="outline" className="ml-2 border-violet-200 bg-violet-50 text-[10px] text-violet-700">Secondary admin</Badge>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400">{r.email}</p>
                    </td>
                    <td className="py-2 pr-3 capitalize">{r.role.replace("_", " ")}</td>
                    <td className="py-2 pr-3">
                      {r.session ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Online
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" /> Offline
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3">{r.session?.device || "—"}</td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{r.session?.ip || "—"}</td>
                    <td className="py-2 pr-3">{r.session ? when(r.session.created_at) : "—"}</td>
                    <td className="py-2">{r.session ? when(r.session.last_active_at) : "—"}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={7} className="py-3 text-center text-slate-400">No users yet — Add member builds the directory.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminTeam() {
  const [recruiters, setRecruiters] = useState<TeamRecruiterRow[]>([]);
  const [users, setUsers] = useState<TeamUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  // v133 — the View dropdown is GONE ("view wala dropdown bhi hta de"): the
  // expanded activity panel is the manager's My Team DNA — weekly, always.
  // Per-user TARGET periods still drive the tiles' actuals (targetPeriodOf).
  const [period] = useState<TeamPeriod>("weekly");
  const [activity, setActivity] = useState<Record<string, TeamActivity>>({});
  const [actLoading, setActLoading] = useState<string | null>(null);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // v127 — the Team page's user powers: the admin permission row gates the
  // menu actions, nestedOpen tracks which recruiter row is open INSIDE a
  // manager's expanded team, assignFor opens the Assign-recruiter dialog.
  const [adminPerms, setAdminPerms] = useState<Record<string, boolean>>({});
  const [nestedOpen, setNestedOpen] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<TeamUserRow | null>(null);
  // v133 — clientsFor opens the manager's ASSIGNED CLIENTS dialog.
  const [clientsFor, setClientsFor] = useState<TeamUserRow | null>(null);
  // v128 — targetFor opens the per-user SETTINGS dialog (recruiter targets /
  // manager's own bar + his team's recruiter targets).
  const [targetFor, setTargetFor] = useState<TeamUserRow | null>(null);
  // v129 — permFor opens the per-person PERMISSIONS dialog (what THIS user
  // can open — v139: a TAB LIST for every role); permMatrix carries the role
  // matrix (the dialog's switch base state).
  const [permFor, setPermFor] = useState<TeamUserRow | null>(null);
  const [permMatrix, setPermMatrix] = useState<Record<string, Record<string, boolean>>>({});
  // v134 — the PAGE-LEVEL target basis ("add member ke bagal me chahiye weekly
  // or monthly"): the header pills flip EVERY target-carrying user's basis in
  // one PATCH; each row still renders its own stored basis honestly.
  const [basis, setBasis] = useState<"weekly" | "monthly">("weekly");
  const [basisBusy, setBasisBusy] = useState(false);
  // v135 — SEARCH ("top me search baar dalde"): name · email · role, live.
  // v136 — the CLIENTS-PAGE pagination replaces the per-section caps: a Per
  // page select (10/20/50) + the Previous / Next footer, page snaps back to 1
  // on every search / tab / size change (the Clients page's exact behavior).
  const [q, setQ] = useState("");
  // v136 — the Clients-page TABS ("all manager recruiter employees ex
  // employees samjha"): the five chips filter the ONE directory list.
  const [tab, setTab] = useState<TeamTabKey>("all");
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
  }, [q, tab, perPage]);

  const loadActivity = useCallback(
    async (recruiterId: string, p: TeamPeriod, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setActLoading(recruiterId);
      try {
        const d = await apiFetch<TeamActivity>(`/api/v1/manager/recruiters/${recruiterId}/activity?period=${p}`);
        setActivity((prev) => ({ ...prev, [`${recruiterId}:${p}`]: d }));
      } catch {
        /* the row just shows skeletons — non-blocking for the directory */
      } finally {
        if (!opts?.silent) setActLoading(null);
      }
    },
    []
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [team, dir, perms] = await Promise.all([
        apiFetch<{ recruiters: TeamRecruiterRow[] }>("/api/v1/manager/dashboard"),
        apiFetch<TeamUserRow[]>("/api/v1/admin/users"),
        // v127 — the admin permission row gates the Team page's user powers;
        // v129 — the full matrix + groups also power the per-person dialog
        apiFetch<{ matrix: Record<string, Record<string, boolean>>; groups?: { group: string; items: { key: string; label: string; description: string }[] }[] }>("/api/v1/admin/permissions").catch(() => null),
      ]);
      setRecruiters(team.recruiters || []);
      setUsers(dir || []);
      if (perms?.matrix?.admin) setAdminPerms(perms.matrix.admin);
      // v129 — the role matrix + groups power the per-person Permissions dialog
      setPermMatrix(perms?.matrix || {});
      // v128 — warm the weekly activity for EVERY directory recruiter (not
      // just the manager-dashboard team) so the target tiles always carry
      // their actuals, top level AND nested inside a manager's team
      // v129 — the whole recruiting family gets the warm-up (team leads and
      // senior recruiters carry the same tiles)
      // v131 — secondary admins DON'T: they are not recruiters and carry no
      // targets ("uska koi target nhi hona chahiye"), so no fetch for them
      // v133 — the fetch PERIOD follows the user's target basis (monthly
      // targets read monthly actuals — "gm per month krna h")
      await Promise.all((dir || []).filter((u) => isRecruitingRole(u.role) && !u.is_secondary_admin).map((u) => loadActivity(u.id, targetPeriodOf(u), { silent: true })));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load team");
    } finally {
      setLoading(false);
    }
  }, [loadActivity]);

  useEffect(() => {
    load();
  }, [load]);

  function toggleExpand(id: string) {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    if (!activity[`${id}:${period}`]) loadActivity(id, period);
  }

  /** v133 — the TARGET BASIS of a row: weekly (default) or monthly. The tiles'
   *  actuals come from the matching activity period so a monthly GM target
   *  never sits next to a weekly GM actual. */
  const targetPeriodOf = (u: { targets?: { period?: "weekly" | "monthly" } }): TeamPeriod => (u.targets?.period === "monthly" ? "monthly" : "weekly");

  /** v134 — the header's Weekly/Monthly pills: ONE PATCH flips the basis for
   *  every manager + recruiter; load() refetches the users AND re-warms the
   *  activity actuals in each user's (new) period. */
  async function changeBasis(p: "weekly" | "monthly") {
    if (p === basis || basisBusy) return;
    setBasisBusy(true);
    try {
      await apiFetch("/api/v1/admin/targets/basis", { method: "PATCH", body: JSON.stringify({ period: p }) });
      setBasis(p);
      toast.success(`Target basis: ${p} — tiles now read ${p === "monthly" ? "$/MO" : "$/WK"}`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change the target basis");
    } finally {
      setBasisBusy(false);
    }
  }

  /** v127 — permission gate: an explicitly stored false turns a power off;
   *  a missing key (older saved matrix) falls back to the seeded default. */
  const can = (key: string) => adminPerms[key] !== false;

  /** v127 — assign / unassign one recruiter under one manager.
   *  v130 — ONE TEAM PER RECRUITER ("recruiters ko duplicate mt krna"):
   *  assigning to a manager MOVES them out of the old manager's team; the
   *  response's assignments map repaints every manager row instantly. */
  async function assignRecruiter(mgr: TeamUserRow, recId: string, next: boolean) {
    setBusyEmail(recId);
    try {
      const d = await apiFetch<{ manager_id: string; recruiter_ids: string[]; moved_from: string | null; assignments: Record<string, string[]> }>("/api/v1/admin/team/assign", {
        method: "PATCH",
        body: JSON.stringify({ manager_id: mgr.id, recruiter_id: recId, assign: next }),
      });
      setUsers((prev) => prev.map((x) => (d.assignments[x.id] ? { ...x, team_recruiter_ids: d.assignments[x.id] } : x)));
      const who = users.find((x) => x.id === recId)?.name || "Recruiter";
      const fromName = d.moved_from ? users.find((x) => x.id === d.moved_from)?.name : null;
      toast.success(
        next
          ? fromName
            ? `${who} moved from ${fromName.split(" ")[0]}'s team to ${mgr.name.split(" ")[0]}'s team`
            : `${who} assigned to ${mgr.name}'s team`
          : `${who} removed from ${mgr.name}'s team`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the assignment");
    } finally {
      setBusyEmail(null);
    }
  }

  /** v127 — the per-user powers menu actions. */
  async function resetPassword(u: TeamUserRow) {
    setBusyEmail(u.email);
    try {
      await apiFetch(`/api/v1/admin/users/${encodeURIComponent(u.email)}/reset-password`, { method: "POST" });
      toast.success(`Password reset link sent to ${u.email}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send the reset link");
    } finally {
      setBusyEmail(null);
    }
  }

  async function revokeAuth(u: TeamUserRow, restore: boolean) {
    setBusyEmail(u.email);
    try {
      await apiFetch(`/api/v1/admin/users/${encodeURIComponent(u.email)}/revoke-auth`, { method: "POST", body: JSON.stringify({ restore }) });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, auth_revoked_at: restore ? null : new Date().toISOString() } : x)));
      toast.success(restore ? `Authorization restored for ${u.name}` : `${u.name} signed out everywhere`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update authorization");
    } finally {
      setBusyEmail(null);
    }
  }

  async function setSecondaryAdmin(u: TeamUserRow, next: boolean) {
    setBusyEmail(u.email);
    try {
      await apiFetch(`/api/v1/admin/users/${encodeURIComponent(u.email)}/secondary-admin`, { method: "PATCH", body: JSON.stringify({ enabled: next }) });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_secondary_admin: next } : x)));
      toast.success(next ? `${u.name} is now a secondary admin` : `${u.name} removed as secondary admin`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update secondary admin");
    } finally {
      setBusyEmail(null);
    }
  }

  /** v138 — TAB-level grant (the per-person Permissions dialog is a TAB
   *  LIST for every role since v139): one flip = ONE PATCH carrying every key
   *  the tab rides on (Jobs → view_jobs + create_job + edit_job…), one toast,
   *  one rollback. The granted tab IS the tab the person sees at their next
   *  login. */
  async function setUserPermissionTab(u: TeamUserRow, tab: { label: string; keys: string[] }, next: boolean) {
    if (!tab.keys.length) return;
    const patch = Object.fromEntries(tab.keys.map((k) => [k, next]));
    setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, permissions: { ...(x.permissions || {}), ...patch } } : x)));
    try {
      await apiFetch("/api/v1/admin/users/permissions", { method: "PATCH", body: JSON.stringify({ user_id: u.id, keys: tab.keys, enabled: next }) });
      toast.success(`${u.name} ${next ? "gets the" : "loses the"} ${tab.label} tab`);
    } catch (e) {
      const revert = Object.fromEntries(tab.keys.map((k) => [k, !next]));
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, permissions: { ...(x.permissions || {}), ...revert } } : x)));
      toast.error(e instanceof Error ? e.message : "Could not save the tab permission");
    }
  }

  /** Activate / deactivate via the admin directory API (same guard rails:
      an admin can never deactivate their own account). */
  async function toggleActive(u: TeamUserRow, next: boolean) {
    setBusyEmail(u.email);
    try {
      await apiFetch(`/api/v1/admin/users/${encodeURIComponent(u.email)}/active`, { method: "PATCH", body: JSON.stringify({ is_active: next }) });
      toast.success(next ? `${u.name} activated` : `${u.name} deactivated`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update user");
    } finally {
      setBusyEmail(null);
    }
  }

  const activityFor = (id: string): TeamActivity | null => activity[`${id}:${period}`] || null;
  /** v133 — the row tiles' actuals: the period that matches the row's target
   *  basis (weekly default · monthly), so a monthly GM target is compared
   *  against the monthly GM actual. */
  const actFor = (u: { id: string; targets?: { period?: "weekly" | "monthly" } }): TeamActivity | null => activity[`${u.id}:${targetPeriodOf(u)}`] || null;

  // v133 — the MAIN PERSON section is GONE ("main person wala section hta
  // de"): the admin account owner no longer leads the directory. The page
  // opens with the SECONDARY ADMINS section (promoted users only), then the
  // managers, then the recruiters.
  // v135 — SEARCH ("top me search baar dalde"): every section filters live
  // on name · email · role. Deactivated accounts LEAVE their role sections —
  // they are ex-employees now, listed once in the Ex-employees section below.
  const matchQ = (u: TeamUserRow) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s) || (ROLE_LABELS[u.role] || u.role).toLowerCase().includes(s);
  };
  // v136 — the CHIPS' row sets (the Clients-page tabs): a ROLE tab lists the
  // FULL role roster (assigned recruiters too — it's a roster view; managers
  // aren't rendered there, so nobody is ever on screen twice).
  // v140 — ALL ME SAB DIKHE ("all me sare dikhe na… koi random number nhi,
  // jo h wo dikhao"): All is now the FULL active roster too. Until now a
  // recruiter assigned to a manager lived ONLY inside that manager's
  // expandable panel, so the All chip's count never matched the role chips
  // (All 3 vs Managers 1 + Recruiters 4 + Employees 1) and members went
  // MISSING from the list. One flat roster now — secondary admins, managers,
  // EVERY recruiter (assigned or not), employees — and the count IS the
  // rows. A manager's expandable team panel still nests his recruiters when
  // expanded (the team view itself — untouched).
  // Deactivated accounts (any role) live ONLY under Ex-employees.
  const activeOf = (u: TeamUserRow) => u.is_active !== false;
  const managerRows = users.filter((u) => u.role === "manager" && !u.is_secondary_admin && activeOf(u) && matchQ(u));
  // every recruiting-family user (the All roster + the assign-dialog pool) —
  // deactivated recruiters stay out of the assign pool too
  const familyRows = users.filter((u) => isRecruitingRole(u.role) && !u.is_secondary_admin && activeOf(u));
  const secondaryRows = users.filter((u) => u.is_secondary_admin && activeOf(u) && matchQ(u));
  // v134 — EMPLOYEES ("employee ka bhi neeche dikhana sabse better me"): the
  // plain staff accounts, ALWAYS the last active group of the directory.
  const employeeRows = users.filter((u) => u.role === "employee" && !u.is_secondary_admin && activeOf(u) && matchQ(u));
  // v135 — EX-EMPLOYEES ("ex employee ka bhi list rahe neeche wo bhi
  // expanded"): every DEACTIVATED account — any role — lands here, never
  // duplicated inside the other tabs.
  const formerRows = users.filter((u) => u.is_active === false && matchQ(u));
  // v141 — the role tabs' FULL rosters; a promoted SECONDARY ADMIN now lives
  // ONLY under the Secondary Admins chip (their own filter — "secondary admin
  // bhi daldo filter me") and NEVER double-counts inside Managers /
  // Recruiters / Employees — the chips' sum stays exactly All's count.
  const secondaryTab = users.filter((u) => u.is_secondary_admin && activeOf(u) && matchQ(u));
  const managersTab = users.filter((u) => u.role === "manager" && !u.is_secondary_admin && activeOf(u) && matchQ(u));
  const recruitersTab = users.filter((u) => isRecruitingRole(u.role) && !u.is_secondary_admin && activeOf(u) && matchQ(u));
  const employeesTab = users.filter((u) => u.role === "employee" && !u.is_secondary_admin && activeOf(u) && matchQ(u));
  const allRows = [...secondaryRows, ...managerRows, ...familyRows.filter(matchQ), ...employeeRows];
  // v136 — the ACTIVE tab's rows + REAL pagination (Clients-page format)
  const tabRows =
    tab === "secondary" ? secondaryTab :
    tab === "managers" ? managersTab :
    tab === "recruiters" ? recruitersTab :
    tab === "employees" ? employeesTab :
    tab === "former" ? formerRows :
    allRows;
  const totalPages = Math.max(1, Math.ceil(tabRows.length / perPage));
  const safePage = Math.min(page, totalPages);
  const pageItems = tabRows.slice((safePage - 1) * perPage, safePage * perPage);
  const tabCount = (k: TeamTabKey) =>
    k === "all" ? allRows.length :
    k === "secondary" ? secondaryTab.length :
    k === "managers" ? managersTab.length :
    k === "recruiters" ? recruitersTab.length :
    k === "employees" ? employeesTab.length :
    formerRows.length;
  const TEAM_TAB_EMPTY: Record<TeamTabKey, string> = {
    all: "No team members yet — “Add member” builds the directory",
    secondary: "No secondary admins yet — row menu → “Make secondary admin”",
    managers: "No managers yet — Add member → Manager",
    recruiters: "No recruiters yet — Add member → Recruiter",
    employees: "No employees yet — Add member → Employee (the last role on the list)",
    former: "No ex-employees — deactivated accounts land here",
  };

  /** v127 — the TEN activity tiles, shared by the top-level recruiter rows
   *  AND the recruiter rows nested inside a manager's team panel. */
  function ActivityTiles({ recId }: { recId: string }) {
    const act = activityFor(recId);
    if (actLoading === recId || !act) {
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <TeamActTile icon={Phone} label="Calls" value={act.calls} />
        <TeamActTile icon={MessageSquare} label="SMS" value={act.sms} />
        <TeamActTile icon={Mail} label="Emails" value={act.emails} />
        <TeamActTile icon={StickyNote} label="Notes added" value={act.notes} />
        <TeamActTile icon={FileSpreadsheet} label="Dealsheets created" value={act.dealsheets} />
        <TeamActTile icon={Filter} label="Funnel adds" value={act.funnel_added} />
        <TeamActTile icon={Send} label="Candidate subs" value={act.submitted} />
        <TeamActTile icon={Handshake} label="Offers" value={act.offers} />
        <TeamActTile icon={UserCheck} label="Active candidates" value={act.active_candidates} />
        <TeamActTile
          icon={DollarSign}
          label="Running GM $/week"
          value={`$${(act.gm_profit_weekly || 0).toLocaleString()}/wk`}
          tone="text-emerald-700"
          bg="bg-emerald-50"
        />
      </div>
    );
  }

  /** v127 — one recruiter row INSIDE a manager's expanded team: the SAME
   *  colored weekly target tiles and the SAME ten activity records as the
   *  top-level recruiter rows (same endpoint, same tiles). */
  function NestedRecruiterRow({ r }: { r: TeamUserRow }) {
    const stats = recruiters.find((x) => x.id === r.id);
    const open = nestedOpen === r.id;
    const act = actFor(r);
    const initials = r.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
    return (
      <div className={cn("rounded-xl border bg-white transition-all", open ? "border-emerald-300 ring-1 ring-emerald-200" : "border-slate-200 shadow-sm")}>
        <div className="flex items-center gap-1 p-3 pr-2">
          <button
            className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:bg-slate-50/70"
            onClick={() => {
              if (open) { setNestedOpen(null); return; }
              setNestedOpen(r.id);
              if (!activity[`${r.id}:${period}`]) loadActivity(r.id, period);
            }}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-xs font-bold text-emerald-700">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              {/* v133 — ONE LINE ("upar neeche q kar rakha isko ek line me
                  krde na"): the name, the deactivated badge and the SAME
                  colored target tiles share the row; the email rides below. */}
              <div className="flex flex-nowrap items-center gap-2 overflow-hidden">
                <p className="shrink-0 text-[13px] font-bold text-slate-900">{r.name}</p>
                {!r.is_active && <Badge className="shrink-0 border-amber-200 bg-amber-50 text-[10px] font-semibold text-amber-700 hover:bg-amber-50">Deactivated</Badge>}
                <RecTargetTiles weekly={act} targets={r.targets || stats?.targets} />
              </div>
              <p className="truncate text-xs text-muted-foreground">{r.email}</p>
            </div>
            {stats && (
              <div className="hidden shrink-0 text-right xl:block">
                <p className="text-[13px] font-bold text-emerald-600">${stats.gm_hr}/hr</p>
                <p className="text-[10px] text-muted-foreground">GM running</p>
              </div>
            )}
          </button>
          {/* v128 — this recruiter's OWN settings (his targets) */}
          <button
            className="shrink-0 rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label={`Targets — ${r.name}`}
            onClick={() => setTargetFor(r)}
          >
            <Settings2 className="h-4 w-4" />
          </button>
          {/* v133 — the SAME powers menu as the top-level rows ("recruiter ke
              yaha permission bhi toh dikha aur deactivate aur activate bhi toh
              daal") — recruiters live inside their manager's team, so the menu
              rides the nested row too. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="shrink-0 rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label={`Manage ${r.name}`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {can("reset_password") && (
                <DropdownMenuItem onClick={() => resetPassword(r)}>
                  <KeyRound className="mr-2 h-4 w-4 text-slate-500" /> Reset password
                </DropdownMenuItem>
              )}
              {can("revoke_authorization") && (
                r.auth_revoked_at ? (
                  <DropdownMenuItem onClick={() => revokeAuth(r, true)}>
                    <Link2 className="mr-2 h-4 w-4 text-emerald-600" /> Restore authorization
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={() => revokeAuth(r, false)}>
                    <Unlink className="mr-2 h-4 w-4 text-red-600" /> Revoke authorization
                  </DropdownMenuItem>
                )
              )}
              {!r.is_active ? (
                <DropdownMenuItem onClick={() => toggleActive(r, true)}>
                  <UserCheck className="mr-2 h-4 w-4 text-emerald-600" /> Activate
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => toggleActive(r, false)}>
                  <UserX className="mr-2 h-4 w-4 text-red-600" /> Deactivate
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setPermFor(r)}>
                <KeyRound className="mr-2 h-4 w-4 text-amber-600" /> Permissions
              </DropdownMenuItem>
              {can("grant_secondary_admin") && (
                <DropdownMenuItem onClick={() => setSecondaryAdmin(r, !r.is_secondary_admin)}>
                  <ShieldCheck className="mr-2 h-4 w-4 text-violet-600" />
                  {r.is_secondary_admin ? "Remove secondary admin" : "Make secondary admin"}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
                These powers follow Permissions → Administration.
              </p>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100"
            aria-label={open ? "Collapse" : "Expand"}
            onClick={() => {
              if (open) { setNestedOpen(null); return; }
              setNestedOpen(r.id);
              if (!activity[`${r.id}:${period}`]) loadActivity(r.id, period);
            }}
          >
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-slate-100 bg-slate-50/50 p-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {r.name.split(" ")[0]}&apos;s activity — {TEAM_PERIOD_LABEL[period].toLowerCase()}
            </p>
            <ActivityTiles recId={r.id} />
          </div>
        )}
      </div>
    );
  }

  /** One directory row — identical visual language to the manager's My Team.
   *  v130 — the MAIN PERSON row reads "Main person", never a plain "Admin"
   *  chip ("teams me admin nhi blki secondary admin dikhao"). */
  function TeamRow({ u }: { u: TeamUserRow }) {
    const stats = recruiters.find((r) => r.id === u.id);
    const isOpen = expanded === u.id;
    const isManager = u.role === "manager";
    const teamIds = u.team_recruiter_ids || [];
    const act = actFor(u);
    const initials = u.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
    const isSelfSelfLock = u.role === "admin" && u.email === "admin@example.com";
    // v131 — a secondary admin is NOT a recruiter ("secondary admin recruiter
    // nhi hoga obviously"): no role chip reading Recruiter, no target tiles,
    // no settings gear — the violet Secondary admin badge IS the identity.
    const isSecondary = !!u.is_secondary_admin;
    const isRecruiterish = isRecruitingRole(u.role) && !isSecondary;

    // v134 — the SHARED row pieces: every branch (manager 3-zone grid /
    // flex rows) composes the same avatar, badges, tiles and controls.
    const avatarEl = (
      <div className={cn(
        "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
        u.role === "admin" ? "bg-slate-900 text-white" : u.role === "manager" ? "bg-violet-100 text-violet-700" : u.role === "employee" ? "bg-sky-100 text-sky-700" : "bg-emerald-100 text-emerald-700"
      )}>
        {initials}
      </div>
    );
    // v135 — the team-size chip counts ACTIVE recruiters only: deactivated
    // (ex) teammates moved to the Ex-employees section, so "N recruiters"
    // never counts a gone teammate. The client NAME chips are GONE — every
    // assigned client is now its OWN teal GM tile (name + GM) in the row's
    // CENTER zone ("har client ka alag se gm dikha with names, center me").
    const activeTeamCount = teamIds.filter((rid) => users.find((x) => x.id === rid)?.is_active !== false).length;
    const identityEl = (
      <>
        <p className="shrink-0 text-sm font-bold text-slate-900">{u.name}</p>
        {isSecondary ? null : (
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", ROLE_TONE[u.role] || "bg-slate-100 text-slate-600")}>{ROLE_LABELS[u.role] || u.role}</span>
        )}
        {!u.is_active && <Badge className="shrink-0 border-amber-200 bg-amber-50 text-[10px] font-semibold text-amber-700 hover:bg-amber-50">Deactivated</Badge>}
        {/* v127 — the user-powers badges */}
        {u.is_secondary_admin && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700">
            <ShieldCheck className="h-3 w-3" /> Secondary admin
          </span>
        )}
        {u.auth_revoked_at && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-600">
            <Unlink className="h-3 w-3" /> Authorization revoked
          </span>
        )}
        {isManager && activeTeamCount > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
            <UsersRound className="h-3 w-3" /> {activeTeamCount} recruiter{activeTeamCount === 1 ? "" : "s"}
          </span>
        )}
      </>
    );
    // the tiles: inline for the flex rows, the CENTER zone for the manager
    const tilesEl = isSecondary ? null : isRecruiterish ? (
      <RecTargetTiles weekly={act} targets={u.targets || stats?.targets} />
    ) : isManager ? (
      u.targets?.gm_k != null || u.targets?.placements != null || (u.assigned_clients?.count || 0) > 0 ? (
        <ManagerTargetTiles targets={u.targets} clients={u.assigned_clients} />
      ) : (
        <p className="shrink-0 text-[11px] font-medium text-slate-500">No targets set</p>
      )
    ) : null;
    // v134 — the SHARED right-side controls (gear · powers menu · switch ·
    // chevron) — identical in the manager grid and the flex rows.
    // v128 — the user's SETTINGS (weekly targets): the recruiting family
    // edits their own four, managers edit their own bar + their team's
    // recruiter targets — the gear opens the settings dialog.
    // v131 — a secondary admin carries no targets, so no gear.
    const gearEl = !isSecondary && (isRecruitingRole(u.role) || isManager) && (
      <button
        className="shrink-0 rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        aria-label={`Targets — ${u.name}`}
        onClick={() => setTargetFor(u)}
      >
        <Settings2 className="h-4 w-4" />
      </button>
    );
    // v127 — the per-user powers menu (permission-gated)
    const menuEl = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="shrink-0 rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label={`Manage ${u.name}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {can("reset_password") && (
            <DropdownMenuItem onClick={() => resetPassword(u)}>
              <KeyRound className="mr-2 h-4 w-4 text-slate-500" /> Reset password
            </DropdownMenuItem>
          )}
          {can("revoke_authorization") && (
            u.auth_revoked_at ? (
              <DropdownMenuItem onClick={() => revokeAuth(u, true)}>
                <Link2 className="mr-2 h-4 w-4 text-emerald-600" /> Restore authorization
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => revokeAuth(u, false)}>
                <Unlink className="mr-2 h-4 w-4 text-red-600" /> Revoke authorization
              </DropdownMenuItem>
            )
          )}
          {/* v133 — explicit DEACTIVATE / ACTIVATE on every row ("deactivate
              aur activate bhi toh daal") — the switch on the right does
              the same thing; the menu makes it readable. Self-lock kept. */}
          {!isSelfSelfLock && (
            u.is_active ? (
              <DropdownMenuItem onClick={() => toggleActive(u, false)}>
                <UserX className="mr-2 h-4 w-4 text-red-600" /> Deactivate
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => toggleActive(u, true)}>
                <UserCheck className="mr-2 h-4 w-4 text-emerald-600" /> Activate
              </DropdownMenuItem>
            )
          )}
          {/* v129/v133 — per-person PERMISSIONS ("manager ko permission
              dena · secondary admin kya kya kar sakta h · recruiter ke
              yaha permission bhi toh dikha") — what THIS person can do,
              as overrides on their role matrix */}
          {(isManager || isRecruiterish || u.is_secondary_admin || u.role === "employee") && (
            <DropdownMenuItem onClick={() => setPermFor(u)}>
              <KeyRound className="mr-2 h-4 w-4 text-amber-600" /> Permissions
            </DropdownMenuItem>
          )}
          {/* v133 — the manager's ASSIGNED CLIENTS ("manager ko assigned
              clients bhi de"): the tick-list dialog, saved as one set. */}
          {isManager && (
            <DropdownMenuItem onClick={() => setClientsFor(u)}>
              <Building2 className="mr-2 h-4 w-4 text-teal-600" /> Assigned clients
            </DropdownMenuItem>
          )}
          {can("grant_secondary_admin") && !isSelfSelfLock && (
            <DropdownMenuItem onClick={() => setSecondaryAdmin(u, !u.is_secondary_admin)}>
              <ShieldCheck className="mr-2 h-4 w-4 text-violet-600" />
              {u.is_secondary_admin ? "Remove secondary admin" : "Make secondary admin"}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
            These powers follow Permissions → Administration.
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
    );
    const switchEl = (
      <Switch
        checked={u.is_active}
        onCheckedChange={(v) => toggleActive(u, v)}
        disabled={busyEmail === u.email || isSelfSelfLock}
        aria-label={`Toggle ${u.name}`}
      />
    );
    const chevronEl = (stats || isManager) && (
      <button
        className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100"
        aria-label={isOpen ? "Collapse" : "Expand"}
        onClick={() => toggleExpand(u.id)}
      >
        {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>
    );

    return (
      // v136 — the Clients-page ROW format: a plain divide-y row inside the
      // ONE directory card (no per-row Card chrome); the 3-zone manager grid
      // and the flex rows keep their exact inner layout (centered tiles etc.)
      <div className={cn("transition-colors", isOpen && "bg-slate-50/60")}>
          {isManager ? (
            /* v134 — MANAGER ROW ("manager me same line me targets ko center
                kar. upar neeche nhi same line row me"): a 3-ZONE grid — the
                identity sits left, the target tiles sit CENTERED on the SAME
                line (never stacked), the controls sit right.
                v141 — "manager wali tile me kahi bhi click krta h toh expand
                ho jata h": the WHOLE row toggles now — the container carries
                the onClick, the identity zone becomes a plain flex div (its
                click bubbles up like every other zone) and ONLY the controls
                zone (gear · menu · switch · chevron) stops propagation so
                actions stay actions. */
            <div
              className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/70"
              onClick={() => toggleExpand(u.id)}
            >
              <div className="flex min-w-0 items-center gap-4 text-left">
                {avatarEl}
                <div className="min-w-0">
                  <div className="flex flex-nowrap items-center gap-2 overflow-hidden">
                    {identityEl}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                </div>
              </div>
              {/* v134 — the tiles sit on the SAME line as the name: the
                  invisible spacer mirrors the email line's exact height so
                  the grid centers the tile cluster against the NAME line
                  (the measured 8px = half the email line-height). */}
              <div className="flex flex-nowrap items-center justify-center gap-2 px-1">
                <div className="flex flex-col items-center">
                  {tilesEl}
                  <span className="select-none text-xs leading-4 text-transparent" aria-hidden="true">&nbsp;</span>
                </div>
              </div>
              <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                {gearEl}
                {menuEl}
                {switchEl}
                {chevronEl}
              </div>
            </div>
          ) : (
            <div className="flex w-full items-center gap-4 px-4 py-3.5 transition-colors hover:bg-slate-50/70">
              <button className="flex min-w-0 flex-1 items-center gap-4 text-left" onClick={() => (stats || isManager) && toggleExpand(u.id)}>
                {avatarEl}
                <div className="min-w-0 flex-1">
                  {/* v133 — ONE LINE ("upar neeche q kar rakha isko ek line me krde
                      na itna bada thori h"): the name, the role/identity badges
                      AND the target tiles share one row (tiles INLINE, never
                      stacked below); the email keeps its own compact line.
                      v130 — the Main person badge is GONE ("main person wala
                      section hta de").
                      v133 — a secondary admin shows NO workload either ("candidate
                      aur sub mt dikha"): badge + email only. */}
                  <div className="flex flex-nowrap items-center gap-2 overflow-hidden">
                    {identityEl}
                    {tilesEl}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                </div>
              </button>
              {/* Right side — running GM for recruiters, directory switch for everyone */}
              {stats && (
                <div className="hidden shrink-0 text-right xl:block">
                  <p className="text-sm font-bold text-emerald-600">${stats.gm_hr}/hr</p>
                  <p className="text-[10px] text-muted-foreground">GM running</p>
                </div>
              )}
              {gearEl}
              {menuEl}
              {switchEl}
              {chevronEl}
            </div>
          )}

          {/* Expanded — the SAME TEN activity metrics as My Team (recruiters) */}
          {isOpen && stats && (
            <div className="border-t border-slate-100 bg-slate-50/50 p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {u.name.split(" ")[0]}&apos;s activity — {TEAM_PERIOD_LABEL[period].toLowerCase()}
              </p>
              <ActivityTiles recId={u.id} />
            </div>
          )}

          {/* v127 — Expanded MANAGER: his team's recruiters with their SAME
              records, plus the assign-recruiter power. v130 — ONE team per
              recruiter; v131 — promoted secondary admins leave the roster. */}
          {isOpen && isManager && (
            <div className="border-t border-slate-100 bg-slate-50/50 p-4">
              {/* v131 — the roster EXCLUDES secondary admins: promoted members
                  leave the team ("secondary admin recruiter nhi hoga") and the
                  count reads the same filtered list. */}
              {(() => {
                const teamRecs = teamIds
                  .map((rid) => users.find((x) => x.id === rid && isRecruitingRole(x.role) && !x.is_secondary_admin && x.is_active !== false))
                  .filter((x): x is TeamUserRow => Boolean(x));
                return (
                  <>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {u.name.split(" ")[0]}&apos;s team — {teamRecs.length} recruiter{teamRecs.length === 1 ? "" : "s"}
                      </p>
                      {can("assign_recruiters") && (
                        <Button variant="outline" size="sm" className="h-8 border-slate-300 text-slate-700 hover:bg-slate-100" onClick={() => setAssignFor(u)}>
                          <UserPlus className="mr-1.5 h-3.5 w-3.5" /> Assign recruiter
                        </Button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {teamRecs.map((rec) => <NestedRecruiterRow key={rec.id} r={rec} />)}
                      {!teamRecs.length && (
                        <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-muted-foreground">
                          No recruiters in this team yet — use “Assign recruiter”
                        </p>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
    </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* v136 — the CLIENTS-PAGE HEADER FORMAT ("mujhe ye page bhi similair
          format me chahaiye"): the same PageHeader, then the filter CHIPS and
          the green Add member sharing ONE line. The TARGETS basis pills keep
          their v134 seat right beside Add member ("add member ke bagal me
          chahiye weekly or monthly"). */}
      <PageHeader title="Team" subtitle="Every manager, recruiter and employee — targets, activity and access in one place" icon={UsersRound} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TEAM_TABS.map((f) => (
            <button
              key={f.key}
              onClick={() => setTab(f.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                tab === f.key
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
              )}
            >
              {f.label}
              <span className={cn("ml-1.5 font-bold", tab === f.key ? "text-emerald-100" : "text-slate-400")}>
                {tabCount(f.key)}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {/* v133 — the VIEW dropdown is GONE ("view wala dropdown bhi hta de").
              v134 — the basis pills flip EVERY target-carrying user's basis in
              one PATCH (tiles read $/WK or $/MO, actuals come from the
              matching period). */}
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Target basis">
            <span className="hidden px-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400 lg:inline">Targets</span>
            {(["weekly", "monthly"] as const).map((p) => (
              <button
                key={p}
                onClick={() => changeBasis(p)}
                disabled={basisBusy}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors disabled:opacity-60",
                  basis === p ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                )}
              >
                {p}
              </button>
            ))}
          </div>
          <Button onClick={() => setAddOpen(true)} className="bg-emerald-600 text-white hover:bg-emerald-700">
            <UserPlus className="mr-2 h-4 w-4" />Add member
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
      ) : (
        <Card className="border-slate-200/80">
          <CardContent className="p-0">
            {/* v136 — the Clients-page toolbar: a BIG search bar left (it
                stretches to fill the row) and the Per page select (10 / 20 /
                50 — the Clients page's own control) on the RIGHT. */}
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3">
              <div className="relative w-full sm:w-auto sm:min-w-0 sm:flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search team members…"
                  className="h-10 w-full pl-9"
                  aria-label="Search the directory"
                />
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-muted-foreground hidden sm:inline">Per page</span>
                  <Select value={String(perPage)} onValueChange={(v) => setPerPage(parseInt(v))}>
                    <SelectTrigger className="h-8 w-20 bg-white text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[10, 20, 50].map((s) => (
                        <SelectItem key={s} value={String(s)}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            {/* v136 — ONE divide-y list (the Clients rows' format) — every row
                keeps its inner layout: the manager's 3-zone centered tiles,
                the recruiters' one-line tiles, the expandable teams. */}
            <div className="divide-y divide-slate-100">
              {pageItems.map((u) => <TeamRow key={u.id} u={u} />)}
              {!tabRows.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {q.trim() ? `No team members match “${q}”` : TEAM_TAB_EMPTY[tab]}
                </p>
              )}
            </div>
            {/* v136 — the Clients-page footer: only when the rows actually
                overflow one page — "Showing X–Y of Z" + Previous / Next. */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
                <span className="text-xs text-muted-foreground">
                  Showing {(safePage - 1) * perPage + 1}–{Math.min(safePage * perPage, tabRows.length)} of {tabRows.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" className="h-8" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))}>
                    Previous
                  </Button>
                  <span className="text-xs font-semibold text-slate-600">Page {safePage} of {totalPages}</span>
                  <Button size="sm" variant="outline" className="h-8" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <AddUserDialog open={addOpen} onOpenChange={setAddOpen} onSaved={load} />
      {/* v127 — the manager-panel assign-recruiter dialog (manager resolved
          LIVE from `users` so ticks reflect instantly after each save) */}
      <AssignRecruitersDialog
        open={!!assignFor}
        manager={assignFor ? users.find((x) => x.id === assignFor.id) || null : null}
        recruiters={familyRows}
        users={users}
        onOpenChange={(o) => !o && setAssignFor(null)}
        onToggle={(recId, next) => assignFor && assignRecruiter(assignFor, recId, next)}
        busyId={busyEmail}
      />
      {/* v133 — the manager's ASSIGNED CLIENTS dialog ("manager ko assigned
          clients bhi de"): the tick-list saves as ONE set and the row repaints
          with the teal GM-in-clients tile. */}
      <AssignClientsDialog
        open={!!clientsFor}
        manager={clientsFor ? users.find((x) => x.id === clientsFor.id) || null : null}
        onOpenChange={(o) => !o && setClientsFor(null)}
        onSaved={load}
      />
      {/* v128 — the per-user SETTINGS dialog: a recruiter's own weekly targets
          or a manager's own bar + his team's recruiter targets. Both the
          manager and his recruiters resolve LIVE from `users` so the dialog
          follows every assign / save instantly. */}
      <TargetSettingsDialog
        open={!!targetFor}
        user={targetFor ? users.find((x) => x.id === targetFor.id) || null : null}
        teamRecruiters={
          targetFor?.role === "manager"
            ? (users.find((x) => x.id === targetFor.id)?.team_recruiter_ids || [])
                .map((rid) => users.find((x) => x.id === rid && isRecruitingRole(x.role)))
                .filter((x): x is TeamUserRow => Boolean(x))
            : []
        }
        onOpenChange={(o) => !o && setTargetFor(null)}
        onSaved={load}
      />
      {/* v129 — the per-person PERMISSIONS dialog: what THIS manager /
          secondary admin can do (personal overrides on the role matrix).
          The user resolves LIVE from `users` so every switch follows saves. */}
      <UserPermissionsDialog
        open={!!permFor}
        user={permFor ? users.find((x) => x.id === permFor.id) || null : null}
        matrix={permMatrix}
        onToggleTab={setUserPermissionTab}
        onOpenChange={(o) => !o && setPermFor(null)}
      />

      {/* v159 — "team session ko neeche kro aur baaki dusre wale ko upar kr":
          the live session board moved BELOW the directory — the Team page
          now closes with it (device · IP · signed-in since · last active). */}
      <TeamSessionsCard />
    </div>
  );
}


