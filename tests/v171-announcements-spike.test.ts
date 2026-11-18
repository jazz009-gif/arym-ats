/**
 * v171 — "crashes ke bagal me announcements (kisko dikhana + kitne bje)" +
 * "crash spike pe maintenance banner ka quick option".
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

describe("v171 — announcements beside crashes + spike maintenance", () => {
  test("announcements: audience + schedule + derived status", () => {
    mockApi.auth.login("superadmin@example.com");
    const a0: any = sup().announcementsAll();
    expect(a0.orgs.length).toBe(3);
    expect(a0.rows.length).toBeGreaterThanOrEqual(2); // seeds
    expect(a0.rows.every((r: any) => r.status === "sent")).toBe(true); // seeds are in the past

    sup().announcementAdd({ message: "Probe all-orgs notice", audience: "all" });
    const future = new Date(Date.now() + 86400e3).toISOString();
    sup().announcementAdd({ message: "Probe scheduled notice", audience: "org", org_id: "org-002", scheduled_at: future });
    expect(() => sup().announcementAdd({ message: "bad org", audience: "org", org_id: "nope" })).toThrow();
    expect(() => sup().announcementAdd({ message: "hi", audience: "all" })).toThrow(); // too short

    const a1: any = sup().announcementsAll();
    const scheduled = a1.rows.find((r: any) => r.message === "Probe scheduled notice");
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.org_name).toBe("Sunrise Medical Group");
    const posted = a1.rows.find((r: any) => r.message === "Probe all-orgs notice");
    expect(posted.status).toBe("sent");
    // newest first
    expect(a1.rows[0].created_at >= a1.rows[1].created_at).toBe(true);
  });

  test("org side: audience filtering + scheduled hidden until time comes", () => {
    mockApi.auth.login("admin@example.com"); // org-001's admin
    const rows: any[] = adm().announcements();
    const texts = JSON.stringify(rows);
    // audience "all" reaches this org
    expect(rows.some((r) => r.platform && r.text.includes("Probe all-orgs notice"))).toBe(true);
    // the org-002-scoped + scheduled-future one never leaks here
    expect(texts.includes("Probe scheduled notice")).toBe(false);
    // the admins-only seed reaches a primary admin
    expect(rows.some((r) => r.platform && r.text.includes("For admins"))).toBe(true);
  });

  test("crash spike flag + maintenance echo, and the flip works", () => {
    mockApi.auth.login("superadmin@example.com");
    const c0: any = sup().crashesByOrg();
    // demo org has 3 seeded crashes in 30d → elevated; NorthCare has 2 → not
    const demo = c0.orgs.find((g: any) => g.org_name === "Demo Healthcare Staffing");
    const north = c0.orgs.find((g: any) => g.org_name === "NorthCare Health Partners");
    expect(demo.spike).toBe(true);
    expect(north.spike).toBe(false);
    expect(c0.maintenance.maintenance).toBe(false);

    sup().maintenanceSet({ on: true, message: "Investigating elevated crashes" });
    const c1: any = sup().crashesByOrg();
    expect(c1.maintenance.maintenance).toBe(true);
    expect(c1.maintenance.message).toBe("Investigating elevated crashes");
    // org consoles now read it too
    mockApi.auth.login("admin@example.com");
    expect(adm().platformStatus().maintenance).toBe(true);
    // cleanup — back off
    mockApi.auth.login("superadmin@example.com");
    sup().maintenanceSet({ on: false, message: "" });
    expect(sup().crashesByOrg().maintenance.maintenance).toBe(false);
  });
});
