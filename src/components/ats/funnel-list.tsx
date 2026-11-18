"use client";

import { useEffect, useState, useCallback, useRef, useMemo, Fragment } from "react";
import { apiFetch, type Paginated, type CandidateListItem } from "@/lib/api-client";
import { onCommsChanged } from "@/lib/comms-events";
import { useAppStore } from "@/lib/app-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  Mail,
  Phone,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  SlidersHorizontal,
  Columns3,
  MessageSquare,
  CheckCircle2,
  PhoneCall,
  X,
  Ban,
  Clock,
  StickyNote,
  Filter,
  UserMinus,
  Loader2,
  Send,
  Repeat2,
  Undo2,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { EmailDialog, type EmailRecipient } from "@/components/ats/email-dialog";
import { CallDialog, type CallCandidate } from "@/components/ats/call-dialog";
import { SmsDialog, type SmsRecipient } from "@/components/ats/sms-dialog";
import { CandidateExpandedRow } from "@/components/ats/candidate-expanded-row";
import { startIndividualContact } from "@/lib/contact-timer-store";
import { ColumnManager, type ColumnConfig } from "@/components/ats/column-manager";
import { AssignedRecruiterCell } from "@/components/ats/assigned-recruiter-cell";

// ===== Professions & Specialties (same grouping as Candidates list) =====
const PROFESSIONS = ["RN", "Allied", "LPN/LVN", "IT", "Non-IT"];

/** Funnel timings run on fixed defaults — the day-settings moved to the admin
 *  area, so there is NO gear on this page anymore. */

const SPECIALTIES_BY_PROFESSION: Record<string, string[]> = {
  RN: ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"],
  Allied: ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"],
  "LPN/LVN": ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"],
  IT: ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"],
  "Non-IT": ["Medical Coder", "Surgical Tech"],
};

const SOURCE_FILTER_OPTIONS = ["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Direct", "Other"];
const AVAILABILITY_FILTERS = ["Morning", "Afternoon", "Evening"];

const US_STATES = [
  { code: "AL", name: "Alabama" }, { code: "AK", name: "Alaska" }, { code: "AZ", name: "Arizona" }, { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" }, { code: "CO", name: "Colorado" }, { code: "CT", name: "Connecticut" }, { code: "DE", name: "Delaware" },
  { code: "FL", name: "Florida" }, { code: "GA", name: "Georgia" }, { code: "HI", name: "Hawaii" }, { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" }, { code: "IN", name: "Indiana" }, { code: "IA", name: "Iowa" }, { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" }, { code: "LA", name: "Louisiana" }, { code: "ME", name: "Maine" }, { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" }, { code: "MI", name: "Michigan" }, { code: "MN", name: "Minnesota" }, { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" }, { code: "MT", name: "Montana" }, { code: "NE", name: "Nebraska" }, { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" }, { code: "NJ", name: "New Jersey" }, { code: "NM", name: "New Mexico" }, { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" }, { code: "ND", name: "North Dakota" }, { code: "OH", name: "Ohio" }, { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" }, { code: "PA", name: "Pennsylvania" }, { code: "RI", name: "Rhode Island" }, { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" }, { code: "TN", name: "Tennessee" }, { code: "TX", name: "Texas" }, { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" }, { code: "VA", name: "Virginia" }, { code: "WA", name: "Washington" }, { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" }, { code: "WY", name: "Wyoming" }, { code: "DC", name: "Washington DC" },
];

const COMPACT_STATES = new Set([
  "AL", "AZ", "AR", "CO", "CT", "DE", "FL", "GA", "ID", "IN", "IA", "KS", "KY", "LA",
  "ME", "MD", "MS", "MO", "MT", "NE", "NH", "NJ", "NM", "NC", "ND", "OH", "OK", "PA",
  "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
]);
const COMPACT_LIST = [...COMPACT_STATES];
const NON_COMPACT_LIST = US_STATES.filter((s) => !COMPACT_STATES.has(s.code)).map((s) => s.code);

// Row background colors per profession — same map as Candidates list
const PROFESSION_ROW_COLORS: Record<string, string> = {
  RN: "bg-emerald-50/60 hover:bg-emerald-50",
  LPN: "bg-blue-50/60 hover:bg-blue-50",
  "LPN/LVN": "bg-blue-50/60 hover:bg-blue-50",
  Allied: "bg-amber-50/60 hover:bg-amber-50",
  IT: "bg-amber-50/60 hover:bg-amber-50",
  "Non-IT": "bg-slate-50/60 hover:bg-slate-50",
};

/** Funnel status filter chips — the funnel's own filters (Submitted = its own category:
 *  actively submitted funnel members, 10 days then 5 grace days then out). Inactive =
 *  assignment ended, not re-placed yet — the old "Need clean up" bucket moved into the
 *  AI suggestions panel. */
const FUNNEL_STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "All" },
  { value: "new_leads", label: "New leads" },
  { value: "potential", label: "Potential" },
  { value: "submitted", label: "Submitted" },
  { value: "inactive", label: "Inactive" },
  { value: "no_response", label: "Not responded" },
  { value: "exiting", label: "Exiting soon" },
];

/** Funnel list response = candidates page + the 500-candidate limit + the admin timeline
 *  + the Submitted-category fields (the 10-day submitted clock / 5-day grace countdown). */
interface FunnelCandidateListItem extends CandidateListItem {
  funnel_no?: number | null;
  funnel_submitted?: boolean;
  funnel_submitted_age?: number | null;
  funnel_submitted_days_left?: number | null;
  funnel_grace_days_left?: number | null;
  // Inactive bucket — terminated / completed placement, back for the next pitch
  funnel_inactive?: boolean;
  funnel_inactive_end?: string | null;
  funnel_inactive_job?: string | null;
  funnel_inactive_reason?: string | null;
  funnel_inactive_days_left?: number | null;
  // Returned to the funnel (rejected by client / not responding / onboarding backout)
  funnel_return_days_left?: number | null;
  funnel_return_reason?: string | null;
}

interface FunnelListResponse extends Paginated<FunnelCandidateListItem> {
  funnel_limit: number;
  funnel_window_days?: number;
  funnel_submitted_days?: number;
}

/** Stack helper — main line + sub line, same as Candidates list. */
function Stack({ main, sub }: { main: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[14px] font-semibold text-slate-900 leading-tight">{main}</div>
      {sub != null && <div className="truncate text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

function fullLocation(city?: string | null, state?: string | null): string {
  const c = (city || "").trim();
  const s = (state || "").trim().toUpperCase();
  if (c && s && !c.toUpperCase().includes(s)) return `${c}, ${s}`;
  return c || s || "—";
}

/** True when the candidate's last response was within the last N days. */
function respondedWithinDays(iso: string, days: number): boolean {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return false;
  return Date.now() - t <= days * 24 * 60 * 60 * 1000;
}

type SortField = "funnel_no" | "name" | "updated_at" | "last_contacted" | "last_responded";

const DEFAULT_COLUMNS: ColumnConfig[] = [
  { id: "checkbox", label: "Select", visible: true, locked: true },
  { id: "name", label: "Name", visible: true, locked: true },
  // v52 — TEAM-only column: owning recruiter + click-to-reassign
  { id: "assigned_to", label: "Assigned to", visible: true },
  { id: "profession", label: "Profession", visible: true },
  { id: "location", label: "Location", visible: true },
  { id: "available_in", label: "Availability", visible: true },
  { id: "job_types", label: "Job types", visible: false },
  { id: "source", label: "Source", visible: true },
  { id: "added_by", label: "Added by", visible: false },
  { id: "last_contacted", label: "Last contacted", visible: true },
  { id: "last_responded", label: "Last responded", visible: true },
  { id: "profile", label: "Profile %", visible: true },
  { id: "expand", label: "", visible: true, locked: true },
];

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  checkbox: 40,
  funnel_no: 52,
  name: 250,
  assigned_to: 170,
  profession: 160,
  location: 160,
  available_in: 130,
  job_types: 140,
  source: 120,
  added_by: 120,
  last_contacted: 150,
  last_responded: 180,
  profile: 110,
  actions: 100,
  expand: 44,
};
const COL_WIDTHS_KEY = "ats_funnel_col_widths_v1";

const PAGE_SIZE_OPTIONS = [10, 20, 50];

/**
 * v51 — teamMode: the manager opens the SAME funnel page the recruiter gets
 * (same filters, same table, same actions) but scoped to the whole team or to
 * one team recruiter — with a Recruiter filter at the top and an "Assigned to
 * {recruiter}" chip on every row.
 */
export function FunnelList({ teamMode = false }: { teamMode?: boolean } = {}) {
  const { navigate, params } = useAppStore();
  const [data, setData] = useState<FunnelListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Search — prefilled when redirected from the bell (open the candidate's
  // current list with their name already searched)
  const [search, setSearch] = useState(() => params?.q || "");
  // Funnel status chip — preselected when opened from the dashboard breakdown
  const [funnelStatus, setFunnelStatus] = useState<string>(() => {
    // v52 teamMode — the team page has NO funnel-status filters (recruiter chips
    // replace them), so a dashboard ?status= deep-link is ignored here
    if (teamMode) return "all";
    const s = params?.status;
    return s && FUNNEL_STATUS_FILTERS.some((f) => f.value === s) ? s : "all";
  });
  // Channel filter — how the candidate was last contacted (mass email / mass SMS / mass call)
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [removing, setRemoving] = useState(false);
  // Same attribute filters as Candidates list
  const [professions, setProfessions] = useState<string[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [availabilities, setAvailabilities] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortField>("funnel_no");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Expanded row (same as the Candidates list) — click a row to expand the 40/20/40 panels
  const [expandedId, setExpandedId] = useState<string | null>(null);

  function toggleRow(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
  }

  // Column management — teamMode adds the "Assigned to" column (owner + reassign)
  const [columns, setColumns] = useState<ColumnConfig[]>(() =>
    teamMode ? DEFAULT_COLUMNS : DEFAULT_COLUMNS.filter((c) => c.id !== "assigned_to"),
  );
  const [colManagerOpen, setColManagerOpen] = useState(false);

  // Column widths — recruiter-resizable, persisted (same pattern as Candidates)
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
  }, [persistWidths]);

  // Dialogs (mass email / SMS / call — bulk bar only)
  const [emailOpen, setEmailOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);

  // Load column preferences from localStorage (recruiter mode never shows the
  // team-only "Assigned to" column, even if a manager session saved it)
  useEffect(() => {
    const base = teamMode ? DEFAULT_COLUMNS : DEFAULT_COLUMNS.filter((c) => c.id !== "assigned_to");
    const saved = localStorage.getItem("ats_funnel_columns");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const merged = base.map((dc) => {
          const savedCol = parsed.find((p: ColumnConfig) => p.id === dc.id);
          return savedCol ? { ...dc, visible: savedCol.visible } : dc;
        });
        const ordered = parsed
          .map((p: ColumnConfig) => merged.find((c) => c.id === p.id))
          .filter(Boolean);
        const newCols = merged.filter((c) => !parsed.find((p: ColumnConfig) => p.id === c.id));
        const next = [...ordered, ...newCols] as ColumnConfig[];
        // Team view — "Assigned to" always sits right after the name
        if (teamMode) {
          const rest = next.filter((c) => c.id !== "assigned_to");
          const at = next.find((c) => c.id === "assigned_to");
          if (at) rest.splice(Math.max(0, rest.findIndex((c) => c.id === "name")) + 1, 0, at);
          setColumns(rest);
        } else {
          setColumns(next);
        }
      } catch {
        setColumns(base);
      }
    } else {
      setColumns(base);
    }
  }, [teamMode]);

  // Save column preferences
  useEffect(() => {
    localStorage.setItem("ats_funnel_columns", JSON.stringify(columns));
  }, [columns]);

  // Sync chip when re-entering with a different ?status from the dashboard
  // (recruiter view only — the team page has no funnel-status filters)
  useEffect(() => {
    if (teamMode) return;
    const s = params?.status;
    if (s && FUNNEL_STATUS_FILTERS.some((f) => f.value === s)) setFunnelStatus(s);
  }, [params?.status, teamMode]);
  // Sync search when re-entering with a different ?q (bell deep-link)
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

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const p = new URLSearchParams();
      if (funnelStatus !== "all") p.set("funnel_status", funnelStatus);
      if (channelFilter !== "all") p.set("channel", channelFilter);
      if (debouncedSearch) p.set("q", debouncedSearch);
      if (professions.length) p.set("profession", professions.join(","));
      if (specialties.length) p.set("specialty", specialties.join(","));
      if (states.length) p.set("state", states.join(","));
      if (sources.length) p.set("source", sources.join(","));
      if (availabilities.length) p.set("availability", availabilities.join(","));
      p.set("sort_by", sortBy);
      p.set("sort_order", sortOrder);
      p.set("page", String(page));
      p.set("page_size", String(pageSize));
      // v51 teamMode — the manager sees the TEAM's funnel (or one recruiter's)
      if (teamMode) {
        if (recruiterFilter !== "all") p.set("recruiter_id", recruiterFilter);
        else p.set("team", "1");
      }
      const result = await apiFetch<FunnelListResponse>(`/api/v1/candidates/funnel?${p}`);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load funnel");
    } finally {
      setLoading(false);
    }
  }, [funnelStatus, channelFilter, debouncedSearch, professions, specialties, states, sources, availabilities, sortBy, sortOrder, page, pageSize, teamMode, recruiterFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // A contact session (calling-dialog note / voicemail / funnel add) recorded something — refetch
  useEffect(() => onCommsChanged(() => { fetchData(); }), [fetchData]);

  const totalPages = data ? Math.ceil(data.total / data.page_size) : 1;
  const funnelLimit = data?.funnel_limit ?? 500;

  // Bulk remove from funnel — selected candidates go back to the normal candidates list
  async function removeSelectedFromFunnel() {
    if (selected.size === 0) return;
    setRemoving(true);
    try {
      for (const id of selected) {
        await apiFetch(`/api/v1/candidates/${id}/contact-log`, {
          method: "POST",
          body: JSON.stringify({ method: "status_change", outcome: "remove_from_funnel", note: "Removed from funnel (bulk)" }),
        });
      }
      toast.success(`${selected.size} candidate${selected.size === 1 ? "" : "s"} removed from your funnel — back in the candidates list`);
      clearSelection();
      setExpandedId(null);
      fetchData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to remove from funnel");
    } finally {
      setRemoving(false);
    }
  }

  function toggleSort(field: SortField) {
    if (sortBy === field) {
      setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortOrder(field === "name" ? "asc" : "desc");
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (!data) return;
    if (selected.size === data.items.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(data.items.map((i) => i.id)));
    }
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function clearFilters() {
    setProfessions([]);
    setSpecialties([]);
    setStates([]);
    setSources([]);
    setAvailabilities([]);
    setPage(1);
  }

  const activeFilterCount =
    professions.length +
    specialties.length +
    states.length +
    sources.length +
    availabilities.length;

  const specialtyOptions = useMemo(() => {
    if (professions.length === 0) return [];
    return Array.from(new Set(professions.flatMap((p) => SPECIALTIES_BY_PROFESSION[p] || []))).sort();
  }, [professions]);

  const compactSelected = COMPACT_LIST.every((s) => states.includes(s));
  const nonCompactSelected = NON_COMPACT_LIST.every((s) => states.includes(s));

  function toggleGroup(group: string[], on: boolean) {
    setStates((prev) => {
      const rest = prev.filter((s) => !group.includes(s));
      return on ? [...rest, ...group] : rest;
    });
  }

  const selectedCandidates = data?.items.filter((c) => selected.has(c.id)) || [];

  // v53 — STRICT visibility: a column must EXIST in this role's column list AND
  // be visible. The recruiter's list never contains the team-only "assigned_to"
  // column, so it must NOT fall back to visible (the old `!== false` default
  // rendered "Assigned to" on the recruiter's My Funnel — user point 1).
  const isColVisible = (id: string) => {
    const col = columns.find((c) => c.id === id);
    return !!col && col.visible !== false;
  };

  const visibleColsWidth = columns
    .filter((c) => c.visible !== false)
    .reduce((sum, c) => sum + (colWidths[c.id] ?? DEFAULT_COL_WIDTHS[c.id] ?? 150), 0);

  const funnelStatusLabel = FUNNEL_STATUS_FILTERS.find((f) => f.value === funnelStatus)?.label || "All";

  return (
    <div className="space-y-4">
      {/* Back to dashboard — plain text link (Dashboard stays highlighted in the top nav) */}
      <div>
        <button
          onClick={() => navigate("dashboard")}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to dashboard
        </button>
      </div>

      {/* Header — title + limit + Columns */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">{teamMode ? "Funnel" : "My Funnel"}</h2>
            <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 border border-emerald-200">
              <Filter className="mr-1 h-3 w-3" />
              {teamMode
                ? (data ? `${data.total}` : "—")
                : (data ? `${data.total}/${funnelLimit}` : `${funnelLimit}`)}
            </Badge>
          </div>
          {(debouncedSearch || activeFilterCount > 0 || funnelStatus !== "all" || channelFilter !== "all") ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-600">Filter Active</span>
              {funnelStatus !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  {funnelStatusLabel}
                  <button onClick={() => { setFunnelStatus("all"); setPage(1); }} className="text-slate-400 transition-colors hover:text-slate-900" aria-label="Clear funnel status">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {channelFilter !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm capitalize">
                  via {channelFilter.replace(/_/g, " ")}
                  <button onClick={() => { setChannelFilter("all"); setPage(1); }} className="text-slate-400 transition-colors hover:text-slate-900" aria-label="Clear channel filter">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {debouncedSearch && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 capitalize shadow-sm">
                  Search: {debouncedSearch}
                  <button onClick={() => setSearch("")} className="text-slate-400 transition-colors hover:text-slate-900" aria-label="Clear search">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {professions.map((p) => (
                <span key={p} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  Profession: {p}
                  <button onClick={() => setProfessions((prev) => prev.filter((x) => x !== p))} className="text-slate-400 transition-colors hover:text-slate-900" aria-label={`Remove ${p}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {specialties.map((sp) => (
                <span key={sp} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  Specialty: {sp}
                  <button onClick={() => setSpecialties((prev) => prev.filter((x) => x !== sp))} className="text-slate-400 transition-colors hover:text-slate-900" aria-label={`Remove ${sp}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {states.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  States: {states.length} selected
                  <button onClick={() => setStates([])} className="text-slate-400 transition-colors hover:text-slate-900" aria-label="Clear states">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {sources.map((v) => (
                <span key={v} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  Source: {v}
                  <button onClick={() => setSources((prev) => prev.filter((x) => x !== v))} className="text-slate-400 transition-colors hover:text-slate-900" aria-label={`Remove ${v}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {availabilities.map((a) => (
                <span key={a} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
                  Availability: {a}
                  <button onClick={() => setAvailabilities((prev) => prev.filter((x) => x !== a))} className="text-slate-400 transition-colors hover:text-slate-900" aria-label={`Remove ${a}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setColManagerOpen(true)} className="h-9 border-slate-200 text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-slate-900">
            <Columns3 className="mr-1.5 h-4 w-4" /> Columns
          </Button>
        </div>
      </div>

      {/* Bulk actions bar — appears when items selected */}
      {selected.size > 0 && (
        <Card className="border-emerald-200 bg-emerald-50 p-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Badge className="bg-emerald-600 text-white">{selected.size} selected</Badge>
              <button onClick={clearSelection} className="text-xs text-slate-500 hover:text-slate-700">
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {/* Mass email — the composer opens directly (no pre-dialog) */}
              <Button size="sm" variant="outline" onClick={() => setEmailOpen(true)} className="bg-white">
                <Mail className="mr-1 h-3 w-3" /> Send Email
              </Button>
              <Button size="sm" variant="outline" onClick={() => setSmsOpen(true)} className="bg-white">
                <MessageSquare className="mr-1 h-3 w-3" /> Send Text
              </Button>
              <Button size="sm" variant="outline" onClick={() => setCallOpen(true)} className="bg-white">
                <PhoneCall className="mr-1 h-3 w-3" /> Start Calling
              </Button>
              {/* Remove from funnel — selected candidates go back to the normal candidates list */}
              <Button size="sm" variant="outline" disabled={removing} onClick={removeSelectedFromFunnel} className="border-red-200 bg-white text-red-600 hover:bg-red-50 hover:text-red-700">
                {removing ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <UserMinus className="mr-1 h-3 w-3" />}
                Remove from funnel
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Filters bar */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3">
          {/* v52 teamMode — Recruiter chips REPLACE the funnel-status + contacted-via
              filters (per request) */}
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

          {/* Funnel status chips — the funnel's own filters (recruiter view only) */}
          {!teamMode && (
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Funnel status</label>
            <div className="flex flex-wrap gap-1.5">
              {FUNNEL_STATUS_FILTERS.map((f) => (
                <button
                  key={f.value}
                  onClick={() => { setFunnelStatus(f.value); setPage(1); }}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    funnelStatus === f.value
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Channel chips — how the candidate was last contacted (recruiter view only;
              the team page swaps these for the Recruiter chips above) */}
          {!teamMode && (
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Contacted via</label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { value: "all", label: "All" },
                { value: "mass_email", label: "Mass email" },
                { value: "mass_sms", label: "Mass SMS" },
                { value: "mass_call", label: "Mass call" },
              ].map((f) => (
                <button
                  key={f.value}
                  onClick={() => { setChannelFilter(f.value); setPage(1); }}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    channelFilter === f.value
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          )}

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search by name, email, specialty..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
              />
            </div>

            {/* Filter dropdown — same layout as Candidates list */}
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
                          {PROFESSIONS.map((p) => (
                            <label key={p} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                              <Checkbox
                                checked={professions.includes(p)}
                                onCheckedChange={(v) => {
                                  setProfessions((prev) => (v === true ? [...prev, p] : prev.filter((x) => x !== p)));
                                  setSpecialties([]);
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
                        <Button variant="outline" disabled={professions.length === 0} className="h-9 w-full justify-between text-xs text-normal disabled:opacity-50 disabled:cursor-not-allowed">
                          <span className="truncate">{specialties.length ? specialties.join(", ") : (professions.length === 0 ? "Select profession first" : "All")}</span>
                          <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-48 p-0">
                        <div className="max-h-56 overflow-y-auto p-1">
                          {specialtyOptions.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-slate-400">Select a profession first</p>
                          ) : specialtyOptions.map((s) => (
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

                {/* States — compact / non-compact */}
                <div className="p-2 pt-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">States</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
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
                              onCheckedChange={(v) => { setStates((prev) => (v === true ? [...prev, s.code] : prev.filter((x) => x !== s.code))); setPage(1); }}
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

                {/* Source */}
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

                {/* Availability chips */}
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
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Page size selector */}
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

      {/* Table */}
      <Card className="border-slate-200/80 overflow-hidden shadow-sm">
        {error ? (
          <div className="p-8 text-center text-sm text-red-600">{error}</div>
        ) : loading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <Filter className="h-6 w-6 text-slate-400" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">No candidates in this funnel view</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {funnelStatus !== "all" || debouncedSearch || activeFilterCount > 0
                ? "Try a different funnel status or adjust your filters"
                : "Candidates you add from the Candidates page land here"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-premium">
            <table className="w-full table-fixed" style={{ minWidth: `${visibleColsWidth}px` }}>
              <colgroup>
                {columns.filter((c) => c.visible !== false).map((c) => (
                  <col key={c.id} style={{ width: `${colWidths[c.id] ?? DEFAULT_COL_WIDTHS[c.id] ?? 150}px` }} />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur supports-[backdrop-filter]:bg-slate-50/80">
                <tr>
                  {isColVisible("checkbox") && (
                    <th className="px-1 py-2.5">
                      <Checkbox
                        checked={data.items.length > 0 && selected.size === data.items.length}
                        onCheckedChange={toggleSelectAll}
                        className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                      />
                    </th>
                  )}
                  {isColVisible("name") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      <SortButton label="Name" field="name" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("name")} />
                      <ResizeHandle id="name" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("assigned_to") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Assigned to
                      <ResizeHandle id="assigned_to" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("profession") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Profession
                      <ResizeHandle id="profession" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("location") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Location
                      <ResizeHandle id="location" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("available_in") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Available in
                      <ResizeHandle id="available_in" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("job_types") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Job types
                      <ResizeHandle id="job_types" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("source") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Source
                      <ResizeHandle id="source" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("added_by") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Added by
                      <ResizeHandle id="added_by" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("last_contacted") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      <SortButton label="Last contacted" field="last_contacted" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("last_contacted")} />
                      <ResizeHandle id="last_contacted" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("last_responded") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      <SortButton label="Last responded" field="last_responded" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("last_responded")} />
                      <ResizeHandle id="last_responded" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("profile") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Profile
                      <ResizeHandle id="profile" resizingCol={resizingCol} onMouseDown={startResize} onDoubleClick={resetColWidth} />
                    </th>
                  )}
                  {isColVisible("expand") && (
                    <th className="w-11 px-2 py-3" aria-label="Expand" />
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((c) => {
                  const isSelected = selected.has(c.id);
                  const isExp = expandedId === c.id;
                  return (
                    <Fragment key={c.id}>
                    <tr
                      className={cn(
                        "group border-b border-slate-100 transition-colors cursor-pointer",
                        PROFESSION_ROW_COLORS[c.profession || ""] || "hover:bg-slate-50/80",
                        isSelected && "bg-emerald-100/40",
                        isExp && "border-b-0",
                      )}
                      onClick={() => toggleRow(c.id)}
                    >
                      {isColVisible("checkbox") && (
                        <td className="relative px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          <span className={cn(
                            "absolute left-0 top-1/2 h-0 w-[3px] -translate-y-1/2 rounded-r bg-emerald-600 transition-all duration-200",
                            isSelected ? "h-10" : "group-hover:h-8",
                          )} />
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelect(c.id)}
                            className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                          />
                        </td>
                      )}
                      {isColVisible("name") && (
                        <td className="px-3 py-2.5">
                          <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-medium text-emerald-700">
                              {c.first_name[0]}{c.last_name[0]}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-[14px] font-semibold text-slate-900 leading-tight truncate">
                                  {c.first_name} {c.last_name}
                                </p>
                                {/* No status badge next to the name — the state lives in the
                                    "Last responded" column pill (Submitted → Submitted page,
                                    Inactive → Placement page). Kept clean per the user. */}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {c.email && (
                                  <button
                                    className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline flex items-center gap-1"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      // Default email app — contact logged (already in the funnel)
                                      startIndividualContact(
                                        { id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, alreadyInFunnel: true },
                                        "email"
                                      );
                                    }}
                                  >
                                    <Mail className="h-3 w-3" /> Email
                                  </button>
                                )}
                                {c.phone && (
                                  <>
                                    <button
                                      className="text-xs font-semibold text-slate-600 hover:text-emerald-700 underline flex items-center gap-1"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        // Default calling app (tel:) + the in-funnel call panel (no timer)
                                        startIndividualContact(
                                          { id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, alreadyInFunnel: true },
                                          "call"
                                        );
                                      }}
                                    >
                                      <Phone className="h-3 w-3" /> Call
                                    </button>
                                    <button
                                      className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 underline flex items-center gap-1"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        // Default messaging app — contact logged (already in the funnel)
                                        startIndividualContact(
                                          { id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, alreadyInFunnel: true },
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
                      )}
                      {/* v52 — TEAM column: owner chip + reassign dropdown */}
                      {isColVisible("assigned_to") && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <AssignedRecruiterCell
                            candidateId={c.id}
                            candidateName={`${c.first_name} ${c.last_name}`}
                            currentId={c.assigned_recruiter_id}
                            currentName={c.assigned_recruiter_name}
                            options={recruiterOptions}
                            onChanged={fetchData}
                          />
                        </td>
                      )}
                      {isColVisible("profession") && (
                        <td className="px-3 py-2.5">
                          <Stack main={c.profession || "—"} sub={c.specialty || ""} />
                        </td>
                      )}
                      {isColVisible("location") && (
                        <td className="px-3 py-2.5">
                          <span className="text-[13px] font-medium text-slate-900">{fullLocation(c.location, c.state)}</span>
                        </td>
                      )}
                      {isColVisible("available_in") && (
                        <td className="px-3 py-2.5">
                          {/* Availability + preferred communication — stacked, same as Candidates list */}
                          <div>
                            <span className="text-[13px] font-semibold text-slate-900 capitalize">
                              {c.availability || "—"}
                            </span>
                            {c.preferred_communication && (
                              <p className="text-[11px] text-slate-500 mt-0.5">via {c.preferred_communication}</p>
                            )}
                          </div>
                        </td>
                      )}
                      {isColVisible("job_types") && (
                        <td className="px-3 py-2.5">
                          {c.job_types ? (
                            <div className="flex flex-wrap gap-1">
                              {c.job_types.split(",").map((jt) => (
                                <Badge key={jt} variant="outline" className="text-[10px] px-1.5 py-0">
                                  {jt.trim()}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[13px] text-slate-400">—</span>
                          )}
                        </td>
                      )}
                      {isColVisible("source") && (
                        <td className="px-3 py-2.5">
                          {c.source ? (
                            <span className="text-[13px] font-medium text-slate-700">{c.source}</span>
                          ) : (
                            <span className="text-[13px] text-slate-400">—</span>
                          )}
                        </td>
                      )}
                      {isColVisible("added_by") && (
                        <td className="px-3 py-2.5">
                          <span className="text-xs text-slate-500">{c.created_by || "—"}</span>
                        </td>
                      )}
                      {isColVisible("last_contacted") && (
                        <td className="px-3 py-2.5">
                          {c.last_contacted_at ? (
                            <div>
                              <span className="text-xs font-medium text-slate-600">
                                {formatDistanceToNow(new Date(c.last_contacted_at), { addSuffix: true })}
                              </span>
                              {c.last_contact_method && (
                                <p className="text-[11px] text-slate-500 capitalize">
                                  via {c.last_contact_method.replace(/_/g, " ")}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Never</span>
                          )}
                        </td>
                      )}
                      {isColVisible("last_responded") && (
                        <td className="px-3 py-2.5">
                          {/* Time — green within 10 days, black after. Below it: the Submitted
                              link for actively-submitted candidates (click → Submitted page) */}
                          <div className="flex flex-col items-start gap-1">
                            {c.last_responded_at ? (
                              <span
                                className={cn(
                                  "text-xs font-medium flex items-center gap-1",
                                  respondedWithinDays(c.last_responded_at, 10) ? "text-emerald-600" : "text-slate-700"
                                )}
                              >
                                {respondedWithinDays(c.last_responded_at, 10) && <CheckCircle2 className="h-3 w-3" />}
                                {formatDistanceToNow(new Date(c.last_responded_at), { addSuffix: true })}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">No response</span>
                            )}
                            {c.funnel_submitted && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate("submitted", { q: `${c.first_name} ${c.last_name}` });
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-200"
                              >
                                <Send className="h-2.5 w-2.5" /> Submitted
                                <ChevronRight className="h-2.5 w-2.5" />
                              </button>
                            )}
                            {/* Inactive — ONE bucket for everyone back in the funnel after
                                being placed / in onboarding: terminated / completed placement
                                AND rejected by client / ghosted / backed out. Shows only
                                "Inactive • Xd left" (no dates, no reason — one Inactive
                                bucket for every ended case).
                                Ended placements click through to the Placement page. */}
                            {c.funnel_inactive && (
                              c.funnel_inactive_job ? (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigate("placement");
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-200"
                                >
                                  <Repeat2 className="h-2.5 w-2.5" /> Inactive
                                  {c.funnel_inactive_days_left != null && (
                                    <span className="font-bold">• {c.funnel_inactive_days_left}d left</span>
                                  )}
                                  <ChevronRight className="h-2.5 w-2.5" />
                                </button>
                              ) : (
                                /* v75 — the user: "reject krne ke baad wo candidate ki profile
                                    rejected funnel me jaye" — client-rejected candidates now show
                                    a RED "Rejected • Xd left" pill (5-day window) instead of the
                                    generic emerald "Inactive" one. Ghosted / backed-out stay Inactive. */
                                /reject/i.test(c.funnel_return_reason || "") ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                                    <Undo2 className="h-2.5 w-2.5" /> Rejected
                                    {c.funnel_inactive_days_left != null && (
                                      <span className="font-bold">• {c.funnel_inactive_days_left}d left</span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    <Undo2 className="h-2.5 w-2.5" /> Inactive
                                    {c.funnel_inactive_days_left != null && (
                                      <span className="font-bold">• {c.funnel_inactive_days_left}d left</span>
                                    )}
                                  </span>
                                )
                              )
                            )}
                          </div>
                        </td>
                      )}
                      {isColVisible("profile") && (
                        <td className="px-3 py-2.5">
                          <div>
                            <span className={cn(
                              "text-[14px] font-bold",
                              (c.profile_completion || 0) >= 80 ? "text-emerald-600" :
                              (c.profile_completion || 0) >= 50 ? "text-amber-600" :
                              "text-red-600"
                            )}>
                              {c.profile_completion || 0}%
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Updated {c.profile_updated_at ? formatDistanceToNow(new Date(c.profile_updated_at), { addSuffix: true }) : "—"}
                            </p>
                          </div>
                        </td>
                      )}
                      {isColVisible("expand") && (
                        <td className="px-2 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => toggleRow(c.id)}
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                            aria-label={isExp ? "Collapse" : "Expand"}
                          >
                            <ChevronDown className={cn("h-4 w-4 transition-transform", isExp && "rotate-180")} />
                          </button>
                        </td>
                      )}
                    </tr>
                    {isExp && (
                      <tr className="border-b border-slate-200">
                        <td colSpan={columns.filter((col) => col.visible !== false).length} className="px-4 pb-3">
                          <CandidateExpandedRow
                            candidate={c}
                            variant="funnel"
                            onUpdated={() => fetchData()}
                          />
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
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm text-slate-700">{page} / {totalPages}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Dialogs — mass email / mass SMS / mass call (bulk bar only) */}
      <EmailDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        recipients={selectedCandidates.map((c) => ({ id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email }))}
        onSent={() => {
          clearSelection();
          fetchData();
        }}
      />

      <CallDialog
        open={callOpen}
        onOpenChange={setCallOpen}
        candidates={selectedCandidates.map((c) => ({
          id: c.id,
          first_name: c.first_name,
          last_name: c.last_name,
          phone: c.phone ?? null,
          email: c.email,
          contact_logs: c.contact_logs,
        }))}
        onComplete={() => {
          clearSelection();
          fetchData();
        }}
      />

      <SmsDialog
        open={smsOpen}
        onOpenChange={setSmsOpen}
        recipients={selectedCandidates.map((c) => ({
          id: c.id,
          first_name: c.first_name,
          last_name: c.last_name,
          phone: c.phone ?? null,
        }))}
        onSent={() => {
          clearSelection();
          fetchData();
        }}
      />

      <ColumnManager
        open={colManagerOpen}
        onOpenChange={setColManagerOpen}
        columns={columns}
        onChange={setColumns}
      />
    </div>
  );
}

/** Column resize handle — same visual as Candidates list. */
function ResizeHandle({
  id,
  resizingCol,
  onMouseDown,
  onDoubleClick,
}: {
  id: string;
  resizingCol: string | null;
  onMouseDown: (e: React.MouseEvent, id: string) => void;
  onDoubleClick: (id: string) => void;
}) {
  return (
    <span
      role="separator" aria-orientation="vertical"
      onMouseDown={(e) => onMouseDown(e, id)}
      onDoubleClick={() => onDoubleClick(id)}
      className={cn(
        "absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none",
        "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full",
        resizingCol === id ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300",
      )}
    />
  );
}

function SortButton({
  label,
  field,
  sortBy,
  sortOrder,
  onClick,
}: {
  label: string;
  field: SortField;
  sortBy: SortField;
  sortOrder: "asc" | "desc";
  onClick: () => void;
}) {
  const isActive = sortBy === field;
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1 hover:text-slate-900 transition-colors",
        isActive && "text-emerald-700"
      )}
    >
      {label}
      {isActive ? (
        sortOrder === "asc" ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 text-slate-300" />
      )}
    </button>
  );
}
