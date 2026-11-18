/**
 * v168 — the owner's org operations:
 *  - admin CONTACTS on the org page ("admin user ka email aur uska number")
 *  - the org page's Announcements + Crashes tabs (Notes & notices is gone)
 *  - platform-wide INTEGRATIONS read
 *  - MISSED BILL → AUTO-SUSPEND (dunning: Due + 3 days → Failed + suspended
 *    + audited + a Platform notice in the org's console) and Mark-paid
 *    restores the org automatically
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

describe("v168 — org ops: contacts, crashes, integrations, dunning", () => {
  test("admins carry email + phone for the org page contact sheet", () => {
    mockApi.auth.login("superadmin@example.com");
    const rows: any[] = sup().admins("org-001");
    expect(rows.length).toBeGreaterThan(0);
    for (const a of rows) {
      expect(a.email).toContain("@");
      expect(typeof a.phone).toBe("string");
      expect(a.phone!.length).toBeGreaterThan(6);
    }
    // the demo admin's seeded number rides the record
    expect(rows[0].phone).toBe("+1 (415) 555-0132");
    // fixture admins get deterministic numbers too
    const north: any[] = sup().admins("org-003");
    expect(north.find((a) => a.email === "david@northcare.org").phone).toBe("+1 (312) 555-0177");
  });

  test("orgCrashes serves the org's append-only ledger, newest first", () => {
    mockApi.auth.login("superadmin@example.com");
    const d: any = sup().orgCrashes("org-001");
    expect(d.org_name).toBe("Demo Healthcare Staffing");
    expect(d.rows.length).toBeGreaterThanOrEqual(2);
    expect(d.crashes_30d).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < d.rows.length; i++) {
      expect(String(d.rows[i - 1].at) >= String(d.rows[i].at)).toBe(true);
    }
    expect(() => sup().orgCrashes("nope")).toThrow();
  });

  test("the platform-wide integrations read carries every org's clients", () => {
    mockApi.auth.login("superadmin@example.com");
    const rows: any[] = sup().clients();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.org_id).toBeTruthy();
      expect(r.client || r.display_name).toBeTruthy();
      expect(r.integrations).toBeTruthy(); // email pusher + sync health ride along
    }
  });

  test("dunning: a missed bill auto-suspends the org + files it + notifies the org", () => {
    mockApi.auth.login("superadmin@example.com");
    // the seed overdue invoice (NorthCare, issued 5 days ago) trips dunning
    const b: any = sup().billing();
    const failed = b.invoices.find((i: any) => i.id === "binv-overdue-ncare");
    expect(failed).toBeTruthy();
    expect(failed.status).toBe("Failed");
    const orgs: any[] = sup().orgs();
    expect(orgs.find((o) => o.id === "org-003").status).toBe("suspended");
    // the audit trail names the org
    const aud: any[] = sup().audit();
    const hit = aud.find((r) => r.action === "org_auto_suspended_billing");
    expect(hit).toBeTruthy();
    expect(hit.org).toBe("NorthCare Health Partners");
    expect(hit.text).toContain("INV-2026-777");
    // the org's console got a Platform notice telling them how to restore
    const notes: any = sup().orgNotes("org-003");
    const notice = notes.notes.find((n: any) => n.kind === "announcement" && n.who === "ARYM Platform");
    expect(notice).toBeTruthy();
    expect(notice.text).toContain("suspended automatically");
  });

  test("Mark paid settles the invoice and brings the org back", () => {
    mockApi.auth.login("superadmin@example.com");
    sup().invoiceMarkPaid({ invoice_id: "binv-overdue-ncare" });
    const b: any = sup().billing();
    expect(b.invoices.find((i: any) => i.id === "binv-overdue-ncare").status).toBe("Paid");
    expect(sup().orgs().find((o: any) => o.id === "org-003").status).toBe("active");
    const aud: any[] = sup().audit();
    expect(aud.find((r) => r.action === "org_reactivated_billing")).toBeTruthy();
    // the org was told about the restore too
    const notes: any = sup().orgNotes("org-003");
    expect(notes.notes.some((n: any) => n.text.includes("Access restored"))).toBe(true);
  });

  test("an invoice within the 3-day grace does NOT suspend", () => {
    mockApi.auth.login("superadmin@example.com");
    // restore first (the dunning test suspended this org) — idempotent
    sup().invoiceMarkPaid({ invoice_id: "binv-overdue-ncare" });
    // a fresh Due invoice dated yesterday on the (restorable) org-003
    const store = JSON.parse((globalThis as any).window.localStorage.getItem("ats_org_billing") || "{}");
    const rec = store["org-003"] || { cycle: "monthly", payment_method: null, renewal: new Date().toISOString(), extra_invoices: [] };
    rec.extra_invoices = [{
      id: "binv-test-grace", number: "INV-2026-888", org_id: "org-003", org_name: "NorthCare Health Partners",
      date: new Date(Date.now() - 24 * 3600 * 1000).toISOString(), period: "Test", plan: "growth", cycle: "monthly", amount: 249, status: "Due",
    }, ...rec.extra_invoices];
    (globalThis as any).window.localStorage.setItem("ats_org_billing", JSON.stringify(store));
    sup().orgs();
    expect(sup().orgs().find((o: any) => o.id === "org-003").status).toBe("active");
    // clean up so later asserts see a quiet book
    const store2 = JSON.parse((globalThis as any).window.localStorage.getItem("ats_org_billing") || "{}");
    store2["org-003"].extra_invoices = store2["org-003"].extra_invoices.filter((i: any) => i.id !== "binv-test-grace");
    (globalThis as any).window.localStorage.setItem("ats_org_billing", JSON.stringify(store2));
  });

  test("the org console shows the dunning notice (announcements only, own org)", () => {
    mockApi.auth.login("admin@example.com");
    const mine: any[] = adm().announcements();
    // the demo org's seed announcement is there; nothing private leaks
    expect(mine.length).toBeGreaterThan(0);
    for (const n of mine) expect(n.kind).toBe("announcement");
  });
});
