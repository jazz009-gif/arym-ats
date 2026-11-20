"use client";

import { useEffect, useState } from "react";
import { apiFetch, type Paginated, type Submission } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertCircle,
  Filter,
  Send,
  ClipboardCheck,
  Trophy,
  Briefcase,
  Users,
  CalendarClock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  TaskAiPanel,
  type TaskGroup,
  type AiInsight,
} from "@/components/ats/task-ai-panel";

interface DashboardData {
  stats: {
    candidates_count: number;
    jobs_count: number;
    interactions_count: number;
  };
  funnel: {
    funnel_count: number;
    funnel_limit?: number;
    funnel_window_days?: number;
    new_leads_count?: number;
    potential_count?: number;
    funnel_submitted_count?: number;
    inactive_count?: number;
    no_response_count?: number;
    exiting_count?: number;
    submitted_count: number;
    submitted_categories?: {
      internally_submitted: number;
      externally_submitted: number;
      client_feedback: number;
      interview: number;
      offer: number;
      rejected: number;
    };
    onboarding_count: number;
    onboarding_categories?: {
      started_onboarding: number;
      bg_drug: number;
      license_verification: number;
      not_responding: number;
      start_delayed: number;
      ready_to_start: number;
    };
    placement_count: number;
    placement_categories?: {
      first_day: number;
      extension: number;
      terminated: number;
      end_soon: number;
      completed: number;
      rebook: number;
    };
  };
  task_groups: TaskGroup[];
  ai_recommendations: AiInsight[];
  daily_logs?: Array<{
    stage: string;
    candidate_id: string;
    candidate_name: string;
    note: string;
    author: string;
    role: string;
    created_at: string;
  }>;
  ai_opportunities?: AiInsight[];
  ignored_insights?: string[];
}

// Stage chips on the AI suggestions — defined in task-ai-panel (shared)

export function Dashboard() {
  const { navigate } = useAppStore();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = () => setReloadKey((k) => k + 1);

  // 1) Dashboard payload — tasks/groups re-derive from the notes on every reload
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled) return undefined;
        setLoading(true);
        return apiFetch<DashboardData>("/api/v1/dashboard/recruiter");
      })
      .then((d) => {
        if (cancelled || !d) return;
        setData(d);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e.message);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // 2) Submissions this week — counted from the shared submissions endpoint
  //    (created within the last 7 days), shown as a headline KPI.
  const [weekSubmissions, setWeekSubmissions] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiFetch<Paginated<Submission>>("/api/v1/submissions")
      .then((res) => {
        if (cancelled) return;
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        setWeekSubmissions(
          res.items.filter((s) => s.created_at && new Date(s.created_at).getTime() >= weekAgo).length
        );
      })
      .catch(() => {
        if (!cancelled) setWeekSubmissions(null);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  if (loading) return <DashboardSkeleton />;
  if (error)
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  if (!data) return null;

  const funnelLimit = data.funnel.funnel_limit ?? 500;

  const funnelStats = [
    { key: "new_leads", label: "New leads", count: data.funnel.new_leads_count ?? 0, color: "text-blue-600" },
    { key: "potential", label: "Potential", count: data.funnel.potential_count ?? 0, color: "text-emerald-600" },
    { key: "submitted", label: "Submitted", count: data.funnel.funnel_submitted_count ?? 0, color: "text-blue-600" },
    { key: "inactive", label: "Inactive", count: data.funnel.inactive_count ?? 0, color: "text-slate-600" },
    { key: "no_response", label: "Not responded", count: data.funnel.no_response_count ?? 0, color: "text-amber-600" },
    { key: "exiting", label: "Exiting soon", count: data.funnel.exiting_count ?? 0, color: "text-red-600" },
  ];

  const sc = data.funnel.submitted_categories;
  const submittedStats = [
    { key: "internally_submitted", label: "Internally submitted", count: sc?.internally_submitted ?? 0, color: "text-amber-600" },
    { key: "externally_submitted", label: "Externally submitted", count: sc?.externally_submitted ?? 0, color: "text-blue-600" },
    { key: "client_feedback", label: "Client feedback", count: sc?.client_feedback ?? 0, color: "text-violet-600" },
    { key: "interview", label: "Interview", count: sc?.interview ?? 0, color: "text-cyan-600" },
    { key: "offer", label: "Offer", count: sc?.offer ?? 0, color: "text-emerald-600" },
    { key: "rejected", label: "Rejected", count: sc?.rejected ?? 0, color: "text-red-600" },
  ];

  const oc = data.funnel.onboarding_categories;
  const onboardingStats = [
    { key: "started_onboarding", label: "Started onboarding", count: oc?.started_onboarding ?? 0, color: "text-amber-600" },
    { key: "bg_drug", label: "BG & drug check", count: oc?.bg_drug ?? 0, color: "text-violet-600" },
    { key: "license_verification", label: "License verification", count: oc?.license_verification ?? 0, color: "text-blue-600" },
    { key: "not_responding", label: "Not responding", count: oc?.not_responding ?? 0, color: "text-red-600" },
    { key: "start_delayed", label: "Start delayed", count: oc?.start_delayed ?? 0, color: "text-orange-600" },
    { key: "ready_to_start", label: "Ready to start", count: oc?.ready_to_start ?? 0, color: "text-emerald-600" },
  ];

  const pc = data.funnel.placement_categories;
  const placementStats = [
    { key: "first_day", label: "First day", count: pc?.first_day ?? 0, color: "text-emerald-600" },
    { key: "extension", label: "Extension", count: pc?.extension ?? 0, color: "text-blue-600" },
    { key: "terminated", label: "Terminated", count: pc?.terminated ?? 0, color: "text-red-600" },
    { key: "end_soon", label: "End soon", count: pc?.end_soon ?? 0, color: "text-amber-600" },
    { key: "completed", label: "Completed", count: pc?.completed ?? 0, color: "text-slate-600" },
    { key: "rebook", label: "Rebook", count: pc?.rebook ?? 0, color: "text-violet-600" },
  ];

  const stageCards = [
    {
      key: "funnel",
      label: "Funnel",
      count: data.funnel.funnel_count,
      icon: Filter,
      color: "bg-emerald-600 text-white",
      bg: "bg-emerald-50 border-emerald-200",
      description: `Active candidates you're working with — ${data.funnel.funnel_count}/${funnelLimit}`,
      view: "funnel" as const,
    },
    {
      key: "submitted",
      label: "Submitted",
      count: data.funnel.submitted_count,
      icon: Send,
      color: "bg-emerald-600 text-white",
      bg: "bg-emerald-50 border-emerald-200",
      description: "What's happening with your submissions",
      view: "submitted" as const,
    },
    {
      key: "onboarding",
      label: "Onboarding",
      count: data.funnel.onboarding_count,
      icon: ClipboardCheck,
      color: "bg-emerald-600 text-white",
      bg: "bg-emerald-50 border-emerald-200",
      description: "Offer accepted — compliance to start date",
      view: "onboarding" as const,
    },
    {
      key: "placement",
      label: "Placement",
      count: data.funnel.placement_count,
      icon: Trophy,
      color: "bg-emerald-600 text-white",
      bg: "bg-emerald-50 border-emerald-200",
      description: "On assignment — first day to end date",
      view: "placement" as const,
    },
  ];


  return (
    <div className="space-y-6">
      {/* Welcome header */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back!</h2>
        <p className="text-sm text-muted-foreground">Here&apos;s what needs your attention today</p>
      </div>

      {/* Headline KPIs — total jobs, total candidates, submissions this week */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Total Jobs", value: data.stats.jobs_count, icon: Briefcase },
          { label: "Total Candidates", value: data.stats.candidates_count, icon: Users },
          { label: "Submissions This Week", value: weekSubmissions, icon: CalendarClock },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="premium-card border border-slate-200">
              <CardContent className="flex items-center gap-3 p-4">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-muted-foreground">{kpi.label}</p>
                  <p className="text-xl font-bold text-slate-900">
                    {kpi.value === null ? "—" : kpi.value}
                  </p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Four equal stage cards in ONE row — Funnel → Submitted → Onboarding → Placement */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stageCards.map((card) => {
          const Icon = card.icon;
          const cardStats =
            card.key === "funnel" ? funnelStats
            : card.key === "submitted" ? submittedStats
            : card.key === "onboarding" ? onboardingStats
            : card.key === "placement" ? placementStats
            : null;
          const statView = card.view;
          return (
            <Card
              key={card.key}
              className={`premium-card border ${card.bg} cursor-pointer transition-all hover:shadow-md`}
              onClick={() => navigate(card.view)}
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg shadow-sm ${card.color}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex items-center gap-2">
                    {card.key === "funnel" ? (
                      <Badge className="bg-white text-emerald-700 border border-emerald-200 text-xs font-bold shadow-sm">
                        {card.count}/{funnelLimit}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-lg font-bold bg-white shadow-sm">
                        {card.count}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="mt-2">
                  <p className="font-bold text-base text-slate-900">{card.label}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{card.description}</p>
                </div>

                {cardStats && (
                  <div className="mt-3 space-y-1 pt-2.5 border-t border-emerald-200/70">
                    {cardStats.map((s) => (
                      <button
                        key={s.key}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(statView, { status: s.key });
                        }}
                        className="flex w-full items-center justify-between rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-white"
                      >
                        <span className="text-[11px] font-medium text-slate-600">{s.label}</span>
                        <span className={cn("text-xs font-bold", s.color)}>{s.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Task (60%) + AI recommendations (40%) — shared panel, also used by the manager team dashboard */}
      <TaskAiPanel
        taskGroups={data.task_groups}
        initialInsights={data.ai_recommendations || []}
        dailyLogs={data.daily_logs || []}
        aiOpportunities={data.ai_opportunities || []}
        ignoredInsights={data.ignored_insights || []}
        onReload={reload}
      />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div>
        <Skeleton className="h-7 w-48" />
        <Skeleton className="mt-1 h-4 w-64" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <Skeleton className="h-9 w-9 rounded-lg" />
                <Skeleton className="h-6 w-10" />
              </div>
              <Skeleton className="mt-2 h-4 w-20" />
              <Skeleton className="mt-1 h-3 w-32" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="border-slate-200">
        <CardHeader><Skeleton className="h-5 w-24" /></CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 lg:flex-row">
            <Skeleton className="h-72 w-full lg:w-[60%]" />
            <Skeleton className="h-72 w-full lg:w-[40%] rounded-xl" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
