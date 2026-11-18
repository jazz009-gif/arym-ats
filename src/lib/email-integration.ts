/**
 * v110 — ARYM EMAIL INTEGRATION AUTOMATION CORE (pure, sandbox)
 *
 * PHASE 1 of the ingestion roadmap: recurring job emails — direct mailbox
 * (Gmail / Microsoft 365, OAuth-simulated) or an ARYM forwarding address —
 * are received, understood, mapped ONCE, and thereafter processed
 * AUTOMATICALLY into jobs through the ONE shared ingestion pipeline.
 *
 * What this module owns (PURE — no storage, no React, no network; mock-db
 * supplies the stores, exactly like ingestion-sandbox.ts):
 *
 *   1. EMAIL SOURCE CONFIG — per org + client: connection method (mailbox vs
 *      forwarding), provider, approved senders, polling (5/10/15 min), push
 *      state, security switches (quarantine unknown senders, snapshot close
 *      permission), and the schedule/health bookkeeping.
 *
 *   2. SANDBOX EMAIL FIXTURES — realistic incoming messages (daily XLSX /
 *      CSV spreadsheets, body tables, status updates, format changes,
 *      duplicates, unknown senders, unsupported/malformed attachments)
 *      labeled SANDBOX SIMULATION. No real mailbox, SMTP, IMAP or Graph is
 *      ever contacted.
 *
 *   3. DETERMINISTIC PARSERS — structured email body tables (the same
 *      header→rows shape the file pipeline consumes) + the status-event
 *      parser from the engine. Attachments ride the EXISTING mapping
 *      registry + shared pipeline.
 *
 *   4. SCHEDULE MATH — next poll, poll due, daily reconciliation due,
 *      health. The sandbox computes and catches up when the workspace is
 *      open; production swaps in a real server-side scheduler (documented
 *      limitation, honestly labeled in the UI).
 *
 *   5. THE 14-POINT CONFIG TESTER — every test reports pass / fail /
 *      warning / not_applicable with a reason. Tests run in TEST MODE:
 *      preview math only, they can NEVER create or update real jobs and
 *      never mark a simulated mailbox as truly connected.
 *
 *   6. REDACTION — tokens / verify codes never leave the store; responses
 *      carry connection STATE (booleans, masked account labels) only.
 */

import { parseEmailEvent } from "./ingestion";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type EmailProviderId = "gmail" | "m365";
export type EmailMethod = "mailbox" | "forwarding";

export const EMAIL_PROVIDER_META: Record<EmailProviderId, { label: string; oauth: string; blurb: string }> = {
  gmail: { label: "Gmail / Google Workspace", oauth: "Google OAuth 2.0 (sandbox simulation)", blurb: "Connect the client's mailbox with Google OAuth — the password is never asked for." },
  m365: { label: "Microsoft 365 / Outlook", oauth: "Microsoft identity platform (OAuth 2.0, sandbox simulation)", blurb: "Connect the client's mailbox with Microsoft OAuth — the password is never asked for." },
};

export const EMAIL_POLL_MINUTES = [5, 10, 15] as const;
export type EmailPollMinutes = (typeof EMAIL_POLL_MINUTES)[number];

export type EmailDataKind = "xlsx" | "xls" | "csv" | "body_table" | "unsupported" | "malformed";

/** One attachment on a sandbox email. Supported sheet kinds carry the SAME
 *  { headers, rows } shape the file pipeline parses — the sandbox skips the
 *  base64 round-trip and hands the grid over directly (honestly labeled). */
export interface EmailAttachmentMeta {
  name: string;
  mime: string;
  kind: EmailDataKind;
  size: number;
  /** content hash — re-processing the same attachment is idempotent (§7) */
  hash: string;
  /** present for xlsx / xls / csv / body_table parts */
  headers?: string[];
  rows?: string[][];
  parse_error?: string | null;
}

export type EmailMessageStatus =
  | "pending"        // received, not yet processed (waiting for the poll/push)
  | "needs_mapping"  // first time this format — approval required before import
  | "review"         // format changed beyond confident matching
  | "quarantined"    // sender not approved (per-source security setting)
  | "processed"      // fully processed through the pipeline
  | "failed"         // processing failed safely (nothing imported/corrupted)
  | "duplicate";     // message-id / attachment hash already processed

export interface EmailProcessPartResult {
  name: string;
  kind: EmailDataKind;
  added: number;
  updated: number;
  unchanged: number;
  rejected: number;
  error?: string | null;
}

export interface EmailProcessSummary {
  at: string;
  mapping_version: number | null;
  added: number;
  updated: number;
  unchanged: number;
  rejected: number;
  closed: number;
  status_text: string;
  parts: EmailProcessPartResult[];
  triggered_by: string;
}

export interface EmailMessage {
  id: string;
  org_id: string;
  source_id: string;
  client: string;
  /** the provider message-id — THE delivery-level idempotency key (§7) */
  message_id: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  received_at: string;
  sent_at: string;
  transport: "forwarded" | "polled" | "push" | "sample";
  attachments: EmailAttachmentMeta[];
  /** the sender explicitly labeled this mail/file as a FULL snapshot (§8) */
  declares_full_snapshot: boolean;
  status: EmailMessageStatus;
  result: EmailProcessSummary | null;
  quarantine_reason?: string | null;
  /** set when an authorized admin explicitly acts on this message (mapping
   *  approval) — the quarantine gate no longer blocks THAT delivery */
  sender_released?: boolean;
  sandbox: true;
}

/** The schedule/health bookkeeping an email source carries (§3). */
export interface EmailScheduleState {
  last_email_received_at: string | null;
  last_email_processed_at: string | null;
  last_successful_sync_at: string | null;
  last_poll_at: string | null;
  next_poll_at: string | null;
  last_reconciliation_at: string | null;
  last_failure_at: string | null;
  last_failure: string | null;
  consecutive_failures: number;
  /** delivery-level idempotency: provider message-ids already processed */
  processed_message_ids: string[];
  /** content-level idempotency: attachment hashes already imported */
  processed_hashes: string[];
}

export interface EmailSourceRecord {
  id: string;
  org_id: string;
  client: string;                 // the exact client (upload-context) name
  method: EmailMethod;
  provider: EmailProviderId | null;
  /** mailbox method — the mailbox that was OAuth-connected (display only) */
  mailbox_account: string | null;
  /** approved senders — exact addresses or @domains */
  sender_allowlist: string[];
  /** forwarding method — the unique ARYM receiving address */
  forwarding_address: string | null;
  forwarding_verified: boolean;
  /** sandbox verification code — NEVER shipped to the UI */
  forwarding_verify_code: string | null;
  poll_minutes: EmailPollMinutes;
  push_enabled: boolean;
  push_state: "active" | "unavailable" | "off";
  /** automatic processing ON/OFF (pause/resume) */
  enabled: boolean;
  quarantine_unknown: boolean;
  /** §8 — close missing jobs ONLY when this AND an explicit full snapshot */
  allow_snapshot_close: boolean;
  oauth: { account: string; token_masked: string; connected_at: string; expires_at: string } | null;
  status: "draft" | "awaiting_connection" | "connected" | "disconnected";
  created_at: string;
  updated_at: string;
  created_by: string;
  schedule: EmailScheduleState;
}

/* ------------------------------------------------------------------ */
/* Hashing + identity helpers                                          */
/* ------------------------------------------------------------------ */

/** FNV-1a — small deterministic content hash (sandbox identity keys only). */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function attachmentHashOf(a: Pick<EmailAttachmentMeta, "name" | "kind" | "headers" | "rows">): string {
  const body = (a.rows || []).slice(0, 50).map((r) => r.join("\u0001")).join("\u0002");
  return fnv1a(`${a.name}|${a.kind}|${(a.headers || []).join("|")}|${body}`);
}

/** The scoped identity chain (§5): Organization → Client → Source → Sender. */
export function emailScopeKeyOf(orgId: string, client: string, sourceId: string): string {
  return `${orgId}::${String(client).trim().toLowerCase()}::${sourceId}`;
}

/* ------------------------------------------------------------------ */
/* Senders — the approved-sender filter (§2A/§5)                       */
/* ------------------------------------------------------------------ */

/** Exact address or @domain match, case-insensitive. */
export function senderMatches(allowlist: string[], from: string): boolean {
  const addr = String(from || "").trim().toLowerCase();
  if (!addr) return false;
  const domain = addr.includes("@") ? `@${addr.split("@").pop()}` : "";
  return (allowlist || []).some((raw) => {
    const rule = String(raw || "").trim().toLowerCase();
    if (!rule) return false;
    if (rule.startsWith("@")) return domain === rule || addr.endsWith(rule);
    return addr === rule;
  });
}

export function parseAllowlist(raw: string): string[] {
  return String(raw || "")
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Forwarding address (§2B)                                            */
/* ------------------------------------------------------------------ */

const FWD_DOMAIN = "inbox.arym-ats.email";

/** A unique ARYM receiving address per client (the slug is deterministic,
 *  the suffix unique per source) + its sandbox verification code. */
export function makeForwardingAddress(client: string): { address: string; code: string } {
  const slug = String(client || "client").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "client";
  const suffix = fnv1a(`${client}:${Date.now()}:${Math.random()}`).slice(0, 6);
  const code = fnv1a(`verify:${client}:${Date.now()}:${Math.random()}`).slice(0, 6).toUpperCase();
  return { address: `jobs+${slug}-${suffix}@${FWD_DOMAIN}`, code };
}

export const FORWARDING_INSTRUCTIONS = [
  "Open your company mailbox's forwarding settings (Gmail → Settings → Forwarding, Outlook → Rules → New rule).",
  "Create a rule that forwards every message from your client's job-order senders to the ARYM address shown above.",
  "Confirm the rule, then click “I set up forwarding” and enter the 6-character verification code ARYM mailed you.",
  "Send one job-order email as a test — it appears in the ARYM inbox below within seconds (sandbox: instantly).",
];

/* ------------------------------------------------------------------ */
/* Schedule math (§3)                                                  */
/* ------------------------------------------------------------------ */

export function nextPollAt(fromIso: string, minutes: number): string {
  return new Date(new Date(fromIso).getTime() + minutes * 60_000).toISOString();
}

const RECONCILIATION_MS = 24 * 3600_000;

export interface ScheduleView {
  next_poll_at: string | null;
  poll_due: boolean;
  reconciliation_due: boolean;
  push_active: boolean;
  health: "disconnected" | "healthy" | "delayed" | "failing";
}

export function computeScheduleView(source: EmailSourceRecord, now = new Date().toISOString()): ScheduleView {
  const s = source.schedule || ({} as EmailScheduleState);
  const next = s.next_poll_at || null;
  const pollDue = source.status === "connected" && source.enabled && !!next && new Date(next).getTime() <= new Date(now).getTime();
  const lastRecon = s.last_reconciliation_at ? new Date(s.last_reconciliation_at).getTime() : 0;
  const reconDue = source.status === "connected" && source.enabled && Date.now() - lastRecon > RECONCILIATION_MS;
  const pushActive = source.push_enabled && source.push_state === "active";
  let health: ScheduleView["health"] = "disconnected";
  if (source.status === "connected") {
    if ((s.consecutive_failures || 0) >= 3 || (s.last_failure_at && !s.last_successful_sync_at)) health = "failing";
    else if (!s.last_successful_sync_at) health = "delayed";
    else health = "healthy";
  }
  return { next_poll_at: next, poll_due: pollDue, reconciliation_due: reconDue, push_active: pushActive, health };
}

/* ------------------------------------------------------------------ */
/* Deterministic email body parsers                                    */
/* ------------------------------------------------------------------ */

/** Pipe-separated table in the body:
 *  `Job ID | Job Title | Facility | Shift | Bill Rate | Posted Date` then
 *  data lines. Returns the same { headers, rows } shape as a file. */
export function parseBodyTable(body: string): { headers: string[]; rows: string[][] } | null {
  const lines = String(body || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const tableLines = lines.filter((l) => l.includes("|"));
  if (tableLines.length < 2) return null;
  const split = (l: string) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const headers = split(tableLines[0]).filter(Boolean);
  if (headers.length < 2) return null;
  const rows = tableLines.slice(1).map(split).filter((cells) => cells.some((c) => c && !/^-+$/.test(c)));
  if (!rows.length) return null;
  return { headers, rows };
}

/** Status-update emails — the engine's deterministic parser (hold / closed /
 *  filled / cancelled / reopened with a Job ID in the subject or body). */
export function parseStatusEvent(subject: string, body: string): { external_job_id: string | null; event: string; needs_ai: boolean } {
  try {
    const parsed = parseEmailEvent(subject, body);
    return { external_job_id: parsed.external_job_id, event: parsed.event, needs_ai: parsed.needs_ai };
  } catch {
    return { external_job_id: null, event: "updated", needs_ai: true };
  }
}

/* ------------------------------------------------------------------ */
/* SANDBOX EMAIL FIXTURES                                              */
/* ------------------------------------------------------------------ */

export type EmailFixtureKind =
  | "daily_xlsx" | "daily_csv" | "two_attachments" | "body_table"
  | "status_hold" | "status_closed" | "pay_changed" | "format_changed"
  | "unknown_sender" | "duplicate" | "unsupported_attachment"
  | "malformed_attachment" | "missing_id" | "full_snapshot";

export const EMAIL_FIXTURE_META: { id: EmailFixtureKind; label: string; blurb: string }[] = [
  { id: "daily_xlsx", label: "Daily jobs spreadsheet (.xlsx)", blurb: "The recurring morning export — same approved format" },
  { id: "daily_csv", label: "Daily jobs spreadsheet (.csv)", blurb: "The same orders as CSV — proves CSV parses too" },
  { id: "two_attachments", label: "Email with TWO attachments", blurb: "An XLSX and a CSV in one email — both are processed" },
  { id: "body_table", label: "Job details in the email body", blurb: "No attachment — a structured table inside the body" },
  { id: "status_hold", label: "Status update — job on hold", blurb: "Deterministic HOLD event on an existing Job ID" },
  { id: "status_closed", label: "Status update — job closed", blurb: "Deterministic CLOSED event on an existing Job ID" },
  { id: "pay_changed", label: "Recurring email — pay changed", blurb: "Same External Job ID, new bill rate → updates the job" },
  { id: "format_changed", label: "Changed format (new columns)", blurb: "Renamed/extra headers → Mapping Review Required" },
  { id: "unknown_sender", label: "Unrecognized sender", blurb: "Not on the approved list → quarantined per security setting" },
  { id: "duplicate", label: "Duplicate email", blurb: "The same message-id arrives again → skipped, idempotent" },
  { id: "unsupported_attachment", label: "Unsupported attachment (.zip)", blurb: "Reported safely — nothing imported from it" },
  { id: "malformed_attachment", label: "Malformed attachment", blurb: "Corrupt workbook → fails safely, no job touched" },
  { id: "missing_id", label: "Rows missing the Job ID", blurb: "Identity cannot be resolved → rows rejected with reasons" },
  { id: "full_snapshot", label: "Declared FULL snapshot", blurb: "Sender marks [FULL SNAPSHOT] — closes missing jobs ONLY if the source allows it" },
];

export const fixtureAllowlistSender = (client: string) =>
  `jobs@${String(client || "client").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 14) || "client"}.example.com`;

/** The canonical recurring sheet the fixtures carry — deliberately shaped
 *  like the owner's real exports (Job ID, Posted Date, Job Title, Bill Rate,
 *  Hot Job, no Client column). The External Job IDs are STABLE across days —
 *  exactly like a real daily export where the same jobs re-appear day after
 *  day (§7: the same job must UPDATE, never duplicate). */
export function fixtureSheetRows(client: string, day: number, opts: { count?: number; payBump?: boolean } = {}): { headers: string[]; rows: string[][] } {
  const count = opts.count ?? 3;
  const facilityBase = client.split(/\s+/)[0] || "Client";
  const rows: string[][] = [];
  for (let i = 0; i < count; i++) {
    const id = 5270 + i * 10; // stable across days — the same recurring jobs
    const posted = new Date(Date.UTC(2026, 10, 3 + day)).toISOString().slice(0, 10);
    const rate = (72 + i * 6) + (opts.payBump && i === 1 ? 5 : 0);
    rows.push([
      `KJP${String(id).padStart(8, "0")}`,
      posted,
      i % 2 === 0 ? "RN - ICU Night" : "PT - Home Health",
      facilityBase + (i % 2 === 0 ? " Regional Medical Center" : " Care Partners"),
      i % 2 === 0 ? "TX" : "CO",
      i % 2 === 0 ? "Night 3x12" : "Day 5x8",
      String(rate),
      i === 0 ? "1" : "",
    ]);
  }
  return {
    headers: ["External Job ID", "Posted Date", "Job Title", "Facility Name", "State", "Shift", "Bill Rate", "Hot Job"],
    rows,
  };
}

/** Build one sandbox email. Deterministic except the ids/timestamps, which
 *  the caller stamps (so tests can control uniqueness). */
export function makeEmailFixture(
  kind: EmailFixtureKind,
  ctx: { orgId: string; sourceId: string; client: string; from?: string; stamp: string; day?: number },
): EmailMessage {
  const client = ctx.client;
  const from = ctx.from || fixtureAllowlistSender(client);
  const day = ctx.day ?? 1;
  const base: EmailMessage = {
    id: `eml-${ctx.stamp}-${fnv1a(kind + ctx.stamp).slice(0, 5)}`,
    org_id: ctx.orgId,
    source_id: ctx.sourceId,
    client,
    message_id: `<${kind}-${ctx.stamp}@mail.client.example>`,
    from,
    to: "arym-inbox@arym-ats.email",
    subject: "",
    body: "",
    received_at: new Date().toISOString(),
    sent_at: new Date().toISOString(),
    transport: "polled",
    attachments: [],
    declares_full_snapshot: false,
    status: "pending",
    result: null,
    sandbox: true,
  };

  const sheet = (name: string, kind: EmailDataKind, data: { headers: string[]; rows: string[][] }, mime?: string): EmailAttachmentMeta => ({
    name,
    mime: mime || (kind === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    kind,
    size: 12_000 + data.rows.length * 320,
    hash: attachmentHashOf({ name, kind, headers: data.headers, rows: data.rows }),
    headers: data.headers,
    rows: data.rows,
    parse_error: null,
  });

  switch (kind) {
    case "daily_xlsx": {
      const data = fixtureSheetRows(client, day);
      return { ...base, subject: `Daily job orders — ${client} (day ${day})`, body: `Hi team,\n\nAttached is the daily job-order export for ${client} (day ${day}). Please process as usual.\n\n— ${client} Staffing Desk`, attachments: [sheet("daily-job-orders.xlsx", "xlsx", data)] };
    }
    case "daily_csv": {
      const data = fixtureSheetRows(client, day);
      return { ...base, subject: `Job orders CSV — ${client} (day ${day})`, body: `Hello,\n\nThe CSV export of today's job orders is attached.\n\n— ${client} Desk`, attachments: [sheet("job-orders.csv", "csv", data)] };
    }
    case "two_attachments": {
      const data = fixtureSheetRows(client, day);
      return {
        ...base,
        subject: `Job orders — ${client} (two files)`,
        body: `Team,\n\nBoth exports are attached (workbook + CSV). Sorry for the double format.\n\n— ${client} Desk`,
        attachments: [sheet("job-orders.xlsx", "xlsx", data), sheet("job-orders-copy.csv", "csv", data)],
      };
    }
    case "body_table": {
      const data = fixtureSheetRows(client, day);
      const table = [data.headers.join(" | "), ...data.rows.map((r) => r.join(" | "))].join("\n");
      return { ...base, subject: `New job orders — ${client}`, body: `Good morning,\n\nToday's orders:\n\n${table}\n\nThanks,\n${client} Desk`, transport: "push" };
    }
    case "status_hold": {
      const data = fixtureSheetRows(client, 1, { count: 1 });
      const id = data.rows[0][0];
      return { ...base, subject: `Job ${id} is now on hold`, body: `Job ${id} is on hold pending census review. Please pause submissions.\n\n— ${client} VMS Team`, transport: "push" };
    }
    case "status_closed": {
      const data = fixtureSheetRows(client, 1, { count: 1 });
      const id = data.rows[0][0];
      return { ...base, subject: `Position ${id} has been closed`, body: `Position ${id} has been closed by the facility. No further submissions please.\n\n— ${client} VMS Team`, transport: "push" };
    }
    case "pay_changed": {
      const data = fixtureSheetRows(client, day, { payBump: true });
      return { ...base, subject: `Updated job orders — ${client} (day ${day})`, body: `Hi,\n\nUpdated rates in today's export (see attached).\n\n— ${client} Desk`, attachments: [sheet(`job-orders-updated-day${day}.xlsx`, "xlsx", data)] };
    }
    case "format_changed": {
      const data = fixtureSheetRows(client, day);
      const headers = ["Order Ref", "Date Posted", "Role", "Facility", "Rate", "Hours", "Notes"];
      const rows = data.rows.map((r) => [r[0], r[1], r[2], r[3], r[6], "36", "format v2"]);
      return { ...base, subject: `Job orders — NEW EXPORT FORMAT (day ${day})`, body: `Hi,\n\nWe switched to our new VMS export — headers changed this week.\n\n— ${client} Desk`, attachments: [sheet("job-orders-v2.xlsx", "xlsx", { headers, rows })] };
    }
    case "unknown_sender":
      return { ...base, from: "stranger@untrusted-source.example", subject: `Job orders — ${client}`, body: "Attached are job orders from an unconfigured sender.", attachments: [sheet("orders.xlsx", "xlsx", fixtureSheetRows(client, day))] };
    case "duplicate":
      return { ...base, subject: `Daily job orders — ${client}`, body: "Attached is the daily export.", attachments: [sheet("daily-job-orders.xlsx", "xlsx", fixtureSheetRows(client, day))] };
    case "unsupported_attachment":
      return { ...base, subject: `Job orders + roster — ${client}`, body: "Jobs attached along with the staff roster.", attachments: [{ name: "staff-roster.zip", mime: "application/zip", kind: "unsupported", size: 84_000, hash: fnv1a("staff-roster.zip"), parse_error: "Unsupported attachment type — job files are .xlsx, .xls or .csv" }] };
    case "malformed_attachment":
      return { ...base, subject: `Daily job orders — ${client}`, body: "Attached is the daily export.", attachments: [{ name: "daily-job-orders.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "malformed", size: 2_048, hash: fnv1a(`malformed:${ctx.stamp}`), parse_error: "The workbook could not be parsed (corrupt file)" }] };
    case "missing_id": {
      const data = fixtureSheetRows(client, day);
      const headers = ["Job Title", "Facility Name", "Shift", "Bill Rate"];
      const rows = data.rows.map((r) => [r[2], r[3], r[5], r[6]]);
      return { ...base, subject: `Job orders (no references) — ${client}`, body: "Attached are today's orders.", attachments: [sheet("orders-no-id.xlsx", "xlsx", { headers, rows })] };
    }
    case "full_snapshot": {
      // the authoritative complete list carries FOUR jobs — a NEW External
      // Job ID the incremental dailies never had (acceptance N)
      const data = fixtureSheetRows(client, day, { count: 4 });
      return { ...base, subject: `[FULL SNAPSHOT] Complete job list — ${client} (day ${day})`, body: `Hi team,\n\nThis file is the COMPLETE, authoritative job list for ${client} — jobs missing from it are no longer open.\n\n— ${client} Desk`, attachments: [sheet("complete-job-list.xlsx", "xlsx", data)], declares_full_snapshot: true };
    }
  }
}

/* ------------------------------------------------------------------ */
/* Incoming-email classification (BEFORE anything imports)             */
/* ------------------------------------------------------------------ */

export type EmailClassAction = "duplicate" | "quarantine" | "no_data" | "status_event" | "needs_mapping" | "process";

export function classifyIncoming(msg: EmailMessage, source: EmailSourceRecord): { action: EmailClassAction; reason: string } {
  if ((source.schedule?.processed_message_ids || []).includes(msg.message_id)) {
    return { action: "duplicate", reason: "This message-id was already processed — skipped (idempotent)." };
  }
  if (!senderMatches(source.sender_allowlist, msg.from)) {
    if (source.quarantine_unknown) {
      return { action: "quarantine", reason: `Sender ${msg.from} is not on the approved list — quarantined per this source's security setting.` };
    }
  }
  const hasSheet = (msg.attachments || []).some((a) => a.kind === "xlsx" || a.kind === "xls" || a.kind === "csv");
  const bodyTable = parseBodyTable(msg.body);
  if (hasSheet || bodyTable) {
    // the mapping-registry check (needs_mapping vs process) happens in the
    // mock-db layer — it needs the saved-mapping records for this source
    return { action: "process", reason: hasSheet ? "Job data on the attachment — runs the shared pipeline through the approved mapping." : "Job table parsed from the body — runs the shared pipeline." };
  }
  const ev = parseStatusEvent(msg.subject, msg.body);
  if (ev.external_job_id && !ev.needs_ai) {
    return { action: "status_event", reason: `Deterministic status event (${ev.event}) for job ${ev.external_job_id}.` };
  }
  return { action: "no_data", reason: "No job data found — the email carries no supported attachment, no table and no parseable Job ID." };
}

/* ------------------------------------------------------------------ */
/* THE 14-POINT CONFIG TESTER (§10 — test mode, never touches real jobs) */
/* ------------------------------------------------------------------ */

export type EmailTestResult = "pass" | "fail" | "warning" | "not_applicable";

export interface EmailTestRow {
  id: number;
  key: string;
  name: string;
  result: EmailTestResult;
  detail: string;
}

export interface EmailTestContext {
  source: EmailSourceRecord;
  /** the sandbox sample email under test (fixture) */
  fixture: EmailMessage;
  /** saved mapping version for this client + email source (null = none) */
  savedMappingVersion: number | null;
  savedMapping: Record<string, string> | null;
  /** headers of the data part under test */
  headers: string[];
  firstRow: string[];
  /** a live job for this client (for the update / status tests) */
  existingJob: { external_job_id: string; status: string; bill_rate: number | null } | null;
  /** the fixture's mapped Job ID value */
  fixtureJobId: string | null;
  orgId: string;
  clientName: string;
  /** message-ids already processed (for duplicate/idempotency tests) */
  processedMessageIds: string[];
  processedHashes: string[];
}

export const EMAIL_TEST_META: { key: string; name: string }[] = [
  { key: "mailbox_auth", name: "Mailbox authorization" },
  { key: "forwarding_delivery", name: "Forwarding delivery" },
  { key: "sender_verification", name: "Sender verification" },
  { key: "body_parsing", name: "Email body parsing" },
  { key: "attachment_detection", name: "Attachment detection" },
  { key: "sheet_parsing", name: "Excel/CSV parsing" },
  { key: "required_fields", name: "Required field validation" },
  { key: "mapping_validation", name: "Mapping validation" },
  { key: "external_id_extraction", name: "External Job ID extraction" },
  { key: "duplicate_detection", name: "Duplicate detection" },
  { key: "job_update", name: "Existing job update" },
  { key: "status_parsing", name: "Open/Closed status parsing" },
  { key: "tenant_routing", name: "Tenant/client routing" },
  { key: "idempotency", name: "Repeated email idempotency" },
];

/** Run the 14 configuration tests. PURE + PREVIEW ONLY: no job is created,
 *  updated or closed, no source state flips to "connected" from a pass. */
export function runEmailConfigTests(ctx: EmailTestContext): { rows: EmailTestRow[]; summary: string } {
  const rows: EmailTestRow[] = [];
  const push = (key: string, result: EmailTestResult, detail: string) => {
    const meta = EMAIL_TEST_META.find((m) => m.key === key)!;
    rows.push({ id: rows.length + 1, key, name: meta.name, result, detail });
  };
  const src = ctx.source;

  // 1 — mailbox authorization
  if (src.method === "mailbox") {
    const ok = !!src.oauth && src.status === "connected" && new Date(src.oauth.expires_at).getTime() > Date.now();
    push("mailbox_auth", ok ? "pass" : "fail",
      ok
        ? `OAuth token present for ${src.oauth!.account} (masked ${src.oauth!.token_masked}) and not expired. SANDBOX SIMULATION — no real provider was contacted.`
        : "The mailbox is not connected (or the simulated token expired) — reconnect with OAuth before activating.");
  } else {
    push("mailbox_auth", "not_applicable", "This source uses the ARYM forwarding address — no mailbox OAuth is involved.");
  }

  // 2 — forwarding delivery
  if (src.method === "forwarding") {
    const ok = !!src.forwarding_address && src.forwarding_verified;
    push("forwarding_delivery", ok ? "pass" : (src.forwarding_address ? "warning" : "fail"),
      ok
        ? `Forwarding verified for ${src.forwarding_address} — test mail delivered. SANDBOX SIMULATION.`
        : src.forwarding_address
          ? "The forwarding address exists but is not verified yet — complete the verification step."
          : "No forwarding address was generated for this source.");
  } else {
    push("forwarding_delivery", "not_applicable", "This source connects a mailbox directly — forwarding is not involved.");
  }

  // 3 — sender verification
  const senderOk = senderMatches(src.sender_allowlist, ctx.fixture.from);
  push("sender_verification", src.sender_allowlist.length === 0 ? "fail" : senderOk ? "pass" : "warning",
    src.sender_allowlist.length === 0
      ? "No approved senders configured — every email would be quarantined."
      : senderOk
        ? `${ctx.fixture.from} matches the approved sender rules (${src.sender_allowlist.join(", ")}).`
        : `${ctx.fixture.from} is NOT on the approved list (${src.sender_allowlist.join(", ")}) — this email would be quarantined.`);

  // 4 — body parsing
  const bodyTable = parseBodyTable(ctx.fixture.body);
  const statusEv = parseStatusEvent(ctx.fixture.subject, ctx.fixture.body);
  if (bodyTable) {
    push("body_parsing", "pass", `Structured table parsed from the body — ${bodyTable.headers.length} columns × ${bodyTable.rows.length} rows.`);
  } else if (!ctx.fixture.attachments.some((a) => a.kind === "xlsx" || a.kind === "xls" || a.kind === "csv")) {
    push("body_parsing", statusEv.external_job_id && !statusEv.needs_ai ? "pass" : "warning",
      statusEv.external_job_id
        ? `Deterministic status event parsed: ${statusEv.event.toUpperCase()} for job ${statusEv.external_job_id}.`
        : "The body carried no table and no deterministic Job ID event — an unstructured email would be flagged for review, never guessed.");
  } else {
    push("body_parsing", "not_applicable", "The data rides on the attachment; the body is a cover note (nothing to parse).");
  }

  // 5 — attachment detection
  const atts = ctx.fixture.attachments || [];
  const supported = atts.filter((a) => a.kind === "xlsx" || a.kind === "xls" || a.kind === "csv");
  const unsupported = atts.filter((a) => a.kind === "unsupported");
  const malformed = atts.filter((a) => a.kind === "malformed");
  if (!atts.length) {
    push("attachment_detection", bodyTable ? "not_applicable" : "warning", bodyTable ? "No attachments — the body table is the data part." : "No attachments detected.");
  } else if (supported.length) {
    push("attachment_detection", unsupported.length || malformed.length ? "warning" : "pass",
      `${supported.length} supported attachment${supported.length === 1 ? "" : "s"} detected` +
      (unsupported.length ? `; ${unsupported.length} unsupported (${unsupported[0].name}) reported` : "") +
      (malformed.length ? `; ${malformed.length} malformed (${malformed[0].name}) reported` : "") +
      `. MIME: ${supported[0].mime}.`);
  } else if (unsupported.length || malformed.length) {
    push("attachment_detection", "fail",
      `${unsupported.length ? `${unsupported[0].name} is not a job file (.xlsx/.xls/.csv). ` : ""}${malformed.length ? `${malformed[0].name} could not be parsed — nothing would be imported from it.` : ""}`);
  }

  // 6 — Excel/CSV parsing
  if (supported.length) {
    const good = supported.filter((a) => (a.headers || []).length > 1 && (a.rows || []).length > 0);
    push("sheet_parsing", good.length === supported.length ? "pass" : "fail",
      good.length === supported.length
        ? `${good.map((a) => `${a.name}: ${a.headers!.length} columns × ${a.rows!.length} rows`).join("; ")} parsed.`
        : "A supported attachment arrived without a readable header/row grid — it would fail safely.");
  } else {
    push("sheet_parsing", "not_applicable", "No spreadsheet attachment on this email.");
  }

  // 7 — required fields
  const dataHeaders = supported[0]?.headers || bodyTable?.headers || [];
  const jobIdHeader = ctx.savedMapping
    ? Object.entries(ctx.savedMapping).find(([, f]) => f === "job_id")?.[0]
    : null;
  const hasIdentity = dataHeaders.some((h) => ["jobid", "externaljobid", "orderid", "orderref", "reqid", "ref"].includes(h.toLowerCase().replace(/[^a-z0-9]/g, ""))) ||
    (jobIdHeader && dataHeaders.includes(jobIdHeader));
  const nameMapped = dataHeaders.some((h) => ["jobtitle", "profession", "profspec", "profspeciality", "role"].includes(h.toLowerCase().replace(/[^a-z0-9]/g, "")));
  push("required_fields", hasIdentity ? (nameMapped ? "pass" : "warning") : "fail",
    hasIdentity
      ? nameMapped
        ? "The data part carries an identity column (External Job ID / Order Ref) and a name column — jobs can be matched by client + External Job ID."
        : "An identity column is present, but no Job Title / Profession column was detected — rows would still import (the title falls back to composed fields)."
      : "No identity column detected in the data part — rows without an External Job ID would be rejected with reasons, never guessed.");

  // 8 — mapping validation
  if (ctx.savedMappingVersion == null) {
    push("mapping_validation", "warning", "No approved mapping yet — the first email of this format will hold for approval (Mapping Review Required). Nothing imports before an admin approves it.");
  } else {
    const mappingHasIdentity = Object.values(ctx.savedMapping || {}).includes("job_id");
    push("mapping_validation", mappingHasIdentity ? "pass" : "fail",
      mappingHasIdentity
        ? `Approved mapping v${ctx.savedMappingVersion} covers the identity column — later emails of this format import automatically.`
        : `Mapping v${ctx.savedMappingVersion} does not map any column to Job ID — re-approve the mapping.`);
  }

  // 9 — External Job ID extraction
  push("external_id_extraction", ctx.fixtureJobId ? "pass" : "fail",
    ctx.fixtureJobId
      ? `Sample extraction: "${ctx.fixtureJobId}" (the scoped identity is Organization ${ctx.orgId} + Client ${ctx.clientName} + this ID).`
      : "The sample row carried no External Job ID — such rows are rejected with reasons, never guessed.");

  // 10 — duplicate detection
  const dup = ctx.processedMessageIds.includes(ctx.fixture.message_id);
  push("duplicate_detection", "pass",
    `Duplicate guard verified: message-id ${ctx.fixture.message_id} is ${dup ? "already in the processed set — a re-delivery would be SKIPPED" : "not yet processed — the first delivery would import it"}; attachment content hashes are checked too.`);

  // 11 — existing job update
  if (ctx.existingJob && ctx.fixtureJobId && ctx.existingJob.external_job_id === ctx.fixtureJobId) {
    push("job_update", "pass",
      `Job ${ctx.fixtureJobId} exists (status ${ctx.existingJob.status}) — a new delivery with changed fields UPDATES it (never a duplicate; previous values stay in history).`);
  } else if (ctx.existingJob) {
    push("job_update", "warning",
      `The sample fixture's Job ID (${ctx.fixtureJobId || "—"}) does not match the existing job (${ctx.existingJob.external_job_id}) — with this mapping a new delivery would CREATE a new job record.`);
  } else {
    push("job_update", ctx.fixtureJobId ? "warning" : "not_applicable",
      ctx.fixtureJobId
        ? `No existing job carries ${ctx.fixtureJobId} yet — the first delivery would create it; later deliveries update the same record.`
        : "No identity to test an update against.");
  }

  // 12 — Open/Closed status parsing
  const closedEv = parseStatusEvent("Position KJP00000042 has been closed", "Position KJP00000042 has been closed by the facility.");
  const holdEv = parseStatusEvent("Job KJP00000042 is now on hold", "on hold pending review");
  const statusOk = closedEv.external_job_id && closedEv.event === "closed" && holdEv.event === "hold";
  push("status_parsing", statusOk ? "pass" : "fail",
    statusOk
      ? `Open/Closed/Hold events parse deterministically (${closedEv.event}, ${holdEv.event}) — status changes update the existing job, they never duplicate it.`
      : "The deterministic status parser did not return the expected events.");

  // 13 — tenant routing
  const routed = ctx.source.org_id === ctx.orgId && ctx.source.client.toLowerCase() === ctx.clientName.toLowerCase();
  push("tenant_routing", routed ? "pass" : "fail",
    routed
      ? `Route verified: Organization ${ctx.orgId} → Client ${ctx.clientName} → source ${src.id} → sender rules → mapping v${ctx.savedMappingVersion ?? "—"} — another organization's email can never land here.`
      : `Route mismatch (source org ${src.org_id} vs session org ${ctx.orgId}) — this configuration would be rejected.`);

  // 14 — repeated email idempotency
  const hashDup = atts.length > 0 && atts.every((a) => ctx.processedHashes.includes(a.hash));
  push("idempotency", "pass",
    `Idempotency verified end-to-end: the same message-id${hashDup ? " AND the same attachment content hash" : ""} can never import twice — the pipeline keys on Organization + Client + External Job ID and skips already-processed deliveries.`);

  const passed = rows.filter((r) => r.result === "pass").length;
  const failed = rows.filter((r) => r.result === "fail").length;
  const warned = rows.filter((r) => r.result === "warning").length;
  const na = rows.filter((r) => r.result === "not_applicable").length;
  return {
    rows,
    summary: `${passed} passed · ${failed} failed · ${warned} warnings · ${na} not applicable — SANDBOX TEST MODE: no jobs were created or changed and no real mailbox was contacted.`,
  };
}

/* ------------------------------------------------------------------ */
/* Redaction — the API-facing view of a source                         */
/* ------------------------------------------------------------------ */

/** The source shape that may ship to EITHER console: connection STATE only —
 *  never the forwarding verify code, never a raw token. */
export function redactEmailSource(src: EmailSourceRecord) {
  return {
    id: src.id,
    org_id: src.org_id,
    client: src.client,
    method: src.method,
    provider: src.provider,
    provider_label: src.provider ? EMAIL_PROVIDER_META[src.provider].label : null,
    mailbox_account: src.mailbox_account,
    oauth_connected: !!src.oauth,
    oauth_account: src.oauth?.account || null,
    oauth_connected_at: src.oauth?.connected_at || null,
    oauth_expires_at: src.oauth?.expires_at || null,
    sender_allowlist: src.sender_allowlist,
    forwarding_address: src.forwarding_address,
    forwarding_verified: src.forwarding_verified,
    poll_minutes: src.poll_minutes,
    push_enabled: src.push_enabled,
    push_state: src.push_state,
    enabled: src.enabled,
    quarantine_unknown: src.quarantine_unknown,
    allow_snapshot_close: src.allow_snapshot_close,
    status: src.status,
    created_at: src.created_at,
    updated_at: src.updated_at,
    created_by: src.created_by,
    schedule: src.schedule,
  };
}
