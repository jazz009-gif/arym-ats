/**
 * v150 — THE DEAL SHEETS PAGE BECOMES THE ADMIN SETUP PAGE
 *
 * "dealsheet calculation me bs fixed wale hi poocho … likho deal sheet
 * calculation fixed cost … usme by default background, credentialing, drug
 * screen, lead fee, overhead cost, orientation, ats cost, msp fee default jo
 * clients fee h … ye bhi poochna ki GM% kitne me submit allow kre … neeche
 * deal sheet dikhegi, neeche koi candidate list mt dikhana … baki
 * configuration bhi yahi krna — email template for offer, for termination,
 * facebook, text template aur pipeline me kitne din"
 *
 * Covered (the backend half — the UI mirrors it):
 *   1. Overhead $/wk — additive math: default 0 keeps every v145/v147/v148/
 *      v149 number EXACT; $50/wk over 26 weeks costs exactly $1,300 of gross
 *      profit; the weekly view still ties to the contract total.
 *   2. The org's ATS cost + basis — seeded into every sheet and FORCED from
 *      the settings on create/update (a body can never override it).
 *   3. The GM% SUBMIT FLOOR — 0 = off (every pre-v150 submit stays green);
 *      a floor blocks a below-floor sheet with a 400 naming both numbers,
 *      and an explicit low-margin confirmation is the only way through.
 *   4. Communication templates on this page — the NEW termination email
 *      roundtrips beside offer / Facebook / SMS / stage days; a partial
 *      PATCH never clobbers the others; the write endpoint is admin-only.
 *   5. NO candidate list — a sheet is created candidate-less (candidate_id
 *      null, linked at submission) and everything still works.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142–v149); bun runs each test file in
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

// ==================== 1. OVERHEAD — ADDITIVE MATH ====================

describe("v150 deal-calc — the org's weekly overhead rides every deal", () => {
  test("default 0 → every pre-v150 number stays EXACT", () => {
    const r = dealCalcResult(SHEET);
    expect(r.overheadTotal).toBe(0);
    expect(r.companyCostsTotal).toBe(0);
    expect(r.grossProfit).toBeCloseTo(9218.848, 3); // the v145 baseline
  });

  test("$50/wk over 26 weeks costs exactly $1,300 — revenue untouched", () => {
    const r = dealCalcResult({ ...SHEET, overhead_weekly: 50 });
    expect(r.overheadTotal).toBe(1300);
    expect(r.companyCostsTotal).toBe(1300);
    expect(r.totalCost).toBeCloseTo(55645.952 + 1300, 3);
    expect(r.grossProfit).toBeCloseTo(9218.848 - 1300, 3);
    expect(r.revenue).toBeCloseTo(64864.8, 2);
  });

  test("overhead joins the fixed costs in ONE bucket (no double count)", () => {
    const r = dealCalcResult({ ...SHEET, background_check_cost: 50, lead_cost: 150, overhead_weekly: 50, ats_cost: 100 });
    expect(r.fixedCostsTotal).toBe(200);
    expect(r.overheadTotal).toBe(1300);
    expect(r.atsTotal).toBe(100);
    expect(r.companyCostsTotal).toBe(1600);
    expect(r.grossProfit).toBeCloseTo(9218.848 - 1600, 3);
  });

  test("the weekly view ties overhead into the same contract total", () => {
    const r = dealCalcResult({ ...SHEET, overhead_weekly: 50 });
    expect(r.estWeeklySpread * 26).toBeCloseTo(r.grossProfit, 6);
    expect(r.grossSpreadPerHour * r.totalHours).toBeCloseTo(r.grossProfit, 6);
  });
});

// ==================== 2. THE ORG'S ATS COST — SEEDED AND FORCED ====================

describe("v150 records — the ATS cost comes from the panel, not the request", () => {
  test("a create body cannot override the org's ATS cost or basis", () => {
    loginAdmin();
    db.updateDealSheetSettings({ ats_cost: 100, ats_basis: "per_week" } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, ats_cost: 9999, ats_basis: "one_time" } });
    expect(rec.inputs.ats_cost).toBe(100); // the org's number
    expect(rec.inputs.ats_basis).toBe("per_week");
    expect(rec.results.atsTotal).toBe(2600); // 100 × 26 weeks
    expect(rec.results.grossProfit).toBeCloseTo(9218.848 - 2600, 3);
    mockApi.admin.dealSheetDelete(rec.id);
    db.updateDealSheetSettings({ ats_cost: 0, ats_basis: "one_time" } as any);
  });

  test("a draft update re-forces the org's ATS setup", () => {
    loginAdmin();
    db.updateDealSheetSettings({ ats_cost: 100, ats_basis: "one_time" } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    // a real change rides along (bill rate) — the forced ATS fields do not move
    const upd = mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...rec.inputs, bill_rate: 65, ats_cost: 1, ats_basis: "per_week" } });
    expect(upd.inputs.bill_rate).toBe(65);
    expect(upd.inputs.ats_cost).toBe(100);
    expect(upd.inputs.ats_basis).toBe("one_time");
    expect(upd.results.atsTotal).toBe(100);
    mockApi.admin.dealSheetDelete(rec.id);
    db.updateDealSheetSettings({ ats_cost: 0 } as any);
  });
});

// ==================== 3. THE GM% SUBMIT FLOOR ====================

// v151 — the GM% SUBMIT FLOOR is GONE ("GM% floor hata de, GM% target bs"):
// submission is never blocked by a margin — the per-type Target GM % stays
// the verdict threshold and the approval desk stays the gate.
describe("v151 submit — no margin gate, the approval desk is the gate", () => {
  test("a sheet BELOW its type's target GM still submits (the verdict flags it)", () => {
    loginAdmin();
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } }); // GM 14.21% < the type's 15% target
    const submitted = mockApi.admin.dealSheetSubmit(rec.id);
    expect(submitted.status).toBe("pending_approval");
    mockApi.admin.dealSheetDelete(rec.id);
  });

  test("the submit endpoint ignores any body (the old confirm payload is gone)", () => {
    loginAdmin();
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    expect(mockApi.admin.dealSheetSubmit(rec.id).status).toBe("pending_approval");
    mockApi.admin.dealSheetDelete(rec.id);
  });
});

// ==================== 4. COMMS TEMPLATES ON THIS PAGE ====================

describe("v150 comms — offer / termination / facebook / text + pipeline days, admin-only write", () => {
  test("the NEW termination template roundtrips beside the others + persists", () => {
    loginAdmin();
    const t = mockApi.settings.setCommsTemplates({
      offer_email_template: "OFFER BODY",
      termination_email_template: "TERMINATION BODY",
      facebook_template: "FACEBOOK BODY",
      message_template: "SMS BODY",
      stage_days: { SUBMITTED: 5, OFFER: 3 },
    });
    expect(t.termination_email_template).toBe("TERMINATION BODY");
    const got = mockApi.settings.getCommsTemplates();
    expect(got.offer_email_template).toBe("OFFER BODY");
    expect(got.facebook_template).toBe("FACEBOOK BODY");
    expect(got.message_template).toBe("SMS BODY");
    expect(got.stage_days.SUBMITTED).toBe(5);
    expect(LS.get("ats_comms_templates")).toContain("TERMINATION BODY");
    // a fresh load reads it back
    expect(db.getCommsTemplates().termination_email_template).toBe("TERMINATION BODY");
    // restore — a TRUE reset (the merge can never clear old stage_days keys)
    db.resetCommsTemplates();
  });

  test("a partial PATCH (only the termination template) never clobbers the rest", () => {
    loginAdmin();
    mockApi.settings.setCommsTemplates({ offer_email_template: "KEEP ME", facebook_template: "KEEP ME TOO", stage_days: { INTERVIEW: 7 } });
    mockApi.settings.setCommsTemplates({ termination_email_template: "JUST TERM" });
    const t = db.getCommsTemplates();
    expect(t.termination_email_template).toBe("JUST TERM");
    expect(t.offer_email_template).toBe("KEEP ME");
    expect(t.facebook_template).toBe("KEEP ME TOO");
    expect(t.stage_days.INTERVIEW).toBe(7);
    db.resetCommsTemplates();
  });

  test("a recruiter 403s on the templates write and nothing changes", () => {
    loginAdmin();
    db.setCommsTemplates({ offer_email_template: "ADMIN ONLY" });
    loginRecruiter();
    try {
      mockApi.settings.setCommsTemplates({ offer_email_template: "HIJACKED" });
      expect.unreachable();
    } catch (e: any) {
      expect(e?.status).toBe(403);
    }
    loginAdmin();
    expect(db.getCommsTemplates().offer_email_template).toBe("ADMIN ONLY");
    db.resetCommsTemplates();
  });
});

// ==================== 5. NO CANDIDATE LIST ====================

describe("v150 records — a sheet is created candidate-less (linked at submission)", () => {
  test("create without a candidate works and stays API-compatible", () => {
    loginAdmin();
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    expect(rec.candidate_id).toBeNull();
    expect(rec.candidate_name).toBeNull();
    expect(rec.status).toBe("draft");
    expect(rec.results.grossProfit).toBeCloseTo(9218.848, 3);
    // the whole flow still works: edit → submit → decide → delete
    const upd = mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...rec.inputs, bill_rate: 65 } });
    expect(upd.inputs.bill_rate).toBe(65);
    mockApi.admin.dealSheetDelete(rec.id);
    expect(mockApi.admin.dealSheets().records.find((r: any) => r.id === rec.id)).toBeUndefined();
  });

  test("the payload still ships candidate_options (API compat) — the UI just never renders a picker", () => {
    loginAdmin();
    expect(Array.isArray(mockApi.admin.dealSheets().candidate_options)).toBe(true);
  });
});

// ==================== 6. SETTINGS ROUNDTRIP ====================

describe("v151 settings — the calculation panel's scalars persist safely", () => {
  test("overhead / ats / orientation / overtime rule / state wages PATCH + partial safety", () => {
    db.updateDealSheetSettings({
      overhead_weekly: 50, ats_cost: 100,
      orientation_hours_default: 12, overtime_rule: "ca_daily_8",
      state_min_wages: { CA: 16.5, TX: 7.25 },
    } as any);
    const s = db.getDealSheetSettings();
    expect(s.overhead_weekly).toBe(50);
    expect(s.ats_cost).toBe(100);
    expect(s.orientation_hours_default).toBe(12);
    expect(s.overtime_rule).toBe("ca_daily_8");
    expect(s.state_min_wages.CA).toBe(16.5);
    expect(LS.get("ats_deal_sheet_settings")).toContain('"overhead_weekly":50');
    // a partial PATCH never clobbers the others (nor the v149 scalars)
    db.updateDealSheetSettings({ lead_fee: 75 } as any);
    const s2 = db.getDealSheetSettings();
    expect(s2.overhead_weekly).toBe(50);
    expect(s2.ats_cost).toBe(100);
    expect(s2.orientation_hours_default).toBe(12);
    expect(s2.overtime_rule).toBe("ca_daily_8");
    expect(s2.state_min_wages.TX).toBe(7.25);
    expect(s2.lead_fee).toBe(75);
    db.updateDealSheetSettings({
      overhead_weekly: 0, ats_cost: 0, orientation_hours_default: 0,
      overtime_rule: "weekly_40", state_min_wages: {}, lead_fee: 0,
    } as any);
    expect(db.getDealSheetSettings().overtime_rule).toBe("weekly_40");
  });

  test("garbage normalizes: negative overhead → 0, bad basis → one_time, bad rule → weekly_40, junk states dropped", () => {
    expect(db.updateDealSheetSettings({ overhead_weekly: -5 } as any).overhead_weekly).toBe(0);
    expect(db.updateDealSheetSettings({ ats_basis: "monthly" } as any).ats_basis).toBe("one_time");
    expect(db.updateDealSheetSettings({ overtime_rule: "monthly" } as any).overtime_rule).toBe("weekly_40");
    expect(db.updateDealSheetSettings({ orientation_hours_default: -3 } as any).orientation_hours_default).toBe(0);
    const s = db.updateDealSheetSettings({ state_min_wages: { CA: 16.5, xyz: 9, "A B": 5, NY: -4 } } as any);
    expect(s.state_min_wages.CA).toBe(16.5);
    expect(s.state_min_wages.xyz).toBeUndefined();
    expect(s.state_min_wages.NY).toBe(0); // negative clamps, key stays
    db.updateDealSheetSettings({ overhead_weekly: 0, ats_basis: "one_time", state_min_wages: {} } as any);
  });
});
