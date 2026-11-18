/**
 * v152 — deal-sheet setup round two
 *
 * "deal sheet me state minimum wage or set minimum w2 · gsa rates hum khud
 * internally apne dbs me rkhenge, yaha bs stipend as per gsa · orientation
 * me aur uske bagal me add as per clients toh rate poochna · add template ka
 * bhi option · pipeline days me funnel, submitted, inactive bs itna hi pooch"
 *
 * Covered (backend):
 *   1. THE MINIMUM W-2 — the org's own W-2 floor: a pay below it is a GAP
 *      (belowMinW2 + the gap names both dollars), beside the state wage.
 *   2. ORIENTATION "AS PER CLIENTS" — orientation_pay_mode "custom" asks the
 *      rate; the rate rides the org settings, every sheet create/update and
 *      the job's deal-sheet defaults.
 *   3. THE PIPELINE DAYS BUCKETS — funnel / submitted / inactive persist in
 *      stage_days and DRIVE the funnel window + the submitted clock (legacy
 *      dedicated-store values still win).
 *   4. ADD TEMPLATE — custom_templates roundtrip + sanitize (junk dropped,
 *      duplicates collapse).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v151).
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
let db: any;
let mockApi: any;
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const SHEET = { ...DEAL_CALC_DEFAULTS };

// ==================== 1. THE MINIMUM W-2 ====================

describe("v152 deal-calc — the org's minimum W-2 floor", () => {
  test("pay BELOW the minimum W-2 is a GAP naming both dollars (beside the state wage)", () => {
    const r = dealCalcResult({ ...SHEET, minimum_w2: 20 });
    expect(r.belowMinW2).toBe(true);
    expect(r.complete).toBe(false);
    expect(r.gaps.join(" ")).toContain("minimum W-2");
    expect(r.gaps.join(" ")).toContain("$17.90");
    expect(r.gaps.join(" ")).toContain("$20.00");
    // both floors can fire together
    const both = dealCalcResult({ ...SHEET, minimum_w2: 20, state_min_wage: 19 });
    expect(both.belowMinW2).toBe(true);
    expect(both.belowMinWage).toBe(true);
    expect(both.gaps.filter((g: string) => g.includes("below")).length).toBe(2);
  });

  test("pay ABOVE the floor is clean (and 0 = off)", () => {
    const ok = dealCalcResult({ ...SHEET, minimum_w2: 15 });
    expect(ok.belowMinW2).toBe(false);
    expect(ok.complete).toBe(true);
    const off = dealCalcResult({ ...SHEET });
    expect(off.belowMinW2).toBe(false);
  });

  test("the org's minimum W-2 FORCES onto every sheet create", () => {
    loginAdmin();
    db.updateDealSheetSettings({ minimum_w2: 18 } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, minimum_w2: 0 } });
    expect(rec.inputs.minimum_w2).toBe(18);
    mockApi.admin.dealSheetDelete(rec.id);
    db.updateDealSheetSettings({ minimum_w2: 0 } as any);
  });
});

// ==================== 2. ORIENTATION "AS PER CLIENTS" ====================

describe("v152 — orientation pay: as per clients asks the rate", () => {
  test("mode custom + rate persist; garbage normalizes (bad mode → w2, bad rate → null)", () => {
    loginAdmin();
    db.updateDealSheetSettings({ orientation_pay_mode: "custom", orientation_pay_rate: 14 } as any);
    let s = db.getDealSheetSettings();
    expect(s.orientation_pay_mode).toBe("custom");
    expect(s.orientation_pay_rate).toBe(14);
    expect(db.updateDealSheetSettings({ orientation_pay_mode: "hourly" } as any).orientation_pay_mode).toBe("w2");
    expect(db.updateDealSheetSettings({ orientation_pay_mode: "custom", orientation_pay_rate: -3 } as any).orientation_pay_rate).toBeNull();
    db.updateDealSheetSettings({ orientation_pay_mode: "w2", orientation_pay_rate: null } as any);
    s = db.getDealSheetSettings();
    expect(s.orientation_pay_mode).toBe("w2");
    expect(s.orientation_pay_rate).toBeNull();
  });

  test("a custom orientation rate FORCES onto sheet create and rides the job defaults", () => {
    loginAdmin();
    db.updateDealSheetSettings({ orientation_pay_mode: "custom", orientation_pay_rate: 14 } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, orientation_pay_rate: null } });
    expect(rec.inputs.orientation_pay_rate).toBe(14);
    mockApi.admin.dealSheetDelete(rec.id);
    const job = mockApi.jobs.list({}).items[0];
    const d = mockApi.jobs.dealSheet(job.id);
    expect(d.orientation_pay_mode).toBe("custom");
    expect(d.orientation_pay_rate).toBe(14);
    db.updateDealSheetSettings({ orientation_pay_mode: "w2", orientation_pay_rate: null } as any);
  });

  test("the job's STATE wage forces onto sheet create (the per-state table)", () => {
    loginAdmin();
    // hermetic: pick a job that HAS a state (see v151's note on items[0])
    const job = mockApi.jobs.list({}).items.find((j: any) => j.state) || mockApi.jobs.list({}).items[0];
    const st = String(job.state || "CA").toUpperCase().slice(0, 2);
    db.updateDealSheetSettings({ state_min_wages: { [st]: 21 } } as any);
    const rec = mockApi.admin.dealSheetCreate({ inputs: { ...SHEET, state_min_wage: 0 }, job_id: job.id });
    expect(rec.inputs.state_min_wage).toBe(21);
    mockApi.admin.dealSheetDelete(rec.id);
    db.updateDealSheetSettings({ state_min_wages: {} } as any);
  });
});

// ==================== 3. THE PIPELINE DAYS BUCKETS ====================

describe("v152 — pipeline days: funnel / submitted / inactive DRIVE the clocks", () => {
  test("the three buckets persist in stage_days", () => {
    loginAdmin();
    const t = mockApi.settings.setCommsTemplates({ stage_days: { funnel: 8, submitted: 12, inactive: 30 } });
    expect(t.stage_days.funnel).toBe(8);
    expect(t.stage_days.submitted).toBe(12);
    expect(t.stage_days.inactive).toBe(30);
    expect(db.getCommsTemplates().stage_days.submitted).toBe(12);
  });

  test("submitted → the funnel's submitted clock; funnel → the funnel window", () => {
    expect(db.getSubmittedFunnelDays()).toBe(12); // default dedicated store (10) → the admin's 12
    expect(db.getFunnelWindowDays()).toBe(8);
  });

  test("a legacy dedicated-store value still wins as the override", () => {
    db.setSubmittedFunnelDays(20);
    expect(db.getSubmittedFunnelDays()).toBe(20);
    db.setSubmittedFunnelDays(0); // back to the default → the stage_days value rules again
    expect(db.getSubmittedFunnelDays()).toBe(12);
    // restore for the other test files
    mockApi.settings.setCommsTemplates({ stage_days: {} });
    db.updateDealSheetSettings({} as any);
  });
});

// ==================== 4. ADD TEMPLATE ====================

describe("v152 — add template: custom templates roundtrip + sanitize", () => {
  test("a custom template persists beside the built-ins", () => {
    loginAdmin();
    const t = mockApi.settings.setCommsTemplates({
      custom_templates: [{ key: "t-abc", label: "Interview follow-up", body: "Hi {{firstName}} — quick nudge about {{job_title}}." }],
    });
    expect(t.custom_templates.length).toBe(1);
    expect(t.custom_templates[0].label).toBe("Interview follow-up");
    expect(db.getCommsTemplates().custom_templates[0].key).toBe("t-abc");
  });

  test("sanitize: junk dropped, labels capped, duplicates collapse on the key", () => {
    const t = mockApi.settings.setCommsTemplates({
      custom_templates: [
        { key: "t-1", label: "  Padded  ", body: "B1" },
        { key: "", label: "no key" } as any,
        { key: "t-2", label: "" } as any,
        { key: "t-1", label: "DUPLICATE", body: "B2" },
        "garbage" as any,
      ],
    });
    expect(t.custom_templates.length).toBe(1);
    expect(t.custom_templates[0].label).toBe("Padded");
    expect(t.custom_templates[0].body).toBe("B1");
    mockApi.settings.setCommsTemplates({ custom_templates: [] });
    expect(db.getCommsTemplates().custom_templates.length).toBe(0);
  });
});
