/**
 * v145 — DEAL SHEET CALCULATOR + TEMPLATES & PIPELINE ACCEPTANCE TESTS
 *
 * The org's deal-sheet spreadsheet is now a live calculator on the Deal
 * Sheets tab (admin), with an ATS-cost deduction and the gross-profit
 * verdict. Settings gains "Templates & Pipeline" (email / offer / SMS /
 * Facebook templates + funnel window / cap + per-stage target days) and
 * the previously-dead Deal Sheet Financials card gets a real endpoint.
 * The admin nav order becomes Team → Deal Sheets → Reports.
 *
 * Covered here:
 *   1. Calculator math — the org spreadsheet's worked example reproduces
 *      EXACTLY (weekly comp $1,246 / $716 / $1,962; company total cost
 *      $55,645.95), with the one honest fix: the sheet's formula only
 *      deducted 0.01% MSP (a spreadsheet bug) — the calculator deducts the
 *      full MSP fee the user typed.
 *   2. ATS cost — one-time and per-week both deduct from gross profit;
 *      GP/hr and GM% move with it.
 *   3. Edge cases — zero revenue → GM 0 (no divide-by-zero), per-week ATS
 *      scales by weeks.
 *   4. Comms templates store — defaults empty, set/get roundtrip,
 *      stage_days merge, localStorage persistence.
 *   5. Deal-sheet settings store — burden defaults (payroll 18% + WC 5% =
 *      the 23% the calculator seeds), roundtrip + persistence.
 *   6. Nav order — Team < Deal Sheets < Reports in BOTH the sidebar and
 *      the topbar admin rows (source-level check, no React mount).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142/v143/v144).
 */

import { describe, test, expect, beforeAll } from "bun:test";
import { readFileSync } from "node:fs";

// ---- localStorage shim (must run before the mock-db import) --------------
const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (LS.has(k) ? (LS.get(k) as string) : null),
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

const { dealCalcResult, DEAL_CALC_DEFAULTS, usd2 } = await import("../src/lib/deal-calc");
let db: any;
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
});

// The org's worked example, straight off the spreadsheet screenshot
const SHEET_INPUTS = { ...DEAL_CALC_DEFAULTS }; // 63 BR · 17.90 pay · 40h · 26wks · 16 trn · 110/68 · 23% · MSP 1%

// ==================== 1. CALCULATOR MATH ====================

describe("v145 deal sheet calculator — the org spreadsheet, exactly", () => {
  const r = dealCalcResult(SHEET_INPUTS);

  test("weekly pay package matches the sheet to the cent", () => {
    expect(r.weeklyStipend).toBe(1246); // (110 + 68) × 7 — tax-free stipend
    expect(r.weeklyW2).toBe(716); // 17.90 × 40
    expect(r.weeklyGross).toBe(1962); // W-2 + stipend
    expect(r.otRate).toBeCloseTo(26.85, 2); // 17.90 × 1.5 (the sheet rounds to 26.9)
    expect(r.trainingCost).toBeCloseTo(286.4, 2); // 16 × 17.90, outside the guaranteed hours
  });

  test("revenue deducts the FULL MSP fee (the sheet's 0.01% was a formula bug)", () => {
    expect(r.grossBillings).toBe(65520); // 63 × 40 × 26
    expect(r.mspFee).toBeCloseTo(655.2, 2);
    expect(r.revenue).toBeCloseTo(64864.8, 2); // sheet showed 65,513.45 = billings × 0.9999
  });

  test("company total cost is the sheet's EXACT $55,645.95", () => {
    expect(r.wagesTotal).toBe(18616); // 716 × 26
    expect(r.stipendTotal).toBe(32396); // 1,246 × 26
    expect(r.burdenAmt).toBeCloseTo(4347.552, 3); // (wages + training) × 23% — stipends carry no burden
    expect(r.companyCost).toBeCloseTo(55645.95, 2); // the screenshot's green-box number, to the cent
  });

  test("gross profit lands at $9,218.85 → $8.86/hr → 14.21% GM", () => {
    expect(r.grossProfit).toBeCloseTo(9218.848, 2);
    expect(r.gpPerHour).toBeCloseTo(8.86428, 4);
    expect(r.gmPct).toBeCloseTo(14.2124, 3);
  });

  test("usd2 formats with cents and thousands separators", () => {
    expect(usd2(64864.8)).toBe("$64,864.80");
    expect(usd2(0)).toBe("$0.00");
  });
});

// ==================== 2. ATS COST ====================

describe("v145 ATS cost deduction", () => {
  test("one-time ATS cost comes straight off gross profit", () => {
    const r = dealCalcResult({ ...SHEET_INPUTS, ats_cost: 500, ats_basis: "one_time" });
    expect(r.atsTotal).toBe(500);
    expect(r.totalCost).toBeCloseTo(56145.952, 2);
    expect(r.grossProfit).toBeCloseTo(8718.848, 2);
    expect(r.gpPerHour).toBeCloseTo(8.38351, 4);
    expect(r.gmPct).toBeCloseTo(13.44157, 3);
  });

  test("per-week ATS cost scales by the contract length", () => {
    const r = dealCalcResult({ ...SHEET_INPUTS, ats_cost: 25, ats_basis: "per_week" });
    expect(r.atsTotal).toBe(650); // 25 × 26 wks
    expect(r.grossProfit).toBeCloseTo(8568.848, 2);
  });

  test("ATS cost 0 costs nothing (the default state)", () => {
    const r = dealCalcResult({ ...SHEET_INPUTS });
    expect(r.atsTotal).toBe(0);
    expect(r.totalCost).toBe(r.companyCost);
  });
});

// ==================== 3. EDGE CASES ====================

describe("v145 calculator edges", () => {
  test("zero bill rate → zero revenue, GM 0, no divide-by-zero blowups", () => {
    const r = dealCalcResult({ ...SHEET_INPUTS, bill_rate: 0 });
    expect(r.revenue).toBe(0);
    expect(r.gmPct).toBe(0);
    expect(Number.isFinite(r.grossProfit)).toBe(true);
  });

  test("zero guaranteed hours → GP/hr guards to 0", () => {
    const r = dealCalcResult({ ...SHEET_INPUTS, guaranteed_hours: 0 });
    expect(r.gpPerHour).toBe(0);
    expect(r.totalHours).toBe(0);
  });

  test("a fat pay rate flips the deal red-side (negative GP still computes)", () => {
    const r = dealCalcResult({ ...SHEET_INPUTS, pay_rate: 45 });
    expect(r.grossProfit).toBeLessThan(0);
    expect(r.gmPct).toBeLessThan(0);
  });
});

// ==================== 4. COMMS TEMPLATES STORE ====================

describe("v145 comms templates store (Settings → Templates & Pipeline)", () => {
  test("defaults: every template empty, no stage days", () => {
    // factory-fresh store — full-suite runs may carry a funnel key another
    // file wrote into the SAME in-memory comms singleton (v155's roundtrip
    // writes funnel: 7); resetCommsTemplates() is the v150 true reset
    db.resetCommsTemplates();
    const t = db.getCommsTemplates();
    expect(t.email_template).toBe("");
    expect(t.offer_email_template).toBe("");
    expect(t.message_template).toBe("");
    expect(t.facebook_template).toBe("");
    expect(t.followup_template).toBe("");
    expect(t.interview_template).toBe("");
    expect(t.stage_days).toEqual({});
  });

  test("set/get roundtrip keeps every field and persists to localStorage", () => {
    db.setCommsTemplates({
      email_template: "Hi {{firstName}} — {{job_title}} at {{company}}?",
      message_template: "Hi {{firstName}}, it's {{recruiter_name}}",
      facebook_template: "Hey {{firstName}}!",
      stage_days: { SUBMITTED: 5, OFFER: 3 },
    });
    const t = db.getCommsTemplates();
    expect(t.email_template).toContain("{{job_title}}");
    expect(t.message_template).toContain("{{recruiter_name}}");
    expect(t.facebook_template).toBe("Hey {{firstName}}!");
    expect(t.stage_days.SUBMITTED).toBe(5);
    // persisted
    expect(LS.get("ats_comms_templates")).toContain("SUBMITTED");
    // and a fresh load reads it back
    const reloaded = db.getCommsTemplates();
    expect(reloaded.stage_days.OFFER).toBe(3);
  });

  test("stage_days merge — new keys join, old keys survive", () => {
    db.setCommsTemplates({ stage_days: { INTERVIEW: 7 } });
    const t = db.getCommsTemplates();
    expect(t.stage_days.SUBMITTED).toBe(5); // from the earlier save
    expect(t.stage_days.INTERVIEW).toBe(7); // the new one
    expect(t.email_template).toContain("{{firstName}}"); // templates untouched
  });
});

// ==================== 5. DEAL-SHEET SETTINGS STORE ====================

describe("v145 deal-sheet settings store (now actually wired)", () => {
  test("defaults seed the calculator: payroll 18% + WC 5% = the 23% burden", () => {
    const s = db.getDealSheetSettings();
    expect(s.msp_fee_pct).toBe(1);
    expect(s.payroll_load_pct + s.workers_comp_pct).toBe(23);
    expect(s.default_ot_multiplier).toBe(1.5);
    expect(s.target_gm_pct).toBe(20);
  });

  test("PATCH roundtrip + persistence", () => {
    const updated = db.updateDealSheetSettings({ msp_fee_pct: 2, payroll_load_pct: 20 });
    expect(updated.msp_fee_pct).toBe(2);
    expect(updated.payroll_load_pct).toBe(20);
    expect(db.getDealSheetSettings().msp_fee_pct).toBe(2);
    expect(LS.get("ats_deal_sheet_settings")).toContain('"msp_fee_pct":2');
    // restore for the live-test seed parity
    db.updateDealSheetSettings({ msp_fee_pct: 1, payroll_load_pct: 18 });
  });

  test("mockApi.settings exposes both stores (the endpoints the UI calls)", () => {
    expect(typeof db.mockApi.settings.getCommsTemplates).toBe("function");
    expect(typeof db.mockApi.settings.setCommsTemplates).toBe("function");
    expect(typeof db.mockApi.settings.getDealSheetSettings).toBe("function");
    expect(typeof db.mockApi.settings.updateDealSheetSettings).toBe("function");
    // v150 — the comms templates WRITE joined the admin wall (requireAdmin
    // on the endpoint); this test never logged in, so sit as the admin first.
    db.mockApi.auth.login("admin@example.com", "x");
    const viaApi = db.mockApi.settings.setCommsTemplates({ offer_email_template: "Offer letter body" });
    expect(viaApi.offer_email_template).toBe("Offer letter body");
    expect(db.mockApi.settings.getCommsTemplates().offer_email_template).toBe("Offer letter body");
  });
});

// ==================== 6. NAV ORDER ====================

describe("v145 nav order — Team → Deal Sheets → Reports", () => {
  const sidebar = readFileSync(new URL("../src/components/ats/sidebar.tsx", import.meta.url), "utf8");
  const topbar = readFileSync(new URL("../src/components/ats/topbar.tsx", import.meta.url), "utf8");

  test("sidebar admin row: Team < Deal Sheets < Reports", () => {
    const row = sidebar.slice(sidebar.indexOf("NAV_ITEMS_ADMIN"));
    expect(row.indexOf("admin-team")).toBeGreaterThan(-1);
    expect(row.indexOf("admin-dealsheets")).toBeGreaterThan(row.indexOf("admin-team"));
    expect(row.indexOf("admin-reports")).toBeGreaterThan(row.indexOf("admin-dealsheets"));
  });

  test("topbar admin row mirrors the same order", () => {
    const row = topbar.slice(topbar.indexOf("NAV_ITEMS_ADMIN"));
    expect(row.indexOf("admin-team")).toBeGreaterThan(-1);
    expect(row.indexOf("admin-dealsheets")).toBeGreaterThan(row.indexOf("admin-team"));
    expect(row.indexOf("admin-reports")).toBeGreaterThan(row.indexOf("admin-dealsheets"));
  });

  test("staff pool mirrors the order; the manager's own row is untouched", () => {
    // v139 — the manager rides the NAV_ITEMS_STAFF pool filtered by their
    // permission map: the tail order only shows for roles GRANTED the tabs
    const staff = topbar.slice(topbar.indexOf("NAV_ITEMS_STAFF"), topbar.indexOf("NAV_ITEMS_ADMIN"));
    expect(staff.indexOf("admin-team")).toBeGreaterThan(-1);
    expect(staff.indexOf("admin-dealsheets")).toBeGreaterThan(staff.indexOf("admin-team"));
    expect(staff.indexOf("admin-reports")).toBeGreaterThan(staff.indexOf("admin-dealsheets"));
    // the sidebar's manager row stays exactly the manager's four + my-team
    const sidebarMgr = sidebar.slice(sidebar.indexOf("NAV_ITEMS_MANAGER"), sidebar.indexOf("NAV_ITEMS_ADMIN"));
    expect(sidebarMgr.indexOf("admin-dealsheets")).toBe(-1);
    expect(sidebarMgr.indexOf("my-team")).toBeGreaterThan(-1);
  });
});
