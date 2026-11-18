/**
 * v157 — Billing back as a top-level tab, Settings slimmed to identity +
 * security, and the Security card becomes the admin-session console
 *
 * "billing ko upar tab me leke jao" — the Billing tab sits on the admin nav
 * row again between Reports and Settings (the sidebar mirrors it); Settings
 * itself no longer carries a billing section. The grant rows still key it
 * for the secondary admin ("billing optional").
 *
 * "clients bhi htao setting se, email sending bhi htao, wo hum khud connect
 * krlenge, super admin se, aur ai parsing bhi hta" — the three integration
 * cards are GONE from Settings. Their backend (/integrations) stays alive
 * for the super admin to configure.
 *
 * "change password pr verify chahiye uske email se" — the password switch is
 * gated by a 6-digit code "emailed" to the signed-in address (10 minutes,
 * single use); the demo UI renders the mock email inline. The current
 * password check and the locked email carry over from v156.
 *
 * "active logins session admin ke aur secondary admin ke yaha dikhega aur wo
 * terminate bhi kr sakta h dusre ke" — sessions() lists ONLY the admin
 * accounts' logins (recruiter noise off the list), each row badges the
 * secondary admin, and the PRIMARY admin can terminate the secondary's
 * device — while the secondary can only ever end their own.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v156) and RESTORE state at the end.
 */

import { describe, test, expect, afterAll } from "bun:test";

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
const db = await import("../src/lib/mock-db");
const mockApi: any = db.mockApi;
topbar = await import("../src/components/ats/topbar");
const login = (email: string, pw = "x") => mockApi.auth.login(email, pw);
const resetPw = () => LS.delete("ats_user_passwords");

afterAll(() => {
  ["ats_login_sessions", "ats_user_passwords", "ats_org_profile", "ats_user_profiles", "ats_password_code", "ats_integrations"].forEach((k) => LS.delete(k));
});

// ==================== 1. BILLING IS A TOP-LEVEL TAB AGAIN ====================

describe("v157 — the Billing tab on the admin row (top bar + sidebar)", () => {
  test("the row order is Dashboard…Reports, Billing, Settings", () => {
    const row = topbar.NAV_ITEMS_ADMIN.map((i: any) => i.view);
    // v163 — Audit is NOT on the row: it is a dashboard child now (the
    // dashboard card's "Open audit log" opens it, Dashboard stays lit)
    expect(row).toEqual([
      "dashboard", "jobs", "admin-pipeline", "admin-clients", "admin-team",
      "admin-dealsheets", "admin-reports", "admin-billing", "settings",
    ]);
    expect(row).not.toContain("admin-audit");
    const billing = topbar.NAV_ITEMS_ADMIN.find((i: any) => i.view === "admin-billing");
    expect(billing.label).toBe("Billing");
  });
});

// ==================== 2. SETTINGS SLIMMED — THE INTEGRATION CARDS GONE ====================

describe("v157 — Clients / Email Sending / AI Parsing are out of Settings", () => {
  test("the integrations backend stays alive for the super admin", () => {
    resetPw();
    login("admin@example.com", "x");
    const data = mockApi.settings.getIntegrations();
    expect(Array.isArray(data.vms)).toBe(true);
    expect(data.email).toBeTruthy();
    expect(data.ai).toBeTruthy();
    // a write still lands (the super admin connects things themselves)
    const next = mockApi.settings.setIntegrations({ ai: { ...data.ai, provider: "groq" } });
    expect(next.ai.provider).toBe("groq");
  });

  test("settings.tsx no longer renders the three cards (no AdminBilling either)", async () => {
    const fs = await import("fs");
    const src = fs.readFileSync(new URL("../src/components/ats/settings.tsx", import.meta.url), "utf8");
    expect(src).not.toContain("IntegrationsCard");
    expect(src).not.toContain("EmailSendingCard");
    expect(src).not.toContain("AiParsingCard");
    expect(src).not.toContain("AdminBilling");
    // the security card IS still there
    expect(src).toContain("SecurityCard");
  });
});

// ==================== 3. ACTIVE LOGINS = THE ADMIN ACCOUNTS ONLY ====================

describe("v157 — the admin and the secondary admin's sessions, with terminate rights", () => {
  test("the list carries ONLY the admin + secondary admin — recruiter noise is off", () => {
    resetPw();
    login("admin@example.com");
    login("secondary@example.com");
    login("recruiter@example.com");
    login("manager@example.com");
    login("admin@example.com");
    const list = mockApi.auth.sessions();
    const emails = list.map((s: any) => s.email);
    expect(emails).toContain("admin@example.com");
    expect(emails).toContain("secondary@example.com");
    expect(emails).not.toContain("recruiter@example.com");
    expect(emails).not.toContain("manager@example.com");
    // Anita's row is BADGED as the secondary admin
    const anita = list.find((s: any) => s.email === "secondary@example.com");
    expect(anita.is_secondary_admin).toBe(true);
    const admin = list.find((s: any) => s.email === "admin@example.com");
    expect(admin.is_secondary_admin).toBe(false);
  });

  test("the PRIMARY admin can terminate the SECONDARY admin's device", () => {
    resetPw();
    login("secondary@example.com"); // Anita's device (stays open)
    login("admin@example.com"); // the primary admin's device
    const list = mockApi.auth.sessions();
    const anita = list.find((s: any) => s.email === "secondary@example.com");
    const res = mockApi.auth.revokeSession(anita.id);
    expect(res.revoked).toBe(anita.id);
    expect(mockApi.auth.sessions().some((s: any) => s.email === "secondary@example.com")).toBe(false);
    // the admin's own session survived the kill
    expect(mockApi.auth.sessions().filter((s: any) => s.email === "admin@example.com").length).toBe(1);
  });

  test("the SECONDARY admin cannot terminate the primary admin's session", () => {
    resetPw();
    login("admin@example.com"); // the primary admin's device stays open
    login("secondary@example.com"); // Anita signs in after
    const list = mockApi.auth.sessions();
    const adminRow = list.find((s: any) => s.email === "admin@example.com");
    let threw = "";
    try {
      mockApi.auth.revokeSession(adminRow.id);
    } catch (e: any) {
      threw = e.detail || "";
    }
    expect(threw).toContain("Only the primary admin");
    // both sessions still stand
    expect(mockApi.auth.sessions().length).toBe(2);
  });
});

// ==================== 4. THE EMAILED PASSWORD VERIFICATION ====================

describe("v157 — the password switch is gated by the emailed code", () => {
  test("the code is emailed: 6 digits, to the signed-in address, 10-minute window", () => {
    resetPw();
    login("admin@example.com", "x");
    const res = mockApi.auth.sendPasswordCode();
    expect(res.sent).toBe(true);
    expect(res.email).toBe("admin@example.com");
    expect(res.demo_code).toMatch(/^\d{6}$/);
    expect(res.expires_in_min).toBe(10);
  });

  test("no code → no switch; wrong code → no switch", () => {
    login("admin@example.com", "x");
    // no code has ever been sent in this state
    LS.delete("ats_password_code");
    let threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "x", new_password: "NewPass@123" });
    } catch (e: any) { threw = e.detail || ""; }
    expect(threw).toContain("Verification code required");
    // a fresh code lands, but the wrong digits are refused
    mockApi.auth.sendPasswordCode();
    threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "x", new_password: "NewPass@123", email_code: "000000" });
    } catch (e: any) { threw = e.detail || ""; }
    expect(threw).toContain("Incorrect verification code");
  });

  test("an expired code is refused — request a fresh one", () => {
    login("admin@example.com", "x");
    const { demo_code } = mockApi.auth.sendPasswordCode();
    // age the stored code past its window
    const rec = JSON.parse(LS.get("ats_password_code") || "{}");
    rec.expires_at = new Date(Date.now() - 60 * 1000).toISOString();
    LS.set("ats_password_code", JSON.stringify(rec));
    let threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "x", new_password: "NewPass@123", email_code: demo_code });
    } catch (e: any) { threw = e.detail || ""; }
    expect(threw).toContain("expired");
  });

  test("the right code + the right current password switches it; the code burns after one use", () => {
    login("admin@example.com", "x");
    const { demo_code } = mockApi.auth.sendPasswordCode();
    const res = mockApi.auth.changePassword({ current_password: "x", new_password: "V157Pass@99", email_code: demo_code });
    expect(res.ok).toBe(true);
    expect(res.email).toBe("admin@example.com");
    // the old password is dead at the door
    let denied = false;
    try { login("admin@example.com", "x"); } catch { denied = true; }
    expect(denied).toBe(true);
    expect(login("admin@example.com", "V157Pass@99").user.email).toBe("admin@example.com");
    // the code was single-use — a second attempt with the same code fails
    login("admin@example.com", "V157Pass@99");
    let threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "V157Pass@99", new_password: "Another@123", email_code: demo_code });
    } catch (e: any) { threw = e.detail || ""; }
    expect(threw).toContain("Verification code required");
  });
});
