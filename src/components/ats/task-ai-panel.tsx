"use client";

/**
 * v49 — TASK + AI RECOMMENDATIONS panel (shared)
 * The recruiter dashboard and the manager's TEAM dashboard render the EXACT
 * same "Task (60%) + AI Recommended (40%)" card — extracted so both stay in
 * sync. The recruiter feeds their own (/dashboard/recruiter); the manager
 * (managerMode) feeds the note-driven team data (/manager/tasks) — v55: every
 * note the team's Submitted / Onboarding / Placement candidates received in the
 * last 7 days becomes a card with [Add task to recruiter] + [Ignore]. Adding
 * creates a REAL task on the owning recruiter's board and notifies them;
 * submission cards start "already added" — clicking again removes the task.
 */

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  PhoneCall,
  Reply,
  ListTodo,
  UserPlus,
  Sparkles,
  Mail,
  Phone,
  MessageSquare,
  ChevronDown,
  StickyNote,
  Check,
  X,
  ClipboardList,
  Filter,
  Send,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { startIndividualContact } from "@/lib/contact-timer-store";

export interface TaskItem {
  id: string;
  kind: string;
  stage: "active" | "onboarding" | "submitted" | "funnel";
  title: string;
  subtitle: string;
  note: string | null;
  note_author: string | null;
  note_role: string | null;
  note_at: string | null;
  badge: string | null;
  badge_tone: "emerald" | "amber" | "red" | "slate" | "blue" | "violet";
  priority: number; // 0 replied · 1 critical · 2 act today · 3 follow-up · 4 redirect · 5 default
  task_key: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  specialty: string | null;
  email: string | null;
  phone: string | null;
  // v55 — manager note-task fields: who owns the candidate + the toggle state
  recruiter_id?: string | null;
  recruiter_name?: string | null;
  assigned?: boolean;
  // v160 — the recruiter's REPORTING MANAGER ("Add to reporting manager"):
  // the target of the second task button + its live toggle state
  reporting_manager_id?: string | null;
  reporting_manager_name?: string | null;
  manager_assigned?: boolean;
}

export interface TaskGroup {
  key: string;
  label: string;
  count: number;
  items: TaskItem[];
}

export interface AiInsight {
  id: string;
  stage: string;
  priority: number; // 1 act now · 2 today · 3 good to do
  title: string;
  why: string;
  candidate_id: string | null;
  candidate_name: string | null;
  task_title: string | null;
  task_key: string | null;
  // v160 — candidate-less insights (client traction, manager targets,
  // recruiter quiet) route their Make Task to this assignee's board
  assignee_id?: string | null;
  assignee_name?: string | null;
}

export interface DashboardDailyLog {
  stage: string;
  candidate_id: string;
  candidate_name: string;
  note: string;
  author: string;
  role: string;
  created_at: string;
}

// Stage chips on the AI suggestions — which box the candidate sits in
const AI_STAGE_STYLES: Record<string, { label: string; badge: string }> = {
  active: { label: "Active", badge: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" },
  onboarding: { label: "Onboarding", badge: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" },
  submitted: { label: "Submitted", badge: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" },
  funnel: { label: "Funnel", badge: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" },
  // v54 — manager team-morale insights (about a recruiter, not a candidate)
  team: { label: "Team", badge: "bg-violet-100 text-violet-700 hover:bg-violet-100" },
};

const BADGE_TONES: Record<string, string> = {
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  red: "bg-red-50 text-red-700 border-red-200",
  slate: "bg-slate-100 text-slate-600 border-slate-200",
  blue: "bg-blue-50 text-blue-700 border-blue-200",
  violet: "bg-violet-50 text-violet-700 border-violet-200",
};

const GROUP_ICONS: Record<string, React.ElementType> = {
  active: ListTodo,
  onboarding: ClipboardList,
  submitted: Send,
  funnel: Filter,
};

/** "2d ago" / "5h ago" / "just now" — for the note author line in task expansions. */
function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 0 ? "today" : `${days}d ago`;
}

export function TaskAiPanel({
  taskGroups,
  initialInsights,
  dailyLogs,
  aiOpportunities,
  ignoredInsights,
  onReload,
  managerMode = false,
}: {
  taskGroups: TaskGroup[];
  initialInsights: AiInsight[];
  dailyLogs: DashboardDailyLog[];
  aiOpportunities: AiInsight[];
  ignoredInsights: string[];
  onReload: () => void;
  /** v55 — manager dashboard: note cards get [Add task to recruiter] + [Ignore] */
  managerMode?: boolean;
}) {
  const [insights, setInsights] = useState<AiInsight[]>(initialInsights);
  const [ignoredKeys, setIgnoredKeys] = useState<Set<string>>(new Set(ignoredInsights));
  const [hiddenTaskKeys, setHiddenTaskKeys] = useState<Set<string>>(new Set());
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  // Fresh payload after a parent reload — fallback insights + ignore list sync
  useEffect(() => { setInsights(initialInsights); }, [initialInsights]);
  useEffect(() => { setIgnoredKeys(new Set(ignoredInsights)); }, [ignoredInsights]);

  // AI pass — reads ONLY the stage boxes' daily logs (Groq when configured,
  // the same rule engine otherwise — the UI never shows which)
  useEffect(() => {
    let cancelled = false;
    // v165 — Groq usage ledger: log the AI call (append-only, fire-and-forget)
    apiFetch("/api/v1/super/groq-log", { method: "POST", body: JSON.stringify({ endpoint: "dashboard-insights" }) }).catch(() => {});
    apiFetch<{ insights: AiInsight[] }>("/api/ai/dashboard-insights", {
      method: "POST",
      body: JSON.stringify({
        today: new Date().toISOString().slice(0, 10),
        logs: dailyLogs || [],
        opportunities: aiOpportunities || [],
      }),
    })
      .then((r) => {
        if (cancelled || !r?.insights?.length) return;
        setInsights(r.insights);
      })
      .catch(() => {
        /* the fallback insights from the payload stay — never empty */
      });
    return () => { cancelled = true; };
  }, [dailyLogs, aiOpportunities]);

  // Task expansion — Add Note straight into the candidate's timeline. The signal
  // engine re-reads it on refresh: a resolution note ("timesheet received") closes
  // the task AND its AI alert — nothing goes stale.
  async function addNoteFromTask(item: TaskItem) {
    if (!item.candidate_id) return;
    const text = (noteDrafts[item.id] || "").trim();
    if (!text) {
      toast.error("Type the note first");
      return;
    }
    setBusy(item.id);
    try {
      await apiFetch(`/api/v1/candidates/${item.candidate_id}/contact-log`, {
        method: "POST",
        body: JSON.stringify({ method: "note", outcome: "logged", note: text }),
      });
      toast.success("Note added to the timeline");
      setNoteDrafts((d) => ({ ...d, [item.id]: "" }));
      setExpandedTask(null);
      onReload();
    } catch {
      toast.error("Failed to add the note");
    }
    setBusy(null);
  }

  // AI suggestion → a real task in the candidate's CURRENT stage group.
  // v56 — the moment the task is created, the recommendation is REMOVED from
  // the AI list (locally + the key persists server-side, so it never returns).
  // v160 — Make Task works for candidate-less insights too: when the card
  // carries assignee_id, the task routes straight to that person's board
  // (the reporting manager) and they get notified.
  async function makeTask(r: AiInsight) {
    if (!r.candidate_id && !r.assignee_id) return;
    setBusy(r.id);
    try {
      const payload = r.candidate_id
        ? { candidate_id: r.candidate_id, title: r.task_title || r.title, note: r.why, task_key: r.task_key }
        : { assignee_id: r.assignee_id, title: r.task_title || r.title, note: r.why, task_key: r.task_key };
      const t = await apiFetch<{ stage?: string }>("/api/v1/tasks", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast.success(
        r.candidate_id
          ? `Task added — it landed in the ${(t?.stage || r.stage).toString().charAt(0).toUpperCase() + (t?.stage || r.stage).toString().slice(1)} group`
          : `Task added — it landed on ${(r.assignee_name || "the manager").split(" ")[0]}'s list — they've been notified`
      );
      const key = r.task_key || r.id;
      setIgnoredKeys((s) => new Set(s).add(key));
      setInsights((list) => list.filter((i) => (i.task_key || i.id) !== key));
      onReload();
    } catch {
      toast.error("Could not create the task");
    }
    setBusy(null);
  }

  async function ignoreInsight(r: AiInsight) {
    const key = r.task_key || r.id;
    setIgnoredKeys((s) => new Set(s).add(key));
    setInsights((list) => list.filter((i) => (i.task_key || i.id) !== key));
    try {
      await apiFetch("/api/v1/ai/ignore", { method: "POST", body: JSON.stringify({ key }) });
    } catch {
      /* session-only ignore is fine */
    }
  }

  // v55 — manager note cards: "Add task to recruiter" creates a REAL task on
  // the owning recruiter's board (and notifies them); clicking the green
  // "Added" state again REMOVES it from the recruiter's list (toggle).
  async function toggleRecruiterTask(item: TaskItem) {
    if (!item.candidate_id) return;
    const assign = !item.assigned;
    setBusy(item.id);
    try {
      await apiFetch(`/api/v1/manager/note-tasks/${assign ? "assign" : "unassign"}`, {
        method: "POST",
        body: JSON.stringify({ candidate_id: item.candidate_id }),
      });
      toast.success(
        assign
          ? `Task added to ${(item.recruiter_name || "the recruiter").split(" ")[0]}'s list — they've been notified`
          : `Task removed from ${(item.recruiter_name || "the recruiter").split(" ")[0]}'s list`
      );
      onReload();
    } catch {
      toast.error("Could not update the recruiter's task");
    }
    setBusy(null);
  }

  // v160 — the admin's "Add to reporting manager": a REAL task on the
  // reporting manager's board (the manager whose team owns this recruiter),
  // with a notification. Same toggle behavior as the recruiter button.
  async function toggleManagerTask(item: TaskItem) {
    if (!item.candidate_id || !item.reporting_manager_id) return;
    const assign = !item.manager_assigned;
    setBusy(item.id);
    try {
      await apiFetch(`/api/v1/admin/manager-tasks/${assign ? "assign" : "unassign"}`, {
        method: "POST",
        body: JSON.stringify({ candidate_id: item.candidate_id }),
      });
      toast.success(
        assign
          ? `Task added to ${(item.reporting_manager_name || "the manager").split(" ")[0]}'s list — they've been notified`
          : `Task removed from ${(item.reporting_manager_name || "the manager").split(" ")[0]}'s list`
      );
      onReload();
    } catch {
      toast.error("Could not update the manager's task");
    }
    setBusy(null);
  }

  // Ignore on a task: hides it and (via the shared task_key) its AI alert too.
  // A NEW occurrence later (a fresh problem note) re-opens with a new key.
  async function ignoreTask(item: TaskItem) {
    const key = item.task_key || item.id;
    setBusy(item.id);
    setHiddenTaskKeys((s) => new Set(s).add(key));
    setExpandedTask((prev) => (prev === item.id ? null : prev));
    try {
      await apiFetch("/api/v1/tasks/ignore", { method: "POST", body: JSON.stringify({ key }) });
      toast.success("Task ignored — it won't show again unless it re-triggers");
    } catch {
      toast.error("Could not ignore the task");
    }
    setBusy(null);
    onReload();
  }

  const visibleInsights = insights.filter((i) => !ignoredKeys.has(i.task_key || i.id));
  const taskHasKey = (key: string | null) =>
    !!key && taskGroups.some((g) => g.items.some((t) => t.task_key === key));
  // Ignored tasks drop out of every group + the action-item count
  const visibleGroups = taskGroups
    .map((g) => ({ ...g, items: g.items.filter((t) => !hiddenTaskKeys.has(t.task_key || t.id)) }))
    .filter((g) => g.items.length > 0);
  const actionItems = visibleGroups.reduce((n, g) => n + g.items.length, 0);

  return (
    <Card className="border-slate-200/80 shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm">
            <ListTodo className="h-4 w-4" />
          </div>
          <CardTitle className="text-base">Task</CardTitle>
        </div>
        {actionItems > 0 && (
          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
            {actionItems} action items
          </Badge>
        )}
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-5 lg:flex-row">
          {/* LEFT (60%) — stage groups, each sorted by priority (0 replied → 1 critical → …) */}
          <div className="w-full lg:w-[60%]">
            <div className="max-h-[560px] space-y-5 overflow-y-scroll pr-1">
              {visibleGroups.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-muted-foreground">
                  {managerMode
                    ? "Nothing to act on — notes the team's Submitted, Onboarding and Placement candidates receive will show up here."
                    : "Nothing needs attention right now — new notes and activity will surface here."}
                </p>
              )}
              {visibleGroups.map((group) => {
                const GroupIcon = GROUP_ICONS[group.key] || ListTodo;
                if (group.items.length === 0) return null;
                return (
                  <div key={group.key}>
                    <div className="mb-2 flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">
                        <GroupIcon className="h-3.5 w-3.5 text-slate-600" />
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{group.label}</p>
                      <Badge variant="secondary" className="bg-slate-100 text-slate-600">{group.count}</Badge>
                    </div>
                    <div className="space-y-2">
                      {group.items.map((item) => {
                        const isExpanded = expandedTask === item.id;
                        return (
                          <div
                            key={item.id}
                            className={cn(
                              "rounded-lg border transition-all hover:shadow-sm",
                              item.kind === "client_response"
                                ? "border-emerald-300 bg-emerald-50/70 hover:border-emerald-400"
                                : item.kind === "manager_task"
                                ? "border-violet-200 bg-violet-50/40 hover:border-violet-300"
                                : item.kind === "note_task"
                                ? "border-violet-100 hover:border-violet-200"
                                : "border-slate-100 hover:border-slate-200",
                              item.priority === 1 && "border-l-2 border-l-red-400",
                              item.priority === 2 && item.kind !== "client_response" && "border-l-2 border-l-amber-400"
                            )}
                          >
                            <button
                              className="flex w-full items-center gap-3 p-3 text-left"
                              onClick={() => setExpandedTask((prev) => (prev === item.id ? null : item.id))}
                            >
                              <div
                                className={cn(
                                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-medium",
                                  item.badge_tone === "emerald"
                                    ? "bg-emerald-100 text-emerald-700"
                                    : item.badge_tone === "amber"
                                    ? "bg-amber-100 text-amber-700"
                                    : item.badge_tone === "red"
                                    ? "bg-red-100 text-red-700"
                                    : item.badge_tone === "blue"
                                    ? "bg-blue-100 text-blue-700"
                                    : item.badge_tone === "violet"
                                    ? "bg-violet-100 text-violet-700"
                                    : "bg-slate-100 text-slate-700"
                                )}
                              >
                                {item.kind === "response" || item.kind === "client_response" ? (
                                  <Reply className="h-4 w-4" />
                                ) : item.kind === "followup" ? (
                                  <PhoneCall className="h-4 w-4" />
                                ) : (
                                  item.candidate_name?.[0] || item.title[0]
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-slate-900">{item.title}</p>
                                <p
                                  className={cn(
                                    "mt-0.5 truncate text-xs",
                                    item.badge_tone === "emerald" ? "text-emerald-600" : "text-muted-foreground"
                                  )}
                                >
                                  {item.subtitle}
                                </p>
                              </div>
                              {item.badge && (
                                <Badge
                                  variant="outline"
                                  className={cn("shrink-0 text-[10px]", BADGE_TONES[item.badge_tone] || BADGE_TONES.slate)}
                                >
                                  {item.badge}
                                </Badge>
                              )}
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 text-slate-300 transition-transform",
                                  isExpanded && "rotate-180"
                                )}
                              />
                            </button>

                            {/* v55 — manager note cards: [Add task to recruiter] FIRST, then
                                [Ignore] — always visible on the card (no expansion needed).
                                Submission-stage cards start "Added to {recruiter}'s tasks";
                                clicking that again removes the task from the recruiter. */}
                            {managerMode && item.kind === "note_task" && (
                              <div className="flex items-center gap-1.5 border-t border-slate-100 px-3 py-2">
                                <Button
                                  size="sm"
                                  variant={item.assigned ? "outline" : "default"}
                                  disabled={busy === item.id}
                                  onClick={() => toggleRecruiterTask(item)}
                                  className={cn(
                                    "h-7 px-2.5 text-[11px] font-semibold",
                                    item.assigned
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800"
                                      : "bg-violet-600 text-white hover:bg-violet-700"
                                  )}
                                >
                                  {item.assigned ? (
                                    <>
                                      <Check className="mr-1 h-3 w-3" />
                                      Added to {(item.recruiter_name || "recruiter").split(" ")[0]}&apos;s tasks
                                    </>
                                  ) : (
                                    <>
                                      <ListTodo className="mr-1 h-3 w-3" /> Add task to recruiter
                                    </>
                                  )}
                                </Button>
                                {/* v160 — second target: the recruiter's REPORTING
                                    MANAGER (jiski team h ye) — escalates the card to
                                    that manager's own board with a notification */}
                                {item.reporting_manager_id && (
                                  <Button
                                    size="sm"
                                    variant={item.manager_assigned ? "outline" : "default"}
                                    disabled={busy === item.id}
                                    onClick={() => toggleManagerTask(item)}
                                    className={cn(
                                      "h-7 px-2.5 text-[11px] font-semibold",
                                      item.manager_assigned
                                        ? "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 hover:text-violet-800"
                                        : "border-violet-200 bg-white text-violet-700 hover:bg-violet-50"
                                    )}
                                  >
                                    {item.manager_assigned ? (
                                      <>
                                        <Check className="mr-1 h-3 w-3" />
                                        Added to {(item.reporting_manager_name || "manager").split(" ")[0]}&apos;s tasks
                                      </>
                                    ) : (
                                      <>
                                        <UserPlus className="mr-1 h-3 w-3" /> Add to reporting manager
                                      </>
                                    )}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy === item.id}
                                  onClick={() => ignoreTask(item)}
                                  className="h-7 px-2 text-[11px] text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                                >
                                  <X className="mr-0.5 h-3 w-3" /> Ignore
                                </Button>
                              </div>
                            )}

                            {/* Expanded — the note that opened this (kisne + kab dala), Add Note, contacts */}
                            {isExpanded && (
                              <div className="border-t border-slate-100 px-3 py-2.5">
                                {item.note && (
                                  <div className="mb-2.5 rounded-md bg-slate-50 p-2">
                                    <p className="text-xs text-slate-600">{item.note}</p>
                                    {item.note_author && (
                                      <p className="mt-1 text-[10px] font-medium text-slate-400">
                                        — {item.note_author}
                                        {item.note_at ? ` • ${timeAgo(item.note_at)}` : ""}
                                      </p>
                                    )}
                                  </div>
                                )}

                                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                  Add note
                                </p>
                                <Textarea
                                  rows={2}
                                  placeholder="Type what happened."
                                  value={noteDrafts[item.id] || ""}
                                  onChange={(e) => setNoteDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                                  className="min-h-[54px] text-xs"
                                />
                                <Button
                                  size="sm"
                                  disabled={busy === item.id || !(noteDrafts[item.id] || "").trim()}
                                  onClick={() => addNoteFromTask(item)}
                                  className="mt-1.5 h-7 bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  <StickyNote className="mr-1 h-3 w-3" /> Add note
                                </Button>

                                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                                  {item.email && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 border-slate-200 px-2 text-[11px] text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                                      onClick={() =>
                                        startIndividualContact(
                                          {
                                            id: item.candidate_id || "",
                                            first_name: item.candidate_name?.split(" ")[0] || "",
                                            last_name: item.candidate_name?.split(" ").slice(1).join(" ") || "",
                                            email: item.email,
                                            phone: item.phone,
                                            alreadyInFunnel: true,
                                          },
                                          "email"
                                        )
                                      }
                                    >
                                      <Mail className="mr-1 h-3 w-3" /> Email
                                    </Button>
                                  )}
                                  {item.phone && (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 border-slate-200 px-2 text-[11px] text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
                                        onClick={() =>
                                          startIndividualContact(
                                            {
                                              id: item.candidate_id || "",
                                              first_name: item.candidate_name?.split(" ")[0] || "",
                                              last_name: item.candidate_name?.split(" ").slice(1).join(" ") || "",
                                              email: item.email,
                                              phone: item.phone,
                                              alreadyInFunnel: true,
                                            },
                                            "call"
                                          )
                                        }
                                      >
                                        <Phone className="mr-1 h-3 w-3" /> Call
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 border-slate-200 px-2 text-[11px] text-slate-600 hover:border-sky-200 hover:bg-sky-50 hover:text-sky-700"
                                        onClick={() =>
                                          startIndividualContact(
                                            {
                                              id: item.candidate_id || "",
                                              first_name: item.candidate_name?.split(" ")[0] || "",
                                              last_name: item.candidate_name?.split(" ").slice(1).join(" ") || "",
                                              email: item.email,
                                              phone: item.phone,
                                              alreadyInFunnel: true,
                                            },
                                            "sms"
                                          )
                                        }
                                      >
                                        <MessageSquare className="mr-1 h-3 w-3" /> SMS
                                      </Button>
                                    </>
                                  )}
                                  {item.candidate_id && !(managerMode && item.kind === "note_task") && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={busy === item.id}
                                      onClick={() => ignoreTask(item)}
                                      className="h-7 px-2 text-[11px] text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                                    >
                                      <X className="mr-0.5 h-3 w-3" /> Ignore
                                    </Button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT (40%) — AI suggestions: read-only, the user stays in control */}
          <div className="w-full lg:w-[40%]">
            <div className="h-full rounded-xl border border-violet-200 bg-gradient-to-b from-violet-50/60 to-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white shadow-sm">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">AI Recommended</p>
                    <p className="truncate text-xs text-muted-foreground">
                      Reads daily notes &amp; activity across all four stages
                    </p>
                  </div>
                </div>
                {visibleInsights.length > 0 && (
                  <Badge variant="outline" className="bg-violet-50 text-violet-700 border-violet-200">
                    {visibleInsights.length} suggestions
                  </Badge>
                )}
              </div>
              <div className="mt-3 max-h-[480px] space-y-2 overflow-y-scroll pr-1">
                {visibleInsights.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-violet-200 bg-white p-3 text-xs text-muted-foreground">
                    Nothing needs attention right now — new notes and activity will surface here.
                  </p>
                ) : (
                  visibleInsights.map((r) => {
                    const stageStyle = AI_STAGE_STYLES[r.stage] || AI_STAGE_STYLES.funnel;
                    const alreadyTask = taskHasKey(r.task_key);
                    return (
                      <div
                        key={r.id}
                        className={cn(
                          "rounded-lg border bg-white p-3",
                          r.priority === 1 ? "border-red-200" : "border-slate-100"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge className={`${stageStyle.badge} shrink-0 text-[10px] font-semibold uppercase tracking-wide`}>
                              {stageStyle.label}
                            </Badge>
                            {r.priority === 1 && (
                              <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200 text-[10px]">
                                Urgent
                              </Badge>
                            )}
                          </div>
                        </div>
                        <p className="mt-1.5 text-sm font-medium text-slate-900">{r.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{r.why}</p>
                        <div className="mt-2 flex items-center gap-1.5">
                          {alreadyTask ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-500">
                              <Check className="h-3 w-3 text-emerald-600" /> Task already in your list
                            </span>
                          ) : (
                            (r.candidate_id || r.assignee_id) && (
                              <>
                                <Button
                                  size="sm"
                                  disabled={busy === r.id}
                                  onClick={() => makeTask(r)}
                                  className="h-7 bg-violet-600 px-2.5 text-[11px] font-semibold text-white hover:bg-violet-700"
                                >
                                  <ListTodo className="mr-1 h-3 w-3" /> Make Task
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy === r.id}
                                  onClick={() => ignoreInsight(r)}
                                  className="h-7 px-2 text-[11px] text-slate-400 hover:text-slate-600"
                                >
                                  <X className="mr-0.5 h-3 w-3" /> Ignore
                                </Button>
                              </>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
