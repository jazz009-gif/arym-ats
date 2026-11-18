"use client";

import { useEffect, useState, useCallback } from "react";
import { apiFetch, type PipelineOut, type Submission } from "@/lib/api-client";
import { type DealSheetDefaults, type DealCalcResult } from "@/lib/gsa-rates";
import { useAppStore } from "@/lib/app-store";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MapPin, Briefcase, Clock, AlertCircle, ChevronDown, Hash, StickyNote, Loader2, User } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const STAGE_META: Record<string, { label: string; color: string; header: string; desc: string }> = {
  NEW: { label: "Internally Submitted", color: "bg-amber-100 text-amber-800", header: "border-t-amber-500", desc: "Recruiter submitted — internal" },
  REVIEW: { label: "Submittal Review", color: "bg-amber-100 text-amber-800", header: "border-t-amber-400", desc: "Still internal" },
  APPROVED: { label: "Externally Submitted", color: "bg-blue-100 text-blue-800", header: "border-t-blue-500", desc: "Sent to the client" },
  FEEDBACK: { label: "Client Feedback", color: "bg-violet-100 text-violet-800", header: "border-t-violet-500", desc: "Awaiting client" },
  INTERVIEW: { label: "Interview", color: "bg-cyan-100 text-cyan-800", header: "border-t-cyan-500", desc: "Interview stage" },
  OFFER: { label: "Offer", color: "bg-emerald-100 text-emerald-800", header: "border-t-emerald-500", desc: "Offer extended" },
  PLACED: { label: "Placed", color: "bg-emerald-100 text-emerald-800", header: "border-t-emerald-600", desc: "Placed" },
  REJECTED: { label: "Rejected", color: "bg-red-100 text-red-800", header: "border-t-red-500", desc: "Rejected" },
};

const VALID_STAGES = ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED", "REJECTED"];

function money(n?: number | null, decimals = 0): string {
  if (n == null) return "—";
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export function Pipeline() {
  const { navigate } = useAppStore();
  const [data, setData] = useState<PipelineOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<PipelineOut>("/api/v1/submissions/pipeline");
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load pipeline");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleStageChange = async (submissionId: string, newStage: string) => {
    setUpdating(submissionId);
    try {
      await apiFetch(`/api/v1/submissions/${submissionId}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ stage: newStage }),
      });
      toast.success(`Moved to ${STAGE_META[newStage]?.label || newStage}`);
      fetchData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update stage");
    } finally {
      setUpdating(null);
    }
  };

  if (loading) return <PipelineSkeleton />;
  if (error)
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  if (!data) return null;

  const totalSubmissions = data.columns.reduce((sum, c) => sum + c.items.length, 0);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Pipeline</h2>
        <p className="text-sm text-muted-foreground">
          Internally submitted → Externally submitted → Client feedback → Interview → Offer
        </p>
      </div>

      {totalSubmissions === 0 ? (
        <Card className="border-slate-200/80 shadow-sm">
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Briefcase className="h-6 w-6 text-slate-400" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">Pipeline is empty</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Submit candidates to jobs to see them here
            </p>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {data.columns.map((col) => {
            const meta = STAGE_META[col.stage] || { label: col.stage, color: "", header: "", desc: "" };
            return (
              <div key={col.stage}>
                <div className={`rounded-t-lg border-t-4 ${meta.header} bg-white p-3 shadow-sm flex items-center justify-between`}>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{meta.label}</h3>
                    <p className="text-[11px] text-slate-500">{meta.desc}</p>
                  </div>
                  <Badge className={meta.color}>{col.items.length}</Badge>
                </div>
                <div className="space-y-2">
                  {col.items.length === 0 ? null : (
                    col.items.map((sub) => (
                      <SubmissionCard
                        key={sub.id}
                        sub={sub}
                        expanded={expandedId === sub.id}
                        onToggleExpand={() => setExpandedId((prev) => (prev === sub.id ? null : sub.id))}
                        onOpenCandidate={() => navigate("candidate-detail", { id: sub.candidate_id })}
                        onStageChange={handleStageChange}
                        updating={updating === sub.id}
                        onNoteAdded={fetchData}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Submission card — internal job ID, expand → deal sheet + notes      */
/* ------------------------------------------------------------------ */

function SubmissionCard({
  sub,
  expanded,
  onToggleExpand,
  onOpenCandidate,
  onStageChange,
  updating,
  onNoteAdded,
}: {
  sub: Submission;
  expanded: boolean;
  onToggleExpand: () => void;
  onOpenCandidate: () => void;
  onStageChange: (id: string, stage: string) => void;
  updating: boolean;
  onNoteAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const initials = (sub.candidate_name || "?")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <Card className="border-slate-200 p-3 shadow-sm transition-shadow hover:shadow-md group">
      <div className="space-y-2">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2 cursor-pointer" onClick={onOpenCandidate}>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-xs font-medium text-emerald-700">
              {initials}
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 leading-tight hover:underline">
                {sub.candidate_name}
              </p>
              <p className="text-xs text-muted-foreground">{sub.candidate_specialty || "—"}</p>
            </div>
          </div>
          <button
            onClick={onToggleExpand}
            className={cn(
              "rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors",
              expanded && "rotate-180 text-slate-700",
            )}
            aria-label={expanded ? "Collapse" : "Expand"}
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>

        {/* Internal job ID — recruiters track submissions by this */}
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Hash className="h-3 w-3" />
          <span className="font-mono font-semibold text-slate-700">
            {sub.internal_job_id != null ? String(sub.internal_job_id).padStart(3, "0") : "—"}
          </span>
          <span className="truncate">· {sub.job_title}</span>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Briefcase className="h-3 w-3" />
          <span className="truncate">{sub.client || "—"}</span>
        </div>

        {(sub.candidate_location || sub.job_location) && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" />
            <span className="truncate">{sub.job_location || sub.candidate_location}</span>
          </div>
        )}

        {sub.last_activity_at && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="h-3 w-3" />
            <span>{formatDistanceToNow(new Date(sub.last_activity_at), { addSuffix: true })}</span>
          </div>
        )}
      </div>

      {/* Stage select */}
      <div className="mt-2 pt-2 border-t border-slate-100">
        <Select
          value={sub.stage}
          onValueChange={(v) => onStageChange(sub.id, v)}
          open={open}
          onOpenChange={setOpen}
          disabled={updating}
        >
          <SelectTrigger className="h-7 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VALID_STAGES.map((s) => (
              <SelectItem key={s} value={s}>
                {STAGE_META[s]?.label || s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Expanded: saved deal sheet (left) + submission notes (right) */}
      {expanded && (
        <div className="mt-3 pt-3 border-t border-slate-200">
          <div className="flex flex-col lg:flex-row gap-4">
            <div className="w-full lg:w-3/5">
              <SubmissionDealSheet jobId={sub.job_id} />
            </div>
            <div className="w-full lg:w-2/5">
              <SubmissionNotes sub={sub} onNoteAdded={onNoteAdded} />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Saved deal sheet (read-only) for the submission's job               */
/* ------------------------------------------------------------------ */

function SubmissionDealSheet({ jobId }: { jobId: string }) {
  const [defaults, setDefaults] = useState<DealSheetDefaults | null>(null);
  const [result, setResult] = useState<DealCalcResult | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => apiFetch<DealSheetDefaults>(`/api/v1/jobs/${jobId}/deal-sheet`))
      .then((d) => {
        if (cancelled) return;
        setDefaults(d);
        setResult(d.recommended_result);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [jobId]);

  if (failed) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-muted-foreground">
        Deal sheet not available for this job.
      </div>
    );
  }
  if (!defaults || !result) {
    return <Skeleton className="h-48 w-full" />;
  }

  const gmPct = result.actual_gm ?? 0;

  return (
    <div className="rounded-lg border border-slate-200/80 bg-white p-3 shadow-sm">
      <div className="flex items-baseline justify-between mb-2">
        <label className="text-xs font-semibold text-slate-700">Deal Sheet (saved)</label>
        <span className="text-[10px] text-slate-400">{defaults.ot_multiplier}× OT · GSA {defaults.gsa_area}</span>
      </div>
      <div className="space-y-1 text-xs">
        <div className="flex justify-between">
          <span className="text-slate-600">Bill rate</span>
          <span className="font-semibold text-slate-900">{money(defaults.bill_rate)}/hr</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">W-2 / hr</span>
          <span className="font-semibold text-slate-900">{money(defaults.recommended_w2, 2)}</span>
        </div>
        {/* v154 — "pipeline me bhi orientation hours" (the org's setup, editable in the job's calculator) */}
        {(defaults.orientation_hours_default ?? 0) > 0 && (
          <div className="flex justify-between">
            <span className="text-slate-600">Orientation hours</span>
            <span className="font-semibold text-slate-900">
              {defaults.orientation_hours_default} hrs{defaults.orientation_pay_mode === "custom" && defaults.orientation_pay_rate ? ` · ${money(defaults.orientation_pay_rate, 2)}/hr` : " · W-2 rate"}
            </span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-slate-600">Lodging / day</span>
          <span className="font-semibold text-slate-900">{money(defaults.initial_lodging)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">M&IE / day</span>
          <span className="font-semibold text-slate-900">{money(defaults.initial_meals)}</span>
        </div>
        <div className="flex justify-between border-t border-slate-100 pt-1.5">
          <span className="text-slate-600">Gross weekly pay</span>
          <span className="font-bold text-slate-900">{money(result.weekly_gross_pay)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Gross margin</span>
          <span className={cn("font-bold", gmPct < 0 ? "text-red-600" : "text-emerald-700")}>
            {money(result.gross_profit)}/wk · {gmPct.toFixed(1)}%
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Submission notes timeline + add note                                */
/* ------------------------------------------------------------------ */

function SubmissionNotes({ sub, onNoteAdded }: { sub: Submission; onNoteAdded: () => void }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function addNote() {
    if (!note.trim()) {
      toast.error("Write a note first");
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/v1/submissions/${sub.id}/notes`, {
        method: "POST",
        body: JSON.stringify({ note: note.trim() }),
      });
      toast.success("Note added to submission");
      setNote("");
      onNoteAdded();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to add note");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm h-full flex flex-col">
      <label className="text-xs font-semibold text-slate-700 mb-2">Submission Notes</label>
      {/* Timeline — newest last */}
      <div className="flex-1 space-y-2.5 max-h-[260px] overflow-y-auto scrollbar-premium pr-1">
        {(sub.activity_notes || []).length === 0 ? (
          <p className="text-xs text-slate-400">No notes yet on this submission.</p>
        ) : (
          (sub.activity_notes || []).map((n) => (
            <div key={n.id} className="flex gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                <User className="h-3 w-3" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-slate-900">{n.user_name}</span>
                  {n.user_role === "admin" && (
                    <Badge variant="outline" className="text-[9px] px-1 py-0 h-auto">AM</Badge>
                  )}
                  <span className="text-[10px] text-slate-400">
                    {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                  </span>
                </div>
                <p className="text-xs text-slate-700 whitespace-pre-wrap break-words mt-0.5">{n.note}</p>
              </div>
            </div>
          ))
        )}
      </div>
      {/* Add note — recruiter "any update?" etc. */}
      <div className="mt-2 pt-2 border-t border-slate-100">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add an update — e.g. Any update from the client?"
          rows={2}
          className="text-xs bg-slate-50/50"
        />
        <Button size="sm" className="mt-1.5 h-7 w-full text-xs bg-emerald-600 font-semibold hover:bg-emerald-700" onClick={addNote} disabled={saving || !note.trim()}>
          {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <StickyNote className="mr-1 h-3 w-3" />}
          Add Note
        </Button>
      </div>
    </div>
  );
}

function PipelineSkeleton() {
  return (
    <div className="space-y-4">
      <div>
        <Skeleton className="h-7 w-32" />
        <Skeleton className="mt-1 h-4 w-64" />
      </div>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-14 w-full rounded-t-lg" />
          <Skeleton className="h-28 w-full" />
        </div>
      ))}
    </div>
  );
}
