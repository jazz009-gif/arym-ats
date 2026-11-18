/**
 * v108 — reproduce the browser's "0 new · 2 updated" repeat-import churn
 * through the REAL mock API (clientFileImport twice with the same file).
 */
import { mockApi } from "../src/lib/mock-db";

const HEADERS = ["Req ID", "Position", "Facility", "Location", "State", "City", "Zip", "Shift", "Hours", "Bill Rate", "Weeks", "Start", "Client Notes"];
const ROWS = [
  ["V108-9001", "RN - ICU", "Houston General", "Texas Houston", "TX", "Houston", "77002", "Day", "5x8", "72.5", "13", "2026-12-01", "ICU 5x8 schedule v108"],
  ["V108-9002", "RN - ER", "Dallas Medical Center", "Texas Dallas", "TX", "Dallas", "75201", "Night", "3x12", "80", "8", "2026-12-15", "ER nights"],
];
const MAPPING: Record<string, string> = { "Req ID": "job_id", "Position": "profession_specialty", "Facility": "facility", "Location": "location", "State": "state", "City": "city", "Zip": "zipcode", "Shift": "shift_time", "Hours": "guaranteed_hours", "Bill Rate": "bill_rate", "Weeks": "duration", "Start": "start_date", "Client Notes": "client_notes" };

mockApi.auth.login("admin@example.com", "admin123");
const admin = (mockApi as any).admin;

// attach file_feed first
admin.clientSaveFeeds({ client: "Medical Solutions", feeds: { file_feed: { enabled: true } } } as any);

const body = {
  client: "Medical Solutions",
  source: "file_feed",
  filename: "v108-jobs.csv",
  sheet_name: "Sheet1",
  file_type: "csv",
  headers: HEADERS,
  rows: ROWS,
  mapping: MAPPING,
  feed_mode: "incremental",
  approve_mapping: true,
};

const r1 = admin.clientFileImport(body as any) as any;
console.log("import #1 FULL =>", JSON.stringify(r1, null, 1).slice(0, 900));

const r2 = admin.clientFileImport({ ...body, approve_mapping: false } as any) as any;
console.log("\nimport #2 (same file) =>", JSON.stringify({
  added: r2.added, updated: r2.updated, unchanged: r2.unchanged,
  invalid: r2.invalid, duplicates: r2.duplicates,
}));
for (const e of r2.events || []) console.log("  event:", e.type, "|", e.detail);

// ---- identify the churn fields: stored job vs a freshly-built row ----
const { rowsToIngestRows } = await import("../src/lib/ingestion-sandbox");
const fresh = rowsToIngestRows(ROWS, Object.entries(MAPPING).reduce((acc: Record<number, string>, [h, f]) => {
  const idx = HEADERS.indexOf(h);
  if (idx >= 0) acc[idx] = f;
  return acc;
}, {} as Record<number, string>), { defaultClient: "Medical Solutions" });
const jobs = (mockApi as any).jobs.list({ page_size: 100 }) as any;
const stored1 = (jobs.items || jobs).find((j: any) => (j.external_job_id || "") === "V108-9001");
const row1: any = fresh.valid[0];
const TRACKED = ["title", "facility", "profession", "specialty", "bill_rate", "guaranteed_hours", "shift", "shift_time", "start_date", "end_date", "duration_weeks", "location", "state", "openings"];
console.log("\nfield-by-field (row vs stored):");
for (const f of TRACKED) {
  const rv = (row1 as any)[f] ?? null;
  const sv = stored1 ? (stored1 as any)[f] ?? null : "(no job)";
  if (String(rv ?? "") !== String(sv ?? "")) console.log(`   DIFF ${f}: row=${JSON.stringify(rv)} stored=${JSON.stringify(sv)}`);
}
console.log("stored job keys:", stored1 ? Object.keys(stored1).filter(k => k.length < 20).join(",") : "none");

// ---- print the ACTUAL engine change list on re-import ----
const { runIngestPipeline: rip } = await import("../src/lib/ingestion-sandbox");
const allJobs = (mockApi as any).jobs.list({ page_size: 100 }) as any;
const items = (allJobs.items || allJobs) as any[];
const existing = items.filter((j) => (j.external_job_id || "").startsWith("V108-"));
const clientJobs = items.filter((j) => (j.client || "").toLowerCase() === "medical solutions");
const r3 = rip(existing, clientJobs, {
  client: "Medical Solutions",
  sourceId: "file_feed:medical solutions",
  sourceLabel: "File / Feed",
  sourceKind: "file_feed",
  rows: fresh.valid,
  closeMissing: false,
  sourceRef: "diag-3",
  processedRefs: [],
}, {
  create: (p: any, e: string) => existing[0],
  persist: () => {},
  event: (t: string, d: string) => console.log(`  [${t}]`, d),
} as any);
console.log("engine-only replay =>", JSON.stringify({ added: r3.added, updated: r3.updated, unchanged: r3.unchanged, duplicates: r3.duplicates }));
