/**
 * v149 — ADMIN-ONLY DEAL-SHEET CALCULATION SETUP + LEAD FEE
 *
 * "dealsheet ki calculation jese gsa aur background check aur lead aur baki
 * cheeze jo important h aur wo admin hi kr sakta h" — the calculation
 * ingredients are the ADMIN's org-level setup (not per-job, not per-sheet):
 *
 *   1. deal-calc additive — the LEAD fee rides the one-time fixed-cost
 *      bucket beside BG / credentialing / drug screen; default 0 keeps
 *      every v145/v147/v148 number EXACT; $150 in → gross profit drops
 *      dollar-for-dollar, revenue untouched.
 *   2. Settings store — lead_fee roundtrips, persists, survives a partial
 *      PATCH, and normalizes garbage/negatives to 0 (nothing is invented).
 *   3. THE ADMIN WALL — PATCH /deal-sheet-settings is admin-only now:
 *      a granted-tab recruiter 403s and the setup never moves; the admin
 *      (main / super / secondary) saves through the same endpoint.
 *   4. The org setup WINS server-side — dealSheetCreate / dealSheetUpdate
 *      force the fixed costs + lead fee from the org settings, so a request
 *      body can never sneak a different BG/lead amount in (the same
 *      single-source pattern the MSP resolver already uses).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142–v148); bun runs each test file in
 * its own process so these mutations never leak.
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

const { dealCalcResult, DEAL_CALC_DEFAULTS } = await import("../src/lib/deal-calc");
let db: any;
let mockApi: any;
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const loginRecruiter = () => mockApi.auth.login("recruiter@example.com", "x");

// The org's worked sheet (BR $63 / pay $17.90 / 40h / 26 wks) — the v145 base
const SHEET = { ...DEAL_CALC_DEFAULTS };

// ==================== 1. LEAD FEE MATH (ADDITIVE) ====================

describe("v149 deal-calc — the lead fee rides the fixed-cost bucket additively", () => {
  test("default 0 → every pre-v149 number stays EXACT", () => {
    const r = dealCalcResult(SHEET);
    expect(r.fixedCostsTotal).toBe(0);
    expect(r.companyCostsTotal).toBe(0);
    expect(r.grossProfit).toBeCloseTo(9218.848, 3); // the v145 baseline
    expect(r.revenue).toBeCloseTo(64864.8, 2);
  });

  test("a $150 lead fee costs exactly $150 of gross profit — revenue untouched", () => {
    const r = dealCalcResult({ ...SHEET, lead_cost: 150 });
    expect(r.fixedCostsTotal).toBe(150);
    expect(r.companyCostsTotal).toBe(150);
    expect(r.totalCost).toBeCloseTo(55645.952 + 150, 3);
    expect(r.grossProfit).toBeCloseTo(9218.848 - 150, 3);
    expect(r.revenue).toBeCloseTo(64864.8, 2); // the client's money never moves
  });

  test("lead combines with the fixed trio — one bucket, one deduction", () => {
    const r = dealCalcResult({ ...SHEET, background_check_cost: 50, credentialing_cost: 25, drug_screen_cost: 25, lead_cost: 150 });
    expect(r.fixedCostsTotal).toBe(250);
    expect(r.companyCostsTotal).toBe(250);
    expect(r.grossProfit).toBeCloseTo(9218.848 - 250, 3);
  });

  test("the weekly view ties the lead into the same contract total (no double count)", () => {
    const r = dealCalcResult({ ...SHEET, lead_cost: 150 });
    expect(r.grossSpreadPerHour * r.totalHours).toBeCloseTo(r.grossProfit, 6);
    expect(r.estWeeklySpread * 26).toBeCloseTo(r.grossProfit, 6);
  });
});

// ==================== 2. SETTINGS STORE — LEAD FEE ====================

describe("v149 settings — lead_fee roundtrip, persistence, partial-PATCH safety", () => {
  test("lead_fee PATCH roundtrip + persistence", () => {
    const updated = db.updateDealSheetSettings({ lead_fee: 150 });
    expect(updated.lead_fee).toBe(150);
    expect(db.getDealSheetSettings().lead_fee).toBe(150);
    expect(LS.get("ats_deal_sheet_settings")).toContain('"lead_fee":150');
    db.updateDealSheetSettings({ lead_fee: 0 });
    expect(db.getDealSheetSettings().lead_fee).toBe(0);
  });

  test("a partial PATCH never clobbers the other admin-fed scalars", () => {
    db.updateDealSheetSettings({ background_check_cost: 50, lead_fee: 150 });
    db.updateDealSheetSettings({ drug_screen_cost: 30 });
    const s = db.getDealSheetSettings();
    expect(s.background_check_cost).toBe(50);
    expect(s.lead_fee).toBe(150);
    expect(s.drug_screen_cost).toBe(30);
    db.updateDealSheetSettings({ background_check_cost: 0, drug_screen_cost: 0, lead_fee: 0 });
    expect(db.getDealSheetSettings().lead_fee).toBe(0);
  });

  test("garbage / negative lead_fee normalizes to 0 — the app never invents an amount", () => {
    expect(db.updateDealSheetSettings({ lead_fee: -5 } as any).lead_fee).toBe(0);
    expect(db.updateDealSheetSettings({ lead_fee: "abc" } as any).lead_fee).toBe(0);
    expect(db.updateDealSheetSettings({ lead_fee: 75 } as any).lead_fee).toBe(75);
    db.updateDealSheetSettings({ lead_fee: 0 });
  });
});

// ==================== 3. THE ADMIN WALL ====================

describe("v149 admin wall — PATCH /deal-sheet-settings is admin-only", () => {
  test("a granted-tab recruiter 403s and the setup never moves", () => {
    loginAdmin();
    db.updateDealSheetSettings({ lead_fee: 100 });
    loginRecruiter();
    expect(() => mockApi.settings.updateDealSheetSettings({ lead_fee: 999, background_check_cost: 999 })).toThrow();
    // the endpoint throws {status:403}
    try {
      mockApi.settings.updateDealSheetSettings({ lead_fee: 999 });
      expect.unreachable();
    } catch (e: any) {
      expect(e?.status).toBe(403);
    }
    loginAdmin();
    expect(db.getDealSheetSettings().lead_fee).toBe(100); // untouched by the recruiter attempt
    db.updateDealSheetSettings({ lead_fee: 0 });
  });

  test("the admin (main) saves through the same endpoint — lead fee included", () => {
    loginAdmin();
    const updated = mockApi.settings.updateDealSheetSettings({ lead_fee: 125, background_check_cost: 50 });
    expect(updated.lead_fee).toBe(125);
    expect(updated.background_check_cost).toBe(50);
    expect(db.getDealSheetSettings().lead_fee).toBe(125);
    db.updateDealSheetSettings({ lead_fee: 0, background_check_cost: 0 });
  });

  test("reading the setup stays open to tab viewers (the builder shows it read-only)", () => {
    loginRecruiter();
    expect(db.getDealSheetSettings()).toBeTruthy();
    expect(mockApi.settings.getDealSheetSettings().types.contract.weeks).toBe(26);
  });
});

// ==================== 4. THE ORG SETUP WINS SERVER-SIDE ====================

describe("v149 records — the admin-fed costs are forced from the org settings", () => {
  test("a create body cannot sneak a different BG / lead amount in", () => {
    loginAdmin();
    db.updateDealSheetSettings({ background_check_cost: 50, lead_fee: 150 });
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, background_check_cost: 9999, lead_cost: 9999 } });
    expect(rec.inputs.background_check_cost).toBe(50); // the org's number, not the body's
    expect(rec.inputs.lead_cost).toBe(150);
    expect(rec.results.fixedCostsTotal).toBe(200);
    expect(rec.results.grossProfit).toBeCloseTo(9218.848 - 200, 3);
    mockApi.admin.dealSheetDelete(rec.id);
    db.updateDealSheetSettings({ background_check_cost: 0, lead_fee: 0 });
  });

  test("a draft update re-forces the org setup (and the stored result ties to the pure lib)", () => {
    loginAdmin();
    db.updateDealSheetSettings({ background_check_cost: 50, lead_fee: 150 });
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    const upd = mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...rec.inputs, bill_rate: 64, background_check_cost: 7777, lead_cost: 1 } });
    expect(upd.inputs.bill_rate).toBe(64); // the recruiter-visible change sticks
    expect(upd.inputs.background_check_cost).toBe(50); // …the admin-fed costs do not move
    expect(upd.inputs.lead_cost).toBe(150);
    expect(upd.revision).toBe(2);
    expect(upd.results.grossProfit).toBeCloseTo(dealCalcResult(upd.inputs).grossProfit, 6); // stored = pure lib
    mockApi.admin.dealSheetDelete(rec.id);
    db.updateDealSheetSettings({ background_check_cost: 0, lead_fee: 0 });
  });

  test("a fresh sheet picks up a lead fee the admin just fed (org-wide, not per-job)", () => {
    loginAdmin();
    const before = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    expect(before.inputs.lead_cost).toBe(0);
    mockApi.admin.dealSheetDelete(before.id);
    mockApi.settings.updateDealSheetSettings({ lead_fee: 200 });
    const after = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    expect(after.inputs.lead_cost).toBe(200);
    expect(after.results.grossProfit).toBeCloseTo(9218.848 - 200, 3);
    mockApi.admin.dealSheetDelete(after.id);
    db.updateDealSheetSettings({ lead_fee: 0 });
    expect(db.getDealSheetSettings().lead_fee).toBe(0);
  });
});
