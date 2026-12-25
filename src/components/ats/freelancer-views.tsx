"use client";

// Bench v2 + v179 — the freelancer's three-tab portal (owner request):
//   • Dashboard — the earnings board (active / onboarding / offered / backed
//     out + everything else in review): "recruiter ka funnel chorke sub".
//   • Jobs — v179: the RECRUITER'S Jobs table minus Client + Bill Rate, with
//     the Agency Information + Point of Contact expanded row (instead of any
//     deal sheet) and the full recruiter action set (Email / Post / Copy /
//     Submit Candidate / Ask Question / Negotiate Weekly Gross). No claim
//     step — a slot is consumed by the freelancer's first submission.
//     The implementation lives in freelancer-jobs-list.tsx (additive file).
//   • Submissions — the manager-style stage view of MY rows (stage badge,
//     split, weekly earning, timeline).
// Data: /api/v1/network/* only — the backend refuses a freelancer on
// everything else, so this surface stays inside the bench contract.

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Loader2, Inbox, Briefcase } from "lucide-react";
import {
  BadgeCheck,
  ClipboardCheck,
  Clock,
  DollarSign,
  Tag,
  Undo2,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { FreelancerJobsList } from "@/components/ats/freelancer-jobs-list";

// ---------- API shapes (compat_v1 bench v2) ----------

interface MyStats {
  active: { count: number; weekly_earning: number };
  onboarding: { count: number; weekly_earning: number };
  offered: { count: number; weekly_earning: number };
  backed_out: { count: number; weekly_earning: number };
  in_review: { count: number; weekly_earning: number };
  total_weekly_earning: number;
  // v178 — the agency's record on me: agency name + the verified badge
  profile?: { agency_name: string | null; verified: boolean; paid_at: string | null } | null;
}

interface MyRow {
  id: string;
  candidate_name: string | null;
  job_title: string | null;
  job_location: string | null;
  stage: string;
  status: string;
  split_pct: number | null;
  weekly_gross: number | null;
  weekly_earning: number | null;
  activity_notes: { id: string; note: string; user_name: string; created_at: string }[];
  created_at: string | null;
  updated_at: string | null;
}

const STAGE_CLS: Record<string, string> = {
  NEW: "bg-slate-100 text-slate-700",
  REVIEW: "bg-blue-100 text-blue-700",
  APPROVED: "bg-emerald-100 text-emerald-700",
  FEEDBACK: "bg-amber-100 text-amber-700",
  INTERVIEW: "bg-violet-100 text-violet-700",
  OFFER: "bg-indigo-100 text-indigo-700",
  PLACED: "bg-emerald-600 text-white",
  REJECTED: "bg-red-100 text-red-700",
};

function StageBadge({ stage }: { stage: string }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STAGE_CLS[stage] || "bg-slate-100 text-slate-700")}>
      {stage}
    </span>
  );
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

function LoadingRow() {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-6 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" /> Loading…
    </div>
  );
}

function ErrorRow({ message }: { message: string }) {
  return <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{message}</div>;
}

function EmptyRow({ icon: Icon, title, body }: { icon: React.ElementType; title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <Icon className="mx-auto h-8 w-8 text-slate-300" />
      <p className="mt-2 font-semibold text-slate-900">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

function StatCard({ label, value, money, icon: Icon, tone }: {
  label: string;
  value: number;
  money?: number | null;
  icon: React.ElementType;
  tone: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2">
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", tone)}>
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <p className="text-lg font-bold leading-tight text-slate-900">{value}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      </div>
      {money != null && money > 0 && (
        <p className="mt-2 border-t border-slate-100 pt-2 text-sm font-bold text-emerald-700">
          ${money.toLocaleString()}<span className="text-xs font-medium text-muted-foreground">/wk yours</span>
        </p>
      )}
    </div>
  );
}

// =====================================================================================
// Dashboard — the earnings board (no recruiter funnel)
// =====================================================================================

export function FreelancerDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState<MyStats | null>(null);
  const [recent, setRecent] = useState<MyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [s, rows, prof] = await Promise.all([
          apiFetch<MyStats>("/api/v1/network/my-stats"),
          apiFetch<{ items: MyRow[] }>("/api/v1/network/my-submissions"),
          // v179 — the freelancer's own verification card (agency name + badge)
          apiFetch<{ profile: MyStats["profile"] }>("/api/v1/network/market-profile").catch(() => null),
        ]);
        setStats({ ...s, profile: prof?.profile ?? s.profile });
        setRecent(rows.items.slice(0, 5));
        setError(null);
      } catch (e) {
        setError(errText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          Welcome back, {user?.first_name || "Freelancer"}!
        </h2>
        <p className="text-sm text-muted-foreground">Your bench earnings — every placement, every week</p>
      </div>

      {error && <ErrorRow message={error} />}
      {loading && <LoadingRow />}

      {stats && (
        <>
          {/* hero earning card */}
          <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
                  <Wallet className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-3xl font-extrabold tracking-tight text-emerald-700">
                    ${stats.total_weekly_earning.toLocaleString()}
                    <span className="text-base font-semibold text-emerald-600/80">/wk</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    your weekly share — {stats.active.count} active placement{stats.active.count === 1 ? "" : "s"} earning now
                  </p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                weekly gross × your recorded split · updated live from the agency pipeline
              </p>
            </div>
          </div>

          {/* v178 — my market profile: the agency's record on me */}
          {stats.profile && (
            <div className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4",
              stats.profile.verified ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60",
            )}>
              <div className="flex items-center gap-3">
                <span className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-lg",
                  stats.profile.verified ? "bg-emerald-600 text-white" : "bg-amber-400 text-white",
                )}>
                  <BadgeCheck className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {stats.profile.agency_name || "Demo Healthcare Staffing"}
                    {stats.profile.verified && (
                      <span className="ml-2 inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                        <BadgeCheck className="mr-1 h-3 w-3" /> Verified
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {stats.profile.verified
                      ? `Payment received — the verified badge shows with every submission${stats.profile.paid_at ? ` since ${new Date(stats.profile.paid_at).toLocaleDateString()}` : ""}.`
                      : "Not verified yet — pay the agency to get the verified badge on your profile."}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* the board — everything EXCEPT the recruiter funnel */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <StatCard label="Active — earning now" value={stats.active.count} money={stats.active.weekly_earning} icon={DollarSign} tone="bg-emerald-50 text-emerald-700" />
            <StatCard label="Onboarding" value={stats.onboarding.count} money={stats.onboarding.weekly_earning} icon={ClipboardCheck} tone="bg-amber-50 text-amber-700" />
            <StatCard label="Offered" value={stats.offered.count} money={stats.offered.weekly_earning} icon={Tag} tone="bg-indigo-50 text-indigo-700" />
            <StatCard label="Backed out" value={stats.backed_out.count} icon={Undo2} tone="bg-red-50 text-red-700" />
            <StatCard label="Still in review" value={stats.in_review.count} icon={Clock} tone="bg-slate-50 text-slate-700" />
          </div>

          {/* recent rows */}
          {recent.length > 0 && (
            <div>
              <h3 className="mb-2 text-base font-bold text-slate-900">Latest submissions</h3>
              <div className="space-y-2">
                {recent.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{r.candidate_name || "—"}</p>
                      <p className="text-xs text-muted-foreground">{r.job_title || "—"}{r.job_location ? ` · ${r.job_location}` : ""}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.weekly_earning != null && r.weekly_earning > 0 && (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                          ${r.weekly_earning.toLocaleString()}/wk
                        </span>
                      )}
                      <StageBadge stage={r.stage} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// =====================================================================================
// Jobs — v179: the recruiter's table, minus Client + Bill Rate, with the
// Agency Information + Point of Contact expanded row and the full action set.
// The implementation lives in freelancer-jobs-list.tsx (additive file).
// =====================================================================================

export function FreelancerJobs() {
  return <FreelancerJobsList />;
}

// =====================================================================================
// Submissions — the manager-style stage view of MY rows
// =====================================================================================

export function FreelancerSubmissions() {
  const [rows, setRows] = useState<MyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const d = await apiFetch<{ items: MyRow[] }>("/api/v1/network/my-submissions");
        setRows(d.items);
      } catch (e) {
        setError(errText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <LoadingRow />;
  if (error) return <ErrorRow message={error} />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Inbox className="h-5 w-5 text-emerald-600" />
          Submissions
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Every candidate you submitted — the agency&apos;s stage workflow, your split and your weekly earning.
        </p>
      </div>

      {rows.length === 0 ? (
        <EmptyRow icon={Briefcase} title="No submissions yet" body="Submit a candidate from the Jobs tab — your rows and their stages appear here." />
      ) : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{r.candidate_name || "—"}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    <Briefcase className="mr-1 inline h-3.5 w-3.5" />
                    {r.job_title || "—"}
                    {r.job_location ? ` • ${r.job_location}` : ""}
                    {" • "}
                    {r.created_at ? new Date(r.created_at).toLocaleDateString() : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.weekly_earning != null && r.weekly_earning > 0 && (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                      you earn ${r.weekly_earning.toLocaleString()}/wk
                    </span>
                  )}
                  {r.split_pct !== null && r.split_pct !== undefined && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      split {r.split_pct}% / {Math.round((100 - Number(r.split_pct)) * 10) / 10}% agency
                    </span>
                  )}
                  <StageBadge stage={r.stage} />
                  {r.status === "withdrawn" && (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">withdrawn</span>
                  )}
                </div>
              </div>
              {r.activity_notes && r.activity_notes.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-2">
                  {r.activity_notes.slice(-2).map((n) => (
                    <p key={n.id} className="text-xs text-muted-foreground">
                      <span className="font-medium text-slate-600">{n.user_name}</span> — {n.note} (
                      {n.created_at ? new Date(n.created_at).toLocaleDateString() : ""})
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
