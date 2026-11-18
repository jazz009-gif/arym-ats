/**
 * v166 — the SUPER ADMIN console, "mere related" ("kisse mai kya kya dekhna
 * chahta hu"):
 *  - dashboard: the platform revenue graph data (6-month history) + org count
 *  - organization → admins: name, email AND the working password
 *  - audit log: organization entries + the system trail ("organisation ke
 *    hisab se aur uske baad system")
 *  - Billings & Invoices: subscriptions + the full invoice book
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

describe("v166 — super admin console, the owner's view", () => {
  test("the dashboard carries the revenue graph + org count", () => {
    mockApi.auth.login("superadmin@example.com");
    const data: any = sup().overview();
    expect(Array.isArray(data.revenue.history)).toBe(true);
    expect(data.revenue.history.length).toBe(6);
    for (const h of data.revenue.history) {
      expect(typeof h.month).toBe("string");
      expect(h.amount).toBeGreaterThanOrEqual(0);
    }
    expect(data.revenue.mrr).toBeGreaterThanOrEqual(0);
    expect(data.revenue.arr).toBe(data.revenue.mrr * 12);
    // "kitni organisation" — the count KPI rides the same payload
    expect(data.orgs_total).toBeGreaterThanOrEqual(3);
  });

  test("org admins expose name, email and the working password", () => {
    mockApi.auth.login("superadmin@example.com");
    // fixture org: deterministic seeded logins
    const north: any[] = sup().admins("org-003");
    expect(north.length).toBeGreaterThanOrEqual(2);
    for (const a of north) {
      expect(a.name).toBeTruthy();
      expect(a.email).toContain("@");
      expect(typeof a.password).toBe("string");
      expect(a.password.length).toBeGreaterThanOrEqual(8);
      expect(a.password).toMatch(/@/);
    }
    // same admin → same password (deterministic, not random per call)
    const again: any[] = sup().admins("org-003");
    expect(again[0].password).toBe(north[0].password);
    // the demo org's admin: whatever was recorded in the v156 password store
    // (fresh LS → not recorded → null, the UI shows "not recorded")
    const demo: any[] = sup().admins("org-001");
    expect(demo[0].email).toBe("admin@example.com");
    expect(demo[0].password).toBeNull();
    LS.set("ats_user_passwords", JSON.stringify({ "admin@example.com": "Admin@12345" }));
    const demoAfter: any[] = sup().admins("org-001");
    expect(demoAfter[0].password).toBe("Admin@12345");
    LS.delete("ats_user_passwords");
  });

  test("the audit feed splits organization entries from the system trail", () => {
    mockApi.auth.login("superadmin@example.com");
    const rows: any[] = sup().audit();
    const orgRows = rows.filter((r) => r.org !== "—");
    const systemRows = rows.filter((r) => r.org === "—");
    expect(orgRows.length).toBeGreaterThan(0);
    expect(systemRows.length).toBeGreaterThan(0);
    // every org row names a real organization; system rows are platform-level
    const orgNames = new Set(orgRows.map((r) => r.org));
    expect(orgNames.has("Demo Healthcare Staffing")).toBe(true);
    expect(orgNames.size).toBeGreaterThanOrEqual(2);
    expect(systemRows.some((r) => r.category === "system")).toBe(true);
  });

  test("Billings & Invoices: subscriptions + invoice book + revenue trend", () => {
    mockApi.auth.login("superadmin@example.com");
    const b: any = sup().billing();
    expect(b.subs.length).toBeGreaterThanOrEqual(3);
    for (const s of b.subs) {
      expect(["trial", "growth"]).toContain(s.plan);
      expect(typeof s.mrr).toBe("number");
      expect(s.renewal).toBeTruthy();
    }
    expect(b.invoices.length).toBeGreaterThan(0);
    for (const inv of b.invoices) {
      expect(inv.number).toMatch(/^INV-/);
      // v168 — a real invoice unpaid 3 days past due flips to "Failed" (dunning)
      expect(["Paid", "Due", "Failed"]).toContain(inv.status);
      expect(inv.amount).toBeGreaterThan(0);
    }
    // the Due invoice for the demo org's renewal sits in the book
    expect(b.invoices.some((i: any) => i.status === "Due")).toBe(true);
    expect(b.revenue_history.length).toBe(6);
    expect(b.mrr_total).toBeGreaterThan(0);
  });
});
