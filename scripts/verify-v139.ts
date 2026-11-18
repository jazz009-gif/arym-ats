/**
 * v139 — backend verification (mock-db direct, bun):
 *  1. ONE TAB LIST FOR EVERY ROLE ("sab me secondary admin ho manager ho
 *     recruiter ho — har ek ko permission tab ki h ki agr permission di toh
 *     wo tab dikhegi bs") — grantableTabsFor: 12 rows for the secondary
 *     admin (Billing + Settings included = "billing optional, setting bhi
 *     optional"), 10 rows for everyone else (an employee / manager /
 *     recruiter is NEVER offered Settings or Billing — "employee me setting
 *     aur billing nhi dikhega"); Dashboard locked everywhere.
 *  2. SECONDARY ADMIN = THE ADMIN CONSOLE, GATED — login carries
 *     is_secondary_admin; their nav row (the ADMIN pool filtered by THEIR
 *     perms) is EXACTLY [dashboard · jobs · admin-pipeline · admin-clients ·
 *     admin-team · admin-reports · admin-dealsheets]; Billing + Settings
 *     bounce (matrix false); the admin overview reads (overview · tasks ·
 *     client-snapshot) answer for them (requireAdmin secondary pass) while
 *     tab-scoped billing still 403s until the Billing tab is granted; the
 *     optional grant round-trip works (Settings ON → 8 tabs, OFF → 7).
 *  3. EMPLOYEE — manager-dashboard routing is frontend (live E2E), backend:
 *     default nav EXACTLY [dashboard · submissions · jobs · candidates ·
 *     my-team · admin-reports · admin-dealsheets] (7), settings_access +
 *     view_billing false, and even a FORCE-granted settings_access keeps the
 *     tab out of the nav (the staff pool has no Settings row).
 *  4. MANAGER default row unchanged (the same 5 tabs through the new staff
 *     pool); RECRUITER row = [dashboard · submissions · candidates · jobs]
 *     (view_funnel granted → Submission shows); a recruiter CAN be granted a
 *     console tab (Pipeline) and it shows — "har ek ko permission tab ki h".
 *  5. REGRESSIONS — admin never gated, team_lead / senior_recruiter get
 *     explicit recruiter-default matrices (no missing-key leak), employee
 *     still 403s the bare-admin endpoints, deactivated secondary blocked.
 * Run: bun scripts/verify-v139.ts
 */
import { mockApi } from "../src/lib/mock-db";
import { canSeeView, grantableTabsFor, GRANTABLE_TABS } from "../src/lib/view-perms";

// Mirror of topbar.tsx v139 pools — an entry shows iff canSeeView passes
// (dashboard = home, always visible — no keys gate it).
const STAFF_POOL: Record<string, string[]> = {
  dashboard: [],
  submissions: ["view_funnel"],
  jobs: ["view_jobs", "create_job", "edit_job"],
  candidates: ["add_candidate", "edit_candidate"],
  "my-team": ["view_team"],
  "admin-pipeline": ["view_pipeline"],
  "admin-clients": ["view_clients"],
  "admin-team": ["view_team_directory"],
  "admin-reports": ["view_reports"],
  "admin-dealsheets": ["view_deal_sheets"],
};
const ADMIN_POOL: Record<string, string[]> = {
  dashboard: [],
  jobs: ["view_jobs", "create_job", "edit_job"],
  "admin-pipeline": ["view_pipeline"],
  "admin-clients": ["view_clients"],
  "admin-team": ["view_team_directory"],
  "admin-reports": ["view_reports"],
  "admin-dealsheets": ["view_deal_sheets"],
  "admin-billing": ["view_billing"],
  settings: ["settings_access"],
};

function check(name: string, ok: boolean, extra?: unknown) {
  console.log(`${ok ? "✅" : "❌"} [${ok ? "PASS" : "FAIL"}] ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`);
  if (!ok) process.exitCode = 1;
}

function visibleViews(pool: Record<string, string[]>, perms: Record<string, boolean>): string[] {
  return Object.keys(pool).filter((v) => canSeeView(v, perms));
}

function expect403(name: string, fn: () => unknown) {
  try {
    fn();
    check(name, false, "no 403 thrown");
  } catch (e: any) {
    check(name, e?.status === 403, e?.detail || e?.status);
  }
}

function main() {
  // ---- 1. THE TAB LIST, PER ROLE ----
  check("registry: 12 tabs total, Dashboard locked with no keys",
    GRANTABLE_TABS.length === 12 && GRANTABLE_TABS[0].label === "Dashboard" && GRANTABLE_TABS[0].locked === true && GRANTABLE_TABS[0].keys.length === 0);
  const secTabs = grantableTabsFor(true);
  const staffTabs = grantableTabsFor(false);
  check("secondary dialog: 12 rows — Billing + Settings INCLUDED (optional)",
    secTabs.length === 12 && secTabs.some((t) => t.label === "Billing") && secTabs.some((t) => t.label === "Settings"));
  check("staff dialog: 10 rows — Settings aur Billing KAHIN NAHI (employee rule)",
    staffTabs.length === 10 && !staffTabs.some((t) => t.label === "Billing" || t.label === "Settings"));
  check("every row = tab name + description + keys (the v138 row shape)",
    GRANTABLE_TABS.every((t) => t.label && t.description && Array.isArray(t.keys)));

  // ---- 2. SECONDARY ADMIN LOGIN + NAV ----
  const sec = mockApi.auth.login("secondary@example.com", "Secondary@123") as any;
  check("secondary admin login works (Anita Desai)", sec?.user?.first_name === "Anita" && sec?.user?.role === "recruiter");
  check("login payload carries is_secondary_admin = true", sec?.user?.is_secondary_admin === true);
  check("me() keeps the flag on session restore", (mockApi.auth.me() as any)?.is_secondary_admin === true);
  const sp = sec.user.permissions || {};
  const secNav = visibleViews(ADMIN_POOL, sp);
  const SEC_DEFAULT = ["dashboard", "jobs", "admin-pipeline", "admin-clients", "admin-team", "admin-reports", "admin-dealsheets"];
  check("secondary default nav = EXACTLY [Dashboard · Jobs · Pipeline · Clients · Team · Reports · Deal Sheets]",
    JSON.stringify(secNav) === JSON.stringify(SEC_DEFAULT), secNav);
  check("secondary: Billing GYAB by default (optional)", !secNav.includes("admin-billing"));
  check("secondary: Settings GYAB by default (optional)", !secNav.includes("settings"));

  // ---- 3. SECONDARY ADMIN DASHBOARD = ADMIN WALA (endpoint layer) ----
  const overview = (mockApi as any).admin.overview();
  check("secondary session: /admin/overview answers (dashboard admin wala)", !!overview && Array.isArray(overview.recent));
  check("secondary session: /admin/tasks answers", Array.isArray((mockApi as any).admin.tasks().task_groups));
  check("secondary session: /admin/client-snapshot answers", Array.isArray((mockApi as any).admin.clientSnapshot().clients));
  expect403("secondary session: billing plan change 403 (view_billing off — optional tab)", () =>
    (mockApi as any).admin.setBillingPlan({ plan_id: "growth", cycle: "monthly" }));
  check("secondary session: audit log endpoint answers (page itself stays unreachable via shell)",
    Array.isArray((mockApi as any).admin.audit()));

  // ---- 4. THE OPTIONAL GRANTS: Billing / Settings round-trip ----
  mockApi.auth.login("admin@example.com", "x"); // requireAdmin session
  const secId = sec.user.id;
  mockApi.admin.userSetPermission(secId, "settings_access", true);
  const sec2 = mockApi.auth.login("secondary@example.com", "x") as any;
  const navWithSettings = visibleViews(ADMIN_POOL, sec2.user.permissions);
  check("secondary: Settings tab granted → nav shows it (8 tabs)", navWithSettings.includes("settings") && navWithSettings.length === 8, navWithSettings);
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(secId, "view_billing", true);
  const sec3 = mockApi.auth.login("secondary@example.com", "x") as any;
  const navWithBilling = visibleViews(ADMIN_POOL, sec3.user.permissions);
  check("secondary: Billing tab granted → nav shows it", navWithBilling.includes("admin-billing"));
  check("secondary: billing endpoint answers once the Billing tab is granted (optional = grantable)",
    (() => { try { (mockApi as any).admin.setBillingPlan({ plan_id: "growth", cycle: "monthly" }); return true; } catch { return false; } })());
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(secId, "view_billing", false);
  mockApi.admin.userSetPermission(secId, "settings_access", false);
  const sec4 = mockApi.auth.login("secondary@example.com", "x") as any;
  check("secondary: revoke both → back to the exact 7-tab default row",
    JSON.stringify(visibleViews(ADMIN_POOL, sec4.user.permissions)) === JSON.stringify(SEC_DEFAULT));

  // ---- 5. EMPLOYEE: 7-tab default, Settings/Billing NEVER ----
  const emp = mockApi.auth.login("employee@example.com", "x") as any;
  check("employee login works (Kiran)", emp?.user?.first_name === "Kiran");
  check("employee is_secondary_admin is false/absent", !emp.user.is_secondary_admin);
  const ep = emp.user.permissions || {};
  const EMP_DEFAULT = ["dashboard", "submissions", "jobs", "candidates", "my-team", "admin-reports", "admin-dealsheets"];
  check("employee default nav = EXACTLY [Dashboard · Submission · Jobs · Candidates · My Team · Reports · Deal Sheets]",
    JSON.stringify(visibleViews(STAFF_POOL, ep)) === JSON.stringify(EMP_DEFAULT), visibleViews(STAFF_POOL, ep));
  check("employee matrix: settings_access + view_billing FALSE", ep.settings_access === false && ep.view_billing === false);
  // belt & suspenders: even a FORCE-set key cannot surface the tab — the pool
  // has no Settings row for staff roles
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(emp.user.id, "settings_access", true);
  const emp2 = mockApi.auth.login("employee@example.com", "x") as any;
  const forced = visibleViews(STAFF_POOL, emp2.user.permissions);
  check("employee: force-granted settings_access STILL keeps Settings out of the nav (pool has no row)",
    !forced.includes("settings") && !forced.includes("admin-billing"), forced);
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(emp.user.id, "settings_access", false);
  mockApi.auth.login("employee@example.com", "x"); // the EMPLOYEE session for the 403 probe
  check("employee session: bare-admin overview 403 (staff never passes)", (() => { try { (mockApi as any).admin.overview(); return false; } catch (e: any) { return e?.status === 403; } })());

  // ---- 6. MANAGER: default row unchanged through the new pool ----
  const mgr = mockApi.auth.login("manager@example.com", "x") as any;
  const MGR_DEFAULT = ["dashboard", "submissions", "jobs", "candidates", "my-team"];
  check("manager default nav = the SAME 5 tabs as before",
    JSON.stringify(visibleViews(STAFF_POOL, mgr.user.permissions)) === JSON.stringify(MGR_DEFAULT), visibleViews(STAFF_POOL, mgr.user.permissions));

  // ---- 7. RECRUITER: row + the "har ek ko tab permission" grant ----
  const rec = mockApi.auth.login("recruiter@example.com", "x") as any;
  const REC_DEFAULT = ["dashboard", "submissions", "jobs", "candidates"];
  check("recruiter default nav = [Dashboard · Submission · Candidates · Jobs] (view_funnel granted → Submission dikhe)",
    JSON.stringify(visibleViews(STAFF_POOL, rec.user.permissions)) === JSON.stringify(REC_DEFAULT), visibleViews(STAFF_POOL, rec.user.permissions));
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(rec.user.id, "view_pipeline", true);
  const rec2 = mockApi.auth.login("recruiter@example.com", "x") as any;
  check("recruiter: Pipeline tab GRANTED → nav shows it (har ek ko permission tab ki)",
    visibleViews(STAFF_POOL, rec2.user.permissions).includes("admin-pipeline"));
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(rec.user.id, "view_pipeline", false);
  const rec3 = mockApi.auth.login("recruiter@example.com", "x") as any;
  check("recruiter: Pipeline revoked → tab gayab, row back to the 4-tab default",
    JSON.stringify(visibleViews(STAFF_POOL, rec3.user.permissions)) === JSON.stringify(REC_DEFAULT), visibleViews(STAFF_POOL, rec3.user.permissions));
  expect403("recruiter: listUsers still 403 (view_team_directory false)", () => (mockApi as any).admin.listUsers());

  // ---- 8. REGRESSIONS ----
  mockApi.auth.login("admin@example.com", "x"); // the matrix read needs an admin session
  const matrixNow = (mockApi as any).admin.permissions().matrix;
  check("team_lead + senior_recruiter matrices exist = recruiter defaults (no missing-key leak)",
    JSON.stringify(matrixNow.team_lead) === JSON.stringify(matrixNow.recruiter) &&
    JSON.stringify(matrixNow.senior_recruiter) === JSON.stringify(matrixNow.recruiter));
  const adm = mockApi.auth.login("admin@example.com", "x") as any;
  check("admin: every admin-pool view visible (never gated)",
    visibleViews(ADMIN_POOL, adm.user.permissions).length === Object.keys(ADMIN_POOL).length);
  check("admin: is_secondary_admin false", !adm.user.is_secondary_admin);

  // ---- 9. deactivated secondary cannot login (v133 door stands) ----
  mockApi.admin.setUserActive("secondary@example.com", false);
  let blocked = false;
  try { mockApi.auth.login("secondary@example.com", "x"); } catch { blocked = true; }
  check("secondary deactivated → login blocked", blocked);
  mockApi.admin.setUserActive("secondary@example.com", true);
  check("secondary reactivated → login works, grants intact",
    ((mockApi.auth.login("secondary@example.com", "x") as any).user.permissions || {}).view_pipeline === true);

  console.log(`\nverify-v139 — ${process.exitCode ? "FAILURES ABOVE" : "ALL PASS"}`);
}

main();
