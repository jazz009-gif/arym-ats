/**
 * v169 — the owner's cost book ("apne liye revenue calculate"): hosting, AI,
 * storage, banner, maintenance, misc — month-wise, against paid revenue,
 * with per-org attribution and the maintenance banner.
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

describe("v169 — costs & profit + maintenance banner", () => {
  test("costs(): the ledger + month-wise revenue/cost/profit math", () => {
    mockApi.auth.login("superadmin@example.com");
    const c: any = sup().costs();
    expect(c.entries.length).toBeGreaterThanOrEqual(15); // the seed book
    expect(c.categories).toContain("hosting");
    expect(c.categories).toContain("banner");
    expect(c.categories).toContain("maintenance");
    expect(c.orgs.length).toBe(3);
    // profit = revenue - costs for EVERY month, no exceptions
    for (const m of c.months) {
      expect(m.profit).toBe(m.revenue - m.costs);
    }
    // paid invoice history makes at least one month earn
    expect(c.months.some((m: any) => m.revenue > 0)).toBe(true);
    // attributed seed: demo org's AI overage rides org-001
    expect(c.entries.some((e: any) => e.org_id === "org-001" && e.category === "ai")).toBe(true);
  });

  test("costAdd: validation + entry + audit", () => {
    mockApi.auth.login("superadmin@example.com");
    expect(() => sup().costAdd({ category: "rocket-fuel", amount: 10 })).toThrow();
    expect(() => sup().costAdd({ category: "hosting", amount: 0 })).toThrow();
    expect(() => sup().costAdd({ category: "hosting", amount: 10, org_id: "nope" })).toThrow();
    const before: any = sup().costs();
    const lastMonth = before.months[before.months.length - 2].month;
    const r: any = sup().costAdd({ month: lastMonth, category: "storage", amount: 55, org_id: "org-002", note: "extra buckets" });
    expect(r.ok).toBe(true);
    const after: any = sup().costs();
    const m = after.months.find((x: any) => x.month === lastMonth);
    expect(m.costs).toBe(before.months.find((x: any) => x.month === lastMonth).costs + 55);
    expect(m.profit).toBe(m.revenue - m.costs);
    const aud: any[] = sup().audit();
    const hit = aud.find((a) => a.action === "cost_entry_added" && a.text.includes("55"));
    expect(hit).toBeTruthy();
    expect(hit.org).toBe("Sunrise Medical Group");
  });

  test("costDelete: removes the entry + audits", () => {
    mockApi.auth.login("superadmin@example.com");
    const c: any = sup().costs();
    const seeded = c.entries.find((e: any) => e.category === "banner");
    expect(seeded).toBeTruthy();
    sup().costDelete({ id: seeded.id });
    const after: any = sup().costs();
    expect(after.entries.some((e: any) => e.id === seeded.id)).toBe(false);
    expect(sup().audit().some((a: any) => a.action === "cost_entry_deleted")).toBe(true);
    expect(() => sup().costDelete({ id: "cost-ghost" })).toThrow();
  });

  test("maintenance banner: on, message, org console sees it, off", () => {
    mockApi.auth.login("superadmin@example.com");
    const s: any = sup().maintenanceSet({ on: true, message: "Server migration — back by 6pm" });
    expect(s.on).toBe(true);
    expect(s.message).toBe("Server migration — back by 6pm");
    mockApi.auth.login("admin@example.com");
    const st: any = adm().platformStatus();
    expect(st.maintenance).toBe(true);
    expect(st.message).toContain("migration");
    mockApi.auth.login("superadmin@example.com");
    const off: any = sup().maintenanceSet({ on: false });
    expect(off.on).toBe(false);
    // default message kicks in when none given
    const again: any = sup().maintenanceSet({ on: true });
    expect(again.message).toContain("Scheduled maintenance");
    expect(adm().platformStatus().maintenance).toBe(true);
    sup().maintenanceSet({ on: false });
    expect(adm().platformStatus().maintenance).toBe(false);
    expect(sup().audit().some((a: any) => a.action === "maintenance_enabled")).toBe(true);
    expect(sup().audit().some((a: any) => a.action === "maintenance_disabled")).toBe(true);
  });
});
