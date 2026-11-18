/**
 * v163 — the Audit log, rebuilt on the user's calls:
 *  1. "usko dashboard ke andr rakho — dashboard wala tab rahe aur back kr
 *     sake": Audit is a DASHBOARD CHILD — NOT on the nav row (the dashboard
 *     card's "Open audit log" opens it; the shells map admin-audit → the
 *     Dashboard highlight; the page carries the back link).
 *  2. "koi bhi audit delete nhi hona chahiye, jabse agency ko subscription
 *     mila h… bs dekh hi sakta h": the trail is an APPEND-ONLY PERSISTED
 *     ledger — entries survive reloads and logouts, can never vanish because
 *     an underlying note/notification disappeared, and the only write is
 *     append. View-only.
 *  3. "pages kro na": the page pages (Per page + Showing X–Y of Z) — locked
 *     at the API level here: the ledger read is stable and ordered.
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
import { NAV_ITEMS_ADMIN } from "../src/components/ats/topbar";
import { canSeeView } from "../src/lib/view-perms";

const AUTH_KEYS = ["ats_access_token", "ats_refresh_token", "ats_user"];

function login(email: string) {
  mockApi.auth.login(email);
}
function logout() {
  // what clearAuth() does — the audit ledger key is NOT among them
  AUTH_KEYS.forEach((k) => LS.delete(k));
}
function resetLedger() {
  LS.delete("ats_admin_audit_ledger");
}

describe("v163 — Audit: dashboard child, append-only ledger", () => {
  test("the audit page is NOT a nav tab — the row ends at Settings", () => {
    const row = NAV_ITEMS_ADMIN.map((i: any) => i.view);
    expect(row[row.length - 1]).toBe("settings");
    expect(row).not.toContain("admin-audit");
    expect(row.length).toBe(9);
  });

  test("the trail is still admin_console-gated for non-admins", () => {
    expect(canSeeView("admin-audit", { admin_console: true })).toBe(true);
    expect(canSeeView("admin-audit", { admin_console: false })).toBe(false);
    expect(canSeeView("admin-audit", undefined)).toBe(true); // main admin
  });

  test("the ledger is append-only and PERSISTED — nothing ever shrinks", () => {
    resetLedger();
    login("admin@example.com");
    const first = mockApi.admin.audit() as any[];
    expect(first.length).toBeGreaterThan(0);

    // reading again is stable — no re-derivation churn, same ids
    const again = mockApi.admin.audit() as any[];
    expect(again.length).toBe(first.length);
    expect(again[0].id).toBe(first[0].id);
    expect(again[again.length - 1].id).toBe(first[first.length - 1].id);

    // a mutating admin action APPENDS exactly one entry
    const before = (mockApi.admin.audit() as any[]).length;
    mockApi.admin.setPermission("recruiter", "move_stage", true);
    const after = mockApi.admin.audit() as any[];
    expect(after.length).toBe(before + 1);
    expect(after[0].category).toBe("permissions");
    expect(after[0].at).toBeTruthy();

    // the newest entry sits first (newest-first order holds)
    expect(Date.parse(after[0].at)).toBeGreaterThanOrEqual(Date.parse(after[1].at));
  });

  test("entries survive logout + login (retention for the life of the subscription)", () => {
    resetLedger();
    login("admin@example.com");
    const before = mockApi.admin.audit() as any[];
    expect(before.length).toBeGreaterThan(0);

    logout(); // only auth keys clear — the ledger key is untouched
    expect(LS.has("ats_admin_audit_ledger")).toBe(true);

    login("admin@example.com");
    const after = mockApi.admin.audit() as any[];
    expect(after.length).toBe(before.length);
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id));
  });

  test("the ledger does not re-derive: removing a source entry would NOT shrink the trail", () => {
    resetLedger();
    login("admin@example.com");
    const before = mockApi.admin.audit() as any[];
    // simulate the underlying data changing under the trail: wipe the
    // DERIVED seed sources' snapshot by re-seeding — the persisted ledger
    // must win over the derived seed (it already exists, so it is returned)
    LS.set("ats_admin_audit_ledger", JSON.stringify(before.slice(0, 5)));
    const after = mockApi.admin.audit() as any[];
    expect(after.length).toBe(5); // reads the ledger, not a fresh derivation
    expect(after.map((r) => r.id)).toEqual(before.slice(0, 5).map((r) => r.id));
  });
});
