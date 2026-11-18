/**
 * v135 — backend verification (mock-db direct, bun):
 *  1. LOGIN CARRIES EFFECTIVE PERMS — auth.login user.permissions = role
 *     matrix + per-person overrides (admin, manager, recruiter).
 *  2. REAL PERMISSION EFFECT — turning a manager's switches OFF (view_team,
 *     view_jobs, create_job, edit_job, add_candidate, edit_candidate,
 *     view_funnel) is visible in the NEXT login's payload (the exact map the
 *     top bar + shell gate with); restore flips it back.
 *  3. EMPLOYEE MATRIX — "employee me saari permission de": every known key
 *     ON by default; the Workspace group + view_jobs key exist; a per-person
 *     override (add_client off) reaches the employee's login payload.
 *  4. PER-CLIENT GM — manager's assigned_clients now carries items[] (one
     {name, gm_weekly} PER client); the sum matches the roll-up gm_weekly.
 *  5. EX-EMPLOYEES BACKING — deactivate/activate reflects in listUsers
 *     is_active (the Ex-employees section reads it).
 *  6. REGRESSION — manager chips data (team_recruiter_ids + client_ids),
 *     Riya's targets, view_jobs default true for every role.
 * Run: bun scripts/verify-v135.ts
 */
import { mockApi } from "../src/lib/mock-db";

function check(name: string, ok: boolean, extra?: unknown) {
  const tag = ok ? "PASS" : "FAIL";
  console.log(`${ok ? "✅" : "❌"} [${tag}] ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`);
  if (!ok) process.exitCode = 1;
}

function main() {
  const loginAdmin = () => mockApi.auth.login("admin@example.com", "x") as any;
  // ---- 1. LOGIN CARRIES EFFECTIVE PERMS ----
  const adminLogin = loginAdmin();
  check("admin login carries permissions map", !!adminLogin.user.permissions && typeof adminLogin.user.permissions === "object");
  check("admin permissions: view_jobs true", adminLogin.user.permissions.view_jobs === true);
  check("admin permissions: workspace keys on", adminLogin.user.permissions.view_reports === true && adminLogin.user.permissions.add_client === true);

  const mgrLogin = mockApi.auth.login("manager@example.com", "x") as any;
  check("manager login: view_team true (default)", mgrLogin.user.permissions.view_team === true);
  check("manager login: view_jobs true (default)", mgrLogin.user.permissions.view_jobs === true);
  const mgrId = mgrLogin.user.id as string;

  const recLogin = mockApi.auth.login("recruiter@example.com", "x") as any;
  check("recruiter login: view_jobs true (nav unchanged)", recLogin.user.permissions.view_jobs === true);
  check("recruiter login: manage_users false (default kept)", recLogin.user.permissions.manage_users === false);

  // ---- 2. REAL PERMISSION EFFECT (per-person overrides reach the login) ----
  loginAdmin();
  const GATED_KEYS = ["view_team", "view_jobs", "create_job", "edit_job", "add_candidate", "edit_candidate", "view_funnel"];
  for (const k of GATED_KEYS) mockApi.admin.userSetPermission(mgrId, k, false);
  const mgrStripped = mockApi.auth.login("manager@example.com", "x") as any;
  check("manager after overrides: view_team false", mgrStripped.user.permissions.view_team === false);
  check("manager after overrides: view_jobs false", mgrStripped.user.permissions.view_jobs === false);
  check("manager after overrides: view_funnel false", mgrStripped.user.permissions.view_funnel === false);
  check("manager after overrides: create_job false", mgrStripped.user.permissions.create_job === false);
  // an untouched key stays at its role default
  check("manager untouched key (move_stage) stays true", mgrStripped.user.permissions.move_stage === true);
  loginAdmin();
  for (const k of GATED_KEYS) mockApi.admin.userSetPermission(mgrId, k, true);
  const mgrRestored = mockApi.auth.login("manager@example.com", "x") as any;
  check("manager restored: all gated keys true again", GATED_KEYS.every((k) => mgrRestored.user.permissions[k] === true));

  // ---- 3. EMPLOYEE MATRIX ("saari permission") ----
  loginAdmin();
  const perms = mockApi.admin.permissions() as any;
  const allKeys = new Set<string>();
  for (const g of perms.groups) for (const it of g.items) allKeys.add(it.key);
  const emp = perms.matrix.employee || {};
  check("employee matrix exists", Object.keys(emp).length > 0);
  // v139 — "setting aur billing nhi dikhega": settings_access ships FALSE for
  // employees now; every OTHER known key stays ON (saari permission minus the
  // two sensitive tabs)
  check("employee matrix: every known key ON except the sensitive two (v139 — settings/billing never)",
    [...allKeys].every((k) => k === "settings_access" || k === "view_billing" || emp[k] === true), [...allKeys].filter((k) => k !== "settings_access" && k !== "view_billing" && emp[k] !== true));
  check("employee matrix: settings_access + view_billing FALSE (v139)", emp.settings_access === false && emp.view_billing === false);
  check("groups include Workspace (deal sheets/clients/reports/settings)", perms.groups.some((g: any) => g.group === "Workspace" && g.items.length === 4));
  check("Jobs group includes view_jobs", perms.groups.find((g: any) => g.group === "Jobs")?.items.some((i: any) => i.key === "view_jobs") === true);
  check("employee matrix covers every matrix key of all roles (v138 — console tab keys defined but OFF by design)", ["recruiter", "manager", "admin", "secondary_admin"].every((r) =>
    Object.keys(perms.matrix[r] || {}).every((k) => emp[k] !== undefined)
  ) && emp.view_pipeline === false && emp.view_clients === false && emp.view_team_directory === false && emp.view_billing === false && emp.admin_console === false);

  // employee user + per-person override reaching login
  const empCreated = mockApi.admin.createUser({ email: "test.emp@example.com", first_name: "Test", last_name: "Emp", role: "employee" }) as any;
  const empLogin = mockApi.auth.login("test.emp@example.com", "x") as any;
  check("employee login: everything ON by default", empLogin.user.permissions.view_reports === true && empLogin.user.permissions.add_client === true && empLogin.user.permissions.view_funnel === true);
  loginAdmin();
  mockApi.admin.userSetPermission(empCreated.id, "add_client", false);
  const empLogin2 = mockApi.auth.login("test.emp@example.com", "x") as any;
  check("employee per-person override: add_client false at login", empLogin2.user.permissions.add_client === false);
  loginAdmin();
  mockApi.admin.userSetPermission(empCreated.id, "add_client", true);

  // ---- 4. PER-CLIENT GM ITEMS ----
  loginAdmin();
  mockApi.admin.teamAssignClients(mgrId, ["OSM", "Aya", "HWL", "Medefis"]);
  const mgrRow = (mockApi.admin.listUsers() as any[]).find((u) => u.id === mgrId);
  const items = mgrRow?.assigned_clients?.items || [];
  check("assigned_clients.items: one entry per client", mgrRow?.assigned_clients?.count === 4 && items.length === 4, items.map((i: any) => i.name));
  check("items carry name + numeric gm_weekly (negatives honest — seeded HWL is -53)", items.every((i: any) => typeof i.name === "string" && i.name.length > 0 && typeof i.gm_weekly === "number"), items);
  const sum = items.reduce((n: number, i: any) => n + (i.gm_weekly || 0), 0);
  check("items GM sum matches roll-up gm_weekly", Math.abs(sum - (mgrRow?.assigned_clients?.gm_weekly || 0)) < 0.01, { sum, rollup: mgrRow?.assigned_clients?.gm_weekly });
  check("OSM present in items", items.some((i: any) => i.name === "OSM"));
  mockApi.admin.teamAssignClients(mgrId, []);

  // ---- 5. EX-EMPLOYEES BACKING ----
  loginAdmin();
  mockApi.admin.setUserActive("test.emp@example.com", false);
  const afterOff = (mockApi.admin.listUsers() as any[]).find((u) => u.email === "test.emp@example.com");
  check("deactivated user reads is_active false (Ex-employees section data)", afterOff?.is_active === false);
  mockApi.admin.setUserActive("test.emp@example.com", true);
  const afterOn = (mockApi.admin.listUsers() as any[]).find((u) => u.email === "test.emp@example.com");
  check("reactivated user reads is_active true", afterOn?.is_active === true);

  // ---- 6. REGRESSION ----
  loginAdmin();
  const users = mockApi.admin.listUsers() as any[];
  const vikram = users.find((u) => u.email === "manager@example.com");
  check("manager still carries team_recruiter_ids + client_ids", Array.isArray(vikram?.team_recruiter_ids) && Array.isArray(vikram?.client_ids));
  const riya = users.find((u) => u.email === "recruiter@example.com");
  check("recruiter targets intact (gm_k etc.)", riya?.targets != null && typeof riya.targets === "object");
  check("view_jobs default true for every role", ["recruiter", "manager", "admin", "secondary_admin", "employee"].every((r) => perms.matrix[r]?.view_jobs === true));

  console.log("\nverify-v135 complete");
}

main();
