"use client";

import { useEffect, useState } from "react";
import { apiFetch, type CandidateListItem, type ContactLog } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Mail,
  Phone,
  MessageSquare,
  User,
  Loader2,
  UserPlus,
  PhoneOff,
  Ban,
  Clock,
  ThumbsDown,
  UserMinus,
  Sparkles,
  FileCheck2,
  FileWarning,
  ChevronRight,
  Reply,
  FileText,
  StickyNote,
  Send,
  PauseCircle,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { startIndividualContact } from "@/lib/contact-timer-store";

const MAX_ACTIVITIES = 10;

const METHOD_ICONS: Record<string, React.ElementType> = {
  call: Phone,
  email: Mail,
  sms: MessageSquare,
  mass_call: Phone,
  mass_email: Mail,
  mass_sms: MessageSquare,
  note: FileText,
  status_change: FileText,
};

const OUTCOME_COLORS: Record<string, string> = {
  connected: "bg-emerald-100 text-emerald-700",
  replied: "bg-emerald-100 text-emerald-700",
  contacted: "bg-emerald-100 text-emerald-700",
  in_funnel: "bg-emerald-100 text-emerald-700",
  sent: "bg-blue-100 text-blue-700",
  tried: "bg-slate-100 text-slate-600",
  no_answer: "bg-slate-100 text-slate-600",
  left_voicemail: "bg-blue-100 text-blue-700",
  wrong_number: "bg-red-100 text-red-700",
  wrong_contact_info: "bg-red-100 text-red-700",
  not_available: "bg-amber-100 text-amber-700",
  not_interested: "bg-amber-100 text-amber-700",
  retired: "bg-slate-100 text-slate-600",
  do_not_contact: "bg-red-100 text-red-700",
  remove_from_funnel: "bg-slate-100 text-slate-600",
  note: "bg-slate-100 text-slate-600",
};

const OUTCOME_TITLES: Record<string, string> = {
  tried: "tried",
  no_answer: "no pickup",
};

// Submission stage → light badge (same colors as the Submitted page stage column)
const SUB_STAGE_BADGES: Record<string, { label: string; cls: string }> = {
  NEW: { label: "Internally Submitted", cls: "bg-amber-100 text-amber-800" },
  REVIEW: { label: "Internally Submitted", cls: "bg-amber-100 text-amber-800" },
  APPROVED: { label: "Externally Submitted", cls: "bg-blue-100 text-blue-800" },
  FEEDBACK: { label: "Client Feedback", cls: "bg-violet-100 text-violet-800" },
  INTERVIEW: { label: "Interview", cls: "bg-cyan-100 text-cyan-800" },
  OFFER: { label: "Offer", cls: "bg-emerald-100 text-emerald-800" },
  REJECTED: { label: "Rejected", cls: "bg-red-100 text-red-800" },
};

export type ExpandedCandidate = CandidateListItem & {
  has_resume?: boolean | null;
  funnel_no?: number | null;
  // Funnel Inactive bucket — terminated / completed placement AND rejected by client /
  // ghosted / backed out (one merged bucket). The banner above the activities shows it.
  funnel_inactive?: boolean;
  funnel_inactive_reason?: string | null;
  funnel_inactive_days_left?: number | null;
};

interface CandidateExpandedRowProps {
  candidate: ExpandedCandidate;
  /** "candidates" list: Add to funnel / Not interested / Wrong contact info / Do not contact / Retired.
   *  "funnel" list: Add notes / Not interested / Remove from funnel. */
  variant: "candidates" | "funnel";
  onUpdated: () => void;
}

/**
 * The expanded candidate row — 40% Activities / 20% Add note / 40% AI recommendations.
 * Same panel layout on the Candidates list and the Funnel list; only the notes-panel
 * actions differ by variant. The note IS what the candidate said (replies are
 * inferred from notes — no provider API).
 */
export function CandidateExpandedRow({ candidate, variant, onUpdated }: CandidateExpandedRowProps) {
  const { navigate } = useAppStore();
  const [logs, setLogs] = useState<ContactLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // Active submissions — "where they are" section below the AI recommendations
  const [activeSubs, setActiveSubs] = useState<{ id: string; stage: string; job_title?: string; internal_job_id?: number | null; created_at: string }[]>([]);

  const c = candidate as Required<Pick<ExpandedCandidate, "id">> & ExpandedCandidate;

  useEffect(() => {
    let cancelled = false;
    setLoadingLogs(true);
    apiFetch<{ items: ContactLog[] }>(`/api/v1/candidates/${c.id}/contact-log`)
      .then((d) => { if (!cancelled) setLogs(d.items || []); })
      .catch(() => { if (!cancelled) setLogs([]); })
      .finally(() => { if (!cancelled) setLoadingLogs(false); });
    // Active submissions — shown only while the candidate is submitted; once there are
    // none, this section stays hidden (nothing "normal" shows after)
    apiFetch<{ items: { id: string; stage: string; status: string; job_title?: string; internal_job_id?: number | null; created_at: string }[] }>(
      `/api/v1/submissions?candidate_id=${c.id}`
    )
      .then((d) => {
        if (!cancelled) {
          setActiveSubs(
            (d.items || []).filter((s) => s.status === "active" && !["REJECTED", "PLACED"].includes(s.stage))
          );
        }
      })
      .catch(() => { if (!cancelled) setActiveSubs([]); });
    return () => { cancelled = true; };
  }, [c.id]);

  const sortedLogs = [...logs].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  const visibleLogs = sortedLogs.slice(0, MAX_ACTIVITIES);
  const hasMore = sortedLogs.length > MAX_ACTIVITIES;

  async function postLog(payload: Record<string, unknown>, successMsg: string) {
    setSaving(true);
    try {
      const res = await apiFetch<{ funnel_full?: boolean; cleaned_up?: boolean; funnel_count?: number; funnel_limit?: number }>(
        `/api/v1/candidates/${c.id}/contact-log`,
        { method: "POST", body: JSON.stringify(payload) }
      );
      if (res?.cleaned_up) {
        toast.warning(
          `Fake-activity pattern detected — ${c.first_name} cleaned up from your funnel`
        );
      } else if (res?.funnel_full) {
        toast.error(
          `Your funnel is full (${res.funnel_count ?? ""}/${res.funnel_limit ?? ""}) — reduce it or clean up before adding more`
        );
      } else {
        toast.success(successMsg);
      }
      const d = await apiFetch<{ items: ContactLog[] }>(`/api/v1/candidates/${c.id}/contact-log`);
      setLogs(d.items || []);
      onUpdated();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Candidates list — Add to funnel. The note (what the candidate said) is compulsory. */
  async function addToFunnel() {
    if (!note.trim()) {
      toast.error("Note required.");
      return;
    }
    const ok = await postLog(
      {
        method: "status_change",
        outcome: "in_funnel",
        note: note.trim(),
      },
      `${c.first_name} added to your funnel`
    );
    if (ok) setNote("");
  }

  /** Funnel list — Add notes: what the candidate said → logged on the timeline.
   *  v43 — neutral toast: response-worded notes update "last responded",
   *  attempt-worded ones ("tried call, no response") only "last contacted". */
  async function addNotes() {
    if (!note.trim()) {
      toast.error("Note required.");
      return;
    }
    const ok = await postLog(
      { method: "note", outcome: "replied", note: note.trim() },
      `Note added`
    );
    if (ok) setNote("");
  }

  /** Not interested — a response from the candidate (updates last responded). */
  async function markNotInterested() {
    await postLog(
      { method: "status_change", outcome: "not_interested", note: "Not interested" },
      `Not interested noted for ${c.first_name}`
    );
  }

  /** Funnel list — Remove from funnel: back to the normal candidates list. */
  async function removeFromFunnel() {
    await postLog(
      { method: "status_change", outcome: "remove_from_funnel", note: note.trim() || null },
      `${c.first_name} removed from your funnel — back in the candidates list`
    );
  }

  const hasResume = !!c.has_resume;

  // ===== AI recommendation (rule-based: resume + activity) =====
  const aiSummary = hasResume
    ? {
        headline: "Resume on file — match against open jobs",
        body: `${c.first_name}'s resume is on file. Run the job match and send the top ${c.profession || ""} ${
          c.specialty || ""
        } openings while they're warm.`,
      }
    : {
        headline: "No resume on file — call to qualify first",
        body: `No resume on file yet. Call ${c.first_name} to qualify interest, then upload the resume to unlock job matching.`,
      };

  const contactTarget = () => ({
    id: c.id,
    first_name: c.first_name,
    last_name: c.last_name,
    email: c.email,
    phone: c.phone,
    alreadyInFunnel: variant === "funnel",
  });

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-100 bg-white p-3 lg:flex-row">
      {/* ===== 40% — Activities (view-notes style, latest 10, vertical scroll) ===== */}
      <div className="w-full lg:w-[40%]">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-900">Activities</p>
          <button
            onClick={() => navigate("candidate-detail", { id: c.id, tab: "activities" })}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
          >
            More <ChevronRight className="h-3 w-3" />
          </button>
        </div>
        {/* Inactive banner — the candidate is back in the funnel after a placement ended
            (terminated / completed) or after a rejection / ghost / backout. Shown ABOVE
            the responded/activities area — "Inactive • Xd left", no dates. */}
        {(candidate as ExpandedCandidate).funnel_inactive && (
          <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200">
              <PauseCircle className="h-3.5 w-3.5 text-slate-600" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">
                Inactive
                {(candidate as ExpandedCandidate).funnel_inactive_days_left != null && (
                  <span className="ml-1 font-semibold text-slate-500">
                    • {(candidate as ExpandedCandidate).funnel_inactive_days_left}d left
                  </span>
                )}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {(candidate as ExpandedCandidate).funnel_inactive_reason || "Back in your funnel"} — pitch a new job to re-place them
              </p>
            </div>
          </div>
        )}
        {/* overflow-y-scroll — the scrollbar track stays visible */}
        <div className="mt-1.5 max-h-52 space-y-1.5 overflow-y-scroll pr-1">
          {loadingLogs ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-slate-300" />
            </div>
          ) : visibleLogs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-muted-foreground">
              No activities yet
            </p>
          ) : (
            visibleLogs.map((log) => {
              const Icon = METHOD_ICONS[log.method] || FileText;
              const isResponse = log.outcome === "replied" || log.outcome === "connected";
              return (
                <div key={log.id} className="flex items-start gap-2.5 rounded-lg border border-slate-100 p-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100">
                    {isResponse ? <Reply className="h-3.5 w-3.5 text-emerald-600" /> : <Icon className="h-3.5 w-3.5 text-slate-600" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isResponse && (
                        <Badge className="px-1.5 py-0 text-[9px] bg-emerald-100 text-emerald-700">Response</Badge>
                      )}
                      <Badge variant="outline" className="px-1.5 py-0 text-[9px] capitalize">
                        {log.method.replace(/_/g, " ")}
                      </Badge>
                      {log.outcome && log.outcome !== "note" && (
                        <Badge className={cn("px-1.5 py-0 text-[9px]", OUTCOME_COLORS[log.outcome] || "bg-slate-100 text-slate-600")}>
                          {OUTCOME_TITLES[log.outcome] || log.outcome.replace(/_/g, " ")}
                        </Badge>
                      )}
                      <span className="text-[11px] font-semibold text-slate-900">{log.user_name}</span>
                    </div>
                    {log.note && (
                      <p className="mt-0.5 line-clamp-2 text-xs font-medium text-slate-900">{log.note}</p>
                    )}
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {format(new Date(log.created_at), "MMM d, yyyy 'at' h:mm a")}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {hasMore && (
          <button
            onClick={() => navigate("candidate-detail", { id: c.id, tab: "activities" })}
            className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
          >
            View all {sortedLogs.length} activities on profile <ChevronRight className="h-3 w-3" />
          </button>
        )}
        {/* Buttons below the activity panel — Email → Call → SMS → Profile (all green) */}
        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
          <Button
            size="sm"
            className="h-8 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            onClick={() => startIndividualContact(contactTarget(), "email")}
          >
            <Mail className="mr-1 h-3.5 w-3.5" /> Email
          </Button>
          <Button
            size="sm"
            className="h-8 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            onClick={() => startIndividualContact(contactTarget(), "call")}
          >
            <Phone className="mr-1 h-3.5 w-3.5" /> Call
          </Button>
          <Button
            size="sm"
            className="h-8 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            onClick={() => startIndividualContact(contactTarget(), "sms")}
          >
            <MessageSquare className="mr-1 h-3.5 w-3.5" /> SMS
          </Button>
          <Button
            size="sm"
            className="h-8 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            onClick={() => window.open(`/candidate/${c.id}`, "_blank", "noopener,noreferrer")}
          >
            <User className="mr-1 h-3.5 w-3.5" /> See Profile
          </Button>
        </div>
      </div>

      {/* ===== 20% — Add note (what the candidate said) + variant actions ===== */}
      <div className="w-full lg:w-[20%] lg:border-x lg:border-slate-100 lg:px-3">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-900">
          {variant === "funnel" ? "Add notes" : "Add note"}
        </p>
        <Textarea
          rows={3}
          placeholder="Type what happened."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1.5 min-h-[70px] text-xs"
        />

        {variant === "candidates" ? (
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
            <Button
              size="sm"
              disabled={saving}
              onClick={addToFunnel}
              className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              <UserPlus className="mr-1 h-3 w-3" /> Add to funnel
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={markNotInterested}
              className="h-8 w-full justify-start border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700"
            >
              <ThumbsDown className="mr-1 h-3 w-3" /> Not interested
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => postLog({ method: "status_change", outcome: "wrong_contact_info", note: "Wrong contact info" }, `${c.first_name} marked as Wrong contact info`)}
              className="h-8 w-full justify-start border-slate-200 px-2 text-[11px] text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              <PhoneOff className="mr-1 h-3 w-3" /> Wrong contact info
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => postLog({ method: "status_change", outcome: "do_not_contact", note: "Do not contact" }, `${c.first_name} marked as Do not contact`)}
              className="h-8 w-full justify-start border-slate-200 px-2 text-[11px] text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              <Ban className="mr-1 h-3 w-3" /> Do not contact
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => postLog({ method: "status_change", outcome: "retired", note: "Retired" }, `${c.first_name} marked as Retired`)}
              className="h-8 w-full justify-start border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50"
            >
              <Clock className="mr-1 h-3 w-3" /> Retired
            </Button>
          </div>
        ) : (
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
            <Button
              size="sm"
              disabled={saving}
              onClick={addNotes}
              className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <StickyNote className="mr-1 h-3 w-3" />}
              Add notes
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={markNotInterested}
              className="h-8 w-full justify-start border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700"
            >
              <ThumbsDown className="mr-1 h-3 w-3" /> Not interested
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={removeFromFunnel}
              className="h-8 w-full justify-start border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              <UserMinus className="mr-1 h-3 w-3" /> Remove from funnel
            </Button>
          </div>
        )}
      </div>

      {/* ===== 40% — AI recommendations (resume + activity) ===== */}
      <div className="w-full lg:w-[40%]">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-violet-600">
            <Sparkles className="h-3 w-3" /> AI recommendations
          </p>
          <Badge
            variant="outline"
            className={cn(
              "px-1.5 py-0 text-[9px] font-semibold",
              hasResume
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700"
            )}
          >
            {hasResume ? "Resume on file" : "No resume"}
          </Badge>
        </div>

        {/* Summary + actionable suggestion */}
        <div className="mt-1.5 rounded-lg border border-violet-100 bg-gradient-to-b from-violet-50/60 to-white p-2.5">
          <p className="flex items-start gap-1.5 text-xs font-semibold text-slate-900">
            {hasResume ? (
              <FileCheck2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            ) : (
              <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            )}
            {aiSummary.headline}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{aiSummary.body}</p>
          <p className="mt-1.5 border-t border-violet-100 pt-1.5 text-[10px] text-muted-foreground">
            Last contacted {c.last_contacted_at ? formatDistanceToNow(new Date(c.last_contacted_at), { addSuffix: true }) : "—"}
            {c.last_contact_method ? ` via ${c.last_contact_method.replace(/_/g, " ")}` : ""}
            {" • "}
            {c.last_responded_at
              ? `replied ${formatDistanceToNow(new Date(c.last_responded_at), { addSuffix: true })}`
              : "no response yet"}
          </p>
        </div>

        {/* Where they are — active submissions BELOW the AI recommendations. Visible only
            while submitted; click anywhere → the Submitted page for this candidate. */}
        {activeSubs.length > 0 && (
          <div className="mt-2">
            <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-blue-600">
              <Send className="h-3 w-3" /> Submitted — where they are
            </p>
            <div className="mt-1.5 space-y-1.5">
              {activeSubs.map((s) => {
                const badge = SUB_STAGE_BADGES[s.stage] || { label: s.stage, cls: "bg-slate-100 text-slate-700" };
                return (
                  <button
                    key={s.id}
                    onClick={() => navigate("submitted", { q: `${c.first_name} ${c.last_name}` })}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-2 text-left transition-colors hover:border-blue-200 hover:bg-blue-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        <span className="font-mono text-[10px] text-slate-500 mr-1">
                          #{s.internal_job_id != null ? String(s.internal_job_id).padStart(3, "0") : "—"}
                        </span>
                        {s.job_title || "Job"}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Submitted {formatDistanceToNow(new Date(s.created_at), { addSuffix: true })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge className={cn("text-[9px] font-semibold whitespace-nowrap", badge.cls)} variant="secondary">
                        {badge.label}
                      </Badge>
                      <ChevronRight className="h-3 w-3 text-slate-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
