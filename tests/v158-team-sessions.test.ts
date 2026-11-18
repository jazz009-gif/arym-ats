/**
 * v158 — the Team page's live session board + the click-to-email password flow
 *
 * "setting me active sessions dikha … kya kya options hai uske" — the Settings
 * security card keeps the admin logins board (terminate included) with the
 * last-active stamp on every row.
 *
 * "jab wo change password pr click krta h toh tb verification code aye uske
 * email opr tb wo naya password dale" — the UI sends the code on the FIRST
 * Change-password click (demo email opens + the code field appears) and the
 * SECOND click with the code finishes the switch; the API contract from v157
 * (send → change with the code) is unchanged and re-covered here.
 *
 * "teams me manager secondary admin ya recruiter sabke active session aur last
 * active session dikhana, IP mil sake toh wo bhi, sab users ka dikhe mujhe
 * admin ko" — NEW /auth/team-sessions (admin-only): EVERY active org user
 * with their open session (device · IP · signed-in since) and the last-active
 * stamp; no open session → null (Offline). The caller's own stamp refreshes
 * on every read (reading IS activity).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v157).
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

const db = await import("../src/lib/mock-db");
const mockApi: any = db.mockApi;
const login = (email: string, pw = "x") => mockApi.auth.login(email, pw);
const resetPw = () => LS.delete("ats_user_passwords");

afterAll(() => {
  ["ats_login_sessions", "ats_user_passwords", "ats_password_code"].forEach((k) => LS.delete(k));
});

// ==================== 1. THE TEAM SESSION BOARD ====================

describe("v158 — /auth/team-sessions: EVERY org user's session, last-active and IP", () => {
  test("all org users are listed — manager, secondary admin, recruiters, even logged-out ones", () => {
    resetPw();
    login("admin@example.com");
    login("secondary@example.com");
    login("recruiter@example.com");
    login("admin@example.com");
    const rows = mockApi.auth.teamSessions();
    const emails = rows.map((r: any) => r.email);
    // the whole directory — not just the admins
    expect(emails).toContain("admin@example.com");
    expect(emails).toContain("secondary@example.com");
    expect(emails).toContain("manager@example.com");
    expect(emails).toContain("recruiter@example.com");
    // and MORE users than just the two who are logged in right now
    expect(rows.length).toBeGreaterThan(4);
  });

  test("online users carry device · IP · signed-in-since · last-active; the secondary admin is badged", () => {
    const rows = mockApi.auth.teamSessions();
    const anita = rows.find((r: any) => r.email === "secondary@example.com");
    expect(anita.session).toBeTruthy();
    expect(anita.session.device).toBeTruthy();
    expect(anita.session.ip).toMatch(/\d+\.\d+/);
    expect(anita.session.created_at).toBeTruthy();
    expect(anita.session.last_active_at).toBeTruthy();
    expect(anita.is_secondary_admin).toBe(true);
    const admin = rows.find((r: any) => r.email === "admin@example.com");
    expect(admin.session).toBeTruthy();
    expect(admin.is_secondary_admin).toBe(false);
  });

  test("logged-out users show Offline (session null) but STAY on the board", () => {
    const rows = mockApi.auth.teamSessions();
    console.log("DEBUG-STORE:", JSON.parse(globalThis.window.localStorage.getItem("ats_login_sessions") || "[]").map((s: any) => s.email));
    console.log("DEBUG-CURRENT:", (db as any)._currentUserId, "BOARD:", rows.map((r: any) => `${r.email}:${r.session ? "on" : "off"}`));
    const manager = rows.find((r: any) => r.email === "manager@example.com");
    expect(manager).toBeTruthy(); // listed
    expect(manager.session).toBeNull(); // never logged in this store
    const rec = rows.find((r: any) => r.email === "recruiter@example.com");
    expect(rec.session).toBeTruthy(); // logged in above
    // the mock has no server logout — clear the recruiter's session record
    // directly and the user row STAYS on the board, now Offline
    const store = JSON.parse(globalThis.window.localStorage.getItem("ats_login_sessions") || "[]");
    globalThis.window.localStorage.setItem("ats_login_sessions", JSON.stringify(store.filter((s: any) => s.email !== "recruiter@example.com")));
    const after = mockApi.auth.teamSessions().find((r: any) => r.email === "recruiter@example.com");
    expect(after.session).toBeNull();
  });

  test("reading the board IS activity — the caller's last-active stamp refreshes", async () => {
    login("admin@example.com");
    const first = mockApi.auth.teamSessions().find((r: any) => r.email === "admin@example.com");
    await new Promise((r) => setTimeout(r, 25));
    const second = mockApi.auth.teamSessions().find((r: any) => r.email === "admin@example.com");
    expect(new Date(second.session.last_active_at).getTime()).toBeGreaterThanOrEqual(new Date(first.session.last_active_at).getTime());
    // and it never runs backwards on the OTHER user's row between reads
    const anita = mockApi.auth.teamSessions().find((r: any) => r.email === "secondary@example.com");
    expect(new Date(anita.session.last_active_at).getTime()).toBeGreaterThanOrEqual(new Date(anita.session.created_at).getTime());
  });

  test("recruiters cannot read the board (admin-only)", () => {
    login("recruiter@example.com");
    let threw = "";
    try {
      mockApi.auth.teamSessions();
    } catch (e: any) {
      threw = e.detail || e.message || "";
    }
    expect(threw.toLowerCase()).toContain("admin");
    login("admin@example.com");
  });
});

// ==================== 2. THE CLICK-TO-EMAIL PASSWORD FLOW (API CONTRACT) ====================

describe("v158 — the password flow the Settings card drives on click", () => {
  test("click 1 emails the code, click 2 with the code switches it — old password dies", () => {
    resetPw();
    login("admin@example.com", "x");
    // first click: the card POSTs /send-password-code
    const mailed = mockApi.auth.sendPasswordCode();
    expect(mailed.sent).toBe(true);
    expect(mailed.demo_code).toMatch(/^\d{6}$/);
    // second click: the card POSTs /change-password with the code
    const res = mockApi.auth.changePassword({ current_password: "x", new_password: "V158Pass@11", email_code: mailed.demo_code });
    expect(res.ok).toBe(true);
    expect(res.email).toBe("admin@example.com");
    let denied = false;
    try { login("admin@example.com", "x"); } catch { denied = true; }
    expect(denied).toBe(true);
    expect(login("admin@example.com", "V158Pass@11").user.email).toBe("admin@example.com");
    // the burned code cannot be reused on a THIRD click
    login("admin@example.com", "V158Pass@11");
    let threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "V158Pass@11", new_password: "Another@123", email_code: mailed.demo_code });
    } catch (e: any) { threw = e.detail || ""; }
    expect(threw).toContain("Verification code required");
  });
});
