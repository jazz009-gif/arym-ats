/**
 * v115 — VERIFY: the admin dashboard's manager-style completion.
 *  1) /admin/tasks (org-wide Task + AI feed) — admin CAN read it, recruiter
 *     CANNOT (requireAdmin), and the shape matches what TaskAiPanel consumes.
 *  2) /admin/client-snapshot (org-wide Assigned Clients) — admin CAN read it,
 *     recruiter CANNOT, rows carry the SAME fields as the manager's
 *     assigned_clients (client / jobs_count / jobs_assigned_today / subs /
 *     onboarding / placement / gm_hr / weekly_gm).
 *  3) The deleted orphans stay deleted (pipeline.tsx / admin-clients-v2.tsx).
 * Run: bun scripts/verify-v115-admin-dash.ts
 */
import { mockApi } from "../src/lib/mock-db";
import { existsSync } from "fs";

let pass = 0;
let fail = 0;
const ok = (cond: boolean, label: string) => {
  if (cond) { pass += 1; console.log(`(pass) ${label}`); }
  else { fail += 1; console.log(`(FAIL) ${label}`); }
};

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const loginRecruiter = () => mockApi.auth.login("recruiter@example.com", "x");

// ---------- 1. /admin/tasks ----------
loginAdmin();
const tasks = (mockApi as any).admin.tasks();
ok(Array.isArray(tasks.task_groups), "admin.tasks — task_groups is an array");
ok(tasks.task_groups.every((g: any) => Array.isArray(g.items) && typeof g.count === "number" && typeof g.key === "string"),
  "admin.tasks — every group has key / count / items");
ok(Array.isArray(tasks.ai_recommendations) && Array.isArray(tasks.ai_opportunities),
  "admin.tasks — AI recommendation + opportunity lists present");
ok(tasks.ai_recommendations.every((r: any) => r.stage !== "funnel"),
  "admin.tasks — no recruiter-only funnel insights leak into the org-wide panel");
ok(Array.isArray(tasks.daily_logs) && Array.isArray(tasks.ignored_insights),
  "admin.tasks — daily logs + ignored insights present");
ok(
  tasks.task_groups.every((g: any) =>
    g.items.every((it: any) => typeof it.recruiter_name === "string" && !!it.task_key && !!it.candidate_id)),
  "admin.tasks — note cards carry recruiter name + task_key + candidate (org-wide cards)");

// recruiter must be refused (RBAC parity with the rest of adminApi)
let recruiterBlocked = false;
try { loginRecruiter(); (mockApi as any).admin.tasks(); } catch (e: any) { recruiterBlocked = e?.status === 403; }
ok(recruiterBlocked, "RBAC — recruiter refused on /admin/tasks (403)");

// ---------- 2. /admin/client-snapshot ----------
loginAdmin();
const snap = (mockApi as any).admin.clientSnapshot();
ok(Array.isArray(snap.clients), "admin.clientSnapshot — clients is an array");
const REQUIRED = ["client", "jobs_count", "jobs_assigned_today", "subs", "onboarding", "placement", "gm_hr", "weekly_gm"];
ok(
  snap.clients.every((c: any) => REQUIRED.every((k) => k in c)),
  "admin.clientSnapshot — every row carries the manager-board field set");
ok(
  snap.clients.every((c: any) => typeof c.client === "string" && c.client.length > 0),
  "admin.clientSnapshot — every row has a client name");
// sorted by pipeline activity then jobs (the manager board's order)
let sorted = true;
for (let i = 1; i < snap.clients.length; i++) {
  const a = snap.clients[i - 1], b = snap.clients[i];
  const ka = a.subs + a.onboarding + a.placement, kb = b.subs + b.onboarding + b.placement;
  if (kb > ka || (kb === ka && b.jobs_count > a.jobs_count)) { sorted = false; break; }
}
ok(sorted, "admin.clientSnapshot — rows sorted by pipeline activity then jobs");

recruiterBlocked = false;
try { loginRecruiter(); (mockApi as any).admin.clientSnapshot(); } catch (e: any) { recruiterBlocked = e?.status === 403; }
ok(recruiterBlocked, "RBAC — recruiter refused on /admin/client-snapshot (403)");

// ---------- 3. the orphans stay deleted ----------
ok(!existsSync("src/components/ats/pipeline.tsx"), "cleanup — pipeline.tsx deleted");
ok(!existsSync("src/components/ats/admin-clients-v2.tsx"), "cleanup — admin-clients-v2.tsx deleted");

console.log(`\n${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
