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
  Plus,
  Search,
  Users,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  UserPlus,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { EmailDialog, type EmailRecipient } from "@/components/ats/email-dialog";
import { CallDialog, type CallCandidate } from "@/components/ats/call-dialog";
import { SmsDialog, type SmsRecipient } from "@/components/ats/sms-dialog";
import { ColumnManager, type ColumnConfig } from "@/components/ats/column-manager";
import { CandidateExpandedRow } from "@/components/ats/candidate-expanded-row";
import { startIndividualContact } from "@/lib/contact-timer-store";

// ===== Professions & Specialties (mirror of Jobs list — same grouping) =====
const PROFESSIONS = ["RN", "Allied", "LPN/LVN", "IT", "Non-IT"];

const SPECIALTIES_BY_PROFESSION: Record<string, string[]> = {
  RN: ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"],
  Allied: ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"],
  "LPN/LVN": ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"],
  IT: ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"],
  "Non-IT": ["Medical Coder", "Surgical Tech"],
};

const SOURCE_FILTER_OPTIONS = ["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Direct", "Other"];
const AVAILABILITY_FILTERS = ["Morning", "Afternoon", "Evening"];

const SOURCE_OPTIONS = [
  { value: "Indeed", label: "Indeed" },
  { value: "LinkedIn", label: "LinkedIn" },
  { value: "Job Board", label: "Job Board" },
  { value: "TNS", label: "TNS" },
  { value: "CareerBuilder", label: "CareerBuilder" },
  { value: "Referral", label: "Referral" },
  { value: "Direct", label: "Direct" },
  { value: "Other", label: "Other" },
];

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

// Row background colors per profession — EXACTLY the same map as Jobs list (consistency)
const PROFESSION_ROW_COLORS: Record<string, string> = {
  RN: "bg-emerald-50/60 hover:bg-emerald-50",
  LPN: "bg-blue-50/60 hover:bg-blue-50",
  "LPN/LVN": "bg-blue-50/60 hover:bg-blue-50",
  Allied: "bg-amber-50/60 hover:bg-amber-50",
  IT: "bg-amber-50/60 hover:bg-amber-50",
  "Non-IT": "bg-slate-50/60 hover:bg-slate-50",
};

const AVAILABLE_IN_COLORS: Record<string, string> = {
  immediately: "bg-emerald-100 text-emerald-700 hover:bg-emerald-100",
  "2 weeks": "bg-emerald-100 text-emerald-700 hover:bg-emerald-100",
  "1 month": "bg-amber-100 text-amber-700 hover:bg-amber-100",
  "3 months": "bg-orange-100 text-orange-700 hover:bg-orange-100",
  "6 months": "bg-slate-100 text-slate-700 hover:bg-slate-100",
};

const AVAILABLE_IN_TEXT_COLORS: Record<string, string> = {
  immediately: "text-emerald-700",
  "2 weeks": "text-emerald-700",
  "1 month": "text-amber-700",
  "3 months": "text-orange-700",
  "6 months": "text-slate-700",
};

/** Stack helper — main line + sub line, like Jobs list profession column. */
function Stack({ main, sub }: { main: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[14px] font-semibold text-slate-900 leading-tight">{main}</div>
      {sub != null && <div className="truncate text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

/** Compose city + state into a single location line — same convention as Jobs list. */
function fullLocation(city?: string | null, state?: string | null): string {
  const c = (city || "").trim();
  const s = (state || "").trim().toUpperCase();
  if (c && s && !c.toUpperCase().includes(s)) return `${c}, ${s}`;
  return c || s || "—";
}

/** True when the candidate's last response was within the last N days (10 → green). */
function respondedWithinDays(iso: string, days: number): boolean {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return false;
  return Date.now() - t <= days * 24 * 60 * 60 * 1000;
}

type SortField = "name" | "profile_completion" | "updated_at" | "last_contacted" | "last_responded";

const DEFAULT_COLUMNS: ColumnConfig[] = [
  { id: "checkbox", label: "Select", visible: true, locked: true },
  { id: "name", label: "Name", visible: true, locked: true },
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

/** Default column widths (px) — recruiter can drag-resize; persisted in localStorage (same as Jobs). */
const DEFAULT_COL_WIDTHS: Record<string, number> = {
  checkbox: 40,
  name: 250,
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
const COL_WIDTHS_KEY = "ats_candidates_col_widths_v1";

const PAGE_SIZE_OPTIONS = [10, 20, 50];

export function CandidatesList() {
  const { navigate } = useAppStore();
  const [data, setData] = useState<Paginated<CandidateListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // Jobs-style multi-select filters
  const [professions, setProfessions] = useState<string[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [availabilities, setAvailabilities] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortField>("updated_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Expanded row (like the Jobs list) — click a row to expand the 40/20/40 panels
  const [expandedId, setExpandedId] = useState<string | null>(null);

  function toggleRow(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
  }

  // Column management
  const [columns, setColumns] = useState<ColumnConfig[]>(DEFAULT_COLUMNS);
  const [colManagerOpen, setColManagerOpen] = useState(false);

  // Column widths — recruiter-resizable, persisted (same pattern as Jobs)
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

  // Dialogs
  const [emailOpen, setEmailOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);

  // Load column preferences from localStorage
  useEffect(() => {
    const saved = localStorage.getItem("ats_candidate_columns");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Merge with defaults to handle new columns
        const merged = DEFAULT_COLUMNS.map((dc) => {
          const saved = parsed.find((p: ColumnConfig) => p.id === dc.id);
          return saved ? { ...dc, visible: saved.visible } : dc;
        });
        // Reorder based on saved order
        const ordered = parsed
          .map((p: ColumnConfig) => merged.find((c) => c.id === p.id))
          .filter(Boolean);
        // Add any new columns not in saved
        const newCols = merged.filter((c) => !parsed.find((p: ColumnConfig) => p.id === c.id));
        setColumns([...ordered, ...newCols] as ColumnConfig[]);
      } catch {
        setColumns(DEFAULT_COLUMNS);
      }
    }
  }, []);

  // Save column preferences
  useEffect(() => {
    localStorage.setItem("ats_candidate_columns", JSON.stringify(columns));
  }, [columns]);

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
      const params = new URLSearchParams();
      if (debouncedSearch) params.set("q", debouncedSearch);
      if (professions.length) params.set("profession", professions.join(","));
      if (specialties.length) params.set("specialty", specialties.join(","));
      if (states.length) params.set("state", states.join(","));
      if (sources.length) params.set("source", sources.join(","));
      if (availabilities.length) params.set("availability", availabilities.join(","));
      params.set("sort_by", sortBy);
      params.set("sort_order", sortOrder);
      params.set("page", String(page));
      params.set("page_size", String(pageSize));
      const result = await apiFetch<Paginated<CandidateListItem>>(`/api/v1/candidates?${params}`);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load candidates");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, professions, specialties, states, sources, availabilities, sortBy, sortOrder, page, pageSize]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // A contact session (calling-dialog note / voicemail / funnel add) recorded something — refetch
  useEffect(() => onCommsChanged(() => { fetchData(); }), [fetchData]);

  const totalPages = data ? Math.ceil(data.total / data.page_size) : 1;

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

  // Specialty options — filtered by selected professions (like Jobs list)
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

  // Get selected candidates for bulk actions
  const selectedCandidates = data?.items.filter((c) => selected.has(c.id)) || [];

  // Column visibility helpers
  const isColVisible = (id: string) => columns.find((c) => c.id === id)?.visible !== false;

  // Sum of visible column widths — table never shrinks below this (same as Jobs)
  const visibleColsWidth = columns
    .filter((c) => c.visible !== false)
    .reduce((sum, c) => sum + (colWidths[c.id] ?? DEFAULT_COL_WIDTHS[c.id] ?? 150), 0);

  return (
    <div className="space-y-4">
      {/* Header + Add button — minimal (only Filter Active chips, same as Jobs) */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Candidates</h2>
          {(debouncedSearch || activeFilterCount > 0) ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-600">Filter Active</span>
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
          <Button onClick={() => navigate("candidate-add")} className="h-9 bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-600/25 transition-all hover:bg-emerald-700 hover:shadow-md hover:shadow-emerald-600/30 active:scale-[0.98]">
            <Plus className="mr-1.5 h-4 w-4" /> Add Candidate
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
              <Button size="sm" variant="outline" onClick={() => {
                // Mass email — the email composer opens directly (no pre-dialog)
                setEmailOpen(true);
              }} className="bg-white">
                <Mail className="mr-1 h-3 w-3" /> Send Email
              </Button>
              <Button size="sm" variant="outline" onClick={() => setSmsOpen(true)} className="bg-white">
                <MessageSquare className="mr-1 h-3 w-3" /> Send Text
              </Button>
              <Button size="sm" variant="outline" onClick={() => setCallOpen(true)} className="bg-white">
                <PhoneCall className="mr-1 h-3 w-3" /> Start Calling
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Filters bar */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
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

          {/* Filter dropdown — Jobs-style layout (Source instead of Client) */}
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

              {/* Row 1: Profession | Specialty (specialty filtered by profession, like Jobs) */}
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

              {/* States — compact / non-compact on ONE row (same as Jobs) */}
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

              {/* Source (instead of Jobs' Client) */}
              <div className="p-2 pt-0">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Source</label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="h-9 w-full justify-between text-xs text-normal">
                      <span className="truncate">{sources.length ? sources.join(", ") : "All sources"}</span>
                      <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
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

              {/* Availability chips (like Jobs' Shift chips) */}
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
              <Users className="h-6 w-6 text-slate-400" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">No candidates found</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {debouncedSearch || activeFilterCount > 0
                ? "Try adjusting your filters"
                : "Get started by adding your first candidate"}
            </p>
            {!debouncedSearch && activeFilterCount === 0 && (
              <Button onClick={() => navigate("candidate-add")} className="mt-4 bg-emerald-600 hover:bg-emerald-700">
                <Plus className="mr-1 h-4 w-4" /> Add Candidate
              </Button>
            )}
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
                      <span
                        role="separator" aria-orientation="vertical" aria-label="Resize Name column"
                        onMouseDown={(e) => startResize(e, "name")}
                        onDoubleClick={() => resetColWidth("name")}
                        className={cn(
                          "absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none",
                          "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full",
                          resizingCol === "name" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300",
                        )}
                      />
                    </th>
                  )}
                  {isColVisible("profession") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Profession
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "profession")} onDoubleClick={() => resetColWidth("profession")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "profession" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("location") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Location
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "location")} onDoubleClick={() => resetColWidth("location")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "location" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("available_in") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Available in
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "available_in")} onDoubleClick={() => resetColWidth("available_in")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "available_in" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("job_types") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Job types
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "job_types")} onDoubleClick={() => resetColWidth("job_types")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "job_types" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("source") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Source
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "source")} onDoubleClick={() => resetColWidth("source")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "source" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("added_by") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      Added by
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "added_by")} onDoubleClick={() => resetColWidth("added_by")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "added_by" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("last_contacted") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      <SortButton label="Last contacted" field="last_contacted" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("last_contacted")} />
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "last_contacted")} onDoubleClick={() => resetColWidth("last_contacted")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "last_contacted" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("last_responded") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      <SortButton label="Last responded" field="last_responded" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("last_responded")} />
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "last_responded")} onDoubleClick={() => resetColWidth("last_responded")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "last_responded" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
                    </th>
                  )}
                  {isColVisible("profile") && (
                    <th className="relative px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600 group/th">
                      <SortButton label="Profile" field="profile_completion" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("profile_completion")} />
                      <span role="separator" aria-orientation="vertical" onMouseDown={(e) => startResize(e, "profile")} onDoubleClick={() => resetColWidth("profile")} className={cn("absolute right-0 top-0 h-full w-[7px] cursor-col-resize select-none touch-none", "after:absolute after:right-[2px] after:top-1/2 after:h-[60%] after:w-[3px] after:-translate-y-1/2 after:rounded-full", resizingCol === "profile" ? "after:bg-emerald-500" : "after:bg-transparent group-hover/th:after:bg-slate-300")} />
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
                              <p className="text-[14px] font-semibold text-slate-900 leading-tight truncate">
                                {c.first_name} {c.last_name}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                {c.email && (
                                  <button
                                    className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline flex items-center gap-1"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      // Default email app + DIRECT funnel add ("Added to your funnel" + Undo)
                                      startIndividualContact(
                                        { id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone },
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
                                        // Default calling app (tel:) + the 1-minute funnel timer (calls only)
                                        startIndividualContact(
                                          { id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone },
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
                                        // Default messaging app + DIRECT funnel add ("Added to your funnel" + Undo)
                                        startIndividualContact(
                                          { id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone },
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
                          {/* Availability (recruiter input) + preferred communication — stacked "Morning" / "via call" */}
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
                                  via {c.last_contact_method}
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
                          {/* Time — GREEN when within 10 days, black after */}
                          <div className="flex flex-col items-start gap-0.5">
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
                            variant="candidates"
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
