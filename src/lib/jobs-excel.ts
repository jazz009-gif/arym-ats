"use client";

/**
 * v98 — Shared Excel → Jobs import engine.
 *
 * Extracted from jobs-list.tsx (v94 auto-detect) and extended with a MANUAL
 * column-mapping step: after the file is parsed the caller shows the sheet's
 * column titles and the user assigns each one to a job "variable" (field).
 * Auto-mapping still happens via the wide alias dictionary — the user can
 * correct it before importing.
 *
 * Used by BOTH the Jobs page Add-Job dialog and the Clients page "Upload jobs"
 * dialog (which presets defaultClient so rows attach to that client).
 *
 * v104 — the alias dictionary, field options, payload builder and value
 * helpers now live in ONE shared module (src/lib/job-field-map.ts) used by
 * the whole ingestion pipeline (File/Feed, email attachments, API test
 * imports). This file keeps the browser-side parse + preview + import and
 * routes the actual import through the SHARED pipeline endpoint
 * (/api/v1/jobs/import-sheets) so manual upload, File/Feed, email
 * attachments and API imports all run the SAME validation + upsert path
 * (idempotent: a repeated import UPDATES the jobs instead of duplicating).
 */

import * as XLSX from "xlsx";
import { format } from "date-fns";
import { apiFetch } from "@/lib/api-client";
import { importedWeeklyGrossOf } from "@/lib/mock-db";
// ONE shared mapping layer — no duplicate field dictionaries
import {
  EXCEL_FIELD_OPTIONS,
  FIELD_BY_ALIAS,
  autoMapHeaders,
  jobPayloadFromRow,
  mappedRowOf,
  norm,
} from "@/lib/job-field-map";

// re-exported for every existing importer (public API unchanged)
export { EXCEL_FIELD_OPTIONS, autoMapHeaders, US_STATES } from "@/lib/job-field-map";

/* ------------------------------------------------------------------ */
/* Parse                                                                */
/* ------------------------------------------------------------------ */

export interface ParsedJobSheet {
  name: string;
  /** the header row's titles ("" for unnamed columns) */
  headers: string[];
  /** data rows BELOW the header — Date cells normalized to yyyy-MM-dd */
  rows: string[][];
  /** how many headers the alias dictionary recognized */
  recognized: number;
  /** physical row index the header was found at (0-based) */
  headerIdx: number;
}

/**
 * Read a workbook and extract EVERY sheet's header row + data rows
 * (multi-worksheet support). The header row is DETECTED (first 10 rows, most
 * recognized names wins); when nothing is recognized the FIRST row is used
 * as the header so the user can still map columns manually.
 */
export async function parseJobWorkbook(file: File): Promise<{ sheets: ParsedJobSheet[] }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { cellDates: true });
  const sheets: ParsedJobSheet[] = [];
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rowsArr = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
    if (!rowsArr.length) continue;

    // detect the header row — v94 logic, but never give up (fallback = row 0)
    let headerIdx = 0;
    let bestScore = 0;
    const scanLimit = Math.min(10, rowsArr.length);
    for (let i = 0; i < scanLimit; i++) {
      const cells = (rowsArr[i] as unknown[]) || [];
      const score = cells.reduce<number>((acc, c) => acc + (FIELD_BY_ALIAS[norm(c)] ? 1 : 0), 0);
      if (score > bestScore) { bestScore = score; headerIdx = i; }
    }

    const headerCells = (rowsArr[headerIdx] as unknown[]) || [];
    const headers = headerCells.map((c) => {
      if (c instanceof Date) { try { return format(c, "yyyy-MM-dd"); } catch { return ""; } }
      return String(c ?? "").trim();
    });
    const recognized = headers.filter((h) => FIELD_BY_ALIAS[norm(h)]).length;

    const rows: string[][] = [];
    for (let r = headerIdx + 1; r < rowsArr.length; r++) {
      const cells = (rowsArr[r] as unknown[]) || [];
      const row = cells.map((c) => {
        if (c instanceof Date) { try { return format(c, "yyyy-MM-dd"); } catch { return ""; } }
        return String(c ?? "").trim();
      });
      if (row.some((v) => v)) rows.push(row); // skip fully blank physical rows
    }
    sheets.push({ name: sheetName, headers, rows, recognized, headerIdx });
  }
  return { sheets };
}

/* ------------------------------------------------------------------ */
/* Import — through the SHARED ingestion pipeline                       */
/* ------------------------------------------------------------------ */

export interface ImportOptions {
  /** rows with NO client value get this client (upload from a client row) */
  defaultClient?: string;
}

export interface ImportResult {
  created: number;
  failed: number;
  skipReasons: Record<string, number>;
  /** v104 — full pipeline stats (added/updated/unchanged/duplicates/invalid) */
  added?: number;
  updated?: number;
  unchanged?: number;
  duplicates?: number;
  invalid?: number;
  /** v104 — the saved-mapping version the pipeline used (when saved) */
  mapping_version?: number | null;
  mapping_action?: "import_saved" | "import_compatible" | "needs_mapping" | "review_required" | "invalid" | null;
  invalid_rows?: { row: number; reason: string }[];
}

/**
 * POST EVERY mapped data row of ONE sheet through the shared ingestion
 * pipeline in ONE call. v104 semantics — exactly the user's job-list
 * variables (the sheet's Client ID column becomes the job's Job ID, Client
 * is the name only, the title is composed from Profession + Speciality -
 * Shift - Facility, OT rate / Holidays / On Call / Call Back / Client notes
 * all attach) AND pipeline semantics (identity = client + Job ID; a repeated
 * import UPDATES matching jobs instead of creating duplicates; one bad row
 * never discards the valid ones).
 */
export async function importJobsFromSheet(
  sheet: ParsedJobSheet,
  mapping: Record<number, string>,
  opts: ImportOptions = {},
): Promise<ImportResult> {
  // convert the mapping to header → field (the pipeline keys on headers)
  const byHeader: Record<string, string> = {};
  Object.entries(mapping).forEach(([idx, field]) => {
    const h = sheet.headers[Number(idx)];
    if (h && field) byHeader[h] = field;
  });

  try {
    const r = await apiFetch<ImportResult>("/api/v1/jobs/import-sheets", {
      method: "POST",
      body: JSON.stringify({
        filename: sheet.name || "upload.xlsx",
        sheet_name: sheet.name,
        headers: sheet.headers,
        rows: sheet.rows,
        mapping: byHeader,
        default_client: opts.defaultClient || "",
        source: opts.defaultClient ? "manual_upload" : "manual_upload",
      }),
    });
    return {
      created: r.created ?? 0,
      failed: r.failed ?? 0,
      skipReasons: r.skipReasons || {},
      added: r.added ?? r.created ?? 0,
      updated: r.updated ?? 0,
      unchanged: r.unchanged ?? 0,
      duplicates: r.duplicates ?? 0,
      invalid: r.invalid ?? r.failed ?? 0,
      mapping_version: r.mapping_version ?? null,
      mapping_action: r.mapping_action ?? null,
      invalid_rows: r.invalid_rows || [],
    };
  } catch (e) {
    // the endpoint itself failed — surface as one failed "row" like before
    const reason = e instanceof Error ? e.message : "Import failed";
    return { created: 0, failed: 0, skipReasons: {}, added: 0, updated: 0, invalid: 0, invalid_rows: [{ row: 0, reason }] };
  }
}

/* ------------------------------------------------------------------ */
/* Preview — the first rows AS THEY WILL APPEAR IN THE JOBS LIST        */
/* ------------------------------------------------------------------ */

/** One preview row — the exact shape the Jobs list renders. */
export interface ImportPreviewJob {
  internal_job_id: number | null;
  title: string;
  status: string;
  openings: number;
  profession: string;
  specialty: string;
  facility: string;
  /** "Houston, TX 77002" style line — facility's location, as the list shows */
  location: string;
  shift_time: string;
  guaranteed_hours: number | null;
  weekly_gross: number | null;
  start_date: string;
  end_date: string;
  duration: string;
  bill_rate: number | null;
  client: string;
}

const previewLocationLine = (p: Record<string, unknown>): string => {
  const loc = String(p.location || "").trim();
  const st = String(p.state || "").trim().toUpperCase();
  const zip = String(p.zipcode || "").trim();
  let base: string;
  if (loc && st && !loc.toUpperCase().includes(st)) base = `${loc}, ${st}`;
  else base = loc || st || "";
  if (base && zip) return `${base} ${zip}`;
  return base || zip;
};

/**
 * The first N data rows rendered EXACTLY as they will land in the Jobs list
 * (same transforms as the real import, same weekly-gross math as
 * jobs.create) — powers the mapping preview inside the Excel dialog.
 */
export function buildImportPreviewJobs(
  sheet: ParsedJobSheet,
  mapping: Record<number, string>,
  opts: ImportOptions = {},
  n = 3,
): ImportPreviewJob[] {
  const out: ImportPreviewJob[] = [];
  for (const cells of sheet.rows) {
    if (out.length >= n) break;
    const row = mappedRowOf(cells, mapping);
    if (!row) continue;
    const p = jobPayloadFromRow(row, opts);
    if (!p) continue;
    out.push({
      internal_job_id: (p.internal_job_id as number) ?? null,
      title: String(p.title || ""),
      status: String(p.status || "open"),
      openings: (p.openings as number) || 1,
      profession: String(p.profession || ""),
      specialty: String(p.specialty || ""),
      facility: String(p.facility || ""),
      location: previewLocationLine(p),
      shift_time: String(p.shift_time || ""),
      guaranteed_hours: (p.guaranteed_hours as number) ?? null,
      weekly_gross: importedWeeklyGrossOf(p.state as string | null, (p.bill_rate as number) ?? null, (p.guaranteed_hours as number) ?? null),
      start_date: String(p.start_date || ""),
      end_date: String(p.end_date || ""),
      duration: String(p.duration || ""),
      bill_rate: (p.bill_rate as number) ?? null,
      client: String(p.client || ""),
    });
  }
  return out;
}
