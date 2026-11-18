/**
 * v165 — the ORGANIZATION page's Overview ("pahle organisation bnate h… ye
 * sab higa overview me organisation ke"):
 *  - identity: the admin-fed logo + website ride every org row
 *  - subscription: plan window end + next billing ("kab khtm hoga, agli
 *    billing kab h") — trials have NO billing until a card goes on file
 *  - Groq usage ledger: append-only, per org ("groq kitna use krte h")
 *  - secondary admins endpoint ("admin users aur secondary users dikhana")
 *  - plans: sirf Trial aur Growth — Enterprise is gone from the payload map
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

describe("v165 — organization overview", () => {
  test("every org row carries identity + subscription window", () => {
    mockApi.auth.login("superadmin@example.com");
    const orgs: any[] = sup().orgs();
    expect(orgs.length).toBeGreaterThanOrEqual(3);
    for (const o of orgs) {
      expect(typeof o.website).toBe("string");
      expect(o.website.startsWith("http")).toBe(true);
      expect(Date.parse(o.subscription_ends_at)).toBeGreaterThan(Date.now() - 86400e3);
      expect(["trial", "growth"]).toContain(o.plan);
      expect(typeof o.secondary_admins).toBe("number");
      expect(typeof o.groq_calls_30d).toBe("number");
      expect(o.groq_calls_total).toBeGreaterThanOrEqual(o.groq_calls_30d);
    }
    // trial org: no billing yet; growth org: billing = the window end
    const trial = orgs.find((o) => o.plan === "trial");
    expect(trial.next_billing_at).toBeNull();
    const growth = orgs.find((o) => o.plan === "growth" && !o.is_default);
    expect(growth.next_billing_at).toBe(growth.subscription_ends_at);
    // the NorthCare fixture keeps its Amex on file
    const north = orgs.find((o) => o.name === "NorthCare Health Partners");
    expect(north.payment_on_file).toBe(true);
    expect(north.payment_label).toContain("••");
    // the demo org's website comes from the org profile store's domain fallback
    const demo = orgs.find((o) => o.is_default);
    expect(demo.logo).toBeNull(); // no logo uploaded in this browser profile yet
    expect(demo.website).toContain("demostaffing.com");
  });

  test("the Groq ledger is append-only and per-org", () => {
    LS.delete("ats_groq_usage");
    mockApi.auth.login("superadmin@example.com");
    const before = sup().orgs().find((o: any) => o.is_default).groq_calls_30d;
    expect(before).toBeGreaterThan(0); // seeded demo history
    const res: any = sup().groqLog({ endpoint: "dashboard-insights" });
    expect(res.ok).toBe(true);
    const after = sup().orgs().find((o: any) => o.is_default).groq_calls_30d;
    expect(after).toBe(before + 1);
    // the ledger survived in localStorage and recorded the endpoint
    const ledger = JSON.parse(LS.get("ats_groq_usage") || "[]");
    expect(ledger[0].endpoint).toBe("dashboard-insights");
    // fixture orgs carry deterministic usage without ledger writes
    const fixture = sup().orgs().find((o: any) => !o.is_default && o.plan === "growth");
    expect(fixture.groq_calls_30d).toBeGreaterThan(0);
  });

  test("secondary admins are listed per organization", () => {
    mockApi.auth.login("superadmin@example.com");
    // fixtures: deterministic 1-2 members each
    const sunrise = sup().secondaryAdmins("org-002");
    expect(sunrise.length).toBeGreaterThanOrEqual(1);
    expect(sunrise.length).toBeLessThanOrEqual(2);
    expect(sunrise[0].org_name).toBe("Sunrise Medical Group");
    expect(typeof sunrise[0].role).toBe("string");
    // demo org: whatever the Team page promoted (starts empty in a fresh LS)
    const demo = sup().secondaryAdmins("org-001");
    expect(Array.isArray(demo)).toBe(true);
    // unknown org → 404 (the mock throws a {status, detail} object)
    let errDetail = "";
    try { sup().secondaryAdmins("org-nope"); } catch (e: any) { errDetail = e?.detail || e?.message || String(e); }
    expect(errDetail).toMatch(/not found/i);
  });

  test("the platform overview carries the org health forward", () => {
    mockApi.auth.login("superadmin@example.com");
    const data: any = sup().overview();
    expect(typeof data.groq_calls_30d_total).toBe("number");
    expect(data.groq_calls_30d_total).toBeGreaterThan(0);
    const row = data.per_org.find((o: any) => o.is_default);
    expect(row.website).toContain("demostaffing.com");
    expect(row.subscription_ends_at).toBeTruthy();
    expect(row.secondary_admins).toBeGreaterThanOrEqual(0);
    expect(row.groq_last_used_at).toBeTruthy();
  });
});
