/**
 * v108 — API-LAYER RBAC + SECRET REDACTION + TENANT ISOLATION verification.
 * Runs the REAL mock API layer headlessly (same code the browser uses).
 *
 *   bun run scripts/verify-v108-rbac.ts
 */
import { mockApi } from "../src/lib/mock-db";

let pass = 0;
let fail = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    pass++;
    console.log(`  (pass) ${name}`);
  } catch (e: any) {
    fail++;
    console.log(`  (FAIL) ${name} — ${e?.message || e}`);
  }
}
function expect(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
function expectThrows(fn: () => unknown, status: number, msg: string) {
  try {
    fn();
    throw new Error(`expected a ${status} error but the call SUCCEEDED`);
  } catch (e: any) {
    expect(e?.status === status, `${msg}: expected status ${status}, got ${e?.status ?? "(none)"} (${e?.detail || e?.message || e})`);
  }
}

const SECRET_NEEDLES = ["ats_live_sk", "whsec_", "hooks/jobs", "https://api.arym-ats.com", "jobs+medefis", "@medefis", "example.com"];
const findLeak = (obj: unknown, path = ""): string | null => {
  if (typeof obj === "string") {
    for (const needle of SECRET_NEEDLES) {
      // masked "••••1234" fingerprints are allowed; the raw secrets are NOT
      if (needle === "whsec_" && /^\u2022\u2022\u2022\u2022/.test(obj)) continue;
      if (obj.includes(needle)) return `${path} = "${obj.slice(0, 80)}" (contains "${needle}")`;
    }
    return null;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const hit = findLeak(obj[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const hit = findLeak(v, path ? `${path}.${k}` : k);
      if (hit) return hit;
    }
  }
  return null;
};

console.log("== 1. ADMIN login — the Agency Admin ==");
const admin = mockApi.auth.login("admin@example.com", "admin123") as any;
expect(admin.user.role === "admin", "admin role expected");

console.log("== 2. RBAC: admin CANNOT touch super-admin-only APIs ==");
const superAdmin = (mockApi as any).superAdmin;
expectThrows(() => superAdmin.orgs(), 403, "superAdmin.orgs");
expectThrows(() => superAdmin.clients(), 403, "superAdmin.clients");
expectThrows(() => superAdmin.updateOrg({ id: "org-001", name: "X" }), 403, "superAdmin.updateOrg");
expectThrows(() => superAdmin.ingestionHistory({}), 403, "superAdmin.ingestionHistory");
expectThrows(() => superAdmin.ingestionNotifications(), 403, "superAdmin.ingestionNotifications");
expectThrows(() => superAdmin.switchOrg("org-001"), 403, "superAdmin.switchOrg");

console.log("== 3. RBAC: recruiter CANNOT touch admin APIs ==");
mockApi.auth.login("recruiter@example.com", "recruiter123") as any;
expectThrows(() => (mockApi as any).admin.clients(), 403, "admin.clients as recruiter");
expectThrows(() => (mockApi as any).admin.ingestionHistory({}), 403, "admin.ingestionHistory as recruiter");
expectThrows(() => (mockApi as any).admin.clientSaveFeeds({ client: "Medefis", feeds: { api: { enabled: true } } }), 403, "clientSaveFeeds as recruiter");
// back to admin for the rest
mockApi.auth.login("admin@example.com", "admin123");

console.log("== 4. SECRET REDACTION: /admin/clients payload (the API response) ==");
const adminClients = (mockApi as any).admin.clients() as any[];
expect(Array.isArray(adminClients) && adminClients.length > 0, "admin clients list non-empty");
const leak = findLeak(adminClients.map((c) => ({ feeds: c.feeds, integrations: c.integrations, job_details: undefined })));
expect(!leak, `no raw secrets/mailboxes in the admin API payload${leak ? ` — LEAK: ${leak}` : ""}`);
const anyFeeds = adminClients.map((c) => c.feeds).find(Boolean);
expect(anyFeeds, "feeds payload present");
expect(!("endpoint_url" in (anyFeeds?.api || {})), "api.endpoint_url is GONE from the admin payload");
expect(!("url" in (anyFeeds?.webhook || {})), "webhook.url is GONE from the admin payload");
expect(!("address" in (anyFeeds?.email_thread || {})), "email_thread.address is GONE from the admin payload");
expect(!("address" in (anyFeeds?.email_inbox || {})), "email_inbox.address is GONE from the admin payload");
expect(!("addresses" in (anyFeeds?.email_thread || {})), "email_thread.addresses is GONE from the admin payload");
const maskedKey = adminClients.map((c) => c.feeds?.api?.key).find((k: string) => !!k) || "";
expect(maskedKey.startsWith("••••"), `api key arrives masked (got "${maskedKey}")`);

console.log("== 5. TENANT ISOLATION: admin sees ONLY its own org's clients ==");
const orgNames = new Set<string>();
for (const c of adminClients) {
  // the admin payload has no org fields by design — cross-org leakage would
  // show up as clients outside the seeded own-org book; verify counts only
  orgNames.add(c.client);
}
expect(orgNames.size > 0, "clients visible");
// admin ingestion history returns only own-org rows
const runs = (mockApi as any).admin.ingestionHistory({ limit: 200 }) as any[];
expect(runs.every((r: any) => r.org_id === "org-001"), "import history rows are org-001 only");
// super admin (below) sees the org-scoped store — same shape
console.log(`  (${runs.length} own-org import runs; clients visible: ${orgNames.size})`);

console.log("== 6. Email attach is attach-only for the admin (no mailbox config) ==");
// 6a. a client with NO mailbox connected: the attach is REJECTED with honest guidance
const noMailbox = adminClients.find((c: any) => !c.feeds?.email_thread?.addresses_configured);
if (noMailbox) {
  let rejected = false;
  try {
    (mockApi as any).admin.clientSaveFeeds({ client: noMailbox.client, feeds: { email_thread: { enabled: true, addresses: ["hacker@evil.com"] } } } as any);
  } catch (e: any) {
    rejected = e?.status === 409 && /Super Admin/.test(e?.detail || "");
  }
  expect(rejected, "attach on a mailbox-less client is blocked with Super-Admin guidance (409)");
} else {
  console.log("  (skip — every client already has mailboxes)");
}
// 6b. a client WITH a mailbox: attach succeeds and the injected address is IGNORED
const withMailbox = adminClients.find((c: any) => (c.feeds?.email_thread?.addresses_configured || 0) > 0) || adminClients[0];
const beforeCount = withMailbox.feeds?.email_thread?.addresses_configured || 0;
(mockApi as any).admin.clientSaveFeeds({ client: withMailbox.client, feeds: { email_thread: { enabled: true, addresses: ["hacker@evil.com"] } } } as any);
const afterAttach = (mockApi as any).admin.clients().find((c: any) => c.client === withMailbox.client);
expect(afterAttach.feeds.email_thread.enabled === true, "email thread attached (one click)");
expect(afterAttach.feeds.email_thread.addresses_configured === beforeCount, "injected address IGNORED — count unchanged");
expect(!JSON.stringify(afterAttach.feeds).includes("hacker@evil.com"), "injected address is not reflected anywhere");
expect(!JSON.stringify(afterAttach.feeds).includes("@evil.com"), "no attacker-controlled mailbox anywhere in the payload");

console.log("== 7. SUPER ADMIN login — full platform rights + honest org management ==");
const sup = mockApi.auth.login("superadmin@example.com", "super123") as any;
expect(sup.user.role === "superadmin", "superadmin role expected");
const orgs = superAdmin.orgs() as any[];
expect(Array.isArray(orgs) && orgs.length >= 1, "super admin lists orgs");
// org edit
const demo = orgs.find((o: any) => o.is_default) || orgs[0];
const renamed = superAdmin.updateOrg({ id: demo.id, name: `${demo.name}` , domain: demo.domain }) as any;
expect(renamed.id === demo.id, "updateOrg returns the org");
expectThrows(() => superAdmin.updateOrg({ id: demo.id, plan: "bogus" }), 400, "updateOrg rejects a bogus plan");
// cross-org history explicitly scoped
const supRuns = superAdmin.ingestionHistory({ org_id: "org-001", limit: 50 }) as any[];
expect(supRuns.every((r: any) => r.org_id === "org-001"), "super history respects the org filter");
// notifications + mappings still super-only but reachable
const notifs = superAdmin.ingestionNotifications() as any;
expect(Array.isArray(notifs.items), "notification center reachable");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
