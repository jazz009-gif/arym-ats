"use client";

/**
 * v89 — SUPER ADMIN PLATFORM CONSOLE (superadmin@example.com only)
 *
 * The 4th role. The org ADMIN console (admin-views.tsx) manages ONE
 * workspace — this platform console manages ALL of them:
 *   1. SuperOverview  — cross-org totals, per-org stats, recent trail
 *   2. SuperOrgs      — onboard / suspend / delete organizations, open any org's admin console
 *   3. SuperAdmins    — the admins inside each organization
 *   4. SuperAudit     — cross-org "who did what, and when"
 *   5. SuperSettings  — platform knobs (signups, default plan, maintenance)
 *
 * v90 — BILLING (ADDITIVE, nothing above changed):
 *   6. SuperBilling   — platform revenue: MRR/ARR, 6-month revenue bars,
 *      per-org subscription management (plan + cycle switches) and the
 *      merged invoice book with CSV export. Every change lands in the
 *      platform audit trail (category: orgs).
 *
 * ADDITIVE — nothing in admin-views.tsx or any recruiter/manager flow reads
 * or writes this file. The org admin console is reached THROUGH here via
 * "Open console" (zustand superOrg = org mode).
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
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
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format, formatDistanceToNow } from "date-fns";
// v110 — PHASE 1: the shared email automation console (wizard + management);
// the super console opens it with an explicit org (enforced server-side)
import { EmailAutomationDialog } from "@/components/ats/email-automation";
// v111 — the collapsible Super-Admin Technical Details inside the ONE email card
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Bell,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Calculator,
  Bug,
  Server,
  Brain,
  Database,
  Image,
  Wrench,
  MoreHorizontal,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  FlaskConical,
  History,
  Inbox,
  KeyRound,
  Link2,
  Sparkles,
  Loader2,
  Mail,
  Phone,
  MailCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Settings2,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
  UsersRound,
  Webhook,
  Zap,
  Pencil,
  Megaphone,
  StickyNote,
  Lock,
} from "lucide-react";
// v95 — shared add/edit client form (admin + super admin)
import { ClientFormDialog, type ClientFormValues } from "@/components/ats/client-form-dialog";
// v108 — the shared import-run row shape (type-only — no runtime cycle)
import type { ImportRunRow } from "@/components/ats/admin-views";

/* ------------------------------------------------------------------ */
/* shared types                                                        */
/* ------------------------------------------------------------------ */

type SuperPlan = "trial" | "growth" | "enterprise";
type SuperStatus = "active" | "suspended";

interface SuperOrgRow {
  id: string;
  name: string;
  domain: string;
  plan: SuperPlan;
  status: SuperStatus;
  created_at: string;
  created_by: string;
  is_default: boolean;
  admins_total: number;
  admins_active: number;
  users: number;
  candidates: number;
  jobs: number;
  open_jobs: number;
  submissions: number;
  interviews: number;
  offers: number;
  placements: number;
  gm_profit: number;
  live: boolean;
  // v164 — the dashboard's per-org health: seats, feeds, money, hygiene
  members_active: number;
  clients: number;
  connected_sources: number;
  last_password_change: string | null;
  crashes_30d: number;
  // v165 — identity, subscription window, Groq usage, secondary admins
  logo: string | null;
  website: string;
  billing_cycle: string;
  subscription_ends_at: string;
  next_billing_at: string | null;
  payment_on_file: boolean;
  payment_label: string | null;
  secondary_admins: number;
  groq_calls_30d: number;
  groq_calls_total: number;
  groq_last_used_at: string | null;
}

interface SuperOverviewData {
  orgs_total: number;
  orgs_active: number;
  orgs_suspended: number;
  orgs_trial: number;
  orgs_growth: number;
  orgs_enterprise: number;
  admins_total: number;
  users_total: number;
  candidates_total: number;
  jobs_total: number;
  submissions_total: number;
  placements_total: number;
  gm_profit_total: number;
  // v164 — platform health strip
  members_active_total: number;
  clients_total: number;
  sources_total: number;
  crashes_30d_total: number;
  groq_calls_30d_total: number;
  last_password_change: string | null;
  revenue: { mrr: number; arr: number; outstanding: number; history: { month: string; amount: number }[]; subs_paid: number; collected_this_month: number; trials_ending_soon: number };
  per_org: SuperOrgRow[];
  recent: { id: string; action: string; category: string; text: string; who: string; org: string; at: string }[];
}

interface SuperAdminRow {
  name: string;
  email: string;
  is_active: boolean;
  added_at: string;
  added_by: string;
  org_id: string;
  org_name: string;
  role?: string;
  /** v168 — the admin's number, shown beside the email */
  phone?: string;
  promoted_at?: string | null;
  password?: string | null;
}

interface SuperAuditRow {
  id: string;
  action: string;
  category: "orgs" | "admins" | "settings" | "submissions" | "system";
  text: string;
  who: string;
  org: string;
  at: string;
}

interface SuperSettingsData {
  allow_new_signups: boolean;
  default_plan: string;
  maintenance_mode: boolean;
}

const PLAN_TONE: Record<SuperPlan, string> = {
  trial: "bg-amber-100 text-amber-700",
  growth: "bg-emerald-100 text-emerald-700",
  enterprise: "bg-indigo-100 text-indigo-700",
};

const usd = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;

/** v89 — client-side CSV download shared by the super admin export buttons
 *  (same contract as the admin console's downloadCsv in admin-views.tsx) */
function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  toast.success(`${filename} downloaded`);
}

function SuperPageHeader({ title, subtitle, icon: Icon }: { title: string; subtitle: string; icon: React.ElementType }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-950 text-white shadow-md shadow-indigo-950/20">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="text-[13px] text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

/** v89 — "Open console": flip the super admin into an org's admin console */
function useOpenConsole() {
  const navigate = useAppStore((s) => s.navigate);
  const setSuperOrg = useAppStore((s) => s.setSuperOrg);
  return async (org: { id: string; name: string }) => {
    try {
      await apiFetch("/api/v1/super/orgs/switch", { method: "POST", body: JSON.stringify({ id: org.id }) });
      setSuperOrg({ id: org.id, name: org.name });
      navigate("dashboard");
      toast.success(`Opened ${org.name}'s admin console`);
    } catch (e: any) {
      toast.error(e.message || "Could not open the console");
    }
  };
}

/* ------------------------------------------------------------------ */
/* 1. PLATFORM OVERVIEW                                                */
/* ------------------------------------------------------------------ */

/** v168 — "report bnana": the whole platform as ONE print-ready HTML report —
 *  summary tiles, every org with its admins' emails + numbers, the invoice
 *  book. Downloads as a file; open in a browser and print to PDF. */
function buildPlatformReportHtml(
  orgs: SuperOrgRow[],
  adminSets: { name: string; email: string; phone?: string; is_active: boolean }[][],
  billing: { mrr_total: number; arr_total: number; outstanding_total: number; invoices: { number: string; org_name: string; date: string; period: string; amount: number; status: string }[] },
): string {
  const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const usd = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;
  const now = new Date();
  const active = orgs.filter((o) => o.status === "active").length;
  const suspended = orgs.filter((o) => o.status === "suspended").length;
  const crashes = orgs.reduce((n, o) => n + (Number(o.crashes_30d) || 0), 0);
  const orgRows = orgs.map((o, i) => {
    const contacts = (adminSets[i] || [])
      .map((a) => `${esc(a.name)} — ${esc(a.email)} · ${esc(a.phone || "—")}${a.is_active ? "" : " (deactivated)"}`)
      .join("<br/>") || "—";
    const renewal = o.next_billing_at || o.subscription_ends_at;
    return `<tr>
      <td class="b">${esc(o.name)}</td><td>${esc(o.domain)}</td><td class="cap">${esc(o.plan)}</td>
      <td><span class="pill ${o.status === "active" ? "ok" : o.status === "suspended" ? "warn" : ""}">${esc(o.status)}</span></td>
      <td>${renewal ? esc(new Date(renewal).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })) : "—"}</td>
      <td class="r">${esc(o.users)}</td><td class="r">${esc(o.clients)}</td><td class="r">${usd(Number(o.gm_profit))}</td>
      <td class="r">${esc(o.crashes_30d)}</td><td class="small">${contacts}</td></tr>`;
  }).join("");
  const invRows = (billing.invoices || []).map((i) => `<tr>
    <td class="mono">${esc(i.number)}</td><td>${esc(i.org_name)}</td>
    <td>${i.date ? esc(new Date(i.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })) : "—"}</td>
    <td>${esc(i.period)}</td><td class="r">${usd(Number(i.amount))}</td>
    <td><span class="pill ${i.status === "Paid" ? "ok" : i.status === "Failed" ? "warn" : ""}">${esc(i.status)}</span></td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"/><title>ARYM Platform — Organization Report</title><style>
  body{font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0f172a;margin:40px;max-width:1080px}
  h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 10px;border-bottom:2px solid #e2e8f0;padding-bottom:6px}
  .sub{color:#64748b;font-size:12px;margin-bottom:22px}.tiles{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:6px}
  .tile{border:1px solid #e2e8f0;border-radius:10px;padding:12px 18px;min-width:130px}
  .tile .v{font-size:20px;font-weight:700}.tile .l{font-size:11px;color:#64748b;font-weight:600}
  table{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}th{background:#f1f5f9;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#64748b;padding:7px 9px;border:1px solid #e2e8f0}
  td{padding:7px 9px;border:1px solid #e2e8f0;vertical-align:top}td.b{font-weight:600}td.r{text-align:right}td.small{font-size:11px;color:#475569}
  td.mono{font-family:ui-monospace,monospace;font-size:11px}.cap{text-transform:capitalize}
  .pill{display:inline-block;border-radius:999px;padding:1px 8px;font-size:10px;font-weight:700;background:#f1f5f9;color:#475569;text-transform:capitalize}
  .pill.ok{background:#dcfce7;color:#15803d}.pill.warn{background:#fef3c7;color:#b45309}
  .note{margin-top:26px;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:10px}
  @media print{body{margin:14mm}} </style></head><body>
  <h1>ARYM Platform — Organization Report</h1>
  <p class="sub">Generated ${esc(now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))} · super admin console</p>
  <div class="tiles">
    <div class="tile"><div class="v">${orgs.length}</div><div class="l">Organizations (${active} active · ${suspended} suspended)</div></div>
    <div class="tile"><div class="v">${usd(billing.mrr_total)}</div><div class="l">MRR</div></div>
    <div class="tile"><div class="v">${usd(billing.arr_total)}</div><div class="l">ARR</div></div>
    <div class="tile"><div class="v">${usd(billing.outstanding_total)}</div><div class="l">Outstanding</div></div>
    <div class="tile"><div class="v">${crashes}</div><div class="l">Crashes · 30d</div></div>
  </div>
  <h2>Organizations</h2>
  <table><thead><tr><th>Organization</th><th>Domain</th><th>Plan</th><th>Status</th><th>Renewal</th><th style="text-align:right">Users</th><th style="text-align:right">Clients</th><th style="text-align:right">GM revenue</th><th style="text-align:right">Crashes 30d</th><th>Admin contacts (email · number)</th></tr></thead>
  <tbody>${orgRows}</tbody></table>
  <h2>Invoices</h2>
  <table><thead><tr><th>Invoice</th><th>Organization</th><th>Date</th><th>Period</th><th style="text-align:right">Amount</th><th>Status</th></tr></thead>
  <tbody>${invRows}</tbody></table>
  <p class="note">Billing policy — a real invoice left unpaid 3 days past its date fails automatically and the organization is suspended until the invoice is settled. This report was generated from the live platform state.</p>
  </body></html>`;
}

export function SuperOverview() {
  const [data, setData] = useState<SuperOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  // v168 — "report bnana, ye sab finalise kro": one click → the whole platform
  // (orgs + admin contacts + invoice book) as a print-ready HTML report
  const [reportBusy, setReportBusy] = useState(false);

  async function downloadReport() {
    setReportBusy(true);
    try {
      const orgs = await apiFetch<SuperOrgRow[]>("/api/v1/super/orgs");
      const [billing, adminSets] = await Promise.all([
        apiFetch<{ mrr_total: number; arr_total: number; outstanding_total: number; invoices: any[] }>("/api/v1/super/billing"),
        Promise.all(orgs.map((o) =>
          apiFetch<{ name: string; email: string; phone?: string; is_active: boolean }[]>(`/api/v1/super/admins?org_id=${encodeURIComponent(o.id)}`).catch(() => []),
        )),
      ]);
      const html = buildPlatformReportHtml(orgs, adminSets, billing);
      const blob = new Blob([html], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `arym-platform-report-${format(new Date(), "yyyy-MM-dd")}.html`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Platform report downloaded — open it in a browser and print to PDF");
    } catch (e: any) {
      toast.error(e?.message || "Could not build the report");
    } finally {
      setReportBusy(false);
    }
  }
  // v108 — the per-org table opens each org's management page directly
  const { navigate } = useAppStore();

  useEffect(() => {
    apiFetch<SuperOverviewData>("/api/v1/super/overview")
      .then(setData)
      .catch((e) => toast.error(e.message || "Failed to load platform overview"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-72" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!data) return null;

  // v164 — the SUPER DASHBOARD ("mere liye dashboard kro, overview hta kr"):
  // every organization's people, connections, money and health on one page.
  const revMax = Math.max(...data.revenue.history.map((h) => h.amount), 1);
  const stats = [
    { label: "Organizations", value: data.orgs_total, sub: `${data.orgs_active} active · ${data.orgs_suspended} suspended`, icon: Building2 },
    { label: "Members", value: data.users_total, sub: `${data.members_active_total} active seats`, icon: Users },
    { label: "Clients", value: data.clients_total, sub: "across all orgs", icon: Building2 },
    { label: "Connected sources", value: data.sources_total, sub: "job feeds attached to clients", icon: Link2 },
    { label: "Gross revenue", value: usd(data.gm_profit_total), sub: "deal-sheet GM · weekly", icon: BadgeCheck },
    { label: "Crashes · 30d", value: data.crashes_30d_total, sub: "auto-captured, append-only", icon: AlertTriangle },
  ];

  const planChips = [
    { label: "Trial", count: data.orgs_trial, cls: "bg-amber-50 text-amber-700 border-amber-200" },
    { label: "Growth", count: data.orgs_growth, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  ];

  // v164 — the super admin's powers ("super admin ko bta aur kya sakte h") —
  // every one of these is a real page in this console, not decoration.
  const powers = [
    { label: "Open any org's console", where: "Manage → org mode", icon: ShieldCheck },
    { label: "Onboard, suspend or delete orgs", where: "Organizations", icon: Building2 },
    { label: "Manage org admins & their logins", where: "Organization → Admin users", icon: UserCog },
    { label: "Configure client job feeds", where: "Organization → Clients & integrations", icon: Link2 },
    { label: "Read org + system audit trails", where: "Audit Log", icon: History },
    { label: "Watch crash & password health", where: "This dashboard", icon: AlertTriangle },
    { label: "Track Groq AI usage per org", where: "This dashboard", icon: Sparkles },
    { label: "Billings & Invoices — subs & invoice book", where: "Billings & Invoices", icon: BadgeCheck },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SuperPageHeader title="Dashboard" subtitle="The whole platform — every organization's people, connections, revenue and health" icon={ShieldCheck} />
        <Button variant="outline" className="mb-5" disabled={reportBusy} onClick={downloadReport}>
          {reportBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}Download report
        </Button>
      </div>

      {/* v170 — business glance: kya ho raha, kitne subscriptions, kitna revenue — ek nazar me */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: "Organizations", value: String(data.orgs_total), sub: `${data.orgs_active} active · ${data.orgs_suspended} suspended`, tone: "text-slate-900" },
          { label: "Paid subscriptions", value: String(data.revenue.subs_paid), sub: `${data.orgs_trial} trial${data.orgs_trial === 1 ? "" : "s"} running`, tone: "text-indigo-700" },
          { label: "Trials ending ≤7d", value: String(data.revenue.trials_ending_soon), sub: "nudge their admins", tone: data.revenue.trials_ending_soon > 0 ? "text-amber-600" : "text-slate-900" },
          { label: "Collected this month", value: usd(data.revenue.collected_this_month), sub: "invoices actually paid", tone: "text-emerald-700" },
          { label: "Outstanding", value: usd(data.revenue.outstanding), sub: "unpaid invoices", tone: data.revenue.outstanding > 0 ? "text-amber-600" : "text-slate-900" },
        ].map((s2) => (
          <Card key={s2.label} className="border-slate-200/80">
            <CardContent className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{s2.label}</p>
              <p className={cn("mt-1.5 text-2xl font-bold tracking-tight", s2.tone)}>{s2.value}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{s2.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* v166 — "kitne paise aa rahe h" — the platform revenue graph, then the org count */}
      <Card className="mb-6 border-slate-200/80">
        <CardContent className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-slate-900">Revenue — last 6 months</p>
              <p className="text-xs text-muted-foreground">MRR plus every invoice paid that month, across all organizations</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-100">MRR {usd(data.revenue.mrr)}</Badge>
              <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">ARR {usd(data.revenue.arr)}</Badge>
              {data.revenue.outstanding > 0 && (
                <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100">Due {usd(data.revenue.outstanding)}</Badge>
              )}
            </div>
          </div>
          <div className="flex items-end justify-between gap-3 md:gap-6">
            {data.revenue.history.map((h) => (
              <div key={h.month} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="text-[10px] font-semibold text-slate-500">{usd(h.amount)}</span>
                <div
                  className="w-full max-w-16 rounded-t-md bg-gradient-to-t from-indigo-600 to-indigo-400 transition-all"
                  style={{ height: `${Math.max(8, Math.round((h.amount / revMax) * 130))}px` }}
                  title={`${h.month} — ${usd(h.amount)}`}
                />
                <span className="text-[10px] text-muted-foreground">{h.month}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {stats.map((s) => (
          <Card key={s.label} className="border-slate-200/80">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <s.icon className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{s.value}</p>
              <p className="text-xs font-semibold text-slate-600">{s.label}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{s.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Plan distribution + password hygiene */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {planChips.map((p) => (
          <span key={p.label} className={cn("rounded-full border px-3 py-1 text-xs font-semibold", p.cls)}>
            {p.count} on {p.label}
          </span>
        ))}
        {data.last_password_change && (
          <span className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
            <KeyRound className="h-3.5 w-3.5 text-slate-400" />
            Stalest password changed {data.last_password_change ? formatDistanceToNow(new Date(data.last_password_change), { addSuffix: true }) : "—"}
          </span>
        )}
      </div>

      {/* Per-org table — the owner's ask: members (active/total), clients,
          connected job feeds, gross revenue, last password change, crashes */}
      <h2 className="mb-3 mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Organizations</h2>
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-400">
                  <th className="px-4 py-2.5 font-semibold">Organization</th>
                  <th className="px-3 py-2.5 font-semibold">Plan</th>
                  <th className="px-3 py-2.5 font-semibold">Members</th>
                  <th className="px-3 py-2.5 font-semibold">Clients</th>
                  <th className="px-3 py-2.5 font-semibold">Job feeds</th>
                  <th className="px-3 py-2.5 font-semibold">Jobs</th>
                  <th className="px-3 py-2.5 font-semibold">Gross revenue</th>
                  <th className="px-3 py-2.5 font-semibold">Last password</th>
                  <th className="px-3 py-2.5 font-semibold">Crashes 30d</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.per_org.map((o) => {
                  const pwAgeDays = o.last_password_change ? Math.floor((Date.now() - Date.parse(o.last_password_change)) / 86400e3) : null;
                  return (
                    <tr key={o.id} className={cn(o.status === "suspended" && "opacity-60")}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-[10px] font-bold text-indigo-700">
                            {o.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900">
                              {o.name}
                              {o.is_default && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">default</span>}
                              {o.status === "suspended" && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-red-600">suspended</span>}
                            </p>
                            <p className="text-[11px] text-muted-foreground">{o.domain}{o.live ? " · live demo workspace" : ""}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", PLAN_TONE[o.plan])}>{o.plan}</span>
                      </td>
                      <td className="px-3 py-3 text-[13px] text-slate-700">
                        <span className="font-semibold text-slate-900">{o.members_active}</span>
                        <span className="text-[11px] text-muted-foreground"> active / {o.users}</span>
                      </td>
                      <td className="px-3 py-3 text-[13px] text-slate-700">{o.clients}</td>
                      <td className="px-3 py-3 text-[13px] text-slate-700">
                        <span className="font-semibold text-slate-900">{o.connected_sources}</span>
                        <span className="text-[11px] text-muted-foreground"> of {o.clients} clients</span>
                      </td>
                      <td className="px-3 py-3 text-[13px] text-slate-700">{o.jobs} <span className="text-[11px] text-muted-foreground">({o.open_jobs} open)</span></td>
                      <td className="px-3 py-3 text-[13px] font-semibold text-slate-900">{usd(o.gm_profit)}</td>
                      <td className="px-3 py-3 text-[12px]">
                        {o.last_password_change ? (
                          <span className={cn("inline-flex items-center gap-1", pwAgeDays !== null && pwAgeDays > 60 ? "font-semibold text-amber-600" : "text-slate-600")}>
                            <KeyRound className="h-3 w-3 text-slate-400" />
                            {formatDistanceToNow(new Date(o.last_password_change), { addSuffix: true })}
                          </span>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {o.crashes_30d > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                            <AlertTriangle className="h-3 w-3" />{o.crashes_30d}
                          </span>
                        ) : (
                          <span className="text-[12px] text-muted-foreground">0</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={o.status === "suspended"}
                          onClick={() => navigate("super-org", { org_id: o.id })}
                          className="h-8 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                        >
                          Manage <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
                {!data.per_org.length && <tr><td colSpan={10} className="py-10 text-center text-sm text-muted-foreground">No organizations yet</td></tr>}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* What you can do — the super admin's powers, each wired to its page */}
      <h2 className="mb-3 mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">What you can do</h2>
      <Card className="border-slate-200/80">
        <CardContent className="grid grid-cols-1 gap-px overflow-hidden bg-slate-100 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {powers.map((p) => (
            <div key={p.label} className="bg-white p-3.5">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
                <p.icon className="h-4 w-4 shrink-0 text-indigo-500" />
                {p.label}
              </p>
              <p className="mt-1 pl-6 text-[11px] text-muted-foreground">{p.where}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Recent platform trail */}
      <h2 className="mb-3 mt-6 text-sm font-bold uppercase tracking-wide text-slate-500">Recent platform activity</h2>
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="divide-y divide-slate-100">
            {data.recent.map((r) => (
              <div key={r.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-400" />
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
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{r.org}</span>
              </div>
            ))}
            {!data.recent.length && <p className="py-10 text-center text-sm text-muted-foreground">No platform activity yet</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
/* ------------------------------------------------------------------ */
/* 2. ORGANIZATIONS                                                    */
/* ------------------------------------------------------------------ */

export function SuperOrgs() {
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // v108 — selecting an organization opens ITS management page directly
  // (no Organisation-Console → Admin-Console hop)
  const { navigate } = useAppStore();

  const load = () =>
    apiFetch<SuperOrgRow[]>("/api/v1/super/orgs")
      .then(setOrgs)
      .catch((e) => toast.error(e.message || "Failed to load organizations"))
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  async function toggleStatus(o: SuperOrgRow) {
    const next = o.status === "active" ? "suspended" : "active";
    setBusy(o.id);
    try {
      await apiFetch("/api/v1/super/orgs", { method: "PATCH", body: JSON.stringify({ id: o.id, status: next }) });
      toast.success(next === "suspended" ? `${o.name} suspended` : `${o.name} reactivated`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not update the organization");
    } finally {
      setBusy(null);
    }
  }

  async function removeOrg(o: SuperOrgRow) {
    if (!window.confirm(`Delete ${o.name}? This cannot be undone.`)) return;
    setBusy(o.id);
    try {
      await apiFetch("/api/v1/super/orgs", { method: "DELETE", body: JSON.stringify({ id: o.id }) });
      toast.success(`${o.name} deleted`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not delete the organization");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SuperPageHeader title="Organizations" subtitle="Select an organization to manage it — clients, integrations, admin users and import health in one place" icon={Building2} />
        <div className="mb-5 flex items-center gap-2">
          <Button
            variant="outline"
            className="mb-0"
            disabled={!orgs.length}
            onClick={() =>
              downloadCsv("organizations.csv", [
                ["Name", "Domain", "Plan", "Status", "Admins", "Users", "Jobs", "Open jobs", "Submissions", "Placements", "GM profit", "Created"],
                ...orgs.map((o) => [o.name, o.domain, o.plan, o.status, o.admins_active, o.users, o.jobs, o.open_jobs, o.submissions, o.placements, o.gm_profit, o.created_at ? format(new Date(o.created_at), "MMM d, yyyy") : ""]),
              ])
            }
          >
            <FileDown className="mr-2 h-4 w-4" />Export CSV
          </Button>
          <Button onClick={() => setAddOpen(true)} className="mb-0 bg-indigo-950 text-white hover:bg-indigo-900">
            <Plus className="mr-2 h-4 w-4" />New organization
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : (
        <div className="space-y-3">
          {orgs.map((o) => (
            <Card key={o.id} className={cn("border-slate-200/80", o.status === "suspended" && "opacity-70")}>
              <CardContent className="flex flex-wrap items-center gap-4 p-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-xs font-bold text-indigo-700">
                  {o.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-[200px] flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
                    {o.name}
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", PLAN_TONE[o.plan])}>{o.plan}</span>
                    {o.is_default && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">default</span>}
                    {o.status === "suspended" && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-red-600">suspended</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {o.domain} · {o.admins_active} active admin{o.admins_active === 1 ? "" : "s"} · {o.users} users · created {o.created_at ? format(new Date(o.created_at), "MMM d, yyyy") : "—"}
                    {o.live ? " · live demo workspace" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[13px] text-slate-600">
                  <span><UsersRound className="mr-1 inline h-3.5 w-3.5 text-slate-400" />{o.candidates} candidates</span>
                  <span><Briefcase className="mr-1 inline h-3.5 w-3.5 text-slate-400" />{o.jobs} jobs</span>
                  <span><Activity className="mr-1 inline h-3.5 w-3.5 text-slate-400" />{o.submissions} submissions</span>
                  <span className="font-semibold text-slate-900">{usd(o.gm_profit)} GM</span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={o.status === "suspended"}
                    onClick={() => navigate("super-org", { org_id: o.id })}
                    className="h-8 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                  >
                    Manage <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5">
                    <Switch
                      checked={o.status === "active"}
                      disabled={busy === o.id || o.is_default}
                      onCheckedChange={() => toggleStatus(o)}
                    />
                    <span className="text-[11px] font-semibold text-slate-500">{o.is_default ? "always on" : o.status === "active" ? "active" : "suspended"}</span>
                  </div>
                  {!o.is_default && (
                    <Button
                      size="icon"
                      variant="outline"
                      disabled={busy === o.id}
                      onClick={() => removeOrg(o)}
                      className="h-8 w-8 border-red-200 text-red-500 hover:bg-red-50 hover:text-red-600"
                      title={`Delete ${o.name}`}
                    >
                      {busy === o.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          {!orgs.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">No organizations yet — onboard the first one</p>
          )}
        </div>
      )}

      <AddOrgDialog open={addOpen} onOpenChange={setAddOpen} onSaved={load} />
    </div>
  );
}

/** v89 — onboarding dialog: name + domain + plan */
function AddOrgDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [plan, setPlan] = useState<string>("trial");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await apiFetch("/api/v1/super/orgs", { method: "POST", body: JSON.stringify({ name, domain, plan }) });
      toast.success(`${name.trim()} onboarded on the ${plan} plan`);
      onOpenChange(false);
      setName(""); setDomain(""); setPlan("trial");
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Could not create the organization");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New organization</DialogTitle>
          <DialogDescription>Onboard a new staffing agency onto the platform.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="org-name">Organization name</Label>
            <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bay Area Clinicians" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-domain">Domain <span className="font-normal text-slate-400">(optional)</span></Label>
            <Input id="org-domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="bayareaclinicians.com" />
          </div>
          <div className="space-y-2">
            <Label>Plan</Label>
            <Select value={plan} onValueChange={setPlan}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Choose a plan" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="trial">Trial — 14 days free</SelectItem>
                <SelectItem value="growth">Growth — full recruiting suite</SelectItem>
                
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !name.trim()} className="bg-indigo-950 text-white hover:bg-indigo-900">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Onboard organization
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 2a-bis. v108 — ORGANIZATION MANAGEMENT PAGE (the direct path)       */
/* ------------------------------------------------------------------ */
/* Super Admin → Organizations → select an organization → THIS page.
 * Four tabs (Overview · Clients & integrations · Admin users · Import
 * history & health) give the super admin everything the old
 * Open-console → Admin-Console → screen chain provided — WITHOUT the
 * redundant middle screens. Every tab reuses the existing components:
 * SuperClients (locked) / SuperAdmins (locked) / the shared notification
 * panel / the /super/orgs stats. NO duplicate pages, NO duplicate stores.
 * The full admin console (org mode) stays one click away. */

type SuperOrgTab = "overview" | "clients" | "admins" | "health" | "audit" | "announcements" | "crashes";

const ORG_TABS: { key: SuperOrgTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  // v168 — "notes and notices hta do, upar announcements dalo": the owner's
  // line to the org + the org's crash ledger, both right after Overview
  { key: "announcements", label: "Announcements" },
  { key: "crashes", label: "Crashes" },
  { key: "clients", label: "Clients & integrations" },
  { key: "admins", label: "Admin users" },
  { key: "health", label: "Import history & health" },
  { key: "audit", label: "Audit logs" },
];

/** v108 — edit an organization (name / domain / plan). */
function EditOrgDialog({ open, onOpenChange, org, onSaved }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  org: SuperOrgRow | null;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [plan, setPlan] = useState("trial");
  const [saving, setSaving] = useState(false);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && org) {
      setName(org.name);
      setDomain(org.domain);
      setPlan(org.plan);
    }
  }

  async function save() {
    if (!org) return;
    setSaving(true);
    try {
      await apiFetch("/api/v1/super/orgs", { method: "PATCH", body: JSON.stringify({ id: org.id, name, domain, plan }) });
      toast.success("Organization updated");
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Could not update the organization");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit organization</DialogTitle>
          <DialogDescription>
            Rename the organization or change its plan. Clients, integrations, mappings and import history are untouched — they belong to the organization itself, not its name.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="org-edit-name">Organization name</Label>
            <Input id="org-edit-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Staffing" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-edit-domain">Domain</Label>
            <Input id="org-edit-domain" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="acme.com" />
          </div>
          <div className="space-y-2">
            <Label>Plan</Label>
            <Select value={plan} onValueChange={setPlan}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="trial">Trial — evaluation workspace</SelectItem>
                <SelectItem value="growth">Growth — full recruiting suite</SelectItem>
                
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !name.trim()} className="bg-indigo-950 text-white hover:bg-indigo-900">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** v108 — "Import history & health" tab: per-client source health + the
 *  import-run history + the deduped notifications (the shared panel). */
function OrgImportHealthTab({ orgId }: { orgId: string }) {
  const [clients, setClients] = useState<SuperClientRow[] | null>(null);
  const [runs, setRuns] = useState<ImportRunRow[] | null>(null);

  useEffect(() => {
    let alive = true;
    apiFetch<SuperClientRow[]>("/api/v1/super/clients")
      .then((rows) => { if (alive) setClients(rows.filter((r) => r.org_id === orgId)); })
      .catch(() => { if (alive) setClients([]); });
    apiFetch<ImportRunRow[]>(`/api/v1/super/ingestion/import-history?org_id=${encodeURIComponent(orgId)}&limit=25`)
      .then((r) => { if (alive) setRuns(r || []); })
      .catch(() => { if (alive) setRuns([]); });
    return () => { alive = false; };
  }, [orgId]);

  // v111 — ONE "Email" health chip per client (the email source first, the
  // legacy thread/forward records read safely while they exist)
  const HEALTH_SOURCES: { key: string; label: string }[] = [
    { key: "api", label: "API" },
    { key: "webhook", label: "Webhook" },
    { key: "email", label: "Email" },
    { key: "file_feed", label: "File / Feed" },
  ];
  const chipOf = (state: FeedSourceState | undefined, enabled: boolean) => {
    if (state?.mapping_review) return { label: "Mapping review", cls: "border-violet-200 bg-violet-50 text-violet-700" };
    if (!enabled) return { label: "Not attached", cls: "border-slate-200 bg-slate-50 text-slate-400" };
    if (state?.last_error) return { label: "Needs attention", cls: "border-amber-200 bg-amber-50 text-amber-700" };
    if (state?.last_success) return { label: "Connected", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" };
    return { label: "Not configured", cls: "border-slate-200 bg-slate-50 text-slate-500" };
  };
  const RUN_TONE: Record<string, string> = {
    ok: "bg-emerald-100 text-emerald-700",
    partial: "bg-amber-100 text-amber-700",
    failed: "bg-red-100 text-red-600",
    empty: "bg-slate-100 text-slate-500",
  };

  if (!clients || !runs) return <Skeleton className="h-48" />;

  return (
    <div className="space-y-4">
      {/* per-client × per-source health grid */}
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">Source health</p>
            <p className="text-xs text-muted-foreground">Plain language only — what is connected, what needs attention, what is waiting on a mapping review</p>
          </div>
          <div className="divide-y divide-slate-100">
            {clients.map((row) => {
              const st = row.integrations.source_state || {};
              return (
                <div key={row.id} className="px-4 py-3">
                  <p className="mb-2 flex flex-wrap items-center gap-2 text-[13px] font-bold text-slate-900">
                    {row.display_name || row.client}
                    {!!(row.integrations.faults || []).length && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        <AlertTriangle className="h-3 w-3" /> {row.integrations.faults![0]}
                      </span>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {HEALTH_SOURCES.map((s) => {
                      // v111 — the email chip reads the ONE email surface:
                      // the Email Source state (configured/connected/held)
                      // falls back to the legacy thread/forward records
                      const legacyEmailOn = !!row.integrations.email_thread?.enabled || !!row.integrations.email_inbox?.enabled;
                      const enabled = s.key === "api" ? row.integrations.api.enabled
                        : s.key === "webhook" ? row.integrations.webhook.enabled
                        : s.key === "email" ? (!!row.email_automation?.configured || legacyEmailOn)
                        : !!row.integrations.file_feed?.enabled;
                      const emailAutoState = row.email_automation?.configured
                        ? s.key === "email"
                          ? {
                              mapping_review: (row.email_automation.held || 0) > 0,
                              last_error: row.email_automation.health === "failing" ? "Connection needs attention" : null,
                              last_success: row.email_automation.last_processed_at || null,
                            } as FeedSourceState | undefined
                          : undefined
                        : s.key === "email"
                          ? st["email_thread"] || st["email_inbox"]
                          : undefined;
                      const chip = chipOf(s.key === "email" ? emailAutoState : st[s.key], enabled);
                      const state = s.key === "email" ? emailAutoState : st[s.key];
                      return (
                        <span
                          key={s.key}
                          className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold", chip.cls)}
                          title={[
                            `${s.label}: ${chip.label}`,
                            state?.last_success ? `last import ${formatDistanceToNow(new Date(state.last_success), { addSuffix: true })}` : "no import yet",
                            state?.last_attempt ? `last attempt ${formatDistanceToNow(new Date(state.last_attempt), { addSuffix: true })}` : "",
                            state?.last_error ? `error: ${state.last_error}` : "",
                          ].filter(Boolean).join(" · ")}
                        >
                          <span className="font-semibold text-slate-500">{s.label}</span>
                          {chip.label}
                          {state?.last_success && (
                            <span className="font-normal text-slate-400">· {formatDistanceToNow(new Date(state.last_success), { addSuffix: true })}</span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {!clients.length && (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">No clients in this organization yet</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* the deduped notification center — the SAME shared panel */}
      <IngestionNotificationsPanel />

      {/* import-run history — newest first, accurate numbers + skip reasons */}
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">Import history — every run and its real result</p>
            <span className="text-[10px] text-muted-foreground">newest first · sandbox data lives in this browser profile</span>
          </div>
          <div className="divide-y divide-slate-100">
            {runs.map((r) => (
              <div key={r.id} className="px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase", RUN_TONE[r.outcome] || RUN_TONE.empty)}>
                    {r.outcome === "ok" ? "Imported" : r.outcome === "partial" ? "Partial" : r.outcome === "failed" ? "Failed" : "Nothing to import"}
                  </span>
                  <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-slate-800">
                    {r.client} — {r.source_label}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {r.added} new · {r.updated} updated · {r.unchanged} unchanged{r.invalid ? ` · ${r.invalid} skipped` : ""}{r.duplicates ? ` · ${r.duplicates} duplicate` : ""}
                  </p>
                  <span className="text-[10px] text-slate-400">{formatDistanceToNow(new Date(r.at), { addSuffix: true })}</span>
                </div>
                {(r.invalid_reasons || []).length > 0 && (
                  <p className="mt-1 text-[10px] text-red-500">Skipped: {r.invalid_reasons.join(" · ")}{(r.invalid_reasons_total || 0) > r.invalid_reasons.length ? ` (+${r.invalid_reasons_total - r.invalid_reasons.length} more)` : ""}</p>
                )}
              </div>
            ))}
            {!runs.length && (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">No imports yet in this organization</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/** v165 — an org's SECONDARY admins ("admin users aur secondary users
 *  dikhana"): members promoted to secondary admin from the Team page. */
function OrgSecondaryAdmins({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<SuperAdminRow[] | null>(null);
  useEffect(() => {
    setRows(null);
    apiFetch<SuperAdminRow[]>(`/api/v1/super/admins/secondary?org_id=${encodeURIComponent(orgId)}`)
      .then(setRows)
      .catch(() => setRows([]));
  }, [orgId]);

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-bold text-slate-900">Secondary admins — promoted members with admin reach</p>
          <span className="text-[10px] text-muted-foreground">promoted from the Team page (v157)</span>
        </div>
        <div className="divide-y divide-slate-100">
          {(rows || []).map((r) => (
            <div key={r.email} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[10px] font-bold text-emerald-700">
                {r.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-slate-800">{r.name}</p>
                <p className="text-[11px] text-muted-foreground">{r.email} · {r.role}</p>
              </div>
              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase", r.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>
                {r.is_active ? "active" : "inactive"}
              </span>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">secondary</span>
            </div>
          ))}
          {rows !== null && !rows.length && (
            <p className="py-8 text-center text-sm text-muted-foreground">No secondary admins in this organization yet</p>
          )}
          {rows === null && <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>}
        </div>
      </CardContent>
    </Card>
  );
}

/** v165 — the org's audit trail, right on its management page ("uske audit
 *  logs yaha pr dikhana"): the platform feed filtered to THIS organization. */
function OrgAuditTab({ orgName }: { orgName: string }) {
  const [rows, setRows] = useState<SuperAuditRow[] | null>(null);
  useEffect(() => {
    apiFetch<SuperAuditRow[]>("/api/v1/super/audit")
      .then((all) => setRows(all.filter((r) => r.org === orgName)))
      .catch(() => setRows([]));
  }, [orgName]);

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-bold text-slate-900">Audit logs — {orgName}</p>
          <span className="text-[10px] text-muted-foreground">append-only · who did what, and when</span>
        </div>
        <div className="divide-y divide-slate-100">
          {(rows || []).map((r) => (
            <div key={r.id} className="flex items-start gap-3 px-4 py-3">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-400" />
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
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{r.category}</span>
            </div>
          ))}
          {rows !== null && !rows.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">No audit entries for this organization yet</p>
          )}
          {rows === null && <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>}
        </div>
      </CardContent>
    </Card>
  );
}

/** v108 — THE organisation management page (target navigation:
 * Super Admin → Organizations → select → HERE). */
/** v168 — "organisation mese notes and notices hta do, upar announcements
 *  dalo": the ANNOUNCEMENTS tab — the owner talks to the org and every post
 *  lands on the org's own dashboard (Platform notices card). Append-only. */
function SuperOrgAnnouncements({ org }: { org: SuperOrgRow }) {
  const [rows, setRows] = useState<{ id: string; text: string; who: string; at: string }[]>([]);
  const [orgName, setOrgName] = useState("");
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    if (!org?.id) return;
    apiFetch<{ org_name: string; notes: { id: string; kind: string; text: string; who: string; at: string }[] }>(`/api/v1/super/orgs/notes?org_id=${encodeURIComponent(org.id)}`)
      .then((d) => {
        setOrgName(d.org_name);
        setRows((d.notes || []).filter((n) => n.kind === "announcement").map(({ id, text, who, at }) => ({ id, text, who, at })));
      })
      .catch((e) => toast.error(e.message || "Failed to load announcements"))
      .finally(() => setLoading(false));
  }, [org?.id]);
  useEffect(() => { load(); }, [load]);

  async function post() {
    setSaving(true);
    try {
      await apiFetch("/api/v1/super/orgs/notes", { method: "POST", body: JSON.stringify({ org_id: org.id, kind: "announcement", text }) });
      toast.success("Announcement posted — the org's dashboard will show it");
      setText("");
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not post");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="border-indigo-200 bg-indigo-50/40">
        <CardContent className="p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Megaphone className="h-4 w-4 text-indigo-600" />
            <p className="text-sm font-bold text-slate-900">Tell {orgName || "this organization"} something</p>
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">posts to their dashboard</span>
          </div>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Maintenance windows, renewals, new features, invoice reminders…"
            className="min-h-[80px] bg-white"
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Lock className="h-3 w-3" />Append-only — posts can't be edited or deleted
            </p>
            <Button size="sm" disabled={saving || text.trim().length < 3} onClick={post} className="bg-indigo-950 text-white hover:bg-indigo-900">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Megaphone className="mr-2 h-4 w-4" />}Post announcement
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">Sent to {orgName || "…"} · {rows.length}</p>
            <p className="text-xs text-muted-foreground">Newest first — these appear on the org's dashboard under "Platform notices"</p>
          </div>
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {rows.map((n) => (
                <div key={n.id} className="px-4 py-3">
                  <p className="text-[13px] text-slate-800">{n.text}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{n.who} · {n.at ? format(new Date(n.at), "MMM d, yyyy HH:mm") : "—"}</p>
                </div>
              ))}
              {!rows.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">Nothing sent yet — post the first announcement above</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** v168 — the org page's CRASHES tab: the append-only crash ledger for THIS
 *  organization — what broke, where it was caught, when. */
function SuperOrgCrashes({ org }: { org: SuperOrgRow }) {
  const [data, setData] = useState<{ org_name: string; crashes_30d: number; rows: { id: string; message: string; source: string; at: string }[] } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    if (!org?.id) return;
    apiFetch<{ org_name: string; crashes_30d: number; rows: { id: string; message: string; source: string; at: string }[] }>(`/api/v1/super/orgs/crashes?org_id=${encodeURIComponent(org.id)}`)
      .then(setData)
      .catch((e) => toast.error(e.message || "Failed to load crashes"))
      .finally(() => setLoading(false));
  }, [org?.id]);
  useEffect(() => { load(); }, [load]);

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-slate-900">Crash ledger — {data?.org_name || "…"}</p>
            <p className="text-xs text-muted-foreground">Append-only · {data ? `${data.crashes_30d} in the last 30 days` : "…"}</p>
          </div>
          <Badge className={cn(data?.crashes_30d ? "bg-amber-100 text-amber-700 hover:bg-amber-100" : "bg-emerald-100 text-emerald-700 hover:bg-emerald-100")}>
            {data?.crashes_30d ? `${data.crashes_30d} recent` : "all clear"}
          </Badge>
        </div>
        {loading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {(data?.rows || []).map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <p className="text-[13px] text-slate-800">{c.message}</p>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="border-slate-300 text-[10px] text-slate-500">{String(c.source || "").replace(/_/g, " ")}</Badge>
                  <span className="text-[11px] text-muted-foreground">{c.at ? format(new Date(c.at), "MMM d, yyyy HH:mm") : "—"}</span>
                </div>
              </div>
            ))}
            {!data?.rows.length && (
              <p className="py-10 text-center text-sm text-muted-foreground">No crashes recorded for this organization — clean run</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function SuperOrgManage() {
  const { params, navigate } = useAppStore();
  const openConsole = useOpenConsole();
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<SuperOrgTab>("overview");
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // v168 — "admin user ka email aur uska number chahiye": the owner's contact
  // sheet for this org, fetched with the org itself
  const [adminContacts, setAdminContacts] = useState<{ name: string; email: string; phone?: string; is_active: boolean }[]>([]);

  const load = useCallback(() =>
    apiFetch<SuperOrgRow[]>("/api/v1/super/orgs")
      .then(setOrgs)
      .catch((e) => toast.error(e.message || "Failed to load organizations"))
      .finally(() => setLoading(false)),
  []);

  useEffect(() => { load(); }, [load]);

  const orgId = params.org_id || orgs[0]?.id || "";
  const org = orgs.find((o) => o.id === orgId) || null;

  // v168 — the contact sheet rides the selected org
  useEffect(() => {
    if (!orgId) return;
    apiFetch<{ name: string; email: string; phone?: string; is_active: boolean }[]>(`/api/v1/super/admins?org_id=${encodeURIComponent(orgId)}`)
      .then((rows) => setAdminContacts(rows || []))
      .catch(() => setAdminContacts([]));
  }, [orgId]);

  async function toggleStatus(o: SuperOrgRow) {
    const next = o.status === "active" ? "suspended" : "active";
    setBusy(true);
    try {
      await apiFetch("/api/v1/super/orgs", { method: "PATCH", body: JSON.stringify({ id: o.id, status: next }) });
      toast.success(next === "suspended" ? `${o.name} suspended` : `${o.name} reactivated`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not update the organization");
    } finally {
      setBusy(false);
    }
  }

  async function removeOrg(o: SuperOrgRow) {
    if (!window.confirm(`Delete ${o.name}? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await apiFetch("/api/v1/super/orgs", { method: "DELETE", body: JSON.stringify({ id: o.id }) });
      toast.success(`${o.name} deleted`);
      navigate("super-orgs");
    } catch (e: any) {
      toast.error(e.message || "Could not delete the organization");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-96" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
      </div>
    );
  }

  return (
    <div>
      {/* header — back, org switcher, actions */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            className="h-9 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            onClick={() => navigate("super-orgs")}
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Organisations
          </Button>
          <Select value={orgId} onValueChange={(id) => navigate("super-org", { org_id: id })}>
            <SelectTrigger className="h-9 w-full text-sm sm:w-64"><SelectValue placeholder="Choose an organization" /></SelectTrigger>
            <SelectContent>
              {orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {org && (
            <span className="flex flex-wrap items-center gap-1.5">
              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", PLAN_TONE[org.plan])}>{org.plan}</span>
              {org.is_default && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">default</span>}
              {org.status === "suspended" && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-red-600">suspended</span>}
            </span>
          )}
        </div>
        {org && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" className="h-8" onClick={() => setEditOpen(true)}>
              <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
              disabled={org.status === "suspended"}
              onClick={() => openConsole({ id: org.id, name: org.name })}
            >
              Open admin console <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {/* tabs */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-2">
        {ORG_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
              tab === t.key ? "bg-indigo-950 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!org ? (
        <p className="py-10 text-center text-sm text-muted-foreground">This organization no longer exists — pick another from the switcher above.</p>
      ) : tab === "overview" ? (
        <div className="space-y-4">
          {/* v168 — the admin contact sheet: email + number for every admin */}
          <Card className="border-slate-200/80">
            <CardContent className="p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <UserCog className="h-4 w-4 text-slate-400" />
                <p className="text-sm font-bold text-slate-900">Admin contacts</p>
                <span className="text-[11px] text-muted-foreground">email + number for every admin here</span>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {adminContacts.map((a) => (
                  <div key={a.email} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2", !a.is_active && "opacity-60")}>
                    <div>
                      <p className="text-[13px] font-semibold text-slate-800">
                        {a.name}
                        {!a.is_active && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">deactivated</span>}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{a.email}</span>
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{a.phone || "—"}</span>
                      </p>
                    </div>
                  </div>
                ))}
                {!adminContacts.length && <p className="text-xs text-muted-foreground">No admins on record for this organization</p>}
              </div>
            </CardContent>
          </Card>

          {/* v165 — the owner's numbers for THIS organization */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Admins", value: `${org.admins_active}/${org.admins_total}`, sub: `${org.secondary_admins} secondary`, icon: UserCog },
              { label: "Users", value: org.users, sub: `${org.members_active} active seats`, icon: Users },
              { label: "Clients", value: org.clients, sub: `${org.connected_sources} with job feeds`, icon: Building2 },
              { label: "Gross revenue", value: usd(org.gm_profit), sub: "deal-sheet GM · weekly", icon: BadgeCheck },
              { label: "Groq · 30d", value: org.groq_calls_30d, sub: `${org.groq_calls_total} calls total`, icon: Sparkles },
              { label: "Crashes · 30d", value: org.crashes_30d, sub: org.crashes_30d > 0 ? "needs attention" : "all clear", icon: AlertTriangle },
            ].map((s2) => (
              <Card key={s2.label} className="border-slate-200/80">
                <CardContent className="p-4">
                  <s2.icon className="h-4 w-4 text-slate-400" />
                  <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{s2.value}</p>
                  <p className="text-xs font-semibold text-slate-600">{s2.label}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{s2.sub}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {/* Identity — the logo + website the admin fed in */}
            <Card className="border-slate-200/80">
              <CardContent className="p-4">
                <p className="text-sm font-bold text-slate-900">Organization</p>
                <div className="mt-3 flex items-center gap-3">
                  {org.logo ? (
                    <img src={org.logo} alt={`${org.name} logo`} className="h-12 w-12 rounded-lg border border-slate-200 bg-white object-cover" />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-sm font-bold text-indigo-700">
                      {org.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-slate-900">{org.name}</p>
                    <a href={org.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12px] font-medium text-indigo-600 hover:underline">
                      <Link2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">{(org.website || "").replace(/^https?:\/\//, "") || "—"}</span>
                    </a>
                  </div>
                </div>
                <dl className="mt-3 space-y-2 text-[13px]">
                  <div className="flex items-center justify-between gap-2"><dt className="text-slate-400">Domain</dt><dd className="font-medium text-slate-700">{org.domain || "—"}</dd></div>
                  <div className="flex items-center justify-between gap-2"><dt className="text-slate-400">Created</dt><dd className="font-medium text-slate-700">{org.created_at ? format(new Date(org.created_at), "MMM d, yyyy") : "—"} by {org.created_by || "—"}</dd></div>
                  <div className="flex items-center justify-between gap-2"><dt className="text-slate-400">Status</dt><dd className="font-medium capitalize text-slate-700">{org.status}{org.is_default ? " (always on)" : ""}</dd></div>
                  <div className="flex items-center justify-between gap-2"><dt className="text-slate-400">Pipeline</dt><dd className="font-medium text-slate-700">{org.candidates} candidates · {org.jobs} jobs · {org.submissions} submissions · {org.placements} placed</dd></div>
                </dl>
              </CardContent>
            </Card>

            {/* Subscription — plan, window end, next billing */}
            <Card className="border-slate-200/80">
              <CardContent className="p-4">
                <p className="text-sm font-bold text-slate-900">Subscription & billing</p>
                <dl className="mt-3 space-y-2 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Plan</dt>
                    <dd className="flex items-center gap-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", PLAN_TONE[org.plan])}>{org.plan}</span>
                      <span className="text-[12px] font-medium capitalize text-slate-600">{org.billing_cycle}</span>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Subscription ends</dt>
                    <dd className="font-medium text-slate-700">
                      {format(new Date(org.subscription_ends_at), "MMM d, yyyy")}
                      <span className={cn("ml-1.5 text-[11px]", (Date.parse(org.subscription_ends_at) - Date.now()) / 86400e3 < 7 ? "font-semibold text-amber-600" : "text-slate-400")}>
                        (in {Math.max(0, Math.round((Date.parse(org.subscription_ends_at) - Date.now()) / 86400e3))} days)
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Next billing</dt>
                    <dd className="font-medium text-slate-700">
                      {org.next_billing_at ? format(new Date(org.next_billing_at), "MMM d, yyyy") : <span className="text-[12px] text-slate-400">Trial — no billing yet</span>}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Card on file</dt>
                    <dd className="font-medium text-slate-700">{org.payment_label || <span className="text-[12px] text-slate-400">No card on file</span>}</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            {/* Security & health */}
            <Card className="border-slate-200/80">
              <CardContent className="p-4">
                <p className="text-sm font-bold text-slate-900">Security & health</p>
                <dl className="mt-3 space-y-2 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="flex items-center gap-1.5 text-slate-400"><KeyRound className="h-3.5 w-3.5" />Last password change</dt>
                    <dd>
                      {org.last_password_change ? (
                        <span className={cn("font-medium", (Date.now() - Date.parse(org.last_password_change)) / 86400e3 > 60 ? "text-amber-600" : "text-slate-700")}>
                          {formatDistanceToNow(new Date(org.last_password_change), { addSuffix: true })}
                        </span>
                      ) : <span className="text-[12px] text-slate-400">—</span>}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="flex items-center gap-1.5 text-slate-400"><AlertTriangle className="h-3.5 w-3.5" />Crashes · 30 days</dt>
                    <dd className={cn("font-medium", org.crashes_30d > 0 ? "text-amber-600" : "text-slate-700")}>{org.crashes_30d}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="flex items-center gap-1.5 text-slate-400"><Sparkles className="h-3.5 w-3.5" />Groq last used</dt>
                    <dd className="font-medium text-slate-700">{org.groq_last_used_at ? formatDistanceToNow(new Date(org.groq_last_used_at), { addSuffix: true }) : "—"}</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            <Card className="border-slate-200/80">
              <CardContent className="p-4">
                <p className="text-sm font-bold text-slate-900">Manage this organization</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setTab("clients")}>Clients & integrations</Button>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setTab("admins")}>Admin users</Button>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setTab("health")}>Import health</Button>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setTab("audit")}>Audit logs</Button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  {!org.is_default && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5">
                      <Switch checked={org.status === "active"} disabled={busy} onCheckedChange={() => toggleStatus(org)} />
                      <span className="text-[11px] font-semibold text-slate-500">{org.status === "active" ? "active — suspend" : "suspended — reactivate"}</span>
                    </div>
                  )}
                  {!org.is_default && (
                    <Button size="sm" variant="outline" className="h-8 border-red-200 text-red-500 hover:bg-red-50 hover:text-red-600" disabled={busy} onClick={() => removeOrg(org)}>
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
                    </Button>
                  )}
                  {org.is_default && (
                    <p className="text-[11px] text-slate-400">The default demo organization stays active and cannot be deleted.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : tab === "clients" ? (
        <SuperClients lockedOrgId={org.id} />
      ) : tab === "admins" ? (
        <div className="space-y-4">
          <SuperAdmins lockedOrgId={org.id} />
          {/* v165 — "admin users aur secondary users dikhana" */}
          <OrgSecondaryAdmins orgId={org.id} />
        </div>
      ) : tab === "announcements" ? (
        <SuperOrgAnnouncements org={org} />
      ) : tab === "crashes" ? (
        <SuperOrgCrashes org={org} />
      ) : tab === "audit" ? (
        <OrgAuditTab orgName={org.name} />
      ) : (
        <OrgImportHealthTab orgId={org.id} />
      )}

      <EditOrgDialog open={editOpen} onOpenChange={setEditOpen} org={org} onSaved={load} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2b. v94 — CLIENTS (API / WEBHOOK INTEGRATIONS)                      */
/* ------------------------------------------------------------------ */
/* The SUPER ADMIN opens any client and configures its connections — API
 * key, webhook URL + secret, GSA rate sync, job-board sync. The org ADMIN
 * only SEES "connected" badges (read-only) on their own Clients page; the
 * edit controls live HERE and nowhere else. */

interface ApiSandboxConfig {
  source_name: string;
  provider: string;
  base_url: string;
  endpoint_path: string;
  auth_type: string;
  credential_masked: string;
  sample_json: string;
  external_id_field: string;
  pagination: "none" | "page" | "cursor";
  page_size: number;
  scenario: string;
}

interface EmailSandboxConfig {
  source_name: string;
  sender_allowlist: string;
  forward_address: string;
  sample_subject: string;
  sample_body: string;
  process_attachments: boolean;
  external_id_field: string;
}

interface FeedSourceState {
  last_test?: { at: string; ok: boolean; scenario: string; message: string } | null;
  last_attempt?: string | null;
  last_success?: string | null;
  last_error?: string | null;
  added?: number;
  updated?: number;
  mapping_review?: boolean;
}

interface ClientIntegrations {
  api: { enabled: boolean; key: string };
  webhook: { enabled: boolean; url: string; secret: string };
  gsa_sync: { enabled: boolean };
  job_board: { enabled: boolean };
  // v97 — email pusher thread + sync health
  email_thread: { enabled: boolean; address: string };
  // v104 — File/Feed + WhatsApp placeholder + sandbox configs + source state
  email_inbox?: { enabled: boolean; address: string };
  file_feed?: { enabled: boolean };
  whatsapp?: { enabled: boolean };
  api_sandbox?: ApiSandboxConfig;
  email_sandbox?: EmailSandboxConfig;
  source_state?: Record<string, FeedSourceState>;
  last_sync_at?: string | null;
  sync_error?: string | null;
  faults?: string[];
}

/** v104 — the API simulation scenarios (sandbox only — no real calls). */
const API_SCENARIOS = [
  { id: "success", label: "Successful response" },
  { id: "auth_failure", label: "Authentication failure" },
  { id: "timeout", label: "Timeout" },
  { id: "server_error", label: "Server error" },
  { id: "empty_response", label: "Empty response" },
  { id: "invalid_json", label: "Invalid JSON" },
  { id: "missing_fields", label: "Missing required fields" },
];

/** v104 — the email simulations (sandbox only — no real mail). */
const EMAIL_SCENARIOS = [
  { id: "valid_with_attachment", label: "Email with job sheet attached" },
  { id: "body_only", label: "Job details in the email body" },
  { id: "duplicate", label: "Duplicate email (idempotency)" },
  { id: "unsupported_attachment", label: "Unsupported attachment" },
  { id: "malformed_attachment", label: "Malformed attachment" },
  { id: "missing_external_id", label: "Rows missing the Job ID" },
];

interface SandboxNotificationItem {
  id: string;
  client: string;
  source: string;
  source_label: string;
  issue_type: string;
  severity: "info" | "warning" | "error";
  title: string;
  message: string;
  created_at: string;
  resolved: boolean;
  resolved_at: string | null;
  email_delivery: string;
  email_to: string | null;
}

interface SuperClientRow {
  id: string;
  org_id: string;
  org_name: string;
  org_plan: string;
  client: string;
  // v97 — official name + job-list alias
  display_name?: string;
  job_list_name?: string;
  client_id: string | null;
  jobs: number;
  open_jobs: number;
  integrations: ClientIntegrations;
  // v110/v111 — the email automation source status (state only, no addresses)
  email_automation?: { configured: boolean; connected: boolean; enabled: boolean; method: string | null; health: string; pending: number; held: number; senders?: string[]; provider?: string | null; last_received_at?: string | null; last_processed_at?: string | null; last_failure?: string | null };
  // v95 — production record fields
  status?: "active" | "paused" | "archived";
  contacts_count?: number;
  industry?: string;
  location?: string;
  website?: string;
  // v147 — the record's MSP fee % (the shared client dialog edits it)
  msp_fee_pct?: number | null;
  notes?: string;
  contacts?: { id: string; name: string; role: string; email: string; phone: string }[];
}

const randClientToken = (prefix: string, len: number) =>
  `${prefix}_${Array.from({ length: len }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("")}`;

function IntegrationChip({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
        on ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-400"
      )}
    >
      <span className={cn("inline-block h-1.5 w-1.5 rounded-full", on ? "bg-emerald-500" : "bg-slate-300")} />
      {label}
    </span>
  );
}

/* v108 — SANDBOX NOTIFICATION CENTER as a REUSABLE panel: the ONE deduped
 * alert list (mapping reviews, format changes, failed imports, source tests)
 * rendered on the platform Clients page AND on the org management page's
 * "Import history & health" tab. Same store, same component — no duplicates. */
function IngestionNotificationsPanel({ className }: { className?: string }) {
  const [notifications, setNotifications] = useState<SandboxNotificationItem[]>([]);
  const [notesOpen, setNotesOpen] = useState(false);

  const loadNotifications = useCallback(() =>
    apiFetch<{ items: SandboxNotificationItem[]; unread: number; delivery_mode: string }>("/api/v1/super/ingestion/notifications")
      .then((r) => setNotifications(r.items || []))
      .catch(() => {}),
  []);

  useEffect(() => {
    loadNotifications();
    // v108 — source tests / simulations (any SuperClients instance) ping the
    // shared panel so it re-fetches without prop drilling
    const onPing = () => loadNotifications();
    if (typeof window !== "undefined") window.addEventListener("arym-ingestion-refresh", onPing);
    return () => {
      if (typeof window !== "undefined") window.removeEventListener("arym-ingestion-refresh", onPing);
    };
  }, [loadNotifications]);

  async function resolveNotification(id: string) {
    try {
      await apiFetch("/api/v1/super/ingestion/notifications/resolve", { method: "POST", body: JSON.stringify({ id }) });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, resolved: true, resolved_at: new Date().toISOString() } : n)));
      toast.success("Marked resolved");
    } catch (e: any) {
      toast.error(e.message || "Could not resolve");
    }
  }

  return (
    <Card className={cn("border-indigo-200/80 bg-gradient-to-r from-indigo-50/60 to-transparent p-0 shadow-sm", className)}>
      <button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setNotesOpen((o) => !o)}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
          <Bell className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-slate-900">
            Ingestion notifications
            {notifications.some((n) => !n.resolved) && (
              <span className="ml-2 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{notifications.filter((n) => !n.resolved).length} open</span>
            )}
          </span>
          <span className="block text-xs text-muted-foreground">
            Mapping reviews · format changes · failed imports · source tests — deduped, resolvable, mock email delivery (no real email is sent)
          </span>
        </span>
        <Inbox className={cn("h-4 w-4 text-slate-400 transition-transform", notesOpen && "rotate-180")} />
      </button>
      {notesOpen && (
        <div className="max-h-72 space-y-1.5 overflow-y-auto border-t border-indigo-100 p-3">
          {!notifications.length && (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-muted-foreground">
              No ingestion notifications yet — they appear when a mapping needs review, an import fails or a source test fails.
            </p>
          )}
          {notifications.map((n) => (
            <div key={n.id} className={cn("rounded-lg border px-3 py-2", n.resolved ? "border-slate-100 bg-slate-50/60 opacity-70" : n.severity === "error" ? "border-red-200 bg-red-50/60" : n.severity === "warning" ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/60")}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase",
                  n.severity === "error" ? "bg-red-100 text-red-600" : n.severity === "warning" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700")}>
                  {n.issue_type.replace(/_/g, " ")}
                </span>
                <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-slate-800">{n.title}</p>
                <span className="text-[10px] text-slate-400">{format(new Date(n.created_at), "MMM d, h:mm a")}</span>
                {!n.resolved && (
                  <Button size="sm" variant="outline" className="h-6 text-[10px]" onClick={() => resolveNotification(n.id)}>Resolve</Button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">{n.message}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[10px] text-slate-400">
                <span>{n.client} · {n.source_label}</span>
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3 w-3" />
                  {n.email_delivery === "mock_delivered" ? `Mock email delivered → ${n.email_to} (sandbox — no real email sent)` : n.email_delivery === "mock_queued" ? "Mock email queued (sandbox)" : "Email delivery disabled"}
                </span>
                {n.resolved && <span className="font-semibold text-emerald-600">Resolved</span>}
              </p>
            </div>
          ))}
          {notifications.length > 0 && (
            <p className="pt-1 text-[10px] text-slate-400">Sandbox note: notifications persist in this browser profile only. Real email delivery plugs into the same adapter in production.</p>
          )}
        </div>
      )}
    </Card>
  );
}

/* v108 — the PLATFORM Clients page, now REUSABLE per organization:
 * `lockedOrgId` pins the list to ONE organization (the org management page's
 * "Clients & integrations" tab renders this same component). One component,
 * one data store — no duplicate client-integration UI anywhere. */
export function SuperClients({ lockedOrgId }: { lockedOrgId?: string } = {}) {
  const [rows, setRows] = useState<SuperClientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [orgFilter, setOrgFilter] = useState(lockedOrgId || "all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused" | "archived">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClientIntegrations | null>(null);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  // v95 — platform add/edit client (details; integrations stay separate)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [editTarget, setEditTarget] = useState<SuperClientRow | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  // v104 — per-source test/simulation state (v108 — the notifications panel
  // moved INTO IngestionNotificationsPanel, shared with the org page)
  const [testing, setTesting] = useState<string | null>(null); // `${row.id}|${source}`
  const [testResult, setTestResult] = useState<{ key: string; ok: boolean; message: string; detail: string } | null>(null);
  const [emailScenario, setEmailScenario] = useState<string>("");
  // v110 — the EMAIL AUTOMATION console (opened for one client of one org)
  const [emailAutoFor, setEmailAutoFor] = useState<{ client: string; clientLabel: string; orgId: string } | null>(null);

  const load = useCallback(() =>
    apiFetch<SuperClientRow[]>("/api/v1/super/clients")
      .then(setRows)
      .catch((e: any) => toast.error(e.message || "Failed to load clients"))
      .finally(() => setLoading(false)),
  []);

  useEffect(() => { load(); }, [load]);

  /** v108 — tests/simulations may create notifications; the shared panel
   *  listens for this event and refreshes itself. */
  const pingIngestionPanel = useCallback(() => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("arym-ingestion-refresh"));
  }, []);

  const orgs = Array.from(new Set(rows.map((r) => r.org_name)));
  const orgOptions = Array.from(new Map(rows.map((r) => [r.org_id, { id: r.org_id, name: r.org_name }])).values());
  const statusOf = (r: SuperClientRow) => r.status || "active";
  const filtered = rows.filter((r) => {
    // v108 — locked to one organization (org management page) wins over the filter
    if (lockedOrgId && r.org_id !== lockedOrgId) return false;
    if (!lockedOrgId && orgFilter !== "all" && r.org_name !== orgFilter) return false;
    if (statusFilter !== "all" && statusOf(r) !== statusFilter) return false;
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return `${r.client} ${r.org_name} ${r.client_id || ""}`.toLowerCase().includes(needle);
  });
  const apiOn = rows.filter((r) => r.integrations.api.enabled).length;
  const whOn = rows.filter((r) => r.integrations.webhook.enabled).length;
  const countOf = (s: string) => rows.filter((r) => statusOf(r) === s).length;

  function toggleExpand(row: SuperClientRow) {
    if (expandedId === row.id) {
      setExpandedId(null);
      setDraft(null);
      return;
    }
    setExpandedId(row.id);
    setShowKey(false);
    setShowSecret(false);
    setTestResult(null);
    // v97 — make sure the draft always carries the email-thread section
    // v104 — seed every sandbox section so the edit form is total
    const d = JSON.parse(JSON.stringify(row.integrations)) as ClientIntegrations;
    if (!d.email_thread) d.email_thread = { enabled: false, address: "" };
    if (!d.api_sandbox) d.api_sandbox = { source_name: `${row.display_name || row.client} — job orders API`, provider: "generic_rest", base_url: "", endpoint_path: "", auth_type: "api_key", credential_masked: "sk_test_••••demo", sample_json: "", external_id_field: "id", pagination: "none", page_size: 25, scenario: "success" };
    if (!d.email_sandbox) d.email_sandbox = { source_name: `${row.display_name || row.client} — job-order emails`, sender_allowlist: "", forward_address: "", sample_subject: "", sample_body: "", process_attachments: true, external_id_field: "Job ID" };
    if (!d.source_state) d.source_state = {};
    setDraft(d);
  }

  async function save(row: SuperClientRow) {
    if (!draft) return;
    if (draft.webhook.enabled && !draft.webhook.url.trim()) {
      toast.error("Webhook URL is required to enable the webhook");
      return;
    }
    if (draft.email_thread?.enabled && !draft.email_thread.address.trim()) {
      toast.error("Email thread address is required to enable the email pusher");
      return;
    }
    setSaving(true);
    try {
      const d = await apiFetch<{ success: boolean; integrations: ClientIntegrations }>("/api/v1/super/clients", {
        method: "PATCH",
        body: JSON.stringify({ id: row.id, integrations: draft }),
      });
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, integrations: d.integrations } : r)));
      toast.success(`${row.client} integrations saved`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not save the integrations");
    } finally {
      setSaving(false);
    }
  }

  /** v108 — TEST CONNECTION in sandbox simulation mode. The scenario comes
   *  from the draft's api_sandbox.scenario — a passed mock test NEVER claims
   *  a real provider was contacted. */
  async function testSource(row: SuperClientRow, source: string, scenario?: string) {
    const key = `${row.id}|${source}`;
    setTesting(key);
    setTestResult(null);
    try {
      const r = await apiFetch<{ ok: boolean; message: string; detail: string; sandbox: boolean }>("/api/v1/admin/clients/sources/test", {
        method: "POST",
        body: JSON.stringify({ client: row.job_list_name || row.client, source, scenario: scenario || draft?.api_sandbox?.scenario || "success" }),
      });
      setTestResult({ key, ok: r.ok, message: r.message, detail: r.detail });
      if (r.ok) toast.success(`Test passed — ${r.message}`);
      else toast.error(`Test failed — ${r.message}`);
      pingIngestionPanel();
      load();
    } catch (e: any) {
      toast.error(e.message || "Test failed");
    } finally {
      setTesting(null);
    }
  }

  /** v104 — TEST IMPORT: run the mock provider payload through the SHARED
   *  pipeline (extract → normalize → match → create/update). */
  async function testImport(row: SuperClientRow, source: string) {
    const key = `${row.id}|${source}`;
    setTesting(key);
    setTestResult(null);
    try {
      const r = await apiFetch<{ message: string; added: number; updated: number; unchanged: number; invalid: number; sandbox: boolean; provider: string }>("/api/v1/admin/clients/sources/test-import", {
        method: "POST",
        body: JSON.stringify({ client: row.job_list_name || row.client, source }),
      });
      setTestResult({ key, ok: true, message: `${r.added} new · ${r.updated} updated · ${r.unchanged} unchanged`, detail: r.message });
      toast.success(`Test import — ${r.added} new · ${r.updated} updated (sandbox)`);
      pingIngestionPanel();
      load();
    } catch (e: any) {
      toast.error(e.message || "Test import failed");
    } finally {
      setTesting(null);
    }
  }

  /** v104 — simulate an incoming email (6 sandbox scenarios). */
  async function simulateEmail(row: SuperClientRow, source: string, scenario: string) {
    const key = `${row.id}|${source}`;
    setTesting(key);
    setTestResult(null);
    try {
      const r = await apiFetch<{ message: string; sandbox: boolean; applied?: boolean; duplicate?: boolean; added?: number }>("/api/v1/admin/clients/sources/email-simulate", {
        method: "POST",
        body: JSON.stringify({ client: row.job_list_name || row.client, source, scenario }),
      });
      setTestResult({ key, ok: r.applied !== false, message: r.duplicate ? "Duplicate — skipped" : r.applied ? "Applied" : "Logged", detail: r.message });
      if (r.applied === false) toast.warning(r.message.slice(0, 140));
      else toast.success(r.message.slice(0, 140));
      pingIngestionPanel();
      load();
    } catch (e: any) {
      toast.error(e.message || "Simulation failed");
    } finally {
      setTesting(null);
    }
  }

  function openCreate() {
    setDialogMode("create");
    setEditTarget(null);
    setDialogOpen(true);
  }
  function openEdit(row: SuperClientRow) {
    setDialogMode("edit");
    setEditTarget(row);
    setDialogOpen(true);
  }

  /** v95 — add (POST) or edit details (PUT) — the dialog stays open on error. */
  async function handleFormSubmit(values: ClientFormValues) {
    setFormBusy(true);
    try {
      if (dialogMode === "create") {
        await apiFetch("/api/v1/super/clients", { method: "POST", body: JSON.stringify(values) });
        toast.success(`${values.name} added to the platform`);
        setDialogOpen(false);
        load();
      } else if (editTarget) {
        const rec = await apiFetch<{ name?: string }>("/api/v1/super/clients", {
          method: "PUT",
          body: JSON.stringify({ id: editTarget.id, ...values }),
        });
        toast.success("Client details updated");
        setDialogOpen(false);
        load();
      }
    } catch (e: any) {
      toast.error(e.message || "Could not save the client");
    } finally {
      setFormBusy(false);
    }
  }

  function copyText(text: string, what: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast.success(`${what} copied`),
      () => toast.error("Copy failed"),
    );
  }

  const STATUS_CHIP: Record<string, string> = {
    active: "bg-emerald-50 text-emerald-700",
    paused: "bg-amber-50 text-amber-700",
    archived: "bg-slate-100 text-slate-500",
  };
  const FILTERS: { key: "all" | "active" | "paused" | "archived"; label: string }[] = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "paused", label: "Paused" },
    { key: "archived", label: "Archived" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SuperPageHeader
          title="Clients"
          subtitle="Every client across your organizations — add clients, manage details and control the API / webhook / sync connections"
          icon={Building2}
        />
        <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{rows.length} clients</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700">API · {apiOn} connected</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700">Webhook · {whOn} connected</span>
          <Button size="sm" className="bg-indigo-950 text-white hover:bg-indigo-900" onClick={openCreate}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add client
          </Button>
        </div>
      </div>

      <Card className="mb-4 border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search client, organization or client ID…"
              className="h-9 border-slate-200 pl-9"
            />
          </div>
          {!lockedOrgId && (
            <Select value={orgFilter} onValueChange={setOrgFilter}>
              <SelectTrigger className="h-9 w-full text-xs sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All organizations</SelectItem>
                {orgs.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
        {/* v95 — status filter */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setStatusFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                statusFilter === f.key
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
              )}
            >
              {f.label}
              <span className={cn("ml-1.5 font-bold", statusFilter === f.key ? "text-indigo-100" : "text-slate-400")}>
                {f.key === "all" ? rows.length : countOf(f.key)}
              </span>
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : (
        <div className="space-y-3">
          {/* ================= v108 — SHARED SANDBOX NOTIFICATION CENTER =====
              Deduped alerts for mapping reviews, format changes, failed
              imports and source tests. In-app + a MOCK email state — real
              delivery is an adapter swap in production. The SAME panel is
              rendered on the org management page's health tab. */}
          <IngestionNotificationsPanel />

          {filtered.map((row) => {
            const isExp = expandedId === row.id;
            return (
              <Card key={row.id} className={cn("border-slate-200/80 transition-colors", isExp && "border-indigo-200")}>
                <button
                  className="flex w-full flex-wrap items-center gap-4 p-4 text-left hover:bg-slate-50/60"
                  onClick={() => toggleExpand(row)}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[11px] font-bold text-indigo-700">
                    {row.client.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
                      {row.display_name || row.client}
                      <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide", PLAN_TONE[(row.org_plan as SuperPlan) || "growth"])}>{row.org_plan}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide", STATUS_CHIP[statusOf(row)])}>{statusOf(row)}</span>
                    </p>
                    {/* v97 — connection-style tile: org + last sync + contacts (no job counts, no ID) */}
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span>{row.org_name}</span>
                      <span className="text-slate-300">·</span>
                      <span>
                        {row.integrations?.last_sync_at
                          ? `Last sync ${formatDistanceToNow(new Date(row.integrations.last_sync_at), { addSuffix: true })}`
                          : "Never synced"}
                      </span>
                      {(row.contacts_count || 0) > 0 && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span>{row.contacts_count} contact{row.contacts_count === 1 ? "" : "s"}</span>
                        </>
                      )}
                      {(row.integrations?.faults || []).length > 0 && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                            <AlertTriangle className="h-3 w-3" /> {row.integrations!.faults![0]}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* v97 — API · Webhook · Email · File/Feed chips
                        v111 — the Email chip is the ONE email surface (the
                        Email Source first, the legacy record read safely) */}
                    <IntegrationChip on={row.integrations.api.enabled} label="API" />
                    <IntegrationChip on={row.integrations.webhook.enabled} label="Webhook" />
                    <IntegrationChip
                      on={!!row.email_automation?.configured || !!row.integrations.email_thread?.enabled || !!row.integrations.email_inbox?.enabled}
                      label="Email"
                    />
                    <IntegrationChip on={!!row.integrations.file_feed?.enabled} label="File/Feed" />
                    {row.integrations.source_state && Object.values(row.integrations.source_state).some((s) => s.mapping_review) && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700" title="A source's structure changed — approve the updated mapping">
                        <AlertTriangle className="h-3 w-3" /> Mapping review
                      </span>
                    )}
                  </div>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", isExp && "rotate-180")} />
                </button>

                {isExp && draft && (
                  <div className="border-t border-slate-100 p-4">
                    {/* v97 — client details (job-list name / website / contacts) */}
                    <div className="mb-4 rounded-xl border border-slate-200 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900">Client details</p>
                        <Button size="sm" variant="outline" className="h-8" onClick={() => openEdit(row)}>
                          <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit details
                        </Button>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">In job list as</p>
                          <p className="font-medium text-slate-700">{row.job_list_name || row.client}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Website</p>
                          <p className="truncate font-medium text-slate-700">{row.website || "—"}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Last sync</p>
                          <p className="font-medium text-slate-700">
                            {row.integrations?.last_sync_at ? formatDistanceToNow(new Date(row.integrations.last_sync_at), { addSuffix: true }) : "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Contacts</p>
                          <p className="font-medium text-slate-700">{row.contacts_count ? `${row.contacts_count} on file` : "—"}</p>
                        </div>
                      </div>
                      {!!(row.contacts || []).length && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {row.contacts!.map((ct) => (
                            <span key={ct.id} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600" title={[ct.role, ct.email, ct.phone].filter(Boolean).join(" · ")}>
                              {ct.name || ct.email}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {/* ============ v104 — API SOURCE (SANDBOX SIMULATION) ============
                          The technical configuration lives HERE and nowhere else.
                          The Agency Admin only sees a green "API attached" chip. */}
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 lg:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <FlaskConical className="h-4 w-4 text-indigo-600" /> API source — sandbox simulation
                            <span className="rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-700">Sandbox Simulation</span>
                            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">Mock Connection</span>
                            <span className="hidden rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500 sm:inline">Not Connected to Live Provider</span>
                          </p>
                          <Switch
                            checked={draft.api.enabled}
                            onCheckedChange={(v) => setDraft({ ...draft, api: { ...draft.api, enabled: v } })}
                          />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Configure the client&apos;s job-orders API, then verify it with mock scenarios. A passed test proves the PIPELINE works — it never proves a real provider was contacted. The Agency Admin only sees &ldquo;API connected&rdquo;.
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label className="text-xs">Source name</Label>
                            <Input
                              value={draft.api_sandbox?.source_name || ""}
                              onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, source_name: e.target.value } })}
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Base URL</Label>
                              <Input
                                value={draft.api_sandbox?.base_url || ""}
                                onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, base_url: e.target.value } })}
                                placeholder="https://api.client.com"
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Endpoint path</Label>
                              <Input
                                value={draft.api_sandbox?.endpoint_path || ""}
                                onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, endpoint_path: e.target.value } })}
                                placeholder="/v2/job-orders"
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Auth type</Label>
                              <Select value={draft.api_sandbox?.auth_type || "api_key"} onValueChange={(v) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, auth_type: v } })}>
                                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="api_key">API key</SelectItem>
                                  <SelectItem value="bearer">Bearer token</SelectItem>
                                  <SelectItem value="oauth2">OAuth2</SelectItem>
                                  <SelectItem value="basic">Basic auth</SelectItem>
                                  <SelectItem value="none">None</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Placeholder credentials</Label>
                              <Input
                                value={draft.api_sandbox?.credential_masked || ""}
                                onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, credential_masked: e.target.value } })}
                                placeholder="sk_test_••••1234"
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">External Job ID field</Label>
                              <Input
                                value={draft.api_sandbox?.external_id_field || ""}
                                onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, external_id_field: e.target.value } })}
                                placeholder="positionId"
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Pagination</Label>
                              <Select value={draft.api_sandbox?.pagination || "none"} onValueChange={(v) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, pagination: v as any } })}>
                                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">None</SelectItem>
                                  <SelectItem value="page">Page / limit</SelectItem>
                                  <SelectItem value="cursor">Cursor</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs">Sample JSON response (what the sandbox returns)</Label>
                            <textarea
                              value={draft.api_sandbox?.sample_json || ""}
                              onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, sample_json: e.target.value } })}
                              placeholder='{ "jobs": [ { "id": "12345", "title": "RN ICU", … } ] }'
                              className="h-16 w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 outline-none focus:border-indigo-300"
                            />
                            <p className="text-[10px] text-slate-400">Leave empty to use the built-in provider template payload (Aya / HWL / Medefis / Generic REST).</p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2">
                          <Label className="text-xs font-semibold">Test scenario</Label>
                          <Select value={draft.api_sandbox?.scenario || "success"} onValueChange={(v) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, scenario: v } })}>
                            <SelectTrigger className="h-8 w-52 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {API_SCENARIOS.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <Button size="sm" variant="outline" className="h-8" disabled={testing === `${row.id}|api`} onClick={() => testSource(row, "api")}>
                            {testing === `${row.id}|api` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <Zap className="mr-1.5 h-3 w-3" />}Test connection
                          </Button>
                          <Button size="sm" variant="outline" className="h-8" disabled={testing === `${row.id}|api`} onClick={() => testImport(row, "api")}>
                            {testing === `${row.id}|api` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <FlaskConical className="mr-1.5 h-3 w-3" />}Test import
                          </Button>
                          {(row.integrations.source_state?.api?.last_test) && (
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", row.integrations.source_state.api.last_test.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-600")}>
                              {row.integrations.source_state.api.last_test.ok ? "Test Passed" : "Test Failed"} · {formatDistanceToNow(new Date(row.integrations.source_state.api.last_test.at), { addSuffix: true })}
                            </span>
                          )}
                        </div>
                        {testResult?.key === `${row.id}|api` && (
                          <div className={cn("mt-2 rounded-lg border px-3 py-2 text-[11px]", testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700")}>
                            <b>{testResult.message}</b> — {testResult.detail}
                          </div>
                        )}
                        {row.integrations.source_state?.api?.last_attempt && (
                          <p className="mt-1.5 text-[10px] text-slate-400">
                            Last import attempt {formatDistanceToNow(new Date(row.integrations.source_state.api.last_attempt), { addSuffix: true })}
                            {row.integrations.source_state.api.last_success ? ` · last successful import ${formatDistanceToNow(new Date(row.integrations.source_state.api.last_success), { addSuffix: true })}` : ""}
                            {row.integrations.source_state.api.added ? ` · ${row.integrations.source_state.api.added} jobs added / ${row.integrations.source_state.api.updated} updated lifetime` : ""}
                          </p>
                        )}
                      </div>

                      {/* Webhook — the push side of the API source */}
                      <div className="rounded-xl border border-slate-200 p-4">
                        <div className="flex items-center justify-between">
                          <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <Webhook className="h-4 w-4 text-violet-600" /> Webhook (push)
                          </p>
                          <Switch
                            checked={draft.webhook.enabled}
                            onCheckedChange={(v) => setDraft({ ...draft, webhook: { ...draft.webhook, enabled: v } })}
                          />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Job events POST to this URL in real time. The signing secret stays here — admins never see it.
                        </p>
                        <div className="mt-3 space-y-2">
                          <Label className="text-xs">Payload URL</Label>
                          <Input
                            value={draft.webhook.url}
                            onChange={(e) => setDraft({ ...draft, webhook: { ...draft.webhook, url: e.target.value } })}
                            placeholder="https://api.arym-ats.com/v1/hooks/jobs/…"
                            className="h-8 text-xs"
                          />
                          <Label className="text-xs">Signing secret</Label>
                          <div className="flex items-center gap-2">
                            <Input
                              readOnly
                              value={showSecret ? draft.webhook.secret : `${draft.webhook.secret.slice(0, 8)}${"•".repeat(8)}`}
                              className="h-8 flex-1 font-mono text-xs"
                            />
                            <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => setShowSecret((s) => !s)} title={showSecret ? "Hide" : "Reveal"}>
                              {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </Button>
                            <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => copyText(draft.webhook.secret, "Signing secret")} title="Copy">
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="outline" className="h-8" disabled={testing === `${row.id}|webhook`} onClick={() => testSource(row, "webhook")}>
                              {testing === `${row.id}|webhook` ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Zap className="mr-1 h-3 w-3" />}Test
                            </Button>
                          </div>
                          {testResult?.key === `${row.id}|webhook` && (
                            <p className={cn("rounded-lg border px-2.5 py-1.5 text-[11px]", testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700")}>
                              <b>{testResult.message}</b> — {testResult.detail}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* ============ v111 — THE ONE EMAIL CONNECTION CARD ============
                          The legacy "Email source" technical card and its
                          duplicate email setup controls were REMOVED; the
                          Super-Admin diagnostics (simulations, retry, health)
                          live in ONE collapsible Technical details section
                          inside THIS card. Both consoles read the SAME
                          Email Source records + ingestion pipeline. */}
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <MailCheck className="h-4 w-4 text-emerald-600" /> Email connection
                          </p>
                          <div className="flex items-center gap-2">
                            {row.email_automation?.configured ? (
                              <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase",
                                row.email_automation.connected && row.email_automation.enabled
                                  ? "border-emerald-300 bg-white text-emerald-700" : "border-amber-300 bg-white text-amber-700")}>
                                {row.email_automation.enabled
                                  ? row.email_automation.connected ? "Connected" : "Needs connection"
                                  : "Paused"}
                                {' · '}{row.email_automation.method === "forwarding" ? "forwarding" : "mailbox"}
                              </span>
                            ) : (
                              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-400">
                                {row.integrations.email_thread?.enabled || row.integrations.email_inbox?.enabled ? "Legacy record — set up the Email Source" : "Not set up"}
                              </span>
                            )}
                            <Button
                              size="sm" variant="outline" className="h-8"
                              onClick={() => setEmailAutoFor({ client: row.client, clientLabel: row.display_name || row.client, orgId: row.org_id })}
                            >
                              <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                              {row.email_automation?.configured ? "Manage" : "Set up"}
                            </Button>
                            {row.email_automation?.configured && (
                              <Button
                                size="sm" variant="outline" className="h-8"
                                disabled={testing === `${row.id}|email-sync`}
                                onClick={async () => {
                                  setTesting(`${row.id}|email-sync`);
                                  try {
                                    const r = await apiFetch<{ message: string }>("/api/v1/super/email/sync", {
                                      method: "POST", body: JSON.stringify({ client: row.client, org_id: row.org_id }),
                                    });
                                    toast.success(r.message || "Email sync complete");
                                    pingIngestionPanel();
                                    load();
                                  } catch (e: any) {
                                    toast.error(e.message || "Email sync failed");
                                  } finally {
                                    setTesting(null);
                                  }
                                }}
                              >
                                {testing === `${row.id}|email-sync` ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}Sync now
                              </Button>
                            )}
                          </div>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          One connection per client — mailbox (Google / Microsoft) or the ARYM forwarding address. Job emails land in the client&apos;s Job Feed; the first unknown format needs one mapping approval.
                        </p>
                        {!!row.email_automation?.configured && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {(row.email_automation.senders || []).map((s) => (
                              <span key={s} className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">{s}</span>
                            ))}
                            <span className="text-[10px] text-slate-400">
                              last email {row.email_automation.last_received_at ? formatDistanceToNow(new Date(row.email_automation.last_received_at), { addSuffix: true }) : "—"} ·
                              {" "}last processed {row.email_automation.last_processed_at ? formatDistanceToNow(new Date(row.email_automation.last_processed_at), { addSuffix: true }) : "—"}
                            </span>
                          </div>
                        )}
                        {!!row.email_automation?.held && (
                          <p className="mt-2 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700">
                            {row.email_automation.held} file{row.email_automation.held === 1 ? "" : "s"} in the Job Feed — a new/changed format needs a mapping approval before it imports.
                          </p>
                        )}

                        {/* ---- Super-Admin Technical Details (collapsible — P8) ---- */}
                        <Collapsible className="mt-3">
                          <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50">
                            <ChevronRight className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-90" />
                            Technical details (Super Admin)
                            <span className="ml-auto font-normal text-slate-400">simulations · polling health · retry failed</span>
                          </CollapsibleTrigger>
                          <CollapsibleContent className="mt-2 space-y-2 rounded-lg border border-sky-100 bg-sky-50/50 p-3">
                            {/* mailbox health / polling / reconciliation inspection */}
                            <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                              {[
                                ["Provider", row.email_automation?.configured ? (row.email_automation.method === "forwarding" ? "ARYM forwarding" : row.email_automation.provider === "m365" ? "Microsoft 365" : "Google/Gmail") : "—"],
                                ["Health", row.email_automation?.configured ? row.email_automation.health : "—"],
                                ["Automation", row.email_automation?.configured ? (row.email_automation.enabled ? "on" : "paused") : "—"],
                                ["Pending / held", row.email_automation?.configured ? `${row.email_automation.pending} / ${row.email_automation.held}` : "—"],
                                ["Last poll", row.integrations.source_state?.email_thread?.last_attempt ? formatDistanceToNow(new Date(row.integrations.source_state.email_thread.last_attempt), { addSuffix: true }) : "—"],
                                ["Last success", row.integrations.source_state?.email_thread?.last_success ? formatDistanceToNow(new Date(row.integrations.source_state.email_thread.last_success), { addSuffix: true }) : "—"],
                                ["Failure", row.integrations.source_state?.email_thread?.last_error ? row.integrations.source_state.email_thread.last_error.slice(0, 60) : "—"],
                                ["Legacy feed", row.integrations.email_thread?.enabled || row.integrations.email_inbox?.enabled ? "record present" : "none"],
                              ].map(([k, v]) => (
                                <div key={k} className="rounded-md border border-slate-200 bg-white px-2 py-1.5">
                                  <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{k}</p>
                                  <p className="truncate text-[11px] font-semibold text-slate-700" title={String(v)}>{v}</p>
                                </div>
                              ))}
                            </div>
                            {/* sandbox simulation — the SAME pipeline as production */}
                            <div className="flex flex-wrap items-center gap-2">
                              <Label className="text-[11px] font-semibold">Simulate incoming email</Label>
                              <Select value={emailScenario} onValueChange={setEmailScenario}>
                                <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Pick a scenario…" /></SelectTrigger>
                                <SelectContent>
                                  {EMAIL_SCENARIOS.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                                </SelectContent>
                              </Select>
                              <Button
                                size="sm" variant="outline" className="h-8"
                                disabled={!emailScenario || testing === `${row.id}|email_thread`}
                                onClick={() => simulateEmail(row, "email_thread", emailScenario)}
                              >
                                {testing === `${row.id}|email_thread` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <Send className="mr-1.5 h-3 w-3" />}Run
                              </Button>
                              <Button
                                size="sm" variant="outline" className="h-8"
                                disabled={testing === `${row.id}|email-retry`}
                                onClick={async () => {
                                  setTesting(`${row.id}|email-retry`);
                                  try {
                                    const r = await apiFetch<{ message: string }>("/api/v1/super/email/sync", {
                                      method: "POST", body: JSON.stringify({ client: row.client, org_id: row.org_id, include_failed: true }),
                                    });
                                    toast.success(r.message || "Retry complete");
                                    pingIngestionPanel();
                                    load();
                                  } catch (e: any) {
                                    toast.error(e.message || "Retry failed");
                                  } finally {
                                    setTesting(null);
                                  }
                                }}
                              >
                                {testing === `${row.id}|email-retry` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1.5 h-3 w-3" />}Retry failed
                              </Button>
                              <span className="text-[10px] text-slate-400">Sandbox — no real mailbox, SMTP, IMAP or Graph API is touched</span>
                            </div>
                            {testResult?.key === `${row.id}|email_thread` && (
                              <p className={cn("rounded-lg border px-2.5 py-1.5 text-[11px]", testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800")}>
                                <b>{testResult.message}</b> — {testResult.detail}
                              </p>
                            )}
                          </CollapsibleContent>
                        </Collapsible>
                      </div>

                      {/* ============ v104 — FILE / FEED + WHATSAPP PLACEHOLDER ============ */}
                      <div className="rounded-xl border border-slate-200 p-4">
                        <div className="flex items-center justify-between">
                          <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> File / Feed
                          </p>
                          <Switch
                            checked={!!draft.file_feed?.enabled}
                            onCheckedChange={(v) => setDraft({ ...draft, file_feed: { enabled: v } })}
                          />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Ongoing job files in any layout. The Agency Admin approves the column mapping on the first file; the versioned mapping then runs deterministically.
                        </p>
                        {!!row.integrations.source_state?.file_feed?.mapping_review && (
                          <p className="mt-2 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700">
                            Mapping review required — the file structure changed. The Agency Admin must approve the updated mapping before the next import.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-end gap-2">
                      <Button
                        variant="outline" size="sm"
                        onClick={() => { setDraft(JSON.parse(JSON.stringify(row.integrations))); }}
                      >
                        Reset
                      </Button>
                      <Button
                        size="sm" className="bg-indigo-950 text-white hover:bg-indigo-900"
                        disabled={saving}
                        onClick={() => save(row)}
                      >
                        {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-2 h-3.5 w-3.5" />}
                        Save integrations
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
          {!filtered.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">No clients match &ldquo;{q}&rdquo;</p>
          )}
        </div>
      )}

      {/* v95 — platform add / edit client (org picker on create) */}
      <ClientFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        mode={dialogMode}
        busy={formBusy}
        orgs={orgOptions}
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
            : { org_id: orgFilter !== "all" ? (orgOptions.find((o) => o.name === orgFilter)?.id || "") : "" }
        }
        onSubmit={handleFormSubmit}
      />

      {/* v110 — the EMAIL AUTOMATION console (super variant — explicit org,
          enforced server-side): the same wizard + management surface the
          Agency Admin uses, for ANY organization's client */}
      <EmailAutomationDialog
        open={!!emailAutoFor}
        onOpenChange={(v) => !v && setEmailAutoFor(null)}
        client={emailAutoFor?.client || ""}
        clientLabel={emailAutoFor?.clientLabel || ""}
        asSuper
        orgId={emailAutoFor?.orgId}
        onSaved={load}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. ORG ADMINS                                                       */
/* ------------------------------------------------------------------ */

/* v108 — the Org-Admins page, REUSABLE per organization: `lockedOrgId` pins
 * the list to ONE organization (the org management page's "Admin users" tab
 * renders this same component with the picker locked). One component, one
 * data store. */
export function SuperAdmins({ lockedOrgId }: { lockedOrgId?: string } = {}) {
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [orgId, setOrgId] = useState<string>(lockedOrgId || "");
  const [admins, setAdmins] = useState<SuperAdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // v166 — per-admin password reveal ("uska naam email password")
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    apiFetch<SuperOrgRow[]>("/api/v1/super/orgs")
      .then((rows) => {
        setOrgs(rows);
        // v108 — locked mode trusts the org the page opened with
        if (rows.length && !lockedOrgId) setOrgId((cur) => cur || rows[0].id);
        if (lockedOrgId) setOrgId(lockedOrgId);
      })
      .catch((e) => toast.error(e.message || "Failed to load organizations"))
      .finally(() => setLoading(false));
  }, [lockedOrgId]);

  const loadAdmins = (id: string) => {
    if (!id) return;
    setListLoading(true);
    apiFetch<SuperAdminRow[]>(`/api/v1/super/admins?org_id=${encodeURIComponent(id)}`)
      .then(setAdmins)
      .catch((e) => toast.error(e.message || "Failed to load admins"))
      .finally(() => setListLoading(false));
  };

  useEffect(() => { loadAdmins(orgId); }, [orgId]);

  async function toggleAdmin(a: SuperAdminRow) {
    setBusy(a.email);
    try {
      await apiFetch("/api/v1/super/admins", {
        method: "PATCH",
        body: JSON.stringify({ org_id: a.org_id, email: a.email, is_active: !a.is_active }),
      });
      toast.success(`${a.name} ${a.is_active ? "deactivated" : "activated"}`);
      loadAdmins(orgId);
    } catch (e: any) {
      toast.error(e.message || "Could not update the admin");
    } finally {
      setBusy(null);
    }
  }

  const selectedOrg = orgs.find((o) => o.id === orgId);

  return (
    <div>
      {/* v108 — on the org management page the tab already says where we are */}
      {!lockedOrgId && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SuperPageHeader title="Org admins" subtitle="The admins inside each organization — they run that workspace's console" icon={UserCog} />
          <Button onClick={() => setAddOpen(true)} disabled={!orgId} className="mb-5 bg-indigo-950 text-white hover:bg-indigo-900">
            <Plus className="mr-2 h-4 w-4" />Add admin
          </Button>
        </div>
      )}
      {lockedOrgId && (
        <div className="mb-3 flex justify-end">
          <Button onClick={() => setAddOpen(true)} disabled={!orgId} size="sm" className="bg-indigo-950 text-white hover:bg-indigo-900">
            <Plus className="mr-2 h-4 w-4" />Add admin
          </Button>
        </div>
      )}

      {/* Org picker — locked on the org management page (the org IS the page) */}
      {!lockedOrgId && (
        <div className="mb-4 w-full sm:max-w-xs">
          <Select value={orgId} onValueChange={setOrgId}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Choose an organization" /></SelectTrigger>
            <SelectContent>
              {orgs.map((o) => (
                <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          {loading || listLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {admins.map((a) => (
                <div key={a.email} className={cn("flex flex-wrap items-center gap-3 px-4 py-3.5", !a.is_active && "opacity-60")}>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-bold text-indigo-700">
                    {a.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">
                      {a.name}
                      {!a.is_active && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-red-600">deactivated</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.email}{a.phone ? <> · <span className="inline-flex items-center gap-1"><Phone className="inline h-3 w-3" />{a.phone}</span></> : ""} · added {a.added_at ? format(new Date(a.added_at), "MMM d, yyyy") : "—"} by {a.added_by}
                    </p>
                  </div>
                  <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-100">org admin · {a.org_name}</Badge>
                  {/* v166 — the admin's working password, masked until revealed */}
                  <span className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1" title={a.password ? "Click the eye to reveal" : "Not recorded yet — mock login accepts any password"}>
                    <KeyRound className="h-3 w-3 text-slate-400" />
                    <span className={cn("font-mono text-[11px]", revealed[a.email] && a.password ? "text-slate-700" : "text-slate-400")}>
                      {revealed[a.email] && a.password ? a.password : a.password ? "••••••••" : "not recorded"}
                    </span>
                    {a.password && (
                      <button type="button" aria-label="Reveal password" onClick={() => setRevealed((m) => ({ ...m, [a.email]: !m[a.email] }))} className="text-slate-400 hover:text-slate-600">
                        {revealed[a.email] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </span>
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5">
                    <Switch checked={a.is_active} disabled={busy === a.email} onCheckedChange={() => toggleAdmin(a)} />
                    <span className="text-[11px] font-semibold text-slate-500">{a.is_active ? "active" : "off"}</span>
                  </div>
                </div>
              ))}
              {!admins.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {selectedOrg ? `No admins in ${selectedOrg.name} yet — add the first one` : "Choose an organization"}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <AddOrgAdminDialog open={addOpen} onOpenChange={setAddOpen} orgs={orgs} orgId={orgId} onSaved={() => loadAdmins(orgId)} />
    </div>
  );
}

/** v89 — add an org admin dialog */
function AddOrgAdminDialog({ open, onOpenChange, orgs, orgId, onSaved }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  orgs: SuperOrgRow[];
  orgId: string;
  onSaved: () => void;
}) {
  const [targetOrg, setTargetOrg] = useState<string>(orgId);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);

  // keep the dialog's org in sync with the page picker
  useEffect(() => { if (orgId) setTargetOrg(orgId); }, [orgId]);

  async function save() {
    setSaving(true);
    try {
      await apiFetch("/api/v1/super/admins", {
        method: "POST",
        body: JSON.stringify({ org_id: targetOrg, first_name: firstName, last_name: lastName, email }),
      });
      toast.success(`${firstName.trim()} added as org admin`);
      onOpenChange(false);
      setFirstName(""); setLastName(""); setEmail("");
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Could not add the admin");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add org admin</DialogTitle>
          <DialogDescription>This admin will run that organization's console — users, clients, reports, permissions.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Organization</Label>
            <Select value={targetOrg} onValueChange={setTargetOrg}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Choose an organization" /></SelectTrigger>
              <SelectContent>
                {orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="adm-first">First name</Label>
              <Input id="adm-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Aisha" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="adm-last">Last name</Label>
              <Input id="adm-last" value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Khan" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="adm-email">Email</Label>
            <Input id="adm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="aisha@agency.com" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !firstName.trim() || !email.trim() || !targetOrg} className="bg-indigo-950 text-white hover:bg-indigo-900">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add admin
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* 4. CROSS-ORG AUDIT LOG                                              */
/* ------------------------------------------------------------------ */

const SUPER_AUDIT_FILTERS: { key: "all" | SuperAuditRow["category"]; label: string; dot: string }[] = [
  { key: "all", label: "All", dot: "bg-indigo-950" },
  { key: "orgs", label: "Organizations", dot: "bg-indigo-500" },
  { key: "admins", label: "Org admins", dot: "bg-violet-500" },
  { key: "settings", label: "Settings", dot: "bg-amber-500" },
  { key: "submissions", label: "Pipeline", dot: "bg-emerald-500" },
  { key: "system", label: "System", dot: "bg-slate-400" },
];

export function SuperAudit() {
  const [rows, setRows] = useState<SuperAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  // v166 — "organisation ke hisab se aur uske baad system": org pills in
  // onboard order, the platform (system) trail sits at the very end
  const [orgFilter, setOrgFilter] = useState<string>("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    apiFetch<SuperAuditRow[]>("/api/v1/super/audit")
      .then(setRows)
      .catch((e) => toast.error(e.message || "Failed to load audit log"))
      .finally(() => setLoading(false));
  }, []);

  const orgNames = [...new Set(rows.filter((r) => r.org !== "—").map((r) => r.org))];
  const filtered = rows.filter((r) => {
    if (orgFilter === "system" ? r.org !== "—" : orgFilter !== "all" && r.org !== orgFilter) return false;
    if (!q.trim()) return true;
    return `${r.text} ${r.who} ${r.org} ${r.action}`.toLowerCase().includes(q.toLowerCase().trim());
  });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SuperPageHeader title="Audit log" subtitle="Organization by organization — and the system trail at the end" icon={History} />
        <Button
          variant="outline"
          className="mb-5"
          disabled={!filtered.length}
          onClick={() =>
            downloadCsv("platform-audit-log.csv", [
              ["When", "Who", "Organization", "Category", "Action", "What happened"],
              ...filtered.map((r) => [r.at ? format(new Date(r.at), "MMM d, yyyy HH:mm") : "", r.who, r.org, r.category, r.action, r.text]),
            ])
          }
        >
          <FileDown className="mr-2 h-4 w-4" />Export CSV
        </Button>
      </div>

      {/* Filter chips + search */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[
          { key: "all", label: `All (${rows.length})` },
          ...orgNames.map((o) => ({ key: o, label: o, count: rows.filter((r) => r.org === o).length })),
          { key: "system", label: "System", count: rows.filter((r) => r.org === "—").length },
        ].map((f) => (
          <button
            key={f.key}
            onClick={() => setOrgFilter(f.key)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
              orgFilter === f.key ? "border-indigo-950 bg-indigo-950 text-white shadow-sm shadow-indigo-950/15" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
            )}
          >
            {f.label}
            {typeof (f as any).count === "number" && <span className={cn("rounded-full px-1.5 text-[10px]", orgFilter === f.key ? "bg-white/20" : "bg-slate-100")}>{(f as any).count}</span>}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the platform trail…" className="h-9 pl-8" />
        </div>
      </div>

      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((r) => {
                const f = SUPER_AUDIT_FILTERS.find((x) => x.key === r.category);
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
                    <span className="max-w-[180px] shrink-0 truncate rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                      {r.org === "—" ? "Platform" : r.org}
                    </span>
                  </div>
                );
              })}
              {!filtered.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {rows.length ? "Nothing matches this filter" : "No audit entries yet"}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. PLATFORM SETTINGS                                                */
/* ------------------------------------------------------------------ */

export function SuperSettings() {
  const [data, setData] = useState<SuperSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<SuperSettingsData>("/api/v1/super/settings")
      .then(setData)
      .catch((e) => toast.error(e.message || "Failed to load platform settings"))
      .finally(() => setLoading(false));
  }, []);

  async function save(patch: Partial<SuperSettingsData>) {
    setSaving(true);
    try {
      const next = await apiFetch<SuperSettingsData>("/api/v1/super/settings", { method: "PUT", body: JSON.stringify(patch) });
      setData(next);
      toast.success("Platform settings updated");
    } catch (e: any) {
      toast.error(e.message || "Could not save the settings");
    } finally {
      setSaving(false);
    }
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

  const knobs = [
    {
      key: "allow_new_signups" as const,
      title: "Allow new organization signups",
      desc: "New agencies can self-onboard onto the platform. Turn off to freeze onboarding.",
    },
    {
      key: "maintenance_mode" as const,
      title: "Maintenance mode",
      desc: "Banner all consoles for planned maintenance. Data stays read-safe in this demo.",
    },
  ];

  return (
    <div>
      <SuperPageHeader title="Platform settings" subtitle="Platform-wide defaults and controls — every organization inherits these" icon={Settings} />

      <Card className="border-slate-200/80">
        <CardContent className="divide-y divide-slate-100 p-0">
          {knobs.map((k) => (
            <div key={k.key} className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{k.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{k.desc}</p>
              </div>
              <Switch
                checked={Boolean(data[k.key])}
                disabled={saving}
                onCheckedChange={(v) => save({ [k.key]: v } as Partial<SuperSettingsData>)}
              />
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Default plan for new organizations</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Applied when an org is onboarded without an explicit plan choice.</p>
            </div>
            <Select value={data.default_plan} onValueChange={(v) => save({ default_plan: v })}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                {/* v165 — sirf Trial aur Growth plans live hain; enterprise abhi add nahi kiya */}
                <SelectItem value="trial">Trial</SelectItem>
                <SelectItem value="growth">Growth</SelectItem>
                
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" />
        Changes are recorded in the platform audit log with your name and a timestamp.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 6. PLATFORM BILLING (v90) — revenue, subscriptions & invoices       */
/* ------------------------------------------------------------------ */

interface SuperInvoiceVm {
  id: string;
  number: string;
  org_name: string;
  date: string;
  period: string;
  plan: string;
  cycle: string;
  amount: number;
  status: "Paid" | "Due" | "Failed";
}

interface SuperSubRowVm {
  org_id: string;
  org_name: string;
  domain: string;
  plan: SuperPlan;
  status: SuperStatus;
  cycle: "monthly" | "yearly";
  mrr: number;
  renewal: string;
  days_to_renewal: number;
  payment_on_file: boolean;
  // v170 — "trial over hone wala hai"
  trial_days_left: number | null;
  trial_ending_soon: boolean;
}

interface SuperBillingData {
  mrr_total: number;
  arr_total: number;
  orgs_total: number;
  active_subs: number;
  trials: number;
  outstanding_total: number;
  revenue_history: { month: string; amount: number }[];
  subs: SuperSubRowVm[];
  invoices: SuperInvoiceVm[];
}

const SUPER_INVOICE_TONE: Record<string, string> = {
  Paid: "bg-emerald-100 text-emerald-700",
  Due: "bg-amber-100 text-amber-700",
  Failed: "bg-red-100 text-red-700",
};

/** v168 — "indesation ka alag se bnao" (organisation page me waise hi rahe):
 *  EVERY org's client integrations in one place — email pushers, sync health
 *  and faults across the whole platform, owned by the super console. */
export function SuperIntegrations() {
  const [rows, setRows] = useState<any[]>([]);
  const [orgNames, setOrgNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<any[]>("/api/v1/super/clients")
      .then(setRows)
      .catch((e) => toast.error(e.message || "Failed to load integrations"))
      .finally(() => setLoading(false));
    apiFetch<SuperOrgRow[]>("/api/v1/super/orgs")
      .then((os) => setOrgNames(Object.fromEntries(os.map((o) => [o.id, o.name]))))
      .catch(() => {});
  }, []);

  const withMailbox = rows.filter((r) => r?.integrations?.email_thread?.address).length;
  const faulted = rows.filter((r) => Number(r?.integrations?.faults) > 0).length;
  const orgCount = new Set(rows.map((r) => r.org_id)).size;

  return (
    <div>
      <SuperPageHeader title="Integrations" subtitle="Every organization's client integrations — email pushers and sync health across the whole platform" icon={Webhook} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Clients", value: rows.length },
          { label: "Organizations", value: orgCount },
          { label: "Email pushers set", value: withMailbox },
          { label: "Sync faults", value: faulted },
        ].map((s2) => (
          <Card key={s2.label} className="border-slate-200/80">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500">{s2.label}</p>
              <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{s2.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr>
                  {["Organization", "Client", "Status", "Email pusher", "Last sync", "Faults"].map((h) => (
                    <th key={h} className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, i) => (
                  <tr key={`${r.org_id}-${r.client}-${i}`} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 font-medium text-slate-700">{r.org_name || orgNames[r.org_id] || "—"}</td>
                    <td className="px-4 py-2.5 text-slate-800">{r.display_name || r.client}</td>
                    <td className="px-4 py-2.5">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", r.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600")}>
                        {r.status || "active"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {r?.integrations?.email_thread?.enabled
                        ? <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{r.integrations.email_thread.address || "on"}</span>
                        : <span className="text-slate-400">Not set</span>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{r?.integrations?.last_sync_at ? format(new Date(r.integrations.last_sync_at), "MMM d, HH:mm") : "—"}</td>
                    <td className="px-4 py-2.5">
                      {Number(r?.integrations?.faults) > 0
                        ? <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">{r.integrations.faults}</span>
                        : <span className="text-slate-400">0</span>}
                    </td>
                  </tr>
                ))}
                {!rows.length && !loading && (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-muted-foreground">No clients yet</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {loading && <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>}
        </CardContent>
      </Card>
    </div>
  );
}

/** v169 — cost category chips (hosting / AI / storage / banner / maintenance) */
const COST_CATEGORY_META: Record<string, { label: string; icon: any; tone: string }> = {
  hosting: { label: "Hosting", icon: Server, tone: "bg-sky-100 text-sky-700" },
  ai: { label: "AI", icon: Brain, tone: "bg-violet-100 text-violet-700" },
  storage: { label: "Storage", icon: Database, tone: "bg-emerald-100 text-emerald-700" },
  banner: { label: "Banner / marketing", icon: Image, tone: "bg-amber-100 text-amber-700" },
  maintenance: { label: "Maintenance", icon: Wrench, tone: "bg-rose-100 text-rose-700" },
  other: { label: "Other", icon: MoreHorizontal, tone: "bg-slate-100 text-slate-600" },
};

const COST_MONTH_LABEL = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, (mo || 1) - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
};

/** v169 — "apne liye revenue calculate": the owner's cost book — hosting, AI,
 *  storage, banner, maintenance, misc — against real paid revenue, month by
 *  month, org by org. Plus the maintenance banner switch for org consoles. */
export function SuperCostBook() {
  const [data, setData] = useState<{
    entries: { id: string; month: string; category: string; amount: number; org_id: string | null; note?: string; at: string; by: string }[];
    months: { month: string; revenue: number; costs: number; profit: number }[];
    categories: string[];
    orgs: { id: string; name: string }[];
    invoices: { org_id: string; date: string; amount: number; status: string }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState("");
  // add form
  const [cat, setCat] = useState("hosting");
  const [amount, setAmount] = useState("");
  const [orgId, setOrgId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // maintenance banner
  const [maintenance, setMaintenance] = useState<{ maintenance: boolean; message: string } | null>(null);
  const [msgDraft, setMsgDraft] = useState("");
  const [maintBusy, setMaintBusy] = useState(false);

  const load = useCallback(() => {
    apiFetch<any>("/api/v1/super/costs")
      .then((d) => {
        setData(d);
        setMonth((cur) => cur || d.months[d.months.length - 1]?.month || "");
      })
      .catch((e) => toast.error(e.message || "Failed to load costs"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    apiFetch<{ maintenance: boolean; message: string }>("/api/v1/admin/platform-status")
      .then((s) => { setMaintenance(s); setMsgDraft(s.message || ""); })
      .catch(() => {});
  }, []);

  const cur = data?.months.find((m) => m.month === month);
  const monthEntries = (data?.entries || []).filter((e) => e.month === month).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const orgNameOf = (id: string | null) => (id ? data?.orgs.find((o) => o.id === id)?.name || "—" : "Platform-wide");
  const margin = cur && cur.revenue > 0 ? Math.round((cur.profit / cur.revenue) * 100) : null;

  // per-org profitability for the selected month
  const orgProfit = (data?.orgs || []).map((o) => {
    const revenue = (data?.invoices || [])
      .filter((i) => i.org_id === o.id && i.status === "Paid" && String(i.date).slice(0, 7) === month)
      .reduce((n, i) => n + i.amount, 0);
    const costs = monthEntries.filter((e) => e.org_id === o.id).reduce((n, e) => n + e.amount, 0);
    return { name: o.name, revenue, costs, profit: revenue - costs };
  });
  const unattrCosts = monthEntries.filter((e) => !e.org_id).reduce((n, e) => n + e.amount, 0);

  const monthIdx = (data?.months || []).findIndex((m) => m.month === month);
  const stepMonth = (dir: 1 | -1) => {
    const arr = data?.months || [];
    const next = monthIdx + dir;
    if (next >= 0 && next < arr.length) setMonth(arr[next].month);
  };

  async function addEntry() {
    setSaving(true);
    try {
      await apiFetch("/api/v1/super/costs", { method: "POST", body: JSON.stringify({ month, category: cat, amount: Number(amount), org_id: orgId || null, note }) });
      toast.success("Cost entry added — profit recalculated");
      setAmount("");
      setNote("");
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not add the entry");
    } finally {
      setSaving(false);
    }
  }

  async function delEntry(id: string) {
    try {
      await apiFetch(`/api/v1/super/costs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      toast.success("Entry removed");
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not remove");
    }
  }

  async function toggleMaintenance(on: boolean) {
    setMaintBusy(true);
    try {
      const s = await apiFetch<{ on: boolean; message: string }>("/api/v1/super/maintenance", { method: "POST", body: JSON.stringify({ on, message: msgDraft }) });
      setMaintenance({ maintenance: s.on, message: s.message });
      setMsgDraft(s.message || "");
      toast.success(on ? "Maintenance banner is ON — org consoles show it" : "Maintenance banner is OFF");
    } catch (e: any) {
      toast.error(e.message || "Could not update");
    } finally {
      setMaintBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-4">
        <p className="text-lg font-bold tracking-tight text-slate-900">Your costs & profit</p>
        <p className="text-sm text-muted-foreground">Hosting, AI, storage, banner, maintenance — aapke saare kharche against the money the platform actually earns. Profit chahiye to yahi se cost ghatao.</p>
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: `Revenue · ${month ? COST_MONTH_LABEL(month) : ""}`, value: usd(cur?.revenue || 0), tone: "text-indigo-700" },
          { label: "Your costs", value: usd(cur?.costs || 0), tone: "text-rose-700" },
          { label: "Net profit", value: usd(cur?.profit || 0), tone: (cur?.profit || 0) >= 0 ? "text-emerald-700" : "text-rose-700" },
          { label: "Margin", value: margin === null ? "—" : `${margin}%`, tone: margin !== null && margin < 0 ? "text-rose-700" : "text-emerald-700" },
        ].map((s2) => (
          <Card key={s2.label} className="border-slate-200/80">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500">{s2.label}</p>
              <p className={cn("mt-1 text-2xl font-bold tracking-tight", s2.tone)}>{s2.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="border-slate-200/80 lg:col-span-3">
          <CardContent className="p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-900">Month</p>
                <p className="text-xs text-muted-foreground">Har month ka hisab — revenue vs kharcha</p>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="sm" className="h-7 w-7 p-0" onClick={() => stepMonth(-1)} aria-label="Previous month"><ChevronLeft className="h-3.5 w-3.5" /></Button>
                <span className="min-w-[92px] text-center text-xs font-bold text-slate-700">{month ? COST_MONTH_LABEL(month) : "—"}</span>
                <Button variant="outline" size="sm" className="h-7 w-7 p-0" onClick={() => stepMonth(1)} aria-label="Next month"><ChevronRight className="h-3.5 w-3.5" /></Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 lg:col-span-2">
          <CardContent className="p-4">
            <p className="text-sm font-bold text-slate-900">Add a cost entry</p>
            <p className="mb-3 text-xs text-muted-foreground">Hosting, AI, storage, banner, maintenance — sab yahan</p>
            <div className="grid grid-cols-2 gap-2">
              <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm" aria-label="Cost category">
                {(data?.categories || []).map((c) => (
                  <option key={c} value={c}>{COST_CATEGORY_META[c]?.label || c}</option>
                ))}
              </select>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="1" placeholder="Amount ($)" className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm" />
              <select value={orgId} onChange={(e) => setOrgId(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm" aria-label="Organization">
                <option value="">Platform-wide</option>
                {(data?.orgs || []).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm" />
            </div>
            <Button size="sm" className="mt-3 w-full bg-indigo-950 text-white hover:bg-indigo-900" disabled={saving || !Number(amount)} onClick={addEntry}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}Add entry · {month ? COST_MONTH_LABEL(month) : ""}
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4 border-slate-200/80">
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Cost entries — {month ? COST_MONTH_LABEL(month) : ""} · {monthEntries.length}</p>
              <p className="text-xs text-muted-foreground">The owner's ledger — everything the platform spends this month</p>
            </div>
            <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-100">total {usd(cur?.costs || 0)}</Badge>
          </div>
          <div className="divide-y divide-slate-100">
            {monthEntries.map((e) => {
              const meta = COST_CATEGORY_META[e.category] || COST_CATEGORY_META.other;
              return (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold", meta.tone)}>
                      <meta.icon className="h-3 w-3" />{meta.label}
                    </span>
                    <div>
                      <p className="text-[13px] font-semibold text-slate-800">{usd(e.amount)} · {orgNameOf(e.org_id)}</p>
                      {e.note && <p className="text-[11px] text-slate-500">{e.note}</p>}
                    </div>
                  </div>
                  <button onClick={() => delEntry(e.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-500 hover:border-rose-300 hover:text-rose-600" aria-label="Remove entry">
                    <Trash2 className="h-3 w-3" />remove
                  </button>
                </div>
              );
            })}
            {!monthEntries.length && !loading && (
              <p className="py-8 text-center text-sm text-muted-foreground">No entries for this month yet — add one above</p>
            )}
            {loading && <div className="space-y-2 p-4">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>}
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="border-slate-200/80">
          <CardContent className="p-0">
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="text-sm font-bold text-slate-900">Profit by organization — {month ? COST_MONTH_LABEL(month) : ""}</p>
              <p className="text-xs text-muted-foreground">Paid revenue minus the costs you attributed to each org</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/70">
                  <tr>{["Organization", "Revenue", "Costs", "Net"].map((h) => (
                    <th key={h} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{h}</th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orgProfit.map((r) => (
                    <tr key={r.name}>
                      <td className="px-4 py-2.5 font-medium text-slate-700">{r.name}</td>
                      <td className="px-4 py-2.5 text-slate-600">{usd(r.revenue)}</td>
                      <td className="px-4 py-2.5 text-slate-600">{usd(r.costs)}</td>
                      <td className={cn("px-4 py-2.5 font-semibold", r.profit >= 0 ? "text-emerald-700" : "text-rose-700")}>{usd(r.profit)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50/60">
                    <td className="px-4 py-2.5 font-medium text-slate-700">Platform-wide (unattributed)</td>
                    <td className="px-4 py-2.5 text-slate-400">—</td>
                    <td className="px-4 py-2.5 text-slate-600">{usd(unattrCosts)}</td>
                    <td className="px-4 py-2.5 font-semibold text-rose-700">−{usd(unattrCosts)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card className={cn("border-slate-200/80", maintenance?.maintenance && "border-amber-300 bg-amber-50/40")}>
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className={cn("h-4 w-4", maintenance?.maintenance ? "text-amber-600" : "text-slate-400")} />
                <p className="text-sm font-bold text-slate-900">Maintenance banner</p>
                <Badge className={maintenance?.maintenance ? "bg-amber-100 text-amber-700 hover:bg-amber-100" : "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"}>
                  {maintenance?.maintenance ? "ON — orgs see it" : "OFF"}
                </Badge>
              </div>
              {maintenance?.maintenance ? (
                <Button size="sm" variant="outline" disabled={maintBusy} onClick={() => toggleMaintenance(false)}>Turn off</Button>
              ) : (
                <Button size="sm" className="bg-amber-600 text-white hover:bg-amber-700" disabled={maintBusy} onClick={() => toggleMaintenance(true)}>Turn on</Button>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">While ON, every org console shows a maintenance notice at the top. Toggling is audited.</p>
            <Textarea value={msgDraft} onChange={(e) => setMsgDraft(e.target.value)} placeholder="Custom message (optional)…" className="mt-3 min-h-[64px] bg-white" />
            {maintenance?.maintenance && (
              <Button size="sm" variant="outline" className="mt-2" disabled={maintBusy} onClick={() => toggleMaintenance(true)}>
                Update message
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** v171 — announcements posted right beside the crash ledger: "kisko dikhana"
 *  (audience) + "kitne bje" (schedule now or at a datetime). */
function AnnouncementsPanel() {
  const [data, setData] = useState<{ orgs: { id: string; name: string }[]; rows: any[] } | null>(null);
  const [msg, setMsg] = useState("");
  const [audience, setAudience] = useState<"all" | "admins" | "org">("all");
  const [orgId, setOrgId] = useState<string>("");
  const [when, setWhen] = useState<string>(""); // datetime-local — empty = post immediately
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    apiFetch<any>("/api/v1/super/announcements").then(setData).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  async function post() {
    setBusy(true);
    try {
      await apiFetch("/api/v1/super/announcements", {
        method: "POST",
        body: JSON.stringify({
          message: msg,
          audience,
          org_id: audience === "org" ? orgId : undefined,
          scheduled_at: when ? new Date(when).toISOString() : null,
        }),
      });
      toast.success(when ? "Announcement scheduled — org side ko time aane par dikhega" : "Announcement posted");
      setMsg("");
      setWhen("");
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not post the announcement");
    } finally {
      setBusy(false);
    }
  }

  const audLabel = (a: any) =>
    a.audience === "all" ? "All organizations" : a.audience === "admins" ? "Admins only" : a.org_name || "One org";

  return (
    <Card className="border-slate-200/80">
      <CardContent className="p-0">
        <div className="border-b border-slate-100 px-4 py-3">
          <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Megaphone className="h-4 w-4 text-indigo-600" />Announcements
          </p>
          <p className="text-xs text-muted-foreground">Crashes ke bagal me — batao kisko dikhana hai aur kab</p>
        </div>
        <div className="space-y-2.5 border-b border-slate-100 px-4 py-3">
          <Textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Announcement likho…" className="text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <Select value={audience} onValueChange={(v) => setAudience(v as "all" | "admins" | "org")}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All organizations</SelectItem>
                <SelectItem value="admins">Admins only</SelectItem>
                <SelectItem value="org">Specific organization</SelectItem>
              </SelectContent>
            </Select>
            {audience === "org" ? (
              <Select value={orgId} onValueChange={setOrgId}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Pick an org" /></SelectTrigger>
                <SelectContent>
                  {(data?.orgs || []).map((o) => (
                    <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-8 text-xs" aria-label="Schedule time" />
            )}
          </div>
          {audience === "org" && (
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-8 text-xs" aria-label="Schedule time" />
          )}
          <p className="text-[11px] text-muted-foreground">Time khali chhoda to abhi post ho jayega; time set kiya to org side ko us waqt dikhega.</p>
          <Button size="sm" className="w-full" disabled={busy || msg.trim().length < 3 || (audience === "org" && !orgId)} onClick={post}>
            {busy ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Megaphone className="mr-2 h-3.5 w-3.5" />}
            {when ? "Schedule" : "Post now"}
          </Button>
        </div>
        <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
          {(data?.rows || []).map((a) => (
            <div key={a.id} className="px-4 py-2.5">
              <p className="text-[13px] font-medium text-slate-800">{a.message}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">{audLabel(a)}</span>
                {a.status === "scheduled" ? (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-bold text-amber-700">
                    Scheduled — {format(new Date(a.scheduled_at), "MMM d, HH:mm")}
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-700">Sent</span>
                )}
                <span className="text-slate-500">{a.created_by} · {format(new Date(a.created_at), "MMM d")}</span>
              </div>
            </div>
          ))}
          {!data?.rows?.length && (
            <p className="px-4 py-6 text-center text-xs text-muted-foreground">No announcements yet</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** v170 — crash source + where chips */
const CRASH_SOURCE_TONE: Record<string, string> = {
  window_error: "bg-rose-100 text-rose-700",
  unhandled_rejection: "bg-amber-100 text-amber-700",
  seeded: "bg-slate-100 text-slate-600",
};
const CRASH_SOURCE_LABEL: Record<string, string> = {
  window_error: "Window error",
  unhandled_rejection: "Promise rejection",
  seeded: "Seeded history",
};

/** v170 — "integration hta, uske badle crashes dikha, organisation ke hisab
 *  se, aur jaha jaha crashes aye h wo bta": the platform's append-only crash
 *  ledger, grouped by organization with the page/source breakdown. */
export function SuperCrashes() {
  const [data, setData] = useState<{
    total_all: number;
    total_30d: number;
    maintenance: { maintenance: boolean; message: string };
    orgs: {
      org_id: string; org_name: string; plan: string; status: string;
      count_30d: number; count_all: number; spike: boolean; last_at: string | null;
      crashes: { id: string; message: string; source: string; page?: string; at: string }[];
      by_page: { key: string; count: number }[];
      by_source: { key: string; count: number }[];
    }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  // v171 — the spike strip's maintenance quick-toggle
  const [maintMsg, setMaintMsg] = useState("");
  const [maintBusy, setMaintBusy] = useState(false);

  const load = useCallback(() => {
    apiFetch<any>("/api/v1/super/crashes")
      .then(setData)
      .catch((e) => toast.error(e.message || "Failed to load crashes"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  /** v171 — "crashes zada ho toh maintenance banner dikha do" — the same
   *  audited switch the cost book uses, now one click from the spike strip */
  async function flipMaintenance(on: boolean) {
    setMaintBusy(true);
    try {
      await apiFetch("/api/v1/super/maintenance", { method: "POST", body: JSON.stringify({ on, message: maintMsg }) });
      toast.success(on ? "Maintenance banner ON — org consoles will show it" : "Maintenance banner OFF");
      setMaintMsg("");
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not update the maintenance banner");
    } finally {
      setMaintBusy(false);
    }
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

  const spikyOrgs = data.orgs.filter((g) => g.spike);
  const showSpike = spikyOrgs.length > 0 || data.maintenance.maintenance;
  const worstPage = (() => {
    const m = new Map<string, number>();
    for (const g of data.orgs) for (const r of g.by_page) m.set(r.key, (m.get(r.key) || 0) + r.count);
    const top = Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0];
    return top && top[0] !== "Unspecified" ? `${top[0]} · ${top[1]}x` : "—";
  })();
  const orgsHit = data.orgs.filter((g) => g.count_all > 0).length;

  return (
    <div>
      <SuperPageHeader title="Crashes" subtitle="Every runtime crash the platform captured — organisation ke hisab se, and exactly where it happened" icon={Bug} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Last 30 days", value: String(data.total_30d), tone: data.total_30d > 5 ? "text-rose-600" : "text-slate-900" },
          { label: "All-time", value: String(data.total_all), tone: "text-slate-900" },
          { label: "Organizations hit", value: `${orgsHit}/${data.orgs.length}`, tone: "text-slate-900" },
          { label: "Most crashy spot", value: worstPage, tone: "text-amber-600" },
        ].map((s2) => (
          <Card key={s2.label} className="border-slate-200/80">
            <CardContent className="p-4">
              <p className="text-xs font-semibold text-slate-500">{s2.label}</p>
              <p className={cn("mt-1 text-xl font-bold tracking-tight", s2.tone)}>{s2.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* v171 — "jab zada crash ho toh uske neeche maintenance ka option": the
          spike strip turns the audited maintenance switch on in one click */}
      {showSpike && (
        <div className={cn("mb-4 rounded-xl border px-4 py-3", data.maintenance.maintenance ? "border-amber-300 bg-amber-50" : "border-rose-300 bg-rose-50")}>
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            <p className="text-[13px] font-bold text-slate-900">
              Crash spike — {data.total_30d} crashes in the last 30 days
              {spikyOrgs.length > 0 ? ` (${spikyOrgs.map((g) => g.org_name).join(", ")})` : ""}
            </p>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Jab crashes zada ho: org consoles ko maintenance banner dikha do taaki sab ko pata rahe ki platform pe kaam chal raha hai.
          </p>
          {data.maintenance.maintenance ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-emerald-700">Banner is ON — “{data.maintenance.message}”</span>
              <Button size="sm" variant="outline" disabled={maintBusy} onClick={() => flipMaintenance(false)}>
                {maintBusy ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Wrench className="mr-2 h-3.5 w-3.5" />}Turn off
              </Button>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Input
                value={maintMsg}
                onChange={(e) => setMaintMsg(e.target.value)}
                placeholder="Banner message (optional — a default is used)"
                className="h-8 max-w-sm text-xs"
              />
              <Button size="sm" disabled={maintBusy} onClick={() => flipMaintenance(true)}>
                {maintBusy ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Wrench className="mr-2 h-3.5 w-3.5" />}Show maintenance banner
              </Button>
            </div>
          )}
        </div>
      )}

      {/* v171 — crashes + announcements, side by side */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
        {data.orgs.map((g) => (
          <Card key={g.org_id} className="border-slate-200/80">
            <CardContent className="p-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-slate-900">{g.org_name}</p>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{g.plan}</span>
                  {g.count_30d > 0 && (
                    <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-100">{g.count_30d} in 30d</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {g.count_all} total{g.last_at ? ` · last ${format(new Date(g.last_at), "MMM d")}` : " · clean"}
                </p>
              </div>
              {g.count_all > 0 ? (
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-4 py-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Where:</span>
                    {g.by_page.map((r) => (
                      <span key={r.key} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {r.key} ×{r.count}
                      </span>
                    ))}
                    {g.by_source.filter((r) => r.key !== "seeded").map((r) => (
                      <span key={r.key} className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", CRASH_SOURCE_TONE[r.key] || "bg-slate-100 text-slate-600")}>
                        {CRASH_SOURCE_LABEL[r.key] || r.key} ×{r.count}
                      </span>
                    ))}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {g.crashes.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-slate-800">{c.message}</p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span className={cn("rounded-full px-1.5 py-0.5 font-bold", CRASH_SOURCE_TONE[c.source] || "bg-slate-100 text-slate-600")}>
                              {CRASH_SOURCE_LABEL[c.source] || c.source}
                            </span>
                            {c.page && <span className="rounded-full border border-slate-200 px-1.5 py-0.5 font-semibold">{c.page}</span>}
                            <span>{format(new Date(c.at), "MMM d, yyyy · HH:mm")}</span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">No crashes recorded — this org is clean</p>
              )}
            </CardContent>
          </Card>
        ))}
        </div>
        <div className="lg:col-span-1">
          <AnnouncementsPanel />
        </div>
      </div>
    </div>
  );
}

export function SuperBilling() {
  const [data, setData] = useState<SuperBillingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyOrg, setBusyOrg] = useState<string | null>(null);
  // v166 — the invoice book gets a status filter (Paid / Due) · v168 — + Failed
  const [invStatus, setInvStatus] = useState<"all" | "Paid" | "Due" | "Failed">("all");
  // v168 — settle a failed invoice (a suspended org comes back automatically)
  const [marking, setMarking] = useState<string | null>(null);

  async function markPaid(id: string) {
    setMarking(id);
    try {
      await apiFetch("/api/v1/super/invoice/mark-paid", { method: "POST", body: JSON.stringify({ invoice_id: id }) });
      toast.success("Invoice settled — a suspended org is reactivated automatically");
      load();
    } catch (e: any) {
      toast.error(e.message || "Could not settle the invoice");
    } finally {
      setMarking(null);
    }
  }

  const load = useCallback(() => {
    apiFetch<SuperBillingData>("/api/v1/super/billing")
      .then(setData)
      .catch((e) => toast.error(e.message || "Failed to load platform billing"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  /** v90 — move an org to another plan / cycle (audits + invoices) */
  async function moveOrg(org: SuperSubRowVm, planId: string, cycle?: "monthly" | "yearly") {
    const nextCycle = cycle || org.cycle;
    const label = planId === "trial" ? "Trial (free)" : `${planId === "growth" ? "Growth" : "Enterprise"} (${nextCycle})`;
    if (!window.confirm(`Move ${org.org_name} to the ${label} plan? An invoice is issued for paid plans.`)) return;
    setBusyOrg(org.org_id);
    try {
      const next = await apiFetch<SuperBillingData>("/api/v1/super/billing", {
        method: "POST",
        body: JSON.stringify({ org_id: org.org_id, plan_id: planId, cycle: nextCycle }),
      });
      setData(next);
      toast.success(`${org.org_name} moved to the ${label} plan`);
    } catch (e: any) {
      toast.error(e.message || "Could not update the subscription");
    } finally {
      setBusyOrg(null);
    }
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

  const statusTone: Record<string, string> = {
    active: "bg-emerald-100 text-emerald-700",
    suspended: "bg-red-100 text-red-700",
  };

  return (
    <div>
      <SuperPageHeader title="Billings & Invoices" subtitle="Every organization's subscription, your costs & profit, and the full invoice book" icon={CreditCard} />

      {/* Stat cards */}
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Monthly recurring revenue</p>
            <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{usd(data.mrr_total)}</p>
            <p className="mt-1 text-xs text-muted-foreground">ARR {usd(data.arr_total)}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Paid subscriptions</p>
            <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{data.active_subs}</p>
            <p className="mt-1 text-xs text-muted-foreground">{data.orgs_total} organizations total</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trials</p>
            <p className="mt-2 text-3xl font-bold tracking-tight text-amber-600">{data.trials}</p>
            <p className="mt-1 text-xs text-muted-foreground">Trials convert to paid before the first invoice lands</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200/80">
          <CardContent className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Outstanding</p>
            <p className={cn("mt-2 text-3xl font-bold tracking-tight", data.outstanding_total > 0 ? "text-amber-600" : "text-slate-900")}>
              {usd(data.outstanding_total)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">unpaid invoices</p>
          </CardContent>
        </Card>
      </div>

      {/* Per-org subscriptions */}
      <Card className="mb-6 border-slate-200/80">
        <CardContent className="p-0">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold text-slate-900">Subscriptions by organization</p>
            <p className="text-xs text-muted-foreground">Move an organization to another plan or billing cycle — the change is audited and invoiced</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5">Organization</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5">Cycle</th>
                  <th className="px-4 py-2.5 text-right">MRR</th>
                  <th className="px-4 py-2.5">Renews</th>
                  <th className="px-4 py-2.5">Card</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.subs.map((org) => (
                  <tr key={org.org_id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900">{org.org_name}</p>
                      <p className="text-xs text-muted-foreground">{org.domain}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <Select
                        value={org.plan}
                        disabled={busyOrg === org.org_id}
                        onValueChange={(v) => moveOrg(org, v)}
                      >
                        <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="trial">Trial</SelectItem>
                          <SelectItem value="growth">Growth</SelectItem>
                          
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-2.5">
                      <Select
                        value={org.cycle}
                        disabled={busyOrg === org.org_id || org.plan === "trial"}
                        onValueChange={(v) => moveOrg(org, org.plan, v as "monthly" | "yearly")}
                      >
                        <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="yearly">Yearly</SelectItem>
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{usd(org.mrr)}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {format(new Date(org.renewal), "MMM d, yyyy")}
                      {org.plan === "trial" ? (
                        <span className={cn("mt-0.5 block text-[11px] font-bold", org.trial_ending_soon ? "text-rose-600" : "text-amber-600")}>
                          {org.trial_ending_soon ? "Trial ending soon" : `Trial ends in ${org.trial_days_left} days`}
                        </span>
                      ) : (
                        <span className="block text-[11px] text-muted-foreground">in {org.days_to_renewal} days</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", org.payment_on_file ? "text-emerald-700" : "text-amber-600")}>
                        <span className={cn("h-2 w-2 rounded-full", org.payment_on_file ? "bg-emerald-500" : "bg-amber-400")} />
                        {org.payment_on_file ? "On file" : "None"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", statusTone[org.status] || "bg-slate-100 text-slate-600")}>
                        {org.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* v170 — the owner's cost book, billing ke andar hi (profit yahi se dekho) */}
      <div className="mb-6 border-t border-slate-200 pt-6">
        <SuperCostBook />
      </div>

      {/* Invoice book */}
      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Invoices</p>
              <p className="text-xs text-muted-foreground">
                  {data.invoices.length} across all organizations · newest first ·{" "}
                  <span className="font-semibold text-amber-700">unpaid invoices auto-suspend the org 3 days past due</span>
                </p>
            </div>
            <div className="flex items-center gap-1.5">
              {(["all", "Paid", "Due", "Failed"] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setInvStatus(st)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-all",
                    invStatus === st ? "border-indigo-950 bg-indigo-950 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
                  )}
                >
                  {st === "all" ? "All" : st}
                </button>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!data.invoices.length}
              onClick={() =>
                downloadCsv("platform-invoices.csv", [
                  ["Invoice", "Organization", "Date", "Period", "Plan", "Cycle", "Amount", "Status"],
                  ...data.invoices.map((i) => [i.number, i.org_name, format(new Date(i.date), "MMM d, yyyy"), i.period, i.plan, i.cycle, i.amount, i.status]),
                ])
              }
            >
              <FileDown className="mr-2 h-4 w-4" />Export CSV
            </Button>
          </div>
          <div className="max-h-[440px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5">Organization</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Period</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(invStatus === "all" ? data.invoices : data.invoices.filter((i) => i.status === invStatus)).map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-800">{inv.number}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-700">{inv.org_name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{inv.date ? format(new Date(inv.date), "MMM d, yyyy") : "—"}</td>
                    <td className="px-4 py-2.5 text-slate-600">{inv.period}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <span className={cn("mr-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize", PLAN_TONE[inv.plan as SuperPlan] || "bg-slate-100 text-slate-600")}>
                        {inv.plan}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{inv.cycle}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900">{usd(inv.amount)}</td>
                    <td className="px-4 py-2.5">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", SUPER_INVOICE_TONE[inv.status] || "bg-slate-100 text-slate-600")}>
                        {inv.status}
                      </span>
                      {inv.status === "Failed" && (
                        <button
                          onClick={() => markPaid(inv.id)}
                          disabled={marking === inv.id}
                          className="ml-2 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                        >
                          {marking === inv.id ? "…" : "Mark paid"}
                        </button>
                      )}
                    </td>
                  </tr>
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

      <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" />
        Every plan move is recorded in the platform audit log with your name, the organization and the invoice number.
      </p>
    </div>
  );
}
