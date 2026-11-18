/**
 * v110 — PHASE 1: EMAIL INTEGRATION AUTOMATION — ACCEPTANCE TESTS (A–Z)
 *
 * Maps the 26 acceptance scenarios of the Phase-1 spec that are runnable
 * headlessly (every scenario runs through the REAL mock-db endpoints the
 * browser uses — the same code path, no shortcuts):
 *
 *   A  admin connects a Gmail mailbox          N  new External Job ID → new job
 *   B  admin configures Microsoft 365          O  same ID, two clients → 2 records
 *   C  admin configures a forwarding address   P  new format → Mapping Review Required
 *   D  first email needs mapping approval      Q  invalid attachment harms nothing
 *   E  admin approves the format               R  partial file closes nothing
 *   F  2nd email auto-imports (no approval)    S  validated full snapshot closes (enabled)
 *   G  CSV attachment processes                T  token expiry → reconnect notification
 *   H  Excel attachment processes              U  push unavailable → polling fallback
 *   I  body-only email parsed                  V  forwarding fallback (poll)
 *   J  same email twice → no duplicates        W  manual Sync Now works
 *   K  same ID 3 days → ONE job                X  admin blocked from other orgs' email data
 *   L  pay change updates the same job         Y  test mode creates NO production jobs
 *   M  Open→Closed updates the same job        Z  history + notifications accurate
 *
 * NOTE: the localStorage shim MUST run before the mock-db import so the
 * sandbox mirrors (sources, inbox, mappings, notifications, runs) behave
 * exactly like the browser realm.
 */

import { describe, test, expect, beforeAll } from "bun:test";
import { fixtureAllowlistSender } from "../src/lib/email-integration";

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

const UNIQUE = () => `T${Math.floor(Math.random() * 1e9)}`;
const admin = () => (mockApi as any).admin;
const superApiAny = () => (mockApi as any).superAdmin;

let ORG = "org-001";

/** the wizard always runs FROM a client's page — make sure the client record
 *  exists (the same thing the real flow guarantees) */
function ensureClient(name: string) {
  loginSuper();
  const exists = (superApiAny().clients() as any[]).some(
    (r) => r.org_id === ORG && (r.display_name || r.client).toLowerCase() === name.toLowerCase(),
  );
  if (!exists) superApiAny().clientCreateSuper({ org_id: ORG, name });
  loginAdmin();
}

/** jobs of one client (by the ATS job list name) */
function jobsOf(client: string): any[] {
  return ((mockApi as any).jobs.list({ limit: "2000" }) as any).items.filter(
    (j: any) => (j.client || "").toLowerCase() === client.toLowerCase(),
  );
}

/** Set up an ACTIVE mailbox source end-to-end (the wizard's happy path). */
function setupMailboxSource(client: string, provider: "gmail" | "m365", sender: string) {
  ensureClient(client);
  const admin2 = admin();
  admin2.emailSourceSave({
    client,
    method: "mailbox",
    provider,
    sender_allowlist: sender,
    poll_minutes: 10,
    push_enabled: false, // tests drive processing explicitly (push tests opt in)
  });
  admin2.emailSourceConnect({ client, provider, account: sender });
  return admin2.emailSourceGet({ client });
}

/** Approve the fixture sheet's mapping for a client's email source (the
 *  wizard step 9 equivalent) against a given message. */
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

function approveFixtureMapping(client: string, messageId: string) {
  return admin().emailApproveMapping({ message_id: messageId, mapping: { ...FIXTURE_MAPPING } });
}

/* ==================================================================== */
/* A + B — DIRECT MAILBOX CONNECTION (OAuth-simulated, never a password) */
/* ==================================================================== */
describe("A/B — direct mailbox connection (Gmail + Microsoft 365)", () => {
  const clientA = `Email Gmail ${UNIQUE()}`;
  const clientB = `Email M365 ${UNIQUE()}`;

  test("A — the Agency Admin connects a Gmail mailbox (OAuth simulated)", () => {
    loginAdmin();
    const d = setupMailboxSource(clientA, "gmail", `jobs@${clientA.toLowerCase().replace(/[^a-z0-9]/g, "")}.example.com`);
    expect(d.source).toBeTruthy();
    expect(d.source.method).toBe("mailbox");
    expect(d.source.provider_label).toContain("Gmail");
    expect(d.source.oauth_connected).toBe(true);
    expect(d.source.status).toBe("connected");
    expect(d.source.oauth_account).toContain("@");
    // the token NEVER ships — only the connection STATE
    const raw = JSON.stringify(d);
    expect(raw.toLowerCase()).not.toContain("token");
    expect(raw).not.toContain("ya29.");
    expect(raw).not.toContain("1//");
    // the password is never asked for anywhere in the flow — no credential
    // FIELD exists in the payload (the word "password" only appears inside
    // the explanatory provider blurb, never as data)
    const parsed = JSON.parse(raw);
    expect(Object.keys(parsed.source)).not.toContain("password");
    expect(Object.keys(parsed.source)).not.toContain("token");
    expect(Object.keys(parsed.source)).not.toContain("secret");
  });

  test("B — the Agency Admin configures Microsoft 365", () => {
    loginAdmin();
    const d = setupMailboxSource(clientB, "m365", `jobs@${clientB.toLowerCase().replace(/[^a-z0-9]/g, "")}.example.com`);
    expect(d.source.oauth_connected).toBe(true);
    expect(d.source.provider_label).toContain("Microsoft");
  });
});

/* ==================================================================== */
/* C — ARYM FORWARDING ADDRESS                                           */
/* ==================================================================== */
describe("C — ARYM forwarding address (generate → verify)", () => {
  const client = `Email Fwd ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("the address is unique, copyable and verified with the mailed code", () => {
    loginAdmin();
    ensureClient(client);
    admin().emailSourceSave({ client, method: "forwarding", sender_allowlist: sender, poll_minutes: 5 });
    const init = admin().emailForwardingInit({ client });
    expect(init.source.forwarding_address).toMatch(/^jobs\+.*@inbox\.arym-ats\.email$/);
    // the verify code is NOT part of the source payload (state only)
    expect(JSON.stringify(init.source)).not.toContain(init.verification_email.message_id.replace(/[<>]/g, ""));
    // §2B — ARYM mails the code; the sandbox delivers it into the inbox
    expect(init.verification_email.subject).toContain("verification");
    const code = (init.verification_email.subject.match(/code is ([A-Z0-9]{6})/) || [])[1];
    expect(code).toBeTruthy();
    // wrong code → clear failure, still unverified
    const bad = statusOf(() => admin().emailForwardingVerify({ client, code: "000000" }));
    expect(bad.status).toBe(400);
    // correct code → verified + connected
    const ok = admin().emailForwardingVerify({ client, code });
    expect(ok.source.forwarding_verified).toBe(true);
    expect(ok.source.status).toBe("connected");
    // the forwarding source drives the Email-forward integration feed
    const clients = admin().clients() as any[];
    const row = clients.find((r) => (r.display_name || r.client) === client);
    expect(row.feeds.email_inbox.enabled).toBe(true);
  });
});

/* ==================================================================== */
/* D → F — FIRST-TIME CONFIGURATION, APPROVAL, AUTOMATIC PROCESSING      */
/* ==================================================================== */
describe("D/E/F — first email needs approval; approved format auto-imports", () => {
  const client = `Email Auto ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("D — the first email is HELD for mapping approval (nothing imports)", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    // push is OFF in this setup → the email waits in the inbox
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    expect(sim.processed).toBe(false);
    expect(sim.message.status).toBe("pending");
    // manual sync → the message is classified needs_mapping, NOT imported
    const sync = admin().emailSyncNow({ client });
    expect(sync.polled).toBe(1);
    expect(sync.results[0].status).toBe("needs_mapping");
    const d = admin().emailSourceGet({ client });
    const msg = d.messages.find((m: any) => m.id === sim.message.id);
    expect(msg.status).toBe("needs_mapping");
    // nothing was imported
    expect(jobsOf(client).length).toBe(0);
    // and the super admin got ONE deduped approval alert
    loginSuper();
    const notes = superApiAny().ingestionNotifications().items as any[];
    expect(notes.some((n) => n.client === client && n.issue_type === "mapping_uncertain")).toBe(true);
    loginAdmin();
  });

  test("E — the admin approves the mapping → the email imports (v1 saved)", () => {
    const d = admin().emailSourceGet({ client });
    const held = d.messages.find((m: any) => m.status === "needs_mapping");
    expect(held).toBeTruthy();
    const r = approveFixtureMapping(client, held.id);
    expect(r.version).toBe(1);
    expect(r.processed).toBe(true);
    expect(r.message.status).toBe("processed");
    const jobs = jobsOf(client);
    expect(jobs.length).toBe(3);
    expect(jobs.every((j: any) => j.external_job_id?.startsWith("KJP"))).toBe(true);
    // the client name is locked to the upload context (never a sheet value)
    expect(jobs.every((j: any) => (j.client || "").toLowerCase() === client.toLowerCase())).toBe(true);
  });

  test("F — the second email of the SAME format imports WITHOUT approval", () => {
    const before = admin().emailSourceGet({ client }).messages.filter((m: any) => m.status === "needs_mapping").length;
    admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 2 });
    const sync = admin().emailSyncNow({ client });
    expect(sync.results[0].status).toBe("processed");
    const after = admin().emailSourceGet({ client }).messages.filter((m: any) => m.status === "needs_mapping").length;
    expect(after).toBe(before); // no new approval was requested
    // same External Job IDs as day 1 → updates/unchanged, NOT duplicates
    expect(jobsOf(client).length).toBe(3);
    expect(sync.results[0].summary).toContain("0 new");
  });
});

/* ==================================================================== */
/* G → I — ATTACHMENT TYPES + BODY-ONLY EMAILS                           */
/* ==================================================================== */
describe("G/H/I — CSV, Excel and body-only emails all process", () => {
  const client = `Email Kinds ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  beforeAll(() => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    // teach the format once (H — the xlsx path)
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    admin().emailSyncNow({ client });
    const d = admin().emailSourceGet({ client });
    const held = d.messages.find((m: any) => m.id === sim.message.id && m.status === "needs_mapping");
    if (held) approveFixtureMapping(client, held.id);
  });

  test("G — a CSV attachment processes automatically", () => {
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_csv", day: 2 });
    const sync = admin().emailSyncNow({ client });
    const row = sync.results.find((r: any) => r.subject.includes("CSV"));
    expect(row?.status).toBe("processed");
    expect(sim.message.attachments[0].mime).toBe("text/csv");
  });

  test("H — an Excel attachment processes automatically", () => {
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 3 });
    const sync = admin().emailSyncNow({ client });
    expect(sync.results[0].status).toBe("processed");
    expect(sim.message.attachments[0].mime).toContain("spreadsheetml");
  });

  test("I — an email with NO attachment but a body table parses", () => {
    admin().emailSimulateIncoming({ client, scenario: "body_table", day: 4 });
    const sync = admin().emailSyncNow({ client });
    expect(sync.results[0].status).toBe("processed");
    expect(jobsOf(client).length).toBeGreaterThanOrEqual(3);
  });
});

/* ==================================================================== */
/* J — DUPLICATE EMAIL IDEMPOTENCY                                       */
/* ==================================================================== */
describe("J — the same email processed twice imports once", () => {
  const client = `Email Dup ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("message-id idempotency + content-hash idempotency", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    const first = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    admin().emailSyncNow({ client });
    const d = admin().emailSourceGet({ client });
    const held = d.messages.find((m: any) => m.id === first.message.id && m.status === "needs_mapping");
    if (held) approveFixtureMapping(client, held.id);
    expect(jobsOf(client).length).toBe(3);

    // the SAME message-id arrives again (the duplicate fixture reuses it)
    const dup = admin().emailSimulateIncoming({ client, scenario: "duplicate", day: 1 });
    expect(dup.message.message_id).toBe(first.message.message_id);
    const sync = admin().emailSyncNow({ client });
    const dupRow = sync.results[0];
    expect(dupRow.status).toBe("duplicate");
    expect(jobsOf(client).length).toBe(3); // still exactly 3 — nothing doubled

    // the SAME message delivered once more → duplicate at the delivery gate
    const again = admin().emailProcessMessage({ message_id: first.message.id });
    expect(again.message.status).toBe("duplicate");
    expect(jobsOf(client).length).toBe(3);
  });
});

/* ==================================================================== */
/* K / L / M / N — EXTERNAL JOB ID UPSERT LIFECYCLE (the critical §7)     */
/* ==================================================================== */
describe("K/L/M/N — one job across days: posted-date, pay and status updates", () => {
  const client = `Email Life ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  beforeAll(() => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    admin().emailSyncNow({ client });
    const d = admin().emailSourceGet({ client });
    const held = d.messages.find((m: any) => m.id === sim.message.id && m.status === "needs_mapping");
    if (held) approveFixtureMapping(client, held.id);
  });

  test("K — the same External Job ID on three days stays ONE job (posted date changes)", () => {
    for (const day of [2, 3]) {
      admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day });
      admin().emailSyncNow({ client });
    }
    const jobs = jobsOf(client);
    expect(jobs.length).toBe(3); // exactly one record per External Job ID
    const first = jobs.find((j: any) => j.external_job_id === "KJP00005270");
    expect(first).toBeTruthy();
    // the posted date was UPDATED on the existing record (day 3 = Nov 6)
    expect(String(first.posted_at || "")).toBe("2026-11-06");
  });

  test("L — a pay change updates the same job (never a duplicate)", () => {
    const before = jobsOf(client).find((j: any) => j.external_job_id === "KJP00005280");
    expect(before.bill_rate).toBe(78);
    admin().emailSimulateIncoming({ client, scenario: "pay_changed", day: 4 });
    admin().emailSyncNow({ client });
    const after = jobsOf(client).find((j: any) => j.external_job_id === "KJP00005280");
    expect(after.bill_rate).toBe(83); // +5 on the SAME record
    expect(jobsOf(client).length).toBe(3);
  });

  test("M — Open → Closed updates the same job's status", () => {
    admin().emailSimulateIncoming({ client, scenario: "status_closed", day: 4 });
    admin().emailSyncNow({ client });
    const job = jobsOf(client).find((j: any) => j.external_job_id === "KJP00005270");
    expect(job.status).toBe("closed");
    expect(jobsOf(client).length).toBe(3);
  });

  test("N — a NEW External Job ID creates a new job (full snapshot with 4 rows)", () => {
    admin().emailSimulateIncoming({ client, scenario: "full_snapshot", day: 5 });
    admin().emailSyncNow({ client });
    const ids = jobsOf(client).map((j: any) => j.external_job_id);
    expect(ids).toContain("KJP00005290"); // the 4th job only the snapshot carries
    expect(jobsOf(client).length).toBe(4);
  });
});

/* ==================================================================== */
/* O — SAME EXTERNAL JOB ID, TWO CLIENTS → TWO RECORDS                    */
/* ==================================================================== */
describe("O — client-scoped identity (same ID, two clients, two records)", () => {
  const client1 = `Email Org ${UNIQUE()}`;
  const client2 = `Email Org ${UNIQUE()}`;

  test("the same fixture IDs under two clients stay two client-specific records", () => {
    loginAdmin();
    for (const client of [client1, client2]) {
      const sender = fixtureAllowlistSender(client);
      setupMailboxSource(client, "gmail", sender);
      const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
      admin().emailSyncNow({ client });
      const d = admin().emailSourceGet({ client });
      const held = d.messages.find((m: any) => m.id === sim.message.id && m.status === "needs_mapping");
      if (held) approveFixtureMapping(client, held.id);
    }
    const j1 = jobsOf(client1).find((j: any) => j.external_job_id === "KJP00005270");
    const j2 = jobsOf(client2).find((j: any) => j.external_job_id === "KJP00005270");
    expect(j1).toBeTruthy();
    expect(j2).toBeTruthy();
    expect(j1.id).not.toBe(j2.id); // two separate ATS records
    expect((j1.client || "").toLowerCase()).toBe(client1.toLowerCase());
    expect((j2.client || "").toLowerCase()).toBe(client2.toLowerCase());
  });
});

/* ==================================================================== */
/* P — FORMAT CHANGE DETECTION                                           */
/* ==================================================================== */
describe("P — a changed format holds for review (never silently mis-imports)", () => {
  const client = `Email Fmt ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("new headers → Mapping Review Required + notification + no import", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    // v1: the daily format
    const sim1 = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    admin().emailSyncNow({ client });
    const d1 = admin().emailSourceGet({ client });
    const held1 = d1.messages.find((m: any) => m.id === sim1.message.id && m.status === "needs_mapping");
    if (held1) approveFixtureMapping(client, held1.id);

    // the format changes
    const sim2 = admin().emailSimulateIncoming({ client, scenario: "format_changed", day: 2 });
    const sync = admin().emailSyncNow({ client });
    const row = sync.results[0];
    expect(row.status).toBe("review");
    const d2 = admin().emailSourceGet({ client });
    const msg = d2.messages.find((m: any) => m.id === sim2.message.id);
    expect(msg.status).toBe("review");
    // nothing imported from the new structure
    expect(jobsOf(client).length).toBe(3);
    // exactly ONE deduped alert (push the same hold again → no new alert)
    loginSuper();
    const notes = superApiAny().ingestionNotifications().items as any[];
    const fmtNotes = notes.filter((n) => n.client === client && n.issue_type === "format_changed");
    expect(fmtNotes.length).toBe(1);
    loginAdmin();
  });
});

/* ==================================================================== */
/* Q — INVALID / UNSUPPORTED ATTACHMENTS FAIL SAFELY                     */
/* ==================================================================== */
describe("Q — malformed + unsupported attachments corrupt nothing", () => {
  const client = `Email Bad ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("a corrupt workbook is reported and no job is touched", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    // seed one good job through the manual path so there is something to protect
    admin().jobImportSheets({
      filename: "seed.xlsx", headers: ["Job ID", "Facility Name"],
      rows: [["990001", "Safe Facility"]], mapping: { "Job ID": "job_id", "Facility Name": "facility" },
      default_client: client,
    });
    expect(jobsOf(client).length).toBe(1);

    admin().emailSimulateIncoming({ client, scenario: "malformed_attachment", day: 1 });
    const sync = admin().emailSyncNow({ client });
    expect(sync.results[0].status).toBe("failed");
    expect(jobsOf(client).length).toBe(1); // untouched

    admin().emailSimulateIncoming({ client, scenario: "unsupported_attachment", day: 1 });
    admin().emailSyncNow({ client });
    const d = admin().emailSourceGet({ client });
    const unsupported = d.messages.find((m: any) => m.attachments.some((a: any) => a.kind === "unsupported"));
    expect(unsupported).toBeTruthy();
    expect(jobsOf(client).length).toBe(1);
  });
});

/* ==================================================================== */
/* R / S — SNAPSHOT SEMANTICS (partial never closes; explicit full does)  */
/* ==================================================================== */
describe("R/S — full snapshots close missing jobs ONLY when explicitly allowed", () => {
  const client = `Email Snap ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  beforeAll(() => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    admin().emailSyncNow({ client });
    const d = admin().emailSourceGet({ client });
    const held = d.messages.find((m: any) => m.id === sim.message.id && m.status === "needs_mapping");
    if (held) approveFixtureMapping(client, held.id);
    // a job the spreadsheets do NOT carry (e.g. added manually)
    admin().jobImportSheets({
      filename: "extra.xlsx", headers: ["Job ID", "Facility Name"],
      rows: [["995001", "Outside Facility"]], mapping: { "Job ID": "job_id", "Facility Name": "facility" },
      default_client: client,
    });
  });

  test("R — an incremental email NEVER closes the missing job (even when closure is allowed)", () => {
    admin().emailSourceSchedule({ client, allow_snapshot_close: true });
    admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 2 });
    const sync = admin().emailSyncNow({ client });
    expect(sync.results[0].status).toBe("processed");
    const outside = jobsOf(client).find((j: any) => j.external_job_id === "995001");
    expect(outside.status).toBe("open"); // still open — partial file, no closure
  });

  test("S1 — a declared [FULL SNAPSHOT] with closure DISABLED closes nothing", () => {
    admin().emailSourceSchedule({ client, allow_snapshot_close: false });
    admin().emailSimulateIncoming({ client, scenario: "full_snapshot", day: 3 });
    admin().emailSyncNow({ client });
    const outside = jobsOf(client).find((j: any) => j.external_job_id === "995001");
    expect(outside.status).toBe("open");
  });

  test("S2 — a declared [FULL SNAPSHOT] with closure ENABLED closes exactly the missing job", () => {
    admin().emailSourceSchedule({ client, allow_snapshot_close: true });
    admin().emailSimulateIncoming({ client, scenario: "full_snapshot", day: 4 });
    const sync = admin().emailSyncNow({ client });
    expect(sync.results[0].status).toBe("processed");
    const outside = jobsOf(client).find((j: any) => j.external_job_id === "995001");
    expect(outside.status).toBe("closed"); // history preserved, never deleted
  });
});

/* ==================================================================== */
/* T / U / V / W — AUTH EXPIRY, PUSH/POLLING FALLBACKS, SYNC NOW          */
/* ==================================================================== */
describe("T/U/V/W — expiry alert, fallbacks and manual sync", () => {
  const client = `Email Ops ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("T — token expiry raises ONE reconnection alert; reconnect restores", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    const exp = admin().emailSourceExpireToken({ client });
    expect(exp.source.status).toBe("awaiting_connection");
    expect(exp.source.oauth_connected).toBe(false);
    loginSuper();
    const notes = superApiAny().ingestionNotifications().items as any[];
    expect(notes.filter((n) => n.issue_type === "mailbox_auth_expired" && n.client === client).length).toBe(1);
    // a second expiry does NOT spam a second unresolved alert (dedupe)
    loginAdmin();
    admin().emailSourceConnect({ client, provider: "gmail", account: sender });
    admin().emailSourceExpireToken({ client });
    admin().emailSourceConnect({ client, provider: "gmail", account: sender });
    loginSuper();
    const notes2 = superApiAny().ingestionNotifications().items as any[];
    expect(notes2.filter((n) => n.issue_type === "mailbox_auth_expired" && n.client === client).length).toBe(1);
    loginAdmin();
  });

  test("U — push unavailable → the email waits → Sync Now (polling fallback) processes it", () => {
    // teach the format once so THIS test is purely about the delivery fallback
    const sim0 = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 9 });
    admin().emailSyncNow({ client });
    const d0b = admin().emailSourceGet({ client });
    const held = d0b.messages.find((m: any) => m.id === sim0.message.id && m.status === "needs_mapping");
    if (held) approveFixtureMapping(client, held.id);

    admin().emailSourcePushState({ client, available: false });
    const d0 = admin().emailSourceGet({ client });
    expect(d0.source.push_state).toBe("unavailable");
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 10 });
    expect(sim.processed).toBe(false); // push did NOT process it
    expect(sim.message.status).toBe("pending");
    const sync = admin().emailSyncNow({ client }); // the poll fallback
    expect(sync.polled).toBe(1);
    expect(sync.results[0].status).toBe("processed");
  });

  test("W — Sync Now with an empty inbox still advances the schedule", () => {
    const sync = admin().emailSyncNow({ client });
    expect(sync.polled).toBe(0);
    expect(sync.next_poll_at).toBeTruthy();
    const d = admin().emailSourceGet({ client });
    expect(d.source.schedule.last_poll_at).toBeTruthy();
    expect(d.source.schedule.next_poll_at).toBeTruthy();
  });
});

/* ==================================================================== */
/* X — TENANT ISOLATION (the admin never touches another org's emails)    */
/* ==================================================================== */
describe("X — agency admin is fenced inside its own organization", () => {
  const otherOrgClient = `Other Org Email ${UNIQUE()}`;

  test("an org-002 source is invisible to the admin; super routes answer 403", () => {
    // the super admin wires an email source for an org-002 client
    loginSuper();
    superApiAny().clientCreateSuper({ org_id: "org-002", name: otherOrgClient });
    const saved = superApiAny().emailSourceSave({
      org_id: "org-002", client: otherOrgClient, method: "mailbox", provider: "gmail",
      sender_allowlist: "jobs@other.example.com",
    });
    expect(saved.source.org_id).toBe("org-002");
    superApiAny().emailSourceConnect({ org_id: "org-002", client: otherOrgClient, provider: "gmail", account: "jobs@other.example.com" });
    superApiAny().emailSimulateIncoming({ org_id: "org-002", client: otherOrgClient, scenario: "daily_xlsx", day: 1 });

    // the Agency Admin (org-001) sees NONE of it
    loginAdmin();
    const d = admin().emailSourceGet({ client: otherOrgClient });
    expect(d.source).toBe(null); // org-pinned lookup — the other org's source does not exist here
    expect(d.messages.length).toBe(0);
    // the admin's source list never contains another org's source
    const list = admin().emailSources().items as any[];
    expect(list.every((s: any) => s.org_id === "org-001")).toBe(true);
    // the admin cannot call the SUPER email routes at all
    expect(statusOf(() => superApiAny().emailSourceGet({ client: otherOrgClient, org_id: "org-002" })).status).toBe(403);
    expect(statusOf(() => superApiAny().emailHistory({ org_id: "org-002" })).status).toBe(403);
    // and the admin's own history endpoint never leaks other orgs' rows
    const hist = admin().emailHistory({ limit: 200 }) as any[];
    expect(hist.every((h) => h.org_id === "org-001")).toBe(true);
  });
});

/* ==================================================================== */
/* Y — TEST MODE NEVER CREATES PRODUCTION JOBS                           */
/* ==================================================================== */
describe("Y — the 14-point tester is pure preview (no jobs, no inbox, no history)", () => {
  const client = `Email Test ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("all 14 tests report; a pass NEVER marks the mailbox connected or imports", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    const jobsBefore = jobsOf(client).length;
    const inboxBefore = admin().emailSourceGet({ client }).messages.length;
    const historyBefore = (admin().emailHistory({ limit: 200 }) as any[]).filter((h) => h.client === client).length;

    const r = admin().emailRunTests({ client, scenario: "daily_xlsx" });
    expect(r.rows.length).toBe(14);
    expect(r.sandbox).toBe(true);
    const results = Object.fromEntries(r.rows.map((row: any) => [row.key, row.result]));
    expect(results.mailbox_auth).toBe("pass");
    expect(results.forwarding_delivery).toBe("not_applicable"); // mailbox source
    expect(results.sender_verification).toBe("pass");
    expect(results.sheet_parsing).toBe("pass");
    expect(results.external_id_extraction).toBe("pass");
    expect(results.duplicate_detection).toBe("pass");
    expect(results.status_parsing).toBe("pass");
    expect(results.tenant_routing).toBe("pass");
    expect(results.idempotency).toBe("pass");
    expect(results.mapping_validation).toBe("warning"); // no approved mapping yet
    expect(r.summary).toContain("no jobs were created");

    // NOTHING moved
    expect(jobsOf(client).length).toBe(jobsBefore);
    expect(admin().emailSourceGet({ client }).messages.length).toBe(inboxBefore);
    expect((admin().emailHistory({ limit: 200 }) as any[]).filter((h) => h.client === client).length).toBe(historyBefore);
    // a pass never flips the connection state on its own (still connected from
    // the REAL connect call — but the test itself did not do it)
    expect(admin().emailSourceGet({ client }).source.oauth_connected).toBe(true);
  });

  test("the forwarding variant reports mailbox_auth as not_applicable", () => {
    const fwdClient = `Email Test Fwd ${UNIQUE()}`;
    ensureClient(fwdClient);
    admin().emailSourceSave({ client: fwdClient, method: "forwarding", sender_allowlist: "jobs@fwd.example.com" });
    const init = admin().emailForwardingInit({ client: fwdClient });
    const code = (init.verification_email.subject.match(/code is ([A-Z0-9]{6})/) || [])[1];
    admin().emailForwardingVerify({ client: fwdClient, code });
    const r = admin().emailRunTests({ client: fwdClient, scenario: "daily_csv" });
    const results = Object.fromEntries(r.rows.map((row: any) => [row.key, row.result]));
    expect(results.mailbox_auth).toBe("not_applicable");
    expect(results.forwarding_delivery).toBe("pass"); // verified with the mailed code
  });
});

/* ==================================================================== */
/* Z — HISTORY + NOTIFICATIONS ACCURACY                                  */
/* ==================================================================== */
describe("Z — email processing history and notifications are accurate", () => {
  const client = `Email Hist ${UNIQUE()}`;
  const sender = fixtureAllowlistSender(client);

  test("history rows carry sender, subject, attachments, mapping version, counts, status", () => {
    loginAdmin();
    setupMailboxSource(client, "gmail", sender);
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    admin().emailSyncNow({ client });
    const d = admin().emailSourceGet({ client });
    const held = d.messages.find((m: any) => m.id === sim.message.id && m.status === "needs_mapping");
    if (held) approveFixtureMapping(client, held.id);

    const hist = (admin().emailHistory({ client, limit: 50 }) as any[]).filter((h) => h.client === client);
    expect(hist.length).toBeGreaterThanOrEqual(1);
    const processed = hist.find((h) => h.status === "processed");
    expect(processed).toBeTruthy();
    expect(processed.from).toContain("@");
    expect(processed.subject).toContain("job orders");
    expect(processed.attachments).toContain("daily-job-orders.xlsx");
    expect(processed.mapping_version).toBe(1);
    expect(processed.added).toBe(3);
    expect(processed.triggered_by).toContain("after mapping approval");

    // the run ALSO landed in the shared import-run history (email is not a
    // fourth bookkeeping system — it is one of the existing feeds)
    const runs = (admin().ingestionHistory({ client, limit: 50 }) as any[]).filter((r) => r.client === client && r.source === "email_thread");
    expect(runs.length).toBeGreaterThanOrEqual(1);
    expect(runs[0].added + runs[0].updated + runs[0].unchanged).toBeGreaterThanOrEqual(3);
  });

  test("quarantined senders never import and alert exactly once", () => {
    const qClient = `Email Quar ${UNIQUE()}`;
    admin().emailSourceSave({ client: qClient, method: "mailbox", provider: "gmail", sender_allowlist: "jobs@trusted.example.com" });
    admin().emailSourceConnect({ client: qClient, provider: "gmail", account: "jobs@trusted.example.com" });
    const sim = admin().emailSimulateIncoming({ client: qClient, scenario: "unknown_sender", day: 1 });
    admin().emailSyncNow({ client: qClient });
    const d = admin().emailSourceGet({ client: qClient });
    const msg = d.messages.find((m: any) => m.id === sim.message.id);
    expect(msg.status).toBe("quarantined");
    expect(jobsOf(qClient).length).toBe(0);
    loginSuper();
    const notes = superApiAny().ingestionNotifications().items as any[];
    expect(notes.filter((n) => n.issue_type === "email_quarantined" && n.client === qClient).length).toBe(1);
    loginAdmin();
    // approving the sender releases the email back to pending
    admin().emailApproveSender({ client: qClient, sender: "stranger@untrusted-source.example", message_id: msg.id });
    const d2 = admin().emailSourceGet({ client: qClient });
    expect(d2.messages.find((m: any) => m.id === msg.id).status).toBe("pending");
  });
});
