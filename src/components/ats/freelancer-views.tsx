"use client";

// Bench v2 — the freelancer's three-tab portal (owner request):
//   • Dashboard — the earnings board (active / onboarding / offered / backed
//     out + everything else in review): "recruiter ka funnel chorke sub".
//   • Jobs — the recruiter-style shared-jobs list; a job shows ONLY the weekly
//     pay and, below it, the client's notes. Side buttons: Ask Question (lands
//     on the poster's dashboard + bell), Negotiate Weekly Gross, Submit
//     Candidate.
//   • Submissions — the manager-style stage view of MY rows (stage badge,
//     split, weekly earning, timeline).
// Data: /api/v1/network/* only — the backend refuses a freelancer on
// everything else, so this surface stays inside the bench contract.

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock,
  DollarSign,
  HelpCircle,
  Inbox,
  Loader2,
  Send,
  Tag,
  Undo2,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ---------- API shapes (compat_v1 bench v2) ----------

interface MyStats {
  active: { count: number; weekly_earning: number };
  onboarding: { count: number; weekly_earning: number };
  offered: { count: number; weekly_earning: number };
  backed_out: { count: number; weekly_earning: number };
  in_review: { count: number; weekly_earning: number };
  total_weekly_earning: number;
}

interface BenchJob {
  id: string;
  title: string;
  description: string | null;
  profession: string | null;
  location: string | null;
  weekly_pay: string | null;
  client_name: string | null;
  client_notes: string | null;
  commission: string | null;
  posted_at: string | null;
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
        const [s, rows] = await Promise.all([
          apiFetch<MyStats>("/api/v1/network/my-stats"),
          apiFetch<{ items: MyRow[] }>("/api/v1/network/my-submissions"),
        ]);
        setStats(s);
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
// Jobs — recruiter-style feed; weekly pay + client notes + 3 side buttons
// =====================================================================================

export function FreelancerJobs() {
  const [rows, setRows] = useState<BenchJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [questionJob, setQuestionJob] = useState<BenchJob | null>(null);
  const [negotiateJob, setNegotiateJob] = useState<BenchJob | null>(null);
  const [submitJob, setSubmitJob] = useState<BenchJob | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: BenchJob[]; total: number }>("/api/v1/network/jobs");
      setRows(d.items);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const done = (msg: string) => {
    setQuestionJob(null);
    setNegotiateJob(null);
    setSubmitJob(null);
    setFlash(msg);
    setTimeout(() => setFlash(null), 5000);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Briefcase className="h-5 w-5 text-emerald-600" />
          Jobs
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Jobs shared with you by the agency — weekly pay and the client&apos;s notes. Ask a question, negotiate the
          weekly gross, or submit a candidate.
        </p>
      </div>

      {flash && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Check className="h-4 w-4" /> {flash}
        </div>
      )}
      {error && <ErrorRow message={error} />}
      {loading && <LoadingRow />}
      {!loading && !error && rows.length === 0 && (
        <EmptyRow icon={Briefcase} title="No shared jobs right now" body="When the agency shares an unfilled job with you, it appears here." />
      )}

      <div className="space-y-2">
        {rows.map((j) => {
          const isOpen = expanded === j.id;
          return (
            <div key={j.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              {/* recruiter-style row */}
              <button
                onClick={() => setExpanded(isOpen ? null : j.id)}
                className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{j.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {[j.profession, j.location].filter(Boolean).join(" • ") || "—"}
                    {j.posted_at ? ` • posted ${new Date(j.posted_at).toLocaleDateString()}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {j.commission && (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">{j.commission}</span>
                  )}
                  {j.weekly_pay && (
                    <span className="rounded-lg bg-slate-100 px-3 py-1 text-sm font-bold text-slate-900">{j.weekly_pay}</span>
                  )}
                  <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform", isOpen && "rotate-180")} />
                </div>
              </button>

              {/* expanded: weekly pay + client notes LEFT, action buttons SIDE */}
              {isOpen && (
                <div className="grid gap-4 border-t border-slate-100 px-4 py-4 lg:grid-cols-[1fr_auto]">
                  <div className="min-w-0 space-y-3">
                    {j.description && <p className="text-sm leading-relaxed text-slate-700">{j.description}</p>}

                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700/80">Weekly pay</p>
                      <p className="mt-1 text-2xl font-extrabold text-emerald-700">{j.weekly_pay || "—"}</p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <Building2 className="h-3.5 w-3.5" /> Client notes
                        {j.client_name ? <span className="font-bold normal-case text-slate-700">· {j.client_name}</span> : null}
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-sm text-slate-700">
                        {j.client_notes || "No notes from the client yet."}
                      </p>
                    </div>
                  </div>

                  {/* the three side buttons */}
                  <div className="flex flex-row gap-2 lg:flex-col lg:justify-start">
                    <Button variant="outline" className="flex-1 lg:flex-none" onClick={() => setQuestionJob(j)}>
                      <HelpCircle className="mr-1.5 h-4 w-4" /> Ask Question
                    </Button>
                    <Button variant="outline" className="flex-1 lg:flex-none" onClick={() => setNegotiateJob(j)}>
                      <DollarSign className="mr-1.5 h-4 w-4" /> Negotiate Weekly Gross
                    </Button>
                    <Button className="flex-1 lg:flex-none" onClick={() => setSubmitJob(j)}>
                      <Send className="mr-1.5 h-4 w-4" /> Submit Candidate
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {questionJob && (
        <QuestionDialog
          job={questionJob}
          onClose={() => setQuestionJob(null)}
          onDone={() => done("Question sent — the agency's answer lands in your notifications.")}
        />
      )}
      {negotiateJob && (
        <NegotiateDialog
          job={negotiateJob}
          onClose={() => setNegotiateJob(null)}
          onDone={() => done("Negotiation sent — the agency will accept or decline from their dashboard.")}
        />
      )}
      {submitJob && (
        <SubmitCandidateDialog
          job={submitJob}
          onClose={() => setSubmitJob(null)}
          onDone={() => {
            done("Candidate submitted — track it under Submissions.");
            void load();
          }}
        />
      )}
    </div>
  );
}

function QuestionDialog({ job, onClose, onDone }: { job: BenchJob; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask a question — {job.title}</DialogTitle>
          <DialogDescription>
            Your question goes straight to the admin who posted this job — it shows on their dashboard and their
            notifications. The answer lands in YOUR notifications.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. Is the housing stipend on top of the weekly gross?"
        />
        {error && <ErrorRow message={error} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || !text.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await apiFetch(`/api/v1/network/jobs/${job.id}/questions`, {
                  method: "POST",
                  body: JSON.stringify({ question: text.trim() }),
                });
                onDone();
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Send question
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NegotiateDialog({ job, onClose, onDone }: { job: BenchJob; onClose: () => void; onDone: () => void }) {
  const [proposed, setProposed] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Negotiate weekly gross — {job.title}</DialogTitle>
          <DialogDescription>
            Posted weekly gross is {job.weekly_pay || "—"} — propose your number. The admin who posted the job accepts
            or declines from their dashboard.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="neg-proposed">Your proposed weekly gross</Label>
            <Input id="neg-proposed" value={proposed} onChange={(e) => setProposed(e.target.value)} placeholder="e.g. $2,600/wk" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="neg-note">Why (optional)</Label>
            <Textarea id="neg-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Candidate experience, competing offers…" />
          </div>
        </div>
        {error && <ErrorRow message={error} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || !proposed.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await apiFetch(`/api/v1/network/jobs/${job.id}/negotiate`, {
                  method: "POST",
                  body: JSON.stringify({ proposed_weekly_gross: proposed.trim(), note: note.trim() || null }),
                });
                onDone();
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Send negotiation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SubmitCandidateDialog({ job, onClose, onDone }: { job: BenchJob; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    discipline: job.profession || "",
    specialty: "",
    city: "",
    state: "",
    notes: "",
    resume_file_name: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Submit candidate — {job.title}</DialogTitle>
          <DialogDescription>
            Basic fields only — the sensitive vault is never touched. The agency reviews it on the normal pipeline and
            every stage move lands in your notifications.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="fsc-first">First name *</Label>
            <Input id="fsc-first" value={form.first_name} onChange={set("first_name")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-last">Last name</Label>
            <Input id="fsc-last" value={form.last_name} onChange={set("last_name")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-email">Email</Label>
            <Input id="fsc-email" type="email" value={form.email} onChange={set("email")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-phone">Phone</Label>
            <Input id="fsc-phone" value={form.phone} onChange={set("phone")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-discipline">Discipline</Label>
            <Input id="fsc-discipline" value={form.discipline} onChange={set("discipline")} placeholder="RN / PT / CNA…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-specialty">Specialty</Label>
            <Input id="fsc-specialty" value={form.specialty} onChange={set("specialty")} placeholder="ICU / Med-Surg…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-city">City</Label>
            <Input id="fsc-city" value={form.city} onChange={set("city")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-state">State</Label>
            <Input id="fsc-state" value={form.state} onChange={set("state")} placeholder="CA" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="fsc-resume">Resume file name</Label>
            <Input id="fsc-resume" value={form.resume_file_name} onChange={set("resume_file_name")} placeholder="kiran-resume.pdf" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="fsc-notes">Notes</Label>
            <Textarea id="fsc-notes" rows={2} value={form.notes} onChange={set("notes")} />
          </div>
        </div>
        {error && <ErrorRow message={error} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || !form.first_name.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await apiFetch(`/api/v1/network/jobs/${job.id}/submit`, { method: "POST", body: JSON.stringify(form) });
                onDone();
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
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
        <EmptyRow icon={Inbox} title="No submissions yet" body="Submit a candidate from the Jobs tab — your rows and their stages appear here." />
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
