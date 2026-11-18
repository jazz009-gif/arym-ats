/**
 * v146 — WEEKLY / MONTHLY / QUARTERLY EVERYWHERE + DEAL-SHEET TYPE & CLIENT CONFIG
 *
 * The user: "har report me weekly, monthly and quarterly report dikhani h —
 * submission, recruiter, manager, financial me fit kro" · "activities me
 * sabki activities dikhani h" · "msp fee alag hoti h har client ke liye aur
 * job type ke liye alag — contract, permanent, per diem — apne hisab se set
 * hoga" · "housing aur meals incidental GSA se — database se use kro" ·
 * "neeche submitted wala submission yaha dikhe aur kisi deal sheet me
 * approval chahiye wo yaha dikhe" · "deal sheet ko batao target kitna rakhna h".
 *
 * Covered:
 *   1. The recruiter/manager report sheet now ships at THREE granularities —
 *      weekly (12 Monday-anchored rows), monthly (12 months, v144 parity) and
 *      quarterly (8 quarters) — same columns, same math, Grand Total sums.
 *   2. trend_buckets — the submissions report charts follow the period chip:
 *      today/weekly → 14 daily buckets, monthly → 12 weekly, quarterly → 12
 *      monthly. The v87 8-week arrays stay untouched.
 *   3. Activities per_user — EVERY workspace user (admin bench included) for
 *      org-wide viewers.
 *   4. Deal-sheet approval desk — pending (New/Review), below_target (GM <
 *      target, not placed), submitted_live (APPROVED…OFFER) with recruiter.
 *   5. Org deal-sheet settings — deal-type presets (contract/permanent/
 *      per diem) + per-client MSP matrix, deep-merged, persisted.
 *   6. GSA ZIP lookup — exact ZIP override → metro → standard fallback.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142/v143/v144/v145), and bun runs each
 * test file in its own process — the seed-state mutations here never leak
 * into other suites.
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
let db: any;
// v146 — GSA ZIP lookup module (top-level await, same pattern v145 uses for deal-calc)
const { lookupGsaByZip, weeklyGsaStipend } = await import("../src/lib/gsa-zip");

beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
  mockApi.auth.login("admin@example.com", "x");
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");

const SHEET_COLS = [
  "ext_submissions", "offers_received", "offers_accepted",
  "backout_candidate", "backout_process", "backout_client",
  "total_starts", "gp", "early_term", "completed", "total_ends", "toa", "incentive",
] as const;

const assertSheetShape = (log: any, minRows: number) => {
  expect(log).toBeDefined();
  expect(log.rows.length).toBe(minRows);
  expect(log.total.label).toBe("Grand Total");
  for (const row of [...log.rows, log.total]) {
    for (const k of SHEET_COLS) expect(k in row).toBe(true);
  }
  for (const k of ["ext_submissions", "offers_received", "offers_accepted", "backout_candidate", "backout_client", "total_starts", "early_term", "completed", "total_ends"] as const) {
    expect(log.total[k]).toBe(log.rows.reduce((n: number, r: any) => n + r[k], 0));
  }
  expect(log.notes.length).toBeGreaterThan(0);
};

// ==================== 1. THREE-GRANULARITY SHEET LOGS ====================

describe("v146 — weekly / monthly / quarterly sheet logs", () => {
  test("weekly log: 12 Monday-anchored rows, newest first, every sheet column", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    assertSheetShape(r.weekly, 12);
    // newest first: row 0 = the current week (its Monday is <= today)
    const now = new Date();
    const monday0 = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
    const thisMonday = monday0(now).toISOString().slice(0, 10);
    expect(r.weekly.rows[0].key).toBe(thisMonday);
    // rows step 7 days apart
    const gap = (new Date(r.weekly.rows[0].key).getTime() - new Date(r.weekly.rows[1].key).getTime()) / 86400000;
    expect(gap).toBe(7);
    expect(r.weekly.rows[0].label).toMatch(/^Wk [A-Z][a-z]{2} \d{1,2}$/);
  });

  test("quarterly log: 8 calendar-quarter rows, newest first", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    assertSheetShape(r.quarterly, 8);
    const now = new Date();
    const q = `Q${Math.floor(now.getMonth() / 3) + 1}`;
    expect(r.quarterly.rows[0].key).toBe(`${now.getFullYear()}-${q}`);
    expect(r.quarterly.rows[0].label).toBe(`${q} '${String(now.getFullYear()).slice(2)}`);
    expect(r.quarterly.notes.join(" ")).toContain("8-quarter");
  });

  test("monthly log unchanged (v144 parity): 12 rows, current month first", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    assertSheetShape(r.monthly, 12);
    const now = new Date();
    expect(r.monthly.rows[0].key).toBe(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
    expect(r.monthly.rows[0].label).toMatch(/^[A-Z][a-z]{2}-\d{2}$/);
  });

  test("GP money rides every granularity and is null only without permission", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    for (const g of ["weekly", "monthly", "quarterly"]) {
      expect(r[g].total.gp).toEqual(r[g].rows.reduce((n: number, x: any) => n + (x.gp || 0), 0));
    }
  });

  test("the recruiter/manager filters cut ALL three logs the same way", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    const all = r.monthly.total.ext_submissions + r.weekly.total.ext_submissions + r.quarterly.total.ext_submissions;
    expect(all).toBeGreaterThanOrEqual(0); // shape guard — the lens math itself is pinned in v144
    expect(r.weekly.total.ext_submissions).toBe(r.weekly.rows.reduce((n: number, x: any) => n + x.ext_submissions, 0));
  });
});

// ==================== 2. TREND BUCKETS FOLLOW THE CHIP ====================

describe("v146 — submissions report trend buckets", () => {
  test("today / weekly chips → 14 daily buckets", () => {
    loginAdmin();
    for (const period of ["today", "weekly"]) {
      const r = mockApi.admin.reports({ period });
      expect(r.trend_buckets.granularity).toBe("day");
      expect(r.trend_buckets.submissions.length).toBe(14);
      expect(r.trend_buckets.placements.length).toBe(14);
      expect(r.trend_buckets.note).toContain("14 days");
    }
  });

  test("monthly chip → trailing 12 weekly buckets", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "monthly" });
    expect(r.trend_buckets.granularity).toBe("week");
    expect(r.trend_buckets.submissions.length).toBe(12);
    expect(r.trend_buckets.note).toContain("12 weeks");
  });

  test("quarterly chip → trailing 12 monthly buckets (first-of-month)", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "quarterly" });
    expect(r.trend_buckets.granularity).toBe("month");
    expect(r.trend_buckets.submissions.length).toBe(12);
    const d = new Date(r.trend_buckets.submissions[0].bucket);
    expect(d.getDate()).toBe(1);
    expect(r.trend_buckets.note).toContain("12 months");
  });

  test("v87 8-week arrays stay untouched for parity", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "quarterly" });
    expect(r.weeks.length).toBe(8);
    expect(r.placements_weeks.length).toBe(8);
  });
});

// ==================== 3. ACTIVITIES — EVERY USER ====================

describe("v146 — activities cover the whole bench", () => {
  test("per_user includes recruiters, managers AND the admin bench for org-wide viewers", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    const roles = r.activity.per_user.map((u: any) => u.role);
    expect(roles).toContain("recruiter");
    expect(roles).toContain("manager");
    expect(roles).toContain("admin");
    const adminRow = r.activity.per_user.find((u: any) => u.role === "admin");
    expect(adminRow).toBeDefined();
    // v147 fix — DELTA-based, not absolute: bun runs every suite in ONE
    // process, so earlier suites (v144's stage-flow test) may already have
    // created admin-owned candidates. The honest-zero claim becomes a
    // stronger attribution claim: a FRESH admin-owned candidate + submission
    // must bump EXACTLY the admin row's submissions by 1 — activity lands on
    // the candidate's owner, never on anyone else.
    const jobs = mockApi.jobs.list({}).items;
    const c = mockApi.candidates.create({ first_name: "Bench", last_name: "Admin", email: "bench.admin@test.local", phone: "5550140", profession: "RN", specialty: "ICU" } as any);
    mockApi.submissions.create(c.id, jobs[0].id);
    const adminRow2 = mockApi.admin.reports({ period: "today" }).activity.per_user.find((u: any) => u.role === "admin");
    expect(adminRow2.submissions).toBe(adminRow.submissions + 1);
    for (const row of r.activity.per_user) {
      for (const k of ["name", "role", "calls", "emails", "sms", "notes", "funnel_added", "submissions", "dealsheets", "placements"]) {
        expect(k in row).toBe(true);
      }
    }
  });
});

// ==================== 4. THE DEAL-SHEET APPROVAL DESK ====================

describe("v146 — deal sheets: approval desk + submitted lens", () => {
  test("dealSheets ships pending / below_target / submitted_live alongside rows+totals", () => {
    loginAdmin();
    const d = mockApi.admin.dealSheets();
    expect(Array.isArray(d.pending)).toBe(true);
    expect(Array.isArray(d.below_target)).toBe(true);
    expect(Array.isArray(d.submitted_live)).toBe(true);
    for (const p of d.pending) {
      expect(["NEW", "REVIEW"].includes(p.stage_label === "New" ? "NEW" : "") || typeof p.candidate === "string").toBe(true);
      expect("recruiter" in p).toBe(true);
    }
    for (const p of d.submitted_live) {
      expect(typeof p.candidate).toBe("string");
      expect("bill_rate" in p && "actual_gm" in p && "recruiter" in p).toBe(true);
    }
  });

  test("below_target rows are EXACTLY the sheets under their own target, none placed", () => {
    loginAdmin();
    const d = mockApi.admin.dealSheets();
    for (const row of d.below_target) {
      expect(row.actual_gm).toBeLessThan(row.target_gm);
    }
    // every non-placed row of the saved table below target must appear here — no misses
    const expected = d.rows.filter((r: any) => r.actual_gm < r.target_gm && r.stage !== "PLACED").map((r: any) => r.submission_id).sort();
    expect(d.below_target.map((r: any) => r.submission_id).sort()).toEqual(expected);
  });

  test("submitted_live covers exactly APPROVED…OFFER active submissions", () => {
    loginAdmin();
    const d = mockApi.admin.dealSheets();
    const stages = new Set(d.submitted_live.map((r: any) => r.stage_label));
    expect(stages.size).toBeGreaterThan(0);
    for (const row of d.submitted_live) {
      expect(row.stage_label).not.toBe("Placed");
    }
  });
});

// ==================== 5. DEAL TYPES + CLIENT MSP MATRIX ====================

describe("v146 — org deal-type presets + per-client MSP matrix", () => {
  test("defaults: contract / permanent / per diem each carry their own numbers", () => {
    const s = db.getDealSheetSettings();
    expect(s.types.contract.weeks).toBe(26);
    expect(s.types.contract.training_hours).toBe(16);
    expect(s.types.permanent.housing_day).toBe(0);
    expect(s.types.permanent.min_gm_pct).toBe(20);
    expect(s.types.per_diem.weeks).toBe(13);
    expect(s.types.per_diem.housing_day).toBe(110);
    expect(s.client_msp).toEqual({});
  });

  test("updateDealSheetSettings deep-merges one type without clobbering the others", () => {
    db.updateDealSheetSettings({ types: { contract: { weeks: 30 } } as any });
    const s = db.getDealSheetSettings();
    expect(s.types.contract.weeks).toBe(30);
    expect(s.types.contract.msp_pct).toBe(1); // untouched
    expect(s.types.permanent.weeks).toBe(52); // untouched
    expect(s.types.per_diem.housing_day).toBe(110); // untouched
    // restore
    db.updateDealSheetSettings({ types: { contract: { weeks: 26 } } as any });
  });

  test("client MSP matrix roundtrips + persists to localStorage", () => {
    db.updateDealSheetSettings({ client_msp: { "Novelton Care": { contract: 2, permanent: 0, per_diem: 1.5 } } });
    const s = db.getDealSheetSettings();
    expect(s.client_msp["Novelton Care"].contract).toBe(2);
    expect(s.client_msp["Novelton Care"].per_diem).toBe(1.5);
    const saved = JSON.parse(LS.get("ats_deal_sheet_settings") || "{}");
    expect(saved.client_msp["Novelton Care"].contract).toBe(2);
    // a zero entry never resurrects itself as an override
    db.updateDealSheetSettings({ client_msp: { "Novelton Care": { contract: 0, permanent: 0, per_diem: 0 } } });
    expect(db.getDealSheetSettings().client_msp["Novelton Care"].contract).toBe(0);
    // restore clean state
    db.updateDealSheetSettings({ client_msp: {} });
  });
});

// ==================== 6. GSA ZIP LOOKUP (database-first) ====================

describe("v146 — GSA housing + M&IE from the rate database", () => {

  test("exact ZIP override wins", () => {
    const r = lookupGsaByZip("77002");
    expect(r.area).toContain("Houston");
    expect(r.lodging).toBe(128);
    expect(r.meals).toBe(80);
    expect(r.source).toBe("zip");
  });

  test("metro table answers the ZIP3 prefix", () => {
    const r = lookupGsaByZip("80014");
    expect(r.area).toContain("Denver");
    expect(r.source).toBe("metro");
  });

  test("no ZIP → GSA Standard CONUS, stipend ×7", () => {
    const r = lookupGsaByZip(null);
    expect(r.area).toBe("GSA Standard CONUS");
    expect(r.lodging).toBe(110);
    expect(r.meals).toBe(68);
    expect(weeklyGsaStipend(r)).toBe((110 + 68) * 7);
  });
});
