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
import { useAppStore } from "@/lib/app-store";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Loader2, Inbox, Briefcase, Wallet, UserRound, ArrowRight } from "lucide-react";
import { BadgeCheck, ClipboardCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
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
  // v178 — the agency's record on me: agency name + the verified badge.
  // v182 — payout_details rides along from /network/market-profile so the
  // Profile card on the board can show "Saved / Not set".
  profile?: {
    agency_name: string | null;
    verified: boolean;
    paid_at: string | null;
    payout_details?: string | null;
  } | null;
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
  // v183 — the resume-approval gate + the rest-of-documents stage
  resume_file_name?: string | null;
  resume_approved?: boolean;
  market_documents?: { certificates?: string[]; references?: string[]; other?: string[] } | null;
  created_at: string | null;
  updated_at: string | null;
}

const STAGE_CLS: Record<string, string> = {
  NEW: "bg-slate-100 text-slate-700",
  REVIEW: "bg-blue-100 text-blue-700",
  APPROVED: "bg-violet-100 text-violet-800",
  FEEDBACK: "bg-amber-100 text-amber-700",
  INTERVIEW: "bg-violet-100 text-violet-700",
  OFFER: "bg-indigo-100 text-indigo-700",
  PLACED: "bg-violet-700 text-white",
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

// =====================================================================================
// Dashboard — v182 the ADMIN-STYLE board ("jese admin ka dashboard h wesa
// freelancer me krde"): the recruiter dashboard's four clickable stage cards
// in ONE row — Placements / Earnings / Market / Profile — each with its
// mini-stat rows, then the latest-submissions panel. The recruiter funnel
// itself stays out by design ("recruiter ka funnel chorke sub").
// =====================================================================================

interface MarketJobLite {
  slots_left?: number;
}

function money0(n: number): string {
  return `$${Math.round(n).toLocaleString()}`;
}

/** The recruiter dashboard's stage card, reused as-is for the bench board. */
function BoardCard({ bg, iconCls, icon: Icon, badge, label, description, onClick, children }: {
  bg: string;
  iconCls: string;
  icon: React.ElementType;
  badge: React.ReactNode;
  label: string;
  description: string;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Card className={cn("premium-card border cursor-pointer transition-all hover:shadow-md", bg)} onClick={onClick}>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg shadow-sm", iconCls)}>
            <Icon className="h-4 w-4" />
          </div>
          {badge}
        </div>
        <div className="mt-2">
          <p className="text-base font-bold text-slate-900">{label}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{description}</p>
        </div>
        {children && <div className="mt-3 space-y-1 border-t border-slate-200/70 pt-2.5">{children}</div>}
      </CardContent>
    </Card>
  );
}

function MiniRow({ label, value, onClick }: { label: string; value: React.ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-white"
    >
      <span className="text-[11px] font-medium text-slate-600">{label}</span>
      <span className="text-xs font-bold text-slate-800">{value}</span>
    </button>
  );
}

export function FreelancerDashboard() {
  const { user } = useAuth();
  const navigate = useAppStore((s) => s.navigate);
  const [stats, setStats] = useState<MyStats | null>(null);
  const [market, setMarket] = useState<{ open: number; slotsLeft: number }>({ open: 0, slotsLeft: 0 });
  const [rowCount, setRowCount] = useState(0);
  const [recent, setRecent] = useState<MyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [s, rows, prof, mj] = await Promise.all([
          apiFetch<MyStats>("/api/v1/network/my-stats"),
          apiFetch<{ items: MyRow[] }>("/api/v1/network/my-submissions"),
          // v179 — the freelancer's own verification card (agency name + badge)
          apiFetch<{ profile: MyStats["profile"] }>("/api/v1/network/market-profile").catch(() => null),
          // v182 — the market row for the board's Market card
          apiFetch<{ items: MarketJobLite[] }>("/api/v1/network/market-jobs").catch(() => null),
        ]);
        setStats({ ...s, profile: prof?.profile ?? s.profile });
        setMarket({
          open: mj?.items.length ?? 0,
          slotsLeft: (mj?.items ?? []).reduce((n, j) => n + Math.max(0, j.slots_left ?? 0), 0),
        });
        setRowCount(rows.items.length);
        setRecent(rows.items.slice(0, 5));
        setError(null);
      } catch (e) {
        setError(errText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const goSubs = () => navigate("submissions");
  const profile = stats?.profile ?? null;
  const payoutSet = !!profile?.payout_details;

  return (
    <div className="space-y-6">
      {/* Welcome header — the recruiter dashboard's shape */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          Welcome back, {user?.first_name || "Freelancer"}!
        </h2>
        <p className="text-sm text-muted-foreground">Your bench at a glance — earnings, the market and your rows</p>
      </div>

      {error && <ErrorRow message={error} />}
      {loading && <LoadingRow />}

      {stats && (
        <>
          {/* Four clickable stage cards in ONE row — Placements → Earnings → Market → Profile */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <BoardCard
              bg="bg-violet-50 border-violet-200"
              iconCls="bg-violet-700 text-white"
              icon={ClipboardCheck}
              badge={<Badge variant="secondary" className="bg-white text-lg font-bold shadow-sm">{stats.active.count}</Badge>}
              label="Active placements"
              description="earning this week — your live rows"
              onClick={goSubs}
            >
              <MiniRow label="Onboarding" value={stats.onboarding.count} onClick={goSubs} />
              <MiniRow label="Offered" value={stats.offered.count} onClick={goSubs} />
              <MiniRow label="In review" value={stats.in_review.count} onClick={goSubs} />
              <MiniRow label="Backed out" value={stats.backed_out.count} onClick={goSubs} />
            </BoardCard>

            <BoardCard
              bg="bg-amber-50 border-amber-200"
              iconCls="bg-amber-500 text-white"
              icon={Wallet}
              badge={<Badge variant="secondary" className="bg-white text-sm font-bold text-violet-800 shadow-sm">{money0(stats.total_weekly_earning)}/wk</Badge>}
              label="Weekly earning"
              description="gross × your recorded split, live"
              onClick={goSubs}
            >
              <MiniRow label="Active — earning now" value={`${money0(stats.active.weekly_earning)}/wk`} onClick={goSubs} />
              <MiniRow label="Onboarding" value={`${money0(stats.onboarding.weekly_earning)}/wk`} onClick={goSubs} />
              <MiniRow label="Offered" value={`${money0(stats.offered.weekly_earning)}/wk`} onClick={goSubs} />
            </BoardCard>

            <BoardCard
              bg="bg-blue-50 border-blue-200"
              iconCls="bg-blue-600 text-white"
              icon={Briefcase}
              badge={<Badge variant="secondary" className="bg-white text-lg font-bold shadow-sm">{market.open}</Badge>}
              label="Market jobs"
              description="shared with the bench right now"
              onClick={() => navigate("jobs")}
            >
              <MiniRow label="Slots open" value={market.slotsLeft} onClick={() => navigate("jobs")} />
              <MiniRow label="My submissions" value={rowCount} onClick={goSubs} />
            </BoardCard>

            <BoardCard
              bg="bg-violet-50 border-violet-200"
              iconCls="bg-violet-600 text-white"
              icon={UserRound}
              badge={
                profile?.verified ? (
                  <Badge className="bg-violet-700 text-[11px] font-bold text-white shadow-sm">
                    <BadgeCheck className="mr-1 h-3 w-3" /> Verified
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="bg-white text-[11px] font-bold text-amber-600 shadow-sm">Not yet</Badge>
                )
              }
              label="Agency profile"
              description={profile?.agency_name || "your verified badge & payouts"}
              onClick={() => navigate("freelancer-settings")}
            >
              <MiniRow label="Payment verified" value={profile?.verified ? "Yes" : "Pending"} onClick={() => navigate("freelancer-settings")} />
              <MiniRow label="Payout details" value={payoutSet ? "Saved" : "Not set"} onClick={() => navigate("freelancer-settings")} />
            </BoardCard>
          </div>

          {/* latest rows — the shared-panel slot under the card row */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Latest submissions</h3>
              <button
                type="button"
                onClick={goSubs}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-800 hover:underline"
              >
                View all <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            {recent.length === 0 ? (
              <EmptyRow
                icon={Briefcase}
                title="No submissions yet"
                body="Open the Jobs tab, pick a job with free slots and submit your first candidate."
              />
            ) : (
              <div className="space-y-2">
                {recent.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{r.candidate_name || "—"}</p>
                      <p className="text-xs text-muted-foreground">{r.job_title || "—"}{r.job_location ? ` · ${r.job_location}` : ""}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.weekly_earning != null && r.weekly_earning > 0 && (
                        <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-bold text-violet-800">
                          ${r.weekly_earning.toLocaleString()}/wk
                        </span>
                      )}
                      <StageBadge stage={r.stage} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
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

/* v183 — the rest-of-documents stage: after the agency approves the resume,
   the freelancer uploads certificates / references / anything else the
   agency asked for. File NAMES ride the market contract; nothing else is
   collected ("uska naam nahi jayega"). */
function DocumentsPanel({ submissionId, resume, docs }: {
  submissionId: string;
  resume: string | null;
  docs: { certificates?: string[]; references?: string[]; other?: string[] } | null;
}) {
  const [state, setState] = useState({
    certificates: docs?.certificates || [],
    references: docs?.references || [],
    other: docs?.other || [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploadRow = (kind: "certificates" | "references" | "other", label: string) => (
    <label className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs">
      <span className="font-semibold text-slate-700">{label}</span>
      <input
        type="file"
        multiple
        className="ml-auto max-w-[55%] text-[11px] text-slate-500 file:mr-2 file:rounded-md file:border-0 file:bg-violet-50 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-violet-800 hover:file:bg-violet-100"
        onChange={(e) => {
          const names = Array.from(e.target.files || []).map((f) => f.name);
          if (names.length) setState((s) => ({ ...s, [kind]: [...s[kind], ...names] }));
        }}
      />
    </label>
  );
  const attached = state.certificates.length + state.references.length + state.other.length;
  return (
    <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-violet-800">
          <ClipboardCheck className="h-3.5 w-3.5" /> Resume approved — upload the rest of the documents
        </p>
        {resume && <span className="truncate text-[11px] text-slate-500">resume: {resume}</span>}
      </div>
      <div className="mt-2 space-y-1.5">
        {uploadRow("certificates", "Certificates")}
        {uploadRow("references", "References")}
        {uploadRow("other", "Anything else the agency asked for")}
      </div>
      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      <Button
        size="sm" className="mt-2 h-8 bg-violet-700 text-white hover:bg-violet-800"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const d = await apiFetch<{ market_documents: typeof state }>(
              `/api/v1/network/submissions/${submissionId}/market-documents`,
              { method: "POST", body: JSON.stringify(state) },
            );
            setState({
              certificates: d.market_documents?.certificates || [],
              references: d.market_documents?.references || [],
              other: d.market_documents?.other || [],
            });
            toast.success("Documents uploaded — the agency can see them now.");
          } catch (e) {
            setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Upload failed");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
        Save documents
      </Button>
      {attached > 0 && (
        <p className="mt-1.5 text-[11px] text-slate-600">
          {state.certificates.length} certificate(s) · {state.references.length} reference(s) ·{" "}
          {state.other.length} other — attached
        </p>
      )}
    </div>
  );
}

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
          <Inbox className="h-5 w-5 text-violet-700" />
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
                    <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-bold text-violet-800">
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
              {/* v183 — the resume-approval gate: approved → the documents
                  stage opens; otherwise the freelancer sees the wait state */}
              {r.resume_approved ? (
                <DocumentsPanel submissionId={r.id} resume={r.resume_file_name ?? null} docs={r.market_documents ?? null} />
              ) : (
                <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-muted-foreground">
                  Resume under review — the rest of the documents unlock once the agency approves it.
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
