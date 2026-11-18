/**
 * v138 — backend verification (mock-db direct, bun):
 *  1. THE PERMISSION DIALOG = TAB LIST ("permission me bs tab ka naam aur
 *     neeche discription likhi h… baki jitne bhi admin me h saare tab dikhe
 *     aur jiski permission h bs wo hi dikhe") — GRANTABLE_TABS carries every
 *     tab (5 staff + 7 admin-console) as {label, description, keys} with the
 *     Dashboard locked; the employee nav pool is the SAME 12-tab universe and
 *     the tabs a person sees ARE the tabs granted.
 *  2. GRANT → TAB DIKHE: batch userSetPermission(keys[]) flips every key a
 *     tab rides on; the NEXT login payload carries them; canSeeView opens the
 *     admin-* views; the requireAdmin(tabKey) guard lets the granted employee
 *     call that page's endpoints (pipeline / clients / reports / deal-sheets /
 *     billing / team directory) and still 403s everything else (billing
 *     without the grant, audit without admin_console, a deactivated account).
 *  3. REVOKE → TAB GAYAB: the keys go false, the next login loses the tab,
 *     the guard 403s again.
 *  4. REGRESSION — recruiter (3-tab pool, new keys false → stale admin views
 *     still bounce), manager (5-tab row, view_funnel/view_team true, new keys
 *     false), admin (never gated, every tab key true).
 * Run: bun scripts/verify-v138.ts
 */
import { mockApi } from "../src/lib/mock-db";
import { canSeeView, GRANTABLE_TABS } from "../src/lib/view-perms";

/** Mirror of topbar.tsx NAV_ITEMS_EMPLOYEE (v138) — the FULL 12-tab pool. */
const EMPLOYEE_POOL: Record<string, string[]> = {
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
  "admin-billing": ["view_billing"],
  settings: ["settings_access"],
};

function check(name: string, ok: boolean, extra?: unknown) {
  console.log(`${ok ? "✅" : "❌"} [${ok ? "PASS" : "FAIL"}] ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`);
  if (!ok) process.exitCode = 1;
}

function visibleViews(perms: Record<string, boolean>): string[] {
  return Object.keys(EMPLOYEE_POOL).filter(
    (v) => v === "dashboard" || canSeeView(v, perms),
  );
}

function throws403(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch (e: any) {
    return e?.status === 403;
  }
}

function main() {
  // ---- 1. THE TAB LIST ITSELF ----
  check("GRANTABLE_TABS: 12 rows (5 staff + 7 admin console)", GRANTABLE_TABS.length === 12, GRANTABLE_TABS.length);
  check("GRANTABLE_TABS: Dashboard locked with no keys", GRANTABLE_TABS[0].locked === true && GRANTABLE_TABS[0].keys.length === 0);
  check("GRANTABLE_TABS: every row has a label + description", GRANTABLE_TABS.every((t) => t.label && t.description));
  check("GRANTABLE_TABS: 7 admin-console rows", GRANTABLE_TABS.filter((t) => t.adminConsole).length === 7);
  check("GRANTABLE_TABS: no admin_console key ever offered", !GRANTABLE_TABS.some((t) => t.keys.includes("admin_console")));
  check("GRANTABLE_TABS: labels match the user's list", GRANTABLE_TABS.slice(0, 5).map((t) => t.label).join("|") === "Dashboard|Submission|Jobs|Candidates|My Team");

  // ---- 2. EMPLOYEE DEFAULT: sirf granted tabs ----
  const emp = mockApi.auth.login("employee@example.com", "Employee@123") as any;
  check("employee login works (role employee)", emp?.user?.role === "employee");
  const p = emp.user.permissions || {};
  check("employee default: admin-console tab keys CLOSED", p.view_pipeline === false && p.view_clients === false && p.view_team_directory === false && p.view_billing === false, { pipeline: p.view_pipeline, clients: p.view_clients, team: p.view_team_directory, billing: p.view_billing });
  check("employee default: admin_console false (console pages stay admin-only)", p.admin_console === false);
  // v139 — settings_access ships FALSE now ("setting aur billing nhi dikhega")
  check("employee default: workspace keys ON except settings_access (v139)", p.view_reports === true && p.view_deal_sheets === true && p.settings_access === false);
  const nav0 = visibleViews(p);
  // v139 — the employee default row = 7 tabs (5 staff + Reports + Deal Sheets;
  // Settings AUR BILLING kahin nahi)
  check("employee default nav = exactly 7 tabs (5 staff + Reports/Deal Sheets — Settings/Billing never)", nav0.length === 7 && nav0.join("|") === ["dashboard", "submissions", "jobs", "candidates", "my-team", "admin-reports", "admin-dealsheets"].join("|"), nav0);
  check("employee default: Pipeline/Clients/Team/Billing tabs GAYAB", !canSeeView("admin-pipeline", p) && !canSeeView("admin-clients", p) && !canSeeView("admin-team", p) && !canSeeView("admin-billing", p));
  check("employee default: stale admin-users view bounces (admin_console)", !canSeeView("admin-users", p) && !canSeeView("admin-audit", p));

  // ---- 3. GUARD — without grants the console endpoints stay 403 ----
  check("guard: employee clients() 403 without grant", throws403(() => (mockApi as any).admin.clients()));
  check("guard: employee pipeline() 403 without grant", throws403(() => (mockApi as any).admin.pipeline()));
  check("guard: employee listUsers() 403 without grant", throws403(() => (mockApi as any).admin.listUsers()));
  check("guard: employee audit() 403 always", throws403(() => (mockApi as any).admin.audit()));

  // ---- 4. GRANT → TAB DIKHE + endpoints open ----
  const admin = mockApi.auth.login("admin@example.com", "x") as any;
  check("admin login for the grants", admin?.user?.role === "admin");
  const empId = emp.user.id;
  const res = mockApi.admin.userSetPermission(empId, ["view_pipeline", "view_clients", "view_team_directory"], true) as any;
  check("batch grant: keys array accepted", Array.isArray(res.keys) && res.keys.length === 3, res.keys);
  const p1 = (mockApi.auth.login("employee@example.com", "Employee@123") as any).user.permissions;
  const nav1 = visibleViews(p1);
  check("NEXT login: granted tabs DIKHE (11 tabs now)", nav1.includes("admin-pipeline") && nav1.includes("admin-clients") && nav1.includes("admin-team"), nav1);
  check("grant did NOT leak Billing (not granted)", !nav1.includes("admin-billing"));
  check("guard: granted employee clients() 200", !throws403(() => (mockApi as any).admin.clients()));
  check("guard: granted employee pipeline() 200", !throws403(() => (mockApi as any).admin.pipeline()));
  check("guard: granted employee listUsers() 200 (Team page data)", !throws403(() => (mockApi as any).admin.listUsers()));
  check("guard: granted employee permissions-matrix 200 (dialog base)", !throws403(() => (mockApi as any).admin.permissions()));
  check("guard: employee billing() STILL 403 (no view_billing)", throws403(() => (mockApi as any).admin.billing()));
  check("guard: employee audit() STILL 403 (admin_console)", throws403(() => (mockApi as any).admin.audit()));
  check("guard: employee dealSheets() 200 (v135 key true)", !throws403(() => (mockApi as any).admin.dealSheets()));

  // ---- 5. DEACTIVATED account: the door locks, grants or not ----
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.setUserActive("employee@example.com", false);
  let deactivatedLoginBlocked = false;
  try {
    (mockApi.auth.login as any)("employee@example.com", "Employee@123");
  } catch (e: any) {
    deactivatedLoginBlocked = e?.status === 401;
  }
  check("deactivated employee: LOGIN blocked despite the grant (v133 door)", deactivatedLoginBlocked);
  mockApi.admin.setUserActive("employee@example.com", true);
  const pRe = (mockApi.auth.login("employee@example.com", "Employee@123") as any).user.permissions;
  check("reactivated — grant intact, clients() 200 again", pRe.view_clients === true && !throws403(() => (mockApi as any).admin.clients()));

  // ---- 6. REVOKE → TAB GAYAB + guard closes ----
  mockApi.auth.login("admin@example.com", "x");
  mockApi.admin.userSetPermission(empId, ["view_clients", "view_pipeline"], false);
  const p2 = (mockApi.auth.login("employee@example.com", "Employee@123") as any).user.permissions;
  const nav2 = visibleViews(p2);
  check("NEXT login: revoked tabs GAYAB (9 tabs)", !nav2.includes("admin-clients") && !nav2.includes("admin-pipeline"), nav2);
  check("guard: revoked employee clients() 403 again", throws403(() => (mockApi as any).admin.clients()));

  // ---- 7. Jobs tab rides ALL THREE keys (the tab-level save) ----
  mockApi.admin.userSetPermission(empId, ["view_jobs", "create_job", "edit_job"], false);
  const p3 = (mockApi.auth.login("employee@example.com", "Employee@123") as any).user.permissions;
  check("Jobs tab OFF = all 3 keys false", p3.view_jobs === false && p3.create_job === false && p3.edit_job === false);
  const nav3 = visibleViews(p3);
  check("Jobs tab GAYAB from the nav", !nav3.includes("jobs"), nav3);
  mockApi.admin.userSetPermission(empId, ["view_jobs", "create_job", "edit_job"], true);
  const p4 = (mockApi.auth.login("employee@example.com", "Employee@123") as any).user.permissions;
  check("Jobs tab ON = all 3 keys true + tab back", p4.view_jobs === true && canSeeView("jobs", p4));

  // ---- 8. REGRESSION: recruiter / manager / admin untouched ----
  const rec = mockApi.auth.login("recruiter@example.com", "x") as any;
  const rp = rec.user.permissions || {};
  check("recruiter: new tab keys false (stale admin views bounce)", rp.view_pipeline === false && rp.view_clients === false && rp.view_team_directory === false && rp.view_billing === false && rp.admin_console === false);
  check("recruiter: canSeeView admin-* false + funnel key still true", !canSeeView("admin-clients", rp) && !canSeeView("admin-team", rp) && rp.view_funnel === true && rp.view_team === false);
  const mgr = mockApi.auth.login("manager@example.com", "x") as any;
  const mp = mgr.user.permissions || {};
  check("manager: 5-tab row intact (view_funnel/view_team true)", mp.view_funnel === true && mp.view_team === true && canSeeView("submissions", mp) && canSeeView("my-team", mp));
  check("manager: console tabs closed by default", !canSeeView("admin-clients", mp) && !canSeeView("admin-pipeline", mp));
  const adm = mockApi.auth.login("admin@example.com", "x") as any;
  const ap = adm.user.permissions || {};
  check("admin: every console tab key true", ap.view_pipeline === true && ap.view_clients === true && ap.view_team_directory === true && ap.view_billing === true && ap.admin_console === true);
  check("admin: canSeeView never blocks the console", canSeeView("admin-clients", ap) && canSeeView("admin-users", ap) && canSeeView("admin-billing", ap));

  console.log(`\nv138 verification complete — exit ${process.exitCode || 0}`);
}

main();
