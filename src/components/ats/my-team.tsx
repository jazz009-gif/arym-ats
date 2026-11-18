"use client";

/**
 * v49 — MY TEAM (manager only)
 * v69 — FULL REWORK per request:
 *  - Emerald theme everywhere (the violet accents are gone — same theme as the
 *    rest of the app).
 *  - The row NO LONGER shows the funnel/submitted/onboarding/placement tiles —
 *    those numbers already live on the dashboard's stage cards.
 *  - Under every recruiter's name: their WEEKLY TARGETS progress —
 *    GM $x.xk/$12k · Sub n/4 · Placement n/2 (weekly actuals vs weekly target).
 *  - Row action: DEACTIVATE → the recruiter's name reads "Ex Employee" in every
 *    list, chip, dashboard card and notification (their pipeline does not move).
 *    After deactivating, REMOVE becomes available.
 *  - REMOVE runs a TWO-STEP warning: (1) "assign their onboarding / placement
 *    candidates to someone else first", then (2) "Are you sure?" — on confirm,
 *    their FUNNEL candidates return to the global candidates list while
 *    Submitted / Onboarding / Placement records stay, assigned to "Ex Employee".
 *  - Expand starts with the TEN activity metrics: calls, SMS, emails, notes
 *    added, dealsheets created, funnel adds, candidate subs, offers, active
 *    candidates, running GM $/week (daily / weekly / monthly toggle stays).
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/lib/app-store";
import {
  UsersRound,
  ChevronDown,
  ChevronRight,
  Send,
  Filter,
  Trophy,
  ClipboardCheck,
  Phone,
  MessageSquare,
  Mail,
  StickyNote,
  FileSpreadsheet,
  DollarSign,
  CalendarCheck,
  UserCheck,
  Handshake,
  UserMinus,
  Trash2,
  BadgeCheck,
} from "lucide-react";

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
  /** v69 — "active" | "deactivated" | "removed" (ex-employee state) */
  status?: string;
  /** v69 — weekly targets: GM $K/wk · submissions · placements */
  targets?: { gm_k: number; subs: number; placements: number };
}

interface RecruiterActivity {
  period: string;
  submitted: number;
  funnel_added: number;
  gm_pct: number | null;
  gm_profit_weekly: number;
  calls: number;
  sms: number;
  emails: number;
  notes: number;
  dealsheets: number;
  placements: number;
  interviews: number;
  offers: number;
  active_candidates: number;
  active_placements: number;
}

type Period = "daily" | "weekly" | "monthly";

const PERIOD_LABEL: Record<Period, string> = {
  daily: "Today",
  weekly: "This week",
  monthly: "This month",
};

export function MyTeam() {
  const { navigate } = useAppStore();
  const [team, setTeam] = useState<RecruiterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("weekly");
  const [activity, setActivity] = useState<Record<string, RecruiterActivity>>({});
  const [actLoading, setActLoading] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // v69 — Deactivate confirm + Remove (two-step) dialog state
  const [deactTarget, setDeactTarget] = useState<RecruiterRow | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RecruiterRow | null>(null);
  const [removeStep, setRemoveStep] = useState<1 | 2>(1);

  const loadActivity = useCallback(
    async (recruiterId: string, p: Period, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setActLoading(recruiterId);
      try {
        const d = await apiFetch<RecruiterActivity>(
          `/api/v1/manager/recruiters/${recruiterId}/activity?period=${p}`
        );
        setActivity((prev) => ({ ...prev, [`${recruiterId}:${p}`]: d }));
      } catch (e) {
        if (!opts?.silent) {
          toast.error(e instanceof Error ? e.message : "Failed to load activity");
        }
      } finally {
        if (!opts?.silent) setActLoading(null);
      }
    },
    []
  );

  const fetchTeam = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ recruiters: RecruiterRow[] }>("/api/v1/manager/dashboard");
      setTeam(d.recruiters);
      // v69 — the row targets need each recruiter's WEEKLY actuals (subs /
      // placements / running GM). Warm the weekly activity cache for everyone.
      await Promise.all(
        d.recruiters.map((r) => loadActivity(r.id, "weekly", { silent: true }))
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load team");
    } finally {
      setLoading(false);
    }
  }, [loadActivity]);

  useEffect(() => {
    fetchTeam();
  }, [fetchTeam]);

  function toggleExpand(recruiterId: string) {
    if (expanded === recruiterId) {
      setExpanded(null);
      return;
    }
    setExpanded(recruiterId);
    if (!activity[`${recruiterId}:${period}`]) loadActivity(recruiterId, period);
  }

  function changePeriod(p: Period) {
    setPeriod(p);
    if (expanded) loadActivity(expanded, p);
  }

  /** v69 — Deactivate: name reads "Ex Employee" everywhere; pipeline unchanged. */
  async function deactivate(r: RecruiterRow) {
    setBusy(r.id);
    try {
      await apiFetch(`/api/v1/manager/recruiters/${r.id}/deactivate`, { method: "POST" });
      toast.success(`${r.name} deactivated — their name now shows as Ex Employee`);
      setDeactTarget(null);
      await fetchTeam();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to deactivate");
    } finally {
      setBusy(null);
    }
  }

  /** v69 — Remove (step 2 confirm): funnel candidates → global pool; the rest
   *  of their records stay, assigned to "Ex Employee". */
  async function remove(r: RecruiterRow) {
    setBusy(r.id);
    try {
      const res = await apiFetch<{ funnel_released: number; records_kept: number }>(
        `/api/v1/manager/recruiters/${r.id}/remove`,
        { method: "POST" }
      );
      toast.success(
        `Removed — ${res.funnel_released} funnel candidate(s) back to the global list, ${res.records_kept} record(s) kept as Ex Employee`
      );
      setRemoveTarget(null);
      setRemoveStep(1);
      await fetchTeam();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to remove");
    } finally {
      setBusy(null);
    }
  }

  const activityFor = (id: string): RecruiterActivity | null =>
    activity[`${id}:${period}`] || null;

  /** v69 — weekly actuals for the row's target progress (always WEEKLY). */
  const weeklyFor = (id: string): RecruiterActivity | null =>
    activity[`${id}:weekly`] || null;

  return (
    <div className="space-y-6">
      {/* Header — emerald icon (violet removed) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
            <UsersRound className="h-6 w-6 text-emerald-600" />
            My Team
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Weekly targets per recruiter — expand for their full activity: daily, weekly or monthly
          </p>
        </div>
        {/* View period — daily / weekly / monthly */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">View</span>
          <Select value={period} onValueChange={(v) => changePeriod(v as Period)}>
            <SelectTrigger className="h-9 w-[150px] border-slate-200 bg-white shadow-sm">
              <CalendarCheck className="mr-1 h-4 w-4 text-emerald-600" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="daily">Daily (today)</SelectItem>
              <SelectItem value="weekly">Weekly</SelectItem>
              <SelectItem value="monthly">Monthly</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Recruiter rows — targets under the name; expand = the 10 activity metrics */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
      ) : (
        <div className="space-y-3">
          {team.map((r) => {
            const isOpen = expanded === r.id;
            const act = activityFor(r.id);
            const weekly = weeklyFor(r.id);
            const isEx = r.status === "deactivated" || r.status === "removed";
            const isRemoved = r.status === "removed";
            const t = r.targets || { gm_k: 12, subs: 4, placements: 2 };
            // Target progress — weekly actuals vs weekly targets
            const gmDone = weekly ? weekly.gm_profit_weekly / 1000 : null;
            const gmTarget = t.gm_k;
            const subsDone = weekly ? weekly.submitted : null;
            const placeDone = weekly ? weekly.placements : null;
            return (
              <Card key={r.id} className={cn("border-slate-200 shadow-sm transition-all", isOpen && "border-emerald-300 ring-1 ring-emerald-200")}>
                <CardContent className="p-0">
                  {/* Row header — name + email + weekly targets + actions.
                      NOTE: the expand click-area and the action buttons are
                      SIBLINGS (a button can never nest another button). */}
                  <div className="flex w-full items-center gap-4 p-4 transition-colors hover:bg-slate-50/70">
                    <button
                      className="flex min-w-0 flex-1 items-center gap-4 text-left"
                      onClick={() => toggleExpand(r.id)}
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-sm font-bold text-emerald-700">
                        {r.initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">{r.name}</p>
                          {r.status === "deactivated" && (
                            <Badge className="border-amber-200 bg-amber-50 text-[10px] font-semibold text-amber-700 hover:bg-amber-50">Deactivated</Badge>
                          )}
                          {isRemoved && (
                            <Badge className="border-slate-200 bg-slate-100 text-[10px] font-semibold text-slate-600 hover:bg-slate-100">Removed</Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{r.email}</p>
                        {/* v69 — weekly target progress: GM $x.xk/$12k · Sub n/4 · Placement n/2 */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold">
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <DollarSign className="h-3 w-3 text-emerald-600" />
                            GM{" "}
                            <span className={cn(gmDone != null && gmDone >= gmTarget ? "text-emerald-600" : "text-slate-900")}>
                              {gmDone != null ? (gmDone >= 10 ? `$${Math.round(gmDone)}k` : `$${Math.round(gmDone * 10) / 10}k`) : "—"}
                            </span>
                            <span className="text-muted-foreground">/${gmTarget}k</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Send className="h-3 w-3 text-emerald-600" />
                            Sub{" "}
                            <span className={cn(subsDone != null && subsDone >= t.subs ? "text-emerald-600" : "text-slate-900")}>
                              {subsDone ?? "—"}
                            </span>
                            <span className="text-muted-foreground">/{t.subs}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Trophy className="h-3 w-3 text-emerald-600" />
                            Placement{" "}
                            <span className={cn(placeDone != null && placeDone >= t.placements ? "text-emerald-600" : "text-slate-900")}>
                              {placeDone ?? "—"}
                            </span>
                            <span className="text-muted-foreground">/{t.placements}</span>
                          </span>
                        </div>
                      </div>
                    </button>
                    {/* Right side — running GM + Deactivate/Remove + chevron */}
                    <div className="hidden shrink-0 text-right xl:block">
                      <p className="text-sm font-bold text-emerald-600">${r.gm_hr}/hr</p>
                      <p className="text-[10px] text-muted-foreground">GM running</p>
                    </div>
                    {!isRemoved && (
                      <div className="flex shrink-0 items-center gap-2">
                        {r.status === "active" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy === r.id}
                            className="h-8 border-slate-200 text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700"
                            onClick={() => setDeactTarget(r)}
                          >
                            <UserMinus className="mr-1 h-3.5 w-3.5" /> Deactivate
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy === r.id}
                            className="h-8 border-red-200 text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                            onClick={() => {
                              setRemoveTarget(r);
                              setRemoveStep(1);
                            }}
                          >
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                          </Button>
                        )}
                      </div>
                    )}
                    <button
                      className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100"
                      aria-label={isOpen ? "Collapse" : "Expand"}
                      onClick={() => toggleExpand(r.id)}
                    >
                      {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </button>
                  </div>

                  {/* Expanded — the TEN activity metrics (v69), period-aware */}
                  {isOpen && (
                    <div className="border-t border-slate-100 bg-slate-50/50 p-4">
                      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {r.name.split(" ")[0]}&apos;s activity — {PERIOD_LABEL[period].toLowerCase()}
                      </p>
                      {actLoading === r.id || !act ? (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
                        </div>
                      ) : (
                        /* v69 — EXACT order: calls, SMS, emails, notes added, dealsheets
                            created, funnel adds, candidate subs, offers, active
                            candidates, running GM $/week */
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          <ActTile icon={Phone} label="Calls" value={act.calls} />
                          <ActTile icon={MessageSquare} label="SMS" value={act.sms} />
                          <ActTile icon={Mail} label="Emails" value={act.emails} />
                          <ActTile icon={StickyNote} label="Notes added" value={act.notes} />
                          <ActTile icon={FileSpreadsheet} label="Dealsheets created" value={act.dealsheets} />
                          <ActTile icon={Filter} label="Funnel adds" value={act.funnel_added} />
                          <ActTile icon={Send} label="Candidate subs" value={act.submitted} />
                          <ActTile icon={Handshake} label="Offers" value={act.offers} />
                          <ActTile icon={UserCheck} label="Active candidates" value={act.active_candidates} />
                          <ActTile
                            icon={DollarSign}
                            label="Running GM $/week"
                            value={`$${(act.gm_profit_weekly || 0).toLocaleString()}/wk`}
                            tone="text-emerald-700"
                            bg="bg-emerald-50"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Deactivate confirm */}
      <AlertDialog open={!!deactTarget} onOpenChange={(o) => !o && setDeactTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {deactTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Their name will read <span className="font-semibold text-slate-900">Ex Employee</span> everywhere
              it appears — assigned-to columns, recruiter filters, dashboard cards and notifications.
              Their funnel, submitted, onboarding and placement candidates stay exactly where they are.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy === deactTarget?.id}
              className="bg-amber-600 text-white hover:bg-amber-700"
              onClick={(e) => {
                e.preventDefault();
                if (deactTarget) deactivate(deactTarget);
              }}
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Remove — TWO-STEP warning (v69) */}
      <Dialog open={!!removeTarget} onOpenChange={(o) => { if (!o) { setRemoveTarget(null); setRemoveStep(1); } }}>
        <DialogContent className="sm:max-w-md">
          {removeTarget && removeStep === 1 && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-amber-600" />
                  Before you remove {removeTarget.name}
                </DialogTitle>
                <DialogDescription>
                  {removeTarget.name} still has candidates assigned in the live pipeline:
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 shrink-0" />
                  <span><b>{removeTarget.onboarding}</b> onboarding candidate(s)</span>
                </p>
                <p className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 shrink-0" />
                  <span><b>{removeTarget.placement}</b> placement candidate(s)</span>
                </p>
                <p className="pt-1 text-xs leading-relaxed text-amber-800">
                  Assign them to another recruiter first — open Onboarding / Placement and use
                  the Assigned-to dropdown on their rows.
                </p>
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="outline"
                  onClick={() => {
                    setRemoveTarget(null);
                    setRemoveStep(1);
                    navigate("onboarding");
                  }}
                >
                  Assign candidates first
                </Button>
                <Button
                  className="bg-slate-900 text-white hover:bg-slate-800"
                  onClick={() => setRemoveStep(2)}
                >
                  Continue anyway
                </Button>
              </DialogFooter>
            </>
          )}
          {removeTarget && removeStep === 2 && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-red-600" />
                  Are you sure?
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-sm text-muted-foreground">
                    <p>
                      Removing <span className="font-semibold text-slate-900">{removeTarget.name}</span> will:
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                      <li>
                        Move their <b>{removeTarget.funnel}</b> funnel candidate(s) back to the{" "}
                        <span className="font-semibold text-slate-900">global candidates list</span>
                      </li>
                      <li>
                        Keep their submitted / onboarding / placement records — assigned recruiter
                        reads <span className="font-semibold text-slate-900">Ex Employee</span>
                      </li>
                      <li>Show their name as Ex Employee everywhere</li>
                    </ul>
                    <p className="pt-1 text-xs">This cannot be undone in this session.</p>
                  </div>
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => { setRemoveTarget(null); setRemoveStep(1); }}>
                  Cancel
                </Button>
                <Button
                  disabled={busy === removeTarget.id}
                  className="bg-red-600 text-white hover:bg-red-700"
                  onClick={() => remove(removeTarget)}
                >
                  <Trash2 className="mr-1 h-4 w-4" /> Yes, remove
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActTile({
  icon: Icon,
  label,
  value,
  tone = "text-slate-700",
  bg = "bg-white",
}: {
  icon: React.ElementType;
  label: string;
  value: number | string;
  tone?: string;
  bg?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-slate-100 p-3", bg)}>
      <div className="flex items-center justify-between">
        <Icon className={cn("h-4 w-4", tone)} />
        <span className={cn("text-lg font-bold", tone)}>{value}</span>
      </div>
      <p className="mt-1 truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground" title={label}>
        {label}
      </p>
    </div>
  );
}
