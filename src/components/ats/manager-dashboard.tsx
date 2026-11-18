"use client";

/**
 * v53/v54 — MANAGER DASHBOARD (team-level, SAME LAYOUT + BEHAVIOR AS THE RECRUITER'S)
 * The four stage cards open the SAME stage pages the recruiter gets (FunnelList /
 * SubmittedList / OnboardingList / PlacementList in teamMode).
 * v53: (1) no page-level recruiter dropdown — filtering by recruiter happens on
 * the stage pages via the Recruiter chips; (2) no per-category sub-stats on the
 * cards — the recruiters' names (with their count in that stage) are the card
 * body instead; (3) the text under every stage label shows the TOTAL NUMBER of
 * recruiters on the team. Inside every stage box: MAX 6 recruiter names,
 * biggest pipeline first — a bigger team's remaining recruiters are visible on
 * the stage page you open by clicking the box.
 * v54 — ASSIGNED CLIENTS shows ONLY the manager's own clients (a manager does
 * not own every client in the org) — seeded via job.assigned_manager_id — and
 * the GM badge shows DOLLARS PER HOUR (blended gross_profit / guaranteed_hours
 * across the client's running submissions), not a percentage. All money is USD.
 * Below: the SAME Task + AI recommendations panel as the recruiter.
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  TaskAiPanel,
  type TaskGroup,
  type AiInsight,
  type DashboardDailyLog,
} from "@/components/ats/task-ai-panel";
import {
  Filter,
  Send,
  ClipboardCheck,
  Trophy,
  Building2,
  CalendarClock,
  Briefcase,
  DollarSign,
  StickyNote,
} from "lucide-react";
import { cn } from "@/lib/utils";

/* ---------- payloads ---------- */

interface RecruiterRow {
  id: string;
  name: string;
  email: string;
  initials: string;
  funnel: number;
  submitted: number;
  onboarding: number;
  placement: number;
  total_pipeline: number;
  gm_hr: number;
  weekly_gm: number;
}

interface AssignedClient {
  client: string;
  jobs_count: number;
  jobs_assigned_today: number;
  subs: number;
  onboarding: number;
  placement: number;
  /** v54 — blended GM in DOLLARS PER HOUR (not a %) across the client's running deals */
  gm_hr: number | null;
  weekly_gm: number;
}

interface ManagerDashboardData {
  recruiters: RecruiterRow[];
  totals: {
    funnel: number;
    submitted: number;
    onboarding: number;
    placement: number;
    gm_hr: number;
    weekly_gm: number;
    team_size: number;
    pool_count: number;
    open_jobs: number;
  };
  breakdown: {
    submitted_categories: Record<string, number>;
    onboarding_categories: Record<string, number>;
    placement_categories: Record<string, number>;
  };
  funnel_categories: {
    new_leads: number;
    potential: number;
    funnel_submitted: number;
    inactive: number;
    no_response: number;
    exiting: number;
  };
  assigned_clients: AssignedClient[];
}

interface TeamTasks {
  task_groups: TaskGroup[];
  ai_recommendations: AiInsight[];
  ai_opportunities: AiInsight[];
  daily_logs: DashboardDailyLog[];
  ignored_insights: string[];
}

/* ---------- labels ---------- */

const STAGE_CARDS = [
  { key: "funnel", label: "Funnel", icon: Filter, bg: "bg-emerald-50 border-emerald-200" },
  { key: "submitted", label: "Submitted", icon: Send, bg: "bg-emerald-50 border-emerald-200" },
  { key: "onboarding", label: "Onboarding", icon: ClipboardCheck, bg: "bg-emerald-50 border-emerald-200" },
  { key: "placement", label: "Placement", icon: Trophy, bg: "bg-emerald-50 border-emerald-200" },
] as const;
type StageKey = (typeof STAGE_CARDS)[number]["key"];

/* ---------- component ---------- */

export function ManagerDashboard() {
  const { navigate } = useAppStore();
  const [dash, setDash] = useState<ManagerDashboardData | null>(null);
  const [tasks, setTasks] = useState<TeamTasks | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = () => setReloadKey((k) => k + 1);

  // v53 — no page-level recruiter dropdown anymore: the dashboard is ALWAYS the
  // whole team; per-recruiter filtering lives on the stage pages (Recruiter chips)
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [d, t] = await Promise.all([
        apiFetch<ManagerDashboardData>(`/api/v1/manager/dashboard`),
        apiFetch<TeamTasks>(`/api/v1/manager/tasks`),
      ]);
      setDash(d);
      setTasks(t);
    } catch (e) {
      navigate("dashboard"); // never break the shell — errors toast via the panel
      console.error("Manager dashboard load failed", e);
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    fetchData();
  }, [fetchData, reloadKey]);

  // v53 — the text under each stage label shows the team's recruiter COUNT
  // (in the spot where "Whole Team" used to be)
  const teamSize = dash?.totals?.team_size ?? dash?.recruiters.length ?? 0;

  const stageCount = (key: StageKey): number => {
    if (!dash) return 0;
    const t = dash.totals as any;
    if (key === "funnel") return t.funnel || 0;
    return t[key] || 0;
  };

  // v53 — recruiters in a stage box: MAX 6 names, biggest pipeline first; a
  // bigger team's remaining recruiters are visible on the stage page the box opens.
  const topRecruiters = (key: StageKey): Array<{ id: string; name: string; count: number }> => {
    if (!dash) return [];
    return dash.recruiters
      .map((r) => ({ id: r.id, name: r.name, count: (r as any)[key] || 0 }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  };

  return (
    <div className="space-y-6">
      {/* Header — v53: the "All Recruiters (Team)" dropdown is GONE; recruiter
          filtering happens inside the stage pages (Recruiter chips there) */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back!</h2>
        <p className="text-sm text-muted-foreground">Your team&apos;s funnel — every recruiter, every stage</p>
      </div>

      {/* Four equal stage cards in ONE row — same look + click behavior as the recruiter's dashboard */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STAGE_CARDS.map((card) => {
          const Icon = card.icon;
          const recruitersInStage = topRecruiters(card.key);
          return (
            <Card
              key={card.key}
              className={cn(
                "premium-card border cursor-pointer transition-all hover:shadow-md",
                card.bg
              )}
              onClick={() => navigate(card.key)}
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
                    <Icon className="h-4 w-4" />
                  </div>
                  <Badge variant="secondary" className="text-lg font-bold bg-white shadow-sm">
                    {stageCount(card.key)}
                  </Badge>
                </div>
                <div className="mt-2">
                  <p className="font-bold text-base text-slate-900">{card.label}</p>
                  {/* v53 — total recruiters count where "Whole Team" used to sit */}
                  <p className="text-xs text-muted-foreground mt-0.5">{teamSize} Recruiters</p>
                </div>
                {/* v53 — the card body IS the recruiters: max 6, most candidates first.
                    Click a name = that recruiter's list; click the box = whole team. */}
                {recruitersInStage.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-emerald-200/70 pt-3">
                    {recruitersInStage.map((r) => (
                      <button
                        key={r.id}
                        title={`${r.name} — ${r.count} in ${card.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(card.key, { recruiter_id: r.id });
                        }}
                        className="inline-flex max-w-[130px] items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition-colors hover:bg-emerald-100"
                      >
                        <span className="truncate">{r.name}</span>
                        <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-bold text-emerald-700">{r.count}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 border-t border-emerald-200/70 pt-3">
                    <p className="text-[11px] text-muted-foreground">No candidates in {card.label.toLowerCase()} yet</p>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* ASSIGNED CLIENTS — subs / onboarding / placement / GM% per client + jobs + assigned today */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Building2 className="h-4 w-4 text-emerald-600" /> Assigned Clients
          </h3>
          <span className="text-xs text-muted-foreground">
            Jobs, today&apos;s assignments and the team&apos;s pipeline — client wise
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {loading
            ? Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-xl" />)
            : (dash?.assigned_clients || []).map((c) => (
                <Card key={c.client} className="border-slate-200 shadow-sm">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-bold text-slate-900" title={c.client}>{c.client}</p>
                      <span className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 text-xs font-bold",
                        c.gm_hr == null ? "bg-slate-100 text-slate-500" : "bg-emerald-50 text-emerald-700"
                      )}>
                        <DollarSign className="mr-0.5 inline h-3 w-3" />
                        GM {c.gm_hr != null ? `$${c.gm_hr.toFixed(2)}/hr` : "—"}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Briefcase className="h-3 w-3 text-slate-400" /> {c.jobs_count} jobs</span>
                      <span className="inline-flex items-center gap-1 text-violet-600">
                        <CalendarClock className="h-3 w-3" /> {c.jobs_assigned_today} assigned today
                      </span>
                      {c.weekly_gm > 0 && <span className="inline-flex items-center gap-1 text-emerald-600">${c.weekly_gm.toLocaleString()}/wk GM</span>}
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-amber-50 px-1 py-2">
                        <p className="text-base font-bold text-amber-700">{c.subs}</p>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-600/80">Subs</p>
                      </div>
                      <div className="rounded-lg bg-violet-50 px-1 py-2">
                        <p className="text-base font-bold text-violet-700">{c.onboarding}</p>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-600/80">Onboarding</p>
                      </div>
                      <div className="rounded-lg bg-emerald-50 px-1 py-2">
                        <p className="text-base font-bold text-emerald-700">{c.placement}</p>
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600/80">Placement</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
          {!loading && (dash?.assigned_clients || []).length === 0 && (
            <Card className="border-dashed shadow-none sm:col-span-2 xl:col-span-3">
              <CardContent className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <StickyNote className="h-4 w-4" /> No client activity yet — jobs and subs will appear here.
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Task (60%) + AI recommendations (40%) — SAME panel as the recruiter */}
      {loading || !tasks ? (
        <Skeleton className="h-72 rounded-xl" />
      ) : (
        <TaskAiPanel
          taskGroups={tasks.task_groups}
          initialInsights={tasks.ai_recommendations || []}
          dailyLogs={tasks.daily_logs || []}
          aiOpportunities={tasks.ai_opportunities || []}
          ignoredInsights={tasks.ignored_insights || []}
          onReload={reload}
          managerMode
        />
      )}
    </div>
  );
}
