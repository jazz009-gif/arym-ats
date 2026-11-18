/**
 * v95 — PURE INGESTION APPLY ENGINE
 *
 * The deterministic half of the Universal Job Ingestion Engine:
 *
 *   MAP → VALIDATE → MATCH → CREATE / UPDATE / CLOSE → RESULT
 *
 * Everything here is PURE (no React, no storage, no network): the caller
 * (mock-db today, the production worker tomorrow) supplies the current jobs
 * and receives the mutations + statistics. That keeps the acceptance suite
 * (§25) able to test the EXACT production code path — duplicate test, update
 * test, partial-file test, cross-source adoption, snapshot reconciliation —
 * without a browser.
 *
 * Identity (§14): client + integration + external_job_id. NEVER
 * facility+specialty+shift, never the filename, never a fuzzy match.
 */

import type { CanonicalStatus, FieldMapping, FeedMode } from "./ingestion";

export const TRACKED_FIELDS = [
  "title", "facility", "profession", "specialty", "bill_rate", "guaranteed_hours",
  "shift", "shift_time", "start_date", "end_date", "duration_weeks",
  "location", "state", "openings",
  // v109 — Posted Date + Hot Job are job-list variables now: a changed posted
  // date or hot flag on a re-import is a real update (never a silent ignore)
  "posted_at", "is_hot",
] as const;

/** The slice of the ATS Job the engine needs. The mock Job satisfies this. */
export interface IngestJobLike {
  id: string;
  client: string | null;
  external_job_id?: string | null;
  source_id?: string | null;
  integration_id?: string | null;
  vms_status?: CanonicalStatus | string | null;
  status: string;
  closed_reason?: string | null;
  closed_at?: string | null;
  closed_source?: string | null;
  closed_prev_status?: string | null;
  closed_snapshot_id?: string | null;
  last_seen_at?: string | null;
  source_reference?: string | null;
  updated_at?: string | null;
  [field: string]: unknown;
}

export interface IngestRow {
  external_job_id: string;
  status?: CanonicalStatus | string | null;
  [field: string]: unknown;
}

export interface InvalidRow {
  row: number;                 // 1-based index in the import
  external_job_id: string | null;
  reason: string;
}

export interface ApplyOptions {
  closeMissing: boolean;
  snapshotId?: string;
  closeReason?: string;
  /** filename / email message id / webhook event id — kept for audit (§21) */
  sourceReference?: string | null;
  now?: string;                // injectable clock (tests)
}

export interface IngestHandlers {
  /** create a brand-new job for an external id never seen before */
  create: (row: IngestRow) => IngestJobLike;
  /** persist one mutated job (adoption, update, close, last_seen bump) */
  persist?: (job: IngestJobLike, kind: "adopted" | "updated" | "closed" | "touched") => void;
  /** record a source event */
  event?: (type: string, detail: string, external_job_id?: string | null) => void;
}

export interface ApplyResult {
  added: number;
  updated: number;
  closed: number;
  invalid: number;
  duplicates: number;
  unchanged: number;
  invalid_rows: InvalidRow[];
}

const nowIso = (opts: ApplyOptions) => opts.now || new Date().toISOString();

/**
 * THE apply step shared by EVERY source kind (§15/§16/§17/§18):
 * match by client + integration + external_job_id → create / update / close.
 *
 *  - A source first matches its OWN jobs; if the external ID exists under a
 *    SIBLING source of the same client (morning portal snapshot vs the API
 *    feed), the job is ADOPTED instead of duplicated (§18/§25-19).
 *  - closeMissing is ONLY true for an authoritative FULL SNAPSHOT. Missing
 *    from an incremental feed is NOT a close. The close scope is exactly the
 *    jobs this source fed (created or adopted).
 *  - In-file duplicate external IDs: the first occurrence wins, the rest are
 *    counted as duplicates (§19 "Duplicates").
 *  - One bad row never destroys the import (§22) — invalid rows are counted
 *    with reasons and the valid rows still flow.
 */
export function applyIngestRows(
  existingJobs: IngestJobLike[],
  clientJobs: IngestJobLike[],
  source: { id: string; label: string },
  rows: IngestRow[],
  opts: ApplyOptions,
  h: IngestHandlers,
): ApplyResult {
  const ts = nowIso(opts);
  const byExt = new Map(existingJobs.map((j) => [String(j.external_job_id || "").toUpperCase(), j]));

  // Adoption lookup spans the WHOLE client (the morning portal snapshot's
  // jobs receive the API feed's updates — one VMS job, never duplicated).
  const clientName = existingJobs[0]?.client ?? clientJobs[0]?.client ?? null;
  const adoptable = new Map(
    clientJobs
      .filter((j) => j.client === clientName)
      .map((j) => [String(j.external_job_id || "").toUpperCase(), j]),
  );

  let added = 0, updated = 0, closed = 0, invalid = 0, duplicates = 0, unchanged = 0;
  const invalid_rows: InvalidRow[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const extId = String(row?.external_job_id || "").trim().toUpperCase();
    if (!extId) {
      invalid += 1;
      invalid_rows.push({ row: i + 1, external_job_id: null, reason: "Row has no external job ID — identity cannot be resolved (client + integration + external job id)" });
      continue; // never guess identity
    }
    if (seen.has(extId)) {
      duplicates += 1;
      h.event?.("warning", `Duplicate external job ID ${extId} within the same import — first occurrence wins, this row was skipped.`);
      continue;
    }
    seen.add(extId);

    let job = byExt.get(extId) || adoptable.get(extId);
    let adopted = false;
    if (!job) {
      const created = h.create(row);
      created.last_seen_at = ts;
      created.source_reference = opts.sourceReference ?? created.source_reference ?? null;
      h.persist?.(created, "touched");
      added += 1;
      h.event?.("new", `Job ${extId} added from ${source.label}`, extId);
      continue;
    }
    if (job.integration_id !== source.id) {
      // adoption — one VMS job, now also fed through this source (§18)
      job.integration_id = source.id;
      adopted = true;
    }

    const changes: string[] = [];
    for (const f of TRACKED_FIELDS) {
      // §11 — a payload that simply doesn't CARRY a field never wipes the
      // existing value; only present values (or explicit nulls) diff.
      if (!(f in row)) continue;
      const nv = row[f] ?? null;
      const cv = job[f] ?? null;
      if (String(nv ?? "") !== String(cv ?? "")) {
        job[f] = nv;
        changes.push(f);
      }
    }
    // v108 — a stored job without a lifecycle value reads as "open" (the
    // canonical default): a legacy job created before vms_status existed must
    // NOT churn "status → open" as a fake update on every re-import.
    const currentStatus = ((job.vms_status as CanonicalStatus) || "open") as CanonicalStatus;
    const newStatus = (row.status as CanonicalStatus) || currentStatus;
    if (newStatus !== currentStatus) {
      changes.push(`status → ${newStatus}`);
      // status change via ingestion writes both the canonical lifecycle and
      // the ATS job status so the existing Jobs page keeps working
      job.vms_status = newStatus;
      job.status = newStatus === "open" || newStatus === "reopened" ? "open" : newStatus === "on_hold" ? "on_hold" : "closed";
    }
    // last_seen_at bumps on EVERY sighting — even when nothing changed
    job.last_seen_at = ts;

    if (adopted) {
      h.persist?.(job, "adopted");
      h.event?.("info", `Job ${extId} adopted by "${source.label}" — the same VMS job, never duplicated.`, extId);
    }
    if (changes.length) {
      job.updated_at = ts;
      updated += 1;
      h.persist?.(job, "updated");
      h.event?.("updated", `Job ${extId} updated (${changes.slice(0, 4).join(", ")})`, extId);
    } else {
      unchanged += 1;
      if (!adopted) h.persist?.(job, "touched");
    }
  }

  // FULL-SNAPSHOT reconciliation ONLY (§17). The close scope is exactly the
  // jobs this source fed; history is preserved, never deleted.
  if (opts.closeMissing) {
    for (const job of existingJobs) {
      const extId = String(job.external_job_id || "").toUpperCase();
      if (!extId || seen.has(extId)) continue;
      if (job.status === "closed" && job.closed_reason === (opts.closeReason || "missing_from_snapshot")) continue;
      job.closed_prev_status = (job.vms_status as string) || job.status;
      job.closed_reason = opts.closeReason || "missing_from_snapshot";
      job.closed_at = ts;
      job.closed_source = source.label;
      job.closed_snapshot_id = opts.snapshotId || null;
      job.vms_status = "closed";
      job.status = "closed";
      job.updated_at = ts;
      closed += 1;
      h.persist?.(job, "closed");
      h.event?.("closed", `Job ${extId} closed — missing from authoritative snapshot ${opts.snapshotId || ""} (prev: ${job.closed_prev_status}). History preserved.`, extId);
    }
  }

  return { added, updated, closed, invalid, duplicates, unchanged, invalid_rows };
}

/* ------------------------------------------------------------------ */
/* Import preview (§19) — same matching math, zero mutations            */
/* ------------------------------------------------------------------ */

export interface ImportPreviewRow {
  external_job_id: string;
  action: "new" | "update" | "unchanged" | "duplicate" | "invalid";
  changed_fields: string[];
  title: string | null;
  facility: string | null;
  status: string | null;
}

export interface ImportPreview {
  rows_detected: number;
  valid: number;
  invalid: number;
  invalid_rows: InvalidRow[];
  duplicates_in_file: number;
  new_jobs: number;
  existing_jobs: number;
  to_update: number;
  unchanged: number;
  jobs_to_close: number;          // full snapshot only
  detected_fields: string[];      // union of all columns/fields in the input
  unmapped_fields: string[];      // present in input, not mapped to any target
  preview: ImportPreviewRow[];    // first N rows for the UI table
}

/**
 * Compute the FULL import preview (§19) without touching a single job.
 * Uses the same identity + diff math as applyIngestRows, so what the admin
 * previews is exactly what the commit will do.
 */
export function buildImportPreview(
  existingJobs: IngestJobLike[],
  clientJobs: IngestJobLike[],
  source: { id: string; label: string },
  rows: IngestRow[],
  mapping: FieldMapping | null | undefined,
  opts: { closeMissing?: boolean; now?: string } = {},
): ImportPreview {
  const mappedSources = new Set(Object.keys(mapping || {}));
  const detected = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r || {})) detected.add(k);
  const unmapped = [...detected].filter((k) => !mappedSources.has(k));

  const clientName = existingJobs[0]?.client ?? clientJobs[0]?.client ?? null;
  const byExt = new Map(existingJobs.map((j) => [String(j.external_job_id || "").toUpperCase(), j]));
  const adoptable = new Map(
    clientJobs.filter((j) => j.client === clientName).map((j) => [String(j.external_job_id || "").toUpperCase(), j]),
  );

  const previewRows: ImportPreviewRow[] = [];
  const invalidRows: InvalidRow[] = [];
  const seen = new Set<string>();
  let invalid = 0, dups = 0, fresh = 0, toUpdate = 0, unchanged = 0, valid = 0;

  rows.forEach((row, i) => {
    for (const k of Object.keys(row || {})) detected.add(k);
    const extId = String(row?.external_job_id || "").trim().toUpperCase();
    if (!extId) {
      invalid += 1;
      invalidRows.push({ row: i + 1, external_job_id: null, reason: "Row has no external job ID — identity cannot be resolved (client + integration + external job id)" });
      previewRows.push({ external_job_id: "", action: "invalid", changed_fields: [], title: (row?.title as string) || null, facility: (row?.facility as string) || null, status: null });
      return;
    }
    if (seen.has(extId)) {
      dups += 1;
      previewRows.push({ external_job_id: extId, action: "duplicate", changed_fields: [], title: (row?.title as string) || null, facility: (row?.facility as string) || null, status: (row?.status as string) || null });
      return;
    }
    seen.add(extId);
    valid += 1;
    const job = byExt.get(extId) || adoptable.get(extId);
    if (!job) {
      fresh += 1;
      previewRows.push({ external_job_id: extId, action: "new", changed_fields: [], title: (row?.title as string) || null, facility: (row?.facility as string) || null, status: String(row?.status || "open") });
      return;
    }
    const changed: string[] = [];
    for (const f of TRACKED_FIELDS) {
      if (!(f in row)) continue;
      const nv = row[f] ?? null;
      const cv = job[f] ?? null;
      if (String(nv ?? "") !== String(cv ?? "")) changed.push(f);
    }
    const newStatus = (row.status as CanonicalStatus) || "open";
    if (newStatus !== job.vms_status) changed.push("status");
    if (changed.length) {
      toUpdate += 1;
      previewRows.push({ external_job_id: extId, action: "update", changed_fields: changed.slice(0, 5), title: (row?.title as string) || null, facility: (row?.facility as string) || null, status: String(newStatus) });
    } else {
      unchanged += 1;
      previewRows.push({ external_job_id: extId, action: "unchanged", changed_fields: [], title: (job.title as string) || null, facility: (job.facility as string) || null, status: String(job.vms_status || "open") });
    }
  });

  let toClose = 0;
  if (opts.closeMissing) {
    for (const job of existingJobs) {
      const extId = String(job.external_job_id || "").toUpperCase();
      if (!extId || seen.has(extId)) continue;
      if (job.status === "closed" && job.closed_reason === "missing_from_snapshot") continue;
      toClose += 1;
    }
  }

  return {
    rows_detected: rows.length,
    valid,
    invalid,
    invalid_rows: invalidRows,
    duplicates_in_file: dups,
    existing_jobs: fresh + toUpdate + unchanged,
    new_jobs: fresh,
    to_update: toUpdate,
    unchanged,
    jobs_to_close: toClose,
    detected_fields: [...detected],
    unmapped_fields: unmapped,
    preview: previewRows.slice(0, 12),
  };
}

/* ------------------------------------------------------------------ */
/* Lifecycle events — webhook / email (§5/§7)                           */
/* ------------------------------------------------------------------ */

const EVENT_STATUS_MAP: Partial<Record<string, CanonicalStatus>> = {
  hold: "on_hold", filled: "filled", cancelled: "cancelled", closed: "closed", reopened: "reopened", status_changed: "on_hold",
};

/**
 * Resolve the target job for a lifecycle event (webhook/email): the
 * integration's own jobs first, then ANY job of the same client (the morning
 * snapshot's jobs receive email updates — §18). Returns null when nothing
 * matches; the caller logs a warning and NEVER modifies blindly.
 */
export function findJobForEvent(
  jobs: IngestJobLike[],
  clientName: string,
  sourceId: string,
  extId: string,
): { job: IngestJobLike; adopted: boolean } | null {
  const ext = extId.trim().toUpperCase();
  const own = jobs.find((j) => j.client === clientName && (j.source_id === sourceId || j.integration_id === sourceId) && String(j.external_job_id || "").toUpperCase() === ext);
  if (own) return { job: own, adopted: own.integration_id !== sourceId };
  const any = jobs.find((j) => j.client === clientName && String(j.external_job_id || "").toUpperCase() === ext);
  return any ? { job: any, adopted: true } : null;
}

/**
 * Pure lifecycle mutation: returns the target canonical status for an event
 * (or null when the signal must not touch the job). An already-closed job
 * only moves again on "reopened" — every other signal is recorded but the
 * closed history stays intact.
 */
export function applyLifecycleCore(
  job: Pick<IngestJobLike, "status" | "vms_status">,
  eventType: string,
  explicitStatus?: CanonicalStatus | string | null,
): { mutate: boolean; target: CanonicalStatus } {
  const target = (explicitStatus as CanonicalStatus) || EVENT_STATUS_MAP[eventType] || "open";
  if (eventType === "updated") return { mutate: false, target: (job.vms_status as CanonicalStatus) || "open" };
  if (job.status === "closed" && eventType !== "reopened") return { mutate: false, target };
  return { mutate: true, target };
}

/* ------------------------------------------------------------------ */
/* Email attachments — plan through the SAME pipeline (§7/§18)          */
/* ------------------------------------------------------------------ */

export interface EmailAttachmentInput {
  filename: string;
  file_type: string;                     // xlsx | xls | csv | pdf (from extension)
  headers: string[];
  rows: Record<string, unknown>[];
}

export type AttachmentAction = "import" | "needs_mapping" | "format_changed" | "invalid" | "duplicate";

export interface AttachmentPlan {
  filename: string;
  file_type: string;
  fingerprint: string;
  action: AttachmentAction;
  reason: string;
  mapping: FieldMapping | null;          // mapping to use for import
  suggested_mapping: FieldMapping | null;// when review is required
  missing: string[];
  stats?: { rows_detected: number; valid: number; invalid: number };
}

/**
 * Decide what happens to each attachment of an email BEFORE anything is
 * imported: a saved mapping whose columns still exist → deterministic import;
 * renamed/missing identity columns → format_changed (admin review); a file
 * with no recognizable identity column at all → invalid; an already-processed
 * message → duplicate (handled by the caller via processed_refs).
 * NO AI runs here — suggestions come from the deterministic alias layer only.
 */
export function planEmailAttachments(
  attachments: EmailAttachmentInput[],
  source: { id: string },
  savedMapping: FieldMapping | null | undefined,
  suggest: (headers: string[], sampleRow: Record<string, unknown>) => FieldMapping,
): AttachmentPlan[] {
  return attachments.map((a) => {
    const cols = a.headers?.length ? a.headers : a.rows?.[0] ? Object.keys(a.rows[0]) : [];
    const fp = structureHash(cols);
    // identity candidate = any column whose normalized name matches a known
    // external-job-id alias (deterministic — the same alias layer, inlined)
    const hasIdentityCandidate = cols.some((c) => {
      const n = c.toLowerCase().replace(/[^a-z0-9]+/g, "");
      return /jobid|jobnumber|jobno|positionid|positionnumber|ordernumber|reqnumber|reqid|requisitionid|hwid|mrfid|externaljobid|referenceid/.test(n);
    });
    if (!cols.length || !a.rows?.length) {
      return { filename: a.filename, file_type: a.file_type, fingerprint: fp, action: "invalid", reason: "No rows or no columns detected in the attachment", mapping: null, suggested_mapping: null, missing: [] };
    }
    if (!savedMapping || !Object.keys(savedMapping).length) {
      if (!hasIdentityCandidate) {
        return { filename: a.filename, file_type: a.file_type, fingerprint: fp, action: "invalid", reason: "No recognizable job-ID column — attachment needs review", mapping: null, suggested_mapping: null, missing: [] };
      }
      return { filename: a.filename, file_type: a.file_type, fingerprint: fp, action: "needs_mapping", reason: "First file of this format — mapping review required (one time)", mapping: null, suggested_mapping: suggest(cols, a.rows[0] || {}), missing: [] };
    }
    // saved mapping exists — tolerant compatibility check (§11/§12)
    const normalizedSet = new Set(cols.map((c) => c.toLowerCase().replace(/[^a-z0-9]+/g, "")));
    const missing = Object.keys(savedMapping).filter((k) => !normalizedSet.has(k.toLowerCase().replace(/[^a-z0-9]+/g, "")));
    const idKey = Object.keys(savedMapping).find((k) => savedMapping[k] === "external_job_id") || "";
    if (!idKey || missing.includes(idKey) || missing.length >= 2) {
      return { filename: a.filename, file_type: a.file_type, fingerprint: fp, action: "format_changed", reason: "Source format changed. Review field mapping.", mapping: null, suggested_mapping: suggest(cols, a.rows[0] || {}), missing };
    }
    return { filename: a.filename, file_type: a.file_type, fingerprint: fp, action: "import", reason: "Saved mapping — deterministic import (no AI)", mapping: savedMapping, suggested_mapping: null, missing: [] };
  });
}

/** tiny FNV-1a structure hash (columns only — never the filename) */
function structureHash(cols: string[]): string {
  const s = cols.map((c) => c.toLowerCase().replace(/[^a-z0-9]+/g, "")).sort().join("|");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** file extension → canonical file type for fingerprints/runs. */
export function fileTypeOf(filename: string): string {
  const m = String(filename || "").toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = m ? m[1] : "";
  if (ext === "xlsx" || ext === "xls" || ext === "csv" || ext === "pdf") return ext;
  if (ext === "json") return "json";
  return ext || "unknown";
}

/**
 * Idempotency (§5/§7/§25-18): a source keeps the references it already
 * processed (email message-ids, webhook event-ids). A repeated delivery is
 * skipped as a duplicate — the same email can never import twice.
 */
export function isDuplicateRef(processed: string[] | undefined | null, ref: string | null | undefined): boolean {
  if (!ref) return false;
  return (processed || []).includes(ref);
}

/** Record a processed reference (capped list — oldest dropped). */
export function rememberRef(processed: string[] | undefined | null, ref: string | null | undefined, cap = 300): string[] {
  if (!ref) return processed || [];
  const next = [...(processed || []), ref];
  return next.slice(Math.max(0, next.length - cap));
}
