"use client";

// ARYM Bench — the freelance recruiter network (spec:
// docs/ARYM_Freelancer_Network_Spec_v1.md, FINAL 26-Nov). ONE component, two
// faces picked from the logged-in role:
//   • Manager / admin — invite freelancers (one-time password shown once),
//     share unfilled jobs to the network, and review bench submissions via
//     the EXISTING stage workflow + the split agreement.
//   • Freelancer (role="freelancer", a restricted org member) — the
//     network-shared job feed + their own submissions only.
// Data layer uses ONLY the spec v1 endpoints:
//   GET/POST /manager/network/freelancers · POST /jobs/{id}/network ·
//   GET /network/jobs · POST /network/jobs/{job_id}/submit ·
//   GET /network/my-submissions · PATCH /submissions/{id}/split ·
//   PATCH /submissions/{id}/stage · POST /submissions/{id}/notes.
// Money stays OFF-platform: ARYM only records the split — agency share is
// always 100 − freelancer %. Client names never reach the freelancer.

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
// v178 — the claimer's live profile card (bench-inbox shares it)
import { FreelancerProfileCard } from "@/components/ats/bench-inbox";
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
  ChevronDown,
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

// ---------- API shapes (backend app/routers/compat_v1.py — ARYM Bench spec v1) ----------

interface NetworkFreelancer {
  id: string;
  name: string;
  email: string;
  submissions_count: number;
  invited_at: string | null;
}

interface NetworkJobRow {
  id: string;
  title: string;
  profession: string | null;
  location: string | null;
  status: string;
  network_visible: boolean;
  network_commission: string;
}

interface NetworkFeedJob {
  id: string;
  title: string;
  description: string | null;
  profession: string | null;
  location: string | null;
  pay_rate: string | null;
  commission: string | null;
  posted_at: string | null;
}

interface NetworkMyRow {
  id: string;
  candidate_name: string | null;
  job_title: string | null;
  job_location: string | null;
  stage: string;
  status: string;
  created_at: string | null;
  updated_at: string | null;
}

// the stage-list row (submitted-list) filtered to source=freelancer
interface NetworkManagerRow {
  id: string;
  candidate_name: string | null;
  job_title: string | null;
  job_location: string | null;
  stage: string;
  status: string;
  source: string | null;
  // v178 — the submitting freelancer's user id → the live profile card
  recruiter_id: string | null;
  split_pct: number | null;
  created_at: string | null;
  activity_notes: { id: string; note: string; user_name: string; created_at: string }[];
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
    if (e.status === 404) return "The network needs the FastAPI backend — set NEXT_PUBLIC_API_URL and restart (see LOCAL_SETUP.md).";
    return e.message;
  }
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

// =====================================================================================
// Manager / admin console
// =====================================================================================

type ManagerTab = "submissions" | "freelancers" | "jobs";

function ManagerConsole({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState<ManagerTab>("submissions");
  const [stats, setStats] = useState<{ freelancers: number; shared: number; pending: number; placed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const [fl, jobs, submitted, placement] = await Promise.all([
        apiFetch<{ total: number }>("/api/v1/manager/network/freelancers"),
        apiFetch<{ items: NetworkJobRow[] }>("/api/v1/jobs?page_size=200"),
        apiFetch<{ items: (NetworkManagerRow & { category: string })[] }>("/api/v1/submissions/submitted-list?page_size=500"),
        apiFetch<{ items: (NetworkManagerRow & { category: string })[] }>("/api/v1/submissions/placement-list?page_size=500"),
      ]);
      const bench = [...submitted.items, ...placement.items].filter((x) => (x.source || "").toLowerCase() === "freelancer");
      setStats({
        freelancers: fl.total,
        shared: jobs.items.filter((j) => j.network_visible).length,
        pending: bench.filter((x) => x.stage === "NEW").length,
        placed: bench.filter((x) => x.stage === "PLACED").length,
      });
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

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
            review submissions with a split agreement.
          </p>
        </div>
      </div>

      {error && <ErrorRow message={error} />}

      {/* stat cards */}
      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Pending review" value={stats.pending} icon={Inbox} tone="bg-amber-50 text-amber-700" />
          <StatCard label="Placed via bench" value={stats.placed} icon={Check} tone="bg-emerald-50 text-emerald-700" />
          <StatCard label="Freelancers" value={stats.freelancers} icon={Users} tone="bg-slate-50 text-slate-700" />
          <StatCard label="Shared jobs" value={stats.shared} icon={Briefcase} tone="bg-blue-50 text-blue-700" />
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

      {tab === "submissions" && <ManagerSubmissions onChanged={loadStats} />}
      {tab === "freelancers" && <ManagerFreelancers onChanged={loadStats} />}
      {tab === "jobs" && <ManagerJobs onChanged={loadStats} />}
    </div>
  );
}

// ---- manager: the bench inbox — review on the EXISTING stage workflow ----

function ManagerSubmissions({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<NetworkManagerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<NetworkManagerRow | null>(null);
  const [rejecting, setRejecting] = useState<NetworkManagerRow | null>(null);
  const [splitInput, setSplitInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [busy, setBusy] = useState(false);
  // v178 — which row's freelancer profile is expanded
  const [profileForRow, setProfileForRow] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: NetworkManagerRow[] }>("/api/v1/submissions/submitted-list?page_size=500");
      // bench rows only — the candidate was created by a freelance recruiter
      setRows(d.items.filter((x) => (x.source || "").toLowerCase() === "freelancer"));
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

  const moveStage = async (id: string, stage: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/submissions/${id}/stage`, { method: "PATCH", body: JSON.stringify({ stage }) });
      await load();
      onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const recordSplit = async (id: string, split_pct: number) => {
    await apiFetch(`/api/v1/submissions/${id}/split`, { method: "PATCH", body: JSON.stringify({ split_pct }) });
  };

  const addNote = async (id: string, note: string) => {
    if (!note.trim()) return;
    await apiFetch(`/api/v1/submissions/${id}/notes`, { method: "POST", body: JSON.stringify({ note: note.trim() }) });
  };

  if (loading) return <LoadingRow />;
  if (error && rows.length === 0) return <ErrorRow message={error} />;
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
                  via freelancer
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
                {r.stage !== "NEW" && r.stage !== "REJECTED" && (
                  <Button size="sm" variant="outline" onClick={() => setAccepting(r)}>
                    Record split
                  </Button>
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
            {/* v178 — the freelancer's live profile: active candidates /
                packets / response rate + the paid→verified action */}
            {r.recruiter_id && (
              <div className="mt-2">
                <button
                  onClick={() => setProfileForRow(profileForRow === r.id ? null : r.id)}
                  className="flex items-center gap-1 px-1 py-0.5 text-xs font-semibold text-slate-500 hover:text-slate-700"
                >
                  <ChevronDown className={cn("h-3 w-3 transition-transform", profileForRow === r.id && "rotate-180")} />
                  Freelancer profile
                </button>
                {profileForRow === r.id && <FreelancerProfileCard userId={r.recruiter_id} />}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Accept / split dialog — stage move + split % + optional note */}
      <Dialog open={!!accepting} onOpenChange={(o) => !o && setAccepting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Accept bench submission</DialogTitle>
            <DialogDescription>
              {accepting?.candidate_name} moves to APPROVED on the normal pipeline. Record the freelancer&apos;s
              share — the agency keeps {splitInput ? `${Math.round((100 - Number(splitInput)) * 10) / 10}%` : "the rest"}.
              Payment happens OFF-platform; ARYM only keeps this ledger.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="network-split">Freelancer split %</Label>
              <Input
                id="network-split"
                type="number"
                min={1}
                max={99}
                placeholder="1–99 — leave empty to skip for now"
                value={splitInput}
                onChange={(e) => setSplitInput(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="network-accept-note">Note (optional)</Label>
              <Input id="network-accept-note" value={noteInput} onChange={(e) => setNoteInput(e.target.value)} placeholder="Fee agreement reference…" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccepting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || !accepting}
              onClick={async () => {
                if (!accepting) return;
                setBusy(true);
                try {
                  if (accepting.stage === "NEW") await moveStageSilent(accepting.id, "APPROVED");
                  if (splitInput.trim()) await recordSplit(accepting.id, Number(splitInput));
                  if (noteInput.trim()) await addNote(accepting.id, noteInput);
                  await load();
                  onChanged();
                } catch (e) {
                  setError(errText(e));
                } finally {
                  setBusy(false);
                  setAccepting(null);
                }
              }}
            >
              {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {accepting?.stage === "NEW" ? "Accept & record split" : "Record split"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject dialog — reason becomes the submission note */}
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject bench submission</DialogTitle>
            <DialogDescription>
              {rejecting?.candidate_name} — the reason is recorded as a note the freelancer&apos;s agency sees on the row.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="network-reject-note">Reason</Label>
            <Textarea id="network-reject-note" rows={3} value={noteInput} onChange={(e) => setNoteInput(e.target.value)} placeholder="Not enough experience for this role…" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy || !rejecting}
              onClick={async () => {
                if (!rejecting) return;
                setBusy(true);
                try {
                  await apiFetch(`/api/v1/submissions/${rejecting.id}/stage`, {
                    method: "PATCH",
                    body: JSON.stringify({ stage: "REJECTED" }),
                  });
                  if (noteInput.trim()) await addNote(rejecting.id, noteInput);
                  await load();
                  onChanged();
                } catch (e) {
                  setError(errText(e));
                } finally {
                  setBusy(false);
                  setRejecting(null);
                }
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

  // stage move without touching the loading state — used inside dialogs
  async function moveStageSilent(id: string, stage: string) {
    await apiFetch(`/api/v1/submissions/${id}/stage`, { method: "PATCH", body: JSON.stringify({ stage }) });
  }
}

// ---- manager: freelancers (invite — one-time password) ----

function ManagerFreelancers({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<NetworkFreelancer[]>([]);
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
      const d = await apiFetch<{ items: NetworkFreelancer[]; total: number }>("/api/v1/manager/network/freelancers");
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
        <EmptyRow
          icon={Users}
          title="No freelancers yet"
          body="Invite a freelance recruiter — they get a one-time password and see only the jobs you share to the network."
        />
      ) : (
        <div className="space-y-2">
          {rows.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{f.name || f.email}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{f.email}</p>
              </div>
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {f.submissions_count} submission{f.submissions_count === 1 ? "" : "s"}
                </span>
                <span>invited {f.invited_at ? new Date(f.invited_at).toLocaleDateString() : "—"}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* invite dialog */}
      <Dialog open={inviting} onOpenChange={setInviting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite a freelance recruiter</DialogTitle>
            <DialogDescription>
              Creates an org-scoped freelancer account. No email is sent in v1 — hand the one-time password over
              yourself (spec flow step 2).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="network-inv-email">Email</Label>
              <Input id="network-inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="freelancer@example.com" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="network-inv-first">First name</Label>
                <Input id="network-inv-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="network-inv-last">Last name</Label>
                <Input id="network-inv-last" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviting(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || !email.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const d = await apiFetch<{ email: string; temp_password: string }>("/api/v1/manager/network/freelancers", {
                    method: "POST",
                    body: JSON.stringify({ email: email.trim(), first_name: firstName.trim() || null, last_name: lastName.trim() || null }),
                  });
                  setInvited(d);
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
              Send invite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* one-time password — shown exactly once */}
      <Dialog open={!!invited} onOpenChange={(o) => !o && setInvited(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Freelancer invited</DialogTitle>
            <DialogDescription>
              {invited?.email} can sign in with this one-time password. Copy it now — it is not stored or shown again.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm">{invited?.temp_password}</code>
            <Button
              variant="outline"
              size="sm"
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
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setInvited(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {error && <ErrorRow message={error} />}
    </>
  );
}

// ---- manager: share jobs with the network ----

function ManagerJobs({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<NetworkJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [commissions, setCommissions] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: NetworkJobRow[] }>("/api/v1/jobs?page_size=200");
      setRows(d.items);
      setCommissions(Object.fromEntries(d.items.map((j) => [j.id, j.network_commission || ""])));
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
    setBusyId(jobId);
    try {
      await apiFetch(`/api/v1/jobs/${jobId}/network`, { method: "POST", body: JSON.stringify(body) });
      await load();
      onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <LoadingRow />;
  if (error && rows.length === 0) return <ErrorRow message={error} />;
  if (rows.length === 0) return <EmptyRow icon={Briefcase} title="No jobs yet" body="Create jobs first — then share the unfilled ones with the network." />;

  return (
    <>
      {error && <ErrorRow message={error} />}
      <div className="space-y-2">
        {rows.map((j) => (
          <div key={j.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900">{j.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                <Building2 className="mr-1 inline h-3.5 w-3.5" />
                {[j.profession, j.location].filter(Boolean).join(" • ") || "—"}
                {" • "}
                <span className="capitalize">{j.status}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                className="w-44"
                placeholder="Commission note (e.g. 25% of fee)"
                value={commissions[j.id] ?? ""}
                onChange={(e) => setCommissions((c) => ({ ...c, [j.id]: e.target.value }))}
                onBlur={() => {
                  if ((commissions[j.id] ?? "") !== (j.network_commission || "")) {
                    patch(j.id, { commission: commissions[j.id] ?? "" });
                  }
                }}
              />
              <div className="flex items-center gap-2">
                {busyId === j.id && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
                <Switch
                  checked={j.network_visible}
                  onCheckedChange={(next) => patch(j.id, { network_visible: next })}
                  aria-label={`Share ${j.title} with the network`}
                />
                <span className={cn("text-xs font-semibold", j.network_visible ? "text-emerald-700" : "text-slate-500")}>
                  {j.network_visible ? "Shared" : "Internal"}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Freelancers see ONLY shared + open jobs — title, description, discipline, location, pay band and the
        commission note. Client names, internal counts and the pipeline stay invisible.
      </p>
    </>
  );
}

// =====================================================================================
// Freelancer portal (role="freelancer" — restricted org member)
// =====================================================================================

type FreelancerTab = "feed" | "mine";

function FreelancerPortal() {
  const [tab, setTab] = useState<FreelancerTab>("feed");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Network className="h-5 w-5 text-emerald-600" />
          ARYM Bench
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Jobs your agency shared with the freelance network — submit candidates and track your own rows.
        </p>
      </div>

      <div className="flex gap-1.5 border-b border-slate-200 pb-px">
        {(
          [
            ["feed", "Shared jobs", Briefcase],
            ["mine", "My submissions", Inbox],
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

      {tab === "feed" ? <FreelancerFeed /> : <FreelancerMySubmissions />}
    </div>
  );
}

function FreelancerFeed() {
  const [rows, setRows] = useState<NetworkFeedJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<NetworkFeedJob | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: NetworkFeedJob[]; total: number }>("/api/v1/network/jobs");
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

  if (loading) return <LoadingRow />;
  if (error) return <ErrorRow message={error} />;
  if (rows.length === 0) {
    return <EmptyRow icon={Briefcase} title="No shared jobs right now" body="When your agency shares an unfilled job to the network, it appears here." />;
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((j) => (
          <div key={j.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{j.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {[j.profession, j.location].filter(Boolean).join(" • ") || "—"}
                </p>
              </div>
              {j.commission && (
                <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  {j.commission}
                </span>
              )}
            </div>
            {j.description && <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{j.description}</p>}
            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {j.pay_rate ? `${j.pay_rate} pay band` : ""} {j.posted_at ? `• posted ${new Date(j.posted_at).toLocaleDateString()}` : ""}
              </span>
              <Button size="sm" onClick={() => setSubmitting(j)}>
                <Send className="mr-1 h-4 w-4" /> Submit candidate
              </Button>
            </div>
          </div>
        ))}
      </div>

      {submitting && (
        <SubmitDialog
          job={submitting}
          onClose={() => setSubmitting(null)}
          onDone={async () => {
            setSubmitting(null);
            await load();
          }}
        />
      )}
    </>
  );
}

function SubmitDialog({ job, onClose, onDone }: { job: NetworkFeedJob; onClose: () => void; onDone: () => void }) {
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
            Basic fields only — the sensitive vault is never touched. The candidate is created inside the agency&apos;s
            org and the agency reviews it on the normal pipeline.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ns-first">First name *</Label>
            <Input id="ns-first" value={form.first_name} onChange={set("first_name")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-last">Last name</Label>
            <Input id="ns-last" value={form.last_name} onChange={set("last_name")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-email">Email</Label>
            <Input id="ns-email" type="email" value={form.email} onChange={set("email")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-phone">Phone</Label>
            <Input id="ns-phone" value={form.phone} onChange={set("phone")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-discipline">Discipline</Label>
            <Input id="ns-discipline" value={form.discipline} onChange={set("discipline")} placeholder="RN / PT / CNA…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-specialty">Specialty</Label>
            <Input id="ns-specialty" value={form.specialty} onChange={set("specialty")} placeholder="ICU / Med-Surg…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-city">City</Label>
            <Input id="ns-city" value={form.city} onChange={set("city")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ns-state">State</Label>
            <Input id="ns-state" value={form.state} onChange={set("state")} placeholder="CA" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="ns-resume">Resume file name</Label>
            <Input id="ns-resume" value={form.resume_file_name} onChange={set("resume_file_name")} placeholder="kiran-resume.pdf" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="ns-notes">Notes</Label>
            <Textarea id="ns-notes" rows={2} value={form.notes} onChange={set("notes")} />
          </div>
        </div>
        {error && <ErrorRow message={error} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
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

function FreelancerMySubmissions() {
  const [rows, setRows] = useState<NetworkMyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const d = await apiFetch<{ items: NetworkMyRow[] }>("/api/v1/network/my-submissions");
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
  if (rows.length === 0) {
    return <EmptyRow icon={Inbox} title="No submissions yet" body="Submit a candidate from the Shared jobs tab — your rows and their stages appear here." />;
  }

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="min-w-0">
            <p className="font-semibold text-slate-900">{r.candidate_name || "—"}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              <Briefcase className="mr-1 inline h-3.5 w-3.5" />
              {r.job_title || "—"}
              {r.job_location ? ` • ${r.job_location}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <StageBadge stage={r.stage} />
            {r.status === "withdrawn" && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">withdrawn</span>
            )}
            <span>{r.updated_at ? `updated ${new Date(r.updated_at).toLocaleDateString()}` : ""}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

// =====================================================================================
// entry — one view, the role picks the face
// =====================================================================================

export function NetworkPage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === "freelancer" ? <FreelancerPortal /> : <ManagerConsole user={user} />;
}
