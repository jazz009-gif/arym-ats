"use client";

import { useEffect, useState, useCallback, Fragment } from "react";
import { apiFetch, type OnboardingListResponse, type OnboardingListItem } from "@/lib/api-client";
import { onCommsChanged } from "@/lib/comms-events";
import { useAppStore } from "@/lib/app-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowUpDown,
  Mail,
  Phone,
  MessageSquare,
  User,
  ClipboardCheck,
  Loader2,
  StickyNote,
  Bell,
  FileText,
  Snowflake,
  History,
  AlertCircle,
  FileLock2,
  SlidersHorizontal,
  CalendarDays,
  UserMinus,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { startIndividualContact } from "@/lib/contact-timer-store";
import { AssignedRecruiterCell } from "@/components/ats/assigned-recruiter-cell";

// ===== The Onboarding pipeline (mirror of the Submitted page) =====
//   Offer accepted + start date ahead → 6 stages:
//   Started Onboarding → BG & Drug Check → License Verification → Not Responding →
//   Start Delayed → Ready to Start.
//   The COMPLIANCE TEAM updates what's happening in between (BG results, license
//   verification, docs) — every update lands on the candidate's onboarding timeline
//   so the recruiter always knows where the file is stuck.
//   Once the start date passes, the candidate moves out of here into PLACEMENT.
const ONBOARDING_STAGE_FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "All" },
  { value: "started_onboarding", label: "Started onboarding" },
  { value: "bg_drug", label: "BG & drug check" },
  { value: "license_verification", label: "License verification" },
  { value: "not_responding", label: "Not responding" },
  { value: "start_delayed", label: "Start delayed" },
  { value: "ready_to_start", label: "Ready to start" },
];

// v69 — the SAME filter rows the funnel's dropdown has (Source + Availability);
// Client comes from the API (every client the admin added).
const SOURCE_FILTER_OPTIONS = ["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Direct", "Other"];
const AVAILABILITY_FILTERS = ["Morning", "Afternoon", "Evening"];

// v122 — the admin Pipeline's KPI card sub-row → THIS list's stage map (the
// clickable sub-rows drill the embedded list in place; recruiter / manager
// pages never send these keys). Ready to start + Ghosting (Not responding).
const EMBED_ROW_CATEGORY: Record<string, string> = { ready: "ready_to_start", ghost: "not_responding" };

// ===== Stage meta — badges / chips keep the stage color (they ARE the stage indicator),
//      but ROWS are tinted by PROFESSION (RN green / LPN blue / Allied amber — same map
//      as the Funnel & Submitted lists) — rows are never tinted by stage.
const STAGE_META: Record<string, { label: string; badge: string; chip: string; active: string; dot: string; row: string }> = {
  started_onboarding: {
    label: "Started Onboarding",
    badge: "bg-amber-100 text-amber-800",
    chip: "bg-amber-50 text-amber-700 border-amber-200",
    active: "border-amber-300 bg-amber-100 text-amber-900",
    dot: "bg-amber-500",
    row: "bg-amber-100/70 hover:bg-amber-100",
  },
  bg_drug: {
    label: "BG & Drug Check",
    badge: "bg-violet-100 text-violet-800",
    chip: "bg-violet-50 text-violet-700 border-violet-200",
    active: "border-violet-300 bg-violet-100 text-violet-900",
    dot: "bg-violet-500",
    row: "bg-violet-100/70 hover:bg-violet-100",
  },
  license_verification: {
    label: "License Verification",
    badge: "bg-blue-100 text-blue-800",
    chip: "bg-blue-50 text-blue-700 border-blue-200",
    active: "border-blue-300 bg-blue-100 text-blue-900",
    dot: "bg-blue-500",
    row: "bg-blue-100/70 hover:bg-blue-100",
  },
  not_responding: {
    label: "Not Responding",
    badge: "bg-red-100 text-red-800",
    chip: "bg-red-50 text-red-700 border-red-200",
    active: "border-red-300 bg-red-100 text-red-900",
    dot: "bg-red-500",
    row: "bg-red-100/70 hover:bg-red-100",
  },
  start_delayed: {
    label: "Start Delayed",
    badge: "bg-orange-100 text-orange-800",
    chip: "bg-orange-50 text-orange-700 border-orange-200",
    active: "border-orange-300 bg-orange-100 text-orange-900",
    dot: "bg-orange-500",
    row: "bg-orange-100/70 hover:bg-orange-100",
  },
  ready_to_start: {
    label: "Ready to Start",
    badge: "bg-emerald-100 text-emerald-800",
    chip: "bg-emerald-50 text-emerald-700 border-emerald-200",
    active: "border-emerald-300 bg-emerald-100 text-emerald-900",
    dot: "bg-emerald-500",
    row: "bg-emerald-100/70 hover:bg-emerald-100",
  },
};

// Row background colors per profession — SAME map as the funnel / candidates / submitted lists
const PROFESSION_ROW_COLORS: Record<string, string> = {
  RN: "bg-emerald-50/60 hover:bg-emerald-50",
  LPN: "bg-blue-50/60 hover:bg-blue-50",
  "LPN/LVN": "bg-blue-50/60 hover:bg-blue-50",
  Allied: "bg-amber-50/60 hover:bg-amber-50",
  IT: "bg-amber-50/60 hover:bg-amber-50",
  "Non-IT": "bg-slate-50/60 hover:bg-slate-50",
};

// FDI packet status — shown under the FDI column (Send / Waiting / Not received)
const FDI_STATUS_META: Record<string, { label: string; dot: string }> = {
  send: { label: "Send", dot: "bg-emerald-500" },
  waiting: { label: "Waiting", dot: "bg-amber-500" },
  not_received: { label: "Not received", dot: "bg-red-400" },
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];

function money(n?: number | null, decimals = 0): string {
  if (n == null) return "—";
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/** Split "First Last" into the shape startIndividualContact expects. */
function nameParts(full?: string): { first_name: string; last_name: string } {
  const parts = (full || "").trim().split(/\s+/);
  return { first_name: parts[0] || "", last_name: parts.slice(1).join(" ") };
}

type SortField = "start" | "name" | "due" | "compliance" | "last_activity";

/** v72 — the Job cell's location line: "Fulda, MN 56131" (location + facility zip). */
function jobLocLine(s: { job_location?: string | null; candidate_location?: string | null; job_zipcode?: string | null }): string {
  const loc = (s.job_location || s.candidate_location || "").trim();
  const zip = (s.job_zipcode || "").trim();
  if (loc && zip) return `${loc} ${zip}`;
  return loc || zip || "—";
}

/**
 * v51 — teamMode: the manager gets the SAME Onboarding page as the recruiter
 * scoped to the team, with a Recruiter filter and "Assigned to {recruiter}" chips.
 */
/** v120 — ADDITIVE: the admin Pipeline page embeds the stage lists under its
 *  KPI cards. `embed` is UNDEFINED for the recruiter and the manager — every
 *  behavior on this page stays byte-identical for them. When the admin
 *  Pipeline passes it: its toolbar drives the same filters (search / recruiter
 *  / client / Today-Yesterday), the "Back to dashboard" link is dropped (the
 *  Pipeline page provides the context) and See Profile opens the candidate
 *  IN PLACE (in-app) instead of a new browser tab.
 *  v122 — the Pipeline toolbar owns the WHOLE chrome now: `hideChrome` drops
 *  the page header + filter bar (Filter and Per page moved into the Pipeline
 *  toolbar, beside Today / Yesterday), `pageSize` carries the Per page pick,
 *  the new filters.* arrays carry the Filter dropdown, and `stageFilter`
 *  carries the KPI card's clickable sub-row drill (Ready to start / Ghosting)
 *  — the SAME list filters in place, no "Back to all …" view. */
export interface StageListEmbed {
  filters?: {
    q?: string; recruiterId?: string; client?: string; day?: "today" | "yesterday";
    // v122 — the Pipeline toolbar's Filter dropdown (no Client row — the
    // toolbar already has the Clients dropdown).
    professions?: string[]; specialties?: string[]; states?: string[]; sources?: string[]; availabilities?: string[];
  };
  profileInPlace?: boolean;
  hideBackLink?: boolean;
  initialCategory?: string;
  /** v122 — hide the page header + filter bar (the Pipeline toolbar replaces them). */
  hideChrome?: boolean;
  /** v122 — the Pipeline toolbar's Per page select. */
  pageSize?: number;
  /** v122 — the KPI card's clickable sub-row drill, as a list stage. */
  stageFilter?: string;
}

export function OnboardingList({ teamMode = false, embed }: { teamMode?: boolean; embed?: StageListEmbed } = {}) {
  const { navigate, params } = useAppStore();
  const [data, setData] = useState<OnboardingListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Search — prefilled when redirected with ?q= (same deep-link shape as Submitted)
  const [search, setSearch] = useState(() => params?.q || "");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // Stage chip — preselected when opened with ?status= (same shape as Submitted)
  // v52 teamMode — team page has NO stage filters (recruiter chips replace them)
  const [category, setCategory] = useState<string>(() => {
    if (teamMode) return "all";
    const s = params?.status;
    return s && ONBOARDING_STAGE_FILTERS.some((f) => f.value === s) ? s : "all";
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sortBy, setSortBy] = useState<SortField>("start");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  // Expanded row — click a row to open the deal sheet / notes / activities panels
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Attribute filters — the same Filter dropdown as the Submitted / candidates lists
  const [professions, setProfessions] = useState<string[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  // v69 — Client / Source / Availability — the SAME filter rows as the funnel
  const [clients, setClients] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [availabilities, setAvailabilities] = useState<string[]>([]);

  function toggleRow(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
  }

  // Sync chip + search when re-entering with different params
  // (stage chip is recruiter-view only — the team page has no stage filters)
  useEffect(() => {
    if (teamMode) return;
    const s = params?.status;
    if (s && ONBOARDING_STAGE_FILTERS.some((f) => f.value === s)) setCategory(s);
  }, [params?.status, teamMode]);
  useEffect(() => {
    if (params?.q != null) setSearch(params.q);
  }, [params?.q]);

  // v51 teamMode — recruiter filter (dashboard card chips deep-link ?recruiter_id=)
  const [recruiterFilter, setRecruiterFilter] = useState<string>(() => params?.recruiter_id || "all");
  const [recruiterOptions, setRecruiterOptions] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (params?.recruiter_id != null) setRecruiterFilter(params.recruiter_id || "all");
  }, [params?.recruiter_id]);
  useEffect(() => {
    if (!teamMode) return;
    apiFetch<{ items: Array<{ id: string; name: string }> }>("/api/v1/manager/recruiters")
      .then((r) => setRecruiterOptions(r.items || []))
      .catch(() => setRecruiterOptions([]));
  }, [teamMode]);

  // v120 — ADDITIVE: the admin Pipeline's toolbar drives THIS page's filters
  // (search / recruiter / client). No-op when embed is absent (recruiter and
  // manager open the page directly).
  const embedQ = embed?.filters?.q;
  const embedRec = embed?.filters?.recruiterId;
  const embedCli = embed?.filters?.client;
  useEffect(() => {
    if (embedQ == null) return;
    setSearch(embedQ);
  }, [embedQ]);
  useEffect(() => {
    if (embedRec == null) return;
    setRecruiterFilter(embedRec || "all");
  }, [embedRec]);
  useEffect(() => {
    if (embedCli == null) return;
    setClients(embedCli ? [embedCli] : []);
  }, [embedCli]);

  // v122 — ADDITIVE: the Pipeline toolbar's Per page select drives the page size.
  const embedPageSize = embed?.pageSize;
  useEffect(() => {
    if (!embedPageSize) return;
    setPageSize(embedPageSize);
    setPage(1);
  }, [embedPageSize]);

  // v122 — ADDITIVE: the Pipeline toolbar's Filter dropdown (profession /
  // specialty / state / source / availability). Keyed on the joined string so
  // the parent can rebuild the arrays each render without re-triggering.
  const embedProfKey = embed?.filters?.professions ? embed.filters.professions.join(",") : null;
  const embedSpecKey = embed?.filters?.specialties ? embed.filters.specialties.join(",") : null;
  const embedStateKey = embed?.filters?.states ? embed.filters.states.join(",") : null;
  const embedSrcKey = embed?.filters?.sources ? embed.filters.sources.join(",") : null;
  const embedAvailKey = embed?.filters?.availabilities ? embed.filters.availabilities.join(",") : null;
  useEffect(() => {
    if (embedProfKey == null) return;
    setProfessions(embedProfKey ? embedProfKey.split(",") : []);
    setPage(1);
  }, [embedProfKey]);
  useEffect(() => {
    if (embedSpecKey == null) return;
    setSpecialties(embedSpecKey ? embedSpecKey.split(",") : []);
    setPage(1);
  }, [embedSpecKey]);
  useEffect(() => {
    if (embedStateKey == null) return;
    setStates(embedStateKey ? embedStateKey.split(",") : []);
    setPage(1);
  }, [embedStateKey]);
  useEffect(() => {
    if (embedSrcKey == null) return;
    setSources(embedSrcKey ? embedSrcKey.split(",") : []);
    setPage(1);
  }, [embedSrcKey]);
  useEffect(() => {
    if (embedAvailKey == null) return;
    setAvailabilities(embedAvailKey ? embedAvailKey.split(",") : []);
    setPage(1);
  }, [embedAvailKey]);

  // v122 — ADDITIVE: the KPI card's clickable sub-row (Ready to start /
  // Ghosting) drills THIS list in place — no "Back to all …" view, and the
  // drill ignores the day quick filter (the Pipeline suppresses it) so the
  // list shows EVERY matching row — the count on the card and the list can
  // never disagree. Cleared → back to the embed's default category.
  const embedStage = embed?.stageFilter;
  useEffect(() => {
    if (!embed) return;
    const next = embedStage && EMBED_ROW_CATEGORY[embedStage] ? EMBED_ROW_CATEGORY[embedStage] : embed.initialCategory || "all";
    setCategory(next);
    setPage(1);
  }, [embedStage, embed?.initialCategory]);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const activeFilterCount = professions.length + specialties.length + states.length + clients.length + sources.length + availabilities.length;

  function clearFilters() {
    setProfessions([]);
    setSpecialties([]);
    setStates([]);
    setClients([]);
    setSources([]);
    setAvailabilities([]);
    setPage(1);
  }

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const p = new URLSearchParams();
      if (category !== "all") p.set("category", category);
      if (debouncedSearch) p.set("q", debouncedSearch);
      if (professions.length) p.set("profession", professions.join(","));
      if (specialties.length) p.set("specialty", specialties.join(","));
      if (states.length) p.set("state", states.join(","));
      // v69 — Client / Source / Availability (same filter rows as the funnel)
      if (clients.length) p.set("client", clients.join(","));
      if (sources.length) p.set("source", sources.join(","));
      if (availabilities.length) p.set("availability", availabilities.join(","));
      p.set("sort_by", sortBy);
      p.set("sort_order", sortOrder);
      p.set("page", String(page));
      p.set("page_size", String(pageSize));
      // v51 teamMode — the manager sees the TEAM's onboarding (or one recruiter's)
      if (teamMode) {
        if (recruiterFilter !== "all") p.set("recruiter_id", recruiterFilter);
        else p.set("team", "1");
      }
      // v120 — ADDITIVE: the admin Pipeline's Today / Yesterday quick filter
      // (the backend keys onboarding on the LAST pipeline activity that day).
      if (embed?.filters?.day) p.set("day", embed.filters.day);
      const result = await apiFetch<OnboardingListResponse>(`/api/v1/submissions/onboarding-list?${p}`);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load onboarding");
    } finally {
      setLoading(false);
    }
  }, [category, debouncedSearch, professions, specialties, states, clients, sources, availabilities, sortBy, sortOrder, page, pageSize, teamMode, recruiterFilter, embed?.filters?.day]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // A contact session (calling-dialog note / voicemail / funnel add) recorded something — refetch
  useEffect(() => onCommsChanged(() => { fetchData(); }), [fetchData]);

  const totalPages = data ? Math.ceil(data.total / data.page_size) : 1;
  const counts = data?.counts;
  const filterOptions = data?.filter_options;

  function toggleSort(field: SortField) {
    if (sortBy === field) {
      setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortOrder(field === "name" ? "asc" : "asc");
    }
  }

  const categoryLabel = ONBOARDING_STAGE_FILTERS.find((f) => f.value === category)?.label || "All";

  return (
    <div className="space-y-4">
      {/* Back to dashboard — plain text link (Dashboard stays highlighted in the top nav)
          v120 — hidden when the admin Pipeline embeds this page (it provides the context). */}
      {!embed?.hideBackLink && (
        <div>
          <button
            onClick={() => navigate("dashboard")}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to dashboard
          </button>
        </div>
      )}

      {/* v122 — the page chrome (header + filter bar) is hidden when the admin
          Pipeline embeds this page: its toolbar owns the controls now. */}
      {!embed?.hideChrome && (<>
      {/* Header — black bold title + count badge (same shape as Submitted) */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Onboarding</h2>
            <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 border border-emerald-200">
              <ClipboardCheck className="mr-1 h-3 w-3" />
              {data ? `${data.total}` : "—"}
            </Badge>
          </div>
          {(debouncedSearch || category !== "all" || activeFilterCount > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-600">Filter Active</span>
              {category !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  {categoryLabel}
                  <button
                    onClick={() => { setCategory("all"); setPage(1); }}
                    className="text-slate-400 transition-colors hover:text-slate-900"
                    aria-label="Clear stage"
                  >
                    ×
                  </button>
                </span>
              )}
              {debouncedSearch && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  Search: {debouncedSearch}
                  <button onClick={() => setSearch("")} className="text-slate-400 transition-colors hover:text-slate-900" aria-label="Clear search">
                    ×
                  </button>
                </span>
              )}
              {activeFilterCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  Filters: {activeFilterCount}
                  <button onClick={clearFilters} className="text-slate-400 transition-colors hover:text-slate-900" aria-label="Clear filters">
                    ×
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Filters + search bar */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3">
          {/* v52 teamMode — Recruiter chips REPLACE the stage filters (per request) */}
          {teamMode && (
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Recruiter</label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => { setRecruiterFilter("all"); setPage(1); }}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    recruiterFilter === "all"
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  )}
                >
                  All Recruiters
                </button>
                {recruiterOptions.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => { setRecruiterFilter(r.id); setPage(1); }}
                    className={cn(
                      "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                      recruiterFilter === r.id
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Stage chips — the onboarding pipeline (recruiter view only) */}
          {!teamMode && (
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Stage</label>
            <div className="flex flex-wrap gap-1.5">
              {ONBOARDING_STAGE_FILTERS.map((f) => {
                const count = counts ? (counts as Record<string, number>)[f.value] : null;
                const meta = STAGE_META[f.value];
                return (
                  <button
                    key={f.value}
                    onClick={() => { setCategory(f.value); setPage(1); }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                      category === f.value
                        ? meta ? meta.active : "border-emerald-300 bg-emerald-100 text-emerald-900"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    {meta && <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />}
                    {f.label}
                    {count != null && (
                      <span className={cn("ml-0.5 text-[10px] font-bold", category === f.value ? "text-slate-700" : "text-slate-400")}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          )}

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search by candidate, job, client, specialty..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
              />
            </div>

            {/* Filter dropdown — same layout as the Submitted page */}
            <DropdownMenu>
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
                      onClick={() => { clearFilters(); setSearch(""); }}
                      className="text-xs text-emerald-600 hover:text-emerald-700"
                    >
                      Clear all
                    </button>
                  )}
                </div>
                <div className="border-t border-slate-100" />

                {/* Row 1: Profession | Specialty */}
                <div className="grid grid-cols-2 gap-2 p-2">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">Profession</label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
                          <span className="truncate">{professions.length ? professions.join(", ") : "All"}</span>
                          <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-44 p-0">
                        <div className="p-1 max-h-40 overflow-y-auto">
                          {(filterOptions?.professions || []).map((p) => (
                            <label key={p} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                              <Checkbox
                                checked={professions.includes(p)}
                                onCheckedChange={(v) => {
                                  setProfessions((prev) => (v === true ? [...prev, p] : prev.filter((x) => x !== p)));
                                  setPage(1);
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
                        <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
                          <span className="truncate">{specialties.length ? specialties.join(", ") : "All"}</span>
                          <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-48 p-0">
                        <div className="max-h-56 overflow-y-auto p-1">
                          {(filterOptions?.specialties || []).map((s) => (
                            <label key={s} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                              <Checkbox
                                checked={specialties.includes(s)}
                                onCheckedChange={(v) => { setSpecialties((prev) => (v === true ? [...prev, s] : prev.filter((x) => x !== s))); setPage(1); }}
                              />
                              <span className="text-sm">{s}</span>
                            </label>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                {/* States */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">States</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
                        <span className="truncate">{states.length ? `${states.length} selected` : "All states"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {(filterOptions?.states || []).map((s) => (
                          <label key={s} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={states.includes(s)}
                              onCheckedChange={(v) => { setStates((prev) => (v === true ? [...prev, s] : prev.filter((x) => x !== s))); setPage(1); }}
                            />
                            <span className="text-sm font-medium text-slate-900 w-7">{s}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* v69 — Source: the SAME row the funnel's filter has */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Source</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
                        <span className="truncate">{sources.length ? sources.join(", ") : "All sources"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-52 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {SOURCE_FILTER_OPTIONS.map((v) => (
                          <label key={v} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={sources.includes(v)}
                              onCheckedChange={(chk) => { setSources((prev) => (chk === true ? [...prev, v] : prev.filter((x) => x !== v))); setPage(1); }}
                            />
                            <span className="text-sm">{v}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* v69 — Availability chips: the SAME row the funnel's filter has */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Availability</label>
                  <div className="flex flex-wrap gap-1.5">
                    {AVAILABILITY_FILTERS.map((a) => (
                      <button
                        key={a}
                        onClick={() => { setAvailabilities((prev) => prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]); setPage(1); }}
                        className={cn(
                          "rounded-md border px-2 py-1 text-xs",
                          availabilities.includes(a) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        )}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>

                {/* v69 — Client: EVERY client the admin added */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">Client</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
                        <span className="truncate">{clients.length ? clients.join(", ") : "All clients"}</span>
                        <ChevronDown className="h-3 w-3 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-0">
                      <div className="max-h-56 overflow-y-auto p-1">
                        {(filterOptions?.clients || []).map((c) => (
                          <label key={c} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <Checkbox
                              checked={clients.includes(c)}
                              onCheckedChange={(v) => { setClients((prev) => (v === true ? [...prev, c] : prev.filter((x) => x !== c))); setPage(1); }}
                            />
                            <span className="text-sm font-medium text-slate-900">{c}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Per page — the same Select dropdown as everywhere else */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-muted-foreground hidden sm:inline">Per page</span>
              <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(parseInt(v)); setPage(1); }}>
                <SelectTrigger className="h-8 w-20 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((s) => (
                    <SelectItem key={s} value={String(s)}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </Card>
      </>)}

      {/* The list — same table shape as the Submitted page */}
      <Card className="border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : error ? (
          <div className="p-4">
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <ClipboardCheck className="h-6 w-6 text-slate-400" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">No onboarding here</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {category !== "all" ? `Nothing in "${categoryLabel}" right now` : "When a candidate accepts an offer, their onboarding shows up here"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1270px] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Name" field="name" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("name")} />
                  </th>
                  {/* v52 — TEAM column: owner + reassign */}
                  {teamMode && (
                    <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Assigned to</th>
                  )}
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Job</th>
                  {/* v69 — Client with its ID stacked in the SAME cell */}
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Client</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Stage</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Due date" field="due" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("due")} />
                  </th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">FDI</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Start date" field="start" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("start")} />
                  </th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Last activity" field="last_activity" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("last_activity")} />
                  </th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Compliance" field="compliance" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("compliance")} />
                  </th>
                  <th className="w-11 px-2 py-3" aria-label="Expand" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((s) => {
                  const isExp = expandedId === s.id;
                  const stage = STAGE_META[s.onboarding_category] || { label: s.onboarding_category, badge: "bg-slate-100 text-slate-700", row: "hover:bg-slate-50/80" };
                  // Due-date countdown — compliance pack is due 3 days before start
                  const daysToDue = s.due_date ? Math.ceil((new Date(s.due_date).getTime() - Date.now()) / 86400000) : null;
                  const dueText = daysToDue == null
                    ? "—"
                    : daysToDue > 1
                      ? `Due in ${daysToDue} days`
                      : daysToDue === 1
                        ? "Due tomorrow"
                        : daysToDue === 0
                          ? "Due today"
                          : `${Math.abs(daysToDue)} day${Math.abs(daysToDue) === 1 ? "" : "s"} overdue`;
                  const fdi = FDI_STATUS_META[s.fdi_status];
                  return (
                    <Fragment key={s.id}>
                      <tr
                        className={cn(
                          "group border-b border-slate-100 transition-colors cursor-pointer",
                          // Row tint = PROFESSION color (RN/LPN/Allied), not the stage
                          PROFESSION_ROW_COLORS[s.profession || ""] || "hover:bg-slate-50/80",
                          isExp && "border-b-0"
                        )}
                        onClick={() => toggleRow(s.id)}
                      >
                        {/* Name — avatar + contact links (all green on this page) */}
                        <td className="px-2.5 py-2.5">
                          <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-medium text-emerald-700">
                              {nameParts(s.candidate_name).first_name[0] || "?"}
                              {nameParts(s.candidate_name).last_name[0] || ""}
                            </div>
                            <div className="min-w-0">
                              <p className="text-[14px] font-semibold text-slate-900 leading-tight truncate">
                                {s.candidate_name}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {s.email && (
                                  <button
                                    className="text-xs font-semibold text-emerald-600 hover:text-emerald-800 underline flex items-center gap-1"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const np = nameParts(s.candidate_name);
                                      startIndividualContact(
                                        { id: s.candidate_id, ...np, email: s.email, phone: s.phone, alreadyInFunnel: s.in_funnel },
                                        "email"
                                      );
                                    }}
                                  >
                                    <Mail className="h-3 w-3" /> Email
                                  </button>
                                )}
                                {s.phone && (
                                  <>
                                    <button
                                      className="text-xs font-semibold text-emerald-600 hover:text-emerald-800 underline flex items-center gap-1"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const np = nameParts(s.candidate_name);
                                        startIndividualContact(
                                          { id: s.candidate_id, ...np, email: s.email, phone: s.phone, alreadyInFunnel: s.in_funnel },
                                          "call"
                                        );
                                      }}
                                    >
                                      <Phone className="h-3 w-3" /> Call
                                    </button>
                                    <button
                                      className="text-xs font-semibold text-emerald-600 hover:text-emerald-800 underline flex items-center gap-1"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const np = nameParts(s.candidate_name);
                                        startIndividualContact(
                                          { id: s.candidate_id, ...np, email: s.email, phone: s.phone, alreadyInFunnel: s.in_funnel },
                                          "sms"
                                        );
                                      }}
                                    >
                                      <MessageSquare className="h-3 w-3" /> Message
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* v52 — TEAM column: owner chip + reassign dropdown */}
                        {teamMode && (
                          <td className="px-2.5 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <AssignedRecruiterCell
                              candidateId={s.candidate_id}
                              candidateName={s.candidate_name || "Candidate"}
                              currentId={s.assigned_recruiter_id}
                              currentName={s.assigned_recruiter_name}
                              options={recruiterOptions}
                              onChanged={fetchData}
                            />
                          </td>
                        )}

                        {/* Job — internal ID + title, FACILITY name, then location + zip.
                            v72 — the facility name is BACK on its own line (v71 moved the
                            client column to the VMS vendor and the facility vanished) */}
                        <td className="px-2.5 py-2.5">
                          <div className="min-w-0 max-w-[200px]">
                            <p className="truncate text-[13px] font-semibold text-slate-900">
                              <span className="font-mono text-[11px] text-slate-500 mr-1">
                                #{s.internal_job_id != null ? String(s.internal_job_id).padStart(3, "0") : "—"}
                              </span>
                              {s.job_title}
                            </p>
                            {s.facility && (
                              <p className="truncate text-[11px] font-medium text-slate-600 mt-0.5">{s.facility}</p>
                            )}
                            <p className="truncate text-[11px] text-slate-500 mt-0.5">{jobLocLine(s)}</p>
                          </div>
                        </td>

                        {/* v69 — Client: name on top, its ID right below — ONE cell */}
                        <td className="px-2.5 py-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-slate-900 leading-snug">{s.client || "—"}</div>
                            {s.client_id && (
                              <div className="truncate font-mono text-[10px] text-slate-500 mt-0.5">{s.client_id}</div>
                            )}
                          </div>
                        </td>

                        {/* Stage — the onboarding pipeline badge, colored by stage */}
                        <td className="px-2.5 py-2.5">
                          <Badge className={cn("text-[10px] font-medium whitespace-nowrap", stage.badge)} variant="secondary">
                            {stage.label}
                          </Badge>
                        </td>

                        {/* Due date — when the compliance pack must be done (3 days before start) */}
                        <td className="px-2.5 py-2.5">
                          <div>
                            <span className="text-xs font-medium text-slate-700">
                              {s.due_date ? format(new Date(s.due_date), "MMM d, yyyy") : "—"}
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                              {(s.compliance_pct || 0) >= 100 ? (
                                "Docs complete"
                              ) : (
                                <>
                                  <CalendarDays className="h-3 w-3" />
                                  {dueText}
                                </>
                              )}
                            </p>
                          </div>
                        </td>

                        {/* FDI — packet status: Send / Waiting / Not received */}
                        <td className="px-2.5 py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                            <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", fdi?.dot || "bg-slate-400")} />
                            {fdi?.label || s.fdi_status}
                          </span>
                        </td>

                        {/* Start date — the confirmed start date + countdown */}
                        <td className="px-2.5 py-2.5">
                          <div>
                            <span className="text-xs font-medium text-slate-700">
                              {s.start_date ? format(new Date(s.start_date), "MMM d, yyyy") : "—"}
                            </span>
                            <p className="text-[11px] font-semibold text-emerald-600 mt-0.5 flex items-center gap-1">
                              <CalendarDays className="h-3 w-3" />
                              {s.days_to_start > 1
                                ? `Starts in ${s.days_to_start} days`
                                : s.days_to_start === 1
                                  ? "Starts tomorrow"
                                  : "Starts today"}
                            </p>
                          </div>
                        </td>

                        {/* Last activity — how fresh the onboarding thread is (before Compliance) */}
                        <td className="px-2.5 py-2.5">
                          <div>
                            <span className="text-xs font-medium text-slate-700">
                              {formatDistanceToNow(new Date(s.last_activity_at || s.created_at), { addSuffix: true })}
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {format(new Date(s.last_activity_at || s.created_at), "MMM d, yyyy")}
                            </p>
                          </div>
                        </td>

                        {/* Compliance % — LAST column (right corner). No color bands:
                            100% gets green, everything else stays plain black. */}
                        <td className="px-2.5 py-2.5">
                          <div>
                            <span className={cn(
                              "text-[14px] font-bold",
                              (s.compliance_pct || 0) >= 100 ? "text-emerald-600" : "text-slate-900"
                            )}>
                              {s.compliance_pct || 0}%
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {(s.compliance_pct || 0) >= 100
                                ? "All docs done"
                                : (s.compliance_pct || 0) >= 50
                                  ? "Docs in progress"
                                  : "Just started"}
                            </p>
                          </div>
                        </td>

                        <td className="px-2 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => toggleRow(s.id)}
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                            aria-label={isExp ? "Collapse" : "Expand"}
                          >
                            <ChevronDown className={cn("h-4 w-4 transition-transform", isExp && "rotate-180")} />
                          </button>
                        </td>
                      </tr>

                      {/* Expanded — frozen deal sheet (left) + add notes / follow up (middle) + onboarding activities (right) */}
                      {isExp && (
                        <tr className="border-b border-slate-200">
                          {/* v72 — colSpan covers EVERY column (was 9 vs 10/11 — the 40/20/40
                              panel was squeezed beside two empty cells, "zara se dealsheet") */}
                          <td colSpan={teamMode ? 11 : 10} className="px-4 pb-3">
                            <OnboardingExpandedRow sub={s} onUpdated={() => fetchData()} profileInPlace={!!embed?.profileInPlace} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && data.items.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Showing {(page - 1) * data.page_size + 1}–{Math.min(page * data.page_size, data.total)} of {data.total}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm text-slate-700">{page} / {totalPages}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Sortable header button — arrow shows the active field + direction. */
function SortButton({ label, field, sortBy, sortOrder, onClick }: {
  label: string; field: string; sortBy: string; sortOrder: "asc" | "desc"; onClick: () => void;
}) {
  const active = sortBy === field;
  return (
    <button onClick={onClick} className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-600 hover:text-slate-900">
      {label}
      <ArrowUpDown className={cn("h-3 w-3", active ? "text-emerald-600" : "text-slate-300")} />
      {active && <span className="text-[9px] normal-case text-emerald-600">{sortOrder === "asc" ? "↑" : "↓"}</span>}
    </button>
  );
}

/**
 * The expanded onboarding row — mirrors the Submitted page's 40/20/40 layout:
 *   • LEFT (40%)   — the FROZEN deal sheet + start date + Call / SMS / Email / See Profile below
 *   • MIDDLE (20%) — Add notes (what the candidate say) → Follow up
 *   • RIGHT (40%)  — the onboarding activities feed (scrollable, newest first)
 * Every button on this page is GREEN — and there is NO withdraw here (onboarding runs to start date).
 */
function OnboardingExpandedRow({ sub, onUpdated, profileInPlace = false }: { sub: OnboardingListItem; onUpdated: () => void; profileInPlace?: boolean }) {
  const { navigate } = useAppStore();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const notes = [...(sub.activity_notes || [])].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  const visibleNotes = notes.slice(0, 10);
  const hasMoreNotes = notes.length > 10;
  const ds = sub.deal_sheet;
  const np = nameParts(sub.candidate_name);
  const changes = sub.deal_sheet_changes || [];

  async function run(url: string, successMsg: string, body?: Record<string, unknown>) {
    setSaving(true);
    try {
      await apiFetch(url, {
        method: "POST",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      toast.success(successMsg);
      onUpdated();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Add notes — what the candidate said, logged on the onboarding timeline. */
  async function addNotes() {
    if (!note.trim()) {
      toast.error("Note required.");
      return;
    }
    const ok = await run(
      `/api/v1/submissions/${sub.id}/notes`,
      "Note added",
      { note: note.trim() }
    );
    if (ok) setNote("");
  }

  /** Follow up — automatically logs "Any update?" on the onboarding activities. */
  async function followUp() {
    await run(
      `/api/v1/submissions/${sub.id}/followup`,
      "Followed up"
    );
  }

  const contactTarget = () => ({
    id: sub.candidate_id,
    first_name: np.first_name,
    last_name: np.last_name,
    email: sub.email,
    phone: sub.phone,
    alreadyInFunnel: sub.in_funnel,
  });

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-100 bg-white p-3 lg:flex-row">
      {/* ===== 40% — FROZEN deal sheet + start date + contact buttons ===== */}
      <div className="w-full lg:w-[40%]">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <Snowflake className="h-3 w-3 text-blue-500" /> Deal sheet (frozen)
          </p>
          <span className="text-[10px] text-slate-400">
            {sub.deal_sheet_saved_by ? `Saved by ${sub.deal_sheet_saved_by}` : "Snapshot at submission"}
            {sub.deal_sheet_saved_at ? ` • ${formatDistanceToNow(new Date(sub.deal_sheet_saved_at), { addSuffix: true })}` : ""}
          </span>
        </div>

        {ds ? (
          <div className="mt-1.5 rounded-lg border border-blue-100 bg-blue-50/40 p-2.5">
            <div className="space-y-1 text-xs">
              {/* Start date first — onboarding is all about the start date */}
              <div className="flex justify-between border-b border-blue-100 pb-1.5 mb-1">
                <span className="text-slate-600">Start date</span>
                <span className="font-bold text-slate-900">
                  {sub.start_date ? format(new Date(sub.start_date), "MMM d, yyyy") : "—"}
                  {sub.days_to_start > 0 && (
                    <span className="ml-1.5 text-[10px] font-semibold text-emerald-600">
                      in {sub.days_to_start} day{sub.days_to_start === 1 ? "" : "s"}
                    </span>
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Bill rate</span>
                <span className="font-semibold text-slate-900">{money(ds.bill_rate, 2)}/hr</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Guaranteed hours</span>
                <span className="font-semibold text-slate-900">{ds.guaranteed_hours}/wk</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">W-2</span>
                <span className="font-semibold text-slate-900">{money(ds.w2_hourly, 2)}/hr</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">OT rate</span>
                <span className="font-semibold text-slate-900">{money(ds.ot_rate, 2)}/hr</span>
              </div>
              {/* v154 — orientation hours on every saved sheet */}
              {(Number(ds.orientation_hours) || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Orientation hours</span>
                  <span className="font-semibold text-slate-900">
                    {Number(ds.orientation_hours)} hrs{ds.orientation_pay_mode === "custom" && ds.orientation_pay_rate ? ` · ${money(ds.orientation_pay_rate, 2)}/hr` : " · W-2 rate"}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-600">Lodging / M&IE</span>
                <span className="font-semibold text-slate-900">{money(ds.lodging_day, 0)} + {money(ds.meals_day, 0)}/day</span>
              </div>
              {ds.additional_bonus > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Bonus</span>
                  <span className="font-semibold text-slate-900">{money(ds.additional_bonus, 0)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-blue-100 pt-1.5">
                <span className="text-slate-600">Weekly gross pay</span>
                <span className="font-bold text-slate-900">{money(ds.weekly_gross_pay)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Gross margin</span>
                <span className={cn("font-bold", (ds.actual_gm ?? 0) < 0 ? "text-red-600" : "text-emerald-700")}>
                  {money(ds.gross_profit)}/wk • {(ds.actual_gm ?? 0).toFixed(1)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Take home (approx)</span>
                <span className="font-bold text-emerald-700">{money(ds.take_home)}/wk</span>
              </div>
            </div>

            {/* Audit trail — who changed the frozen sheet after submission */}
            {changes.length > 0 && (
              <div className="mt-2 border-t border-blue-100 pt-2">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <History className="h-3 w-3" /> Deal sheet changes
                </p>
                <div className="mt-1 space-y-1">
                  {changes.map((ch) => (
                    <div key={ch.id} className="flex items-start gap-1.5 text-[10px] text-slate-600">
                      <FileLock2 className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                      <span>
                        <span className="font-semibold text-slate-800">{ch.user_name}</span> — {ch.summary}
                        <span className="text-slate-400"> • {formatDistanceToNow(new Date(ch.created_at), { addSuffix: true })}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-1.5 rounded-lg border border-dashed border-slate-200 p-3 text-xs text-muted-foreground">
            No deal sheet was saved on this submission.
          </p>
        )}

        {/* Buttons below the deal sheet — Call / SMS / Email / See Profile (all GREEN) */}
        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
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
            onClick={() => startIndividualContact(contactTarget(), "email")}
          >
            <Mail className="mr-1 h-3.5 w-3.5" /> Email
          </Button>
          <Button
            size="sm"
            className="h-8 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            onClick={() => {
              // v120 — the admin Pipeline's embed opens the profile IN PLACE
              // (in-app); the recruiter / manager keep the new-tab behavior.
              if (profileInPlace) navigate("candidate-detail", { id: sub.candidate_id });
              else window.open(`/candidate/${sub.candidate_id}`, "_blank", "noopener,noreferrer");
            }}
          >
            <User className="mr-1 h-3.5 w-3.5" /> See Profile
          </Button>
        </div>
      </div>

      {/* ===== 20% — Add notes + Follow up ===== */}
      <div className="w-full lg:w-[20%] lg:border-x lg:border-slate-100 lg:px-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Add notes</p>
        <Textarea
          rows={3}
          placeholder="Tell us what the candidate say"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1.5 min-h-[70px] text-xs"
        />

        <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
          {/* Add notes — the candidate's words onto the onboarding timeline */}
          <Button
            size="sm"
            disabled={saving}
            onClick={addNotes}
            className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
          >
            {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <StickyNote className="mr-1 h-3 w-3" />}
            Add notes
          </Button>

          {/* Follow up — automatically logs "Any update?" on the onboarding activities */}
          <Button
            size="sm"
            disabled={saving}
            onClick={followUp}
            className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
          >
            <Bell className="mr-1 h-3 w-3" /> Follow up
          </Button>

          {/* Mark ghosted — the candidate stopped responding AFTER the "Not responding"
              stage ("not responding ke baad candidate ne ghost krdiya"). Closes the
              onboarding file and drops the candidate back into the funnel as INACTIVE —
              the funnel shows "Inactive • Xd left" and the responded area shows the
              Inactive banner. */}
          {sub.onboarding_category === "not_responding" && (
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={async () => {
                const ok = await run(
                  `/api/v1/submissions/${sub.id}/ghost`,
                  `${np.first_name} marked ghosted — back in your funnel as Inactive`
                );
                if (ok) onUpdated();
              }}
              className="h-8 w-full justify-start border-red-200 px-2 text-[11px] font-medium text-red-600 hover:bg-red-50 hover:text-red-700"
            >
              <UserMinus className="mr-1 h-3 w-3" /> Mark ghosted
            </Button>
          )}
        </div>
      </div>

      {/* ===== 40% — Onboarding activities ===== */}
      <div className="w-full lg:w-[40%]">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Onboarding activities</p>
          <Badge variant="outline" className="text-[9px] px-1.5 py-0">
            {notes.length} note{notes.length === 1 ? "" : "s"}
          </Badge>
        </div>
        {/* overflow-y-scroll — the scrollbar track stays visible */}
        <div className="mt-1.5 max-h-52 space-y-1.5 overflow-y-scroll pr-1">
          {visibleNotes.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-muted-foreground">
              No notes yet on this onboarding.
            </p>
          ) : (
            visibleNotes.map((n) => {
              const isAM = n.user_role === "admin" || n.user_role === "account_manager";
              const isDocWord = /doc|license|background|drug|compliance|credential/i.test(n.note || "");
              return (
                <div key={n.id} className="flex items-start gap-2.5 rounded-lg border border-slate-100 p-2">
                  <div className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                    isDocWord ? "bg-amber-100" : "bg-slate-100"
                  )}>
                    {isDocWord ? (
                      <FileText className="h-3.5 w-3.5 text-amber-600" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-slate-600" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-900">{n.user_name}</span>
                      {isAM && (
                        <Badge variant="outline" className="px-1 py-0 text-[9px]">AM</Badge>
                      )}
                      <span className="text-[10px] text-slate-400">
                        {format(new Date(n.created_at), "MMM d, yyyy 'at' h:mm a")}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-700">{n.note}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {hasMoreNotes && (
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Showing the latest 10 of {notes.length} notes
          </p>
        )}
      </div>
    </div>
  );
}

