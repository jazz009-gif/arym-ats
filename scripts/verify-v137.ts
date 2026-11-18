/**
 * v137 — backend verification (mock-db direct, bun):
 *  1. EMPLOYEE TABS = PERMISSIONS ("agr tab pr permission milti h toh wo tab
 *     uss employee ko dikhe") — the employee top bar now renders the FULL
 *     non-admin pool (dashboard · submissions · jobs · candidates · my-team)
 *     and every non-dashboard tab rides its permission keys through canSeeView:
 *     the all-ON employee sees all 5 tabs; strip the Jobs family / view_funnel /
 *     view_team → the NEXT login really loses Jobs / Submission / My Team;
 *     Candidates stays; restore → all 5 again.
 *  2. PER-TAB KEY MAP — the exact keys the top bar gates each employee tab on
 *     (ANY-of semantics: ONE surviving key keeps the tab alive).
 *  3. REGRESSION — the recruiter/manager/admin pools and defaults are
 *     untouched: recruiter view_team=false still hides my-team, manager keeps
 *     the 5-tab row, the admin is never gated.
 * Run: bun scripts/verify-v137.ts
 */
import { mockApi } from "../src/lib/mock-db";
import { canSeeView } from "../src/lib/view-perms";

/** Mirror of topbar.tsx NAV_ITEMS_EMPLOYEE (v137) — the pool the employee's
 *  top bar renders; an entry shows iff canSeeView passes (dashboard = home,
 *  always visible — no keys gate it). */
const EMPLOYEE_POOL: Record<string, string[]> = {
  dashboard: [],
  submissions: ["view_funnel"],
  jobs: ["view_jobs", "create_job", "edit_job"],
  candidates: ["add_candidate", "edit_candidate"],
  "my-team": ["view_team"],
};

function check(name: string, ok: boolean, extra?: unknown) {
  console.log(`${ok ? "✅" : "❌"} [${ok ? "PASS" : "FAIL"}] ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`);
  if (!ok) process.exitCode = 1;
}

/** The nav the top bar would render for these permissions (the v137 filter). */
function visibleViews(perms: Record<string, boolean>): string[] {
  return Object.keys(EMPLOYEE_POOL).filter(
    (v) => v === "dashboard" || canSeeView(v, perms),
  );
}

function main() {
  // ---- 1. EMPLOYEE DEFAULT: permission mili → tab dikhe ----
  const emp = mockApi.auth.login("employee@example.com", "Employee@123") as any;
  check("employee login works (role employee)", emp?.user?.role === "employee");
  const p = emp.user.permissions || {};
  const nav0 = visibleViews(p);
  check("employee default: ALL 5 tabs visible (all permissions ON)", nav0.length === 5, nav0);
  check("employee default: Submission tab rides view_funnel=true", canSeeView("submissions", p));
  check("employee default: My Team tab rides view_team=true", canSeeView("my-team", p));
  check("employee default: Jobs + Candidates visible", canSeeView("jobs", p) && canSeeView("candidates", p));

  // ---- 2. STRIP: switches off → NEXT login loses the tabs ----
  const admin = mockApi.auth.login("admin@example.com", "x") as any;
  check("admin login for overrides", admin?.user?.role === "admin");
  const empId = emp.user.id;
  mockApi.admin.userSetPermission(empId, "view_jobs", false);
  mockApi.admin.userSetPermission(empId, "create_job", false);
  mockApi.admin.userSetPermission(empId, "edit_job", false);
  mockApi.admin.userSetPermission(empId, "view_funnel", false);
  mockApi.admin.userSetPermission(empId, "view_team", false);
  const stripped = mockApi.auth.login("employee@example.com", "x") as any;
  const sp = stripped.user.permissions || {};
  const nav1 = visibleViews(sp);
  check("stripped: Jobs tab GAYAB (all 3 keys off)", !nav1.includes("jobs"), nav1);
  check("stripped: Submission tab GAYAB (view_funnel off)", !nav1.includes("submissions"), nav1);
  check("stripped: My Team tab GAYAB (view_team off)", !nav1.includes("my-team"), nav1);
  check("stripped: Candidates tab STILL DIKHE (add/edit_candidate ON)", nav1.includes("candidates"), nav1);
  check("stripped: Dashboard always home", nav1.includes("dashboard"));
  check("stripped nav = exactly [dashboard, candidates]", nav1.length === 2, nav1);

  // ---- 3. ANY-of semantics: ONE surviving key keeps the tab alive ----
  mockApi.auth.login("admin@example.com", "x"); // requireAdmin — the last login above was the employee's
  mockApi.admin.userSetPermission(empId, "add_candidate", false);
  const half = mockApi.auth.login("employee@example.com", "x") as any;
  check("ANY-of: add_candidate off but edit_candidate ON → Candidates still visible", canSeeView("candidates", half.user.permissions));
  mockApi.auth.login("admin@example.com", "x"); // requireAdmin — last login was the employee's
  mockApi.admin.userSetPermission(empId, "edit_candidate", false);
  const none = mockApi.auth.login("employee@example.com", "x") as any;
  check("ANY-of: both candidate keys off → Candidates GAYAB", !canSeeView("candidates", none.user.permissions));

  // ---- 4. RESTORE (seed-equivalent state for the live session) ----
  mockApi.auth.login("admin@example.com", "x"); // requireAdmin
  for (const k of ["view_jobs", "create_job", "edit_job", "view_funnel", "view_team", "add_candidate", "edit_candidate"]) {
    mockApi.admin.userSetPermission(empId, k, true);
  }
  const restored = mockApi.auth.login("employee@example.com", "x") as any;
  const nav3 = visibleViews(restored.user.permissions || {});
  check("restore: all 5 employee tabs back", nav3.length === 5, nav3);

  // ---- 5. REGRESSION — other roles untouched ----
  const rec = mockApi.auth.login("recruiter@example.com", "x") as any;
  const rp = rec.user.permissions || {};
  check("regression: recruiter Jobs + Candidates visible", canSeeView("jobs", rp) && canSeeView("candidates", rp));
  check("regression: recruiter view_team=false → my-team hidden", !canSeeView("my-team", rp));
  const mgr = mockApi.auth.login("manager@example.com", "x") as any;
  const mp = mgr.user.permissions || {};
  check("regression: manager my-team + submissions visible", canSeeView("my-team", mp) && canSeeView("submissions", mp));
  check("regression: manager jobs/candidates visible", canSeeView("jobs", mp) && canSeeView("candidates", mp));
  const adm = mockApi.auth.login("admin@example.com", "x") as any;
  const ap = adm.user.permissions || {};
  check(
    "regression: admin never gated (every mapped key true)",
    ["view_funnel", "view_jobs", "add_candidate", "view_team"].every((k) => ap[k] === true),
  );
}

main();
