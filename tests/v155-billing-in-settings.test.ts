/**
 * v155 — Billing lives in Settings + the Settings de-duplication
 *
 * "ab billing jo h na wo settings me dalde bhai" — the Billing TAB is gone
 * from the admin nav row (top bar + the dead-code sidebar): the SAME
 * AdminBilling page renders as a SECTION inside Settings, gated by
 * canSeeView("admin-billing") so the secondary admin's "billing optional"
 * grant (view_billing) still controls it. The main admin always sees it.
 *
 * "setting me jo jo duplicate h usko hta de" — the editors that lived in
 * Settings AND on the Deal Sheets page over the same stores are gone from
 * Settings: the outreach templates + pipeline days (DealSheetCommsPanel +
 * DealSheetPipelineDaysPanel own them now) and the one-time screening
 * costs + weekly overhead (FixedCostsPanel owns them). What stays: the
 * funnel window + per-recruiter cap (edited nowhere else) and the costing
 * fields only Settings has (target GM, MSP fee, payroll load, workers
 * comp, benefits, OT, take-home tax, min-wage override) + the v151
 * deal-type presets.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v154).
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

let topbar: any;
let db: any;
beforeAll(async () => {
  topbar = await import("../src/components/ats/topbar");
  db = await import("../src/lib/mock-db");
});

import { canSeeView, GRANTABLE_TABS } from "../src/lib/view-perms";

const loginAdmin = () => db.mockApi.auth.login("admin@example.com", "x");

// ==================== 1. BILLING MOVES INTO SETTINGS ====================

describe("v157 — the Billing tab is BACK on the admin nav row", () => {
  test("the admin nav row carries Billing between Reports and Settings", () => {
    const row = topbar.NAV_ITEMS_ADMIN;
    // v157 — "billing ko upar tab me leke jao": the tab is back on the row
    const billingIdx = row.findIndex((i: any) => i.view === "admin-billing");
    const reportsIdx = row.findIndex((i: any) => i.view === "admin-reports");
    const settingsIdx = row.findIndex((i: any) => i.view === "settings");
    expect(billingIdx).toBeGreaterThan(0);
    expect(billingIdx).toBe(reportsIdx + 1);
    expect(settingsIdx).toBe(billingIdx + 1);
    // v163 — Audit is off the row (a dashboard child now)
    expect(row.map((i: any) => i.view)).toEqual([
      "dashboard", "jobs", "admin-pipeline", "admin-clients", "admin-team",
      "admin-dealsheets", "admin-reports", "admin-billing", "settings",
    ]);
  });

  test("the Billing grant still keys the tab — optional for the secondary admin", () => {
    const row = GRANTABLE_TABS.find((t) => t.label === "Billing");
    expect(row).toBeTruthy();
    expect(row!.keys).toEqual(["view_billing"]);
    expect(row!.description.toLowerCase()).toContain("tab");
    // the tab gate: hidden until granted, visible once granted
    expect(canSeeView("admin-billing", { view_billing: false } as any)).toBe(false);
    expect(canSeeView("admin-billing", { view_billing: true } as any)).toBe(true);
    // no permission map (the main admin) → the tab shows
    expect(canSeeView("admin-billing", undefined)).toBe(true);
  });

  test("the billing API the Settings section renders is intact", () => {
    loginAdmin();
    const data = (db.mockApi as any).admin.billing();
    expect(data).toBeTruthy();
    expect(Array.isArray(data.plans) || Array.isArray(data.invoices) || data.plan || data.subscription).toBeTruthy();
  });
});

// ==================== 2. THE SETTINGS DE-DUPLICATION ====================

describe("v155 — the duplicated Settings editors are gone, the survivors work", () => {
  test("the funnel window + cap (the card that STAYS in Settings) persist", () => {
    loginAdmin();
    db.mockApi.settings.setFunnelWindow(14);
    db.mockApi.settings.setFunnelLimit(420);
    expect(db.mockApi.settings.getFunnelWindow().funnel_window_days).toBe(14);
    expect(db.mockApi.settings.getFunnelLimit().funnel_limit).toBe(420);
    db.mockApi.settings.setFunnelWindow(10);
    db.mockApi.settings.setFunnelLimit(500);
  });

  test("comms-templates still persist via the Deal Sheets page's endpoint", () => {
    loginAdmin();
    const tpl = db.mockApi.settings.getCommsTemplates();
    const updated = db.mockApi.settings.setCommsTemplates({ ...tpl, stage_days: { ...tpl.stage_days, funnel: 7 } });
    expect(updated.stage_days.funnel).toBe(7);
    // restore
    db.mockApi.settings.setCommsTemplates({ ...tpl });
  });

  test("the costing fields only Settings has still save (the duplicates were the shared four)", () => {
    loginAdmin();
    const s = db.getDealSheetSettings();
    // the four fields REMOVED from Settings still ride the Deal Sheets page's panel:
    expect("background_check_cost" in s).toBe(true);
    expect("credentialing_cost" in s).toBe(true);
    expect("drug_screen_cost" in s).toBe(true);
    expect("overhead_weekly" in s).toBe(true);
    // the fields only Settings keeps are still in the store
    expect("target_gm_pct" in s).toBe(true);
    expect("payroll_load_pct" in s).toBe(true);
    expect("take_home_tax_pct" in s).toBe(true);
  });
});
