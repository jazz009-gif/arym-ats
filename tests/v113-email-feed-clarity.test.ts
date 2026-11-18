/**
 * v113 — MULTI-DOMAIN EMAIL FEEDS + JOB FEED EVENT CLARITY — ACCEPTANCE TESTS
 *
 * The owner's asks (Hinglish): "domain do ya teen bhi add kr saku na … ek hi
 * q? — aya ka kabhi lotusone se aya h aur kabhi aya se toh do domain
 * chahaiye, ya comma dalkr add kr kar sakte h" and "job feed pr jata hu toh
 * mtlb kya hua ki email me koi attachment ayi h wesa kuch bolna chahiye".
 *
 *   1  parseAllowlist accepts commas / semicolons / newlines (2-3+ domains)
 *   2  ONE schedule call saves THREE domains at once and activates
 *   3  @domain rules: a sender from the SECOND approved domain matches; an
 *      unapproved domain does not
 *   4  end-to-end: two approved domains → email from the fixture domain is
 *      processed (never quarantined) → approval → jobs; approving an exact
 *      sender APPENDS without losing the existing domains
 *   5  the domain-conflict warning still fires when the new list has
 *      MULTIPLE entries and one is shared with another client
 *   6  the Job Feed payload carries every field the UI event-log narration
 *      reads: from, received_at, transport, subject, attachment name + kind
 *   7  sandbox label intact: the source payload is still marked sandbox
 *
 * Run: bun test tests/v113-email-feed-clarity.test.ts
 */

import { describe, test, expect, beforeAll } from "bun:test";
import { fixtureAllowlistSender, parseAllowlist, senderMatches } from "../src/lib/email-integration";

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

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const admin = () => (mockApi as any).admin;
const UNIQUE = () => `V${Math.floor(Math.random() * 1e9)}`;
const ORG = "org-001";

function ensureClient(name: string) {
  mockApi.auth.login("superadmin@example.com", "x");
  const exists = ((mockApi as any).superAdmin.clients() as any[]).some(
    (r) => r.org_id === ORG && (r.display_name || r.client).toLowerCase() === name.toLowerCase(),
  );
  if (!exists) (mockApi as any).superAdmin.clientCreateSuper({ org_id: ORG, name });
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

function connectGmail(client: string, provider: "gmail" | "m365" = "gmail") {
  ensureClient(client);
  admin().emailSourceSave({ client, method: "mailbox", provider });
  admin().emailSourceConnect({ client, provider });
}

/* ==================================================================== */
/* 1 — THE DRAFT STRING PARSES INTO AS MANY DOMAINS AS YOU TYPE          */
/* ==================================================================== */
describe("P1 — the domains draft accepts 2, 3+ domains (comma separated)", () => {
  test("1 — commas, semicolons and newlines all split; whitespace is trimmed", () => {
    expect(parseAllowlist("@lotusone.com, @aya.com")).toEqual(["@lotusone.com", "@aya.com"]);
    expect(parseAllowlist("@lotusone.com; @aya.com; @ayahealth.com")).toHaveLength(3);
    expect(parseAllowlist("@lotusone.com\n@aya.com\n@third.com")).toHaveLength(3);
    expect(parseAllowlist("  @lotusone.com ,  , @aya.com  ")).toEqual(["@lotusone.com", "@aya.com"]);
    expect(parseAllowlist("")).toEqual([]);
  });
});

/* ==================================================================== */
/* 2 + 3 — MULTI-DOMAIN ALLOWLIST ON THE REAL ENDPOINT                    */
/* ==================================================================== */
describe("P2 — one schedule call, MANY domains live", () => {
  test("2 — THREE domains in ONE call are all stored and monitoring activates", () => {
    const client = `Multi Dom ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client);
    const r = admin().emailSourceSchedule({
      client,
      sender_allowlist: "@lotusone.example.com, @aya.example.com, @ayahealth.example.com",
      paused: false,
    });
    expect(r.source.sender_allowlist).toHaveLength(3);
    expect(r.source.sender_allowlist).toContain("@lotusone.example.com");
    expect(r.source.sender_allowlist).toContain("@aya.example.com");
    expect(r.source.sender_allowlist).toContain("@ayahealth.example.com");
    expect(r.source.enabled).toBe(true);
    // the admin tile's feeds payload reflects the SAME multi-domain list
    const row = (admin().clients() as any[]).find((c) => (c.display_name || c.client) === client);
    expect(row.feeds.email_automation.senders).toHaveLength(3);
  });

  test("3 — a sender on the SECOND approved domain matches; a stranger does not", () => {
    expect(senderMatches(["@lotusone.com", "@aya.com"], "jobs@aya.com")).toBe(true);
    expect(senderMatches(["@lotusone.com", "@aya.com"], "recruiter@lotusone.com")).toBe(true);
    expect(senderMatches(["@lotusone.com", "@aya.com"], "stranger@other.org")).toBe(false);
    // exact addresses still work alongside @domain rules
    expect(senderMatches(["@lotusone.com", "jobs@exact.com"], "jobs@exact.com")).toBe(true);
  });
});

/* ==================================================================== */
/* 4 — END-TO-END: MULTI-DOMAIN CLIENT NEVER LOSES AN EMAIL               */
/* ==================================================================== */
describe("P3 — end-to-end with two approved domains", () => {
  const client = `Aya Two ${UNIQUE()}`;

  test("4 — email from an approved domain processes; approving a sender appends", () => {
    loginAdmin();
    connectGmail(client);
    const domain = fixtureDomainOf(client);
    // the owner's exact case: lotusone AND aya both approved
    const r = admin().emailSourceSchedule({ client, sender_allowlist: `${domain}, @lotusone.example.com`, paused: false });
    expect(r.source.sender_allowlist).toHaveLength(2);
    const before = jobsOf(client).length;
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    // the email came from the approved fixture domain — processed, NOT held
    expect(sim.message.status).toBe("needs_mapping"); // first format = one approval
    const approved = admin().emailApproveMapping({ message_id: sim.message.id, mapping: { ...FIXTURE_MAPPING } });
    expect(approved.processed).toBe(true);
    expect(jobsOf(client).length).toBe(before + 3);
    // mapping approval REMEMBERS the delivery's exact sender (v110 convenience,
    // by design) — the two @domain rules survive next to it
    const afterMap = admin().emailSourceGet({ client }).source.sender_allowlist as string[];
    expect(afterMap).toContain(domain);
    expect(afterMap).toContain("@lotusone.example.com");
    expect(afterMap.length).toBeGreaterThanOrEqual(3);
    // approving an exact sender APPENDS — nothing already approved is lost
    const rel = admin().emailApproveSender({ client, sender: "vms@exact.example.com" });
    expect(rel.source.sender_allowlist).toContain("vms@exact.example.com");
    expect(rel.source.sender_allowlist).toContain(domain);
    expect(rel.source.sender_allowlist).toContain("@lotusone.example.com");
  });
});

/* ==================================================================== */
/* 5 — CONFLICT GUARD WITH A MULTI-ENTRY LIST                             */
/* ==================================================================== */
describe("P4 — domain conflicts still surface with multiple entries", () => {
  test("5 — the shared domain inside a 2-domain list is flagged, the own one is not", () => {
    const c1 = `Multi A ${UNIQUE()}`;
    const c2 = `Multi B ${UNIQUE()}`;
    loginAdmin();
    connectGmail(c1);
    admin().emailSourceSchedule({ client: c1, sender_allowlist: "@shared-multi.example.com" });
    connectGmail(c2);
    const r2 = admin().emailSourceSchedule({ client: c2, sender_allowlist: "@c2-own.example.com, @shared-multi.example.com" });
    expect(r2.domain_conflicts).toBeTruthy();
    expect(r2.domain_conflicts.length).toBe(1);
    expect(r2.domain_conflicts[0].client.toLowerCase()).toBe(c1.toLowerCase());
    expect(r2.domain_conflicts[0].entries).toEqual(["@shared-multi.example.com"]);
    expect(r2.warning).toContain("confirm");
  });
});

/* ==================================================================== */
/* 6 + 7 — THE JOB FEED PAYLOAD CARRIES THE EVENT-LINE FIELDS             */
/* ==================================================================== */
describe("P5 — the feed payload carries what the event-log narration reads", () => {
  test("6 — from · received_at · transport · subject · attachment name + kind", () => {
    const client = `Narrate ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client);
    admin().emailSourceSchedule({ client, sender_allowlist: fixtureDomainOf(client), paused: false });
    const sim = admin().emailSimulateIncoming({ client, scenario: "daily_xlsx", day: 1 });
    const m = sim.message;
    // the row narration: "Email received from <from> · <received_at>"
    expect(typeof m.from).toBe("string");
    expect(m.from.length).toBeGreaterThan(0);
    expect(new Date(m.received_at).toString()).not.toBe("Invalid Date");
    // the forwarded marker only for forwarded transports
    expect(["forwarded", "polled", "push", "sample"]).toContain(m.transport);
    expect(typeof m.subject).toBe("string");
    // the attachment line: "Attachment: <name> (<kind>)"
    expect(m.attachments[0].name).toBe("daily-job-orders.xlsx");
    expect(m.attachments[0].kind).toBe("xlsx");
  });

  test("7 — the sandbox label is intact on the source payload", () => {
    const client = `Sandbox ${UNIQUE()}`;
    loginAdmin();
    connectGmail(client);
    const r = admin().emailSourceSchedule({ client, sender_allowlist: fixtureDomainOf(client), paused: false });
    expect(r.sandbox).toBe(true);
    expect(r.source.status).toBe("connected");
  });
});
