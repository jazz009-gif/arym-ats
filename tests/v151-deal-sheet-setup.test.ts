/**
 * v151 — "DEAL SHEET CALCULATION" — the calculation upgrades
 *
 * "gm% floor hata de … GM% target bs · orientation bhi dena, recruiter add
 * karega · CA ki calculation alag hoti h — 8hr tak regular uske baad OT ·
 * har state ka minimum wage se zyada hona chahiye · gsa se lodging housing
 * dono sahi krna, jo jo milte rahe wo add krdo database me"
 *
 * Covered (backend):
 *   1. CALIFORNIA OVERTIME — overtime_rule "ca_daily_8": the first 8 hours
 *      of each work day are regular, everything beyond is OT — the split
 *      moves on BOTH sides (worker pay AND the client bill); total hours
 *      never change; the default "weekly_40" keeps every earlier number.
 *   2. STATE MINIMUM WAGE — state_min_wage below the W-2 pay is a GAP (the
 *      sheet shows Incomplete, never a fake margin) and belowMinWage rides
 *      the result; the JOBS calculator serves the org's per-state wage.
 *   3. ORIENTATION DEFAULT — the org's orientation_hours_default + overtime
 *      rule flow into the job's deal-sheet defaults (the recruiter fills the
 *      real hours per sheet — "recruiter add karega").
 *   4. THE GSA RATE DATABASE — addGsaZipOverride persists found rates ("jo
 *      jo milte rahe wo add krdo database me"); lookups hit the database
 *      FIRST, then the shipped static tiers; removal falls back cleanly.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v150). bun runs every file in ONE process —
 * every test restores whatever it touches.
 */

import { describe, test, expect, beforeAll } from "bun:test";

// ---- localStorage shim (must run before the imports) ----------------------
const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (LS.has(k) ? (LS.get(k) as string) : null),
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

const { dealCalcResult, DEAL_CALC_DEFAULTS } = await import("../src/lib/deal-calc");
const gsa = await import("../src/lib/gsa-zip");
let db: any;
let mockApi: any;
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");

// The org's worked sheet (BR $63 / pay $17.90 / 40h / 26 wks) — the v145 base
const SHEET = { ...DEAL_CALC_DEFAULTS };

// ==================== 1. CALIFORNIA OVERTIME ====================

describe("v151 deal-calc — California overtime: 8hr/day regular, baad OT", () => {
  test('the default "weekly_40" rule keeps every earlier number EXACT', () => {
    const r = dealCalcResult({ ...SHEET, overtime_rule: "weekly_40" });
    expect(r.weeklyW2).toBeCloseTo(17.9 * 40, 6);
    expect(r.weeklyOtPay).toBe(0);
    expect(r.grossProfit).toBeCloseTo(9218.848, 3);
  });

  test("CA: 45 regular hours over 5 days re-split to 40 regular + 5 OT — pay AND bill", () => {
    // 45 guaranteed hours, no separate OT entered, 5 work days → cap = 40
    const r = dealCalcResult({ ...SHEET, ot_eligible: true, overtime_rule: "ca_daily_8", working_days_per_week: 5, guaranteed_hours: 45 });
    expect(r.weeklyW2).toBeCloseTo(17.9 * 40, 6); // regular capped at 8×5
    expect(r.weeklyOtPay).toBeCloseTo(17.9 * 1.5 * 5, 6); // the 5 extra hours pay OT
    expect(r.totalHours).toBe(45 * 26); // the total never changes
    // the BILL re-splits too — the client owes OT past 8 hours/day
    expect(r.grossBillings).toBeCloseTo(63 * 40 * 26, 6);
    expect(r.otBillings).toBeCloseTo(63 * 1.5 * 5 * 26, 6);
    expect(r.revenue).toBeCloseTo(r.grossBillings + r.otBillings - (r.grossBillings + r.otBillings) * 0.01, 6);
  });

  test("CA: a total inside the cap behaves exactly like the weekly rule", () => {
    // SAME working days on both sides — working days also drive the stipend
    // math, so only the overtime rule may differ between the two runs
    const a = dealCalcResult({ ...SHEET, overtime_rule: "weekly_40", working_days_per_week: 5 });
    const b = dealCalcResult({ ...SHEET, overtime_rule: "ca_daily_8", working_days_per_week: 5 });
    expect(b.weeklyW2).toBeCloseTo(a.weeklyW2, 6);
    expect(b.weeklyOtPay).toBeCloseTo(a.weeklyOtPay, 6);
    expect(b.grossProfit).toBeCloseTo(a.grossProfit, 6);
  });

  test("CA: with more days the cap widens (6 days → 48 regular)", () => {
    const r = dealCalcResult({ ...SHEET, ot_eligible: true, overtime_rule: "ca_daily_8", working_days_per_week: 6, guaranteed_hours: 50 });
    expect(r.weeklyW2).toBeCloseTo(17.9 * 48, 6);
    expect(r.weeklyOtPay).toBeCloseTo(17.9 * 1.5 * 2, 6);
  });
});

// ==================== 2. STATE MINIMUM WAGE ====================

describe("v151 deal-calc — har state ka minimum wage se zyada hona chahiye", () => {
  test("pay BELOW the state wage is a GAP — Incomplete, never a fake margin", () => {
    const r = dealCalcResult({ ...SHEET, state_min_wage: 20 });
    expect(r.belowMinWage).toBe(true);
    expect(r.complete).toBe(false);
    expect(r.gaps.join(" ")).toContain("state minimum wage");
    expect(r.gaps.join(" ")).toContain("$17.90");
    expect(r.gaps.join(" ")).toContain("$20.00");
  });

  test("pay ABOVE the state wage is clean (and 0 = no wage on file)", () => {
    const ok = dealCalcResult({ ...SHEET, state_min_wage: 15 });
    expect(ok.belowMinWage).toBe(false);
    expect(ok.complete).toBe(true);
    const none = dealCalcResult({ ...SHEET });
    expect(none.belowMinWage).toBe(false);
  });

  test("the JOBS calculator serves the org's per-state wage (state beats override beats $8)", () => {
    loginAdmin();
    // hermetic: earlier test files create jobs (newest-first), so items[0]
    // can be a job WITHOUT a state — pick one that has one, or the state key
    // and the calculator's read diverge ("CA" fallback vs the job's "")
    const job = mockApi.jobs.list({}).items.find((j: any) => j.state) || mockApi.jobs.list({}).items[0];
    expect(job).toBeTruthy();
    const st = String(job.state || "CA").toUpperCase().slice(0, 2);
    db.updateDealSheetSettings({ state_min_wages: { [st]: 22 } } as any);
    const d = mockApi.jobs.dealSheet(job.id);
    expect(d.min_wage).toBe(22);
    // v153 — an EMPTY table reads the 2026 seeds, so "no wage for the state"
    // is tested with a table that simply doesn't hold this state: the org
    // override → else the legacy floor.
    db.updateDealSheetSettings({ state_min_wages: { ZZ: 5 }, minimum_wage_override: 12 } as any);
    expect(mockApi.jobs.dealSheet(job.id).min_wage).toBe(12);
    db.updateDealSheetSettings({ state_min_wages: { ZZ: 5 }, minimum_wage_override: null } as any);
    expect(mockApi.jobs.dealSheet(job.id).min_wage).toBe(8);
    // v153 — the empty table itself now seeds the 2026 rate for the state.
    db.updateDealSheetSettings({ state_min_wages: {}, minimum_wage_override: null } as any);
    const seed2026 = (db as any).STATE_MIN_WAGES_2026[st];
    if (seed2026) expect(mockApi.jobs.dealSheet(job.id).min_wage).toBe(seed2026);
    db.updateDealSheetSettings({ state_min_wages: {} } as any);
  });
});

// ==================== 3. ORIENTATION DEFAULT + OVERTIME RULE ====================

describe("v151 — the org's orientation default and overtime rule ride the job's deal sheet", () => {
  test("orientation_hours_default + overtime_rule flow into the job defaults", () => {
    loginAdmin();
    db.updateDealSheetSettings({ orientation_hours_default: 12, overtime_rule: "ca_daily_8" } as any);
    const job = mockApi.jobs.list({}).items[0];
    const d = mockApi.jobs.dealSheet(job.id);
    expect(d.orientation_hours_default).toBe(12); // the recruiter fills the real hours per sheet
    expect(d.overtime_rule).toBe("ca_daily_8");
    db.updateDealSheetSettings({ orientation_hours_default: 0, overtime_rule: "weekly_40" } as any);
  });
});

// ==================== 4. THE GSA RATE DATABASE ====================

describe("v151 GSA — jo jo milte rahe wo add krdo database me", () => {
  test("a found rate persists and the lookup hits the database FIRST", () => {
    const before = gsa.lookupGsaByZip("99950");
    expect(before.source).not.toBe("zip"); // nothing on file yet — a fallback tier answers
    const entry = gsa.addGsaZipOverride("99950", 140, 85, "Test City, TX");
    expect(entry.zip).toBe("99950");
    const hit = gsa.lookupGsaByZip("99950");
    expect(hit.source).toBe("zip");
    expect(hit.lodging).toBe(140);
    expect(hit.meals).toBe(85);
    expect(hit.area).toBe("Test City, TX");
    // persisted — a fresh list sees it
    expect(gsa.listGsaZipDb().some((r: any) => r.zip === "99950")).toBe(true);
    gsa.removeGsaZipOverride("99950");
    expect(gsa.lookupGsaByZip("99950").source).not.toBe("zip");
  });

  test("a database rate WINS over the shipped static tier, and the shipped rates seed the database", () => {
    // Houston's static FY2026 rate — the seeded database answers it as "zip"
    const h = gsa.lookupGsaByZip("77002");
    expect(h.source).toBe("zip");
    expect(h.lodging).toBe(128);
    // the admin's newer number overrides the shipped one
    gsa.addGsaZipOverride("77002", 150, 90, "Houston, TX (updated)");
    expect(gsa.lookupGsaByZip("77002").lodging).toBe(150);
    gsa.removeGsaZipOverride("77002");
    expect(gsa.lookupGsaByZip("77002").lodging).toBe(128); // static tier is back
  });

  test("garbage is rejected: a bad ZIP throws, negatives clamp", () => {
    expect(() => gsa.addGsaZipOverride("12", 100, 80)).toThrow();
    const e = gsa.addGsaZipOverride("88888", -5, -1);
    expect(e.lodging).toBe(0);
    expect(e.meals).toBe(0);
    gsa.removeGsaZipOverride("88888");
  });
});
