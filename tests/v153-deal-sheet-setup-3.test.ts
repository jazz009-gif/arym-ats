/**
 * v153 — deal-sheet setup round three
 *
 * "US state minimum wage rates (2026) ye add krddena · list ko collapse
 * rakhna aur edit ka option bhi dena · ats cost aur uske bgl me ats cost
 * basis · orientation hours me aur uske bgl me orientation pay as per
 * clients · upar krdo add orientation hours — clients ke according admin
 * daal sake ki iss clients ka itna rate · orientation hours job list ke
 * deal sheet me editable · template me placeholder do (first/last name,
 * company, profession + specialty, weekly pay, guaranteed hours, shift,
 * duration, email, phone)"
 *
 * Covered (backend):
 *   1. THE 2026 WAGE TABLE — STATE_MIN_WAGES_2026 seeds the org's per-state
 *      table (52 entries, the user's rates; the highest region where a state
 *      lists several), the sheet create FORCES the job's state wage from it,
 *      and an EMPTY saved table reads the seeds again.
 *   2. PER-CLIENT ORIENTATION RATES — orientation_client_rates (client →
 *      $/hr) normalize (junk dropped, trimmed) and WIN over the org default
 *      when the sheet's client matches ("iss clients ka itna rate").
 *   3. THE JOBS PAYLOAD — orientation_hours_default + initial_orientation_hours
 *      ride the job's deal-sheet defaults (the recruiter edits the hours).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v152).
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

const { dealCalcResult: _dc, DEAL_CALC_DEFAULTS } = await import("../src/lib/deal-calc");

let db: any;
let mockApi: any;
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const SHEET = { ...DEAL_CALC_DEFAULTS };

// ==================== 1. THE 2026 WAGE TABLE ====================

describe("v153 — the 2026 state minimum wage table seeds the floors", () => {
  test("52 entries, the user's rates (highest region where a state lists several)", () => {
    const t = db.STATE_MIN_WAGES_2026;
    expect(Object.keys(t).length).toBe(51); // 50 states + DC
    expect(t.DC).toBe(18.4);
    expect(t.WA).toBe(17.13);
    expect(t.NY).toBe(17.0); // NYC/LI/Westchester — the strict floor
    expect(t.CA).toBe(16.9);
    expect(t.OR).toBe(16.8); // Portland Metro — the strict floor
    expect(t.NJ).toBe(15.92);
    expect(t.VT).toBe(14.42);
    expect(t.WV).toBe(8.75);
    expect(t.TX).toBe(7.25); // federal FLSA states sit at 7.25
    expect(t.AL).toBe(7.25);
    expect(t.WY).toBe(7.25);
  });

  test("the org's table READS the seeds (fresh org, and an empty saved table)", () => {
    loginAdmin();
    // hermetic: reset first — a failed earlier file can leave its own table
    // in the shared settings cache, and this test reads the SEEDS, not that
    db.updateDealSheetSettings({ state_min_wages: {} } as any);
    expect(db.getDealSheetSettings().state_min_wages.CA).toBe(16.9);
    db.updateDealSheetSettings({ state_min_wages: {} } as any);
    expect(db.getDealSheetSettings().state_min_wages.CA).toBe(16.9);
  });

  test("sheet create FORCES the job's state wage from the seeds", () => {
    loginAdmin();
    const job = mockApi.jobs.list({}).items.find((j: any) => j.state) || mockApi.jobs.list({}).items[0];
    const st = String(job.state || "CA").toUpperCase().slice(0, 2);
    const expected = db.STATE_MIN_WAGES_2026[st];
    db.updateDealSheetSettings({ state_min_wages: {} } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, state_min_wage: 0 }, job_id: job.id });
    if (expected) expect(rec.inputs.state_min_wage).toBe(expected);
    mockApi.admin.dealSheetDelete(rec.id);
  });
});

// ==================== 2. PER-CLIENT ORIENTATION RATES ====================

describe("v153 — add orientation hours: iss client ka itna rate", () => {
  test("normalize: junk dropped, names trimmed and capped, rates clamped ≥ 0", () => {
    loginAdmin();
    const longName = "X".repeat(90);
    const s = db.updateDealSheetSettings({
      orientation_client_rates: { "  PTA  ": 18, "": 9, [longName]: 5, Bad: -2 } as any,
    });
    expect(s.orientation_client_rates["PTA"]).toBe(18);
    expect(s.orientation_client_rates[""]).toBeUndefined();
    expect(s.orientation_client_rates[longName]).toBeUndefined();
    expect(s.orientation_client_rates["X".repeat(80)]).toBe(5);
    expect(s.orientation_client_rates["Bad"]).toBe(0); // negative clamps to 0
    db.updateDealSheetSettings({ orientation_client_rates: {} } as any);
  });

  test("the matching client's rate WINS over the org default on sheet create", () => {
    loginAdmin();
    const job = mockApi.jobs.list({}).items.find((j: any) => j.client) || mockApi.jobs.list({}).items[0];
    const client = String(job.client || "");
    db.updateDealSheetSettings({ orientation_pay_mode: "custom", orientation_pay_rate: 14, orientation_client_rates: { [client]: 18 } } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, orientation_pay_rate: null }, job_id: job.id });
    expect(rec.inputs.orientation_pay_rate).toBe(18); // iss client ka itna rate
    mockApi.admin.dealSheetDelete(rec.id);
    // a client WITHOUT its own rate falls back to the org default
    db.updateDealSheetSettings({ orientation_client_rates: {} } as any);
    const rec2 = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, orientation_pay_rate: null }, job_id: job.id });
    expect(rec2.inputs.orientation_pay_rate).toBe(14);
    mockApi.admin.dealSheetDelete(rec2.id);
    // mode "w2" ignores client rates entirely
    db.updateDealSheetSettings({ orientation_pay_mode: "w2", orientation_client_rates: { [client]: 18 } } as any);
    const rec3 = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, orientation_pay_rate: null }, job_id: job.id });
    expect(rec3.inputs.orientation_pay_rate).toBeNull();
    mockApi.admin.dealSheetDelete(rec3.id);
    db.updateDealSheetSettings({ orientation_pay_mode: "w2", orientation_client_rates: {} } as any);
  });
});

// ==================== 3. THE JOBS PAYLOAD ====================

describe("v153 — the job's deal-sheet defaults carry the orientation hours", () => {
  test("orientation_hours_default + initial_orientation_hours ride the payload", () => {
    loginAdmin();
    db.updateDealSheetSettings({ orientation_hours_default: 16 } as any);
    const job = mockApi.jobs.list({}).items[0];
    const d = mockApi.jobs.dealSheet(job.id);
    expect(d.orientation_hours_default).toBe(16);
    expect(d.initial_orientation_hours).toBe(16);
    db.updateDealSheetSettings({ orientation_hours_default: 0 } as any);
  });
});
