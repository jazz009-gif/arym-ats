/**
 * v104 — ARYM SANDBOX INGESTION CORE (pure)
 *
 * The sandbox brain that sits BETWEEN the admin/super-admin UIs and the
 * existing pure engine (src/lib/ingestion.ts + src/lib/ingestion-apply.ts).
 * It adds exactly what the engine deliberately does NOT own:
 *
 *   1. VERSIONED FIELD-MAPPING REGISTRY — per org + client + source, keyed by
 *      a STRUCTURAL fingerprint (file type + sheet names + normalized columns;
 *      the filename NEVER participates). First file of a format → review &
 *      approve → saved; later files of the same structure import
 *      deterministically with zero AI; a changed structure → "Mapping Review
 *      Required" — never a silent mis-import.
 *
 *   2. MOCK PROVIDER SCENARIOS — the 7 API simulation outcomes (success, auth
 *      failure, timeout, server error, empty response, invalid JSON, missing
 *      required fields) and the 6 email simulations. Every result is clearly
 *      labeled a SANDBOX SIMULATION — a passed mock test NEVER claims a real
 *      provider was contacted.
 *
 *   3. THE SHARED PIPELINE ADAPTER — one `runIngestPipeline` used by EVERY
 *      source (API, email, File/Feed, manual upload). Identity is
 *      client + source + the client's own Job ID; repeated imports are
 *      idempotent (update, never duplicate); one bad row never discards the
 *      valid ones; full snapshots close, incrementals never do.
 *
 *   4. SANDBOX NOTIFICATIONS — deduped (an unresolved issue is alerted once),
 *      with client/source/time/issue/explanation/action link + resolved state
 *      and a MOCK email-delivery state behind a delivery adapter.
 *
 * PURE: no storage, no React, no network. The caller (mock-db in the
 * sandbox, the production worker tomorrow) supplies the stores. This keeps
 * the acceptance suite able to test the EXACT production code path.
 */

import { formatFingerprint, type ProviderTemplateId, providerTemplate, extractArray, normalizeRow, normalizeStatus, type FieldMapping } from "./ingestion";
import { applyIngestRows, buildImportPreview, type IngestJobLike, type IngestRow, type ApplyResult, type ImportPreview } from "./ingestion-apply";
import { IDENTITY_FIELD, jobPayloadFromRow, mappedRowOf, suggestJobFieldMapping, evaluateSavedMapping, type MappingSuggestionResult, type JobImportOptions } from "./job-field-map";

// re-exports — callers of the sandbox core get the whole mapping toolbox
export { suggestJobFieldMapping, evaluateSavedMapping, jobPayloadFromRow, mappedRowOf } from "./job-field-map";

/* ------------------------------------------------------------------ */
/* 1 — VERSIONED FIELD-MAPPING REGISTRY                                */
/* ------------------------------------------------------------------ */

/** One approved mapping version (audit history is preserved). */
export interface SandboxMappingVersion {
  version: number;
  mapping: Record<string, string>;   // raw header → job field
  confirmed_at: string;
  confirmed_by: string | null;
  source_type: "manual" | "ai_suggested" | "saved_compatible";
  fingerprint: string;
  sample_headers: string[];
  note?: string | null;
}

/** The mapping registry record for one client + source + file structure. */
export interface SandboxMappingRecord {
  key: string;                        // `${orgId}::${clientKey}::${source}::${fingerprint}`
  org_id: string;
  client_key: string;                 // lowercase client name the rows carry
  source: string;                     // manual_upload | file_feed | email_thread | email_inbox | api_pull | webhook
  file_type: string;                  // xlsx | xls | csv | pdf
  sheet_names: string[];
  fingerprint: string;
  mapping: Record<string, string>;
  version: number;
  versions: SandboxMappingVersion[];
  status: "active" | "review_required";
  updated_at: string;
}

/** Build the structural fingerprint — file type + sheet names + normalized
 *  columns. The FILENAME IS NEVER PART OF IT (§10). Client/source keys are
 *  normalized so "Test Client" and "test client" are the SAME structure. */
export function fingerprintOf(fileType: string, sheetNames: string[], headers: string[], clientKey = "-", source = "-"): string {
  return formatFingerprint({
    integration_id: `${String(clientKey).trim().toLowerCase()}::${String(source).trim().toLowerCase()}`,
    file_type: fileType,
    sheet_names: sheetNames,
    columns: headers,
  });
}

export function mappingRecordKey(orgId: string, clientKey: string, source: string, fingerprint: string): string {
  return `${orgId}::${clientKey.trim().toLowerCase()}::${source}::${fingerprint}`;
}

/** Find a saved record for this structure:
 *  1. exact fingerprint hit,
 *  2. tolerant re-match — same source, headers renamed/reordered but ≥ 80%
 *     of the saved columns are still recognizable and the identity column
 *     survived → the SAVED mapping can be re-pointed at the new headers,
 *  3. nothing → first-time mapping review. */
export function findMappingRecord(
  records: SandboxMappingRecord[],
  orgId: string,
  clientKey: string,
  source: string,
  fingerprint: string,
  headers: string[],
): { record: SandboxMappingRecord | null; compatible: SandboxMappingRecord | null } {
  const exact = records.find((r) => r.org_id === orgId && r.client_key === clientKey.trim().toLowerCase() && r.source === source && r.fingerprint === fingerprint && r.status === "active");
  if (exact) return { record: exact, compatible: null };
  // tolerant pass — newest first
  const candidates = records
    .filter((r) => r.org_id === orgId && r.client_key === clientKey.trim().toLowerCase() && r.source === source && r.status === "active")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  for (const rec of candidates) {
    const ev = evaluateSavedMapping(rec.mapping, headers);
    const coverage = Object.keys(rec.mapping).length ? ev.matchedColumns / Object.keys(rec.mapping).length : 0;
    if (ev.identityPresent && coverage >= 0.8) return { record: null, compatible: rec };
  }
  return { record: null, compatible: null };
}

/* ------------------------------------------------------------------ */
/* 2 — FILE IMPORT PLAN (the decision BEFORE anything imports)         */
/* ------------------------------------------------------------------ */

export type FilePlanAction =
  | "import_saved"       // exact fingerprint — saved mapping, deterministic
  | "import_compatible"  // renamed/reordered but confidently matched — re-point the saved mapping
  | "needs_mapping"      // first time this structure is seen — review & approve
  | "review_required"    // structure changed beyond confident matching — Mapping Review Required
  | "invalid";           // empty / unparseable / no identity column at all

export interface FilePlan {
  action: FilePlanAction;
  reason: string;
  fingerprint: string;
  file_type: string;
  sheet_names: string[];
  /** mapping to USE for the import (saved / re-pointed) — null when review is needed */
  mapping: Record<string, string> | null;
  mapping_version: number | null;
  /** the suggestion to show when review is needed */
  suggestion: MappingSuggestionResult | null;
  /** columns of the saved mapping missing from this file (format change) */
  missing_saved_columns: string[];
  /** normalized columns of the file */
  headers: string[];
}

export interface FilePlanInput {
  records: SandboxMappingRecord[];
  orgId: string;
  clientKey: string;
  source: string;
  filename: string;
  file_type: string;
  sheet_names: string[];
  headers: string[];
  /** representative rows (already-normalized string cells) */
  sample_rows: string[][];
  ai_mode?: "auto" | "off" | "mock";
}

/**
 * Decide what happens to a file BEFORE anything is imported (§3/§6):
 *   - empty / no columns → invalid
 *   - no identity column at all → invalid (never guess identity)
 *   - saved fingerprint → import_saved (zero AI)
 *   - renamed/reordered, identity survived, ≥80% coverage →
 *     import_compatible (deterministic re-point)
 *   - otherwise → needs_mapping (first time) or review_required (structure
 *     changed) — both REQUIRE an authorized human approval, both notify.
 */
export function planFileImport(input: FilePlanInput): FilePlan {
  const { records, orgId, clientKey, source, file_type, sheet_names, headers, sample_rows } = input;
  const fp = fingerprintOf(file_type, sheet_names, headers, clientKey, source);
  const base: Omit<FilePlan, "action" | "reason" | "mapping" | "mapping_version" | "suggestion" | "missing_saved_columns"> = {
    fingerprint: fp, file_type, sheet_names, headers,
  };

  if (!headers.length) {
    return { ...base, action: "invalid", reason: "No columns detected — the file has no readable header row.", mapping: null, mapping_version: null, suggestion: null, missing_saved_columns: [] };
  }
  if (!sample_rows.length) {
    return { ...base, action: "invalid", reason: "No data rows detected — the file is empty (or only a header row).", mapping: null, mapping_version: null, suggestion: null, missing_saved_columns: [] };
  }

  const hasIdentity = headers.some((h) => {
    const sug = suggestJobFieldMapping([h], sample_rows.map((r) => [r[headers.indexOf(h)]]).filter((r) => r.length));
    return sug.mapping[0] === IDENTITY_FIELD;
  }) || headers.some((h) => {
    const n = h.toLowerCase().replace(/[^a-z0-9]/g, "");
    return /jobid|jobnumber|jobno|clientid|clientjobid|reqid|requisitionid|orderid|ref$|^ref|externaljobid|positionid/.test(n);
  });
  const everMappedBefore = records.some((r) => r.org_id === orgId && r.client_key === clientKey.trim().toLowerCase() && r.source === source);
  if (!hasIdentity) {
    // a mapped client whose file suddenly loses the Job ID column is exactly
    // a "Mapping Review Required" case — never a silent guess, never a crash
    if (everMappedBefore) {
      return {
        ...base, action: "review_required",
        reason: "No recognizable Job ID column in this file — map the client's job-number column to Job ID before importing (jobs are matched by client + Job ID).",
        mapping: null, mapping_version: null, suggestion: suggestJobFieldMapping(headers, sample_rows, input.ai_mode || "auto"), missing_saved_columns: [],
      };
    }
    return {
      ...base, action: "invalid",
      reason: "No recognizable Job ID column — jobs are matched by client + Job ID, so the file needs one. Map it manually or export the ID from the source.",
      mapping: null, mapping_version: null, suggestion: suggestJobFieldMapping(headers, sample_rows, input.ai_mode || "auto"), missing_saved_columns: [],
    };
  }

  const { record, compatible } = findMappingRecord(records, orgId, clientKey, source, fp, headers);
  if (record) {
    return {
      ...base, action: "import_saved",
      reason: `Saved mapping v${record.version} matches this file structure — deterministic import, no AI needed.`,
      mapping: record.mapping, mapping_version: record.version, suggestion: null, missing_saved_columns: [],
    };
  }
  if (compatible) {
    // re-point the saved mapping onto the new (renamed/reordered) headers
    const remapped = remapSaved(compatible.mapping, headers);
    return {
      ...base, action: "import_compatible",
      reason: `Saved mapping v${compatible.version} recognized on renamed/reordered columns — applying it (a new version is saved on import).`,
      mapping: remapped, mapping_version: compatible.version, suggestion: null, missing_saved_columns: [],
    };
  }

  const suggestion = suggestJobFieldMapping(headers, sample_rows, input.ai_mode || "auto");
  if (everMappedBefore) {
    // the client's format CHANGED beyond confident matching
    const last = candidatesOf(records, orgId, clientKey, source)[0];
    const missingSaved = last ? evaluateSavedMapping(last.mapping, headers).missingSavedColumns : [];
    return {
      ...base, action: "review_required",
      reason: `Source format changed since mapping v${last?.version ?? "?"} — reviewing avoids importing mis-mapped values. Approve the updated mapping to continue.`,
      mapping: null, mapping_version: null, suggestion, missing_saved_columns: missingSaved,
    };
  }
  return {
    ...base, action: "needs_mapping",
    reason: "First file of this format for this client — review the suggested mapping once; later files import automatically.",
    mapping: null, mapping_version: null, suggestion, missing_saved_columns: [],
  };
}

function candidatesOf(records: SandboxMappingRecord[], orgId: string, clientKey: string, source: string): SandboxMappingRecord[] {
  return records
    .filter((r) => r.org_id === orgId && r.client_key === clientKey.trim().toLowerCase() && r.source === source)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/** Re-point a saved mapping onto a file's current headers (normalized-name
 *  matching; never guesses identity from a wrong column). */
export function remapSaved(saved: Record<string, string>, headers: string[]): Record<string, string> {
  const normOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const byNorm = new Map<string, string>();
  headers.forEach((h) => { const n = normOf(h); if (n && !byNorm.has(n)) byNorm.set(n, h); });
  const out: Record<string, string> = {};
  for (const [col, field] of Object.entries(saved)) {
    const hit = byNorm.get(normOf(col));
    if (hit) out[hit] = field;
  }
  return out;
}

/** Sheet rows (string cells) → normalized ingest rows via a mapping. */
export function rowsToIngestRows(
  rows: string[][],
  mapping: Record<number, string>,
  opts: JobImportOptions = {},
): { valid: IngestRow[]; invalid: { row: number; reason: string }[] } {
  const valid: IngestRow[] = [];
  const invalid: { row: number; reason: string }[] = [];
  rows.forEach((cells, i) => {
    const mapped = mappedRowOf(cells, mapping);
    if (!mapped) return; // nothing in the mapped columns — blank row, skipped silently
    const payload = jobPayloadFromRow(mapped, opts);
    // v108 — the EXTERNAL Job ID is the sheet's RAW value ("V108-9001",
    // "REQ-77", "84012"…), never a truncated number. firstNum("V108-9001")
    // would collapse distinct IDs to "108" and merge unrelated jobs — the
    // raw string IS the identity the client gave the job.
    const rawJobId = String(mapped.job_id || "").trim();
    const jobId = payload?.internal_job_id;
    const externalId = rawJobId || (jobId != null ? String(jobId) : "");
    if (!externalId || !payload) {
      invalid.push({ row: i + 1, reason: "No Job ID in the mapped columns — identity cannot be resolved (client + Job ID)" });
      return;
    }
    valid.push({
      external_job_id: externalId,
      title: payload.title as string,
      facility: payload.facility as string | null,
      profession: payload.profession as string | null,
      specialty: payload.specialty as string | null,
      location: payload.location as string | null,
      state: payload.state as string | null,
      city: payload.city as string | null,
      zipcode: payload.zipcode as string | null,
      shift: payload.shift_time as string | null,
      bill_rate: payload.bill_rate as number | null,
      guaranteed_hours: payload.guaranteed_hours as number | null,
      start_date: payload.start_date as string | null,
      end_date: payload.end_date as string | null,
      duration_weeks: payload.duration_weeks as number | null,
      openings: (payload.openings as number) || 1,
      status: (payload.status as string) || "open",
      description: payload.description as string | null,
      // v109 — Posted Date + Hot Job ride the row so the diff engine treats a
      // changed posted date / hot flag as a real update on re-import
      posted_at: (payload.posted_at as string | null) ?? null,
      is_hot: !!payload.is_hot,
      _payload: payload,
    } as IngestRow & { _payload: Record<string, unknown> });
  });
  return { valid, invalid };
}

/* ------------------------------------------------------------------ */
/* 3 — THE SHARED PIPELINE (one path for EVERY source)                 */
/* ------------------------------------------------------------------ */

/** The slice of the ATS Job the pipeline needs (mock Job satisfies it). */
export type SandboxJobLike = IngestJobLike;

export interface PipelineInput {
  client: string;
  sourceLabel: string;
  sourceId: string;
  sourceKind: "api_pull" | "webhook" | "email_thread" | "email_inbox" | "file_feed" | "manual_upload";
  rows: IngestRow[];
  /** authoritative FULL snapshot → jobs missing from it are closed (history
   *  preserved). An incremental import NEVER closes a missing job. */
  closeMissing?: boolean;
  snapshotId?: string;
  /** email message-id / webhook event-id / filename — idempotency + audit */
  sourceRef?: string | null;
  /** refs already processed by this source (duplicate guard) */
  processedRefs?: string[];
  now?: string;
}

export interface PipelineHandlers {
  /** create the ATS job from the mapped payload (mock-db: jobs.create) */
  create: (payload: Record<string, unknown>, extId: string) => SandboxJobLike;
  /** persist one mutated job */
  persist?: (job: SandboxJobLike, kind: "adopted" | "updated" | "closed" | "touched") => void;
  event?: (type: string, detail: string, extId?: string | null) => void;
}

export interface PipelineResult extends ApplyResult {
  duplicate_ref: boolean;
  snapshot_id: string | null;
}

/**
 * THE one ingestion step — validate → match (client + Job ID) → create /
 * update → (snapshot) close. Wraps the proven applyIngestRows engine:
 *   - identity = client + source + the client's own Job ID (never
 *     facility/specialty/shift, never the filename);
 *   - a repeated sourceRef is a no-op (duplicate);
 *   - the same external Job ID from the SAME logical source updates the
 *     existing job instead of duplicating it;
 *   - one invalid row never discards the valid ones;
 *   - closeMissing is ONLY true for an explicitly validated full snapshot.
 */
export function runIngestPipeline(
  existingJobs: SandboxJobLike[],
  clientJobs: SandboxJobLike[],
  input: PipelineInput,
  h: PipelineHandlers,
): PipelineResult {
  const now = input.now || new Date().toISOString();
  // idempotency — the same email/webhook/file can never import twice
  if (input.sourceRef && (input.processedRefs || []).includes(input.sourceRef)) {
    h.event?.("warning", `${input.sourceLabel}: duplicate delivery (${input.sourceRef}) — skipped, already processed.`);
    return { added: 0, updated: 0, closed: 0, invalid: 0, duplicates: 0, unchanged: 0, invalid_rows: [], duplicate_ref: true, snapshot_id: null };
  }

  // adapt ATS jobs to the engine's IngestJobLike identity — WITHOUT cloning:
  // the engine mutates the job objects in place (adopt/update/close), so the
  // caller's store must receive the SAME references or updates are lost.
  const toLike = (j: SandboxJobLike): SandboxJobLike => {
    const ext = String(j.external_job_id ?? "").trim();
    if (!ext) {
      (j as any).external_job_id = String((j as any).internal_job_id ?? "").trim();
    }
    return j;
  };
  const existing = existingJobs.map(toLike);
  const clientAll = clientJobs.map(toLike);

  // normalize the row keys to the ATS-side field names ONCE, centrally:
  // engine rows say `shift`, the ATS job stores `shift_time` — without this,
  // every repeat import would diff shift vs shift_time and "update" forever.
  const normRows = input.rows.map((r) => {
    const row = r as Record<string, unknown>;
    if (row.shift !== undefined && row.shift_time === undefined) {
      const { shift, ...rest } = row;
      return { ...rest, shift_time: shift } as unknown as IngestRow;
    }
    return r;
  });

  const result = applyIngestRows(
    existing,
    clientAll,
    { id: input.sourceId, label: input.sourceLabel },
    normRows,
    {
      closeMissing: !!input.closeMissing,
      snapshotId: input.snapshotId,
      sourceReference: input.sourceRef ?? null,
      now,
    },
    {
      create: (row) => {
        const payload = (row as IngestRow & { _payload?: Record<string, unknown> })._payload;
        return h.create(payload || {}, String(row.external_job_id));
      },
      persist: h.persist,
      event: h.event,
    },
  );
  return { ...result, duplicate_ref: false, snapshot_id: input.closeMissing ? (input.snapshotId || `snap-${now.slice(0, 10)}`) : null };
}

/** The import PREVIEW — the same identity + diff math, zero mutations. */
export function previewPipeline(
  existingJobs: SandboxJobLike[],
  clientJobs: SandboxJobLike[],
  input: Pick<PipelineInput, "client" | "sourceId" | "sourceLabel" | "rows" | "closeMissing">,
  mapping: Record<string, string> | Record<number, string> | null,
): ImportPreview {
  const toLike = (j: SandboxJobLike): SandboxJobLike => ({
    ...j,
    external_job_id: String(j.external_job_id ?? j.internal_job_id ?? "").trim(),
  });
  const mapped: FieldMapping = {};
  if (mapping) for (const [k, v] of Object.entries(mapping)) mapped[String(k)] = String(v);
  return buildImportPreview(
    existingJobs.map(toLike),
    clientJobs.map(toLike),
    { id: input.sourceId, label: input.sourceLabel },
    input.rows,
    Object.keys(mapped).length ? mapped : null,
    { closeMissing: !!input.closeMissing },
  );
}

/* ------------------------------------------------------------------ */
/* 4 — MOCK API SCENARIOS (sandbox simulation — NEVER real calls)      */
/* ------------------------------------------------------------------ */

export type ApiScenario =
  | "success" | "auth_failure" | "timeout" | "server_error"
  | "empty_response" | "invalid_json" | "missing_fields";

export const API_SCENARIOS: { id: ApiScenario; label: string; blurb: string }[] = [
  { id: "success", label: "Successful response", blurb: "Jobs come back — the normal happy path" },
  { id: "auth_failure", label: "Authentication failure", blurb: "401 — the key/token the client gave is wrong or expired" },
  { id: "timeout", label: "Timeout", blurb: "The provider does not answer in time" },
  { id: "server_error", label: "Server error", blurb: "500 — the provider is having a bad day" },
  { id: "empty_response", label: "Empty response", blurb: "200 OK but zero jobs in the payload" },
  { id: "invalid_json", label: "Invalid JSON", blurb: "The response body is not parseable JSON" },
  { id: "missing_fields", label: "Missing required fields", blurb: "Rows arrive without the External Job ID field" },
];

export interface ApiSimResult {
  ok: boolean;
  scenario: ApiScenario;
  status_code: number;
  message: string;
  detail: string;
  latency_ms: number;
  /** jobs parsed out of the response (success / missing_fields only) */
  parsed_jobs: number;
  invalid_jobs: number;
  /** the (masked) request summary — secrets NEVER appear here */
  request_summary: string;
}

/**
 * Simulate ONE API call against the configured provider template.
 * Deterministic, offline, and clearly labeled a sandbox simulation.
 * No real credentials are required or used.
 */
export function simulateApiCall(opts: {
  provider: ProviderTemplateId;
  scenario: ApiScenario;
  base_url?: string;
  endpoint_path?: string;
  auth_type?: string;
  external_id_path?: string;
  response_path?: string;
}): ApiSimResult {
  const tpl = providerTemplate(opts.provider);
  const url = `${(opts.base_url || tpl.default_endpoint || "https://provider.example").replace(/\/$/, "")}${opts.endpoint_path || ""}`;
  const requestSummary = `${opts.auth_type || "api_key"} · GET ${url}`;
  const latency = 120 + (opts.scenario.length * 37) % 480;

  if (opts.scenario === "timeout") {
    return { ok: false, scenario: opts.scenario, status_code: 0, message: "Timeout", detail: `No response within 30s — the provider did not answer. This does NOT affect the client's other connected sources.`, latency_ms: 30000, parsed_jobs: 0, invalid_jobs: 0, request_summary: requestSummary };
  }
  if (opts.scenario === "auth_failure") {
    return { ok: false, scenario: opts.scenario, status_code: 401, message: "Authentication failed", detail: `401 Unauthorized — the sandbox rejected the test credential (${opts.auth_type || "api_key"}). Ask the client for a fresh key/token; nothing was imported.`, latency_ms: latency, parsed_jobs: 0, invalid_jobs: 0, request_summary: requestSummary };
  }
  if (opts.scenario === "server_error") {
    return { ok: false, scenario: opts.scenario, status_code: 500, message: "Provider server error", detail: "500 Internal Server Error — the provider's API is failing. ARYM retries on the next scheduled sync (no infinite retry loop); nothing was imported.", latency_ms: latency, parsed_jobs: 0, invalid_jobs: 0, request_summary: requestSummary };
  }
  if (opts.scenario === "invalid_json") {
    return { ok: false, scenario: opts.scenario, status_code: 200, message: "Invalid JSON", detail: "The response body is not valid JSON (truncated/error page). The sync fails safely and retries later; nothing was imported.", latency_ms: latency, parsed_jobs: 0, invalid_jobs: 0, request_summary: requestSummary };
  }

  const payload = JSON.parse(JSON.stringify(tpl.sample_payload));
  if (opts.scenario === "empty_response") {
    const arr = extractArray(payload, opts.response_path || tpl.response_path);
    arr.length = 0;
    return { ok: true, scenario: opts.scenario, status_code: 200, message: "Empty response", detail: "200 OK with zero jobs — treated as a successful sync that found nothing. An INCREMENTAL import closes nothing; a FULL snapshot would close this source's missing jobs.", latency_ms: latency, parsed_jobs: 0, invalid_jobs: 0, request_summary: requestSummary };
  }
  if (opts.scenario === "missing_fields") {
    const rows = extractArray(payload, opts.response_path || tpl.response_path);
    const idPath = opts.external_id_path || tpl.external_job_id_path;
    for (const r of rows) delete r[idPath.split(".").pop() as string];
    const normalized = rows.map((r) => normalizeRow(r, tpl.default_mapping, tpl.label)).filter(Boolean);
    return {
      ok: true, scenario: opts.scenario, status_code: 200, message: "Rows missing the External Job ID",
      detail: `${rows.length} rows arrived but none carried "${idPath}" — identity cannot be resolved (client + source + External Job ID), so ${rows.length - normalized.length} rows were rejected with a per-row reason and the sync is flagged for review. Nothing was guessed.`,
      latency_ms: latency, parsed_jobs: normalized.length, invalid_jobs: rows.length - normalized.length, request_summary: requestSummary,
    };
  }
  // success
  const rows = extractArray(payload, opts.response_path || tpl.response_path);
  const normalized = rows.map((r) => normalizeRow(r, tpl.default_mapping, tpl.label)).filter(Boolean);
  return {
    ok: true, scenario: "success", status_code: 200, message: "Test passed",
    detail: `200 OK — ${normalized.length} job${normalized.length === 1 ? "" : "s"} parsed from the sample payload via the saved/default mapping. SANDBOX SIMULATION — no real provider was contacted.`,
    latency_ms: latency, parsed_jobs: normalized.length, invalid_jobs: 0, request_summary: requestSummary,
  };
}

/* ------------------------------------------------------------------ */
/* 5 — EMAIL SIMULATION SCENARIOS (sandbox only — no real mail)        */
/* ------------------------------------------------------------------ */

export type EmailScenario =
  | "valid_with_attachment" | "body_only" | "duplicate" | "unsupported_attachment"
  | "malformed_attachment" | "missing_external_id";

export const EMAIL_SCENARIOS: { id: EmailScenario; label: string; blurb: string }[] = [
  { id: "valid_with_attachment", label: "Email with job sheet attached", blurb: "XLSX/CSV attachment — parsed through the saved mapping" },
  { id: "body_only", label: "Job details in the email body", blurb: "Structured text parsed deterministically (hold/filled/new…)" },
  { id: "duplicate", label: "Duplicate email", blurb: "The same message-id arrives again — skipped, no double import" },
  { id: "unsupported_attachment", label: "Unsupported attachment", blurb: "e.g. a .zip / image — reported, nothing imported" },
  { id: "malformed_attachment", label: "Malformed attachment", blurb: "A file that cannot be parsed — clear failure, nothing imported" },
  { id: "missing_external_id", label: "Rows missing the Job ID", blurb: "Identity cannot be resolved — rows rejected, review requested" },
];

/* ------------------------------------------------------------------ */
/* 6 — SANDBOX NOTIFICATIONS (deduped, resolvable, mock email)         */
/* ------------------------------------------------------------------ */

export type IngestionIssueType =
  | "mapping_uncertain" | "format_changed" | "missing_required"
  | "import_failed" | "source_test_failed" | "import_succeeded"
  | "external_id_missing" | "needs_review"
  // v110 — EMAIL AUTOMATION (Phase 1): the new email-specific alert kinds.
  // Additive — existing issue types and their consumers are untouched.
  | "mailbox_auth_expired" | "email_quarantined" | "polling_failure" | "email_received";

export interface SandboxNotification {
  id: string;
  org_id: string;
  client: string;
  source: string;
  source_label: string;
  issue_type: IngestionIssueType;
  severity: "info" | "warning" | "error";
  title: string;
  message: string;
  created_at: string;
  resolved: boolean;
  resolved_at: string | null;
  /** unresolved issues dedupe on this key — a retry of the same problem does
   *  NOT create an endless stream of new alerts (§7) */
  dedupe_key: string;
  /** where the action button takes the user */
  action_view: string;
  action_client?: string | null;
  /** mock email-delivery state — the adapter makes real delivery a drop-in */
  email_delivery: "mock_queued" | "mock_delivered" | "disabled";
  email_to: string | null;
}

let _noteSeq = 0;

export function makeNotification(input: {
  org_id: string; client: string; source: string; source_label: string;
  issue_type: IngestionIssueType; severity: SandboxNotification["severity"];
  title: string; message: string; dedupe_key: string;
  action_view?: string; action_client?: string | null; now?: string;
}): SandboxNotification {
  _noteSeq += 1;
  const now = input.now || new Date().toISOString();
  return {
    id: `sn-${now.slice(0, 19)}-${_noteSeq}`,
    org_id: input.org_id,
    client: input.client,
    source: input.source,
    source_label: input.source_label,
    issue_type: input.issue_type,
    severity: input.severity,
    title: input.title,
    message: input.message,
    created_at: now,
    resolved: false,
    resolved_at: null,
    dedupe_key: input.dedupe_key,
    action_view: input.action_view || "admin-clients",
    action_client: input.action_client ?? input.client,
    email_delivery: "mock_queued",
    email_to: "superadmin@arym-ats.com",
  };
}

/**
 * Push with dedupe: if an UNRESOLVED notification with the same dedupe_key
 * exists, the new one is DROPPED (the existing alert's timestamp is NOT
 * bumped — one alert per unresolved problem). Resolved issues allow a fresh
 * alert if the problem reoccurs.
 */
export function pushDeduped(existing: SandboxNotification[], incoming: SandboxNotification): { list: SandboxNotification[]; duplicate: boolean } {
  const dup = existing.some((n) => !n.resolved && n.dedupe_key === incoming.dedupe_key);
  if (dup) return { list: existing, duplicate: true };
  return { list: [incoming, ...existing].slice(0, 200), duplicate: false };
}

/** Delivery adapter — the sandbox "sends" to a mock outbox; production
 *  swaps this single function for a real email provider. */
export function deliverNotification(n: SandboxNotification, mode: "mock" | "off" = "mock"): SandboxNotification {
  if (mode === "off") return { ...n, email_delivery: "disabled" };
  return { ...n, email_delivery: "mock_delivered" };
}

/* ------------------------------------------------------------------ */
/* 7 — Shared source-status math (admin tiles + super console)         */
/* ------------------------------------------------------------------ */

export type SourceStatus = "connected" | "not_connected" | "needs_attention" | "mapping_review" | "sandbox_placeholder";

export interface SourceState {
  last_test?: { at: string; ok: boolean; scenario: string; message: string } | null;
  last_attempt?: string | null;
  last_success?: string | null;
  last_error?: string | null;
  added?: number;
  updated?: number;
  processed_refs?: string[];
  mapping_review?: boolean;
}

/** The simple status the Agency Admin sees (§8) — never parser internals.
 *  v108 — honest tail: a source that is attached but has NEVER had a
 *  successful import is "Not configured", not "Connected" (Connected must
 *  mean a real sandbox import/test has actually succeeded). */
export function sourceStatusOf(enabled: boolean, state: SourceState | undefined): { status: SourceStatus; label: string; tone: string } {
  if (state?.mapping_review) return { status: "mapping_review", label: "Mapping review required", tone: "border-violet-200 bg-violet-50 text-violet-700" };
  if (!enabled) return { status: "not_connected", label: "Not connected", tone: "border-slate-200 bg-slate-50 text-slate-500" };
  if (state?.last_error) return { status: "needs_attention", label: "Needs attention", tone: "border-amber-200 bg-amber-50 text-amber-700" };
  if (state?.last_success) return { status: "connected", label: "Connected", tone: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  return { status: "not_connected", label: "Not configured", tone: "border-slate-200 bg-slate-50 text-slate-500" };
}

/* ------------------------------------------------------------------ */
/* v108 — IMPORT RUN HISTORY (one shared store for every source)        */
/* ------------------------------------------------------------------ */

/** One import run — appended by runClientPipeline for EVERY source (API,
 *  webhook, email, file upload, manual). Powers the Agency Admin's "Recent
 *  imports" and the Super Admin's "Import history & health" — one store,
 *  two readers, no parallel bookkeeping. */
export interface ImportRun {
  id: string;
  org_id: string;
  client: string;
  source: string;
  source_label: string;
  at: string;
  added: number;
  updated: number;
  unchanged: number;
  invalid: number;
  duplicates: number;
  closed: number;
  /** "ok" (rows applied), "partial" (some invalid) or "failed" (nothing applied) */
  outcome: "ok" | "partial" | "failed" | "empty";
  /** up to 5 skip reasons, verbatim — the rest are counted */
  invalid_reasons: string[];
  invalid_reasons_total: number;
  source_ref: string | null;
  triggered_by: string;
}

/** Append one run to the history (newest first, capped — the sandbox keeps
 *  the last 200; production swaps the adapter, the shape stays). */
export function recordImportRun(list: ImportRun[], run: ImportRun, cap = 200): ImportRun[] {
  const next = [run, ...list];
  return next.length > cap ? next.slice(0, cap) : next;
}

/* ------------------------------------------------------------------ */
/* v108 — ADMIN-SAFE FEEDS REDACTION (API-layer secret protection)      */
/* ------------------------------------------------------------------ */

/** The structural shape redaction reads (any full client-integration config). */
export interface RedactableIntegrationConfig {
  api: { enabled: boolean; key?: string; endpoint_url?: string };
  webhook: { enabled: boolean; url?: string; secret?: string };
  email_thread: { enabled: boolean; address?: string; addresses?: string[] };
  email_inbox: { enabled: boolean; address?: string };
  file_feed: { enabled: boolean };
  source_state?: Record<string, unknown>;
  last_sync_at?: string | null;
  sync_error?: string | null;
  feed_sync?: Record<string, { at: string; found: number; imported: number }>;
  faults?: string[];
}

/** The payload the AGENCY ADMIN may receive: enabled flags and configuration
 *  booleans only — the API key / webhook secret fields are dropped entirely,
 *  and endpoint URLs or mailbox addresses never ship. */
export function redactFeedsForAdmin(cfg: RedactableIntegrationConfig) {
  const threadList = ((cfg.email_thread.addresses?.length ? cfg.email_thread.addresses : (cfg.email_thread.address ? [cfg.email_thread.address] : [])) || [])
    .map((a) => String(a).trim())
    .filter(Boolean);
  // v109 — the credential fields are DROPPED entirely (not even a masked
  // fingerprint ships): the Agency Admin API response carries no `key` and no
  // `secret` field at all — only whether a value is configured. The masked
  // value told the admin a secret EXISTS; the admin UI never displayed it,
  // so the field only widened the leak surface.
  return {
    api: { enabled: cfg.api.enabled, endpoint_configured: !!String(cfg.api.endpoint_url || "").trim() },
    webhook: { enabled: cfg.webhook.enabled, url_configured: !!String(cfg.webhook.url || "").trim() },
    email_thread: { enabled: cfg.email_thread.enabled, addresses_configured: threadList.length },
    email_inbox: { enabled: cfg.email_inbox.enabled, inbox_configured: !!String(cfg.email_inbox.address || "").trim() },
    file_feed: { enabled: cfg.file_feed.enabled },
    whatsapp: { enabled: false },
    source_state: cfg.source_state,
    last_sync_at: cfg.last_sync_at,
    sync_error: cfg.sync_error,
    feed_sync: cfg.feed_sync,
    faults: cfg.faults,
  };
}

/* ------------------------------------------------------------------ */
/* v108 — CLIENT RENAME MIGRATION (mappings follow the client)          */
/* ------------------------------------------------------------------ */

/** Move every mapping record of a renamed client to the new name. Returns a
 *  NEW record map (never mutate the caller's). Identity survives: org + the
 *  lowercased client key + source + fingerprint — so a renamed client keeps
 *  recognizing its files and no mapping is orphaned by a rename. */
export function migrateIngestionMappings(
  records: Record<string, SandboxMappingRecord>,
  orgId: string,
  fromClient: string,
  toClient: string,
): Record<string, SandboxMappingRecord> {
  const from = String(fromClient || "").trim().toLowerCase();
  const to = String(toClient || "").trim().toLowerCase();
  if (!from || !to || from === to) return records;
  const next: Record<string, SandboxMappingRecord> = {};
  for (const [key, rec] of Object.entries(records)) {
    if (rec.org_id === orgId && rec.client_key === from) {
      const newKey = mappingRecordKey(orgId, to, rec.source, rec.fingerprint);
      next[newKey] = { ...rec, key: newKey, client_key: to, updated_at: new Date().toISOString() };
    } else {
      // keep anything that is NOT the renamed pair (also resolves key drift)
      next[key] = rec;
    }
  }
  return next;
}

/** normalize a raw status word from any provider into the canonical set. */
export const canonicalStatus = normalizeStatus;
