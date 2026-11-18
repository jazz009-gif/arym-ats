/**
 * v107 — CLIENTS MODULE ACCEPTANCE TESTS (mock-db level)
 *
 * Covers the behaviors the browser sandbox relies on but the pure-engine
 * tests cannot see:
 *   1. RBAC          — Agency Admin (org admin) is refused on every Super
 *                      Admin configuration endpoint (403), and recruiters are
 *                      refused on admin-only routes.
 *   2. Secrets       — /admin/clients responses carry STATUS ONLY: no API
 *                      keys, no webhook secrets, no endpoints, no mailboxes.
 *   3. Archive guard — archived clients take NO imports (API test-import and
 *                      the manual upload path both refuse); reactivating is
 *                      the explicit way back; nothing is deleted.
 *   4. Isolation     — the SAME client name under two organisations is two
 *                      records: configs, mappings and history never cross.
 *   5. Manual upload — idempotent through the shared pipeline (re-import
 *                      updates, never duplicates).
 *
 * NOTE on environment: the tests shim a minimal `window.localStorage` BEFORE
 * importing mock-db so the sandbox mirrors (integrations, records, mappings,
 * notifications, import history, jobs) behave exactly like the browser realm.
 */

import { describe, test, expect, beforeAll } from "bun:test";

// ---- localStorage shim (must run before the mock-db import) --------------
const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (LS.has(k) ? (LS.get(k) as string) : null),
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

let db: any;
let mockApi: any;
let ORG = ""; // the demo workspace id (org-001)

beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
  // the org list is super-admin-only — log in before reading it
  mockApi.auth.login("superadmin@example.com", "x");
  const orgs = mockApi.superAdmin.orgs() as any[];
  ORG = orgs.find((o) => o.is_default)?.id || orgs[0].id;
});

/** login helpers — mock auth only checks the email */
const loginSuper = () => mockApi.auth.login("superadmin@example.com", "x");
const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const loginRecruiter = () => mockApi.auth.login("recruiter@example.com", "x");

/** capture the thrown { status, detail } guard objects */
function statusOf(fn: () => unknown): { status?: number; detail?: string } {
  try {
    fn();
    return {};
  } catch (e: any) {
    return { status: e?.status, detail: e?.detail || e?.message };
  }
}

const UNIQUE = () => `T${Math.floor(Math.random() * 1e9)}`;

/* ==================================================================== */
/* 1 — RBAC: the Agency Admin never reaches Super Admin configuration    */
/* ==================================================================== */
describe("RBAC — agency admin blocked from super-admin integration config", () => {
  test("super endpoints answer 403 to an org admin", () => {
    loginAdmin();
    expect(statusOf(() => (mockApi as any).superAdmin.clients()).status).toBe(403);
    expect(statusOf(() => (mockApi as any).superAdmin.saveClient({ id: `${ORG}::x`, integrations: {} })).status).toBe(403);
    expect(statusOf(() => (mockApi as any).superAdmin.clientCreateSuper({ org_id: ORG, name: "Nope" })).status).toBe(403);
    expect(statusOf(() => (mockApi as any).superAdmin.ingestionNotifications()).status).toBe(403);
    expect(statusOf(() => (mockApi as any).superAdmin.ingestionHistory({ org_id: ORG })).status).toBe(403);
    expect(statusOf(() => (mockApi as any).superAdmin.ingestionMappings({ org_id: ORG })).status).toBe(403);
  });

  test("technical source tests / test-import / email simulations answer 403 to an org admin", () => {
    loginAdmin();
    const admin = (mockApi as any).admin;
    // v109 — the TECHNICAL sandbox simulations (provider calls, provider test
    // imports, email scenarios) are Super-Admin-only. The Agency Admin's OWN
    // file-feed workflow (file plan → mapping approve → file import) stays
    // open — that is their product surface (owner-approved v108 walkthrough).
    expect(statusOf(() => admin.clientSourceTest({ client: "Aya Healthcare", source: "api" })).status).toBe(403);
    expect(statusOf(() => admin.clientSourceTestImport({ client: "Aya Healthcare", source: "api" })).status).toBe(403);
    expect(statusOf(() => admin.clientEmailSimulate({ client: "Aya Healthcare", source: "email_thread", scenario: "body_only" })).status).toBe(403);
    // the admin's FILE FEED path is allowed (their own import workflow) —
    // a 403 would break the Agency Admin's product surface
    expect(statusOf(() => admin.clientFilePlan({ client: "Aya Healthcare", headers: ["Job ID"], rows: [["1"]] })).status).toBeUndefined();
    expect(
      statusOf(() =>
        admin.clientFileImport({
          client: "Aya Healthcare", source: "file_feed",
          filename: "admin-feed.xlsx",
          headers: ["Job ID", "Facility Name"],
          rows: [[String(552000 + Math.floor(Math.random() * 1000)), "RB Facility"]],
          mapping: { "Job ID": "job_id", "Facility Name": "facility" },
        }),
      ).status,
    ).toBeUndefined();
  });

  test("an org admin CAN run the manual upload path (existing authorized workflow)", () => {
    loginAdmin();
    const admin = (mockApi as any).admin;
    const s = statusOf(() =>
      admin.clientFileImport({
        client: "Aya Healthcare",
        source: "manual_upload",
        filename: "manual.xlsx",
        headers: ["Job ID", "Facility Name"],
        rows: [[String(500000 + Math.floor(Math.random() * 1e5)), "Manual Facility"]],
        mapping: { "Job ID": "job_id", "Facility Name": "facility" },
      }),
    );
    expect(s.status).toBeUndefined(); // no 403 — the manual path stays open
  });

  test("recruiter calls are refused on admin-only routes", () => {
    loginRecruiter();
    expect(statusOf(() => (mockApi as any).admin.clients()).status).toBe(403);
    expect(statusOf(() => (mockApi as any).admin.jobImportSheets({ headers: ["Job ID"], rows: [["1"]], mapping: { "Job ID": "job_id" } })).status).toBe(403);
    loginAdmin(); // restore for later describes
  });
});

/* ==================================================================== */
/* 2 — SECRETS: /admin/clients never carries configuration               */
/* ==================================================================== */
describe("Secrets — agency admin responses carry status only", () => {
  test("keys, webhook secrets, endpoints and mailbox addresses are stripped", () => {
    // super admin arms a demo-org client with the full config
    loginSuper();
    const superRows = (mockApi as any).superAdmin.clients() as any[];
    const demoRow = superRows.find((r) => r.org_id === ORG);
    expect(demoRow).toBeTruthy();
    (mockApi as any).superAdmin.saveClient({
      id: demoRow.id,
      integrations: {
        api: { enabled: true, key: "sk_live_SHOULD_NOT_LEAK", endpoint_url: "https://client.example/v2" },
        webhook: { enabled: true, url: "https://arym.example/hooks/x", secret: "whsec_SHOULD_NOT_LEAK" },
        email_thread: { enabled: true, address: "jobs@client.example" },
      },
    });

    // the agency admin's payload must not contain ANY of it
    loginAdmin();
    const rows = (mockApi as any).admin.clients() as any[];
    expect(rows.length).toBeGreaterThan(0);
    const raw = JSON.stringify(rows);
    expect(raw).not.toContain("sk_live_SHOULD_NOT_LEAK");
    expect(raw).not.toContain("whsec_SHOULD_NOT_LEAK");
    expect(raw).not.toContain("https://client.example/v2");
    expect(raw).not.toContain("https://arym.example/hooks/x");
    expect(raw).not.toContain("jobs@client.example");
    for (const r of rows) {
      if (r.feeds?.api) expect(Object.keys(r.feeds.api)).not.toContain("key");
      if (r.feeds?.webhook) expect(Object.keys(r.feeds.webhook)).not.toContain("secret");
    }
  });
});

/* ==================================================================== */
/* 3 — ARCHIVE: archived clients take no imports; nothing is deleted     */
/* ==================================================================== */
describe("Archive guard — paused client, explicit reactivation", () => {
  const name = `Archive Guard ${UNIQUE()}`;
  const id = () => `${ORG}::${name.toLowerCase()}`;

  test("create + archive via the super admin", () => {
    loginSuper();
    (mockApi as any).superAdmin.clientCreateSuper({ org_id: ORG, name });
    (mockApi as any).superAdmin.clientUpdateSuper({ id: id(), status: "archived" });
    const row = ((mockApi as any).superAdmin.clients() as any[]).find((r) => r.id === id());
    expect(row?.status).toBe("archived");
  });

  test("API test-import refuses with a clear sandbox message", () => {
    loginSuper();
    const s = statusOf(() => (mockApi as any).admin.clientSourceTestImport({ client: name, source: "api", org_id: ORG }));
    expect(s.status).toBe(409);
    expect(String(s.detail)).toContain("archived");
  });

  test("manual Excel upload refuses for an archived client too", () => {
    loginAdmin();
    const s = statusOf(() =>
      (mockApi as any).admin.jobImportSheets({
        filename: "manual.xlsx",
        headers: ["Job ID", "Facility Name"],
        rows: [["700001", "Facility X"]],
        mapping: { "Job ID": "job_id", "Facility Name": "facility" },
        default_client: name,
      }),
    );
    expect(s.status).toBe(409);
    expect(String(s.detail)).toContain("archived");
  });

  test("reactivate → imports work again (same config, nothing recreated)", () => {
    loginSuper();
    (mockApi as any).superAdmin.clientUpdateSuper({ id: id(), status: "active" });
    const r = (mockApi as any).admin.clientSourceTestImport({ client: name, source: "api", org_id: ORG });
    expect(r.sandbox).toBe(true);
    expect(r.added).toBeGreaterThanOrEqual(0);
    // the record kept its identity (no duplicate record was created)
    const rows = ((mockApi as any).superAdmin.clients() as any[]).filter((x) => x.org_id === ORG && (x.display_name || x.client) === name);
    expect(rows.length).toBe(1);
  });

  test("v107 regression — archiving a job-derived client keeps the display-case name (no duplicate record)", () => {
    loginSuper();
    // "Aya Healthcare" exists as job fixtures; the client id arrives
    // lowercased — the update must resolve the canonical name, never create
    // a second lowercase record next to the job client.
    const ayaId = `${ORG}::aya healthcare`;
    (mockApi as any).superAdmin.clientUpdateSuper({ id: ayaId, status: "archived" });
    const rows = ((mockApi as any).superAdmin.clients() as any[]).filter(
      (x) => x.org_id === ORG && (x.display_name || x.client).toLowerCase() === "aya healthcare",
    );
    expect(rows.length).toBe(1);
    expect(rows[0].display_name).toBe("Aya Healthcare");
    expect(rows[0].status).toBe("archived");
    // restore — other suites must not inherit an archived Aya
    (mockApi as any).superAdmin.clientUpdateSuper({ id: ayaId, status: "active" });
  });
});

/* ==================================================================== */
/* 4 — TENANT ISOLATION: same name, two orgs, zero crossover             */
/* ==================================================================== */
describe("Tenant isolation — same-named clients stay separate records", () => {
  const name = `Isolation Client ${UNIQUE()}`;

  test("the same client name can exist under two organisations as two records", () => {
    loginSuper();
    const r2 = (mockApi as any).superAdmin.clientCreateSuper({ org_id: "org-002", name });
    const r3 = (mockApi as any).superAdmin.clientCreateSuper({ org_id: "org-003", name });
    expect(r2.org_id).toBe("org-002");
    expect(r3.org_id).toBe("org-003");
    expect(r2.id).not.toBe(r3.id);
  });

  test("configuring one org's client never touches the other org's client", () => {
    loginSuper();
    (mockApi as any).superAdmin.saveClient({
      id: `org-002::${name.toLowerCase()}`,
      integrations: { api: { enabled: true }, email_thread: { enabled: true, address: "org2@client.example" } },
    });
    const rows = ((mockApi as any).superAdmin.clients() as any[]).filter((r) => (r.display_name || r.client) === name);
    expect(rows.length).toBe(2);
    const two = rows.find((r) => r.org_id === "org-002")!;
    const three = rows.find((r) => r.org_id === "org-003")!;
    // org-002's saved API state applied ONLY to org-002
    expect(two.integrations.api.enabled).toBe(true);
    expect(three.integrations.api.enabled).toBe(false);
    // org-002's mailbox points at org-002's record only — the address NEVER
    // crosses (org-003 may show a deterministic demo seed, never org-002's)
    expect(two.integrations.email_thread.address).toBe("org2@client.example");
    expect(three.integrations.email_thread.address).not.toBe("org2@client.example");
  });

  test("mapping registries do not leak between organisations", () => {
    loginSuper();
    const headers = ["Job ID", "Facility Name", "Shift"];
    const rows = [["880001", "Iso Facility", "Day 3x12"]];
    // approve a mapping for the ORG-002 instance
    const saved = (mockApi as any).admin.clientFileMappingSave({
      client: name, org_id: "org-002", source: "file_feed",
      file_type: "xlsx", sheet_names: ["Openings"], headers,
      mapping: { "Job ID": "job_id", "Facility Name": "facility", Shift: "shift_time" },
    });
    expect(saved.version).toBe(1);
    // the ORG-003 instance has NEVER seen this structure → first-time review
    const plan = (mockApi as any).admin.clientFilePlan({
      client: name, org_id: "org-003", source: "file_feed",
      filename: "whatever.xlsx", file_type: "xlsx", sheet_names: ["Openings"], headers, rows,
    });
    expect(plan.action).toBe("needs_mapping");
  });

  test("import history is org-scoped", () => {
    loginSuper();
    // a run for the demo org lands in the demo org's history only
    (mockApi as any).admin.clientSourceTestImport({ client: "Aya Healthcare", source: "api", org_id: ORG });
    const demoHistory = (mockApi as any).superAdmin.ingestionHistory({ org_id: ORG }) as any[];
    expect(demoHistory.length).toBeGreaterThan(0);
    expect(demoHistory.every((h) => h.org_id === ORG)).toBe(true);
    // no run ever happened for org-003 → empty, not borrowed
    const other = (mockApi as any).superAdmin.ingestionHistory({ org_id: "org-003" }) as any[];
    expect(other.length).toBe(0);
  });
});

/* ==================================================================== */
/* 5 — MANUAL UPLOAD: idempotent through the shared pipeline             */
/* ==================================================================== */
describe("Manual Excel/CSV upload — same pipeline, idempotent", () => {
  const name = `Manual Upload ${UNIQUE()}`;

  test("first import creates, same-file re-import is idempotent (accurate unchanged, no duplicates)", () => {
    loginSuper();
    (mockApi as any).superAdmin.clientCreateSuper({ org_id: ORG, name });
    loginAdmin();
    const body = {
      filename: "upload.xlsx",
      sheet_name: "Sheet1",
      headers: ["Job ID", "Facility Name", "Shift", "Bill Rate"],
      rows: [
        ["910001", "Dup Facility", "Day 3x12", "70"],
        ["910002", "Dup Facility", "Night 3x12", "80"],
      ],
      mapping: { "Job ID": "job_id", "Facility Name": "facility", Shift: "shift_time", "Bill Rate": "bill_rate" },
      default_client: name,
    };
    const first = (mockApi as any).admin.jobImportSheets({ ...body });
    expect(first.created).toBe(2);
    expect(first.added).toBe(2);

    // same file again — identity (client + Job ID) matches, NOTHING duplicates
    // and the result is honestly "unchanged" (v108+ semantics the owner asked
    // for: an up-to-date file must not be reported as an update)
    const second = (mockApi as any).admin.jobImportSheets({ ...body });
    expect(second.created).toBe(0);
    expect(second.added).toBe(0);
    expect(second.updated).toBe(0);
    expect(second.unchanged).toBe(2);

    // changed pay on the same IDs — still updates, never duplicates
    const third = (mockApi as any).admin.jobImportSheets({
      ...body,
      rows: [["910001", "Dup Facility", "Day 3x12", "75"], ["910002", "Dup Facility", "Night 3x12", "85"]],
    });
    expect(third.updated).toBe(2);
    expect(third.created).toBe(0);
  });

  test("the strict shared pipeline refuses a file with no Job ID mapping (never silent)", () => {
    // the strict path (clientFileImport — the same route the File/Feed source
    // and the mapping-aware manual flow use) requires identity. The legacy
    // no-identity dialog path is deliberately still allowed for plain manual
    // rows (documented behavior) — the PIPELINE itself never guesses identity.
    loginSuper();
    const s = statusOf(() =>
      (mockApi as any).admin.clientFileImport({
        client: "Aya Healthcare",
        source: "manual_upload",
        filename: "noid.xlsx",
        headers: ["Profession", "Facility"],
        rows: [["RN", "Somewhere"]],
        mapping: { Profession: "profession", Facility: "facility" },
      }),
    );
    expect(s.status).toBe(409);
    expect(String(s.detail)).toMatch(/mapping review|job id/i);
  });
});
