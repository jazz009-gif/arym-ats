/**
 * v156 — Security (real sessions + single-login), Org/Profile fields,
 * and the one-plan billing rework
 *
 * "users ko add krna hta de uske badle, security hi rkh jisme dikha active
 * logins aur isse pooch bhi ki ek hi bnda login kr sake admin ya do" — the
 * Settings card is now Security-only: REAL active logins (they 404'd
 * silently before — the backend never existed), ONE login per ACCOUNT (a
 * new sign-in signs the older device out; the admin and the secondary
 * admin stay signed in in PARALLEL — the lock is per-account, not per-org),
 * and the secondary admin's login shows in the same list. Password change
 * VERIFIES the current password first; the email stays locked.
 *
 * "499 ka subscription rakh bs … ek hi plan … jisme ai dal … enterprise mt
 * bna" — Growth is the ONE paid plan at $499/mo with AI parsing included;
 * Enterprise is gone from the catalog and the switch guard. Usage is TWO
 * numbers: active users + clients. Every invoice is issued by ARYM.
 *
 * "organisation me naam aur logo ke picture … company website, linkedin …
 * profile me number" — the org profile (name/logo/website/LinkedIn) and
 * the user's phone persist for real now.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v155) and RESTORE state at the end so the
 * recorded-password baseline never leaks into other files.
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

// keep later files healthy: wipe the v156 stores + re-baseline the "x" logins
afterAll(() => {
  LS.delete("ats_login_sessions");
  LS.delete("ats_user_passwords");
  LS.delete("ats_org_profile");
  LS.delete("ats_user_profiles");
});

const login = (email: string, pw = "x") => mockApi.auth.login(email, pw);
/** v156 — the password tests set a NEW password; the later describes start
 *  from a fresh baseline (the next login records itself again). */
const resetPw = () => LS.delete("ats_user_passwords");

// ==================== 1. SINGLE-SESSION LOGIN + ACTIVE LOGINS ====================

describe("v156 — one login per ACCOUNT, org-wide active logins", () => {
  test("a second login on the SAME account signs the older device out", () => {
    login("admin@example.com");
    const afterFirst = mockApi.auth.sessions();
    expect(afterFirst.filter((s: any) => s.email === "admin@example.com").length).toBe(1);
    // login AGAIN (a "second device") — still exactly ONE admin session
    login("admin@example.com");
    const afterSecond = mockApi.auth.sessions();
    const adminSessions = afterSecond.filter((s: any) => s.email === "admin@example.com");
    expect(adminSessions.length).toBe(1);
  });

  test("the admin and the secondary admin log in IN PARALLEL — both show", () => {
    login("admin@example.com");
    login("secondary@example.com");
    const sessions = mockApi.auth.sessions();
    const emails = new Set(sessions.map((s: any) => s.email));
    expect(emails.has("admin@example.com")).toBe(true);
    expect(emails.has("secondary@example.com")).toBe(true);
    // the secondary admin's login is a first-class row (name carried — Anita Desai)
    const secondary = sessions.find((s: any) => s.email === "secondary@example.com");
    expect(secondary.name).toBe("Anita Desai");
    expect(secondary.name.length).toBeGreaterThan(0);
    // other org users keep their session while the admin re-logs
    login("recruiter@example.com");
    login("admin@example.com");
    const after = mockApi.auth.sessions();
    // v157 — the list is the ADMIN ACCOUNTS' logins: the recruiter's device
    // noise stays OFF it, the admin + secondary admin stay ON it
    expect(after.some((s: any) => s.email === "recruiter@example.com")).toBe(false);
    expect(after.filter((s: any) => s.email === "admin@example.com").length).toBe(1);
    expect(after.some((s: any) => s.email === "secondary@example.com")).toBe(true);
  });

  test("revoking a login removes exactly that device", () => {
    login("admin@example.com");
    const list = mockApi.auth.sessions();
    const victim = list.find((s: any) => s.email === "admin@example.com");
    mockApi.auth.revokeSession(victim.id);
    expect(mockApi.auth.sessions().some((s: any) => s.id === victim.id)).toBe(false);
    // a fresh login restores one session
    login("admin@example.com");
    expect(mockApi.auth.sessions().filter((s: any) => s.email === "admin@example.com").length).toBe(1);
  });
});

// ==================== 2. PASSWORD VERIFY + THE LOCKED EMAIL ====================

describe("v157 flow on the v156 card — change-password verifies; the email never moves", () => {
  test("a wrong current password is rejected once one is on file (email code in hand)", () => {
    resetPw();
    login("admin@example.com", "x");
    const code = mockApi.auth.sendPasswordCode().demo_code;
    let threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "wrong-guess", new_password: "NewPass@123", email_code: code });
    } catch (e: any) {
      threw = e.detail || "";
    }
    expect(threw).toContain("Current password is incorrect");
    // the failed attempt changed nothing — the old password still opens the door
    login("admin@example.com", "x");
  });

  test("the correct current password + the emailed code switches it — and the old one dies", () => {
    login("admin@example.com", "x");
    const code = mockApi.auth.sendPasswordCode().demo_code;
    const res = mockApi.auth.changePassword({ current_password: "x", new_password: "NewPass@123", email_code: code });
    expect(res.ok).toBe(true);
    expect(res.email).toBe("admin@example.com"); // the email rides along UNCHANGED
    // old password now fails at the door, the new one passes
    let denied = false;
    try { login("admin@example.com", "x"); } catch { denied = true; }
    expect(denied).toBe(true);
    expect(login("admin@example.com", "NewPass@123").user.email).toBe("admin@example.com");
  });

  test("a too-short new password is rejected", () => {
    login("admin@example.com", "NewPass@123");
    const code = mockApi.auth.sendPasswordCode().demo_code;
    let threw = "";
    try {
      mockApi.auth.changePassword({ current_password: "NewPass@123", new_password: "short", email_code: code });
    } catch (e: any) {
      threw = e.detail || "";
    }
    expect(threw).toContain("8+");
  });
});

// ==================== 3. ORG PROFILE + THE USER'S PHONE ====================

describe("v156 — the Organization identity and the phone number persist", () => {
  test("org profile: name / logo picture / website / LinkedIn save + ride /settings", () => {
    resetPw();
    login("admin@example.com", "x");
    const saved = mockApi.settings.setOrgProfile({
      name: "ARYM Demo Staffing",
      website: "https://arym-demo.com",
      linkedin: "https://linkedin.com/company/arym-demo",
      logo: "data:image/png;base64,iVBORw0KGgo=",
    });
    expect(saved.name).toBe("ARYM Demo Staffing");
    expect(saved.website).toBe("https://arym-demo.com");
    expect(saved.logo.startsWith("data:image/")).toBe(true);
    // the settings payload the Organization card renders carries them all
    const settings = mockApi.settings.get();
    expect(settings.organization.name).toBe("ARYM Demo Staffing");
    expect(settings.organization.website).toBe("https://arym-demo.com");
    expect(settings.organization.linkedin).toBe("https://linkedin.com/company/arym-demo");
    expect(settings.organization.logo.startsWith("data:image/")).toBe(true);
    // restore
    mockApi.settings.setOrgProfile({ name: "Demo Healthcare Staffing", website: "", linkedin: "", logo: "" });
  });

  test("my profile: the phone number saves and reads back", () => {
    resetPw();
    login("admin@example.com", "x");
    const saved = mockApi.settings.setMyProfile({ first_name: "Admin", last_name: "User", phone: "+1 (555) 010-4999" });
    expect(saved.phone).toBe("+1 (555) 010-4999");
    const me = mockApi.settings.getMyProfile();
    expect(me.phone).toBe("+1 (555) 010-4999");
    expect(me.email).toBe("admin@example.com");
    // restore
    mockApi.settings.setMyProfile({ phone: "" });
  });
});

// ==================== 4. ONE PAID PLAN — GROWTH $499, AI INCLUDED ====================

describe("v156 — Trial + Growth($499, AI) only; usage is two numbers; ARYM bills", () => {
  const loginAdmin = () => { resetPw(); login("admin@example.com", "x"); return mockApi.admin.billing(); };

  test("the catalog carries exactly ONE paid plan: Growth at $499 with AI in the features", () => {
    const data = loginAdmin();
    expect(data.plans.length).toBe(1);
    const growth = data.plans[0];
    expect(growth.id).toBe("growth");
    expect(growth.name).toBe("Growth");
    expect(growth.monthly).toBe(499);
    expect(growth.yearly).toBe(4990);
    expect(growth.features.join(" ").toLowerCase()).toContain("ai");
    // no enterprise ANYWHERE in the admin offering
    expect(data.plans.some((p: any) => p.id === "enterprise")).toBe(false);
  });

  test("usage is exactly two numbers: active users + clients", () => {
    const data = loginAdmin();
    expect(Object.keys(data.usage).sort()).toEqual(["active_users", "clients"]);
    expect(data.usage.active_users).toBeGreaterThan(0);
    expect(data.usage.clients).toBeGreaterThan(0);
  });

  test("every invoice is issued by ARYM", () => {
    const data = loginAdmin();
    expect(data.invoices.length).toBeGreaterThan(0);
    for (const inv of data.invoices) expect(inv.issuer).toBe("ARYM");
  });

  test("switching to Enterprise is now rejected — Growth stays switchable", () => {
    resetPw();
    login("admin@example.com", "x");
    let threw = "";
    try { mockApi.admin.setBillingPlan({ plan_id: "enterprise", cycle: "monthly" }); }
    catch (e: any) { threw = e.detail || ""; }
    expect(threw).toContain("growth");
    // growth (the current plan) still switches its cycle cleanly
    const next = mockApi.admin.setBillingPlan({ plan_id: "growth", cycle: "monthly" });
    expect(next.plan).toBe("growth");
    expect(next.plans.length).toBe(1);
  });

  test("a new plan switch issues a Paid ARYM invoice today", () => {
    const data = loginAdmin();
    const beforeNums = new Set(data.invoices.map((i: any) => i.number));
    mockApi.admin.setBillingPlan({ plan_id: "growth", cycle: "yearly" });
    const after = mockApi.admin.billing();
    // a switch adds invoices: the Paid receipt issued TODAY + (on yearly) the
    // seeded future renewal that sits as Due a year out
    const fresh = after.invoices.filter((i: any) => !beforeNums.has(i.number));
    expect(fresh.length).toBeGreaterThanOrEqual(1);
    const issued = fresh.find((i: any) => i.status === "Paid");
    expect(issued).toBeTruthy();
    expect(issued.issuer).toBe("ARYM");
    expect(issued.amount).toBe(4990);
    expect(issued.plan).toBe("growth");
    mockApi.admin.setBillingPlan({ plan_id: "growth", cycle: "monthly" });
  });
});
