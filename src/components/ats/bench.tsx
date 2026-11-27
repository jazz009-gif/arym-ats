"use client";

// ARYM Bench — the freelance recruiter network (spec:
// docs/ARYM_Freelancer_Network_Spec_v1.md, FINAL 26-Nov). ONE component, two
// faces picked from the logged-in role:
//   • Manager / admin — invite freelancers (one-time password shown once),
//     share unfilled jobs to the network, accept / reject bench submissions
//     with the split agreement recorded.
//   • Freelancer (role="freelancer", a RESTRICTED org member) — the
//     network-shared job feed + their own submissions only. The backend
//     refuses a freelancer on every other endpoint, so this portal is all
//     they can reach.
// Money stays OFF-platform: ARYM only records the split — agency share is
// always 100 − freelancer %. Client names never reach the freelancer.

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch, ApiError, type AuthUser } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  Briefcase,
  Building2,
  Check,
  Copy,
  Inbox,
  Loader2,
  Mail,
  Network,
  Plus,
  Send,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ---------- API shapes (see backend app/routers/compat_v1.py bench section) ----------

interface BenchOverview {
  plan: string;
  seats: { used: number; cap: number | null };
  network_posts: { used: number; cap: number | null };
  submissions: { pending: number; accepted: number; rejected: number; total: number };
}

interface BenchFreelancer {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  is_active: boolean;
  created_at: string | null;
  last_login_at: string | null;
  submissions: number;
  accepted: number;
  last_submitted_at: string | null;
}

interface BenchJob {
  id: string;
  title: string;
  profession: string | null;
  location: string | null;
  status: string;
  network_visible: boolean;
  network_commission_pct: number | null;
  bench_submissions: number;
}

interface BenchFeedJob {
  id: string;
  title: string;
  profession: string | null;
  location: string | null;
  pay_band: string | null;
  description: string | null;
  commission_pct: number | null;
  posted_at: string | null;
}

interface BenchMyRow {
  id: string;
  job_id: string;
  job_title: string | null;
  job_location: string | null;
  candidate_name: string | null;
  stage: string;
  status: string;
  split_pct: number | null;
  agency_pct: number | null;
  submitted_at: string | null;
  last_activity_at: string | null;
}

interface BenchNote {
  id: string;
  note: string;
  user_name: string;
  user_role: string;
  created_at: string;
  note_type?: string | null;
}

interface BenchManagerRow {
  id: string;
  candidate_id: string;
  candidate_name: string | null;
  job_id: string;
  job_title: string | null;
  stage: string;
  status: string;
  created_at: string | null;
  freelancer_name: string | null;
  split_pct: number | null;
  split_agreed_by: string | null;
  split_agreed_at: string | null;
  activity_notes: BenchNote[];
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
  if (e instanceof ApiError) {
    if (e.status === 404) return "The Bench needs the FastAPI backend — set NEXT_PUBLIC_API_URL and restart (see LOCAL_SETUP.md).";
    return e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong";
}

// =====================================================================================
// Manager / admin console
// =====================================================================================

type ManagerTab = "submissions" | "freelancers" | "jobs";

function ManagerBench({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState<ManagerTab>("submissions");
  const [overview, setOverview] = useState<BenchOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const d = await apiFetch<BenchOverview>("/api/v1/bench/overview");
      setOverview(d);
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Network className="h-5 w-5 text-emerald-600" />
            ARYM Bench
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            The freelance recruiter network of {user.organization_name} — share unfilled jobs, invite freelancers,
            accept submissions with a split agreement.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold capitalize text-slate-600">
          {overview?.plan || "…"} plan
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</div>
      )}

      {/* stat cards */}
      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Pending review" value={overview.submissions.pending} icon={Inbox} tone="bg-amber-50 text-amber-700" />
          <StatCard label="Accepted" value={overview.submissions.accepted} icon={Check} tone="bg-emerald-50 text-emerald-700" />
          <StatCard
            label="Freelancer seats"
            value={overview.seats.cap === null ? `${overview.seats.used} / ∞` : `${overview.seats.used} / ${overview.seats.cap}`}
            icon={Users}
            tone="bg-slate-50 text-slate-700"
          />
          <StatCard
            label="Network posts"
            value={overview.network_posts.cap === null ? `${overview.network_posts.used} / ∞` : `${overview.network_posts.used} / ${overview.network_posts.cap}`}
            icon={Briefcase}
            tone="bg-blue-50 text-blue-700"
          />
        </div>
      )}

      {/* tabs */}
      <div className="flex gap-1.5 border-b border-slate-200 pb-px">
        {(
          [
            ["submissions", "Submissions", Inbox],
            ["freelancers", "Freelancers", Users],
            ["jobs", "Network Jobs", Briefcase],
          ] as [ManagerTab, string, React.ElementType][]
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "flex items-center gap-2 rounded-t-lg px-4 py-2 text-sm font-medium transition-colors",
              tab === key ? "border-b-2 border-emerald-600 text-emerald-700" : "text-slate-500 hover:text-slate-800"
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "submissions" && <ManagerSubmissions onChanged={loadOverview} />}
      {tab === "freelancers" && <ManagerFreelancers user={user} onChanged={loadOverview} />}
      {tab === "jobs" && <ManagerJobs onChanged={loadOverview} />}
    </div>
  );
}

function StatCard({ label, value, icon: Icon, tone }: { label: string; value: number | string; icon: React.ElementType; tone: string }) {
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
    </div>
  );
}

// ---- manager: the bench inbox (accept / reject) ----

function ManagerSubmissions({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<BenchManagerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<BenchManagerRow | null>(null);
  const [rejecting, setRejecting] = useState<BenchManagerRow | null>(null);
  const [splitInput, setSplitInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: BenchManagerRow[] }>("/api/v1/bench/submissions");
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

  const act = async (path: string, body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/bench/submissions/${path}`, { method: "POST", body: JSON.stringify(body) });
      await load();
      onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingRow />;
  if (error) return <ErrorRow message={error} />;
  if (rows.length === 0) {
    return (
      <EmptyRow
        icon={Inbox}
        title="No bench submissions yet"
        body="Share a job to the network (Network Jobs tab) — freelance recruiters will submit candidates here for review."
      />
    );
  }

  return (
    <>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{r.candidate_name || "—"}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  <Briefcase className="mr-1 inline h-3.5 w-3.5" />
                  {r.job_title || "—"}
                  {" • "}
                  <Mail className="mr-1 inline h-3.5 w-3.5" />
                  via {r.freelancer_name || "freelancer"}
                  {" • "}
                  {r.created_at ? new Date(r.created_at).toLocaleDateString() : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StageBadge stage={r.stage} />
                {r.split_pct !== null && r.split_pct !== undefined && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                    Split {r.split_pct}% freelancer / {Math.round((100 - Number(r.split_pct)) * 10) / 10}% agency
                  </span>
                )}
                {r.stage === "NEW" && r.status !== "withdrawn" && (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => {
                        setAccepting(r);
                        setSplitInput("");
                        setNoteInput("");
                      }}
                    >
                      <Check className="mr-1 h-4 w-4" /> Accept
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setRejecting(r)}>
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            </div>
            {r.activity_notes.length > 0 && (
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

      {/* Accept dialog — split % + optional note */}
      <Dialog open={!!accepting} onOpenChange={(o) => !o && setAccepting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Accept bench submission</DialogTitle>
            <DialogDescription>
              {accepting?.candidate_name} enters the agency pipeline (Externally Submitted). Record the freelancer&apos;s
              share — the agency keeps {splitInput ? `${Math.round((100 - Number(splitInput)) * 10) / 10}%` : "the rest"}.
              Payment happens OFF-platform; ARYM only keeps this ledger.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="bench-split">Freelancer split %</Label>
              <Input
                id="bench-split"
                type="number"
                min={1}
                max={100}
                placeholder="Job commission is used when left empty"
                value={splitInput}
                onChange={(e) => setSplitInput(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-accept-note">Note (optional)</Label>
              <Input id="bench-accept-note" value={noteInput} onChange={(e) => setNoteInput(e.target.value)} placeholder="Fee agreement reference…" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccepting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                if (!accepting) return;
                const body: Record<string, unknown> = {};
                if (splitInput.trim()) body.split_pct = Number(splitInput);
                if (noteInput.trim()) body.note = noteInput.trim();
                await act(`submissions/${accepting.id}/accept`, body);
                setAccepting(null);
              }}
            >
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Accept & record split
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject dialog — reason required-ish */}
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject bench submission</DialogTitle>
            <DialogDescription>
              {rejecting?.candidate_name} — tell {rejecting?.freelancer_name || "the freelancer"} why (they see it on
              their bench).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="bench-reject-note">Reason</Label>
            <Textarea id="bench-reject-note" rows={3} value={noteInput} onChange={(e) => setNoteInput(e.target.value)} placeholder="Not enough experience for this role…" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                if (!rejecting) return;
                await act(`submissions/${rejecting.id}/reject`, noteInput.trim() ? { note: noteInput.trim() } : {});
                setRejecting(null);
              }}
            >
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---- manager: freelancers (invite + deactivate) ----

function ManagerFreelancers({ user, onChanged }: { user: AuthUser; onChanged: () => void }) {
  const [rows, setRows] = useState<BenchFreelancer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [invited, setInvited] = useState<{ email: string; temp_password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: BenchFreelancer[] }>("/api/v1/bench/freelancers");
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

  return (
    <>
      <div className="flex justify-end">
        <Button
          onClick={() => {
            setInviting(true);
            setFirstName("");
            setLastName("");
            setEmail("");
          }}
        >
          <Plus className="mr-1 h-4 w-4" /> Invite freelancer
        </Button>
      </div>
      {loading ? (
        <LoadingRow />
      ) : error ? (
        <ErrorRow message={error} />
      ) : rows.length === 0 ? (
        <EmptyRow icon={Users} title="No freelancers yet" body="Invite your first freelance recruiter — they log in with the one-time password you share." />
      ) : (
        <div className="space-y-2">
          {rows.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">
                  {f.first_name} {f.last_name}
                  {!f.is_active && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Deactivated</span>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {f.email}
                  {f.last_login_at ? ` • last login ${new Date(f.last_login_at).toLocaleDateString()}` : " • never logged in"}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {f.submissions} submissions • {f.accepted} accepted
                </span>
                {f.is_active && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      if (!window.confirm(`Deactivate ${f.email}? Their session ends immediately and the seat frees up.`)) return;
                      try {
                        await apiFetch(`/api/v1/bench/freelancers/${f.id}`, { method: "DELETE" });
                        await load();
                        onChanged();
                      } catch (e) {
                        setError(errText(e));
                      }
                    }}
                  >
                    Deactivate
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {error && !loading && <ErrorRow message={error} />}

      {/* invite dialog */}
      <Dialog open={inviting} onOpenChange={setInviting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite a freelance recruiter</DialogTitle>
            <DialogDescription>
              An account is created under {user.organization_name || "your agency"} with the restricted freelancer
              role. Share the one-time password with them yourself — ARYM never emails it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="bench-fl-first">First name</Label>
                <Input id="bench-fl-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bench-fl-last">Last name</Label>
                <Input id="bench-fl-last" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-fl-email">Email</Label>
              <Input id="bench-fl-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="freelancer@example.com" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviting(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || !email.trim() || !firstName.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const out = await apiFetch<{ email: string; temp_password: string }>("/api/v1/bench/freelancers", {
                    method: "POST",
                    body: JSON.stringify({ email: email.trim(), first_name: firstName.trim(), last_name: lastName.trim() }),
                  });
                  setInvited({ email: out.email, temp_password: out.temp_password });
                  setInviting(false);
                  await load();
                  onChanged();
                } catch (e) {
                  setError(errText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Create account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* one-time password dialog */}
      <Dialog open={!!invited} onOpenChange={(o) => !o && setInvited(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Account created — share this once</DialogTitle>
            <DialogDescription>
              Login for <span className="font-semibold">{invited?.email}</span>. This password is NOT shown again.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm">{invited?.temp_password}</code>
            <Button
              variant="outline"
              size="icon"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(invited?.temp_password || "");
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch {
                  /* clipboard unavailable — the code is visible anyway */
                }
              }}
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setInvited(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---- manager: network jobs (share toggle + commission) ----

function ManagerJobs({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<BenchJob[]>([]);
  const [caps, setCaps] = useState<{ used: number; cap: number | null }>({ used: 0, cap: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pcts, setPcts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: BenchJob[]; network_posts: { used: number; cap: number | null } }>("/api/v1/bench/jobs");
      setRows(d.items);
      setCaps(d.network_posts);
      setPcts(Object.fromEntries(d.items.map((j) => [j.id, j.network_commission_pct === null ? "" : String(j.network_commission_pct)])));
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

  const patch = async (jobId: string, body: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/v1/bench/jobs/${jobId}/network`, { method: "PATCH", body: JSON.stringify(body) });
      await load();
      onChanged();
    } catch (e) {
      setError(errText(e));
      await load();
    }
  };

  if (loading) return <LoadingRow />;
  if (error && rows.length === 0) return <ErrorRow message={error} />;
  if (rows.length === 0) {
    return <EmptyRow icon={Briefcase} title="No jobs yet" body="Create jobs first — then share the unfilled ones to the bench." />;
  }

  return (
    <>
      {error && <ErrorRow message={error} />}
      <p className="text-sm text-muted-foreground">
        Network posts: <span className="font-semibold text-slate-700">{caps.used}</span>
        {caps.cap !== null ? ` of ${caps.cap}` : " (fair use)"} — freelancers see the shared jobs with the commission,
        never the client name.
      </p>
      <div className="space-y-2">
        {rows.map((j) => (
          <div key={j.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900">{j.title}</p>
              <p className="text-sm text-muted-foreground">
                {j.profession || "—"}
                {j.location ? ` • ${j.location}` : ""}
                {" • "}
                <span className={cn("font-medium", j.status === "open" ? "text-emerald-600" : "text-slate-400")}>{j.status}</span>
                {j.bench_submissions > 0 && ` • ${j.bench_submissions} bench submission${j.bench_submissions > 1 ? "s" : ""}`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1">
                <Input
                  className="h-9 w-24"
                  type="number"
                  min={1}
                  max={100}
                  placeholder="%"
                  value={pcts[j.id] ?? ""}
                  onChange={(e) => setPcts({ ...pcts, [j.id]: e.target.value })}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => patch(j.id, { network_visible: j.network_visible, network_commission_pct: pcts[j.id] === "" ? null : Number(pcts[j.id]) })}
                >
                  Save %
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500">Network</span>
                <Switch checked={j.network_visible} onCheckedChange={(on) => patch(j.id, { network_visible: on })} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// =====================================================================================
// Freelancer portal (role="freelancer" — the restricted face)
// =====================================================================================

type FreelancerTab = "feed" | "mine";

function FreelancerBench({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState<FreelancerTab>("feed");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Network className="h-5 w-5 text-emerald-600" />
          ARYM Bench
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Network-shared jobs of {user.organization_name} — submit strong candidates, track where they land. Candidate
          details stay private to the agency; the client names are confidential.
        </p>
      </div>

      <div className="flex gap-1.5 border-b border-slate-200 pb-px">
        {(
          [
            ["feed", "Job Feed", Briefcase],
            ["mine", "My Submissions", Send],
          ] as [FreelancerTab, string, React.ElementType][]
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "flex items-center gap-2 rounded-t-lg px-4 py-2 text-sm font-medium transition-colors",
              tab === key ? "border-b-2 border-emerald-600 text-emerald-700" : "text-slate-500 hover:text-slate-800"
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "feed" ? <FreelancerFeed /> : <FreelancerMine />}
    </div>
  );
}

function FreelancerFeed() {
  const [rows, setRows] = useState<BenchFeedJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<BenchFeedJob | null>(null);
  const [form, setForm] = useState({ first_name: "", last_name: "", email: "", phone: "", discipline: "", pay_expectation: "", resume_text: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: BenchFeedJob[] }>("/api/v1/bench/feed");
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

  return (
    <>
      {loading ? (
        <LoadingRow />
      ) : error ? (
        <ErrorRow message={error} />
      ) : rows.length === 0 ? (
        <EmptyRow icon={Inbox} title="No shared jobs right now" body="The agency hasn't shared any jobs to the bench yet — check back soon." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((j) => (
            <div key={j.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{j.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {j.profession || "—"}
                    {j.location ? ` • ${j.location}` : ""}
                  </p>
                </div>
                {j.commission_pct !== null && (
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    {j.commission_pct}% commission
                  </span>
                )}
              </div>
              {j.pay_band && (
                <p className="mt-2 text-sm text-slate-700">
                  <Building2 className="mr-1 inline h-3.5 w-3.5" />
                  Pay band: <span className="font-medium">{j.pay_band}</span>
                </p>
              )}
              {j.description && <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{j.description}</p>}
              <Button
                className="mt-3 w-full"
                onClick={() => {
                  setSubmitting(j);
                  setForm({ first_name: "", last_name: "", email: "", phone: "", discipline: j.profession || "", pay_expectation: "", resume_text: "", notes: "" });
                }}
              >
                <Send className="mr-1 h-4 w-4" /> Submit candidate
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* submit dialog — BASIC fields only; no sensitive vault fields by design */}
      <Dialog open={!!submitting} onOpenChange={(o) => !o && setSubmitting(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Submit candidate — {submitting?.title}</DialogTitle>
            <DialogDescription>
              Basic details only — the agency collects documents and sensitive data itself through its own secure flow.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bench-c-first">First name *</Label>
              <Input id="bench-c-first" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-c-last">Last name *</Label>
              <Input id="bench-c-last" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-c-email">Email *</Label>
              <Input id="bench-c-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-c-phone">Phone</Label>
              <Input id="bench-c-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-c-disc">Profession</Label>
              <Input id="bench-c-disc" value={form.discipline} onChange={(e) => setForm({ ...form, discipline: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bench-c-pay">Pay expectation</Label>
              <Input id="bench-c-pay" value={form.pay_expectation} onChange={(e) => setForm({ ...form, pay_expectation: e.target.value })} placeholder="e.g. $45/hr" />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="bench-c-resume">Resume summary</Label>
              <Textarea id="bench-c-resume" rows={4} value={form.resume_text} onChange={(e) => setForm({ ...form, resume_text: e.target.value })} placeholder="Years of experience, licenses, key skills…" />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="bench-c-notes">Notes</Label>
              <Textarea id="bench-c-notes" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Availability, start date…" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmitting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || !form.first_name.trim() || !form.last_name.trim() || !form.email.trim()}
              onClick={async () => {
                if (!submitting) return;
                setBusy(true);
                try {
                  await apiFetch("/api/v1/bench/submit", {
                    method: "POST",
                    body: JSON.stringify({ job_id: submitting.id, ...form }),
                  });
                  setSubmitting(null);
                  setDone(`Candidate submitted for "${submitting.title}" — the agency reviews it now.`);
                  await load();
                } catch (e) {
                  setError(errText(e));
                } finally {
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

      {/* success note */}
      <Dialog open={!!done} onOpenChange={(o) => !o && setDone(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Check className="h-5 w-5 text-emerald-600" /> Submitted
            </DialogTitle>
            <DialogDescription>{done}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setDone(null)}>OK</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function FreelancerMine() {
  const [rows, setRows] = useState<BenchMyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const d = await apiFetch<{ items: BenchMyRow[] }>("/api/v1/bench/my-submissions");
        setRows(d.items);
        setError(null);
      } catch (e) {
        setError(errText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) return <LoadingRow />;
  if (error) return <ErrorRow message={error} />;
  if (rows.length === 0) {
    return <EmptyRow icon={Send} title="No submissions yet" body="Submit your first candidate from the Job Feed tab." />;
  }

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="min-w-0">
            <p className="font-semibold text-slate-900">{r.candidate_name || "—"}</p>
            <p className="text-sm text-muted-foreground">
              <Briefcase className="mr-1 inline h-3.5 w-3.5" />
              {r.job_title || "—"}
              {r.job_location ? ` • ${r.job_location}` : ""}
              {" • submitted "}
              {r.submitted_at ? new Date(r.submitted_at).toLocaleDateString() : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {r.split_pct !== null && r.split_pct !== undefined && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                You {r.split_pct}% • Agency {r.agency_pct}%
              </span>
            )}
            <StageBadge stage={r.stage} />
          </div>
        </div>
      ))}
    </div>
  );
}

// =====================================================================================
// Shared bits + the role switch
// =====================================================================================

function LoadingRow() {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-10 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" /> Loading…
    </div>
  );
}

function ErrorRow({ message }: { message: string }) {
  return <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{message}</div>;
}

function EmptyRow({ icon: Icon, title, body }: { icon: React.ElementType; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center">
      <Icon className="h-8 w-8 text-slate-300" />
      <p className="font-semibold text-slate-700">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

/** The Bench view — picks the manager console or the freelancer portal from
 *  the logged-in role (the backend enforces the same split server-side). */
export function Bench() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === "freelancer" ? <FreelancerBench user={user} /> : <ManagerBench user={user} />;
}
