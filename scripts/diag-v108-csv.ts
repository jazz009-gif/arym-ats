/**
 * v108 — diagnose the v108-jobs.csv import: expected 2 NEW jobs (distinct Req IDs),
 * the browser reported "1 new · 1 duplicate". Reproduce headlessly against the
 * PURE pipeline (same code the mock API runs).
 */
import { autoMapHeaders, suggestJobFieldMapping, mappedRowOf, jobPayloadFromRow } from "../src/lib/job-field-map";
import { planFileImport, rowsToIngestRows, runIngestPipeline, previewPipeline } from "../src/lib/ingestion-sandbox";
import type { IngestJobLike } from "../src/lib/ingestion-apply";

const HEADERS = ["Req ID", "Position", "Facility", "Location", "State", "City", "Zip", "Shift", "Hours", "Bill Rate", "Weeks", "Start", "Client Notes"];
const ROWS = [
  ["V108-9001", "RN - ICU", "Houston General", "Texas Houston", "Houston TX", "77002", "Day", "5x8", "72.5", "13", "2026-12-01", "ICU 5x8 schedule v108"],
  ["V108-9002", "RN - ER", "Dallas Medical Center", "Texas Dallas", "Dallas TX", "75201", "Night", "3x12", "80", "8", "2026-12-15", "ER nights"],
];

const CLIENT = "Medical Solutions";
const SOURCE = "file_feed";

const plan = planFileImport({
  records: [],
  orgId: "org-001",
  clientKey: CLIENT,
  source: SOURCE,
  filename: "v108-jobs.csv",
  file_type: "csv",
  sheet_names: ["Sheet1"],
  headers: HEADERS,
  sample_rows: ROWS,
  ai_mode: "auto",
});
console.log("plan.action =", plan.action);
console.log("plan.mapping =", JSON.stringify(plan.mapping));
console.log("suggestion.mapping =", JSON.stringify(plan.suggestion?.mapping));
console.log("suggestion.missing_required =", JSON.stringify(plan.suggestion?.missing_required));

const mapping = plan.mapping || plan.suggestion?.mapping;
// rowsToIngestRows takes RAW cell rows (it maps internally)
const rows = rowsToIngestRows(ROWS, mapping as any, { defaultClient: CLIENT });
console.log("\ningest rows:");
for (const r of rows.valid) console.log("  valid:", r.external_job_id, "|", r.title, "|", r.client);
for (const r of rows.invalid) console.log("  INVALID:", r.reason);

const mk = (extId: string): IngestJobLike => ({
  id: `j-${extId}`,
  client: CLIENT,
  external_job_id: extId,
  integration_id: `${SOURCE}:${CLIENT.toLowerCase()}`,
  vms_status: "open",
  status: "open",
  title: "seed",
});

const result = runIngestPipeline([], rows.valid, {
  client: CLIENT,
  sourceId: `${SOURCE}:${CLIENT.toLowerCase()}`,
  sourceLabel: "File / Feed",
  sourceKind: "file_feed",
  rows: rows.valid,
  closeMissing: false,
  sourceRef: "diag-1",
  processedRefs: [],
}, {
  create: (payload, extId) => ({ ...mk(extId), ...payload } as any),
  persist: () => {},
  event: (t, d) => console.log("  event:", t, d),
});

console.log("\nrunIngestPipeline =>", JSON.stringify({
  added: result.added, updated: result.updated, unchanged: result.unchanged,
  invalid: result.invalid, duplicates: result.duplicates, closed: result.closed,
}));

// idempotent replay — the SAME rows again
// TRUE idempotency — replay against the jobs EXACTLY as the first run created them
const store = new Map<string, any>();
runIngestPipeline([], rows.valid, {
  client: CLIENT, sourceId: `${SOURCE}:${CLIENT.toLowerCase()}`, sourceLabel: "File / Feed",
  sourceKind: "file_feed", rows: rows.valid, closeMissing: false, sourceRef: "d1", processedRefs: [],
}, {
  create: (p, e) => { const j = { ...mk(e), ...p } as any; store.set(String(e), j); return j; },
  persist: () => {}, event: () => {},
});
const replay2 = runIngestPipeline(
  [...store.values()], rows.valid,
  {
    client: CLIENT, sourceId: `${SOURCE}:${CLIENT.toLowerCase()}`, sourceLabel: "File / Feed",
    sourceKind: "file_feed", rows: rows.valid, closeMissing: false, sourceRef: "d2", processedRefs: [],
  },
  {
    create: (p, e) => { const j = { ...mk(e), ...p } as any; store.set(String(e), j); return j; },
    persist: () => {},
    event: (t, d) => { if (t !== "new") console.log("  replay2 event:", t, "|", d); },
  },
);
console.log("replay2 (true idempotency) =>", JSON.stringify({
  added: replay2.added, updated: replay2.updated, unchanged: replay2.unchanged, duplicates: replay2.duplicates,
}));

// dump what the stored job looks like vs the fresh row (field-by-field)
const stored = store.get("V108-9001");
const fresh = rows.valid[0] as any;
const diffs = [...new Set([...Object.keys(stored), ...Object.keys(fresh)])].filter((f) =>
  String(stored[f] ?? "") !== String(fresh[f] ?? ""));
console.log("stored-vs-row differing keys:", JSON.stringify(diffs));
for (const f of diffs) console.log(`   ${f}: stored=${JSON.stringify(stored[f])} row=${JSON.stringify(fresh[f])}`);
