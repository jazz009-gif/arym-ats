"use client";

// v179+v184 — the freelancer's Jobs tab, rebuilt to the owner's spec: EXACTLY
// the recruiter's Jobs table — same columns, same rows, same bulk Email /
// Post / Copy, same expand — with ONLY two columns removed (Client + Bill
// Rate stay internal) and the expanded row swapped: instead of the deal
// sheet the freelancer gets ONE AGENCY INFORMATION box with EVERYTHING
// under it (name, website, placements, typical onboarding, the ONE-TIME
// payment — the POC decides the timing and tells beforehand — and the
// POINT OF CONTACT by NAME ONLY). v184 owner's calls: the Start box is
// GONE ("start date ki zaroorat nahi"), the purple On-it chip is GONE,
// the client notes sit BESIDE the agency box at the SAME SIZE with no
// scrolling inside, the action buttons SPREAD below, the appeal shows the
// posted terms then "You are proposing" with an OPTIONAL upload and zero
// hint paragraphs. v183: the recruiter's FILTER bar rides on top (same place, the
// Client filter gone), Negotiate is now APPEAL (a gross challenge needs
// proof, a commission challenge doesn't), and Submit Candidate is
// RESUME-ONLY — no name, no email, no phone; the rest of the documents
// unlock after the agency approves the resume. No claim step: a slot is
// consumed by the freelancer's first submission (server-enforced).
// Data: /api/v1/network/market-jobs only — everything else is refused
// server-side.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Briefcase, Building2, Check, ChevronDown, ChevronLeft, ChevronRight,
  Copy, DollarSign, Facebook, Globe, HelpCircle, Loader2, Mail, Search, Send,
  SlidersHorizontal, UserRound, X,
} from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { JobStatusBadge } from "@/components/ats/jobs-list";
import { US_STATES } from "@/lib/jobs-excel";

/* ------------------------------------------------------------------ */
/* API shape — the v179 /network/jobs feed item                        */
/* ------------------------------------------------------------------ */

interface MarketJob {
  id: string;
  title: string;
  description: string | null;
  profession: string | null;
  // recruiter-parity columns (client + bill rate deliberately absent)
  internal_job_id: number | null;
  status: string;
  openings: number;
  submission_count: number;
  facility: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  employment_type: string | null;
  shift: string | null;
  start_date: string | null;
  end_date: string | null;
  duration: string | null;
  guaranteed_hours: number | null;
  weekly_pay: string | null;
  // the published gross weekly RANGE + slot state
  weekly_pay_min?: string | null;
  weekly_pay_max?: string | null;
  slots_total?: number;
  slots_taken?: number;
  slots_left?: number;
  my_submissions?: number;
  client_notes: string | null;
  commission: string | null;
  // the expanded row: Agency Information + Point of Contact
  market_payout: string | null;
  poc_name: string | null;
  poc_phone: string | null;
  poc_email: string | null;
  agency_name: string | null;
  // v183 — the agency card facts (website / placements / typical onboarding)
  agency_website?: string | null;
  agency_placements?: number | null;
  agency_onboarding_days?: number | null;
  posted_at: string | null;
}

/* ------------------------------------------------------------------ */
/* Column config — the recruiter's table minus Client and Bill Rate    */
/* ------------------------------------------------------------------ */

const COLUMNS: { id: string; label: string; width: number; locked?: boolean }[] = [
  { id: "select", label: "Select", width: 40, locked: true },
  { id: "job_id_posted", label: "Job ID / Posted", width: 96, locked: true },
  // v182 — Slots LEADS the table (owner: "slot start me dikhara") and
  // Commission rides right after it ("comission dikha uske baad. 25% ya kuch").
  { id: "openings", label: "Slots", width: 96 },
  { id: "commission", label: "Commission", width: 104 },
  { id: "status", label: "Status", width: 104 },
  { id: "profession", label: "Profession", width: 100 },
  { id: "hospital", label: "Facility", width: 192 },
  { id: "shift", label: "Shift / Guaranteed Hours", width: 102 },
  { id: "weekly_gross", label: "Weekly Gross", width: 96 },
  { id: "type", label: "Job Type", width: 64 },
  { id: "start_date", label: "Start Date", width: 84 },
  { id: "duration", label: "Duration", width: 90 },
  { id: "end_date", label: "End Date", width: 84 },
  { id: "expand", label: "", width: 40, locked: true },
];

/** Max jobs processed at once via bulk Email / Post / Copy (recruiter parity). */
const BULK_MAX = 20;

/* v183 — the recruiter's filter set, SAME visual, minus Client (the market
   never carries client data) and minus Specialty (not in the shared feed). */
const COMPACT_STATES = new Set([
  "AL", "AZ", "AR", "CO", "CT", "DE", "FL", "GA", "ID", "IN", "IA", "KS", "KY", "LA",
  "ME", "MD", "MS", "MO", "MT", "NE", "NH", "NJ", "NM", "NC", "ND", "OH", "OK", "PA",
  "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
]);
const COMPACT_LIST = [...COMPACT_STATES];
const NON_COMPACT_LIST = US_STATES.filter((s) => !COMPACT_STATES.has(s.code)).map((s) => s.code);
const PROFESSIONS = ["RN", "Allied", "LPN/LVN", "IT"];
const TYPE_OPTIONS = ["Travel", "Permanent", "Per Diem"];
const SHIFT_FILTERS = ["Day", "Night", "Mid", "Rotating", "8h", "10h", "12h"];

function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 capitalize shadow-sm">
      {label}
      <button onClick={onClear} className="text-slate-400 transition-colors hover:text-slate-900" aria-label={`Remove ${label}`}>
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

function fmtDate(d?: string | null): string {
  if (!d) return "—";
  try {
    return format(new Date(d), "MMM d, yyyy");
  } catch {
    return "—";
  }
}

function typeLabel(t?: string | null): string {
  if (!t) return "—";
  if (t === "travel" || t === "contract") return "Travel";
  if (t === "per_diem") return "Per Diem";
  if (t === "permanent") return "Permanent";
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function Stack({ main, sub }: { main: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[14px] font-semibold text-slate-900 leading-tight">{main}</div>
      {sub != null && <div className="truncate text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

/** The published gross weekly RANGE wins; the single weekly_pay is the fallback. */
function payDisplay(j: MarketJob): string | null {
  return j.weekly_pay_min && j.weekly_pay_max
    ? `${j.weekly_pay_min} – ${j.weekly_pay_max}`
    : j.weekly_pay || null;
}

/** The Email / Post / Copy text — the same "Job Details" format the agency
 *  uses, minus anything internal (no client, no bill rate — by design). */
function buildJobText(j: MarketJob): string {
  return [
    `Job Details:`,
    `Job type: ${typeLabel(j.employment_type)}`,
    `Job Title: ${j.title}`,
    `Facility: ${j.facility || "—"}`,
    `Location: ${j.location || "—"}`,
    `Shift: ${j.shift || "—"}`,
    `Gross weekly Pay: ${payDisplay(j) || "—"}`,
    `Duration: ${j.duration || "—"}`,
    `Guranteed Hours: ${j.guaranteed_hours || "—"}hrs/week`,
  ].join("\n");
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

/* ------------------------------------------------------------------ */
/* Dialogs — Ask Question / Negotiate / Submit (bench v2 contract)     */
/* ------------------------------------------------------------------ */

export function QuestionDialog({ job, onClose, onDone }: { job: MarketJob; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask a question — {job.title}</DialogTitle>
          <DialogDescription>
            The POC will respond — the answer lands in your notifications.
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

export function AppealDialog({ job, onClose, onDone }: { job: MarketJob; onClose: () => void; onDone: () => void }) {
  // v184 — the owner's appeal, stripped to what he asked: the TOP shows what
  // is already up there (the agency's posted commission + gross), then
  // "You are proposing" with the two fields, then — at the very bottom — the
  // upload option, OPTIONAL, with no hint paragraphs at all ("hint dena ki
  // zaroorat nahi"). The upload no longer blocks anything.
  const [gross, setGross] = useState("");
  const [commission, setCommission] = useState("");
  const [proofName, setProofName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const proofRef = useRef<HTMLInputElement>(null);
  const canSend = !busy && (gross.trim().length > 0 || commission.trim().length > 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Appeal — {job.title}</DialogTitle>
          <DialogDescription>
            Already up there — commission: <span className="font-semibold text-slate-900">{job.commission || "—"}</span>
            {" "}· gross: <span className="font-semibold text-slate-900">{payDisplay(job) || "—"}</span>. You are
            proposing below — the agency desk accepts or declines from their dashboard.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">You are proposing</p>
          <div className="space-y-1.5">
            <Label htmlFor="neg-commission">Proposed commission</Label>
            <Input id="neg-commission" value={commission} onChange={(e) => setCommission(e.target.value)} placeholder="e.g. 20% of the whole contract" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="neg-gross">Proposed gross</Label>
            <Input id="neg-gross" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="e.g. $2,600" />
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={proofRef}
              id="neg-proof"
              type="file"
              accept="image/*,.pdf,.doc,.docx"
              className="hidden"
              onChange={(e) => setProofName(e.target.files?.[0]?.name || "")}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => proofRef.current?.click()}>
              Attach screenshot / document
            </Button>
            {proofName && <span className="truncate text-xs font-semibold text-slate-700">{proofName}</span>}
          </div>
        </div>
        {error && <ErrorRow message={error} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={!canSend}
            className="bg-violet-700 text-white shadow-sm shadow-violet-700/25 transition-all hover:bg-violet-800"
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await apiFetch(`/api/v1/network/jobs/${job.id}/negotiate`, {
                  method: "POST",
                  body: JSON.stringify({
                    proposed_weekly_gross: gross.trim() || null,
                    proposed_commission: commission.trim() || null,
                    attachment_name: proofName.trim() || null,
                  }),
                });
                onDone();
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Send appeal
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SubmitCandidateDialog({ job, onClose, onDone }: { job: MarketJob; onClose: () => void; onDone: () => void }) {
  // v183 — the owner's resume-only submit: NOTHING about the candidate is
  // asked (no name, no email, no phone — "uska naam nahi jayega"). The
  // redacted resume is the whole payload; after the agency approves it, the
  // rest of the documents unlock in the Submissions tab. The sensitive vault
  // is never touched.
  const [resumeFileName, setResumeFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resumeRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Submit candidate — {job.title}</DialogTitle>
          <DialogDescription>
            Please upload the resume so the agency can see if they can move forward and ask for more
            documents from you. Nothing else is asked here — the resume speaks for the candidate.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            Please hide the candidate&apos;s name, email and phone number in the resume, so that they
            cannot directly reach the candidate.
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fsc-resume">Upload the resume *</Label>
            <input
              ref={resumeRef}
              id="fsc-resume"
              type="file"
              accept=".pdf,.doc,.docx"
              className="hidden"
              onChange={(e) => setResumeFileName(e.target.files?.[0]?.name || "")}
            />
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => resumeRef.current?.click()}>
                Upload document
              </Button>
              <span className={cn("truncate text-xs", resumeFileName ? "font-semibold text-slate-700" : "text-slate-400")}>
                {resumeFileName || "PDF, DOC or DOCX"}
              </span>
            </div>
          </div>
        </div>
        {error && <ErrorRow message={error} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy || !resumeFileName.trim()}
            className="bg-violet-700 text-white shadow-sm shadow-violet-700/25 transition-all hover:bg-violet-800"
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await apiFetch(`/api/v1/network/jobs/${job.id}/market-submit`, {
                  method: "POST",
                  body: JSON.stringify({
                    resume_file_name: resumeFileName.trim(),
                    discipline: job.profession || null,
                  }),
                });
                onDone();
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Submit resume
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* The table                                                           */
/* ------------------------------------------------------------------ */

export function FreelancerJobsList() {
  const [jobs, setJobs] = useState<MarketJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  // v183 — the recruiter's filter set, minus Client: status / type /
  // profession / states / shift, all client-side over the shared feed.
  const [status, setStatus] = useState("open");
  const [type, setType] = useState("");
  const [professions, setProfessions] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [shifts, setShifts] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [questionJob, setQuestionJob] = useState<MarketJob | null>(null);
  const [negotiateJob, setNegotiateJob] = useState<MarketJob | null>(null);
  const [submitJob, setSubmitJob] = useState<MarketJob | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: MarketJob[]; total: number }>("/api/v1/network/market-jobs");
      setJobs(d.items);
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

  // client-side search + the v183 filter set (the staff meta endpoints are
  // off-limits, so everything filters over the shared feed)
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return jobs.filter((j) => {
      if (needle && ![j.title, j.facility, j.location, j.profession, j.state]
        .some((v) => (v || "").toLowerCase().includes(needle))) return false;
      if (status === "open" && (j.status || "open") !== "open") return false;
      if (type && typeLabel(j.employment_type) !== type) return false;
      if (professions.length > 0 && !professions.includes(j.profession || "")) return false;
      if (states.length > 0 && !states.includes(j.state || "")) return false;
      if (shifts.length > 0 && !shifts.includes(j.shift || "")) return false;
      return true;
    });
  }, [jobs, q, status, type, professions, states, shifts]);

  useEffect(() => {
    setPage(1);
  }, [q, pageSize, status, type, professions, states, shifts]);

  const activeFilterCount =
    (status !== "open" ? 1 : 0) +
    (type ? 1 : 0) +
    (professions.length ? 1 : 0) +
    (states.length ? 1 : 0) +
    (shifts.length ? 1 : 0);

  function toggleGroup(group: string[], checked: boolean) {
    setStates((prev) => {
      const rest = prev.filter((s) => !group.includes(s));
      return checked ? [...rest, ...group] : rest;
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const from = filtered.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, filtered.length);

  const allOnPage = pageRows.length > 0 && pageRows.every((j) => selected.has(j.id));
  function toggleAll(checked: boolean) {
    setSelected(() => {
      const next = new Set(selected);
      if (checked) pageRows.forEach((j) => next.add(j.id));
      else pageRows.forEach((j) => next.delete(j.id));
      return next;
    });
  }
  function toggleSelect(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast.success("Copied to clipboard"),
      () => toast.error("Copy failed")
    );
  }
  function guardBulk(): boolean {
    if (selected.size > BULK_MAX) {
      toast.error(`Only ${BULK_MAX} jobs at a time — you have ${selected.size} selected`);
      return false;
    }
    return true;
  }

  const visibleColsWidth = COLUMNS.reduce((sum, c) => sum + c.width, 0);

  function cellFor(job: MarketJob, colId: string): React.ReactNode {
    switch (colId) {
      case "job_id_posted":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <Stack
              main={<span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] font-bold text-slate-800 tracking-tight">{String(job.internal_job_id ?? "").padStart(3, "0")}</span>}
              sub={fmtDate(job.posted_at)}
            />
          </td>
        );
      case "status":
        return <td className="px-2 py-2.5" key={colId}><JobStatusBadge value={job.status || "open"} /></td>;
      case "openings": {
        // v181 — Slots: the market's slot state wins once the job is shared
        const st = job.slots_total ?? 0;
        const stTaken = job.slots_taken ?? 0;
        return (
          <td className="px-2 py-2.5" key={colId}>
            <Stack
              main={st > 0 ? `${stTaken}/${st} slots` : String(job.openings ?? 1)}
              sub={`${job.submission_count ?? 0} submitted`}
            />
          </td>
        );
      }
      // v181 — Commission right after Slots; the payout promise rides as the sub-line
      case "commission":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <Stack main={job.commission || "—"} sub={job.market_payout || undefined} />
          </td>
        );
      case "profession":
        return <td className="px-2 py-2.5" key={colId}><Stack main={job.profession || job.title || "—"} /></td>;
      case "hospital":
        return (
          <td className="px-2 py-2.5 align-top" key={colId}>
            <div className="min-w-0" title={job.facility || ""}>
              <div className="text-[14px] font-bold text-slate-900 leading-snug whitespace-normal break-words">{job.facility || "—"}</div>
              <div className="truncate text-[11px] text-slate-500 mt-0.5">{job.location || "—"}</div>
            </div>
          </td>
        );
      case "shift":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <Stack
              main={job.shift || "—"}
              sub={job.guaranteed_hours ? `${job.guaranteed_hours}h/wk` : undefined}
            />
          </td>
        );
      case "weekly_gross":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <span className="text-[15px] font-bold text-slate-900">{payDisplay(job) || "—"}</span>
          </td>
        );
      case "type":
        return <td className="px-2 py-2.5 text-[13px] font-medium text-slate-900 leading-snug break-words" key={colId}>{typeLabel(job.employment_type)}</td>;
      case "start_date":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{fmtDate(job.start_date)}</td>;
      case "duration":
        return <td className="px-3 py-3 text-[14px] text-slate-700" key={colId}>{job.duration || "—"}</td>;
      case "end_date":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{fmtDate(job.end_date)}</td>;
      default:
        return null;
    }
  }

  function renderJobRow(job: MarketJob): React.ReactNode[] {
    const isSel = selected.has(job.id);
    const isExp = expandedId === job.id;
    const slotsLeft = job.slots_left ?? 0;
    const slotsTotal = job.slots_total ?? 0;
    const mine = job.my_submissions ?? 0;
    const blocked = slotsLeft === 0 && mine === 0;
    const rows: React.ReactNode[] = [
      <tr
        key={job.id}
        className={cn(
          "group border-b border-slate-100 transition-colors cursor-pointer hover:bg-slate-50/80",
          isSel && "bg-violet-100/40",
          isExp && "border-b-0",
        )}
        onClick={() => setExpandedId((prev) => (prev === job.id ? null : job.id))}
      >
        <td className="relative px-3 py-3" onClick={(e) => e.stopPropagation()}>
          <span className={cn(
            "absolute left-0 top-1/2 h-0 w-[3px] -translate-y-1/2 rounded-r bg-violet-700 transition-all duration-200",
            isSel ? "h-10" : "group-hover:h-8",
          )} />
          <Checkbox checked={isSel} onCheckedChange={(v) => toggleSelect(job.id, v === true)} aria-label={`Select ${job.title}`} className="data-[state=checked]:bg-violet-700 data-[state=checked]:border-violet-700" />
        </td>
        {COLUMNS.filter((c) => c.id !== "select" && c.id !== "expand").map((c) => cellFor(job, c.id))}
        <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setExpandedId((prev) => (prev === job.id ? null : job.id))}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
            aria-label={isExp ? "Collapse" : "Expand"}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", isExp && "rotate-180")} />
          </button>
        </td>
      </tr>,
    ];

    if (isExp) {
      rows.push(
        <tr key={`${job.id}-exp`} className="border-b border-slate-200">
          <td colSpan={COLUMNS.length} className="px-4 pt-2 pb-4">
            <div className="flex flex-col gap-4">
              {/* BOTH boxes the SAME SIZE, side by side (owner: "dono ko ek hi
                  size kar de") — the agency box carries EVERYTHING underneath
                  it ("agency ke neeche hi sab kuch"), contacts included, by
                  NAME only. The Start box is GONE ("start date ki zaroorat
                  nahi") and the payment is ONE-TIME, its timing decided by
                  the POC and told beforehand ("pay weekly thodi, one time
                  payment"). */}
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="flex min-w-0 flex-col rounded-lg border border-violet-200/80 bg-violet-50/40 p-4 shadow-sm">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-violet-800">
                    <Building2 className="h-3.5 w-3.5" /> Agency Information
                  </p>
                  <p className="mt-2 text-lg font-extrabold text-slate-900">{job.agency_name || "ARYM Staffing"}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                    <Globe className="h-3 w-3 shrink-0 text-slate-400" />
                    {job.agency_website ? (
                      <a href={job.agency_website} target="_blank" rel="noreferrer" className="truncate font-semibold text-violet-800 hover:underline">
                        {job.agency_website.replace(/^https?:\/\//, "")}
                      </a>
                    ) : <span>—</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Placements: <span className="font-semibold text-slate-800">{job.agency_placements ?? "—"}</span>
                    {" · "}Typical onboarding:{" "}
                    <span className="font-semibold text-slate-800">
                      {job.agency_onboarding_days ? `~${job.agency_onboarding_days} days` : "—"}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Payment: <span className="font-semibold text-slate-800">One-time</span>
                    {job.market_payout ? ` — ${job.market_payout}` : " — the POC decides the timing and tells you beforehand"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Posted {fmtDate(job.posted_at)} · Commission {job.commission || "—"}
                  </p>
                  <div className="mt-auto border-t border-violet-200/60 pt-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <UserRound className="h-3 w-3" /> Point of Contact
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-slate-900">{job.poc_name || "—"}</p>
                  </div>
                </div>

                <div className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">Client Notes</label>
                  <div className="mt-1 flex-1 text-[13px] leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                    {job.client_notes || job.description || <span className="text-slate-400">No notes on this job.</span>}
                  </div>
                </div>
              </div>

              {/* the action row — the buttons SPREAD across the full width
                  below the two boxes (owner: "neeche button faila de") */}
              <div className="flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:min-w-[128px]">
                  <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="w-full">
                        <Button
                          size="sm" variant="outline" className="w-full"
                          disabled={blocked}
                          onClick={() => setSubmitJob(job)}
                        >
                          <Send className="mr-1.5 h-4 w-4" /> Submit Candidate
                        </Button>
                      </div>
                    </TooltipTrigger>
                    {blocked ? <TooltipContent>Slots full — all {slotsTotal} slots are taken on this job</TooltipContent> : null}
                  </Tooltip>
                </TooltipProvider>
                <Button size="sm" variant="outline" onClick={() => setQuestionJob(job)} className="w-full">
                  <HelpCircle className="mr-1.5 h-4 w-4" /> Ask Question
                </Button>
                <Button size="sm" variant="outline" onClick={() => setNegotiateJob(job)} className="w-full">
                  <DollarSign className="mr-1.5 h-4 w-4" /> Appeal
                </Button>
                <Button
                  size="sm" variant="outline" className="w-full"
                  onClick={() => {
                    const text = buildJobText(job);
                    copyText(text);
                    window.location.href = `mailto:?subject=${encodeURIComponent(`${job.title} — ${job.location || ""}`)}&body=${encodeURIComponent(text)}`;
                  }}
                >
                  <Mail className="mr-1.5 h-4 w-4" /> Email
                </Button>
                <Button
                  size="sm" variant="outline" className="w-full"
                  onClick={() => {
                    copyText(buildJobText(job));
                    window.open("https://www.facebook.com/", "_blank");
                  }}
                >
                  <Facebook className="mr-1.5 h-4 w-4" /> Post
                </Button>
                <Button size="sm" variant="outline" onClick={() => copyText(buildJobText(job))} className="w-full">
                  <Copy className="mr-1.5 h-4 w-4" /> Copy
                </Button>
              </div>
            </div>
          </td>
        </tr>
      );
    }
    return rows;
  }

  return (
    <div className="space-y-4">
      {/* Header — the recruiter's pattern: title + filter chips left */}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex items-baseline gap-3">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Jobs</h2>
            <span className="text-sm text-muted-foreground">{filtered.length} shared with you</span>
          </div>
          {activeFilterCount > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-violet-700">Filter Active</span>
              {status !== "open" && <Chip label="Status: all" onClear={() => setStatus("open")} />}
              {type && <Chip label={`Type: ${type}`} onClear={() => setType("")} />}
              {professions.map((p) => (
                <Chip key={p} label={`Profession: ${p}`} onClear={() => setProfessions((prev) => prev.filter((x) => x !== p))} />
              ))}
              {states.length > 0 && <Chip label={`States: ${states.length} selected`} onClear={() => setStates([])} />}
              {shifts.map((sh) => (
                <Chip key={sh} label={`Shift: ${sh}`} onClear={() => setShifts((prev) => prev.filter((x) => x !== sh))} />
              ))}
            </div>
          )}
        </div>
      </div>

      {flash && (
        <div className="flex items-center gap-2 rounded-xl border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <Check className="h-4 w-4" /> {flash}
        </div>
      )}
      {error && <ErrorRow message={error} />}

      {/* Bulk actions — the same Email / Post / Copy bar the recruiter gets */}
      {selected.size > 0 && (
        <Card className="border-violet-700/30 bg-gradient-to-r from-violet-700 to-violet-800 p-3 shadow-lg shadow-violet-700/20">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Badge className="bg-white text-violet-800 shadow-sm">{selected.size} selected</Badge>
              {selected.size > BULK_MAX && (
                <span className="text-xs font-semibold text-amber-200">only {BULK_MAX} at a time</span>
              )}
              <button onClick={() => setSelected(new Set())} className="text-xs font-medium text-violet-50 hover:text-white transition-colors">
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm" variant="secondary"
                className={cn("bg-white/15 text-white hover:bg-white/25 border-0 shadow-none", selected.size > BULK_MAX && "opacity-50")}
                onClick={() => {
                  if (!guardBulk()) return;
                  const picked = jobs.filter((j) => selected.has(j.id));
                  const body = picked.map((j, i) => `${i + 1}. ${buildJobText(j)}`).join("\n\n");
                  const subject = picked.length === 1 ? `${picked[0].title} — ${picked[0].location || ""}` : `${picked.length} job opportunities`;
                  copyText(body);
                  window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                  toast.success(`Email draft opened (${picked.length} job${picked.length > 1 ? "s" : ""})`);
                }}
              >
                <Mail className="mr-1 h-3 w-3" /> Email
              </Button>
              <Button
                size="sm" variant="secondary"
                className={cn("bg-white/15 text-white hover:bg-white/25 border-0 shadow-none", selected.size > BULK_MAX && "opacity-50")}
                onClick={() => {
                  if (!guardBulk()) return;
                  copyText(jobs.filter((j) => selected.has(j.id)).map((j) => buildJobText(j)).join("\n\n———\n\n"));
                  window.open("https://www.facebook.com/", "_blank");
                }}
              >
                <Facebook className="mr-1 h-3 w-3" /> Post to Facebook
              </Button>
              <Button
                size="sm" variant="secondary"
                className={cn("bg-white/15 text-white hover:bg-white/25 border-0 shadow-none", selected.size > BULK_MAX && "opacity-50")}
                onClick={() => {
                  if (!guardBulk()) return;
                  copyText(jobs.filter((j) => selected.has(j.id)).map((j) => buildJobText(j)).join("\n\n———\n\n"));
                }}
              >
                <Copy className="mr-1 h-3 w-3" /> Copy
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Search + per page */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search title, facility, location…"
              onChange={(e) => {
                if (debounceRef.current) clearTimeout(debounceRef.current);
                const v = e.target.value;
                debounceRef.current = setTimeout(() => setQ(v), 300);
              }}
              className="h-9 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-violet-400 focus-visible:ring-2 focus-visible:ring-violet-600/20"
            />
          </div>

          {/* v183 — the recruiter's Filter button, same place, Client gone */}
          <DropdownMenu open={filtersOpen} onOpenChange={setFiltersOpen}>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="relative h-9 shrink-0 border-slate-200 text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-slate-900">
                <SlidersHorizontal className="mr-1.5 h-4 w-4" /> Filter
                {activeFilterCount > 0 && (
                  <span className="ml-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-700 px-1 text-[10px] font-bold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[24rem]" onCloseAutoFocus={(e) => e.preventDefault()}>
              <div className="flex items-center justify-between p-2">
                <span className="text-xs font-semibold text-slate-700">Filters</span>
                {activeFilterCount > 0 && (
                  <button
                    onClick={() => {
                      setStatus("open"); setType(""); setProfessions([]); setStates([]); setShifts([]); setQ("");
                    }}
                    className="text-xs text-violet-700 hover:text-violet-800"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <div className="border-t border-slate-100" />

              {/* Row 1: Status | Job Type */}
              <div className="grid grid-cols-2 gap-2 p-2">
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Status</label>
                  <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="open">Open</SelectItem>
                      <SelectItem value="all">All</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Job Type</label>
                  <Select value={type || "all"} onValueChange={(v) => setType(v === "all" ? "" : v)}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      {TYPE_OPTIONS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 2: Profession | Shift */}
              <div className="grid grid-cols-2 gap-2 p-2 pt-0">
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Profession</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                        <span className="truncate">{professions.length ? professions.join(", ") : "All"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-44 p-0">
                      <div className="p-1 max-h-40 overflow-y-auto">
                        {PROFESSIONS.map((p) => (
                          <label key={p} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={professions.includes(p)}
                              onCheckedChange={(v) => {
                                setProfessions((prev) => (v === true ? [...prev, p] : prev.filter((x) => x !== p)));
                              }}
                            />
                            <span className="text-sm">{p}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Shift</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                        <span className="truncate">{shifts.length ? shifts.join(", ") : "All"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-44 p-0">
                      <div className="p-1 max-h-40 overflow-y-auto">
                        {SHIFT_FILTERS.map((sh) => (
                          <label key={sh} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={shifts.includes(sh)}
                              onCheckedChange={(v) => setShifts((prev) => (v === true ? [...prev, sh] : prev.filter((x) => x !== sh)))}
                            />
                            <span className="text-sm">{sh}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* States — compact / non-compact on ONE row (recruiter parity) */}
              <div className="p-2 pt-0">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">States</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                      <span>{states.length ? `${states.length} selected` : "All states"}</span>
                      <ChevronDown className="h-3 w-3 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-80 p-0">
                    <div className="flex items-center gap-4 border-b border-slate-100 p-3">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox checked={states.length > 0 && COMPACT_LIST.every((s) => states.includes(s))} onCheckedChange={(v) => toggleGroup(COMPACT_LIST, v === true)} />
                        <span className="text-sm font-medium text-slate-900">Compact</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox checked={states.length > 0 && NON_COMPACT_LIST.every((s) => states.includes(s))} onCheckedChange={(v) => toggleGroup(NON_COMPACT_LIST, v === true)} />
                        <span className="text-sm font-medium text-slate-900">Non-compact</span>
                      </label>
                      {states.length > 0 && (
                        <button className="ml-auto text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1" onClick={() => setStates([])}>
                          <X className="h-3 w-3" /> Clear
                        </button>
                      )}
                    </div>
                    <div className="max-h-56 overflow-y-auto p-1">
                      {US_STATES.map((s) => (
                        <label key={s.code} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-slate-50">
                          <Checkbox
                            checked={states.includes(s.code)}
                            onCheckedChange={(v) => setStates((prev) => (v === true ? [...prev, s.code] : prev.filter((x) => x !== s.code)))}
                          />
                          <span className="text-sm text-slate-900 font-medium w-7">{s.code}</span>
                          <span className="text-sm text-slate-500">{s.name}</span>
                          {COMPACT_STATES.has(s.code) && (
                            <span className="ml-auto text-[10px] uppercase tracking-wide text-slate-400">NLC</span>
                          )}
                        </label>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-muted-foreground hidden sm:inline">Per page</span>
            <Select value={String(pageSize)} onValueChange={(v) => setPageSize(parseInt(v))}>
              <SelectTrigger className="h-8 w-[4.5rem] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[10, 20, 50].map((s) => <SelectItem key={s} value={String(s)}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Table — the recruiter's grid, minus Client and Bill Rate */}
      <Card className="border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : pageRows.length === 0 ? (
          <EmptyRow
            icon={Briefcase}
            title={q ? "No jobs match your search" : "No shared jobs right now"}
            body={q ? "Try a different search." : "When the agency shares an unfilled job with the market, it appears here."}
          />
        ) : (
          <div className="overflow-x-auto scrollbar-premium">
            <table className="w-full table-fixed" style={{ minWidth: `${visibleColsWidth + 80}px` }}>
              <colgroup>
                <col style={{ width: "40px" }} />
                {COLUMNS.filter((c) => c.id !== "select" && c.id !== "expand").map((c) => (
                  <col key={c.id} style={{ width: `${c.width}px` }} />
                ))}
                <col style={{ width: "40px" }} />
              </colgroup>
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur supports-[backdrop-filter]:bg-slate-50/80">
                <tr>
                  <th className="px-1 py-2.5">
                    <Checkbox checked={allOnPage} onCheckedChange={(v) => toggleAll(v === true)} aria-label="Select all on page" className="data-[state=checked]:bg-violet-700 data-[state=checked]:border-violet-700" />
                  </th>
                  {COLUMNS.filter((c) => c.id !== "select" && c.id !== "expand").map((c) => (
                    <th key={c.id} className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">{c.label}</th>
                  ))}
                  {/* the On-it chip column is GONE (v184 — owner had the purple
                      pill removed); the expander rides alone at the end */}
                  <th className="px-1 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.flatMap((job) => renderJobRow(job))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {filtered.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Showing <span className="font-semibold text-slate-700">{from}–{to}</span> of{" "}
              <span className="font-semibold text-slate-700">{filtered.length}</span>
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-8" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-14 text-center text-sm font-medium text-slate-700">{page} / {totalPages}</span>
              <Button variant="outline" size="sm" className="h-8" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {questionJob && (
        <QuestionDialog
          job={questionJob}
          onClose={() => setQuestionJob(null)}
          onDone={() => done("Question sent — the agency's answer lands in your notifications.")}
        />
      )}
      {negotiateJob && (
        <AppealDialog
          job={negotiateJob}
          onClose={() => setNegotiateJob(null)}
          onDone={() => done("Appeal sent — the agency will accept or decline from their dashboard.")}
        />
      )}
      {submitJob && (
        <SubmitCandidateDialog
          job={submitJob}
          onClose={() => setSubmitJob(null)}
          onDone={() => {
            done("Resume submitted — a slot was consumed; the rest of the documents unlock after the agency approves. Track it under Submissions.");
            void load();
          }}
        />
      )}
    </div>
  );
}
