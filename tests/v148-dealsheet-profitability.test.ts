/**
 * v148 — DEAL SHEET PROFITABILITY REDESIGN: BACKEND RECORDS + EXTENDED MATH
 *
 * The Deal Sheets tab is rebuilt as a full Staffing Deal Costing &
 * Profitability builder (spec sections A–F) on top of STANDALONE deal-sheet
 * records: draft → pending_approval → approved/rejected, MSP resolved
 * SERVER-SIDE from the client record, results computed SERVER-SIDE by
 * deal-calc, historical snapshots frozen on approval, revision history on
 * every financial change, and org-scoped storage.
 *
 * Covered:
 *   1. deal-calc v2 additive math — every v145 number stays EXACT at the
 *      defaults; the spec's own example (BR $63 @ 1% MSP → $62.37 effective)
 *      reproduces; hourly and weekly views tie to the contract totals to
 *      the cent (no double-counted expense).
 *   2. Overtime — job-specific: off → nothing counted; on → separate bill
 *      multiplier from the pay multiplier, OT wages carry burden, billable
 *      hours grow.
 *   3. Orientation pay rate override, working-days stipend math, bonus and
 *      reimbursement weekly allocation (burden on bonus, none on reimb).
 *   4. Custom company-cost lines by frequency (one-time / per-week /
 *      per-month / per-hour) — and nothing is counted twice.
 *   5. Missing inputs → gaps + complete=false; the verdict ladder
 *      (missing → negative → low margin → needs review → ready) with the
 *      ADMIN-configured threshold, never a universal number.
 *   6. Org settings — company_cost_items library: empty by default (the
 *      admin invents every amount), PATCH roundtrip + persistence.
 *   7. Records backend — create (MSP from the client record, body MSP
 *      IGNORED, job seeding, candidate → recruiter, identity fields),
 *      update (server recompute + revision history + client-fee tracking),
 *      submit → approve/reject (admin-only decision), APPROVED FREEZE
 *      (client fee changes later never move an approved sheet), delete
 *      rules, org scoping, and the recruiter 403 wall.
 *   8. dealSheets() payload — records + candidate_options ride along with
 *      every v146/v147 field (desk parity).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142–v147); bun runs each test file in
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

const { dealCalcResult, DEAL_CALC_DEFAULTS, dealSheetVerdict } = await import("../src/lib/deal-calc");
let db: any;
let mockApi: any;
let ORG_ID = "org-001";
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
  mockApi.auth.login("admin@example.com", "x");
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const loginRecruiter = () => mockApi.auth.login("recruiter@example.com", "x");

// The org's worked sheet (BR $63 / pay $17.90 / 40h / 26 wks) — the v145 base
const SHEET = { ...DEAL_CALC_DEFAULTS };

// ==================== 1. v145 PARITY AT THE DEFAULTS ====================

describe("v148 deal-calc — the v145 spreadsheet numbers stay EXACT", () => {
  const r = dealCalcResult(SHEET);

  test("weekly math to the cent (stipend ×7, W-2, gross)", () => {
    expect(r.weeklyStipend).toBe(1246); // (110 + 68) × 7 working days
    expect(r.weeklyW2).toBe(716); // 17.90 × 40
    expect(r.weeklyGross).toBe(1962);
    expect(r.companyCost).toBeCloseTo(55645.952, 3);
    expect(r.revenue).toBeCloseTo(64864.8, 2);
    expect(r.grossProfit).toBeCloseTo(9218.848, 3);
    expect(r.gpPerHour).toBeCloseTo(8.86428, 4);
    expect(r.gmPct).toBeCloseTo(14.2124, 3);
  });

  test("the spec's own example: BR $63 @ 1% MSP → $62.37 effective, $0.63/hr fee", () => {
    expect(r.effectiveBillRate).toBeCloseTo(62.37, 2);
    expect(r.mspPerHour).toBeCloseTo(0.63, 2);
  });

  test("hourly and weekly views tie EXACTLY to the contract totals (no double count)", () => {
    expect(r.grossSpreadPerHour * r.totalHours).toBeCloseTo(r.grossProfit, 6);
    expect(r.estWeeklySpread * 26).toBeCloseTo(r.grossProfit, 6);
    expect(r.effectiveBillRate - r.loadedWorkerPerHour - r.companyCostPerHour).toBeCloseTo(r.grossSpreadPerHour, 9);
    expect(r.workerCompTotal).toBe(r.companyCost);
    expect(r.companyCostsTotal).toBe(0); // no ATS / fixed / custom by default
    expect(r.totalHours).toBe(1040); // 40 × 26
  });

  test("orientation = training hours × pay rate by default (v145 exact)", () => {
    expect(r.orientationCost).toBeCloseTo(286.4, 2);
    expect(r.trainingCost).toBeCloseTo(286.4, 2);
  });
});

// ==================== 2. OVERTIME — JOB-SPECIFIC ====================

describe("v148 overtime — never assumed, separate bill rules", () => {
  test("OT off → zero OT revenue, zero OT cost, zero OT hours", () => {
    const r = dealCalcResult(SHEET);
    expect(r.otBillings).toBe(0);
    expect(r.weeklyOtPay).toBe(0);
    expect(r.otWagesTotal).toBe(0);
    expect(r.totalHours).toBe(40 * 26);
  });

  test("OT on with a DIFFERENT bill multiplier (client bills ×2, worker paid ×1.5)", () => {
    const r = dealCalcResult({ ...SHEET, ot_eligible: true, ot_hours_per_week: 8, ot_bill_multiplier: 2 });
    expect(r.otRate).toBeCloseTo(26.85, 2); // pay side: 17.90 × 1.5
    expect(r.otBillRate).toBeCloseTo(126, 2); // bill side: 63 × 2.0 — NOT the pay multiplier
    expect(r.otBillings).toBeCloseTo(126 * 8 * 26, 2);
    expect(r.revenue).toBeCloseTo((63 * 40 * 26 + 126 * 8 * 26) * 0.99, 2); // MSP on ALL billings
    expect(r.otWagesTotal).toBeCloseTo(26.85 * 8 * 26, 2);
    // OT wages are W-2 wages → burden applies
    const noOt = dealCalcResult(SHEET);
    expect(r.burdenAmt).toBeCloseTo((noOt.burdenAmt + 26.85 * 8 * 26 * 0.23), 6);
    expect(r.totalHours).toBe(48 * 26);
  });

  test("OT hours flow into the gaps when eligibility is on but hours are missing", () => {
    const r = dealCalcResult({ ...SHEET, ot_eligible: true, ot_hours_per_week: 0 });
    expect(r.complete).toBe(false);
    expect(r.gaps).toContain("Overtime hours per week");
  });
});

// ==================== 3. ORIENTATION / DAYS / BONUS / REIMBURSEMENT ====================

describe("v148 allowances, orientation and one-time compensation", () => {
  test("orientation pay rate overrides the W-2 rate when provided", () => {
    const r = dealCalcResult({ ...SHEET, orientation_pay_rate: 25 });
    expect(r.orientationCost).toBe(16 * 25);
    const def = dealCalcResult(SHEET);
    expect(def.orientationCost).toBeCloseTo(16 * 17.9, 6); // null → the pay rate
  });

  test("working days drive the stipend math (5 days → ×5, not ×7)", () => {
    const r = dealCalcResult({ ...SHEET, working_days_per_week: 5 });
    expect(r.weeklyStipend).toBe(890); // (110 + 68) × 5
    expect(r.weeklyLodging).toBe(550);
    expect(r.weeklyMeals).toBe(340);
    expect(r.stipendTotal).toBe(890 * 26);
  });

  test("bonus is a contract total allocated weekly — and carries burden", () => {
    const r = dealCalcResult({ ...SHEET, bonus_total: 1000 });
    expect(r.weeklyBonus).toBeCloseTo(1000 / 26, 6);
    expect(r.bonusTotal).toBe(1000);
    expect(r.burdenAmt).toBeCloseTo(4347.552 + 1000 * 0.23, 3); // the v145 burden + bonus burden
    expect(r.companyCost).toBeCloseTo(55645.952 + 1000 * 1.23, 3); // bonus + its burden
  });

  test("reimbursements allocate weekly but carry NO burden", () => {
    const r = dealCalcResult({ ...SHEET, reimbursement_total: 520 });
    expect(r.weeklyReimbursement).toBeCloseTo(20, 6);
    expect(r.burdenAmt).toBeCloseTo(4347.552, 3); // untouched
    expect(r.companyCost).toBeCloseTo(55645.952 + 520, 3);
  });
});

// ==================== 4. CUSTOM COMPANY COST LINES ====================

describe("v148 custom cost lines — every frequency, nothing twice", () => {
  const items = (frequency: string, amount: number) => [{ id: "x", label: "VATS fee", amount, frequency: frequency as any }];

  test("one-time counts once", () => {
    const r = dealCalcResult({ ...SHEET, costs: items("one_time", 100) });
    expect(r.costsTotal).toBe(100);
    expect(r.companyCostsTotal).toBe(100);
    expect(r.totalCost).toBeCloseTo(r.companyCost + 100, 6);
  });

  test("per-week scales by the contract length", () => {
    const r = dealCalcResult({ ...SHEET, costs: items("per_week", 100) });
    expect(r.costsTotal).toBe(2600);
  });

  test("per-month spreads as weeks × 12/52", () => {
    const r = dealCalcResult({ ...SHEET, costs: items("per_month", 100) });
    expect(r.costsTotal).toBeCloseTo(100 * (26 * 12) / 52, 6);
  });

  test("per-hour spreads over EVERY billable hour", () => {
    const r = dealCalcResult({ ...SHEET, costs: items("per_hour", 1) });
    expect(r.costsTotal).toBe(1040);
  });

  test("zero and negative amounts never cost anything", () => {
    const r = dealCalcResult({ ...SHEET, costs: [items("one_time", 0)[0], items("per_week", -50)[0]] });
    expect(r.costsTotal).toBe(0);
  });

  test("company costs = ATS + fixed + custom, all once", () => {
    const r = dealCalcResult({ ...SHEET, ats_cost: 500, background_check_cost: 50, credentialing_cost: 25, drug_screen_cost: 25, costs: items("per_week", 10) });
    expect(r.companyCostsTotal).toBe(500 + 100 + 260);
    expect(r.grossProfit).toBeCloseTo(9218.848 - 860, 6);
  });
});

// ==================== 5. GAPS + THE FINAL DEAL DECISION ====================

describe("v148 integrity — missing inputs are flagged, never faked", () => {
  test("a missing bill rate lists the gap and marks the sheet incomplete", () => {
    const r = dealCalcResult({ ...SHEET, bill_rate: 0 });
    expect(r.complete).toBe(false);
    expect(r.gaps).toEqual(["Bill rate"]);
    const r2 = dealCalcResult({ ...SHEET, pay_rate: 0, weeks: 0 });
    expect(r2.gaps).toEqual(["W-2 pay rate", "Contract duration"]);
  });

  test("the verdict ladder — missing → negative → low margin (ADMIN threshold) → needs review → ready", () => {
    expect(dealSheetVerdict(false, 30, 15, true).verdict).toBe("missing_info");
    expect(dealSheetVerdict(true, -2, 15, true).verdict).toBe("negative_margin");
    expect(dealSheetVerdict(true, 12, 15, true).verdict).toBe("low_margin");
    expect(dealSheetVerdict(true, 16, 15, false).verdict).toBe("needs_review");
    expect(dealSheetVerdict(true, 16, 15, true).verdict).toBe("ready");
    // the threshold is whatever the admin configured — not a universal constant
    expect(dealSheetVerdict(true, 21, 20, true).verdict).toBe("ready");
    expect(dealSheetVerdict(true, 19.9, 20, true).verdict).toBe("low_margin");
  });
});

// ==================== 6. ORG SETTINGS: COMPANY COST LIBRARY ====================

describe("v148 — the org's company-cost library (admin-fed, starts EMPTY)", () => {
  test("defaults: empty — the app never invents an amount", () => {
    expect(db.getDealSheetSettings().company_cost_items).toEqual([]);
  });

  test("PATCH roundtrip + persistence + defensive normalization", () => {
    const updated = db.updateDealSheetSettings({
      company_cost_items: [
        { id: "a1", label: "ATS fee", amount: 500, frequency: "one_time" },
        { id: "a2", label: "VATS fee", amount: 25, frequency: "per_week" },
        { id: "a3", label: "Garbage", amount: -10, frequency: "weekly" as any }, // bad → sanitized
      ],
    });
    expect(updated.company_cost_items).toHaveLength(3);
    expect(updated.company_cost_items[0]).toEqual({ id: "a1", label: "ATS fee", amount: 500, frequency: "one_time" });
    expect(updated.company_cost_items[2].frequency).toBe("one_time"); // unknown → one_time
    expect(updated.company_cost_items[2].amount).toBe(0); // negative → 0
    expect(LS.get("ats_deal_sheet_settings")).toContain("VATS fee");
    // restore the empty default for the live-test seed parity
    db.updateDealSheetSettings({ company_cost_items: [] });
    expect(db.getDealSheetSettings().company_cost_items).toEqual([]);
  });
});

// ==================== 7. THE RECORDS BACKEND ====================

describe("v148 records — permissions wall first", () => {
  test("a plain recruiter (no grant) cannot create / edit / decide deal sheets", () => {
    loginRecruiter();
    for (const attempt of [
      () => mockApi.admin.dealSheetCreate({}),
      () => mockApi.admin.dealSheetUpdate("whatever", {}),
      () => mockApi.admin.dealSheetSubmit("whatever"),
      () => mockApi.admin.dealSheetDecide("whatever", { decision: "approved" }),
      () => mockApi.admin.dealSheetDelete("whatever"),
    ]) {
      expect(attempt).toThrow();
    }
    loginAdmin();
  });
});

describe("v148 records — create seeds identity + resolves the MSP server-side", () => {
  test("MSP comes from the CLIENT RECORD (2.5%) — a body msp_pct of 99 is IGNORED", () => {
    loginAdmin();
    mockApi.admin.clientCreate({ name: "Profit Clinic", msp_fee_pct: 2.5 });
    const cand = mockApi.admin.dealSheets().candidate_options.find((c: any) => c.recruiter_name); // one WITH an assigned recruiter
    const rec = mockApi.admin.dealSheetCreate({
      client: "Profit Clinic",
      candidate_id: cand.id,
      inputs: { ...SHEET, msp_pct: 99 }, // the body NEVER wins
      costs: [{ id: "c1", label: "VATS fee", amount: 25, frequency: "per_week" }],
    });
    expect(rec.status).toBe("draft");
    expect(rec.org_id).toBe(ORG_ID);
    expect(rec.msp_fee_pct).toBe(2.5);
    expect(rec.msp_source).toBe("client");
    expect(rec.inputs.msp_pct).toBe(2.5);
    expect(rec.client).toBe("Profit Clinic");
    expect(rec.candidate_name).toBeTruthy();
    expect(rec.recruiter_name).toBeTruthy(); // from the candidate's assigned recruiter
    expect(rec.revision).toBe(1);
    expect(rec.created_by).toBeTruthy();
    expect(rec.results.mspFee).toBeCloseTo(63 * 40 * 26 * 0.025, 2);
    expect(rec.results.costsTotal).toBe(650); // 25 × 26
    mockApi.admin.dealSheetDelete(rec.id);
    mockApi.admin.clientDelete({ client: "Profit Clinic" });
  });

  test("a job seeds the sheet: its client, deal type and own numbers", () => {
    loginAdmin();
    const job = mockApi.admin.dealSheets().job_options[0];
    const rec = mockApi.admin.dealSheetCreate({ job_id: job.id, inputs: {} });
    expect(rec.job_id).toBe(job.id);
    expect(rec.job_title).toBe(job.title);
    expect(rec.job_no).toBe(job.job_no);
    expect(rec.client).toBe(job.client);
    expect(rec.employment_type).toBe(job.employment_type);
    // the job's own numbers seed the sheet WHEN the job carries them; a job
    // with a null field falls back to the deal-type default (honest seeding)
    if (job.bill_rate != null) expect(rec.inputs.bill_rate).toBe(job.bill_rate);
    else expect(rec.inputs.bill_rate).toBeGreaterThan(0);
    if (job.guaranteed_hours != null) expect(rec.inputs.guaranteed_hours).toBe(job.guaranteed_hours);
    else expect(rec.inputs.guaranteed_hours).toBeGreaterThan(0);
    if (job.weeks != null) expect(rec.inputs.weeks).toBe(job.weeks);
    mockApi.admin.dealSheetDelete(rec.id);
  });

  test("a configured 0% MSP is RESPECTED (never silently replaced)", () => {
    loginAdmin();
    mockApi.admin.clientCreate({ name: "Zero Fee Clinic", msp_fee_pct: 0 });
    const rec = mockApi.admin.dealSheetCreate({ client: "Zero Fee Clinic", inputs: { ...SHEET } });
    expect(rec.msp_fee_pct).toBe(0);
    expect(rec.msp_source).toBe("client");
    expect(rec.results.revenue).toBeCloseTo(63 * 40 * 26, 2); // no MSP deduction
    mockApi.admin.dealSheetDelete(rec.id);
    mockApi.admin.clientDelete({ client: "Zero Fee Clinic" });
  });

  test("a client record with NO fee reads not_configured; no client falls back to the type default", () => {
    loginAdmin();
    mockApi.admin.clientCreate({ name: "No Fee Yet Clinic" });
    const flagged = mockApi.admin.dealSheetCreate({ client: "No Fee Yet Clinic", inputs: { ...SHEET } });
    expect(flagged.msp_source).toBe("not_configured");
    expect(flagged.msp_fee_pct).toBeGreaterThan(0); // the working value stays the type default
    mockApi.admin.dealSheetDelete(flagged.id);
    mockApi.admin.clientDelete({ client: "No Fee Yet Clinic" });

    const general = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    expect(general.msp_source).toBe("type_default");
    expect(general.client).toBeNull();
    expect(general.candidate_name).toBeNull();
    mockApi.admin.dealSheetDelete(general.id);
  });

  test("inputs are sanitized server-side: negatives clamp, garbage falls back to the job seed", () => {
    loginAdmin();
    const job = mockApi.admin.dealSheets().job_options[0];
    const rec = mockApi.admin.dealSheetCreate({
      job_id: job.id,
      inputs: { bill_rate: -5, pay_rate: "abc", guaranteed_hours: 45, weeks: NaN, housing_day: -100 },
    });
    expect(rec.inputs.bill_rate).toBe(0); // negative clamps (flagged as a gap)
    expect(rec.inputs.pay_rate).toBe(17.9); // garbage → the type-default seed (jobs carry no pay rate)
    expect(rec.inputs.guaranteed_hours).toBe(45); // a clean override wins over the job seed
    expect(rec.inputs.housing_day).toBe(0);
    expect(rec.results.complete).toBe(false);
    mockApi.admin.dealSheetDelete(rec.id);
  });
});

describe("v148 records — the draft → approval workflow + the freeze", () => {
  test("update recomputes SERVER-SIDE, bumps the revision and writes the history", () => {
    loginAdmin();
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    expect(rec.results.grossProfit).toBeCloseTo(9218.848, 3);
    const updated = mockApi.admin.dealSheetUpdate(rec.id, {
      inputs: { ...SHEET, bill_rate: 73 },
      costs: [],
    });
    expect(updated.revision).toBe(2);
    expect(updated.updated_by).toBeTruthy();
    // the stored results equal the lib math for the stored inputs (backend compute)
    const expected = dealCalcResult(updated.inputs);
    expect(updated.results.grossProfit).toBeCloseTo(expected.grossProfit, 6);
    expect(updated.results.grossProfit).toBeGreaterThan(rec.results.grossProfit);
    expect(updated.changes.length).toBe(1);
    expect(updated.changes[0].summary).toContain("Bill rate $63.00 → $73.00");
    expect(updated.changes[0].user_name).toBeTruthy();
    // no-change PATCH is rejected (mirrors the submission deal sheet's rule)
    expect(() => mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...SHEET, bill_rate: 73 }, costs: [] })).toThrow();
    mockApi.admin.dealSheetDelete(rec.id);
  });

  test("drafts TRACK the client record's fee; a body msp_pct still never wins", () => {
    loginAdmin();
    mockApi.admin.clientCreate({ name: "Moving Fee Clinic", msp_fee_pct: 1 });
    const rec = mockApi.admin.dealSheetCreate({ client: "Moving Fee Clinic", inputs: { ...SHEET } });
    expect(rec.msp_fee_pct).toBe(1);
    mockApi.admin.clientUpdate({ client: "Moving Fee Clinic", msp_fee_pct: 3 });
    const updated = mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...SHEET, bill_rate: 64 }, costs: [] });
    expect(updated.msp_fee_pct).toBe(3);
    expect(updated.msp_source).toBe("client");
    mockApi.admin.dealSheetDelete(rec.id);
    mockApi.admin.clientDelete({ client: "Moving Fee Clinic" });
  });

  test("submit → approve freezes the sheet: later client-fee changes NEVER move it", () => {
    loginAdmin();
    mockApi.admin.clientCreate({ name: "Freeze Fee Clinic", msp_fee_pct: 1.5 });
    const rec = mockApi.admin.dealSheetCreate({ client: "Freeze Fee Clinic", inputs: { ...SHEET } });
    const submitted = mockApi.admin.dealSheetSubmit(rec.id);
    expect(submitted.status).toBe("pending_approval");
    // a pending sheet cannot be edited
    expect(() => mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...SHEET, bill_rate: 99 }, costs: [] })).toThrow();
    const approved = mockApi.admin.dealSheetDecide(rec.id, { decision: "approved", note: "margin clears the floor" });
    expect(approved.status).toBe("approved");
    expect(approved.approved_by).toBeTruthy();
    expect(approved.approved_at).toBeTruthy();
    expect(approved.decision_note).toBe("margin clears the floor");
    // THE FREEZE: the client's fee changes later — the approved snapshot keeps 1.5%
    mockApi.admin.clientUpdate({ client: "Freeze Fee Clinic", msp_fee_pct: 9 });
    const frozen = mockApi.admin.dealSheets().records.find((r: any) => r.id === rec.id);
    expect(frozen.msp_fee_pct).toBe(1.5);
    expect(frozen.results.mspFee).toBeCloseTo((63 * 40 * 26) * 0.015, 2);
    // approved sheets are immutable and undeletable
    expect(() => mockApi.admin.dealSheetUpdate(rec.id, { inputs: { ...SHEET }, costs: [] })).toThrow();
    expect(() => mockApi.admin.dealSheetDelete(rec.id)).toThrow();
    // and the deal-type default for a NEW sheet picks up 9% (drafts track, snapshots don't)
    const fresh = mockApi.admin.dealSheetCreate({ client: "Freeze Fee Clinic", inputs: { ...SHEET } });
    expect(fresh.msp_fee_pct).toBe(9);
    mockApi.admin.dealSheetDelete(fresh.id);
    mockApi.admin.clientDelete({ client: "Freeze Fee Clinic" });
  });

  test("reject records the note; delete works for drafts, not for the rest of the flow", () => {
    loginAdmin();
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    mockApi.admin.dealSheetSubmit(rec.id);
    const rejected = mockApi.admin.dealSheetDecide(rec.id, { decision: "rejected", note: "pay package too rich" });
    expect(rejected.status).toBe("rejected");
    expect(rejected.decision_note).toBe("pay package too rich");
    // a decided sheet can no longer be re-submitted, but it CAN be deleted (redo)
    expect(() => mockApi.admin.dealSheetSubmit(rec.id)).toThrow();
    expect(mockApi.admin.dealSheetDelete(rec.id).ok).toBe(true);
    expect(mockApi.admin.dealSheets().records.find((r: any) => r.id === rec.id)).toBeUndefined();
  });
});

// ==================== 8. dealSheets() PAYLOAD PARITY ====================

describe("v148 dealSheets() — records + candidates ride along, v147 shape intact", () => {
  test("records list (newest first, org-scoped) + candidate_options shape", () => {
    loginAdmin();
    const recA = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    const recB = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET } });
    const d = mockApi.admin.dealSheets();
    expect(Array.isArray(d.records)).toBe(true);
    expect(d.records.length).toBeGreaterThanOrEqual(2);
    expect(d.records[0].created_at >= d.records[1].created_at).toBe(true); // newest first
    for (const rec of d.records) {
      expect(rec.org_id).toBe(ORG_ID);
      for (const k of ["id", "status", "deal_type", "msp_fee_pct", "msp_source", "inputs", "costs", "results", "revision", "created_by", "changes"]) {
        expect(k in rec).toBe(true);
      }
      for (const k of ["effectiveBillRate", "grossSpreadPerHour", "gmPct", "grossProfit", "estWeeklySpread", "complete", "gaps"]) {
        expect(k in rec.results).toBe(true);
      }
    }
    expect(Array.isArray(d.candidate_options)).toBe(true);
    expect(d.candidate_options.length).toBeGreaterThan(0);
    for (const c of d.candidate_options) {
      expect("id" in c && "name" in c && "recruiter_name" in c).toBe(true);
    }
    // v146/v147 parity — the desk fields all still ride
    expect(Array.isArray(d.rows)).toBe(true);
    expect(Array.isArray(d.pending)).toBe(true);
    expect(Array.isArray(d.below_target)).toBe(true);
    expect(Array.isArray(d.submitted_live)).toBe(true);
    expect(Array.isArray(d.job_options)).toBe(true);
    for (const j of d.job_options) expect("manager_name" in j).toBe(true);
    expect(typeof d.totals.count).toBe("number");
    mockApi.admin.dealSheetDelete(recA.id);
    mockApi.admin.dealSheetDelete(recB.id);
  });
});
