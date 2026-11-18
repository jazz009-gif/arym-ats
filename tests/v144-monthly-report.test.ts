/**
 * v144 — MONTHLY FUNNEL REPORT ACCEPTANCE TESTS (mock-db level)
 *
 * The user's own monthly report sheet (the recruiter-report screenshot) is now
 * a live report: the Recruiter report / Manager report tabs + their CSV exports
 * render one row per month (trailing 12, newest first) + a Grand Total with the
 * sheet's exact columns — Month · Total External Submissions · Total Offers
 * Received · Offers Accepted · Backout-Offer Candidate / Process / Client ·
 * Total Start · GP $ · Total Early Termination · Assignment Completed · Total
 * Ends · TOA · Incentive (As per payout month).
 *
 * Covered here:
 *   1. Shape — 12 monthly rows + Grand Total, every sheet column present,
 *      month labels newest-first (current month on top), notes ship.
 *   2. Honesty — Backout · Process, TOA and Incentive are NULL (not invented),
 *      GP $ is null SERVER-side without the Deal Sheets permission and a
 *      number with it.
 *   3. Event flow through the REAL stage flow — a NEW submission moved
 *      APPROVED → OFFER bumps the current month's external submissions and
 *      offers received; acceptOffer bumps offers accepted; updateStage PLACED
 *      (no start date → created-fallback) bumps total starts; a withdrawal
 *      lands in Backout-Offer Candidate; a client rejection lands in
 *      Backout-Offer Client.
 *   4. Grand Total reconciles — it is the exact sum of the 12 rows.
 *   5. Filters — the recruiter lens narrows the monthly rows server-side.
 *   6. Access — a plain recruiter still gets 403 (view_reports gate unchanged).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142/v143), and bun runs each test file in
 * its own process — the seed-state mutations here never leak into other suites.
 */

import { describe, test, expect, beforeAll } from "bun:test";

// ---- localStorage shim (must run before the mock-db import) --------------
const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (LS.has(k) ? (LS.get(k) as string) : null),
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

let mockApi: any;

beforeAll(async () => {
  const db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
  mockApi.auth.login("admin@example.com", "x");
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const loginSecondary = () => mockApi.auth.login("secondary@example.com", "x");
const loginRecruiter = () => mockApi.auth.login("recruiter@example.com", "x");

const COLS = [
  "ext_submissions", "offers_received", "offers_accepted",
  "backout_candidate", "backout_process", "backout_client",
  "total_starts", "gp", "early_term", "completed", "total_ends", "toa", "incentive",
] as const;

// ==================== 1. SHAPE ====================

describe("v144 monthly report — shape", () => {
  test("12 monthly rows newest-first + a Grand Total with every sheet column", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    expect(r.monthly).toBeDefined();
    expect(r.monthly.rows.length).toBe(12);
    // newest first: row 0 is the CURRENT month, row 11 is 11 months back
    const now = new Date();
    const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    expect(r.monthly.rows[0].key).toBe(keyOf(now));
    const back = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    expect(r.monthly.rows[11].key).toBe(keyOf(back));
    // labels look like the sheet: "MMM-YY"
    expect(r.monthly.rows[0].label).toMatch(/^[A-Z][a-z]{2}-\d{2}$/);
    expect(r.monthly.total.label).toBe("Grand Total");
    for (const row of [...r.monthly.rows, r.monthly.total]) {
      for (const k of COLS) expect(k in row).toBe(true);
    }
    expect(r.monthly.notes.length).toBeGreaterThan(0);
  });

  test("Grand Total is the exact sum of the 12 rows (every column)", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    for (const k of ["ext_submissions", "offers_received", "offers_accepted", "backout_candidate", "backout_client", "total_starts", "early_term", "completed", "total_ends"]) {
      expect(r.monthly.total[k]).toBe(r.monthly.rows.reduce((n: number, row: any) => n + row[k], 0));
    }
  });

  test("not-tracked columns are null, never invented numbers", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    for (const row of [...r.monthly.rows, r.monthly.total]) {
      expect(row.backout_process).toBeNull();
      expect(row.toa).toBeNull();
      expect(row.incentive).toBeNull();
    }
    expect(r.monthly.notes.join(" ")).toContain("TOA");
    expect(r.monthly.notes.join(" ")).toContain("Incentive");
  });
});

// ==================== 2. EVENT FLOW ====================

describe("v144 monthly report — the real stage flow feeds the current month", () => {
  test("approve → offer → accept each move their column on a fresh submission", () => {
    loginAdmin();
    const r0 = mockApi.admin.reports({ period: "today" });
    const b0 = r0.monthly.rows[0];
    const jobs = mockApi.jobs.list({}).items;

    // a FRESH candidate + submission — deterministic, no seed dependency
    const c1 = mockApi.candidates.create({ first_name: "Flow", last_name: "One", email: "flow.one@test.local", phone: "5550101", profession: "RN", specialty: "ICU" } as any);
    const s1 = mockApi.submissions.create(c1.id, jobs[0].id);
    mockApi.submissions.updateStage(s1.id, "APPROVED");
    const a1 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    expect(a1.ext_submissions).toBe(b0.ext_submissions + 1);

    mockApi.submissions.updateStage(s1.id, "OFFER");
    const a2 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    expect(a2.offers_received).toBe(a1.offers_received + 1);

    // offer ACCEPTED — acceptOffer writes the dated "Offer accepted" note
    mockApi.submissions.acceptOffer(s1.id);
    const a3 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    expect(a3.offers_accepted).toBe(a2.offers_accepted + 1);
    // acceptOffer sets start_date = +14 days: the start lands in the CURRENT
    // month or the next one — assert whichever the calendar honestly gives
    const acc = new Date(Date.now() + 14 * 86400000);
    const nowD = new Date();
    const sameMonth = acc.getMonth() === nowD.getMonth() && acc.getFullYear() === nowD.getFullYear();
    expect(a3.total_starts).toBe(a2.total_starts + (sameMonth ? 1 : 0));
  });

  test("a withdrawal = Backout · Candidate; a client rejection = Backout · Client", () => {
    loginAdmin();
    const jobs = mockApi.jobs.list({}).items;

    // withdrawal — dated "Submission withdrawn" note lands in Backout · Candidate
    const c2 = mockApi.candidates.create({ first_name: "Flow", last_name: "Two", email: "flow.two@test.local", phone: "5550102", profession: "RN", specialty: "ICU" } as any);
    const s2 = mockApi.submissions.create(c2.id, jobs[1].id);
    mockApi.submissions.updateStage(s2.id, "APPROVED");
    const b4 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    mockApi.submissions.withdraw(s2.id, "Candidate pulled back — v144 monthly test");
    const a4 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    expect(a4.backout_candidate).toBe(b4.backout_candidate + 1);

    // client rejection — stage-move → Rejected note lands in Backout · Client
    const c3 = mockApi.candidates.create({ first_name: "Flow", last_name: "Three", email: "flow.three@test.local", phone: "5550103", profession: "RN", specialty: "ICU" } as any);
    const s3 = mockApi.submissions.create(c3.id, jobs[2].id);
    mockApi.submissions.updateStage(s3.id, "APPROVED");
    const b5 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    mockApi.submissions.updateStage(s3.id, "REJECTED");
    const a5 = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    expect(a5.backout_client).toBe(b5.backout_client + 1);
  });

  test("a PLACED move on a start_date-less submission counts as a start (created fallback)", () => {
    loginAdmin();
    const before = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    const jobs = mockApi.jobs.list({}).items;
    const j = jobs.find((x: any) => x.status === "open") || jobs[0];
    mockApi.jobs.update(j.id, { start_date: null });
    const c = mockApi.candidates.create({ first_name: "Fall", last_name: "Back", email: "fall.back@test.local", phone: "5550104", profession: "RN", specialty: "ICU" } as any);
    const s = mockApi.submissions.create(c.id, j.id);
    expect(s.start_date).toBeNull();
    mockApi.submissions.updateStage(s.id, "APPROVED");
    mockApi.submissions.updateStage(s.id, "PLACED");
    const after = mockApi.admin.reports({ period: "today" }).monthly.rows[0];
    expect(after.total_starts).toBe(before.total_starts + 1);
    // ends columns unchanged — no termination/completion event was recorded
    expect(after.total_ends).toBe(before.total_ends);
  });
});

// ==================== 3. FINANCIAL GATING ====================

describe("v144 monthly report — GP $ rides the Deal Sheets permission", () => {
  test("without the permission gp is null SERVER-side (every row + total)", () => {
    loginAdmin();
    mockApi.admin.setPermission("secondary_admin", "view_deal_sheets", false);
    loginSecondary();
    const r = mockApi.admin.reports({ period: "today" });
    expect(r.financials_allowed).toBe(false);
    for (const row of [...r.monthly.rows, r.monthly.total]) {
      expect(row.gp).toBeNull();
    }
    loginAdmin();
    mockApi.admin.resetPermissions();
    loginAdmin();
  });

  test("with the permission gp is a number (the seeded sheets were saved this month)", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    expect(r.financials_allowed).toBe(true);
    expect(typeof r.monthly.rows[0].gp).toBe("number");
    expect(r.monthly.rows[0].gp).toBeGreaterThan(0);
    expect(r.monthly.total.gp).toBeGreaterThan(0);
  });
});

// ==================== 4. FILTERS + ACCESS ====================

describe("v144 monthly report — lens + access", () => {
  test("the recruiter filter narrows the monthly rows server-side", () => {
    loginAdmin();
    const all = mockApi.admin.reports({ period: "today" });
    const rec = all.options.recruiters.find((r: any) => r.name === "Riya Recruiter");
    expect(rec).toBeTruthy();
    const filtered = mockApi.admin.reports({ period: "today", recruiter_id: rec.id });
    const sum = (rows: any[], k: string) => rows.reduce((n, r) => n + r[k], 0);
    expect(sum(filtered.monthly.rows, "ext_submissions")).toBeLessThanOrEqual(sum(all.monthly.rows, "ext_submissions"));
    expect(sum(filtered.monthly.rows, "total_starts")).toBeLessThanOrEqual(sum(all.monthly.rows, "total_starts"));
  });

  test("a plain recruiter still cannot read the reports (403, gate unchanged)", () => {
    loginRecruiter();
    expect(() => mockApi.admin.reports({ period: "today" })).toThrow();
    loginAdmin();
  });
});
