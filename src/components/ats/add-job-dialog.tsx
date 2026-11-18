"use client";

/**
 * v98 — AddJobDialog — the shared "Add a job" dialog.
 *
 * Step 1 (choose): Upload an Excel sheet OR add one manually — same look as
 * the v49 chooser on the Jobs page.
 * Step 2 (map):    NEW manual column mapping — the uploaded sheet's column
 * TITLES are listed at the top and the admin assigns each one to a job
 * variable (Job title, Facility, Bill Rate, Start date…). Auto-assigned from
 * the alias dictionary, correctable before importing. A mini preview shows
 * the first rows so the mapping can be sanity-checked.
 *
 * Used by the Jobs page AND the Clients page ("Upload jobs" — defaultClient
 * presets the client so every imported row attaches to that client).
 *
 * v109 — FILE / FEED USES THE SAME DIALOG. With the `fileFeed` prop set the
 * SAME chooser → map → preview flow runs the File/Feed source underneath:
 * the structure is fingerprinted (file-plan), a saved mapping pre-fills the
 * dropdowns, the approved mapping is versioned for the NEXT file, and the
 * import goes through the shared pipeline — zero separate UI, zero separate
 * dialog box. The old standalone FileFeedDialog is gone.
 */

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { AlertTriangle, ArrowLeft, Check, FileSpreadsheet, Loader2, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import {
  autoMapHeaders,
  buildImportPreviewJobs,
  EXCEL_FIELD_OPTIONS,
  importJobsFromSheet,
  parseJobWorkbook,
  type ImportPreviewJob,
  type ParsedJobSheet,
} from "@/lib/jobs-excel";
// v104 — the shared suggestion layer (confidence + missing required fields)
import { suggestJobFieldMapping, type MappingSuggestionResult } from "@/lib/job-field-map";
import { apiFetch } from "@/lib/api-client";

const PREVIEW_ROWS = 3;

/* ------------------------------------------------------------------ */
/* File/Feed plan (v109 — the shared dialog's feed mode)                */
/* ------------------------------------------------------------------ */

type FeedPlanAction = "import_saved" | "import_compatible" | "needs_mapping" | "review_required" | "invalid";

export interface FeedPlanResult {
  action: FeedPlanAction;
  reason: string;
  fingerprint: string;
  file_type: string;
  sheet_names: string[];
  headers: string[];
  mapping: Record<string, string> | null;
  mapping_version: number | null;
  suggestion: MappingSuggestionResult | null;
  missing_saved_columns: string[];
}

/** The plan banner's look per action. */
const PLAN_BANNER: Record<FeedPlanAction, { cls: string; icon: React.ElementType }> = {
  import_saved: { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: Check },
  import_compatible: { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: Check },
  needs_mapping: { cls: "border-violet-200 bg-violet-50 text-violet-800", icon: Sparkles },
  review_required: { cls: "border-amber-300 bg-amber-50 text-amber-900", icon: AlertTriangle },
  invalid: { cls: "border-red-200 bg-red-50 text-red-700", icon: AlertTriangle },
};

/* ------------------------------------------------------------------ */
/* Preview — v101: the mapped rows rendered EXACTLY like the Jobs list  */
/* (same column headers, same cell shapes) so "what the sheet becomes"  */
/* is visible before importing. Local copies of the list's tiny cell    */
/* pieces (the Jobs page imports this dialog — no reverse import).      */
/* ------------------------------------------------------------------ */

const PREVIEW_ROW_BG: Record<string, string> = {
  RN: "bg-emerald-50/60",
  "LPN/LVN": "bg-blue-50/60",
  Allied: "bg-amber-50/60",
};

function previewMoney(n: number | null): string {
  if (n == null) return "—";
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

/** Same label logic as the Jobs list's typeLabel — the preview cell shows the
 *  exact string the imported row will show ("Travel,contract"). */
function previewTypeLabel(t: string): string {
  if (t === "travel" || t === "contract") return "Travel";
  if (t === "per_diem") return "Per Diem";
  if (t === "permanent") return "Permanent";
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "—";
}

function previewDate(d?: string | null): string {
  if (!d) return "—";
  try {
    return format(new Date(d), "MMM d, yyyy");
  } catch {
    return d;
  }
}

function PreviewStatusBadge({ value }: { value: string }) {
  const styles: Record<string, { dot: string; cls: string }> = {
    open: { dot: "bg-emerald-500", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
    on_hold: { dot: "bg-amber-500", cls: "bg-amber-50 text-amber-700 border border-amber-200" },
    closed: { dot: "bg-slate-400", cls: "bg-slate-100 text-slate-600 border border-slate-200" },
    filled: { dot: "bg-sky-500", cls: "bg-sky-50 text-sky-700 border border-sky-200" },
  };
  const s = styles[value] || styles.open;
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", s.cls)}>
      <span className={cn("mr-1.5 inline-block h-1.5 w-1.5 rounded-full", s.dot)} />
      {value === "on_hold" ? "Hold" : value.charAt(0).toUpperCase() + value.slice(1)}
    </span>
  );
}

/** One row of the preview table — mirrors jobs-list.tsx cellFor() shapes. */
function PreviewRow({ job }: { job: ImportPreviewJob }) {
  return (
    <tr className={cn("border-b border-slate-100 last:border-0", PREVIEW_ROW_BG[job.profession || ""] || "")}>
      <td className="px-2 py-2">
        <div className="min-w-0">
          <div className="truncate leading-tight">
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] font-bold tracking-tight text-slate-800">
              {String(job.internal_job_id ?? "").padStart(3, "0")}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500">{format(new Date(), "MMM d, yyyy")}</div>
        </div>
      </td>
      <td className="px-2 py-2"><PreviewStatusBadge value={job.status} /></td>
      <td className="px-2 py-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold leading-tight text-slate-900">{job.openings}</div>
          <div className="mt-0.5 truncate text-[10px] text-slate-500">0 submitted</div>
        </div>
      </td>
      <td className="px-2 py-2">
        <div className="min-w-0">
          {/* v109 — the Profession cell mirrors the Jobs list's fallback: no
              Profession on the row → the Job Title shows here */}
          <div className="truncate text-[13px] font-semibold leading-tight text-slate-900">{job.profession || job.title || "—"}</div>
          {job.specialty && <div className="mt-0.5 truncate text-[10px] text-slate-500">{job.specialty}</div>}
        </div>
      </td>
      <td className="max-w-[150px] px-2 py-2 align-top">
        <div className="text-[12px] font-bold leading-snug text-slate-900" title={job.facility}>{job.facility || "—"}</div>
        <div className="mt-0.5 truncate text-[10px] text-slate-500" title={job.location}>{job.location || "—"}</div>
      </td>
      <td className="px-2 py-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold leading-tight text-slate-900">{job.shift_time || "—"}</div>
          {job.guaranteed_hours != null && <div className="mt-0.5 truncate text-[10px] text-slate-500">{job.guaranteed_hours}h/wk</div>}
        </div>
      </td>
      <td className="px-2 py-2 text-right text-[12px] font-bold text-slate-900">{previewMoney(job.weekly_gross)}</td>
      <td className="px-2 py-2 text-[11px] font-medium text-slate-900">{previewTypeLabel("travel,contract")}</td>
      <td className="px-2 py-2 text-[11px] font-medium text-slate-900">{previewDate(job.start_date)}</td>
      <td className="px-2 py-2 text-[11px] text-slate-700">{job.duration || "—"}</td>
      <td className="px-2 py-2 text-right text-[11px] font-medium text-slate-900">{job.bill_rate ? `${previewMoney(job.bill_rate)}/hr` : "—"}</td>
      <td className="px-2 py-2 text-[11px] font-medium text-slate-900">{previewDate(job.end_date)}</td>
      <td className="max-w-[110px] px-2 py-2 text-[11px] font-semibold leading-snug text-slate-900" title={job.client}>
        <span className="block truncate">{job.client || "—"}</span>
      </td>
    </tr>
  );
}

export function AddJobDialog({
  open,
  onOpenChange,
  defaultClient,
  onNavigateCreate,
  onImported,
  fileFeed,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** set → imported rows without a client get this one (Clients page upload) */
  defaultClient?: string;
  onNavigateCreate: () => void;
  onImported?: () => void;
  /** v109 — FILE / FEED mode: the SAME dialog box runs the File/Feed source
   *  (structure fingerprint → saved mapping → versioned approval). */
  fileFeed?: { client: string; clientLabel: string };
}) {
  const isFeed = !!fileFeed;
  // the client EVERY row attaches to — the one this dialog was opened for
  const contextClient = fileFeed?.client || defaultClient;

  const [step, setStep] = useState<"choose" | "map">("choose");
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<ParsedJobSheet[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  // v109 — File/Feed mode: the structure plan (saved mapping / review) +
  // per-column confidence + the saved mapping version once approved
  const [plan, setPlan] = useState<FeedPlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [confidence, setConfidence] = useState<Record<number, string>>({});
  const [savedVersion, setSavedVersion] = useState<number | null>(null);

  // Re-open → always start at the chooser
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setStep("choose");
      setSheets([]);
      setMapping({});
      setFileName("");
      setPlan(null);
      setConfidence({});
      setSavedVersion(null);
    }
  }

  const sheet = sheets[activeSheet];
  const mappedCount = Object.values(mapping).filter(Boolean).length;

  /** v109 — feed mode: fingerprint the structure BEFORE showing the mapping
   *  (saved mapping pre-fills the dropdowns; a real format change asks for
   *  review instead of guessing). Same endpoint the pipeline uses. */
  async function runFeedPlan(sh: ParsedJobSheet, fname: string, allSheets: string[]) {
    setPlanning(true);
    try {
      const p = await apiFetch<FeedPlanResult>("/api/v1/admin/clients/sources/file-plan", {
        method: "POST",
        body: JSON.stringify({
          client: fileFeed!.client,
          source: "file_feed",
          filename: fname,
          file_type: (fname.toLowerCase().split(".").pop() || "xlsx").slice(0, 5),
          sheet_names: allSheets,
          headers: sh.headers,
          rows: sh.rows.slice(0, 25),
        }),
      });
      setPlan(p);
      if (p.mapping) {
        // saved / compatible mapping — prefill by normalized header names
        const byIdx: Record<number, string> = {};
        const conf: Record<number, string> = {};
        p.headers.forEach((h, i) => {
          const hit = Object.entries(p.mapping!).find(
            ([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, "") === h.toLowerCase().replace(/[^a-z0-9]/g, ""),
          );
          if (hit) { byIdx[i] = hit[1]; conf[i] = "exact"; }
        });
        setMapping(byIdx);
        setConfidence(conf);
      } else if (p.suggestion) {
        setMapping(p.suggestion.mapping);
        setConfidence(p.suggestion.confidence as Record<number, string>);
      } else {
        setMapping(autoMapHeaders(sh.headers));
        setConfidence({});
      }
    } catch (e: any) {
      toast.error(e?.message || "Could not plan the import");
    } finally {
      setPlanning(false);
    }
  }

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setParsing(true);
    try {
      const { sheets: parsed } = await parseJobWorkbook(f);
      if (!parsed.length) {
        toast.error("Could not read any sheet — use .xlsx or .csv");
        return;
      }
      // land on the sheet with the most recognized headers
      let best = 0;
      parsed.forEach((s, i) => { if (s.recognized > parsed[best].recognized) best = i; });
      setSheets(parsed);
      setActiveSheet(best);
      setFileName(f.name);
      setStep("map");
      if (isFeed) {
        setMapping({});
        setConfidence({});
        setPlan(null);
        setSavedVersion(null);
        await runFeedPlan(parsed[best], f.name, parsed.map((s) => s.name));
      } else {
        setMapping(autoMapHeaders(parsed[best].headers));
      }
    } catch {
      toast.error("Could not read the file — use .xlsx or .csv");
    } finally {
      setParsing(false);
    }
  }

  /** Assign a column to a field — a field can only sit on ONE column. */
  function setColField(col: number, field: string) {
    setMapping((prev) => {
      const next: Record<number, string> = { ...prev };
      if (field) {
        for (const [k, v] of Object.entries(next)) {
          if (v === field && Number(k) !== col) delete next[Number(k)];
        }
      }
      if (field) next[col] = field;
      else delete next[col];
      return next;
    });
  }

  function switchSheet(i: number) {
    setActiveSheet(i);
    setSavedVersion(null);
    if (isFeed) {
      setPlan(null);
      setConfidence({});
      if (sheets[i]) void runFeedPlan(sheets[i], fileName, sheets.map((s) => s.name));
    } else {
      setMapping(autoMapHeaders(sheets[i].headers));
    }
  }

  /** header → field map (the pipeline keys on headers). */
  function mappingByHeader(): Record<string, string> {
    const out: Record<string, string> = {};
    if (!sheet) return out;
    Object.entries(mapping).forEach(([idx, field]) => {
      const h = sheet.headers[Number(idx)];
      if (h && field) out[h] = field;
    });
    return out;
  }

  async function runImport() {
    if (!sheet) return;
    if (!mappedCount) {
      toast.error("Map at least one column to a job field");
      return;
    }
    if (isFeed) {
      await runFeedImport();
      return;
    }
    setImporting(true);
    try {
      const { created, failed, skipReasons } = await importJobsFromSheet(sheet, mapping, { defaultClient: contextClient });
      if (created === 0 && failed === 0) {
        toast.error("No data rows found in the sheet");
        return;
      }
      if (failed > 0) {
        const detail = Object.entries(skipReasons)
          .map(([reason, n]) => `${n} × ${reason}`)
          .join(" · ");
        toast.warning(`${created} job${created === 1 ? "" : "s"} imported — ${failed} row${failed === 1 ? "" : "s"} skipped (${detail})`);
      } else {
        toast.success(`${created} job${created === 1 ? "" : "s"} imported successfully`);
      }
      onOpenChange(false);
      onImported?.();
    } catch {
      toast.error("Import failed — check the sheet and try again");
    } finally {
      setImporting(false);
    }
  }

  /** v109 — the File/Feed import INSIDE the same dialog: approve + save the
   *  mapping (first file of the structure) → import through the shared
   *  pipeline. A saved mapping imports with zero re-approval. */
  async function runFeedImport() {
    if (!sheet || !fileFeed) return;
    const hasIdentity = Object.values(mapping).includes("job_id");
    if (!hasIdentity) {
      toast.error("Map one column to Job ID — jobs are matched by client + Job ID");
      return;
    }
    setImporting(true);
    try {
      let version = plan?.mapping_version ?? null;
      // 1) first file of this structure → approve + save the mapping once
      if (!plan?.mapping) {
        const saveRes = await apiFetch<{ version: number }>("/api/v1/admin/clients/sources/file-mapping", {
          method: "POST",
          body: JSON.stringify({
            client: fileFeed.client,
            source: "file_feed",
            filename: fileName,
            file_type: plan?.file_type || (fileName.toLowerCase().split(".").pop() || "xlsx").slice(0, 5),
            sheet_names: sheets.map((s) => s.name),
            headers: sheet.headers,
            mapping: mappingByHeader(),
            source_type: plan?.suggestion?.ai_used ? "ai_suggested" : "manual",
          }),
        });
        version = saveRes.version;
        setSavedVersion(saveRes.version);
      }
      // 2) the File/Feed source itself is attached by the same action
      await apiFetch("/api/v1/admin/clients/feeds", {
        method: "POST",
        body: JSON.stringify({ client: fileFeed.client, feeds: { file_feed: { enabled: true } } }),
      }).catch(() => undefined); // already attached — fine
      // 3) import through the SHARED pipeline (idempotent — same Job IDs
      //    update the same jobs, never duplicate)
      const r = await apiFetch<{ added: number; updated: number; unchanged: number; closed: number; invalid: number; duplicates: number; feed_mode: string; invalid_rows: { row: number; reason: string }[] }>("/api/v1/admin/clients/sources/file-import", {
        method: "POST",
        body: JSON.stringify({
          client: fileFeed.client,
          source: "file_feed",
          filename: fileName,
          sheet_name: sheet.name,
          file_type: plan?.file_type || (fileName.toLowerCase().split(".").pop() || "xlsx").slice(0, 5),
          headers: sheet.headers,
          rows: sheet.rows,
          // the dropdowns ARE the truth for THIS import (a saved mapping only
          // prefills them) — a changed mapping on a saved structure updates
          // this run without silently re-writing the approved version
          mapping: mappingByHeader(),
          feed_mode: "incremental",
          approve_mapping: !plan?.mapping,
        }),
      });
      toast.success(
        `${r.added} new · ${r.updated} updated · ${r.unchanged ?? 0} unchanged${r.invalid ? ` · ${r.invalid} invalid` : ""}` +
        (version ? ` — mapping v${version} saved for next time` : ""),
      );
      onOpenChange(false);
      onImported?.();
    } catch (e: any) {
      toast.error(e?.message || "Import failed");
    } finally {
      setImporting(false);
    }
  }

  // v101 — the first rows AS THEY WILL LAND IN THE JOBS LIST (same transforms
  // as the real import — never stale, recomputes with every mapping change)
  const previewJobs: ImportPreviewJob[] = sheet
    ? buildImportPreviewJobs(sheet, mapping, { defaultClient: contextClient }, PREVIEW_ROWS)
    : [];

  // v104 — suggestion metadata: per-column confidence + unmapped + missing
  const suggestion = sheet ? suggestJobFieldMapping(sheet.headers, sheet.rows) : null;
  const inferredCols = sheet
    ? sheet.headers.map((_, i) => i).filter((i) => (isFeed ? confidence[i] === "inferred" : suggestion?.confidence[i] === "inferred") && mapping[i])
    : [];
  const hasIdentity = Object.values(mapping).includes("job_id");
  const feedBanner = isFeed && plan ? PLAN_BANNER[plan.action] : null;
  const FeedBannerIcon = feedBanner?.icon || Check;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-h-[90vh] overflow-y-auto [&>*]:min-w-0", step === "map" ? "sm:max-w-5xl" : "sm:max-w-md")}>
        {step === "choose" ? (
          <>
            <DialogHeader>
              <DialogTitle>{isFeed ? `File / Feed — ${fileFeed!.clientLabel || fileFeed!.client}` : "Add a job"}</DialogTitle>
              <DialogDescription>
                {isFeed
                  ? "Drop the client's job file (XLSX · CSV) — the same upload dialog as the Excel upload, with the mapping saved for every next file of the same structure."
                  : "Upload an Excel sheet — map the columns once, every row becomes a job — or add one manually."}
              </DialogDescription>
            </DialogHeader>
            {contextClient && (
              <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Jobs will be added for client <b>{contextClient}</b>
              </p>
            )}
            <div className="grid gap-3">
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50",
                  (importing || parsing) && "pointer-events-none opacity-60",
                )}
              >
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={importing || parsing} onChange={pickFile} />
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100">
                  {parsing ? <Loader2 className="h-5 w-5 animate-spin text-teal-700" /> : <FileSpreadsheet className="h-5 w-5 text-teal-700" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-slate-900">
                    {parsing ? "Reading sheet…" : "Upload Excel Sheet"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    .xlsx / .csv — pick the file, then assign its columns to job fields
                  </span>
                </span>
              </label>
              {!isFeed && (
                <button
                  className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/50"
                  onClick={() => { onOpenChange(false); onNavigateCreate(); }}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100">
                    <Plus className="h-5 w-5 text-emerald-700" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-900">Add New Job</span>
                    <span className="block text-xs text-muted-foreground">Fill out the form and add a single job</span>
                  </span>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Map the columns — {fileName}</DialogTitle>
              <DialogDescription>
                The sheet&rsquo;s column titles are listed below — assign each one to the job field it belongs to. Titles are auto-assigned where recognized.
              </DialogDescription>
            </DialogHeader>

            {/* v109 — the File/Feed plan banner (saved mapping / first review /
                format change) — plain words, exactly like the Excel upload */}
            {feedBanner && (
              <p className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] font-semibold", feedBanner.cls)}>
                <FeedBannerIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {planning ? "Checking the structure against saved mappings…" : plan!.reason}
              </p>
            )}
            {isFeed && planning && !feedBanner && (
              <p className="flex items-center gap-2 text-[11px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking the structure against saved mappings…
              </p>
            )}

            {/* sheet tabs — each sheet imports separately */}
            {sheets.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {sheets.map((s, i) => (
                  <button
                    key={s.name}
                    onClick={() => switchSheet(i)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                      i === activeSheet
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}

            {/* mapping table — every sheet column with its assigned variable.
                v104 — uncertain (value-inferred) suggestions are marked so the
                user reviews them; nothing is ever silently guessed. */}
            <div className="max-h-[38vh] space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 scrollbar-premium">
              {sheet?.headers.map((h, i) => {
                const hasData = sheet.rows.some((r) => (r[i] || "").trim());
                const uncertain = mapping[i] && (isFeed ? confidence[i] === "inferred" : suggestion?.confidence[i] === "inferred");
                return (
                  <div key={i} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5", !hasData && "opacity-50")}>
                    <span className="w-8 shrink-0 text-center text-[10px] font-bold text-slate-300" title={`Column ${i + 1}`}>
                      {String.fromCharCode(65 + (i % 26))}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800" title={h || "(no title)"}>
                      {h || <span className="italic text-slate-400">(no title)</span>}
                      {uncertain && (
                        <span className="ml-1.5 inline-block rounded-full border border-amber-200 bg-amber-50 px-1.5 align-middle text-[8px] font-bold uppercase tracking-wide text-amber-700" title="This assignment was inferred from the column's values — double-check it">
                          Uncertain
                        </span>
                      )}
                    </span>
                    <span className="hidden shrink-0 text-xs text-slate-300 sm:inline">→</span>
                    <Select value={mapping[i] || "none"} onValueChange={(v) => setColField(i, v === "none" ? "" : v)}>
                      <SelectTrigger className="h-8 w-[190px] shrink-0 text-xs">
                        <SelectValue placeholder="Ignore" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64">
                        <SelectItem value="none" className="text-slate-400">— Ignore —</SelectItem>
                        {EXCEL_FIELD_OPTIONS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })}
              {sheet && !sheet.headers.length && (
                <p className="px-2 py-4 text-center text-xs text-slate-400">This sheet has no columns.</p>
              )}
            </div>

            {/* v104 — suggestion banner: what was auto-mapped, what is uncertain
                and which expected fields have no column at all */}
            {sheet && suggestion && (
              <p className={cn(
                "rounded-md px-3 py-2 text-[11px]",
                suggestion.missing_required.includes("job_id") && mappedCount > 0
                  ? "bg-amber-50 font-semibold text-amber-800"
                  : "bg-slate-50 text-slate-600",
              )}>
                {suggestion.note}{" "}
                {inferredCols.length > 0 && <span className="font-semibold text-amber-700">{inferredCols.length} marked uncertain.</span>}{" "}
                {suggestion.missing_required.includes("job_id") && (
                  <span>Map the client&apos;s job-number column to <b>Job ID</b> — repeated imports then UPDATE the same jobs instead of creating duplicates.</span>
                )}
              </p>
            )}

            {/* v101 preview — the first rows EXACTLY as they will appear in the
                Jobs list (same columns, same shapes, same weekly-gross math) */}
            {sheet && previewJobs.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <p className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  Preview — first {previewJobs.length} job{previewJobs.length === 1 ? "" : "s"} exactly as they will appear in the Jobs list
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left">
                    <thead className="border-b border-slate-100 text-[9px] font-bold uppercase tracking-wide text-slate-400">
                      <tr>
                        <th className="px-2 py-1.5">Job ID / Posted</th>
                        <th className="px-2 py-1.5">Status</th>
                        <th className="px-2 py-1.5">Openings</th>
                        <th className="px-2 py-1.5">Profession</th>
                        <th className="px-2 py-1.5">Facility</th>
                        <th className="px-2 py-1.5">Shift / Guaranteed Hours</th>
                        <th className="px-2 py-1.5 text-right">Weekly Gross</th>
                        <th className="px-2 py-1.5">Job Type</th>
                        <th className="px-2 py-1.5">Start Date</th>
                        <th className="px-2 py-1.5">Duration</th>
                        <th className="px-2 py-1.5 text-right">Bill Rate</th>
                        <th className="px-2 py-1.5">End Date</th>
                        <th className="px-2 py-1.5">Client</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewJobs.map((j, i) => (
                        <PreviewRow key={`${j.internal_job_id ?? "row"}-${i}`} job={j} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {sheet && mappedCount === 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                No columns assigned yet — use the dropdowns above to tell the ATS what each column means.
              </p>
            )}

            <DialogFooter className="mt-1 flex items-center gap-2 sm:justify-between">
              <Button variant="ghost" size="sm" onClick={() => setStep("choose")} disabled={importing}>
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Another file
              </Button>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {sheet?.rows.length || 0} rows · {mappedCount} mapped
                  {isFeed && savedVersion ? ` · mapping v${savedVersion} saved` : isFeed && plan?.mapping_version ? ` · saved mapping v${plan.mapping_version}` : ""}
                </span>
                <Button
                  onClick={runImport}
                  disabled={importing || planning || !mappedCount || (isFeed && plan?.action === "invalid")}
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  {importing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
                  {isFeed
                    ? plan?.mapping
                      ? `Import with saved mapping${plan.mapping_version ? ` v${plan.mapping_version}` : ""}`
                      : "Approve mapping & import"
                    : "Import jobs"}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
