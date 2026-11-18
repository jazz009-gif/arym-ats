/**
 * v170 — "integration hta, uske badle crashes dikha (organisation ke hisab
 * se, jaha jaha aye wo bta)" + trial-expiring on the subs list + the
 * admin-only reminder banner fields + the dashboard glance.
 */
import { describe, expect, test } from "bun:test";

const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => LS.get(k) ?? null,
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

import { mockApi } from "../src/lib/mock-db";

const sup = () => (mockApi as any).superAdmin;
const adm = () => (mockApi as any).admin;

describe("v170 — crashes org-wise + trial reminders + glance", () => {
  test("crashesByOrg: grouped by organization with WHERE (page/source)", () => {
    mockApi.auth.login("superadmin@example.com");
    const c: any = sup().crashesByOrg();
    expect(c.orgs.length).toBe(3);
    expect(c.total_all).toBeGreaterThanOrEqual(8); // 3 demo seeds + 5 v2 seeds
    // sorted worst-org first
    for (let i = 1; i < c.orgs.length; i++) {
      expect(c.orgs[i - 1].count_all).toBeGreaterThanOrEqual(c.orgs[i].count_all);
    }
    const sunrise = c.orgs.find((g: any) => g.org_name === "Sunrise Medical Group");
    expect(sunrise.count_all).toBe(3);
    // "jaha jaha crashes aye" — the page breakdown answers it
    const pages = sunrise.by_page.map((r: any) => r.key);
    expect(pages).toContain("Pipeline board");
    expect(pages).toContain("Email pusher");
    expect(pages).toContain("Candidates list");
    expect(sunrise.by_source.some((r: any) => r.key === "window_error")).toBe(true);
    // page counts sum to the org's total
    expect(sunrise.by_page.reduce((n: number, r: any) => n + r.count, 0)).toBe(sunrise.count_all);
    // newest first
    const ats = sunrise.crashes.map((x: any) => Date.parse(x.at));
    expect([...ats].sort((a: number, b: number) => b - a)).toEqual(ats);
    // seed-once: loading twice never duplicates
    expect(sup().crashesByOrg().total_all).toBe(c.total_all);
  });

  test("crash endpoint tags the page; the ledger keeps growing", () => {
    mockApi.auth.login("superadmin@example.com");
    const before: any = sup().crashesByOrg();
    const r: any = sup().crash({ message: "Probe crash on the billing page", source: "window_error", page: "super-billing" });
    expect(r.ok).toBe(true);
    const after: any = sup().crashesByOrg();
    expect(after.total_all).toBe(before.total_all + 1);
    const demo = after.orgs.find((g: any) => g.org_name === "Demo Healthcare Staffing");
    expect(demo.crashes.some((x: any) => x.page === "super-billing")).toBe(true);
    expect(demo.by_page.some((r2: any) => r2.key === "super-billing")).toBe(true);
  });

  test("subs list carries the trial-expiring fields", () => {
    mockApi.auth.login("superadmin@example.com");
    const b: any = sup().billing();
    expect(b.subs.length).toBe(3);
    const sunrise = b.subs.find((s: any) => s.org_name === "Sunrise Medical Group");
    expect(sunrise.plan).toBe("trial");
    expect(typeof sunrise.trial_days_left).toBe("number");
    expect(sunrise.trial_ending_soon).toBe(sunrise.trial_days_left <= 7); // 14d — not yet
    const demo = b.subs.find((s: any) => s.org_name === "Demo Healthcare Staffing");
    expect(demo.trial_days_left).toBe(null);
    expect(demo.trial_ending_soon).toBe(false);
  });

  test("dashboard glance: paid subs, collected this month, trials ending", () => {
    mockApi.auth.login("superadmin@example.com");
    const ov: any = sup().overview();
    expect(ov.revenue.subs_paid).toBeGreaterThanOrEqual(1);
    expect(typeof ov.revenue.collected_this_month).toBe("number");
    expect(ov.revenue.collected_this_month).toBeGreaterThanOrEqual(0);
    expect(typeof ov.revenue.trials_ending_soon).toBe("number");
    expect(ov.revenue.mrr).toBeGreaterThan(0);
  });

  test("org admin billing payload carries the reminder fields", () => {
    mockApi.auth.login("admin@example.com");
    const d: any = adm().billing();
    expect(d.is_trial).toBe(false); // demo org is on Growth
    expect(d.trial_days_left).toBe(null);
    expect(d.amount_due).toBe(499); // the Due renewal invoice — banner fodder
    expect(d.days_to_renewal).toBeGreaterThan(0);
  });
});
