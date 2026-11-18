/**
 * v136 — backend verification (mock-db direct, bun):
 *  1. EMPLOYEE SEED — employee@example.com (Kiran Patil) ships in the
 *     directory: role employee, active, no targets/team/assigned clients —
 *     the account behind the login page's 5th quick-role button.
 *  2. EMPLOYEE LOGIN — auth.login works and carries the ALL-ON employee
 *     permission map; the canSeeView gate (view-perms) shows the default
 *     employee nav and, after one override (view_jobs off), the NEXT login
 *     really loses the Jobs tab (the permission's real effect).
 *  3. ADD-MEMBER BASIS — createUser({period}) stores the target basis:
 *     monthly → targets.period "monthly", default stays weekly; the page
 *     basis PATCH (targetsSetBasis) still flips every target-carrying user
 *     and still SKIPS employees + secondary admins (regression).
 *  4. REGRESSION — the directory still carries the manager's chips/tiles
 *     data (team_recruiter_ids + client_ids + per-client GM items), Riya's
 *     seeded targets, and the secondary-admin curated matrix.
 * Run: bun scripts/verify-v136.ts
 */
import { mockApi } from "../src/lib/mock-db";
import { canSeeView } from "../src/lib/view-perms";

function check(name: string, ok: boolean, extra?: unknown) {
  const tag = ok ? "PASS" : "FAIL";
  console.log(`${ok ? "✅" : "❌"} [${tag}] ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`);
  if (!ok) process.exitCode = 1;
}

function main() {
  const loginAdmin = () => mockApi.auth.login("admin@example.com", "x") as any;
  loginAdmin();

  // ---- 1. EMPLOYEE SEED (the 5th login quick-role) ----
  const dir = mockApi.admin.listUsers() as any[];
  const seed = dir.find((u) => u.email === "employee@example.com");
  check("employee seed exists in the directory", !!seed);
  check("employee seed is Kiran Patil", seed?.first_name === "Kiran" && seed?.last_name === "Patil");
  check("employee seed role = employee, active", seed?.role === "employee" && seed?.is_active === true);
  check("employee seed carries no targets/team/clients", seed?.targets == null && seed?.team_recruiter_ids == null && seed?.assigned_clients == null);
  const activeCount = dir.filter((u) => u.is_active !== false).length;
  check("directory lists the seeded employee among active users", activeCount >= 6, { active: activeCount });

  // ---- 2. EMPLOYEE LOGIN + REAL PERMISSION EFFECT ----
  const empLogin = mockApi.auth.login("employee@example.com", "Employee@123") as any;
  check("employee login works", !!empLogin?.user && empLogin.user.role === "employee");
  const p = empLogin.user.permissions || {};
  // v139 — settings_access ships FALSE for employees ("setting aur billing nhi dikhega")
  check("employee login: workspace keys ON except settings_access (v139)", p.view_deal_sheets === true && p.add_client === true && p.view_reports === true && p.settings_access === false);
  check("employee login: funnel/candidates/jobs keys all ON", p.view_funnel === true && p.add_candidate === true && p.view_jobs === true);
  // the DEFAULT employee nav: dashboard open, jobs/candidates open
  check("employee default nav: dashboard+jobs+candidates visible", canSeeView("dashboard", p) && canSeeView("jobs", p) && canSeeView("candidates", p));
  // the REAL effect: overrides → the NEXT login loses the tab. ANY-of
  // semantics: the Jobs tab lists view/create/edit — ALL THREE go off.
  loginAdmin();
  mockApi.admin.userSetPermission(empLogin.user.id, "view_jobs", false);
  mockApi.admin.userSetPermission(empLogin.user.id, "create_job", false);
  mockApi.admin.userSetPermission(empLogin.user.id, "edit_job", false);
  const empStripped = mockApi.auth.login("employee@example.com", "x") as any;
  check("employee after overrides: view_jobs false in login payload", empStripped.user.permissions.view_jobs === false);
  check("employee after overrides: Jobs tab DISAPPEARS (canSeeView false)", canSeeView("jobs", empStripped.user.permissions) === false);
  check("employee after overrides: candidates tab still visible", canSeeView("candidates", empStripped.user.permissions) === true);
  loginAdmin();
  mockApi.admin.userSetPermission(empLogin.user.id, "view_jobs", true);
  mockApi.admin.userSetPermission(empLogin.user.id, "create_job", true);
  mockApi.admin.userSetPermission(empLogin.user.id, "edit_job", true);
  const empRestored = mockApi.auth.login("employee@example.com", "x") as any;
  check("employee restored: Jobs tab back", canSeeView("jobs", empRestored.user.permissions) === true);
  loginAdmin(); // the session is back to admin before the admin calls below

  // ---- 3. ADD-MEMBER BASIS (weekly / monthly in the dialog) ----
  const created = mockApi.admin.createUser({
    email: "v136.rec@example.com", first_name: "Verify", last_name: "Monthly", role: "recruiter",
    targets: { gm_k: 5, subs: 4 }, period: "monthly",
  }) as any;
  const dir2 = mockApi.admin.listUsers() as any[];
  const createdRow = dir2.find((u) => u.id === created.id);
  check("createUser(period monthly) stores targets.period=monthly", createdRow?.targets?.period === "monthly", createdRow?.targets);
  const weeklyDefaults = mockApi.admin.createUser({
    email: "v136.rec2@example.com", first_name: "Verify", last_name: "Weekly", role: "recruiter",
    targets: { gm_k: 3 },
  }) as any;
  const dir3 = mockApi.admin.listUsers() as any[];
  check("createUser without period defaults to weekly", dir3.find((u) => u.id === weeklyDefaults.id)?.targets?.period !== "monthly");
  // page-level basis PATCH regression: flips carriers, skips employees + secondary
  const before = (mockApi.admin.listUsers() as any[]).filter((u) => u.targets?.period === "monthly").length;
  const basisRes = mockApi.admin.targetsSetBasis("weekly") as any;
  const after = (mockApi.admin.listUsers() as any[]).filter((u) => u.targets?.period === "monthly").length;
  check("targetsSetBasis(weekly) resets every carrier", basisRes.updated >= 2 && after === 0 && before >= 1, { updated: basisRes.updated, before, after });
  const empStillNoTargets = (mockApi.admin.listUsers() as any[]).find((u) => u.email === "employee@example.com");
  check("employee still carries NO targets after basis flips", empStillNoTargets?.targets == null);

  // ---- 4. REGRESSION (the tiles' data + curated secondary matrix) ----
  const mgr = (mockApi.admin.listUsers() as any[]).find((u) => u.email === "manager@example.com");
  check("manager still carries team_recruiter_ids", Array.isArray(mgr?.team_recruiter_ids) && mgr.team_recruiter_ids.length >= 2, mgr?.team_recruiter_ids);
  // the per-client GM items: assign two clients (fresh mock state — the seed
  // ships 0 assigned) and read the SAME shape the manager row's tiles render
  mockApi.admin.teamAssignClients(mgr.id, ["OSM", "Aya"]);
  const mgrAfter = (mockApi.admin.listUsers() as any[]).find((u) => u.email === "manager@example.com");
  check("manager assigned_clients still has per-client items[]", Array.isArray(mgrAfter?.assigned_clients?.items) && mgrAfter.assigned_clients.items.length === 2 && mgrAfter.assigned_clients.items.every((c: any) => typeof c.name === "string" && typeof c.gm_weekly === "number"), mgrAfter?.assigned_clients?.items);
  const itemsSum = (mgrAfter?.assigned_clients?.items || []).reduce((n: number, c: any) => n + (c.gm_weekly || 0), 0);
  check("per-client items sum == the roll-up gm_weekly", itemsSum === (mgrAfter?.assigned_clients?.gm_weekly || 0), { itemsSum, rollup: mgrAfter?.assigned_clients?.gm_weekly });
  const riya = (mockApi.admin.listUsers() as any[]).find((u) => u.email === "recruiter@example.com");
  check("Riya's seeded targets intact", riya?.targets?.gm_k != null);
  const perms = mockApi.admin.permissions() as any;
  const sec = perms.matrix.secondary_admin || {};
  // the DELEGATION keys (the UI dialog curates which of them it shows)
  check("secondary delegation keys ON", sec.add_user === true && sec.remove_user === true && sec.revoke_authorization === true && sec.grant_secondary_admin === true && sec.reset_password === true);
  // v139 — the secondary's Settings rides OPTIONAL now (matrix false), Deal
  // Sheets / Reports / add-client stay ON
  check("secondary workspace keys (v139 — settings_access now optional/OFF)", sec.view_deal_sheets === true && sec.add_client === true && sec.view_reports === true && sec.settings_access === false);
  const noBilling = Object.keys(sec).filter((k) => /bill|invoice/i.test(k));
  // v138 — the tab keys are now DEFINED in every matrix (canSeeView bounces on
  // explicit false); "billing-free" means the secondary's billing POWER is
  // false, not that the key is absent
  check("secondary matrix stays billing-free (view_billing defined but FALSE — v138 tab keys)", noBilling.length > 0 && noBilling.every((k) => sec[k] === false), noBilling);

  console.log(process.exitCode ? "\nverify-v136: FAILURES ABOVE" : "\nverify-v136: ALL PASS");
}

try {
  main();
} catch (e: any) {
  console.error("❌ [FAIL] verify-v136 crashed —", e?.detail || e?.message || e);
  process.exitCode = 1;
}
