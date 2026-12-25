"use client";

// v179 — the freelancer's Jobs tab, rebuilt to the owner's spec: EXACTLY the
// recruiter's Jobs table — same columns, same rows, same bulk Email / Post /
// Copy, same expand — with ONLY two columns removed (Client + Bill Rate stay
// internal) and the expanded row swapped: instead of the deal sheet the
// freelancer gets the AGENCY INFORMATION + the POINT OF CONTACT (name /
// phone / email, captured by the manager on the market share) beside the
// client's notes. Actions: Email, Post, Copy, Submit Candidate, Ask Question
// and Negotiate Weekly Gross — the recruiter's action set, no claim step:
// a slot is consumed by the freelancer's first submission (server-enforced).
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  BadgeCheck, Briefcase, Building2, Check, ChevronDown, ChevronLeft, ChevronRight,
  Copy, DollarSign, Facebook, HelpCircle, Loader2, Mail, Phone, Search, Send,
} from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { JobStatusBadge } from "@/components/ats/jobs-list";

/* ------------------------------------------------------------------ */
/* API shape — the v179 /network/market-jobs feed item                 */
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
  posted_at: string | null;
}

/* ------------------------------------------------------------------ */
/* Column config — the recruiter's table minus Client and Bill Rate    */
/* ------------------------------------------------------------------ */

const COLUMNS: { id: string; label: string; width: number; locked?: boolean }[] = [
  { id: "select", label: "Select", width: 40, locked: true },
  { id: "job_id_posted", label: "Job ID / Posted", width: 96, locked: true },
  { id: "status", label: "Status", width: 104 },
  { id: "openings", label: "Openings", width: 92 },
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

export function NegotiateDialog({ job, onClose, onDone }: { job: MarketJob; onClose: () => void; onDone: () => void }) {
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
            Posted weekly gross is {payDisplay(job) || "—"} — propose your number. The admin who posted the job accepts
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

export function SubmitCandidateDialog({ job, onClose, onDone }: { job: MarketJob; onClose: () => void; onDone: () => void }) {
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
                await apiFetch(`/api/v1/network/jobs/${job.id}/market-submit`, { method: "POST", body: JSON.stringify(form) });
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

  // client-side search over the feed (the staff meta endpoints are off-limits)
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return jobs;
    return jobs.filter((j) =>
      [j.title, j.facility, j.location, j.profession, j.state]
        .some((v) => (v || "").toLowerCase().includes(needle))
    );
  }, [jobs, q]);

  useEffect(() => {
    setPage(1);
  }, [q, pageSize]);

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
      case "openings":
        return <td className="px-2 py-2.5" key={colId}><Stack main={String(job.openings ?? 1)} sub={`${job.submission_count ?? 0} submitted`} /></td>;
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
          isSel && "bg-emerald-100/40",
          isExp && "border-b-0",
        )}
        onClick={() => setExpandedId((prev) => (prev === job.id ? null : job.id))}
      >
        <td className="relative px-3 py-3" onClick={(e) => e.stopPropagation()}>
          <span className={cn(
            "absolute left-0 top-1/2 h-0 w-[3px] -translate-y-1/2 rounded-r bg-emerald-600 transition-all duration-200",
            isSel ? "h-10" : "group-hover:h-8",
          )} />
          <Checkbox checked={isSel} onCheckedChange={(v) => toggleSelect(job.id, v === true)} aria-label={`Select ${job.title}`} className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
        </td>
        {COLUMNS.filter((c) => c.id !== "select" && c.id !== "expand").map((c) => cellFor(job, c.id))}
        {/* the market chips live beside the expander — slots + engagement */}
        <td className="px-2 py-2.5" key="market-chips">
          <div className="flex items-center justify-end gap-1.5">
            {mine > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                <Check className="h-2.5 w-2.5" /> On it · {mine}
              </span>
            )}
            {slotsTotal > 0 && (
              <span className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                slotsLeft > 0 ? "bg-blue-50 text-blue-700" : "bg-red-50 text-red-700",
              )}>
                {slotsLeft > 0 ? `${slotsLeft}/${slotsTotal} slots` : "Slots full"}
              </span>
            )}
            {job.commission && (
              <span className="hidden rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 xl:inline">
                {job.commission}
              </span>
            )}
          </div>
        </td>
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
          <td colSpan={COLUMNS.length + 1} className="px-4 pt-2 pb-4">
            <div className="flex flex-col lg:flex-row gap-4">
              {/* LEFT 60% — Agency Information + Point of Contact INSTEAD of
                  the deal sheet, then the recruiter-parity action row */}
              <div className="min-w-0 w-full lg:w-3/5 space-y-3">
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700">
                      <Building2 className="h-3.5 w-3.5" /> Agency Information
                    </p>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      <BadgeCheck className="h-3 w-3" /> Verified agency
                    </span>
                  </div>
                  <p className="mt-2 text-lg font-extrabold text-slate-900">{job.agency_name || "ARYM Staffing"}</p>
                  <div className="mt-2 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                    <div className="flex justify-between gap-2 sm:block">
                      <span className="text-xs text-slate-500">Commission</span>
                      <span className="font-semibold text-slate-900 sm:ml-2">{job.commission || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2 sm:block">
                      <span className="text-xs text-slate-500">Payout</span>
                      <span className="font-semibold text-slate-900 sm:ml-2">{job.market_payout || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2 sm:block">
                      <span className="text-xs text-slate-500">Gross weekly</span>
                      <span className="font-semibold text-emerald-700 sm:ml-2">{payDisplay(job) || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2 sm:block">
                      <span className="text-xs text-slate-500">Slots</span>
                      <span className="font-semibold text-slate-900 sm:ml-2">
                        {slotsTotal > 0 ? `${Math.min(slotsTotal, (job.slots_taken ?? 0) + (mine > 0 ? 1 : 0))} of ${slotsTotal} used` : "—"}
                      </span>
                    </div>
                  </div>
                  {job.description && (
                    <p className="mt-2 border-t border-emerald-100 pt-2 text-[13px] leading-relaxed text-slate-700">{job.description}</p>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-white p-4 shadow-sm">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <Phone className="h-3.5 w-3.5" /> Point of Contact
                  </p>
                  <div className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-slate-500">Name</p>
                      <p className="font-semibold text-slate-900">{job.poc_name || "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Number</p>
                      {job.poc_phone ? (
                        <a href={`tel:${job.poc_phone.replace(/[^+\d]/g, "")}`} className="font-semibold text-emerald-700 hover:underline">{job.poc_phone}</a>
                      ) : (
                        <p className="font-semibold text-slate-900">—</p>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">Email</p>
                      {job.poc_email ? (
                        <a href={`mailto:${job.poc_email}`} className="truncate font-semibold text-emerald-700 hover:underline">{job.poc_email}</a>
                      ) : (
                        <p className="font-semibold text-slate-900">—</p>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">Number and email straight from the manager — call or write for anything the job sheet does not answer.</p>
                </div>

                {/* the recruiter-parity action row */}
                <div className="flex flex-wrap gap-2">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div>
                          <Button
                            size="sm" variant="outline"
                            className={blocked ? "text-slate-400" : undefined}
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
                  <Button size="sm" variant="outline" onClick={() => setQuestionJob(job)}>
                    <HelpCircle className="mr-1.5 h-4 w-4" /> Ask Question
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setNegotiateJob(job)}>
                    <DollarSign className="mr-1.5 h-4 w-4" /> Negotiate Weekly Gross
                  </Button>
                  <Button
                    size="sm" variant="outline"
                    onClick={() => {
                      const text = buildJobText(job);
                      copyText(text);
                      window.location.href = `mailto:?subject=${encodeURIComponent(`${job.title} — ${job.location || ""}`)}&body=${encodeURIComponent(text)}`;
                    }}
                  >
                    <Mail className="mr-1.5 h-4 w-4" /> Email
                  </Button>
                  <Button
                    size="sm" variant="outline"
                    onClick={() => {
                      copyText(buildJobText(job));
                      window.open("https://www.facebook.com/", "_blank");
                    }}
                  >
                    <Facebook className="mr-1.5 h-4 w-4" /> Post
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => copyText(buildJobText(job))}>
                    <Copy className="mr-1.5 h-4 w-4" /> Copy
                  </Button>
                </div>
              </div>

              {/* RIGHT 40% — the client's notes (read-only, no AI button —
                  the summary endpoint is staff-only) */}
              <div className="min-w-0 w-full lg:w-2/5">
                <div className="h-full rounded-lg border border-slate-200 bg-white p-3">
                  <label className="text-xs font-semibold text-slate-700">Client Notes</label>
                  <div className="mt-1 min-h-[190px] max-h-[320px] overflow-y-auto rounded-md bg-slate-50/50 border border-slate-100 p-2.5 text-[13px] text-slate-700 whitespace-pre-wrap scrollbar-premium">
                    {job.client_notes || job.description || <span className="text-slate-400">No notes on this job.</span>}
                  </div>
                </div>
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
      {/* Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex items-baseline gap-3">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Jobs</h2>
            <span className="text-sm text-muted-foreground">{filtered.length} shared with you</span>
          </div>
        </div>
      </div>

      {flash && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Check className="h-4 w-4" /> {flash}
        </div>
      )}
      {error && <ErrorRow message={error} />}

      {/* Bulk actions — the same Email / Post / Copy bar the recruiter gets */}
      {selected.size > 0 && (
        <Card className="border-emerald-600/30 bg-gradient-to-r from-emerald-600 to-emerald-700 p-3 shadow-lg shadow-emerald-600/20">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Badge className="bg-white text-emerald-700 shadow-sm">{selected.size} selected</Badge>
              {selected.size > BULK_MAX && (
                <span className="text-xs font-semibold text-amber-200">only {BULK_MAX} at a time</span>
              )}
              <button onClick={() => setSelected(new Set())} className="text-xs font-medium text-emerald-50 hover:text-white transition-colors">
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
              className="h-9 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
            />
          </div>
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
            <table className="w-full table-fixed" style={{ minWidth: `${visibleColsWidth + 200}px` }}>
              <colgroup>
                <col style={{ width: "40px" }} />
                {COLUMNS.filter((c) => c.id !== "select" && c.id !== "expand").map((c) => (
                  <col key={c.id} style={{ width: `${c.width}px" }} />
                ))}
                <col style={{ width: "160px" }} />
                <col style={{ width: "40px" }} />
              </colgroup>
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur supports-[backdrop-filter]:bg-slate-50/80">
                <tr>
                  <th className="px-1 py-2.5">
                    <Checkbox checked={allOnPage} onCheckedChange={(v) => toggleAll(v === true)} aria-label="Select all on page" className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
                  </th>
                  {COLUMNS.filter((c) => c.id !== "select" && c.id !== "expand").map((c) => (
                    <th key={c.id} className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">{c.label}</th>
                  ))}
                  <th className="px-2 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-600">Market</th>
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
            done("Candidate submitted — a slot was consumed; track it under Submissions.");
            void load();
          }}
        />
      )}
    </div>
  );
}
