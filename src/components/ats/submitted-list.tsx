"use client";

import { useEffect, useState, useCallback, Fragment, useRef, type ChangeEvent } from "react";
import { apiFetch, getStoredUser, type SubmittedListResponse, type SubmissionListItem } from "@/lib/api-client";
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
  Send,
  Loader2,
  StickyNote,
  Reply,
  Bell,
  FileText,
  Snowflake,
  History,
  AlertCircle,
  FileLock2,
  SlidersHorizontal,
  FolderOpen,
  Briefcase,
  CheckCircle2,
  FileUp,
  Trash2,
  ExternalLink,
  Layers,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { startIndividualContact } from "@/lib/contact-timer-store";
import { AssignedRecruiterCell } from "@/components/ats/assigned-recruiter-cell";
import { PacketStructureRail } from "@/components/ats/packet-structure-rail";

// ===== The Submitted pipeline stages (replaces the old 24h/48h time categories) =====
//   Internally Submitted (1st — recruiter submitted) → Externally Submitted (2nd — at
//   the client) → Interview → Offer → Rejected. v75 — "Client Feedback" is NOT a
//   stage anymore (it's a labelled note); the chip below stays only as a legacy
//   filter for old rows.
const SUBMITTED_STAGE_FILTERS: { value: string; label: string }[] = [
  { value: "all", label: "All" },
  { value: "internally_submitted", label: "Internally submitted" },
  { value: "externally_submitted", label: "Externally submitted" },
  { value: "client_feedback", label: "Client feedback" },
  { value: "interview", label: "Interview" },
  { value: "offer", label: "Offer" },
  { value: "rejected", label: "Rejected" },
];

// v69 — the SAME filter rows the funnel's dropdown has (Source + Availability);
// Client comes from the API (every client the admin added).
const SOURCE_FILTER_OPTIONS = ["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Direct", "Other"];
const AVAILABILITY_FILTERS = ["Morning", "Afternoon", "Evening"];

// v122 — the admin Pipeline's KPI card sub-row → THIS list's stage map (the
// clickable sub-rows drill the embedded list in place; recruiter / manager
// pages never send these keys). The Offers card's fresh / stale sub-rows do
// NOT map here — they ride the additive `offer_age` API param instead.
const EMBED_ROW_CATEGORY: Record<string, string> = { offer: "offer", interview: "interview" };

// ===== Stage meta — badges / chips stay stage-colored (they ARE the stage indicator),
//      but the WHOLE ROW is NOT stage-tinted anymore: rows carry the PROFESSION color
//      (RN green / LPN blue / Allied amber — same map as the Funnel & Candidates lists).
//      Rows are tinted by PROFESSION (RN / Allied), never by stage.
const STAGE_META: Record<string, { label: string; badge: string; chip: string; active: string; dot: string; row: string }> = {
  internally_submitted: {
    label: "Internally Submitted",
    badge: "bg-amber-100 text-amber-800",
    chip: "bg-amber-50 text-amber-700 border-amber-200",
    active: "border-amber-300 bg-amber-100 text-amber-900",
    dot: "bg-amber-500",
    row: "bg-amber-100/70 hover:bg-amber-100",
  },
  externally_submitted: {
    label: "Externally Submitted",
    badge: "bg-blue-100 text-blue-800",
    chip: "bg-blue-50 text-blue-700 border-blue-200",
    active: "border-blue-300 bg-blue-100 text-blue-900",
    dot: "bg-blue-500",
    row: "bg-blue-100/70 hover:bg-blue-100",
  },
  client_feedback: {
    label: "Client Feedback",
    badge: "bg-violet-100 text-violet-800",
    chip: "bg-violet-50 text-violet-700 border-violet-200",
    active: "border-violet-300 bg-violet-100 text-violet-900",
    dot: "bg-violet-500",
    row: "bg-violet-100/70 hover:bg-violet-100",
  },
  interview: {
    label: "Interview",
    badge: "bg-cyan-100 text-cyan-800",
    chip: "bg-cyan-50 text-cyan-700 border-cyan-200",
    active: "border-cyan-300 bg-cyan-100 text-cyan-900",
    dot: "bg-cyan-500",
    row: "bg-cyan-100/70 hover:bg-cyan-100",
  },
  offer: {
    label: "Offer",
    badge: "bg-emerald-100 text-emerald-800",
    chip: "bg-emerald-50 text-emerald-700 border-emerald-200",
    active: "border-emerald-300 bg-emerald-100 text-emerald-900",
    dot: "bg-emerald-500",
    row: "bg-emerald-100/70 hover:bg-emerald-100",
  },
  rejected: {
    label: "Rejected",
    badge: "bg-red-100 text-red-800",
    chip: "bg-red-50 text-red-700 border-red-200",
    active: "border-red-300 bg-red-100 text-red-900",
    dot: "bg-red-500",
    row: "bg-red-100/70 hover:bg-red-100",
  },
};

// Row background colors per profession — SAME map as the funnel / candidates lists.
// Rows are colored by WHO the candidate is (RN / LPN / Allied), never by stage.
const PROFESSION_ROW_COLORS: Record<string, string> = {
  RN: "bg-emerald-50/60 hover:bg-emerald-50",
  LPN: "bg-blue-50/60 hover:bg-blue-50",
  "LPN/LVN": "bg-blue-50/60 hover:bg-blue-50",
  Allied: "bg-amber-50/60 hover:bg-amber-50",
  IT: "bg-amber-50/60 hover:bg-amber-50",
  "Non-IT": "bg-slate-50/60 hover:bg-slate-50",
};

// ===== Status column — SEPARATE from stages. Follow up shows NO timing, just the label =====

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

type SortField = "submitted" | "name" | "last_activity";

/** v72 — the Job cell's location line: "Fulda, MN 56131" (location + facility zip). */
function jobLocLine(s: { job_location?: string | null; candidate_location?: string | null; job_zipcode?: string | null }): string {
  const loc = (s.job_location || s.candidate_location || "").trim();
  const zip = (s.job_zipcode || "").trim();
  if (loc && zip) return `${loc} ${zip}`;
  return loc || zip || "—";
}

/**
 * v51 — teamMode: the manager gets the SAME Submitted page as the recruiter
 * (stage chips, search, filter dropdown, table) scoped to the team, with an
 * "Assigned to {recruiter}" chip on every row.
 * v71 — TWO manager flavors: the dashboard's Submitted card opens the team
 * stage page (back link, NO subtitle, Dashboard highlighted in the top bar),
 * while the top-bar "Submission" item opens submissionPage (title Submissions,
 * subtitle "Every recruiter's submissions, all teams", no back link,
 * Submission highlighted).
 * v72 — BOTH manager pages are titled after the STAGE, never "Team …": the
 * dashboard's card opens "Submitted" (it was "Team Submissions" — the user:
 * "submitted h wo submission nhi h"). The top-bar Submissions page gets the
 * SAME 6-stage pipeline chips as the recruiter ("externally submitted",
 * notes, follow-up — "wahi submission wala page wapis lao") but the Recruiter
 * chip row is REMOVED there ("sab teams ke submissions" — one team, no owner
 * filter); the dashboard's Submitted page keeps the recruiter chips "jese
 * pahle tha". The expanded row spans the FULL table width again (colSpan was
 * 6 against 7/8 columns — the 40/20/40 panel was squeezed next to two empty
 * columns).
 * v77 — FOUR changes (the user):
 *   1. Layout is 40/25/35 (was 40/30/30).
 *   2. The Submissions page's "Assigned to" column becomes "Assigned" with the
 *      recruiter's FIXED name (no reassign dropdown — "jo ki change na ho").
 *   3. A top-right "Coversheet" button opens the per-client coversheet manager
 *      (Aya / Medefis / OSM… each get their own; NOT every client needs one).
 *   4. Follow up / Withdraw are GONE from EVERY page ("baki follow up and
 *      withdraw button hta do"); after the manager's Request changes the
 *      recruiter's own Submitted page shows UPDATE PACKET on that row.
 * v78 — FOUR changes (the user):
 *   1. The junk hint under the Add-notes box is REMOVED ("faltu ka h").
 *   2. Call / SMS / Email / View Profile / View Packet sit on ONE line, smaller
 *      ("ek line me ho sakta h ... size ko kam krde").
 *   3. Update Packet = the recruiter uploads a NEW submittal packet that
 *      OVERWRITES the old one ("naya submittal upload krega ... purane packet
 *      ke upar") — it is NOT a coversheet edit.
 *   4. View Packet shows the packet STRUCTURE rail — cover sheet (only if the
 *      client needs one, filled by us) → highlight → resume → skill checklist
 *      → references → license → certificate → covid card → driving license;
 *      the packet is DIFFERENT per job/client.
 */
/** v120 — ADDITIVE: the admin Pipeline page embeds the stage lists under its
 *  KPI cards. `embed` is UNDEFINED for the recruiter and the manager — every
 *  behavior on this page stays byte-identical for them. When the admin
 *  Pipeline passes it: its toolbar drives the same filters (search / recruiter
 *  / client / Today-Yesterday), the "Back to dashboard" link is dropped (the
 *  Pipeline page provides the context), See Profile opens the candidate
 *  IN PLACE (in-app) instead of a new browser tab, and initialCategory
 *  pre-slices the team list (the Offers card opens it on the Offer stage).
 *  v122 — the Pipeline toolbar owns the WHOLE chrome now: `hideChrome` drops
 *  the page header + filter bar (Filter and Per page moved into the Pipeline
 *  toolbar, beside Today / Yesterday), `pageSize` carries the Per page pick,
 *  the new filters.* arrays carry the Filter dropdown, `stageFilter` carries
 *  the KPI card's clickable sub-row drill (Offer / Interview) and `offerAge`
 *  carries the Offers card's < 24 hrs / > 24 hrs sub-rows — the SAME list
 *  filters in place, no "Back to all …" view. */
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
  /** v122 — the Offers card's offer-age sub-rows (< 24 hrs / > 24 hrs). */
  offerAge?: "fresh" | "stale";
}

export function SubmittedList({ teamMode = false, submissionPage = false, embed }: { teamMode?: boolean; submissionPage?: boolean; embed?: StageListEmbed } = {}) {
  const { navigate, params } = useAppStore();
  const [data, setData] = useState<SubmittedListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Search — prefilled when redirected from the funnel's Submitted link (?q=)
  const [search, setSearch] = useState(() => params?.q || "");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // Stage chip — preselected when opened from the dashboard breakdown
  const [category, setCategory] = useState<string>(() => {
    // v52 teamMode — the dashboard's team page has NO stage filters (recruiter
    // chips replace them). v73 — the top-bar Submissions page drops the chips
    // ENTIRELY, so every manager flavor is ALWAYS the full list (the backend
    // already excludes rejected from the default list).
    // v120 — ADDITIVE: the admin Pipeline's Offers card embeds this list
    // pre-sliced to the Offer stage (initialCategory) — the manager's own
    // pages never pass it and keep "all".
    if (teamMode) {
      const ic = embed?.initialCategory;
      return ic && SUBMITTED_STAGE_FILTERS.some((f) => f.value === ic) ? ic : "all";
    }
    const s = params?.status;
    return s && SUBMITTED_STAGE_FILTERS.some((f) => f.value === s) ? s : "all";
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sortBy, setSortBy] = useState<SortField>("submitted");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  // Expanded row — click a row to open the deal sheet / notes / activities panels
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // v77 — the per-client Coversheet manager dialog (manager, Submissions page)
  const [coverOpen, setCoverOpen] = useState(false);
  // Attribute filters — the same Filter dropdown as the candidates / funnel lists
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

  // Sync chip + search when re-entering with different params from the dashboard / funnel
  // (v73 — the top-bar Submissions page has NO chips, so only the recruiter's page syncs)
  useEffect(() => {
    if (teamMode) return;
    const s = params?.status;
    if (s && SUBMITTED_STAGE_FILTERS.some((f) => f.value === s)) setCategory(s);
  }, [params?.status, teamMode, submissionPage]);
  useEffect(() => {
    if (params?.q != null) setSearch(params.q);
  }, [params?.q]);

  // v51 teamMode — recruiter filter (dashboard card chips deep-link ?recruiter_id=)
  const [recruiterFilter, setRecruiterFilter] = useState<string>(() => params?.recruiter_id || "all");
  const [recruiterOptions, setRecruiterOptions] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (params?.recruiter_id != null) setRecruiterFilter(params.recruiter_id || "all");
  }, [params?.recruiter_id]);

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

  // v122 — ADDITIVE: the KPI card's clickable sub-row (Offer / Interview)
  // drills THIS list in place — no "Back to all …" view, and the drill ignores
  // the day quick filter (the Pipeline suppresses it) so the list shows EVERY
  // matching row — the count on the card and the list can never disagree.
  // Cleared → back to the embed's default category (the Offers card's "offer").
  const embedStage = embed?.stageFilter;
  useEffect(() => {
    if (!embed) return;
    const next = embedStage && EMBED_ROW_CATEGORY[embedStage] ? EMBED_ROW_CATEGORY[embedStage] : embed.initialCategory || "all";
    setCategory(next);
    setPage(1);
  }, [embedStage, embed?.initialCategory]);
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
      // v51 teamMode — the manager sees the TEAM's submissions (or one recruiter's)
      if (teamMode) {
        if (recruiterFilter !== "all") p.set("recruiter_id", recruiterFilter);
        else p.set("team", "1");
      }
      // v120 — ADDITIVE: the admin Pipeline's Today / Yesterday quick filter
      // (the backend keys pre-offer rows on the submitted day and OFFER rows
      // on the day the offer landed — the same "Stage moved → Offer" note).
      if (embed?.filters?.day) p.set("day", embed.filters.day);
      // v122 — ADDITIVE: the Offers card's clickable < 24 hrs / > 24 hrs
      // sub-rows ride the additive `offer_age` param (the backend keys the age
      // on the SAME offerEnteredAt clock the pipeline payload uses).
      if (embed?.offerAge) p.set("offer_age", embed.offerAge);
      const result = await apiFetch<SubmittedListResponse>(`/api/v1/submissions/submitted-list?${p}`);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load submissions");
    } finally {
      setLoading(false);
    }
  }, [category, debouncedSearch, professions, specialties, states, clients, sources, availabilities, sortBy, sortOrder, page, pageSize, teamMode, recruiterFilter, embed?.filters?.day, embed?.offerAge]);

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
      setSortOrder(field === "name" ? "asc" : "desc");
    }
  }

  const categoryLabel = SUBMITTED_STAGE_FILTERS.find((f) => f.value === category)?.label || "All";

  return (
    <div className="space-y-4">
      {/* Back to dashboard — plain text link. v71: shown on the recruiter's
          Submitted page AND the manager's team page (the dashboard's Submitted
          card — "jese pahle tha"); only the top-bar Submissions page drops it.
          v120 — also hidden when the admin Pipeline embeds this page. */}
      {!submissionPage && !embed?.hideBackLink && (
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
      {/* Header — black bold title + count badge (same shape as My Funnel) */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* v72 — the stage page is "Submitted" (never "Team Submissions" — the user:
                "submitted h wo submission nhi h"); the top-bar page stays "Submissions" */}
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">{submissionPage ? "Submissions" : "Submitted"}</h2>
            <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 border border-emerald-200">
              <Send className="mr-1 h-3 w-3" />
              {data ? `${data.total}` : "—"}
            </Badge>
          </div>
          {/* v69/v71 — the subtitle belongs ONLY to the top-bar Submissions page;
              the team page from the dashboard's Submitted card stays "jese pahle tha" */}
          {teamMode && submissionPage && (
            <p className="text-sm text-muted-foreground">Every recruiter&apos;s submissions, all teams</p>
          )}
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

        {/* v77 — Coversheet manager: the manager uploads a coversheet PER CLIENT
            (Aya / Medefis / OSM…). Optional — not every client needs one. */}
        {submissionPage && (
          <div className="flex shrink-0 items-start">
            <Button
              size="sm"
              onClick={() => setCoverOpen(true)}
              className="h-9 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <Layers className="mr-1.5 h-4 w-4" /> Coversheet
            </Button>
          </div>
        )}
      </div>

      {/* Filters + search bar */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3">
          {/* v52 teamMode — Recruiter chips REPLACE the stage filters on the
              dashboard's team page. v72 — the top-bar Submissions page drops the
              recruiter filter ("sab teams ke submissions" — no owner filter there);
              the Assigned-to COLUMN still shows whose submission each row is. */}
          {teamMode && !submissionPage && (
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

          {/* Stage chips — the 6-stage pipeline, recruiter view only.
              v73 — REMOVED from the top-bar Submissions page (the user:
              "submission wala page me pahle toh chips hta kr de") */}
          {!teamMode && (
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Stage</label>
            <div className="flex flex-wrap gap-1.5">
              {SUBMITTED_STAGE_FILTERS.map((f) => {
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

            {/* Filter dropdown — same layout as the Candidates / Funnel lists */}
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

      {/* The list — same table shape as the candidate / funnel lists */}
      <Card className="border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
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
              <Send className="h-6 w-6 text-slate-400" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">No submissions here</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {category !== "all" ? `Nothing in "${categoryLabel}" right now` : "Submit a candidate to a job to see them here"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1020px] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Name" field="name" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("name")} />
                  </th>
                  {/* v52 — TEAM column: owner + reassign. v77 — the top-bar Submissions
                      page renames it "Assigned" and drops the reassign dropdown. */}
                  {teamMode && (
                    <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      {submissionPage ? "Assigned" : "Assigned to"}
                    </th>
                  )}
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Job</th>
                  {/* v69 — Client with its ID stacked in the SAME cell */}
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Client</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">Stage</th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Submitted" field="submitted" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("submitted")} />
                  </th>
                  <th className="px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <SortButton label="Last activity" field="last_activity" sortBy={sortBy} sortOrder={sortOrder} onClick={() => toggleSort("last_activity")} />
                  </th>
                  <th className="w-11 px-2 py-3" aria-label="Expand" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((s) => {
                  const isExp = expandedId === s.id;
                  const stage = STAGE_META[s.category] || { label: s.stage, badge: "bg-slate-100 text-slate-700", row: "hover:bg-slate-50/80" };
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
                        {/* Name — avatar + contact links (same as the candidate list, all blue) */}
                        <td className="px-3 py-2.5">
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

                        {/* v52 — TEAM column: owner chip + reassign dropdown.
                            v77 — Submissions page: STATIC recruiter name only
                            ("assigned ... jo ki change na ho"). */}
                        {teamMode && (
                          <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                            {submissionPage ? (
                              <div className="flex items-center gap-1.5">
                                <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                <span className="truncate text-[13px] font-medium text-slate-800">
                                  {s.assigned_recruiter_name || "—"}
                                </span>
                              </div>
                            ) : (
                              <AssignedRecruiterCell
                                candidateId={s.candidate_id}
                                candidateName={s.candidate_name || "Candidate"}
                                currentId={s.assigned_recruiter_id}
                                currentName={s.assigned_recruiter_name}
                                options={recruiterOptions}
                                onChanged={fetchData}
                              />
                            )}
                          </td>
                        )}

                        {/* Job — internal ID + title, FACILITY name, then location + zip.
                            v72 — the facility name is BACK on its own line (v71 moved the
                            client column to the VMS vendor and the facility vanished) */}
                        <td className="px-3 py-2.5">
                          <div className="min-w-0 max-w-[260px]">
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
                        <td className="px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-slate-900 leading-snug">{s.client || "—"}</div>
                            {s.client_id && (
                              <div className="truncate font-mono text-[10px] text-slate-500 mt-0.5">{s.client_id}</div>
                            )}
                          </div>
                        </td>

                        {/* Stage — the 6-stage pipeline badge, colored by stage */}
                        <td className="px-3 py-2.5">
                          <Badge className={cn("text-[10px] font-medium whitespace-nowrap", stage.badge)} variant="secondary">
                            {stage.label}
                          </Badge>
                        </td>

                        {/* Submitted — when it went out */}
                        <td className="px-3 py-2.5">
                          <div>
                            <span className="text-xs font-medium text-slate-700">
                              {formatDistanceToNow(new Date(s.created_at), { addSuffix: true })}
                            </span>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {format(new Date(s.created_at), "MMM d, yyyy")}
                            </p>
                          </div>
                        </td>

                        {/* Last activity — client responses highlighted "check now" */}
                        <td className="px-3 py-2.5">
                          {s.last_activity_at ? (
                            <div className="flex flex-col items-start gap-0.5">
                              {s.client_responded ? (
                                <Badge className="bg-emerald-100 text-emerald-700 text-[10px] font-semibold">
                                  <Reply className="mr-1 h-3 w-3" /> Client responded — check now
                                </Badge>
                              ) : (
                                <span className="text-xs text-slate-500">
                                  {formatDistanceToNow(new Date(s.last_activity_at), { addSuffix: true })}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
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

                      {/* Expanded — frozen deal sheet (left) + add notes / follow up / withdraw (middle) + submittal activities (right).
                          v72 — colSpan covers EVERY column (was 6 vs 7/8 — the 40/20/40 panel was squeezed beside 2 empty cells) */}
                      {isExp && (
                        <tr className="border-b border-slate-200">
                          <td colSpan={teamMode ? 8 : 7} className="px-4 pb-3">
                            <SubmissionExpandedRow sub={s} submissionPage={submissionPage} onUpdated={() => fetchData()} profileInPlace={!!embed?.profileInPlace} />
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

      {/* v77 — the per-client Coversheet manager dialog */}
      <CoversheetManager open={coverOpen} onOpenChange={setCoverOpen} />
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
 * The expanded submission row — v76 layout is 40/30/30 (the user:
 * "expand krne pr 40/30/30 krde"):
 *   • LEFT (40%)   — the FROZEN deal sheet (snapshot saved at submission time) + the
 *                    audit trail of later edits, with Call / SMS / Email / View Profile
 *                    / View Packet below
 *   • MIDDLE (30%) — Add notes (what the candidate say). Recruiter pages ALSO get
 *                    Follow up (drops the automatic "Any update?" note on the timeline)
 *                    and Withdraw (pull it back — NOTE COMPULSORY); v74 — the top-bar
 *                    Submissions page drops BOTH (the stage actions below replace them).
 *   • RIGHT (30%)  — the submittal notes activity feed (scrollable, newest first)
 * v74 — EVERY action button is GREEN (the user: "sab button ka color green rakh")
 *   and the "Manager actions" heading is GONE (the user: "hum already manager me h").
 * v75 — the workflow the user described ("samjha"):
 *   Request changes / Rejected / Reject offer are NOTE-COMPULSORY; the note lands on
 *   the timeline labelled (change_request → "Requested change in submittal packet").
 *   Client feedback is NOT A STAGE — it's a labelled note (client_feedback →
 *   "Client feedback"). Interview stage rows get Offer / Rejected; Offer rows get
 *   Accept offer (→ PLACED + future start → ONBOARDING page) / Reject offer. Rejected
 *   always removes the row AND returns the candidate to the funnel's Rejected bucket
 *   for the 5-day window (mock-db REJECTED_FUNNEL_DAYS).
 * v76 — THREE changes (the user):
 *   1. NO separate dialog — note-compulsory actions read the note from the Add-notes
 *      box above ("alag dialog box nhi chahaiye jo upar add note h usme hi note
 *      dalrke banda kr sake"); empty box → error toast, nothing happens.
 *   2. OFFER rows show Accept offer / Reject offer on the RECRUITER side too
 *      ("jab offer ajaye toh recruiter side me bhi ... accept offer aur reject offer").
 *   3. View Packet opens the candidate's MERGED submittal packet IN-APP — the same
 *      PDF that goes out on external submissions (Travel Candidate Profile + resume
 *      + references + skills checklist), served from /packets.
 * v77 — Follow up / Withdraw are REMOVED from every page; the recruiter's own
 *      Submitted page gets UPDATE PACKET on rows where the manager "Requested
 *      changes" (uploads the fixed merged packet, clears the flag); a
 *      packet_updated note shows "Submittal packet updated" on the timeline;
 *      layout is 40/25/35.
 */
function SubmissionExpandedRow({ sub, submissionPage = false, onUpdated, profileInPlace = false }: { sub: SubmissionListItem; submissionPage?: boolean; onUpdated: () => void; profileInPlace?: boolean }) {
  const { navigate } = useAppStore();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // v76 — the View Packet in-app PDF viewer (the merged submittal packet)
  const [packetOpen, setPacketOpen] = useState(false);
  // v82 — Follow up / Withdraw are RECRUITER-side ("manager side pr withdraw
  // aur follow up q dikhra h — recruiter side bola tha"). The gate is the
  // logged-in ROLE, not the page: the funnel's Submitted list renders the same
  // rows for managers (submissionPage=false) and the manager must never see
  // these two buttons there either.
  const isRecruiter = getStoredUser()?.role !== "manager";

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

  /** Add notes — what the candidate said, logged on the submission timeline. */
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
    if (ok) { setNote(""); }
  }

  // v82 — Follow up / Withdraw are BACK — RECRUITER SIDE ONLY (the user:
  // "manager side pr withdraw aur follow up q dikhra h — recruiter side bola
  // tha"). The manager's Submissions page NEVER shows them; the recruiter's
  // own Submitted page gets both on every row, exactly like before v74.
  /** Follow up — automatically logs "Any update?" on the submittal activities. */
  async function followUp() {
    await run(
      `/api/v1/submissions/${sub.id}/followup`,
      "Followed up"
    );
  }

  /** Withdraw — pull the submission back from the client. NOTES ARE COMPULSORY:
   *  the Add-notes box is the withdrawal reason — empty note → error toast. */
  async function withdraw() {
    if (!note.trim()) {
      toast.error("Need note to withdraw");
      return;
    }
    const ok = await run(
      `/api/v1/submissions/${sub.id}/withdraw`,
      "Submission withdrawn",
      { note: note.trim() }
    );
    if (ok) setNote("");
  }

  /** v73 — Manager stage action (Submissions page only): PATCH the stage; any
   *  typed note travels along as a timeline note first. Rejected additionally
   *  drops the row out of the list on the refetch. */
  async function moveStage(rawStage: string, successMsg: string) {
    setSaving(true);
    try {
      if (note.trim()) {
        await apiFetch(`/api/v1/submissions/${sub.id}/notes`, {
          method: "POST",
          body: JSON.stringify({ note: note.trim() }),
        });
      }
      await apiFetch(`/api/v1/submissions/${sub.id}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ stage: rawStage }),
      });
      toast.success(successMsg);
      setNote("");
      onUpdated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update stage");
    } finally {
      setSaving(false);
    }
  }

  // ===== v76 — note-compulsory actions WITHOUT a popup =====
  // The user: "alag dialog box nhi chahaiye jo upar add note h usme hi note
  // dalrke banda kr sake" — the note typed in the Add-notes box above IS the
  // action's note. Empty box → error toast and the action does nothing.
  function noteOrWarn(): string | null {
    const text = note.trim();
    if (!text) {
      toast.error("Note is compulsory — type it in the Add notes box above");
      return null;
    }
    return text;
  }

  /** Request changes — the note lands on the timeline labelled "Requested change
   *  in submittal packet". No stage move: the recruiter fixes the packet and the
   *  manager can still approve externally or reject afterwards. */
  async function requestChanges() {
    const text = noteOrWarn();
    if (!text) return;
    const ok = await run(
      `/api/v1/submissions/${sub.id}/notes`,
      "Change request sent to the recruiter",
      { note: text, note_type: "change_request" }
    );
    if (ok) setNote("");
  }

  /** Client feedback — NOT a stage, just a labelled note on the timeline. */
  async function addClientFeedback() {
    const text = noteOrWarn();
    if (!text) return;
    const ok = await run(
      `/api/v1/submissions/${sub.id}/notes`,
      "Client feedback added to the timeline",
      { note: text, note_type: "client_feedback" }
    );
    if (ok) setNote("");
  }

  /** Rejected — note compulsory. The note lands on the timeline first, then the
   *  stage flips to REJECTED: the row leaves the list and the candidate returns
   *  to the funnel's Rejected bucket (10 days submitted status already served,
   *  5-day funnel window — mock-db REJECTED_FUNNEL_DAYS). */
  async function rejectCandidate() {
    const text = noteOrWarn();
    if (!text) return;
    setSaving(true);
    try {
      await apiFetch(`/api/v1/submissions/${sub.id}/notes`, {
        method: "POST",
        body: JSON.stringify({ note: text, note_type: "rejection" }),
      });
      await apiFetch(`/api/v1/submissions/${sub.id}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ stage: "REJECTED" }),
      });
      toast.success("Rejected — candidate moved to the funnel");
      setNote("");
      onUpdated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  /** Reject offer (OFFER stage) — the same note-compulsory rejection flow. */
  async function rejectOffer() {
    const text = noteOrWarn();
    if (!text) return;
    setSaving(true);
    try {
      await apiFetch(`/api/v1/submissions/${sub.id}/notes`, {
        method: "POST",
        body: JSON.stringify({ note: text, note_type: "rejection" }),
      });
      await apiFetch(`/api/v1/submissions/${sub.id}/stage`, {
        method: "PATCH",
        body: JSON.stringify({ stage: "REJECTED" }),
      });
      toast.success("Offer rejected — candidate moved to the funnel");
      setNote("");
      onUpdated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  /** v76 — View Packet opens the candidate's MERGED submittal packet in-app
   *  (Travel Candidate Profile + resume + references + skills checklist — the
   *  exact file that goes out with external submissions). Fallback: the
   *  candidate's submittal tab. */
  function viewPacket() {
    if (sub.packet_url) setPacketOpen(true);
    // v120 — the admin Pipeline's embed opens the profile IN PLACE (in-app,
    // submittal tab); the recruiter / manager keep the new-tab behavior.
    else if (profileInPlace) navigate("candidate-detail", { id: sub.candidate_id, tab: "submittal" });
    else window.open(`/candidate/${sub.candidate_id}?tab=submittal`, "_blank", "noopener,noreferrer");
  }

  /** v75 — Accept offer: the OFFER stage's happy path → the submission becomes
   *  PLACED with a future start date → the candidate lands on the ONBOARDING page. */
  async function acceptOffer() {
    setSaving(true);
    try {
      await apiFetch(`/api/v1/submissions/${sub.id}/accept-offer`, { method: "POST" });
      toast.success("Offer accepted — moved to Onboarding");
      onUpdated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to accept offer");
    } finally {
      setSaving(false);
    }
  }

  // v77 — UPDATE PACKET (recruiter): after the manager's "Request changes", the
  // recruiter uploads the FIXED merged submittal packet straight from their own
  // Submitted page ("recruiter side pr update packet kr sake ... submitted me
  // update packet kr sake"). The file becomes the row's packet_url override and
  // the change_requested flag clears (mock-db updatePacket).
  const packetFileRef = useRef<HTMLInputElement>(null);

  async function onPacketFileChange(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const url = URL.createObjectURL(f);
    await run(
      `/api/v1/submissions/${sub.id}/update-packet`,
      "Packet updated — sent for manager re-review",
      { file_name: f.name, url }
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
      {/* ===== 40% — FROZEN deal sheet + contact buttons ===== */}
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
              {/* v154 — orientation hours on the frozen sheet */}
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

        {/* Buttons below the deal sheet — v78: Call / SMS / Email / View Profile /
            View Packet all on ONE LINE, smaller ("ek line me ho sakta h ... size
            ko kam krde") — still all GREEN. View Packet opens the candidate's
            MERGED submittal packet PDF in-app (the file sent to the client). */}
        <div className="mt-2 flex flex-nowrap items-center gap-1 border-t border-slate-100 pt-2">
          <Button
            size="sm"
            className="h-7 whitespace-nowrap bg-emerald-600 px-1.5 text-[11px] font-medium text-white hover:bg-emerald-700"
            onClick={() => startIndividualContact(contactTarget(), "call")}
          >
            <Phone className="mr-0.5 h-3 w-3" /> Call
          </Button>
          <Button
            size="sm"
            className="h-7 whitespace-nowrap bg-emerald-600 px-1.5 text-[11px] font-medium text-white hover:bg-emerald-700"
            onClick={() => startIndividualContact(contactTarget(), "sms")}
          >
            <MessageSquare className="mr-0.5 h-3 w-3" /> SMS
          </Button>
          <Button
            size="sm"
            className="h-7 whitespace-nowrap bg-emerald-600 px-1.5 text-[11px] font-medium text-white hover:bg-emerald-700"
            onClick={() => startIndividualContact(contactTarget(), "email")}
          >
            <Mail className="mr-0.5 h-3 w-3" /> Email
          </Button>
          <Button
            size="sm"
            className="h-7 whitespace-nowrap bg-emerald-600 px-1.5 text-[11px] font-medium text-white hover:bg-emerald-700"
            onClick={() => {
              // v120 — the admin Pipeline's embed opens the profile IN PLACE
              // (in-app); the recruiter / manager keep the new-tab behavior.
              if (profileInPlace) navigate("candidate-detail", { id: sub.candidate_id });
              else window.open(`/candidate/${sub.candidate_id}`, "_blank", "noopener,noreferrer");
            }}
          >
            <User className="mr-0.5 h-3 w-3" /> View Profile
          </Button>
          <Button
            size="sm"
            className="h-7 whitespace-nowrap bg-emerald-600 px-1.5 text-[11px] font-medium text-white hover:bg-emerald-700"
            onClick={viewPacket}
          >
            <FolderOpen className="mr-0.5 h-3 w-3" /> View Packet
          </Button>
        </div>
      </div>

      {/* ===== 25% — Add notes + stage actions (v77 — 40/25/35 layout) ===== */}
      <div className="w-full lg:w-[25%] lg:border-x lg:border-slate-100 lg:px-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Add notes</p>
        <Textarea
          rows={3}
          placeholder="Type what happened."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-1.5 min-h-[70px] text-xs"
        />
        {/* v78 — the junk hint is GONE (the user: "ye hta bhai faltu ka h") —
            the note-compulsory actions still read THIS box's note silently. */}
        {/* v77 — the manager asked for packet changes: a pending note shows here */}
        {submissionPage && sub.change_requested && (
          <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700">
            Change requested — waiting for the recruiter&apos;s updated packet
          </p>
        )}

        <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
          {/* Add notes — the candidate's words onto the submission timeline */}
          <Button
            size="sm"
            disabled={saving}
            onClick={addNotes}
            className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
          >
            {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <StickyNote className="mr-1 h-3 w-3" />}
            Add notes
          </Button>

          {/* v82 — RECRUITER ONLY (role-gated): Follow up + Withdraw are back
              (the user restored them — "wp button toh hone h na bhai").
              Follow up drops the automatic "Any update?" note on the timeline;
              Withdraw pulls the submission back (the Add-notes box above is the
              compulsory withdrawal reason). The MANAGER never sees these.
              v84 — at the OFFER stage these two HIDE (the user: "jab offer ata
              h toh recruiter side me follow up aur withdraw hatkr accept offer
              and reject offer ya add note tha") — the offer row then shows only
              Add notes + Accept offer + Reject offer, exactly like before. */}
          {isRecruiter && sub.category !== "offer" && (
            <>
              <Button
                size="sm"
                disabled={saving}
                onClick={followUp}
                className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
              >
                <Bell className="mr-1 h-3 w-3" /> Follow up
              </Button>
              <Button
                size="sm"
                disabled={saving}
                onClick={withdraw}
                className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
              >
                <Reply className="mr-1 h-3 w-3 rotate-180" /> Withdraw
              </Button>
            </>
          )}

          {/* v77/v78 — UPDATE PACKET (recruiter's own Submitted page): the manager
              hit "Request changes" on this submittal packet — the recruiter
              uploads a NEW packet file which OVERWRITES the old one (the user:
              "naya submittal upload krega aur wo overwrite ho jayega purane
              packet ke upar" — NOT a coversheet edit). Clears the flag + notifies
              the manager. v82 — this is the EXTRA button: it only exists while
              the change request is open. */}
          {!submissionPage && sub.change_requested && (
            <>
              <input
                ref={packetFileRef}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={onPacketFileChange}
              />
              <Button
                size="sm"
                disabled={saving}
                onClick={() => packetFileRef.current?.click()}
                className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
              >
                <FolderOpen className="mr-1 h-3 w-3" /> Update Packet
              </Button>
              {/* v84 — the hint under the button is GONE (the user:
                  "update packet ke neeche wo hint htado faltu h"). */}
            </>
          )}
        </div>

        {/* v75/v76 — stage actions under Add notes (v76: NO popup — the Add-notes
            box above is the compulsory note). Category-driven pipeline (the user:
            "client feedback koi stage nhi h" — it's a labelled note now):
              Internally Submitted → Request changes (note compulsory) /
                Approve externally / Rejected (note compulsory)
              Externally Submitted + legacy Client Feedback rows → Client feedback
                (NOTE, not a stage) / Interview / Rejected (note compulsory)
              Interview → Offer / Rejected (note compulsory)
              Offer → Accept offer (→ Onboarding) / Reject offer (note compulsory)
                — v76: these two show on the RECRUITER side too
            Rejected always removes the row + returns the candidate to the funnel. */}
        {submissionPage && sub.category === "internally_submitted" && (
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
            {/* v82 — Request changes is DISABLED once it has been clicked: it
                stays disabled until the recruiter uploads the updated packet
                (which clears the change_requested flag) — the user: "request
                changes ek baar mardiya jab tk recruiter ki taraf se update nhi
                hota wo button disable krde na". */}
            <Button
              size="sm"
              disabled={saving || Boolean(sub.change_requested)}
              onClick={requestChanges}
              title={sub.change_requested ? "Already requested — the recruiter updates the packet, then you can request changes again" : undefined}
              className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <FileText className="mr-1 h-3 w-3" /> Request changes
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => moveStage("APPROVED", "Approved externally — moved to Externally Submitted")}
              className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <Send className="mr-1 h-3 w-3" /> Approve externally
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={rejectCandidate}
              className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              <AlertCircle className="mr-1 h-3 w-3" /> Rejected
            </Button>
          </div>
        )}
        {submissionPage && (sub.category === "externally_submitted" || sub.category === "client_feedback") && (
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
            <Button
              size="sm"
              disabled={saving}
              onClick={addClientFeedback}
              className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <Reply className="mr-1 h-3 w-3" /> Client feedback
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => moveStage("INTERVIEW", "Moved to Interview")}
              className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <ArrowUpDown className="mr-1 h-3 w-3" /> Interview
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={rejectCandidate}
              className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              <AlertCircle className="mr-1 h-3 w-3" /> Rejected
            </Button>
          </div>
        )}
        {submissionPage && sub.category === "interview" && (
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
            <Button
              size="sm"
              disabled={saving}
              onClick={() => moveStage("OFFER", "Moved to Offer")}
              className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <Briefcase className="mr-1 h-3 w-3" /> Offer
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={rejectCandidate}
              className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              <AlertCircle className="mr-1 h-3 w-3" /> Rejected
            </Button>
          </div>
        )}
        {/* v76 — OFFER rows: Accept offer / Reject offer on the RECRUITER side too
            (the user: "jab offer ajaye toh recruiter side me bhi dashboard me uss
            candidate ko submitted me add notes aur uske neeche accept offer aur
            reject offer dikhe"). */}
        {sub.category === "offer" && (
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
            <Button
              size="sm"
              disabled={saving}
              onClick={acceptOffer}
              className="h-8 w-full bg-emerald-600 font-medium text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="mr-1 h-3 w-3" /> Accept offer
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={rejectOffer}
              className="h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              <AlertCircle className="mr-1 h-3 w-3" /> Reject offer
            </Button>
          </div>
        )}
      </div>

      {/* ===== 35% — Submittal notes activities (v77 — 40/25/35 layout) ===== */}
      <div className="w-full lg:w-[35%]">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Submittal activities</p>
          <Badge variant="outline" className="text-[9px] px-1.5 py-0">
            {notes.length} note{notes.length === 1 ? "" : "s"}
          </Badge>
        </div>
        {/* overflow-y-scroll — the scrollbar track stays visible */}
        <div className="mt-1.5 max-h-52 space-y-1.5 overflow-y-scroll pr-1">
          {visibleNotes.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-muted-foreground">
              No notes yet on this submission.
            </p>
          ) : (
            visibleNotes.map((n) => {
              const isAM = n.user_role === "admin" || n.user_role === "account_manager";
              const isClientWord = /client/i.test(n.note || "");
              return (
                <div key={n.id} className="flex items-start gap-2.5 rounded-lg border border-slate-100 p-2">
                  <div className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                    isClientWord ? "bg-emerald-100" : "bg-slate-100"
                  )}>
                    {isClientWord ? (
                      <Reply className="h-3.5 w-3.5 text-emerald-600" />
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
                      {isClientWord && (
                        <Badge className="px-1.5 py-0 text-[9px] bg-emerald-100 text-emerald-700">Client</Badge>
                      )}
                      <span className="text-[10px] text-slate-400">
                        {format(new Date(n.created_at), "MMM d, yyyy 'at' h:mm a")}
                      </span>
                    </div>
                    {/* v75 — typed notes carry a LABEL on the timeline: the user wants
                        "Requested change in submittal packet" and "Client feedback"
                        visible above whatever note was typed. */}
                    {n.note_type === "change_request" && (
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-amber-600">
                        Requested change in submittal packet
                      </p>
                    )}
                    {n.note_type === "client_feedback" && (
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-violet-600">
                        Client feedback
                      </p>
                    )}
                    {n.note_type === "offer_accepted" && (
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-emerald-600">
                        Offer accepted
                      </p>
                    )}
                    {n.note_type === "packet_updated" && (
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-amber-600">
                        Submittal packet updated
                      </p>
                    )}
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

      {/* v76/v79 — View Packet: the candidate's MERGED submittal packet in-app.
          No description text (the user: "merged file text nahi chahiye") — the
          left rail IS the structure, and it's EDITABLE here: ↑/↓ reorders a
          section, ✕ removes it, "+ chip" adds it back (saved per submission). */}
      <Dialog open={packetOpen} onOpenChange={setPacketOpen}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle className="text-base">Submittal packet — {sub.candidate_name}</DialogTitle>
            <DialogDescription className="sr-only">
              The candidate&apos;s merged submittal packet with its editable section structure.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-4">
            <PacketStructureRail client={sub.client ?? null} submissionId={sub.id} className="w-56 shrink-0" />
            <div className="min-w-0 flex-1">
              {sub.packet_url && (
                <iframe
                  src={`${sub.packet_url}#view=FitH`}
                  title={`Submittal packet — ${sub.candidate_name}`}
                  className="h-[70vh] w-full rounded-md border border-slate-200"
                />
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button size="sm" variant="outline" onClick={() => setPacketOpen(false)}>
              Close
            </Button>
            {sub.packet_url && (
              <Button
                size="sm"
                className="bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
                onClick={() => window.open(sub.packet_url!, "_blank", "noopener,noreferrer")}
              >
                <FolderOpen className="mr-1 h-3 w-3" /> Open in new tab
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** One row of the Coversheet manager (GET /clients/coversheets). */
interface CoversheetItem {
  client: string;
  client_id: string | null;
  file_name: string | null;
  url: string | null;
  uploaded_at: string | null;
  uploaded_by: string | null;
}

/**
 * v77 — CLIENT COVERSHEET MANAGER (the user: "top pr button laga coversheet jaha
 * pr manager coversheet upload krega client ke hisab se — jese aya ke liye alag
 * coversheet, medefis ke laga aur osm ke lag. aur zaroori nhi h ki har ek client
 * me cover sheet chahaiye").
 *
 * One row per VMS client (Aya / HWL / Medefis / OSM / Medical Solutions):
 *   • Upload / Replace — pick the client's coversheet file (kept in the mock for
 *     this session; it rides as page 1 of that client's external packet)
 *   • View — open the uploaded file
 *   • Remove — drop the coversheet (a client WITHOUT one is perfectly fine —
 *     the upload is optional by design)
 */
function CoversheetManager({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [items, setItems] = useState<CoversheetItem[] | null>(null);
  const [busyClient, setBusyClient] = useState<string | null>(null);

  function load() {
    apiFetch<{ items: CoversheetItem[] }>("/api/v1/clients/coversheets")
      .then((r) => setItems(r.items || []))
      .catch(() => setItems([]));
  }

  useEffect(() => {
    if (open) load();
  }, [open]);

  async function upload(client: string, e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusyClient(client);
    try {
      const url = URL.createObjectURL(f);
      // v80 — also carry the file as a data URL: the object URL only lives in
      // THIS JS realm, but the pre-submit packet preview composes from the
      // candidate-profile route (and localStorage-mirrored coversheets make the
      // client's own form reachable from every route/tab/reload).
      const data_url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(f);
      });
      await apiFetch("/api/v1/clients/coversheets", {
        method: "POST",
        body: JSON.stringify({ client, file_name: f.name, url, data_url }),
      });
      toast.success(`Coversheet uploaded for ${client}`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusyClient(null);
    }
  }

  async function remove(client: string) {
    setBusyClient(client);
    try {
      await apiFetch(`/api/v1/clients/coversheets?client=${encodeURIComponent(client)}`, { method: "DELETE" });
      toast.success(`Coversheet removed for ${client}`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setBusyClient(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Layers className="h-4 w-4 text-emerald-600" /> Client coversheets
          </DialogTitle>
          <DialogDescription>
            One coversheet per client — Aya, Medefis and OSM each get their own. Optional: not every client needs a coversheet.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] space-y-1.5 overflow-y-auto pr-1">
          {items === null && (
            <div className="flex items-center justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            </div>
          )}
          {(items || []).map((it) => (
            <div key={it.client} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-2">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-slate-900">{it.client}</p>
                <p className="truncate text-[10px] text-slate-500">
                  {it.file_name
                    ? `${it.file_name} • ${format(new Date(it.uploaded_at!), "MMM d")}${it.uploaded_by ? ` • ${it.uploaded_by}` : ""}`
                    : `ID ${it.client_id || "—"} • No coversheet (optional)`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {it.url && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => window.open(it.url!, "_blank", "noopener,noreferrer")}
                  >
                    <ExternalLink className="mr-1 h-3 w-3" /> View
                  </Button>
                )}
                <label
                  className={cn(
                    "inline-flex h-7 cursor-pointer items-center rounded-md bg-emerald-600 px-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700",
                    busyClient === it.client && "pointer-events-none opacity-60"
                  )}
                >
                  {busyClient === it.client ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <FileUp className="mr-1 h-3 w-3" />}
                  {it.file_name ? "Replace" : "Upload"}
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={(e) => upload(it.client, e)}
                  />
                </label>
                {it.file_name && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs text-red-600 hover:text-red-700"
                    disabled={busyClient === it.client}
                    onClick={() => remove(it.client)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          ))}
          {items !== null && items.length === 0 && (
            <p className="p-3 text-xs text-muted-foreground">No clients in the book yet.</p>
          )}
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
