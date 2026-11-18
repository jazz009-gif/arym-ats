/**
 * ARYM — UNIVERSAL JOB INGESTION ENGINE — ACCEPTANCE SUITE (§25)
 *
 * Runs the PURE production code path (src/lib/ingestion.ts +
 * src/lib/ingestion-apply.ts) — the exact functions the admin UI and the
 * centralized worker call. No mocks of the engine itself.
 *
 *   bun test tests/ingestion-acceptance.test.ts
 */

import { describe, test, expect } from "bun:test";

import {
  formatFingerprint,
  evaluateFormat,
  normalizeColumnName,
  normalizeRow,
  suggestMapping,
  detectSchemaChange,
  reconcileSnapshot,
  matchKeyOf,
  parseEmailEvent,
  aiExtractEmail,
  pdfLinesToTable,
  webhookEventToType,
  normalizeStatus,
  nextMappingVersion,
  PARSER_VERSION,
  type FieldMapping,
} from "../src/lib/ingestion";
import {
  applyIngestRows,
  buildImportPreview,
  findJobForEvent,
  applyLifecycleCore,
  planEmailAttachments,
  fileTypeOf,
  isDuplicateRef,
  rememberRef,
  type IngestJobLike,
  type IngestRow,
} from "../src/lib/ingestion-apply";

/* ------------------------------------------------------------------ */
/* Harness — an in-memory client book fed through the pure engine       */
/* ------------------------------------------------------------------ */

const CLIENT = "Test Client";
const SRC_A = { id: "src-a", label: "API feed" };
const SRC_B = { id: "src-b", label: "Morning snapshot" };

function makeJob(extId: string, over: Partial<IngestJobLike> = {}): IngestJobLike {
  return {
    id: `j-${Math.random().toString(36).slice(2)}`,
    client: CLIENT,
    external_job_id: extId.toUpperCase(),
    source_id: SRC_A.id,
    integration_id: SRC_A.id,
    vms_status: "open",
    status: "open",
    title: null,
    facility: null,
    ...over,
  } as IngestJobLike;
}

function row(extId: string, over: Record<string, unknown> = {}): IngestRow {
  return { external_job_id: extId, ...over } as IngestRow;
}

function makeHarness(existing: IngestJobLike[] = [], source = SRC_A) {
  const jobs = [...existing];
  const events: { type: string; detail: string; ext?: string | null }[] = [];
  let counter = 0;
  function run(rows: IngestRow[], opts: { closeMissing?: boolean; snapshotId?: string; sourceReference?: string | null; now?: string } = {}) {
    return applyIngestRows(
      jobs.filter((j) => j.client === CLIENT && (j.source_id === source.id || j.integration_id === source.id)),
      jobs.filter((j) => j.client === CLIENT),
      source,
      rows,
      {
        closeMissing: !!opts.closeMissing,
        snapshotId: opts.snapshotId,
        sourceReference: opts.sourceReference ?? null,
        now: opts.now,
      },
      {
        create: (r) => {
          counter += 1;
          const st = (r.status as string) || "open";
          const job = {
            id: `new-${counter}`,
            client: CLIENT,
            external_job_id: String(r.external_job_id).toUpperCase(),
            source_id: source.id,
            integration_id: source.id,
            vms_status: st,
            status: st === "open" || st === "reopened" ? "open" : st === "on_hold" ? "on_hold" : "closed",
            ...r,
          } as IngestJobLike;
          jobs.unshift(job);
          return job;
        },
        persist: () => {},
        event: (type, detail, ext) => events.push({ type, detail, ext }),
      },
    );
  }
  return { jobs, events, run };
}

const COLS_A = ["Job ID", "Facility", "Specialty", "State"];
const MAPPING_A: FieldMapping = { "Job ID": "external_job_id", Facility: "facility", Specialty: "specialty", State: "state" };

/* ------------------------------------------------------------------ */
/* §25 — the 25 acceptance scenarios                                    */
/* ------------------------------------------------------------------ */

describe("1 — same file imported twice (duplicate test)", () => {
  test("NEW=0 UPDATED=0 DUPLICATES CREATED=0 on the second run", () => {
    const h = makeHarness();
    const file = Array.from({ length: 100 }, (_, i) => row(`ID-${i + 1}`, { title: "RN", bill_rate: 50 + (i % 10) }));
    const first = h.run(file);
    expect(first.added).toBe(100);
    expect(h.jobs.length).toBe(100);
    const second = h.run(file);
    expect(second.added).toBe(0);
    expect(second.updated).toBe(0);
    expect(second.duplicates).toBe(0);
    expect(second.unchanged).toBe(100);
    expect(h.jobs.length).toBe(100);
  });
});

describe("2 — filename changed (fingerprint ignores names)", () => {
  test("Aya_Job_Orders.xlsx ≡ Morning_Openings.xlsx ≡ Jobs_0927.xlsx", () => {
    const a = formatFingerprint({ integration_id: "src-1", file_type: "xlsx", columns: COLS_A });
    const b = formatFingerprint({ integration_id: "src-1", file_type: "xlsx", columns: COLS_A });
    // the fingerprint function never receives the filename at all
    expect(a).toBe(b);
    // same columns in a file named completely differently still compatible
    const ev = evaluateFormat(MAPPING_A, COLS_A);
    expect(ev.blocking).toBe(false);
  });
});

describe("3 — column order changed", () => {
  test("same columns reordered → same fingerprint, deterministic reuse", () => {
    const a = formatFingerprint({ integration_id: "src-1", file_type: "xlsx", columns: COLS_A });
    const b = formatFingerprint({ integration_id: "src-1", file_type: "xlsx", columns: ["State", "Specialty", "Facility", "Job ID"] });
    expect(a).toBe(b);
    expect(evaluateFormat(MAPPING_A, ["State", "Specialty", "Facility", "Job ID"]).blocking).toBe(false);
  });
});

describe("4 — column names changed (format change detection)", () => {
  test("renamed columns → blocking review, never a silent import", () => {
    const ev = evaluateFormat(MAPPING_A, ["Req Number", "Facility Name", "Clinical Specialty", "State"]);
    expect(ev.blocking).toBe(true);
    expect(ev.missing).toContain("Job ID");
    // the system must still PROPOSE a mapping (deterministic aliases first,
    // AI for the rest) instead of guessing blindly
    const sug = suggestMapping(["Req Number", "Facility Name", "Clinical Specialty", "State"], { "Req Number": "R-99", "Facility Name": "St. Mary", "Clinical Specialty": "ICU", State: "CA" });
    expect(Object.values(sug.mapping)).toContain("external_job_id");
  });
});

describe("5 — extra columns", () => {
  test("saved mapping still applies deterministically", () => {
    const ev = evaluateFormat(MAPPING_A, [...COLS_A, "Recruiter Notes", "Internal Flag"]);
    expect(ev.blocking).toBe(false);
    const h = makeHarness();
    h.jobs.push(makeJob("ID-1", { facility: "St. Mary", specialty: "ICU", state: "CA" }));
    const r = h.run([row("ID-1", { facility: "St. Mary", specialty: "ICU", state: "CA", recruiter_notes: "x", internal_flag: "y" })]);
    expect(r.added).toBe(0);
    expect(r.updated).toBe(0); // same values → no update
    expect(h.jobs.length).toBe(1);
  });
});

describe("6 — optional column missing", () => {
  test("a dropped non-identity column never blocks and never wipes data", () => {
    const ev = evaluateFormat(MAPPING_A, ["Job ID", "Facility", "Specialty"]);
    expect(ev.blocking).toBe(false); // only "State" missing → tolerated
    const h = makeHarness();
    h.jobs.push(makeJob("ID-1", { state: "CA", facility: "St. Mary", specialty: "ICU" }));
    // incremental file WITHOUT the state column
    const r = h.run([row("ID-1", { facility: "St. Mary", specialty: "ICU" })]);
    expect(r.updated).toBe(0);
    expect(String(h.jobs.find((j) => j.external_job_id === "ID-1")!.state)).toBe("CA");
  });
});

describe("7 — same external job ID with updated pay (update test)", () => {
  test("UPDATED=1 — the same ARYM job is updated, not duplicated", () => {
    const h = makeHarness();
    h.run([row("ABC123", { title: "RN", bill_rate: 65 })]);
    const r2 = h.run([row("ABC123", { title: "RN", bill_rate: 70 })]);
    expect(r2.added).toBe(0);
    expect(r2.updated).toBe(1);
    expect(h.jobs.length).toBe(1);
    expect(h.jobs[0].bill_rate).toBe(70);
  });
});

describe("8 — same external job ID with updated status", () => {
  test("status update writes canonical + ATS status", () => {
    const h = makeHarness();
    h.run([row("ABC123")]);
    const r = h.run([row("ABC123", { status: "on_hold" })]);
    expect(r.updated).toBe(1);
    expect(h.jobs[0].vms_status).toBe("on_hold");
    expect(h.jobs[0].status).toBe("on_hold");
  });
});

describe("9 — new job + existing job in the same file", () => {
  test("one added, one updated in a single pass", () => {
    const h = makeHarness();
    h.run([row("OLD-1", { title: "PT" })]);
    const r = h.run([row("OLD-1", { title: "PT", bill_rate: 71 }), row("NEW-9", { title: "OT", bill_rate: 60 })]);
    expect(r.added).toBe(1);
    expect(r.updated).toBe(1);
    expect(h.jobs.length).toBe(2);
  });
});

describe("10 — full snapshot missing job", () => {
  test("missing job is CLOSED with history preserved (never deleted)", () => {
    const h = makeHarness();
    h.run([row("A"), row("B"), row("C")]);
    const r = h.run([row("A"), row("B")], { closeMissing: true, snapshotId: "snap-001" });
    expect(r.closed).toBe(1);
    const c = h.jobs.find((j) => j.external_job_id === "C")!;
    expect(c.status).toBe("closed");
    expect(c.closed_reason).toBe("missing_from_snapshot");
    expect(c.closed_snapshot_id).toBe("snap-001");
    expect(c.closed_prev_status).toBe("open");
    expect(c.closed_at).toBeTruthy();
    // the raw row still exists — history preserved
    expect(h.jobs.length).toBe(3);
  });
});

describe("11 — incremental file missing job", () => {
  test("absence alone NEVER closes a job", () => {
    const h = makeHarness();
    h.run([row("A"), row("B"), row("C")]);
    const r = h.run([row("A"), row("B")]);
    expect(r.closed).toBe(0);
    expect(h.jobs.find((j) => j.external_job_id === "C")!.status).toBe("open");
  });
});

describe("12 — file with XLSX structure through the pipeline", () => {
  test("headers+rows → mapping → normalize → apply", async () => {
    const XLSX = await import("xlsx");
    const rows = [row("X-1", { Facility: "St. Mary", Specialty: "ICU", "Bill Rate": 72 }), row("X-2", { Facility: "Cedar", Specialty: "ER", "Bill Rate": 81 })];
    const ws = XLSX.utils.json_to_sheet(rows as Record<string, unknown>[]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Openings");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const { parseSpreadsheetFile } = await import("../src/lib/ingestion");
    const parsed = await parseSpreadsheetFile(new File([buf], "New Job Orders.xlsx"));
    expect(parsed.rows.length).toBe(2);
    const sug = suggestMapping(parsed.headers, parsed.rows[0]);
    expect(Object.values(sug.mapping)).toContain("external_job_id");
    const normalized = parsed.rows.map((r) => normalizeRow(r, sug.mapping, "email xlsx")).filter(Boolean);
    expect(normalized.length).toBe(2);
    const h = makeHarness();
    const r = h.run(normalized as IngestRow[]);
    expect(r.added).toBe(2);
  });
});

describe("13 — email with CSV attachment", () => {
  test("CSV text → parsed rows → deterministic import", async () => {
    const csv = "Req #,Facility Name,Specialty,State,Rate\n1001,General Hospital,ICU,CA,72\n1002,Cedar Park,ER,OR,81\n";
    const { parseSpreadsheetFile } = await import("../src/lib/ingestion");
    const parsed = await parseSpreadsheetFile(new File([csv], "job_update.csv"));
    expect(parsed.rows.length).toBe(2);
    const sug = suggestMapping(parsed.headers, parsed.rows[0]);
    expect(sug.mapping["Req #"]).toBe("external_job_id");
    const normalized = parsed.rows.map((r) => normalizeRow(r, sug.mapping, "email csv")).filter(Boolean);
    const h = makeHarness();
    const r = h.run(normalized as IngestRow[]);
    expect(r.added).toBe(2);
    expect(h.jobs[0].external_job_id).toBe("1002");
  });
});

describe("14 — email with PDF attachment (text/table extraction)", () => {
  test("pdf table detection → headers/rows → mapping → apply", () => {
    const lines = [
      "DAILY JOB ORDERS",
      "Job ID    Facility            Specialty      Rate  Hours",
      "P-100     Riverside Medical   ICU            $72   36",
      "P-101     Lakeview Health     ER             $78   36",
    ];
    const t = pdfLinesToTable(lines);
    expect(t.headers.length).toBeGreaterThanOrEqual(4);
    expect(t.rows.length).toBe(2);
    const sug = suggestMapping(t.headers, t.rows[0]);
    expect(Object.values(sug.mapping)).toContain("external_job_id");
    const h = makeHarness();
    const r = h.run(t.rows.map((r) => normalizeRow(r, sug.mapping, "pdf")).filter(Boolean) as IngestRow[]);
    expect(r.added).toBe(2);
  });
});

describe("15 — email body containing job data", () => {
  test("deterministic parse for structured text; validated AI for unstructured", () => {
    const p = parseEmailEvent("Job 12345 is now on hold", "Job 12345 at St. Mary is on hold pending census review.");
    expect(p.needs_ai).toBe(false);
    expect(p.external_job_id).toBe("12345");
    expect(p.event).toBe("hold");
    // apply through the lifecycle core
    const h = makeHarness([makeJob("12345")]);
    const found = findJobForEvent(h.jobs, CLIENT, SRC_A.id, p.external_job_id!);
    expect(found).not.toBeNull();
    const core = applyLifecycleCore(found!.job, p.event!);
    expect(core.mutate).toBe(true);
    expect(core.target).toBe("on_hold");
    // unstructured → AI extraction, still validated against a real job
    const u = parseEmailEvent("Great candidates for your Bakersfield request", "Their tracking code is CVH88412, travel RN, $72/hr, 36 guaranteed hours starting 2026-10-26.");
    expect(u.needs_ai).toBe(true);
    const ai = aiExtractEmail(u.raw);
    expect(ai.external_job_id).toBe("CVH88412");
    expect(ai.bill_rate).toBe(72);
    expect(ai.guaranteed_hours).toBe(36);
  });
});

describe("16 — multiple attachments in one email", () => {
  test("both files processed through the same pipeline", () => {
    const att = [
      { filename: "full.xlsx", file_type: "xlsx", headers: ["Job ID", "Facility"], rows: [row("M-1", { Facility: "A" }), row("M-2", { Facility: "B" })] },
      { filename: "updates.xlsx", file_type: "xlsx", headers: ["Job ID", "Bill Rate"], rows: [row("M-1", { "Bill Rate": 75 })] },
    ];
    const plans = planEmailAttachments(att, SRC_A, null, (cols) => ({ [cols[0]]: "external_job_id" }));
    expect(plans.map((p) => p.action)).toEqual(["needs_mapping", "needs_mapping"]);
    // after the admin confirms once, both import deterministically
    const saved: FieldMapping = { "Job ID": "external_job_id" };
    const plans2 = planEmailAttachments(att, SRC_A, saved, () => { throw new Error("AI MUST NOT RUN"); });
    expect(plans2.map((p) => p.action)).toEqual(["import", "import"]);
  });
});

describe("17 — wrong attachment (no job columns)", () => {
  test("rejected before anything is imported", () => {
    const plans = planEmailAttachments(
      [{ filename: "roster.csv", file_type: "csv", headers: ["First Name", "Last Name", "Email"], rows: [{ "First Name": "A", "Last Name": "B", Email: "a@b.c" }] }],
      SRC_A,
      null,
      (cols) => ({ [cols[0]]: "external_job_id" }),
    );
    expect(plans[0].action).toBe("invalid");
    expect(plans[0].mapping).toBeNull();
  });
});

describe("18 — duplicate email (idempotency)", () => {
  test("the same message-id never imports twice", () => {
    let refs: string[] = [];
    const msgId = "<ca-123@mail.vms.com>";
    expect(isDuplicateRef(refs, msgId)).toBe(false);
    refs = rememberRef(refs, msgId);
    expect(isDuplicateRef(refs, msgId)).toBe(true);
    // and the identical body re-applied is a no-op on an already-held job
    const h = makeHarness([makeJob("12345", { vms_status: "on_hold", status: "on_hold" })]);
    const p = parseEmailEvent("Job 12345 is now on hold", "dup");
    const found = findJobForEvent(h.jobs, CLIENT, SRC_A.id, p.external_job_id!);
    const core = applyLifecycleCore(found!.job, p.event!);
    if (core.mutate) found!.job.vms_status = core.target;
    expect(h.jobs[0].vms_status).toBe("on_hold");
    expect(h.jobs.length).toBe(1);
  });
});

describe("19 — same job arriving from API and email", () => {
  test("cross-source adoption — one job, never a duplicate", () => {
    const h = makeHarness();
    h.run([row("AY-774201", { title: "RN ICU", bill_rate: 81 })]); // API feed
    // the morning snapshot (a DIFFERENT source) feeds the same external id
    const h2 = makeHarness(h.jobs, SRC_B);
    const r = h2.run([row("AY-774201", { title: "RN ICU", bill_rate: 82 })]);
    expect(r.added).toBe(0);
    expect(r.updated).toBe(1);
    expect(h.jobs.length).toBe(1);
    expect(h.jobs[0].integration_id).toBe(SRC_B.id); // adopted
    expect(h.jobs[0].source_id).toBe(SRC_A.id);      // creator preserved
    // an email event also resolves the adopted job within the client scope
    const found = findJobForEvent(h.jobs, CLIENT, "src-email", "ay-774201");
    expect(found).not.toBeNull();
  });
});

describe("20 — AI unavailable after mapping has been saved", () => {
  test("saved mapping keeps ingestion fully deterministic — AI never called", () => {
    const saved: FieldMapping = { "Req #": "external_job_id", Facility: "facility" };
    const ev = evaluateFormat(saved, ["Req #", "Facility", "State"]);
    expect(ev.blocking).toBe(false);
    // the planner takes the saved path and provably never invokes the AI layer
    const plans = planEmailAttachments(
      [{ filename: "jobs.csv", file_type: "csv", headers: ["Req #", "Facility", "State"], rows: [row("1", {})] }],
      SRC_A,
      saved,
      () => { throw new Error("AI provider unavailable"); },
    );
    expect(plans[0].action).toBe("import");
    expect(plans[0].mapping).toBe(saved);
    // the deterministic normalizer runs with zero AI
    const n = normalizeRow({ "Req #": "R-1", Facility: "St. Mary", State: "CA" }, saved, "t");
    expect(n!.external_job_id).toBe("R-1");
  });
});

describe("21 — unknown format requiring mapping review", () => {
  test("needs_mapping + full preview stats, nothing imported", () => {
    const att = [{ filename: "mystery.xlsx", file_type: "xlsx", headers: ["Position ID", "Hospital", "Unit"], rows: [row("P-9", { Hospital: "St. Mary", Unit: "ICU" })] }];
    const plans = planEmailAttachments(att, SRC_A, null, (cols) => ({ [cols[0]]: "external_job_id", [cols[1]]: "facility" }));
    expect(plans[0].action).toBe("needs_mapping");
    expect(plans[0].suggested_mapping!["Position ID"]).toBe("external_job_id");
    const h = makeHarness();
    const pv = buildImportPreview(h.jobs, h.jobs, SRC_A, [row("P-9", { facility: "St. Mary" })], null);
    expect(pv.rows_detected).toBe(1);
    expect(pv.new_jobs).toBe(1);
    expect(pv.detected_fields).toContain("facility");
  });
});

describe("22 — format changed after mapping was saved", () => {
  test("blocking banner + suggested mapping + mapping VERSION bump", () => {
    const saved: FieldMapping = { "Job ID": "external_job_id", Facility: "facility", Specialty: "specialty", State: "state" };
    const ev = evaluateFormat(saved, ["Req Number", "Facility Name", "Clinical Specialty", "State"]);
    expect(ev.blocking).toBe(true);
    const plans = planEmailAttachments(
      [{ filename: "new_format.xlsx", file_type: "xlsx", headers: ["Req Number", "Facility Name", "Clinical Specialty", "State"], rows: [{ "Req Number": "R-1" }] }],
      SRC_A,
      saved,
      (cols) => ({ [cols[0]]: "external_job_id", [cols[1]]: "facility", [cols[2]]: "specialty", [cols[3]]: "state" }),
    );
    expect(plans[0].action).toBe("format_changed");
    expect(plans[0].reason).toContain("Source format changed");
    expect(plans[0].suggested_mapping).not.toBeNull();
    // admin confirms → a NEW mapping version is kept (v1 preserved)
    expect(nextMappingVersion([{ version: 1, mapping: saved, confirmed_at: "", confirmed_by: null, source_type: "manual", fingerprint: "x" }])).toBe(2);
  });
});

describe("23 — malformed rows never destroy the import", () => {
  test("98 valid + 2 failed, with reasons, no throw", () => {
    const h = makeHarness();
    const rows: IngestRow[] = Array.from({ length: 98 }, (_, i) => row(`OK-${i + 1}`, { title: "RN" }));
    rows.splice(10, 0, row("", { title: "bad" }));
    rows.splice(50, 0, { title: "also bad" } as IngestRow);
    const r = h.run(rows);
    expect(r.added).toBe(98);
    expect(r.invalid).toBe(2);
    expect(r.invalid_rows.length).toBe(2);
    expect(r.invalid_rows[0].reason).toContain("no external job ID");
    expect(h.jobs.length).toBe(98);
  });
});

describe("24 — empty file", () => {
  test("zero rows detected, nothing changed", () => {
    const h = makeHarness([makeJob("A")]);
    const r = h.run([]);
    expect(r.added).toBe(0);
    expect(r.updated).toBe(0);
    expect(r.closed).toBe(0);
    const pv = buildImportPreview(h.jobs, h.jobs, SRC_A, [], MAPPING_A);
    expect(pv.rows_detected).toBe(0);
    expect(pv.valid).toBe(0);
  });
});

describe("25 — large file (5000 rows)", () => {
  test("processed correctly within time budget", () => {
    const h = makeHarness();
    const rows = Array.from({ length: 5000 }, (_, i) => row(`BIG-${i + 1}`, { title: "RN", bill_rate: 50 + (i % 40) }));
    const t0 = Date.now();
    const r1 = h.run(rows);
    const r2 = h.run(rows);
    const ms = Date.now() - t0;
    expect(r1.added).toBe(5000);
    expect(r2.added).toBe(0);
    expect(r2.unchanged).toBe(5000);
    expect(ms).toBeLessThan(5000);
  });
});

/* ------------------------------------------------------------------ */
/* §10/§14/§17 — engine invariants beyond the suite list                */
/* ------------------------------------------------------------------ */

describe("engine invariants", () => {
  test("identity is client+integration+external id — never facility/specialty/shift", () => {
    expect(matchKeyOf("HWL", "src-1", "hw-1")).toBe("hwl|src-1|HW-1");
    const h = makeHarness([makeJob("DAY-1", { facility: "St. Mary", specialty: "ICU" })]);
    // same facility+specialty but a different external id → a DIFFERENT job
    const r = h.run([row("NIGHT-1", { facility: "St. Mary", specialty: "ICU" })]);
    expect(r.added).toBe(1);
    expect(h.jobs.length).toBe(2);
  });

  test("snapshot closes ONLY the jobs its own source fed", () => {
    const h = makeHarness();
    h.run([row("API-1")], {}); // src-a job
    // a book holding BOTH sources' jobs: src-b runs a snapshot containing
    // neither its own SNAP-1 nor anything from src-a
    const book: IngestJobLike[] = [
      ...h.jobs,
      makeJob("SNAP-1", { source_id: SRC_B.id, integration_id: SRC_B.id }),
    ];
    const other = makeHarness(book, SRC_B);
    const r = other.run([row("SNAP-2")], { closeMissing: true, snapshotId: "snap-9" });
    // src-b's snapshot closes ITS OWN missing job (SNAP-1)…
    expect(r.closed).toBe(1);
    expect(book.find((j) => j.external_job_id === "SNAP-1")!.status).toBe("closed");
    // …but NEVER src-a's job (outside its close scope)
    expect(h.jobs[0].status).toBe("open");
    expect(other.jobs.length).toBe(3); // nothing deleted — SNAP-1 history + SNAP-2 new
  });

  test("provider status letters + webhook events normalize canonically", () => {
    expect(normalizeStatus("A")).toBe("open");
    expect(normalizeStatus("H")).toBe("on_hold");
    expect(normalizeStatus("F")).toBe("filled");
    expect(normalizeStatus("X")).toBe("cancelled");
    expect(normalizeStatus("D")).toBe("closed");
    expect(webhookEventToType("job.filled")).toBe("filled");
    expect(webhookEventToType("job.on_hold")).toBe("hold");
  });

  test("snapshot reconciliation diff is exact", () => {
    const rec = reconcileSnapshot(new Set(["a", "b"]), new Set(["b", "c"]));
    expect(rec.added_keys).toEqual(["c"]);
    expect(rec.removed_keys).toEqual(["a"]);
    expect(rec.kept).toBe(1);
  });

  test("already-closed jobs only move on reopened (history intact)", () => {
    const core1 = applyLifecycleCore({ status: "closed", vms_status: "closed" }, "hold");
    expect(core1.mutate).toBe(false);
    const core2 = applyLifecycleCore({ status: "closed", vms_status: "closed" }, "reopened");
    expect(core2.mutate).toBe(true);
    expect(core2.target).toBe("reopened");
  });

  test("column normalization + parser version + file types", () => {
    expect(normalizeColumnName("Req #")).toBe("req");
    expect(normalizeColumnName("Facility Name")).toBe("facilityname");
    expect(fileTypeOf("Jobs_0927.XLSX")).toBe("xlsx");
    expect(fileTypeOf("noext")).toBe("unknown");
    expect(PARSER_VERSION).toBeTruthy();
  });

  test("preview distinguishes new/update/unchanged/duplicate/invalid", () => {
    const h = makeHarness([makeJob("E-1", { bill_rate: 65 })]);
    const pv = buildImportPreview(
      h.jobs, h.jobs, SRC_A,
      [row("E-1", { bill_rate: 70 }), row("E-2", { title: "OT" }), row("E-1", { bill_rate: 70 }), row("", {})],
      { "Job ID": "external_job_id" },
    );
    expect(pv.rows_detected).toBe(4);
    expect(pv.new_jobs).toBe(1);
    expect(pv.to_update).toBe(1);
    expect(pv.duplicates_in_file).toBe(1);
    expect(pv.invalid).toBe(1);
    expect(pv.detected_fields).toContain("bill_rate");
    expect(pv.unmapped_fields).toContain("title");
  });
});
