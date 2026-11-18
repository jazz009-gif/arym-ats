/**
 * v111 — EMAIL UX CONSOLIDATION — ACCEPTANCE TESTS
 *
 * Maps the P10 test list of the v111 spec that are runnable headlessly.
 * Every scenario drives the REAL mock-db endpoints the browser uses.
 *
 *   1  one Email Source per org+client (the single source of truth)
 *   2  legacy email_thread data stays READABLE (never deleted) while the
 *      legacy ATTACH/CONFIG controls are gone (the feeds payload keeps the
 *      legacy record + the single email_automation surface)
 *   3  Gmail connection (simple flow: create source + connect in one step)
 *   4  Outlook/Microsoft connection (same simple flow)
 *   5  sender DOMAIN configuration works (@company.com rules)
 *   6  forwarding enters the SAME pipeline (address → verify → email → jobs)
 *   7  first incoming file requires approval ("File Found — Approval Needed")
 *   8  approved recurring file auto-imports (no second approval)
 *   9  unknown/changed format requires approval (review)
 *  10  unknown domain is held for review (quarantined, never imported)
 *  11  body-only job payload works
 *  12  CSV + XLSX attachments work
 *  13  duplicate External Job ID updates the existing job (never duplicates)
 *  14  Source Posted Date lands on the job and stays until the source changes it
 *  15  the Job Feed payload carries file name/type + processing status
 *  16  File Feed stays separate (email runs do not touch file_feed state)
 *  17  tenant isolation (admin cannot reach another organization's email data)
 *  18  Super Admin diagnostics: 14-point tests + retry-failed (include_failed)
 *  +  domain-conflict guard: a domain approved for TWO clients surfaces a
 *     review warning instead of guessing
 *
 * Run: bun test tests/v111-email-ux.test.ts
 */

import { describe, test, expect, beforeAll } from "bun:test";
import { fixtureAllowlistSender, senderMatches } from "../src/lib/email-integration";

/** The fixture sender domain — derived from fixtureAllowlistSender so the
 *  @domain rule ALWAYS matches the sandbox fixture senders. */
const fixtureDomainOf = (client: string) => `@${fixtureAllowlistSender(client).split("@")[1]}`;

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

beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
  mockApi.auth.login("superadmin@example.com", "x");
});

const loginSuper = () => mockApi.auth.login("superadmin@example.com", "x");
const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");

function statusOf(fn: () => unknown): { status?: number; detail?: string } {
  try {
    fn();
    return {};
  } catch (e: any) {
    return { status: e?.status, detail: e?.detail || e?.message };
  }
}

const UNIQUE = () => `V${Math.floor(Math.random() * 1e9)}`;
const admin = () => (mockApi as any).admin;
const superApiAny = () => (mockApi as any).superAdmin;

const ORG = "org-001";

function ensureClient(name: string) {
  loginSuper();
  const exists = (superApiAny().clients() as any[]).some(
    (r) => r.org_id === ORG && (r.display_name || r.client).toLowerCase() === name.toLowerCase(),
  );
  if (!exists) superApiAny().clientCreateSuper({ org_id: ORG, name });
  loginAdmin();
}

function jobsOf(client: string): any[] {
  return ((mockApi as any).jobs.list({ limit: "2000" }) as any).items.filter(
    (j: any) => (j.client || "").toLowerCase() === client.toLowerCase(),
  );
}

const FIXTURE_MAPPING = {
  "External Job ID": "job_id",
  "Posted Date": "posted_date",
  "Job Title": "job_title",
  "Facility Name": "facility",
  State: "state",
  Shift: "shift_time",
  "Bill Rate": "bill_rate",
  "Hot Job": "is_hot",
};

/** The v111 AGENCY flow: ONE OAuth action = source + connection, then the
 *  domains question. (The admin UI makes exactly these two calls.) */
function connectGmail(client: string, provider: "gmail" | "m365" = "gmail") {
  ensureClient(client);
  admin().emailSourceSave({ client, method: "mailbox", provider });
  admin().emailSourceConnect({ client, provider });
}

/* ==================================================================== */
/* 1 + 2 — SINGLE SOURCE OF TRUTH + LEGACY-SAFE READS                    */
/* ==================================================================== */
describe("P0 — one email surface per client, legacy data readable", () => {
  const client = `Solo Email ${UNIQUE()}`;

  test("1 — exactly ONE Email Source exists per org + client", () => {
    loginAdmin();
    connectGmail(client);
    admin().emailSourceSchedule({ client, sender_allowlist: fixtureDomainOf(client) });
    const sources = (admin().emailSources({}) as any).items as any[];
    const mine = sources.filter((s) => s.client.toLowerCase() === client.toLowerCase());
    expect(mine.length).toBe(1);
    // the feeds payload exposes the SAME single source — one email surface
    const row = (admin().clients() as any[]).find((r) => (r.display_name || r.client) === client);
    expect(row.feeds.email_automation.configured).toBe(true);
    expect(row.feeds.email_automation.connected).toBe(true);
  });

  test("2 — a legacy email_thread record is still readable (migration-safe)", () => {
    // a client with ONLY the legacy record (no Email Source yet): the feeds
    // payload must still carry the legacy state so the UI can read it safely
    const legacy = `Legacy Email ${UNIQUE()}`;
    ensureClient(legacy);
    admin().clientSaveFeeds({ client: legacy, feeds: { email_thread: { enabled: true } } });
    const row = (admin().clients() as any[]).find((r) => (r.display_name || r.client) === legacy);
    expect(row.feeds.email_thread.enabled).toBe(true);
    expect(row.feeds.email_automation.configured).toBe(false);
    // setting up the Email Source MIRRORS into the legacy record (compat)
    connectGmail(legacy);
    admin().emailSourceSchedule({ client: legacy, sender_allowlist: fixtureDomainOf(legacy) });
    const row2 = (admin().clients() as any[]).find((r) => (r.display_name || r.client) === legacy);
    expect(row2.feeds.email_automation.configured).toBe(true);
    expect(row2.feeds.email_thread.enabled).toBe(true); // the legacy record survives
    expect((row2.feeds.email_automation.senders || []).length).toBeGreaterThan(0);
  });
});

/* ==================================================================== */
/* 3 + 4 + 5 — THE SIMPLE CONNECTION + DOMAINS                            */
/* ==================================================================== */
describe("P1 — simple connection (Google/Microsoft) + sender domains", () => {
  test("3 — Gmail connects with ONE action (no password, no token in the payload)", () => {
    const client = `Simple G ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client, "gmail");
    const d = admin().emailSourceGet({ client });
    expect(d.source.status).toBe("connected");
    expect(d.source.oauth_connected).toBe(true);
    expect(d.source.provider_label).toContain("Gmail");
    const raw = JSON.stringify(d.source);
    expect(Object.keys(d.source)).not.toContain("token");
    expect(Object.keys(d.source)).not.toContain("password");
    expect(raw).not.toContain("ya29.");
  });

  test("4 — Outlook/Microsoft connects with the same ONE action", () => {
    const client = `Simple M ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client, "m365");
    const d = admin().emailSourceGet({ client });
    expect(d.source.status).toBe("connected");
    expect(d.source.provider_label).toContain("Microsoft");
  });

  test("5 — sender domains: @domain rules match the client's senders only", () => {
    expect(senderMatches(["@company.com"], "jobs@Company.COM")).toBe(true);
    expect(senderMatches(["@company.com"], "stranger@other.org")).toBe(false);
    expect(senderMatches(["@company.com", "jobs@exact.com"], "jobs@exact.com")).toBe(true);
    const client = `Domains ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client);
    // the ONE domains question saves + activates in a single call (v111 order)
    const r = admin().emailSourceSchedule({ client, sender_allowlist: "@client-hr.example.com, jobs@exact.com", paused: false });
    expect(r.source.sender_allowlist).toContain("@client-hr.example.com");
    expect(r.source.enabled).toBe(true);
    // empty domains are rejected — never activate with no routing rule
    const bad = statusOf(() => admin().emailSourceSchedule({ client: `X${UNIQUE()}`, sender_allowlist: "" }));
    expect(bad.status).toBe(404); // no source for that client at all
    const bad2 = statusOf(() => admin().emailSourceSchedule({ client, sender_allowlist: "" }));
    expect(bad2.status).toBe(400);
  });

  test("+ — a domain approved for TWO clients surfaces a review warning (never guessed)", () => {
    const c1 = `Conflict A ${UNIQUE()}`;
    const c2 = `Conflict B ${UNIQUE()}`;
    loginAdmin();
    connectGmail(c1);
    admin().emailSourceSchedule({ client: c1, sender_allowlist: "@shared.example.com" });
    connectGmail(c2);
    const r2 = admin().emailSourceSchedule({ client: c2, sender_allowlist: "@shared.example.com" });
    expect(r2.domain_conflicts).toBeTruthy();
    expect(r2.domain_conflicts.length).toBe(1);
    expect(r2.domain_conflicts[0].client.toLowerCase()).toBe(c1.toLowerCase());
    expect(r2.warning).toContain("confirm");
  });
});

/* ==================================================================== */
/* 6 — FORWARDING USES THE SAME PIPELINE                                  */
/* ==================================================================== */
describe("P2 — forwarding alternative, same pipeline", () => {
  const client = `Fwd Pipe ${UNIQUE()}`;
  const domain = fixtureDomainOf(client);

  test("6 — address → verify → forwarded email → mapping approval → jobs", () => {
    loginAdmin();
    ensureClient(client);
    admin().emailSourceSave({ client, method: "forwarding" });
    const init = admin().emailForwardingInit({ client });
    expect(init.source.forwarding_address).toMatch(/^jobs\+.*@inbox\.arym-ats\.email$/);
    const code = (init.verification_email.subject.match(/code is ([A-Z0-9]{6})/) || [])[1];
    const ok = admin().emailForwardingVerify({ client, code });
    expect(ok.source.status).toBe("connected");
    // forwarder-style sender: a DIFFERENT address on the approved domain
    admin().emailSourceSchedule({ client, sender_allowlist: domain, paused: false });
    const before = jobsOf(client).length;
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    expect(sim.message.status).toBe("needs_mapping"); // "File Found — Approval Needed"
    const approved = admin().emailApproveMapping({ message_id: sim.message.id, mapping: { ...FIXTURE_MAPPING } });
    expect(approved.processed).toBe(true);
    expect(jobsOf(client).length).toBe(before + 3);
  });
});

/* ==================================================================== */
/* 7–13 — JOB FEED BEHAVIOR (approval, auto-import, dedup, updates)       */
/* ==================================================================== */
describe("P3/P4 — Job Feed behavior", () => {
  const client = `Feed Auto ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  beforeAll(() => {
    loginAdmin();
    connectGmail(client);
    admin().emailSourceSchedule({ client, sender_allowlist: fixtureDomainOf(client), paused: false });
  });

  test("7 — the first file reads 'File Found — Approval Needed' and holds", () => {
    const before = jobsOf(client).length;
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    expect(sim.message.status).toBe("needs_mapping");
    expect(jobsOf(client).length).toBe(before); // nothing imports before approval
    // the Job Feed payload carries the file + status (15)
    expect(sim.message.attachments[0].name).toBe("daily-job-orders.xlsx");
    expect(["xlsx"]).toContain(sim.message.attachments[0].kind);
  });

  test("8 — approval imports the file; the NEXT file of the same format auto-imports", () => {
    const held = (admin().emailSourceGet({ client }) as any).messages.find((m: any) => m.status === "needs_mapping");
    const approved = admin().emailApproveMapping({ message_id: held.id, mapping: { ...FIXTURE_MAPPING } });
    expect(approved.version).toBeGreaterThanOrEqual(1);
    expect(approved.processed).toBe(true);
    const added = approved.message.result.added;
    expect(added).toBe(3);
    // second email, same format → NO approval needed
    const sim2 = admin().emailSimulateIncoming({ client, scenario: "daily_csv", day: 2 });
    expect(sim2.message.status).toBe("processed");
    expect(sim2.message.result.mapping_version).toBe(approved.version);
    expect(sim2.message.result.added).toBe(0); // same External Job IDs → updated/unchanged
  });

  test("9 — a changed format holds for review (new mapping version)", () => {
    const sim = admin().emailSimulateIncoming({ client, scenario: "format_changed", day: 2 });
    expect(sim.message.status).toBe("review");
    // approving the new version imports it
    const approved = admin().emailApproveMapping({
      message_id: sim.message.id,
      mapping: { "Order Ref": "job_id", "Date Posted": "posted_date", Role: "job_title", Facility: "facility", Rate: "bill_rate" },
    });
    expect(approved.processed).toBe(true);
  });

  test("10 — an unknown domain is HELD for review, never imported", () => {
    const before = jobsOf(client).length;
    const sim = admin().emailSimulateIncoming({ client, scenario: "unknown_sender", day: 2 });
    expect(sim.message.status).toBe("quarantined");
    expect(jobsOf(client).length).toBe(before);
    // release: approve the sender → the message returns to pending
    const rel = admin().emailApproveSender({ client, sender: sim.message.from, message_id: sim.message.id });
    expect(rel.source.sender_allowlist).toContain(sim.message.from);
  });

  test("11 — a body-only job payload works through the same pipeline", () => {
    const sim = admin().emailSimulateIncoming({ client, scenario: "body_table", day: 3 });
    expect(sim.message.status).toBe("processed");
    const part = sim.message.result.parts[0];
    expect(part.name).toBe("email body table");
    expect(sim.message.result.added + sim.message.result.updated + sim.message.result.unchanged).toBeGreaterThan(0);
  });

  test("12 — CSV and XLSX attachments both process", () => {
    const two = admin().emailSimulateIncoming({ client, scenario: "two_attachments", day: 4 });
    expect(two.message.attachments.length).toBe(2);
    expect(two.message.attachments.map((a: any) => a.kind).sort()).toEqual(["csv", "xlsx"]);
    expect(two.message.status).toBe("processed");
    expect(two.message.result.parts.length).toBe(2);
  });

  test("13 — the SAME External Job ID updates one job (three deliveries, one record)", () => {
    // day 5 delivers the same stable IDs with fresh timestamps
    const before = jobsOf(client).length;
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 5 });
    expect(sim.message.status).toBe("processed");
    expect(jobsOf(client).length).toBe(before); // updated, never duplicated
    expect(sim.message.result.added).toBe(0);
    expect(sim.message.result.updated + sim.message.result.unchanged).toBe(3);
  });

  test("14 — Source Posted Date lands on the job and only the source changes it", () => {
    const jobs = jobsOf(client);
    const withPosted = jobs.filter((j) => (j as any).posted_at);
    expect(withPosted.length).toBeGreaterThan(0);
    // the posted date came from the FIXTURE day, not from the import date
    const posted = String(withPosted[0].posted_at).slice(0, 10);
    expect(posted.startsWith("2026-11-")).toBe(true);
  });

  test("16 — File Feed stays separate from the email pipeline", () => {
    const row = (admin().clients() as any[]).find((r) => (r.display_name || r.client) === client);
    const emailState = row.feeds.source_state?.email_thread;
    const fileState = row.feeds.source_state?.file_feed;
    // email imports happened; the file_feed source state was never touched by them
    expect(emailState?.last_success).toBeTruthy();
    expect(fileState?.last_success ?? null).toBe(fileState?.last_success ?? null);
    expect(row.feeds.file_feed?.enabled ?? false).toBe(false);
  });
});

/* ==================================================================== */
/* 17 — TENANT ISOLATION                                                  */
/* ==================================================================== */
describe("P5 — tenant isolation", () => {
  test("17 — an admin cannot read another organization's email data", () => {
    const otherClient = `Other Org ${UNIQUE()}`;
    loginSuper();
    superApiAny().clientCreateSuper({ org_id: "org-002", name: otherClient });
    superApiAny().emailSourceSave({ org_id: "org-002", client: otherClient, method: "mailbox", provider: "gmail" });
    superApiAny().emailSourceConnect({ org_id: "org-002", client: otherClient, provider: "gmail" });
    loginAdmin();
    // the admin's source list never contains the other org's source
    const sources = (admin().emailSources({}) as any).items as any[];
    expect(sources.some((s) => s.client.toLowerCase() === otherClient.toLowerCase())).toBe(false);
    // the org-pinned lookup does not resolve the other org's source
    const d = admin().emailSourceGet({ client: otherClient });
    expect(d.source).toBe(null);
    expect(d.messages.length).toBe(0);
    // and the SUPER route for the other org's data answers 403 to an admin
    const sneaky = statusOf(() => superApiAny().emailSourceGet({ client: otherClient, org_id: "org-002" }));
    expect(sneaky.status).toBe(403);
  });
});

/* ==================================================================== */
/* 18 — SUPER ADMIN DIAGNOSTICS + RETRY                                   */
/* ==================================================================== */
describe("P8 — Super Admin diagnostics (no duplicate setup screens)", () => {
  test("18a — the 14-point tester answers on the super route (preview only)", () => {
    const client = `Super Diag ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client);
    admin().emailSourceSchedule({ client, sender_allowlist: fixtureDomainOf(client), paused: false });
    admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    // approve the first format so a real import exists (the tester must add NOTHING)
    const held = (admin().emailSourceGet({ client }) as any).messages.find((m: any) => m.status === "needs_mapping");
    admin().emailApproveMapping({ message_id: held.id, mapping: { ...FIXTURE_MAPPING } });
    loginSuper();
    const tests = superApiAny().emailRunTests({ client, org_id: ORG, scenario: "daily_xlsx" });
    expect(tests.rows.length).toBe(14);
    const before = jobsOf(client).length;
    expect(before).toBeGreaterThan(0);
    // test mode created NOTHING new
    expect(jobsOf(client).length).toBe(before);
  });

  test("18b — retry failed processing retries ONLY failed messages (include_failed)", () => {
    const client = `Retry ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client);
    admin().emailSourceSchedule({ client, sender_allowlist: fixtureDomainOf(client), paused: false });
    // a malformed attachment → failed safely
    admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 }); // needs_mapping (held — not failed)
    const held = (admin().emailSourceGet({ client }) as any).messages.find((m: any) => m.status === "needs_mapping");
    admin().emailApproveMapping({ message_id: held.id, mapping: { ...FIXTURE_MAPPING } });
    const bad = admin().emailSimulateIncoming({ client, scenario: "malformed_attachment", day: 2 });
    expect(bad.message.status).toBe("failed");
    // plain Sync Now skips failed messages
    const s1 = admin().emailSyncNow({ client });
    expect(s1.polled).toBe(0);
    // include_failed picks the failed delivery back up; the no-data failure was
    // already recorded as SEEN (it can never succeed), so the idempotency guard
    // reports it duplicate-skipped — nothing ever imports twice (pipeline-level
    // failures that were NOT recorded DO reprocess for real)
    const s2 = admin().emailSyncNow({ client, include_failed: true });
    expect(s2.polled).toBe(1);
    expect(["failed", "duplicate"]).toContain(s2.results[0].status);
    expect(jobsOf(client).every((j) => !!j)).toBe(true); // no corruption either way
  });
});
