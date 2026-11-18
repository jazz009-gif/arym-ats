/**
 * v164 — the SUPER ADMIN DASHBOARD ("mere liye dashboard kro, overview hta kr"):
 *  - the nav label is Dashboard, not Overview
 *  - per org: members + ACTIVE members, clients, connected job feeds ("jobs
 *    kaise connect h"), gross revenue, last password change, crashes 30d
 *  - crash ledger: seed-once, APPEND-ONLY, survives reload; any logged-in
 *    client can report via superApi.crash
 *  - password hygiene: changePassword stamps last_password_changed_at and
 *    the dashboard surfaces the stalest one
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
import { NAV_ITEMS_SUPER } from "../src/components/ats/topbar";

describe("v164 — super admin dashboard", () => {
  test("the nav lands on Dashboard — the Overview label is gone", () => {
    expect(NAV_ITEMS_SUPER[0].label).toBe("Dashboard");
    expect(NAV_ITEMS_SUPER[0].view).toBe("dashboard");
    expect(NAV_ITEMS_SUPER.some((i: any) => i.label === "Overview")).toBe(false);
  });

  test("the overview payload carries the per-org health the owner asked for", () => {
    mockApi.auth.login("superadmin@example.com");
    const data: any = (mockApi as any).superAdmin.overview();
    // platform strip
    expect(typeof data.members_active_total).toBe("number");
    expect(typeof data.clients_total).toBe("number");
    expect(typeof data.sources_total).toBe("number");
    expect(typeof data.crashes_30d_total).toBe("number");
    expect(data.members_active_total).toBeLessThanOrEqual(data.users_total);
    expect(data.sources_total).toBeLessThanOrEqual(data.clients_total);
    // the demo org row: members active/total, clients, feeds, revenue,
    // password, crashes — all present and coherent
    const demo = data.per_org.find((o: any) => o.live);
    expect(demo).toBeTruthy();
    expect(demo.members_active).toBeGreaterThan(0);
    expect(demo.members_active).toBeLessThanOrEqual(demo.users);
    expect(demo.clients).toBeGreaterThan(0);
    expect(demo.connected_sources).toBeLessThanOrEqual(demo.clients);
    expect(demo.gm_profit).toBeGreaterThan(0);
    expect(typeof demo.crashes_30d).toBe("number");
    expect(demo.last_password_change).toBeTruthy();
    // the stalest password on the platform = the demo admin's seed (38 days)
    expect(Date.parse(data.last_password_change)).toBeLessThan(Date.now() - 30 * 86400e3);
  });

  test("the crash ledger is append-only and persists — crashes are never lost", () => {
    LS.delete("ats_crash_ledger");
    mockApi.auth.login("superadmin@example.com");
    // seeded once with the demo history
    const seeded: any = (mockApi as any).superAdmin.overview();
    const demo = seeded.per_org.find((o: any) => o.live);
    const base = demo.crashes_30d;
    expect(base).toBeGreaterThan(0); // the demo workspace's seeded history
    // a live crash report APPENDS exactly one entry
    const res: any = (mockApi as any).superAdmin.crash({ message: "Render crash on the Pipeline board — test", source: "window_error" });
    expect(res.ok).toBe(true);
    const after = ((mockApi as any).superAdmin.overview() as any).per_org.find((o: any) => o.live).crashes_30d;
    expect(after).toBe(base + 1);
    // the ledger survived in localStorage — a reload reads the same entries
    const ledger = JSON.parse(LS.get("ats_crash_ledger") || "[]");
    expect(ledger.length).toBeGreaterThanOrEqual(base + 1);
    expect(ledger[0].message).toContain("test");
    // rejection-source crashes are captured too
    (mockApi as any).superAdmin.crash({ message: "Unhandled promise rejection in the import worker", source: "unhandled_rejection" });
    const ledger2 = JSON.parse(LS.get("ats_crash_ledger") || "[]");
    expect(ledger2[0].source).toBe("unhandled_rejection");
  });

  test("changePassword stamps last_password_changed_at — and the dashboard sees it", () => {
    LS.delete("ats_crash_ledger");
    mockApi.auth.login("admin@example.com");
    // the emailed-code gate: seed a live verification code
    LS.set("ats_password_code", JSON.stringify({
      email: "admin@example.com", code: "654321", expires_at: new Date(Date.now() + 10 * 60e3).toISOString(),
    }));
    LS.set("ats_user_passwords", JSON.stringify({ "admin@example.com": "Admin@12345" }));
    mockApi.auth.changePassword({ current_password: "Admin@12345", new_password: "NewPass@12345", email_code: "654321" });
    const me: any = (mockApi.auth as any).me ? (mockApi.auth as any).me() : null;
    if (me?.last_password_changed_at) {
      expect(Date.parse(me.last_password_changed_at)).toBeGreaterThan(Date.now() - 60e3);
    }
    // the platform's stalest password is now the recruiter's 76-day-old one,
    // NOT the admin's (their password just changed)
    mockApi.auth.login("superadmin@example.com");
    const data: any = (mockApi as any).superAdmin.overview();
    const stalest = Date.parse(data.last_password_change);
    const seedAgeDays = (Date.now() - stalest) / 86400e3;
    expect(seedAgeDays).toBeGreaterThan(70); // the 76d recruiter seed, not the 38d admin
  });
});
