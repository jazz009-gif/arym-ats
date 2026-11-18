/**
 * v147 — FIXED COSTS FED BY ADMIN + MSP FEE ON THE CLIENTS PAGE + DEAL SHEET
 * ON THE RIGHT JOB
 *
 * The user (Hinglish): "mujhe fixed kharche jo the wo feed krwane the admin
 * se — bg aur baki cheeze — ye top par poocho" · "msp fee kaha se ayegi —
 * clients wale page me" · "deal sheet toh sahi job pr deal sheet use krna h".
 *
 * Covered:
 *   1. deal-calc fixed costs — background check + credentialing + drug screen
 *      are one-time per-deal costs: they ride totalCost, drop gross profit
 *      dollar-for-dollar, and stay 0 by default (v145 numbers unchanged).
 *   2. Org settings — the three fixed-cost scalars roundtrip through
 *      updateDealSheetSettings (the endpoint the Deal Sheets top panel PATCHes)
 *      and persist to localStorage.
 *   3. Client records — msp_fee_pct lives ON the client record (Clients page
 *      Add/Edit client): create / update / normalization ("" → null, negative
 *      → null) and admin.clients() rows carrying it.
 *   4. dealSheets() — client_msp_fees keyed by record name AND job-list alias,
 *      plus job_options: every OPEN job in the compact deal-sheet-seed shape,
 *      newest job number first.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142–v146); bun runs each test file in its
 * own process so these mutations never leak.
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
  mockApi.auth.login("admin@example.com", "x");
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");

// The org's worked sheet (BR $63 / pay $17.90 / 40h / 26 wks) with NO fixed costs
const SHEET = { ...DEAL_CALC_DEFAULTS };

// ==================== 1. FIXED COSTS IN THE MATH ====================

describe("v147 — fixed costs ride the deal math", () => {
  test("defaults stay zero — the v145 spreadsheet numbers are untouched", () => {
    const r = dealCalcResult(SHEET);
    expect(r.fixedCostsTotal).toBe(0);
    expect(r.totalCost).toBe(r.companyCost);
    expect(r.grossProfit).toBeCloseTo(9218.848, 2);
  });

  test("BG + credentialing + drug screen sum into fixedCostsTotal and drop GP dollar-for-dollar", () => {
    const base = dealCalcResult(SHEET);
    const withFixed = dealCalcResult({ ...SHEET, background_check_cost: 50, credentialing_cost: 25, drug_screen_cost: 25 });
    expect(withFixed.fixedCostsTotal).toBe(100);
    expect(withFixed.totalCost).toBeCloseTo(base.totalCost + 100, 6);
    expect(withFixed.grossProfit).toBeCloseTo(base.grossProfit - 100, 6);
    expect(withFixed.gpPerHour).toBeCloseTo((base.grossProfit - 100) / (40 * 26), 6);
  });

  test("fixed costs combine with a per-week ATS cost on the same deal", () => {
    const r = dealCalcResult({ ...SHEET, background_check_cost: 50, drug_screen_cost: 30, ats_cost: 25, ats_basis: "per_week" });
    expect(r.atsTotal).toBe(650); // 25 × 26
    expect(r.fixedCostsTotal).toBe(80); // 50 + 0 + 30
    expect(r.totalCost).toBeCloseTo(r.companyCost + 650 + 80, 6);
  });

  test("non-finite fixed-cost values cannot corrupt the math", () => {
    const r = dealCalcResult({ ...SHEET, background_check_cost: NaN as any });
    expect(r.fixedCostsTotal).toBe(0); // NaN → 0 — the sum guards every term
    // a negative passes through honestly (the admin inputs clamp at min 0,
    // so the UI can never send one — the lib just does what it is told)
    const neg = dealCalcResult({ ...SHEET, credentialing_cost: -20 as any });
    expect(neg.fixedCostsTotal).toBe(-20);
  });
});

// ==================== 2. ORG SETTINGS: FIXED-COST SCALARS ====================

describe("v147 — fixed costs roundtrip through the deal-sheet settings", () => {
  test("PATCH the three scalars + persistence", () => {
    const updated = db.updateDealSheetSettings({ background_check_cost: 50, credentialing_cost: 25, drug_screen_cost: 25 });
    expect(updated.background_check_cost).toBe(50);
    expect(updated.credentialing_cost).toBe(25);
    expect(updated.drug_screen_cost).toBe(25);
    expect(db.getDealSheetSettings().background_check_cost).toBe(50);
    expect(LS.get("ats_deal_sheet_settings")).toContain('"background_check_cost":50');
    // a partial PATCH (only one field) never clobbers the others
    db.updateDealSheetSettings({ drug_screen_cost: 30 });
    const s = db.getDealSheetSettings();
    expect(s.background_check_cost).toBe(50);
    expect(s.drug_screen_cost).toBe(30);
    // restore
    db.updateDealSheetSettings({ background_check_cost: 0, credentialing_cost: 0, drug_screen_cost: 0 });
    expect(db.getDealSheetSettings().background_check_cost).toBe(0);
  });
});

// ==================== 3. MSP FEE ON THE CLIENT RECORD ====================

describe("v147 — the client's MSP fee lives on the Clients page record", () => {
  test("clientCreate stores msp_fee_pct; admin.clients() rows carry it", () => {
    loginAdmin();
    const rec = mockApi.admin.clientCreate({ name: "MSP Fee Test Clinic", msp_fee_pct: 2.5 });
    expect(rec.msp_fee_pct).toBe(2.5);
    const row = mockApi.admin.clients().find((c: any) => c.client === "MSP Fee Test Clinic");
    expect(row).toBeDefined();
    expect(row.msp_fee_pct).toBe(2.5);
  });

  test("clientUpdate changes the fee; blank / negative normalizes to null", () => {
    loginAdmin();
    mockApi.admin.clientUpdate({ client: "MSP Fee Test Clinic", msp_fee_pct: 3 });
    expect(mockApi.admin.clients().find((c: any) => c.client === "MSP Fee Test Clinic").msp_fee_pct).toBe(3);
    // the dialog sends "" for "no override" — the record stores null
    mockApi.admin.clientUpdate({ client: "MSP Fee Test Clinic", msp_fee_pct: "" });
    expect(mockApi.admin.clients().find((c: any) => c.client === "MSP Fee Test Clinic").msp_fee_pct).toBeNull();
    // a negative or garbage value never stores
    mockApi.admin.clientUpdate({ client: "MSP Fee Test Clinic", msp_fee_pct: -5 });
    expect(mockApi.admin.clients().find((c: any) => c.client === "MSP Fee Test Clinic").msp_fee_pct).toBeNull();
  });

  test("clients with no MSP set read as null — the deal-type default applies", () => {
    loginAdmin();
    const rec = mockApi.admin.clientCreate({ name: "No Fee Clinic" });
    expect(rec.msp_fee_pct).toBeNull();
    // cleanup
    mockApi.admin.clientDelete({ client: "No Fee Clinic" });
    mockApi.admin.clientDelete({ client: "MSP Fee Test Clinic" });
  });
});

// ==================== 4. dealSheets(): MSP MAP + JOB OPTIONS ====================

describe("v147 — dealSheets() feeds the calculator the client fees + the jobs", () => {
  test("client_msp_fees keyed by record name AND job-list alias", () => {
    loginAdmin();
    mockApi.admin.clientCreate({ name: "Alias Fee Clinic", job_list_name: "Alias Fee Jobs", msp_fee_pct: 1.75 });
    const d = mockApi.admin.dealSheets();
    expect(d.client_msp_fees["Alias Fee Clinic"]).toBe(1.75);
    expect(d.client_msp_fees["Alias Fee Jobs"]).toBe(1.75);
    mockApi.admin.clientDelete({ client: "Alias Fee Clinic" });
  });

  test("job_options lists OPEN jobs in the compact deal-sheet-seed shape", () => {
    loginAdmin();
    const d = mockApi.admin.dealSheets();
    expect(Array.isArray(d.job_options)).toBe(true);
    expect(d.job_options.length).toBeGreaterThan(0);
    for (const j of d.job_options) {
      for (const k of ["id", "job_no", "title", "client", "employment_type", "bill_rate", "guaranteed_hours", "weeks", "gsa_lodging_daily", "gsa_meals_daily", "zipcode", "location"]) {
        expect(k in j).toBe(true);
      }
    }
    // newest job number first (the picker reads top-down)
    const nos = d.job_options.map((j: any) => j.job_no ?? 0);
    for (let i = 1; i < nos.length; i++) expect(nos[i - 1]).toBeGreaterThanOrEqual(nos[i]);
    // every row really is an open job (via the jobs endpoint — mockJobs is module-private)
    const openIds = new Set(
      mockApi.jobs.list({ status: "open", page_size: 500 }).items.map((j: any) => j.id),
    );
    for (const j of d.job_options) expect(openIds.has(j.id)).toBe(true);
  });

  test("the pre-existing desk shape rides along untouched (v146 parity)", () => {
    loginAdmin();
    const d = mockApi.admin.dealSheets();
    expect(Array.isArray(d.rows)).toBe(true);
    expect(Array.isArray(d.pending)).toBe(true);
    expect(Array.isArray(d.below_target)).toBe(true);
    expect(Array.isArray(d.submitted_live)).toBe(true);
    expect(typeof d.totals.count).toBe("number");
  });
});
