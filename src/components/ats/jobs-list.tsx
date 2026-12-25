"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/app-store";
import { useAuth } from "@/lib/auth-context";
import { apiFetch, type JobListItem } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight,
  Columns3, Copy, Facebook, Flame, Loader2, Lock, Mail, Network, Pencil, Pin, Plus, Search, SlidersHorizontal, Sparkles,
  Snowflake, UserPlus, X,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { MarketShareDialog, type MarketShareJob } from "@/components/ats/market-share-dialog";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { type DealCalcResult, type DealSheetDefaults } from "@/lib/gsa-rates";
import { ColumnManager, type ColumnConfig } from "@/components/ats/column-manager";
// v98 — US_STATES + the Excel engine moved to the shared lib; the Add-Job
// dialog (chooser + column mapping) is shared with the Clients page too.
import { US_STATES } from "@/lib/jobs-excel";
import { AddJobDialog } from "@/components/ats/add-job-dialog";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const COMPACT_STATES = new Set([
  "AL", "AZ", "AR", "CO", "CT", "DE", "FL", "GA", "ID", "IN", "IA", "KS", "KY", "LA",
  "ME", "MD", "MS", "MO", "MT", "NE", "NH", "NJ", "NM", "NC", "ND", "OH", "OK", "PA",
  "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
]);
const COMPACT_LIST = [...COMPACT_STATES];
const NON_COMPACT_LIST = US_STATES.filter((s) => !COMPACT_STATES.has(s.code)).map((s) => s.code);

const PROFESSIONS = ["RN", "Allied", "LPN/LVN", "IT"];

const SPECIALTIES_BY_PROFESSION: Record<string, string[]> = {
  RN: ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"],
  Allied: ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"],
  "LPN/LVN": ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"],
  IT: ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"],
};

const TYPE_OPTIONS = [
  { label: "Travel", value: "travel,contract" },
  { label: "Permanent", value: "permanent" },
  { label: "Per Diem", value: "per_diem" },
];

const SHIFT_FILTERS = ["Day", "Night", "Mid", "Rotating", "8h", "10h", "12h"];

/** Max jobs processed at once via bulk Email / Post / Copy. */
const BULK_MAX = 20;

/* v98 — the Excel header alias dictionary + import engine now live in
 * src/lib/jobs-excel.ts (shared with the Clients page "Upload jobs" dialog,
 * which adds a manual column-mapping step before importing). */

/** Row background tint per profession — text stays black. */
const PROFESSION_ROW_BG: Record<string, string> = {
  RN: "bg-emerald-50/60 hover:bg-emerald-50",
  "LPN/LVN": "bg-blue-50/60 hover:bg-blue-50",
  Allied: "bg-amber-50/60 hover:bg-amber-50",
};

const DEFAULT_COLUMNS: ColumnConfig[] = [
  { id: "select", label: "Select", visible: true, locked: true },
  { id: "job_id_posted", label: "Job ID / Posted", visible: true, locked: true },
  { id: "status", label: "Status", visible: true },
  { id: "openings", label: "Openings", visible: true },
  { id: "profession", label: "Profession", visible: true },
  { id: "hospital", label: "Facility", visible: true },
  // v70 — Location now lives UNDER the facility name (one stacked cell), so the
  // whole table fits the page without horizontal scroll. Re-enable it here if
  // it's ever needed as its own column (Columns dialog).
  { id: "state", label: "Location", visible: false },
  { id: "shift", label: "Shift / Guaranteed Hours", visible: true },
  { id: "weekly_gross", label: "Weekly Gross", visible: true },
  { id: "type", label: "Job Type", visible: true },
  { id: "start_date", label: "Start Date", visible: true },
  { id: "duration", label: "Duration", visible: true },
  { id: "bill_rate", label: "Bill Rate", visible: true },
  { id: "end_date", label: "End Date", visible: true },
  { id: "client", label: "Client", visible: true },
  { id: "expand", label: "", visible: true, locked: true },
];

/** Default column widths (px) — v70: slimmed so the FULL table (Location merged
 *  under Facility) fits a 1440px screen in ONE page width — no horizontal
 *  scroll. Key bumped to v3 so older saved widths don't resurrect the old 1710px
 *  layout. Recruiter can still drag-resize any column; widths persist.
 *  v94 — status column widened 80 → 104 so the "Hot Job" chip + assigned
 *  recruiter name stack under the badge without choking. */
const DEFAULT_COL_WIDTHS: Record<string, number> = {
  select: 40,
  job_id_posted: 96,
  status: 104,
  openings: 92,
  profession: 100,
  hospital: 192,
  state: 120,
  shift: 102,
  weekly_gross: 78,
  type: 64,
  start_date: 84,
  duration: 90,
  bill_rate: 74,
  end_date: 84,
  client: 88,
  expand: 40,
};
const COL_WIDTHS_KEY = "ats_jobs_col_widths_v3";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function fmtDate(d?: string | null): string {
  if (!d) return "—";
  try {
    return format(new Date(d), "MMM d, yyyy");
  } catch {
    return "—";
  }
}

function money(n?: number | null, decimals = 0): string {
  if (n == null) return "—";
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function fullLocation(job: JobListItem): string {
  const loc = (job.location || "").trim();
  const st = (job.state || "").trim().toUpperCase();
  // v72 — the ZIP rides on the location line ("Fulda, MN 56131")
  const zip = (job.zipcode || "").trim();
  let base: string;
  if (loc && st && !loc.toUpperCase().includes(st)) base = `${loc}, ${st}`;
  else base = loc || st || "";
  if (base && zip) return `${base} ${zip}`;
  return base || zip || "—";
}

function typeLabel(t: string): string {
  if (t === "travel" || t === "contract") return "Travel";
  if (t === "per_diem") return "Per Diem";
  if (t === "permanent") return "Permanent";
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "—";
}

function statusLabel(s: string): string {
  if (s === "on_hold") return "Hold";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Stack({ main, sub }: { main: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[14px] font-semibold text-slate-900 leading-tight">{main}</div>
      {sub != null && <div className="truncate text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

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

export function JobStatusBadge({ value }: { value: string }) {
  const styles: Record<string, { dot: string; cls: string }> = {
    open: { dot: "bg-emerald-500", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
    on_hold: { dot: "bg-amber-500", cls: "bg-amber-50 text-amber-700 border border-amber-200" },
    closed: { dot: "bg-slate-400", cls: "bg-slate-100 text-slate-600 border border-slate-200" },
    filled: { dot: "bg-sky-500", cls: "bg-sky-50 text-sky-700 border border-sky-200" },
  };
  const s = styles[value] || styles.closed;
  return (
    <Badge variant="outline" className={cn("px-2 py-0.5 text-xs font-semibold", s.cls)}>
      <span className={cn("mr-1.5 inline-block h-1.5 w-1.5 rounded-full", s.dot)} />
      {statusLabel(value)}
    </Badge>
  );
}

/** v97 — the full STATUS cell. Hot job: the "Open" badge is REPLACED by just
 *  the hot sign (flame "Hot"). Assigned recruiters are NOT shown here anymore
 *  — they live under the FACILITY column (and the recruiter's left-corner pin). */
function JobStatusCell({ job }: { job: JobListItem }) {
  return (
    <div className="flex flex-col items-start gap-1">
      {job.is_hot ? (
        <span
          className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700 shadow-sm"
          title="Hot Job"
        >
          <Flame className="h-3 w-3" /> Hot
        </span>
      ) : (
        <JobStatusBadge value={job.status} />
      )}
    </div>
  );
}

/** Weekly gross — plain cell (matches the value shown in expanded deal sheet header). */
function WeeklyGrossCell({ job }: { job: JobListItem }) {
  return (
    <span className="text-[15px] font-bold text-slate-900">{money(job.weekly_pay)}</span>
  );
}


/* ------------------------------------------------------------------
 * (v49) The old inline EditJobCard is gone — Edit opens the full
 * Add-Job form pre-filled (/job-edit), beside Email / Post / Copy.
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Client Notes — read-only for recruiters, editable for admin/AM      */
/* ------------------------------------------------------------------ */

export function ClientNotesCard({ job, editable, notes, onNotesChange }: {
  job: JobListItem;
  editable: boolean;
  notes: string;
  onNotesChange: (v: string) => void;
}) {
  const raw = (notes || job.description || "").trim();
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [mode, setMode] = useState("");

  async function aiSummary() {
    setSummarizing(true);
    try {
      const d = await apiFetch<{ summary: string; mode: string }>(`/api/v1/jobs/${job.id}/notes-summary`, { method: "POST" });
      setSummary(d.summary);
      setMode(d.mode === "ai" ? "AI Summary" : "Smart Summary");
    } catch {
      toast.error("Summary failed");
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 h-full flex flex-col">
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs font-semibold text-slate-700">Client Notes</label>
        <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={aiSummary} disabled={summarizing || !raw}>
          <Sparkles className="mr-1 h-3 w-3 text-violet-600" /> {summarizing ? "Summarizing…" : "AI Summary"}
        </Button>
      </div>
      {editable ? (
        /* v95 — FIXED to the deal sheet's height: on lg the card is absolutely
           filled to match the deal sheet beside it; long notes SCROLL inside
           (resize disabled so the card can never grow with the content). */
        <Textarea
          value={raw}
          onChange={(e) => onNotesChange(e.target.value)}
          className="min-h-[190px] max-h-[320px] lg:min-h-0 lg:max-h-none flex-1 resize-none overflow-y-auto text-sm bg-slate-50/50 scrollbar-premium"
          placeholder="Notes from the client's job sheet appear here…"
        />
      ) : (
        /* Full notes, scrollable in place — no dialog, nothing hidden */
        <div className="min-h-[190px] max-h-[320px] lg:min-h-0 lg:max-h-none flex-1 rounded-md bg-slate-50/50 border border-slate-100 p-2.5 text-[13px] text-slate-700 whitespace-pre-wrap overflow-y-auto scrollbar-premium">
          {raw || <span className="text-slate-400">No notes on this job.</span>}
        </div>
      )}
      {summary && (
        <div className="mt-2 rounded-md border border-violet-200 bg-violet-50 p-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-violet-600 mb-1">{mode}</p>
          <p className="text-[13px] text-slate-800 whitespace-pre-wrap">{summary}</p>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Inline Deal Sheet card (expanded row, left 60%)                     */
/* ------------------------------------------------------------------ */

function NumBox({
  label, value, onChange, disabled, sub, error, step = 0.5,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  sub?: string;
  error?: string;
  step?: number;
}) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-semibold text-slate-700">{label}</label>
      <Input
        type="number"
        step={step}
        min={0}
        value={value === 0 ? "" : value}
        disabled={disabled}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          onChange(isNaN(v) ? 0 : v);
        }}
        className={cn("h-9 text-right text-sm font-semibold", error && "border-red-400 focus-visible:ring-red-200")}
      />
      {error ? (
        <p className="text-[10px] font-medium text-red-600">{error}</p>
      ) : sub ? (
        <p className="text-[10px] text-slate-500">{sub}</p>
      ) : null}
    </div>
  );
}

export function DealSheetCard({ job, headerActions, submitLabel, submitDisabled, submitHint, onSubmit }: { job: JobListItem;
  /** v49 — extra buttons rendered beside Email / Post / Copy (Edit, Assign to recruiters…) */
  headerActions?: React.ReactNode;
  /** Override the built-in Submit button (used by Matching Jobs to submit THIS candidate). */
  submitLabel?: string;
  submitDisabled?: boolean;
  submitHint?: string;
  onSubmit?: (job: JobListItem) => void;
}) {
  const [defaults, setDefaults] = useState<DealSheetDefaults | null>(null);
  const [w2, setW2] = useState(0);
  const [otRate, setOtRate] = useState(0);
  const [lodging, setLodging] = useState(0);
  const [meals, setMeals] = useState(0);
  const [onCall, setOnCall] = useState(0);
  const [callBack, setCallBack] = useState(0);
  const [addBonus, setAddBonus] = useState(0);
  const [bonusNote, setBonusNote] = useState("");
  // v153 — the editable orientation hours (the org default prefills).
  const [orientHrs, setOrientHrs] = useState(0);
  const [result, setResult] = useState<DealCalcResult | null>(null);
  const [frozen, setFrozen] = useState(false);
  const [frozenResult, setFrozenResult] = useState<DealCalcResult | null>(null);
  const [frozenInputs, setFrozenInputs] = useState<{ w2: number; otRate: number; lodging: number; meals: number; onCall: number; callBack: number; addBonus: number; bonusNote: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<DealSheetDefaults>(`/api/v1/jobs/${job.id}/deal-sheet`)
      .then((d) => {
        if (cancelled || !d) return;
        setDefaults(d);
        setW2(d.initial_w2);
        setOtRate(d.initial_ot_rate);
        setLodging(d.initial_lodging);
        setMeals(d.initial_meals);
        setOrientHrs(d.initial_orientation_hours ?? d.orientation_hours_default ?? 0);
        setResult(d.recommended_result);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [job.id]);

  // live recalc (debounced) — frozen uses last frozen snapshot instead
  const recalc = useCallback(() => {
    if (!defaults || frozen) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      apiFetch<DealCalcResult>(`/api/v1/jobs/${job.id}/deal-sheet/calculate`, {
        method: "POST",
        body: JSON.stringify({
          w2_hourly: w2, ot_hours: 0, ot_rate: otRate,
          lodging_day: lodging, meals_day: meals,
          on_call: onCall, call_back: callBack,
          additional_bonus: addBonus, bonus_note: bonusNote,
        }),
      }).then(setResult).catch(() => {});
    }, 250);
  }, [defaults, job.id, w2, otRate, lodging, meals, onCall, callBack, addBonus, bonusNote, frozen]);

  useEffect(() => { recalc(); }, [recalc]);

  if (!defaults || !result) return <Skeleton className="h-48 w-full" />;

  const activeResult = frozen && frozenResult ? frozenResult : result;
  const activeInputs = frozen && frozenInputs ? frozenInputs : { w2, otRate, lodging, meals, onCall, callBack, addBonus, bonusNote };

  const w2Error = !frozen && w2 < defaults.min_wage
    ? `Min ${money(defaults.min_wage, 2)}/hr (${defaults.state})` : "";
  const lodgingError = !frozen && lodging > defaults.gsa_lodging_max
    ? `Max ${money(defaults.gsa_lodging_max)}/day` : "";
  const mealsError = !frozen && meals > defaults.gsa_meals_max
    ? `Max ${money(defaults.gsa_meals_max)}/day` : "";
  const bonusNoteError = !frozen && addBonus > 0 && !bonusNote.trim()
    ? "Note is required for additional bonus" : "";

  const takeHome = activeResult.take_home ?? Math.round(activeResult.weekly_w2 * 0.78 + activeResult.weekly_travel);
  const grossWeekly = job.weekly_pay || activeResult.weekly_gross_pay;
  const gmPct = activeResult.actual_gm ?? 0;
  const gmColor = gmPct < 0
    ? "text-red-600"
    : defaults.target_gm != null && gmPct < defaults.target_gm
      ? "text-amber-600"
      : "text-emerald-700";

  // Copy / share text — default format (admin can override later)
  const shareText = [
    `Job Details:`,
    `Job type: ${typeLabel(job.employment_type)}`,
    `Job Title: ${job.title}`,
    `Facility: ${job.facility || job.client || "—"}`,
    `Location: ${job.location || "—"}`,
    `Shift: ${job.shift_time || job.shift || "—"}`,
    `Gross weekly Pay: ${grossWeekly ? `$${grossWeekly.toLocaleString()}` : "—"}`,
    `Duration: ${job.duration || "—"}`,
    `Guranteed Hours: ${job.guaranteed_hours || "—"}hrs/week`,
  ].join("\n");

  /** Full copy — Job Details + Pay breakdown (single-job expanded view). */
  const shareTextFull = [
    shareText,
    `Pay breakdown:`,
    `W2: ${money(activeInputs.w2, 2)}/hr`,
    `OT rate: ${activeInputs.otRate ? `${money(activeInputs.otRate, 2)}/hr` : ""}`,
    `Lodging: ${money(activeInputs.lodging)}/day`,
    `Meals and IE: ${money(activeInputs.meals)}/day`,
    `Gross weekly: ${money(grossWeekly)}`,
    `Take home: ${money(takeHome)}`,
  ].join("\n");

  function copy(text: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast.success("Copied to clipboard"),
      () => toast.error("Copy failed")
    );
  }

  return (
    <div className="rounded-lg border border-slate-200/80 bg-white p-4 shadow-sm">
      {/* GM header — GM% + Gross Margin + guaranteed hours */}
      <div className="flex items-center justify-between">
        <div className="flex items-baseline gap-3 flex-wrap">
          <p className={cn("text-2xl font-bold tracking-tight", gmColor)}>
            GM {gmPct.toFixed(1)}%
          </p>
          <span className="text-sm font-semibold text-slate-600">Gross Margin {money(activeResult.gross_profit)}/wk</span>
          <span className="text-sm text-slate-500">· {job.guaranteed_hours || "—"}h/wk guaranteed</span>
        </div>
        {frozen ? (
          <Button
            size="sm" variant="outline"
            onClick={() => {
              setFrozen(false);
              setFrozenResult(null);
              setFrozenInputs(null);
              toast.info("Unfrozen — edit again");
            }}
          >
            <Snowflake className="mr-1.5 h-3.5 w-3.5" /> Unfreeze
          </Button>
        ) : (
          <Button
            size="sm"
            className="bg-slate-900 hover:bg-slate-800"
            disabled={!!(w2Error || lodgingError || mealsError || bonusNoteError)}
            onClick={() => {
              if (bonusNoteError) { toast.error(bonusNoteError); return; }
              setFrozenResult(result);
              setFrozenInputs({ w2, otRate, lodging, meals, onCall, callBack, addBonus, bonusNote });
              setFrozen(true);
              toast.success("Frozen — updated Copy, Email and Post now use these values (till reload)");
            }}
          >
            <Lock className="mr-1.5 h-3.5 w-3.5" /> Freeze
          </Button>
        )}
      </div>

      {/* Editable inputs */}
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <NumBox
          label="W-2 / hr"
          value={activeInputs.w2}
          onChange={setW2}
          disabled={frozen}
          error={w2Error || undefined}
          sub={`min wage ${money(defaults.min_wage, 2)}${defaults.minimum_w2 ? ` · min W-2 ${money(defaults.minimum_w2, 2)}` : ""}`}
        />
        <NumBox
          label="OT rate / hr"
          value={activeInputs.otRate}
          onChange={setOtRate}
          disabled={frozen}
          sub={`${defaults.ot_multiplier}× W-2`}
        />
        {/* v153 — "orientation hours deal sheet me daalo … editable hona
            chahiye": the org default prefills, the recruiter edits here. */}
        <NumBox
          label="Orientation hours"
          value={orientHrs}
          onChange={setOrientHrs}
          disabled={frozen}
          sub={defaults.orientation_pay_mode === "custom" ? `as per clients · ${defaults.orientation_pay_rate ?? 0}/hr` : "paid at the W-2 rate"}
          step={1}
        />
        <NumBox
          label="Lodging / day"
          value={activeInputs.lodging}
          onChange={setLodging}
          disabled={frozen}
          error={lodgingError || undefined}
          sub="as per GSA"
          step={1}
        />
        <NumBox
          label="M&IE / day"
          value={activeInputs.meals}
          onChange={setMeals}
          disabled={frozen}
          error={mealsError || undefined}
          sub="as per GSA"
          step={1}
        />
        <NumBox
          label="On-call $/wk"
          value={activeInputs.onCall}
          onChange={setOnCall}
          disabled={frozen}
          sub="taxed"
          step={25}
        />
        <NumBox
          label="Call back $/wk"
          value={activeInputs.callBack}
          onChange={setCallBack}
          disabled={frozen}
          sub="taxed"
          step={25}
        />
        <NumBox
          label="Additional bonus $"
          value={activeInputs.addBonus}
          onChange={setAddBonus}
          disabled={frozen}
          error={bonusNoteError || undefined}
          sub="one-time, ÷13 weeks"
          step={50}
        />
      </div>
      {!frozen && addBonus > 0 && (
        <div className="mt-2">
          <Input
            placeholder="Bonus note (required) — why is this bonus being added?"
            value={bonusNote}
            onChange={(e) => setBonusNote(e.target.value)}
            className={cn("h-8 text-xs", !bonusNote.trim() && "border-red-400 focus-visible:ring-red-200")}
          />
        </div>
      )}

      {/* Read-only weekly summary */}
      <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-sm">
        <div className="flex justify-between">
          <span className="text-slate-600">Weekly Taxable</span>
          <span className="font-semibold text-slate-900">{money(activeResult.weekly_w2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Stipend (as per GSA)</span>
          <span className="font-semibold text-slate-900">{money(activeResult.weekly_travel)}</span>
        </div>
        <div className="flex justify-between">
          <span className="font-semibold text-slate-900">Gross Weekly Pay</span>
          <span className="font-bold text-slate-900">{money(activeResult.weekly_gross_pay)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Take Home (est.)</span>
          <span className="font-semibold text-emerald-700">{money(takeHome)}</span>
        </div>
      </div>

      {frozen && (
        <p className="mt-2 text-[11px] text-sky-700 bg-sky-50 rounded-md px-2 py-1.5">
          Frozen — Copy, Email, Post use these values. Reload clears the freeze.
        </p>
      )}

      {/* Actions — v49: no more "Submit Candidate" from the job side (useless);
          Edit / Assign render here beside Email / Post / Copy via headerActions */}
      <div className="mt-4 flex flex-wrap gap-2">
        {headerActions}
        {onSubmit && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <div>
                  <Button
                    size="sm" variant="outline" disabled={submitDisabled}
                    onClick={() => onSubmit(job)}
                  >
                    <UserPlus className="mr-1.5 h-4 w-4" /> {submitLabel || "Submit Candidate"}
                  </Button>
                </div>
              </TooltipTrigger>
              {submitHint ? <TooltipContent>{submitHint}</TooltipContent> : null}
            </Tooltip>
          </TooltipProvider>
        )}
        <Button
          size="sm" variant="outline"
          onClick={() => {
            copy(shareTextFull);
            window.location.href = `mailto:?subject=${encodeURIComponent(`${job.title} — ${job.location}`)}&body=${encodeURIComponent(shareTextFull)}`;
          }}
        >
          <Mail className="mr-1.5 h-4 w-4" /> Email
        </Button>
        <Button
          size="sm" variant="outline"
          onClick={() => {
            copy(shareTextFull);
            window.open("https://www.facebook.com/", "_blank");
          }}
        >
          <Facebook className="mr-1.5 h-4 w-4" /> Post
        </Button>
        <Button size="sm" variant="outline" onClick={() => copy(shareTextFull)}>
          <Copy className="mr-1.5 h-4 w-4" /> Copy
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main list                                                           */
/* ------------------------------------------------------------------ */

export function JobsList() {
  const { navigate } = useAppStore();
  const { user } = useAuth();
  const [jobs, setJobs] = useState<JobListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // filters
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("");
  const [professions, setProfessions] = useState<string[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [shifts, setShifts] = useState<string[]>([]);
  const [clientList, setClientList] = useState<string[]>([]);
  const [clientSelected, setClientSelected] = useState<string[]>([]);

  // sort
  const [sortBy, setSortBy] = useState("created_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  // ui state
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  // v48 — manager: assign this job to recruiters (dialog)
  const [assignJob, setAssignJob] = useState<JobListItem | null>(null);
  const [assignIds, setAssignIds] = useState<string[]>([]);
  const [assignSaving, setAssignSaving] = useState(false);
  const [teamRecruiters, setTeamRecruiters] = useState<Array<{ id: string; name: string; initials: string }>>([]);
  // v97 — recruiter self-assign in flight
  const [selfBusyId, setSelfBusyId] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // v49/v98 — Add Job opens the SHARED chooser dialog (Upload Excel with
  // column mapping OR Add New Job) — src/components/ats/add-job-dialog.tsx
  const [addOpen, setAddOpen] = useState(false);
  // v178+v179 — the manager's "Share to Freelancer Market" dialog (slots +
  // range + mandatory deal terms; prefill comes from GET /jobs/{id}/market)
  const [marketJob, setMarketJob] = useState<MarketShareJob | null>(null);

  // column management
  const [columns, setColumns] = useState<ColumnConfig[]>(DEFAULT_COLUMNS);
  const [colManagerOpen, setColManagerOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // column widths — recruiter-resizable, persisted
  const [colWidths, setColWidths] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(COL_WIDTHS_KEY);
      return saved ? { ...DEFAULT_COL_WIDTHS, ...JSON.parse(saved) } : { ...DEFAULT_COL_WIDTHS };
    } catch {
      return { ...DEFAULT_COL_WIDTHS };
    }
  });
  const [resizingCol, setResizingCol] = useState<string | null>(null);
  const resizeStateRef = useRef<{ id: string; startX: number; startW: number } | null>(null);

  const persistWidths = useCallback((w: Record<string, number>) => {
    try { localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(w)); } catch { /* ignore */ }
  }, []);

  // Global mouse listeners while dragging a column edge
  useEffect(() => {
    function onMove(e: MouseEvent) {
      const st = resizeStateRef.current;
      if (!st) return;
      const dx = e.clientX - st.startX;
      const next = Math.max(60, Math.min(700, Math.round(st.startW + dx)));
      setColWidths((prev) => ({ ...prev, [st.id]: next }));
    }
    function onUp() {
      if (!resizeStateRef.current) return;
      resizeStateRef.current = null;
      setResizingCol(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setColWidths((prev) => { persistWidths(prev); return prev; });
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [persistWidths]);

  const startResize = useCallback((e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    resizeStateRef.current = { id, startX: e.clientX, startW: colWidths[id] ?? DEFAULT_COL_WIDTHS[id] ?? 150 };
    setResizingCol(id);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [colWidths]);

  const resetColWidth = useCallback((id: string) => {
    setColWidths((prev) => {
      const next = { ...prev, [id]: DEFAULT_COL_WIDTHS[id] ?? 150 };
      persistWidths(next);
      return next;
    });
    toast.info("Column width reset");
  }, [persistWidths]);

  useEffect(() => {
    const saved = localStorage.getItem("ats_jobs_columns_v2");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as ColumnConfig[];
        const merged = DEFAULT_COLUMNS.map((dc) => {
          const s = parsed.find((p) => p.id === dc.id);
          return s ? { ...dc, visible: s.visible } : dc;
        });
        const ordered = parsed.map((p) => merged.find((c) => c.id === p.id)).filter(Boolean) as ColumnConfig[];
        const newCols = merged.filter((c) => !parsed.find((p) => p.id === c.id));
        setColumns([...ordered, ...newCols]);
      } catch {
        setColumns(DEFAULT_COLUMNS);
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("ats_jobs_columns", JSON.stringify(columns));
  }, [columns]);

  const isColVisible = (id: string) => columns.find((c) => c.id === id)?.visible !== false;
  const colOrder = columns.map((c) => c.id);

  // VMS list for the filter
  useEffect(() => {
    apiFetch<{ clients: string[] }>("/api/v1/jobs/meta/clients")
      .then((d) => setClientList(d.clients))
      .catch(() => {});
  }, []);

  const fetchJobs = useCallback(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status && status !== "all") params.set("status", status);
    if (type) params.set("employment_type", type);
    if (professions.length) params.set("profession", professions.join(","));
    if (specialties.length) params.set("specialty", specialties.join(","));
    if (states.length) params.set("state", states.join(","));
    if (shifts.length) params.set("shift", shifts.join(","));
    if (clientSelected.length) params.set("client", clientSelected.join(","));
    params.set("sort_by", sortBy);
    params.set("sort_order", sortOrder);
    params.set("page", String(page));
    params.set("page_size", String(pageSize));
    setLoading(true);
    apiFetch<{ items: JobListItem[]; total: number }>(`/api/v1/jobs?${params.toString()}`)
      .then((d) => {
        setJobs(d.items);
        setTotal(d.total);
      })
      .catch(() => toast.error("Failed to load jobs"))
      .finally(() => setLoading(false));
  }, [q, status, type, professions, specialties, states, shifts, clientSelected, sortBy, sortOrder, page, pageSize]);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  // v48 — manager: team recruiters for the assign dialog + save handler
  useEffect(() => {
    if (user?.role === "manager") {
      apiFetch<{ items: Array<{ id: string; name: string; initials: string }> }>("/api/v1/manager/recruiters")
        .then((d) => setTeamRecruiters(d.items))
        .catch(() => {});
    }
  }, [user?.role]);

  async function saveJobAssignment() {
    if (!assignJob) return;
    setAssignSaving(true);
    try {
      await apiFetch(`/api/v1/manager/jobs/${assignJob.id}/assign`, {
        method: "POST",
        body: JSON.stringify({ recruiter_ids: assignIds }),
      });
      toast.success(`Job assigned to ${assignIds.length || 0} recruiter${assignIds.length === 1 ? "" : "s"} — pinned at the top of their Jobs`);
      setAssignJob(null);
      fetchJobs();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to assign job");
    } finally {
      setAssignSaving(false);
    }
  }

  /** v97 — RECRUITER SELF-ASSIGN: pick up any ACTIVE job (or drop it). Every
   *  picked-up job is pinned at the top of the recruiter's list. */
  async function selfAssign(job: JobListItem, remove: boolean) {
    setSelfBusyId(job.id);
    try {
      await apiFetch(`/api/v1/jobs/${job.id}/self-assign`, { method: "POST", body: JSON.stringify({ remove }) });
      toast.success(remove ? "Removed from your pinned jobs" : `${job.title} assigned to you — pinned at the top of your Jobs`);
      fetchJobs();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the assignment");
    } finally {
      setSelfBusyId(null);
    }
  }

  useEffect(() => {
    setPage(1);
  }, [q, status, type, professions, specialties, states, shifts, clientSelected, pageSize]);

  const [allSpecialties, setAllSpecialties] = useState<string[]>([]);
  useEffect(() => {
    apiFetch<{ specialties: string[] }>("/api/v1/jobs/meta/specialties")
      .then((d) => setAllSpecialties(d.specialties))
      .catch(() => {});
  }, []);
  const specialtyOptions = useMemo(() => {
    const fromData = allSpecialties;
    const base = professions.length
      ? Array.from(new Set(professions.flatMap((p) => SPECIALTIES_BY_PROFESSION[p] || [])))
      : [];
    return Array.from(new Set([...fromData, ...base])).sort();
  }, [allSpecialties, professions]);

  const compactSelected = COMPACT_LIST.every((s) => states.includes(s));
  const nonCompactSelected = NON_COMPACT_LIST.every((s) => states.includes(s));

  const activeFilterCount =
    (status && status !== "all" ? 1 : 0) +
    (type ? 1 : 0) +
    (professions.length ? 1 : 0) +
    (specialties.length ? 1 : 0) +
    (states.length ? 1 : 0) +
    (shifts.length ? 1 : 0) +
    (clientSelected.length ? 1 : 0);

  function toggleIn(list: string[], v: string): string[] {
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  }

  function toggleGroup(group: string[], on: boolean) {
    setStates((prev) => {
      const rest = prev.filter((s) => !group.includes(s));
      return on ? [...rest, ...group] : rest;
    });
  }

  function toggleRow(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
  }

  function toggleSelect(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  const allOnPage = jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  function toggleAll(checked: boolean) {
    setSelected(() => {
      const next = new Set(selected);
      if (checked) jobs.forEach((j) => next.add(j.id));
      else jobs.forEach((j) => next.delete(j.id));
      return next;
    });
  }

  async function serverCopy(jobId: string, fallback: string): Promise<string> {
    try {
      const d = await apiFetch<{ text: string }>(`/api/v1/jobs/${jobId}/job-copy`, { method: "POST" });
      return d.text || fallback;
    } catch {
      return fallback;
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast.success("Copied to clipboard"),
      () => toast.error("Copy failed")
    );
  }

  /** Bulk actions only work for up to BULK_MAX selected jobs. */
  function guardBulk(): boolean {
    if (selected.size > BULK_MAX) {
      toast.error(`Only ${BULK_MAX} jobs at a time — you have ${selected.size} selected`);
      return false;
    }
    return true;
  }

  function buildListText(j: JobListItem): string {
    // Default copy format (matches the user's spec)
    return [
      `Job Details:`,
      `Job type: ${typeLabel(j.employment_type)}`,
      `Job Title: ${j.title}`,
      `Facility: ${j.facility || j.client || "—"}`,
      `Location: ${fullLocation(j)}`,
      `Shift: ${j.shift_time || j.shift || "—"}`,
      `Gross weekly Pay: ${j.weekly_pay ? `$${j.weekly_pay.toLocaleString()}` : "—"}`,
      `Duration: ${j.duration || "—"}`,
      `Guranteed Hours: ${j.guaranteed_hours || "—"}hrs/week`,
    ].join("\n");
  }

  function sortClick(col: string) {
    if (sortBy === col) {
      setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortOrder("desc");
    }
  }

  function SortHeader({ col, label }: { col: string; label: string }) {
    const active = sortBy === col;
    return (
      <button onClick={() => sortClick(col)} className="flex items-center gap-1 hover:text-slate-900">
        {label}
        {active ? (
          sortOrder === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ArrowUpDown className="h-3 w-3 text-slate-300" />
        )}
      </button>
    );
  }

  function cellFor(job: JobListItem, colId: string): React.ReactNode {
    const submitted = job.submission_count || 0;
    switch (colId) {
      case "job_id_posted":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <Stack
              main={<span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] font-bold text-slate-800 tracking-tight">{String(job.internal_job_id ?? "").padStart(3, "0")}</span>}
              // v109 — the sheet's Posted Date is the Posted line when the
              // client's file carries one (created_at stays the fallback)
              sub={fmtDate(job.posted_at || job.created_at)}
            />
          </td>
        );
      case "status":
        return <td className="px-2 py-2.5" key={colId}><JobStatusCell job={job} /></td>;
      case "openings":
        return <td className="px-2 py-2.5" key={colId}><Stack main={String(job.openings)} sub={`${submitted} submitted`} /></td>;
      case "profession":
        // v109 — FALLBACK: no Profession+Speciality on the job (a sheet that
        // only carried a Job Title) → the Profession column shows the job's
        // title instead of an empty dash, exactly as the owner asked
        return <td className="px-2 py-2.5" key={colId}><Stack main={job.profession || job.title || "—"} sub={job.specialty || ""} /></td>;
      case "hospital":
        return (
          <td className="px-2 py-2.5 align-top" key={colId}>
            <div className="min-w-0" title={job.facility || ""}>
              {/* Full facility name — always fully visible, wraps to multiple lines */}
              <div className="text-[14px] font-bold text-slate-900 leading-snug whitespace-normal break-words">{job.facility || job.client || "—"}</div>
              {/* v70 — LOCATION stacked right under the facility name (was its own
                  column; this is how it reads best and keeps the table one page wide) */}
              <div className="truncate text-[11px] text-slate-500 mt-0.5">{fullLocation(job)}</div>
              {/* v48 + v97 — assignment chips under the facility name:
                  manager reads WHO the job is assigned to; the signed-in
                  recruiter gets the left-corner pin (hover → "Assigned to you"). */}
              {user?.role === "manager" && (job.assigned_names || []).length > 0 && (
                <span className="mt-1 block truncate text-[10px] font-semibold text-violet-600">
                  <UserPlus className="mr-0.5 inline h-2.5 w-2.5" />{job.assigned_names!.join(", ")}
                </span>
              )}
            </div>
          </td>
        );
      case "state":
        return <td className="px-2 py-2.5 text-[13px] font-medium text-slate-900 break-words" key={colId}>{fullLocation(job)}</td>;
      case "shift":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <Stack
              main={job.shift_time || job.shift || "—"}
              sub={`${job.shift || ""}${job.shift && job.guaranteed_hours ? " · " : ""}${job.guaranteed_hours || ""}${job.guaranteed_hours ? "h/wk" : ""}`}
            />
          </td>
        );
      case "weekly_gross":
        return <td className="px-2 py-2.5" key={colId}><WeeklyGrossCell job={job} /></td>;
      case "type":
        return <td className="px-2 py-2.5 text-[13px] font-medium text-slate-900 leading-snug break-words" key={colId}>{typeLabel(job.employment_type)}</td>;
      case "start_date":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{fmtDate(job.start_date)}</td>;
      case "duration":
        return <td className="px-3 py-3 text-[14px] text-slate-700" key={colId}>{job.duration || "—"}</td>;
      case "bill_rate":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{job.bill_rate ? `${money(job.bill_rate)}/hr` : "—"}</td>;
      case "end_date":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{fmtDate(job.end_date)}</td>;
      case "client":
        return (
          <td className="px-2 py-2.5" key={colId}>
            {/* v100 — the client column shows the CLIENT NAME only (no IDs) */}
            <div className="truncate text-[13px] font-semibold text-slate-900 break-words leading-snug">{job.client || "—"}</div>
          </td>
        );
      default:
        return null;
    }
  }

  function renderJobRow(job: JobListItem): React.ReactNode[] {
    const isSel = selected.has(job.id);
    const isExp = expandedId === job.id;
    const rows: React.ReactNode[] = [
      <tr
        key={job.id}
        className={cn(
          "group border-b border-slate-100 transition-colors cursor-pointer",
          PROFESSION_ROW_BG[job.profession || ""] || "hover:bg-slate-50/80",
          isSel && "bg-emerald-100/40",
          isExp && "border-b-0",
          // v96 — hot job: the WHOLE row goes light red (beats the profession tint)
          job.is_hot && "bg-red-50 hover:bg-red-100/70"
        )}
        onClick={() => toggleRow(job.id)}
      >
        {isColVisible("select") && (
          <td className="relative px-3 py-3" onClick={(e) => e.stopPropagation()}>
            <span className={cn(
              "absolute left-0 top-1/2 h-0 w-[3px] -translate-y-1/2 rounded-r bg-emerald-600 transition-all duration-200",
              isSel ? "h-10" : "group-hover:h-8",
            )} />
            {/* v97 — recruiter: a PIN in the left corner marks a job assigned to
                them (self-picked or manager-assigned); hover explains it. */}
            {user?.role === "recruiter" && (job.assigned_to || []).includes(user?.id || "") && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="absolute left-1 top-1.5 inline-flex rounded-full bg-emerald-600 p-1 text-white shadow-sm">
                      <Pin className="h-2.5 w-2.5" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-[11px] font-semibold">
                    Assigned to you — pinned at the top
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            <Checkbox checked={isSel} onCheckedChange={(v) => toggleSelect(job.id, v === true)} aria-label={`Select ${job.title}`} className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
          </td>
        )}
        {colOrder.filter((id) => id !== "select" && id !== "expand" && isColVisible(id)).map((id) => cellFor(job, id))}
        {isColVisible("expand") && (
          <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => toggleRow(job.id)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              aria-label={isExp ? "Collapse" : "Expand"}
            >
              <ChevronDown className={cn("h-4 w-4 transition-transform", isExp && "rotate-180")} />
            </button>
          </td>
        )}
      </tr>,
    ];

    if (isExp) {
      rows.push(
        <tr
          key={`${job.id}-exp`}
          className={cn(
            "border-b border-slate-200",
            (PROFESSION_ROW_BG[job.profession || ""] || "").split(" ")[0],
            // v96 — expanded panel follows the hot-job light red
            job.is_hot && "bg-red-50/70"
          )}
        >
          <td colSpan={colOrder.filter((id) => isColVisible(id)).length} className="px-4 pt-2 pb-2">
            {user?.role !== "admin" && (job.assigned_to || []).includes(user?.id || "") && (
              <div className="mb-2">
                <span className="inline-flex items-center rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
                  <Pin className="mr-1 h-3 w-3" /> Assigned to you by the manager — pinned on top
                </span>
              </div>
            )}
            <div className="flex flex-col lg:flex-row gap-4">
              {/* Deal sheet (60%) — v49: Edit / Assign sit right beside Email / Post / Copy.
                  Its height drives the row — the notes card is pinned to it. */}
              <div className="min-w-0 w-full lg:w-3/5">
                <DealSheetCard
                  job={job}
                  headerActions={
                    <>
                      {user?.role !== "recruiter" && (
                        <Button size="sm" variant="outline" onClick={() => navigate("job-edit", { id: job.id })}>
                          <Pencil className="mr-1.5 h-4 w-4" /> Edit
                        </Button>
                      )}
                      {user?.role === "manager" && (
                        <Button size="sm" variant="outline" onClick={() => { setAssignJob(job); setAssignIds(job.assigned_to || []); }}>
                          <UserPlus className="mr-1.5 h-4 w-4" /> {(job.assigned_names || []).length > 0 ? `Assigned: ${job.assigned_names!.join(", ")}` : "Assign to recruiters"}
                        </Button>
                      )}
                      {/* v178+v179 — owner spec: ONLY the manager sees the market share
                          on a job; the dialog carries the live slot state */}
                      {user?.role === "manager" && (
                        <Button
                          size="sm"
                          variant={(job as MarketShareJob).network_visible ? "ghost" : "outline"}
                          className={(job as MarketShareJob).network_visible ? "border border-emerald-300 bg-emerald-50 text-emerald-700" : undefined}
                          onClick={() => setMarketJob(job)}
                        >
                          <Network className="mr-1.5 h-4 w-4" />
                          {(job as MarketShareJob).network_visible ? "Market shared — manage" : "Share to Freelancer Market"}
                        </Button>
                      )}
                      {/* v97 — recruiter self-assign: pick up any ACTIVE job */}
                      {user?.role === "recruiter" && (
                        (() => {
                          const mine = (job.assigned_to || []).includes(user?.id || "");
                          const blocked = job.status !== "open" && !mine;
                          return (
                            <Button
                              size="sm"
                              variant={mine ? "ghost" : "outline"}
                              className={mine ? "h-8 text-red-600 hover:text-red-700" : undefined}
                              disabled={selfBusyId === job.id || blocked}
                              title={blocked ? "Only active (open) jobs can be picked up" : undefined}
                              onClick={() => selfAssign(job, mine)}
                            >
                              {selfBusyId === job.id ? (
                                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                              ) : mine ? (
                                <Pin className="mr-1.5 h-4 w-4" />
                              ) : (
                                <UserPlus className="mr-1.5 h-4 w-4" />
                              )}
                              {mine ? "Remove me" : "Assign myself"}
                            </Button>
                          );
                        })()
                      )}
                    </>
                  }
                />
              </div>
              {/* Client notes (40%) — v95: the card is PINNED to the deal sheet's
                  exact height (absolute fill on lg) and long notes scroll INSIDE
                  it — admin and manager both. It can never grow the row. */}
              <div className="min-w-0 w-full lg:w-2/5 lg:relative">
                <div className="min-h-[190px] lg:absolute lg:inset-0 lg:min-h-0">
                <ClientNotesCard
                  job={job}
                  editable={user?.role !== "recruiter"}
                  notes={notes[job.id] ?? ""}
                  onNotesChange={(v) => setNotes((prev) => ({ ...prev, [job.id]: v }))}
                />
                </div>
              </div>
            </div>
          </td>
        </tr>
      );
    }
    return rows;
  }

  // Sum of visible column widths — the table never shrinks below this (scroll instead)
  const visibleColsWidth = colOrder
    .filter((id) => isColVisible(id))
    .reduce((sum, id) => sum + (colWidths[id] ?? DEFAULT_COL_WIDTHS[id] ?? 150), 0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="space-y-4">
      {/* Header — page title + filter chips left, actions right */}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex items-baseline gap-3">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Jobs</h2>
          </div>
          {(q || type || professions.length > 0 || specialties.length > 0 || states.length > 0 || shifts.length > 0 || clientSelected.length > 0 || (status && status !== "all")) ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-600">Filter Active</span>
              {q && <Chip label={`Search: ${q}`} onClear={() => setQ("")} />}
                {status && status !== "all" && <Chip label={`Status: ${statusLabel(status)}`} onClear={() => setStatus("all")} />}
                {type && <Chip label={`Type: ${type}`} onClear={() => setType("")} />}
                {professions.map((p) => (
                  <Chip key={p} label={`Profession: ${p}`} onClear={() => { setProfessions((prev) => prev.filter((x) => x !== p)); setSpecialties([]); }} />
                ))}
                {specialties.map((sp) => (
                  <Chip key={sp} label={`Specialty: ${sp}`} onClear={() => setSpecialties((prev) => prev.filter((x) => x !== sp))} />
                ))}
                {states.length > 0 && <Chip label={`States: ${states.length} selected`} onClear={() => setStates([])} />}
                {shifts.map((sh) => (
                  <Chip key={sh} label={`Shift: ${sh}`} onClear={() => setShifts((prev) => prev.filter((x) => x !== sh))} />
                ))}
                {clientSelected.map((v) => (
                  <Chip key={v} label={`Client: ${v}`} onClear={() => setClientSelected((prev) => prev.filter((x) => x !== v))} />
                ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {user?.role !== "recruiter" && (
            <Button size="sm" onClick={() => setAddOpen(true)} className="h-9 bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-600/25 transition-all hover:bg-emerald-700 hover:shadow-md hover:shadow-emerald-600/30 active:scale-[0.98]">
              <Plus className="mr-1.5 h-4 w-4" /> Add Job
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setColManagerOpen(true)} className="h-9 border-slate-200 text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-slate-900">
            <Columns3 className="mr-1.5 h-4 w-4" /> Columns
          </Button>
        </div>
      </div>

      {/* Bulk actions — max 20 jobs at a time (Email / Post / Copy) */}
      {selected.size > 0 && (
        <Card className="border-emerald-600/30 bg-gradient-to-r from-emerald-600 to-emerald-700 p-3 shadow-lg shadow-emerald-600/20 animate-in fade-in slide-in-from-top-2 duration-200">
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
                  const body = picked.map((j, i) => `${i + 1}. ${buildListText(j)}`).join("\n\n");
                  const subject = picked.length === 1 ? `${picked[0].title} — ${picked[0].location}` : `${picked.length} job opportunities`;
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
                  copyText(jobs.filter((j) => selected.has(j.id)).map((j) => buildListText(j)).join("\n\n———\n\n"));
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
                  copyText(jobs.filter((j) => selected.has(j.id)).map((j) => buildListText(j)).join("\n\n———\n\n"));
                }}
              >
                <Copy className="mr-1 h-3 w-3" /> Copy
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Search + Filter + per-page (candidate style) */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search title, client, client ID…"
              onChange={(e) => {
                if (debounceRef.current) clearTimeout(debounceRef.current);
                const v = e.target.value;
                debounceRef.current = setTimeout(() => setQ(v), 300);
              }}
              className="h-9 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
            />
          </div>

          <DropdownMenu open={filtersOpen} onOpenChange={setFiltersOpen}>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="relative h-9 shrink-0 border-slate-200 text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-slate-900">
                <SlidersHorizontal className="mr-1.5 h-4 w-4" /> Filter
                {activeFilterCount > 0 && (
                  <span className="ml-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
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
                      setStatus("open"); setType(""); setProfessions([]); setSpecialties([]);
                      setStates([]); setShifts([]); setClientSelected([]); setQ("");
                    }}
                    className="text-xs text-emerald-600 hover:text-emerald-700"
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
                      <SelectItem value="on_hold">Hold</SelectItem>
                      <SelectItem value="closed">Closed</SelectItem>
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
                      {TYPE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Row 2: Profession | Specialty */}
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
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Specialty</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                        <span className="truncate">{specialties.length ? specialties.join(", ") : "All"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-48 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {specialtyOptions.map((s) => (
                          <label key={s} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={specialties.includes(s)}
                              onCheckedChange={(v) => setSpecialties((prev) => (v === true ? [...prev, s] : prev.filter((x) => x !== s)))}
                            />
                            <span className="text-sm">{s}</span>
                          </label>
                        ))}

                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* States — compact / non-compact on ONE row */}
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
                        <Checkbox checked={compactSelected} onCheckedChange={(v) => toggleGroup(COMPACT_LIST, v === true)} />
                        <span className="text-sm font-medium text-slate-900">Compact</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox checked={nonCompactSelected} onCheckedChange={(v) => toggleGroup(NON_COMPACT_LIST, v === true)} />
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

              {/* VMS */}
              {clientList.length > 0 && (
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Client</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                        <span className="truncate">{clientSelected.length ? clientSelected.join(", ") : "All clients"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-52 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {clientList.map((v) => (
                          <label key={v} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={clientSelected.includes(v)}
                              onCheckedChange={(chk) => setClientSelected((prev) => (chk === true ? [...prev, v] : prev.filter((x) => x !== v)))}
                            />
                            <span className="text-sm">{v}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              )}

              {/* Shift chips */}
              <div className="p-2 pt-0">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Shift</label>
                <div className="flex flex-wrap gap-1.5">
                  {SHIFT_FILTERS.map((s) => (
                    <button
                      key={s}
                      onClick={() => setShifts((prev) => toggleIn(prev, s))}
                      className={cn(
                        "rounded-md border px-2 py-1 text-xs",
                        shifts.includes(s) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Per page (outside the dropdown, like candidates) */}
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

      {/* Table */}
      <Card className="border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
              <Search className="h-7 w-7 text-slate-400" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">No jobs found</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              {q || activeFilterCount > 0 ? "Try adjusting your filters to find what you're looking for." : "No jobs yet — new jobs will appear here."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-premium">
            {/* Standard data-grid behavior: table fills available width, but never
                shrinks below the sum of column widths — horizontal scroll appears
                only when the screen genuinely can't fit the columns. */}
            <table
              className="w-full table-fixed"
              style={{ minWidth: `${visibleColsWidth}px` }}
            >
              <colgroup>
                {isColVisible("select") && <col style={{ width: `${colWidths.select ?? 40}px` }} />}
                {colOrder.filter((id) => id !== "select" && id !== "expand" && isColVisible(id)).map((id) => (
                  <col key={id} style={{ width: `${colWidths[id] ?? DEFAULT_COL_WIDTHS[id] ?? 150}px` }} />
                ))}
                {isColVisible("expand") && <col style={{ width: `${colWidths.expand ?? 40}px` }} />}
              </colgroup>
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur supports-[backdrop-filter]:bg-slate-50/80">
                <tr>
                  {isColVisible("select") && (
                    <th className="px-1 py-2.5">
                      <Checkbox checked={allOnPage} onCheckedChange={(v) => toggleAll(v === true)} aria-label="Select all on page" className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
                    </th>
                  )}
                  {colOrder.filter((id) => id !== "select" && id !== "expand" && isColVisible(id)).map((id) => {
                    const col = columns.find((c) => c.id === id);
                    if (!col) return null;
                    const sortable = ["job_id_posted", "weekly_gross", "bill_rate"].includes(id);
                    const sortCol = id === "job_id_posted" ? "created_at" : id === "weekly_gross" ? "weekly_pay" : id === "bill_rate" ? "bill_rate" : "";
                    return (
                      <th key={id} className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                        {sortable && sortCol ? <SortHeader col={sortCol} label={col.label} /> : col.label}
                        {/* Drag handle — recruiter can resize any column (double-click resets) */}
                        <span
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Resize ${col.label || id} column`}
                          onMouseDown={(e) => startResize(e, id)}
                          onDoubleClick={() => resetColWidth(id)}
                          className={cn(
                            "absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none",
                            "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full",
                            "hover:after:bg-emerald-500/60 after:transition-colors",
                            resizingCol === id ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300"
                          )}
                        />
                      </th>
                    );
                  })}
                  {isColVisible("expand") && <th className="px-1 py-2.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.flatMap((job) => renderJobRow(job))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {jobs.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Showing <span className="font-semibold text-slate-700">{from}–{to}</span> of{" "}
              <span className="font-semibold text-slate-700">{total}</span>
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

      <ColumnManager
        open={colManagerOpen}
        onOpenChange={setColManagerOpen}
        columns={columns}
        onChange={setColumns}
        storageKey="ats_jobs_columns_v2"
      />

      {/* v49/v98 — Add Job chooser: Upload Excel (with column mapping) OR Add
          New Job — the SAME shared dialog the Clients page "Upload jobs" uses */}
      <AddJobDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onNavigateCreate={() => navigate("job-create")}
        onImported={fetchJobs}
      />

      {/* v48 — manager: assign this job to team recruiters */}
      <Dialog open={!!assignJob} onOpenChange={(o) => !o && setAssignJob(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign &ldquo;{assignJob?.title}&rdquo;</DialogTitle>
            <DialogDescription>
              Tick the recruiters — the job lands pinned at the top of their Jobs list.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Recruiters</Label>
            {teamRecruiters.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-100 p-2 transition-colors hover:bg-slate-50">
                <Checkbox
                  checked={assignIds.includes(r.id)}
                  onCheckedChange={(v) => setAssignIds((prev) => (v ? [...prev, r.id] : prev.filter((x) => x !== r.id)))}
                  className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                />
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-100 text-[10px] font-bold text-violet-700">{r.initials}</span>
                <span className="text-sm font-medium text-slate-800">{r.name}</span>
              </label>
            ))}
            {teamRecruiters.length === 0 && (
              <p className="text-xs text-muted-foreground">Loading team…</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignJob(null)}>Cancel</Button>
            <Button onClick={saveJobAssignment} disabled={assignSaving} className="bg-emerald-600 hover:bg-emerald-700">
              <UserPlus className="mr-2 h-4 w-4" /> Assign job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v178+v179 — the manager's market share dialog (slots + gross weekly
          range + commission / payout / point of contact) */}
      {marketJob && (
        <MarketShareDialog
          job={marketJob}
          onClose={() => setMarketJob(null)}
          onDone={() => {
            setMarketJob(null);
            fetchJobs(); // the header button flips to "Market shared — manage"
          }}
        />
      )}
    </div>
  );
}
