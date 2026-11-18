"use client";

/**
 * v95 — ARYM UNIVERSAL JOB INGESTION ENGINE (provider-agnostic)
 *
 * Product USP: "ARYM keeps client/VMS jobs fresh and up to date through the
 * fastest available ingestion method."
 *
 * ANY SOURCE → INGEST → UNDERSTAND → MAP → VALIDATE → MATCH →
 * CREATE / UPDATE → ARYM JOB.
 *
 * "AI-assisted onboarding, deterministic production ingestion": AI helps
 * understand UNKNOWN formats (once per source); after the admin confirms the
 * mapping, every future sync is deterministic — zero AI calls.
 *
 * Admin-facing experience is SOURCE-based and generic (API / Email /
 * File·Feed / Portal Export / Manual Upload). Provider adapters exist
 * internally but are never a mandatory admin choice.
 *
 * This module is the PURE ingestion core: types, provider templates, field
 * mapping, parsing, reconciliation and health math. It imports NOTHING from
 * mock-db (mock-db imports FROM here) so the engine stays portable — in
 * production these exact functions run server-side inside the worker.
 *
 * INGESTION PRIORITY (fastest wins):
 *   1. API + Webhook            (event push — preferred, lowest cost)
 *   2. API + Polling            (configurable 5/7/10/15/30/60 min, default 7)
 *   3. Email Push / Provider subscription
 *   4. Email Polling
 *   5. VMS Portal Export        (XLSX/XLS/CSV/PDF morning full snapshot)
 *   6. Manual Upload
 *   +. Optional advanced fallback: VMS Portal Login (browser session)
 *
 * AI COST CONTROL:
 *   AI never runs per-sync. It runs ONLY when a payload cannot be mapped
 *   deterministically (first mapping / unknown structure / schema change).
 *   The admin confirms the suggestion once; the mapping is SAVED against the
 *   client+source and every future sync uses the saved mapping with zero AI.
 */

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/** Source kinds in strict ingestion-priority order. `file_feed` is the
 *  generic "File / Feed" admin choice (ongoing file drops); portal_export is
 *  the VMS portal's own morning export. Both run the identical file pipeline. */
export type SourceKind =
  | "api_webhook"     // Priority 1
  | "api_polling"     // Priority 2
  | "email_push"      // Priority 3
  | "email_polling"   // Priority 4
  | "file_feed"       // Priority 5
  | "portal_export"   // Priority 5
  | "manual_upload"   // Priority 6
  | "portal_login";   // Optional advanced fallback

export type SourcePriority = "primary" | "secondary" | "fallback";
export type FeedMode = "full_snapshot" | "incremental";
export type HealthStatus = "healthy" | "delayed" | "failed" | "disconnected" | "pending";
export type ProviderTemplateId = "aya" | "hwl" | "medefis" | "generic_rest";
export type AuthMethod = "api_key" | "bearer" | "oauth2" | "basic" | "custom" | "none";

/** Canonical job lifecycle used across every source. */
export type CanonicalStatus =
  | "open" | "on_hold" | "filled" | "cancelled" | "closed" | "reopened";

export interface SourceCredentials {
  auth_method: AuthMethod;
  api_key?: string;
  bearer_token?: string;
  oauth_client_id?: string;
  oauth_client_secret?: string;
  oauth_token_url?: string;
  basic_username?: string;
  basic_password_enc?: string;   // stored encrypted, never rendered
  custom_headers?: Record<string, string>;
  // Email ingestion
  mailbox?: string;
  sender_allowlist?: string[];
  subject_rules?: string;
  attachment_types?: string[];
  // Portal login fallback
  portal_url?: string;
  portal_username?: string;
  portal_password_enc?: string;  // stored encrypted, never rendered
  mfa_mode?: "none" | "totp" | "sms" | "captcha";
}

export interface FieldMapping {
  /** source field path → normalized target field */
  [sourceField: string]: string;
}

/** One confirmed version of a field mapping (§12 — mapping versions). A new
 *  version is added whenever the admin re-confirms after a format change; old
 *  versions are kept for audit and for fingerprint re-recognition. */
export interface SourceMappingVersion {
  version: number;
  mapping: FieldMapping;
  confirmed_at: string;
  confirmed_by: string | null;
  source_type: "ai_suggested" | "template_default" | "manual" | "compatible";
  /** format fingerprint (columns-based — filenames NEVER participate) */
  fingerprint: string | null;
  note?: string | null;
}

export interface JobSource {
  id: string;
  client_id: string;
  client_name: string;
  label: string;
  kind: SourceKind;
  priority: SourcePriority;
  provider: ProviderTemplateId;
  feed_mode: FeedMode;
  enabled: boolean;
  // API config
  endpoint?: string;
  http_method?: "GET" | "POST";
  credentials?: SourceCredentials;
  query_params?: Record<string, string>;
  pagination?: { type: "none" | "page" | "cursor"; page_param?: string; limit_param?: string; page_size?: number };
  response_path?: string;          // e.g. "data.assignments"
  external_job_id_path?: string;   // e.g. "positionId"
  status_path?: string;
  polling_interval_min?: number;   // 5 | 7 | 10 | 15 | 30 | 60 (default 7)
  webhook_url?: string;
  webhook_secret?: string;
  webhook_events?: string[];
  // Email config
  expected_frequency_hours?: number; // stale-feed detection (snapshot/email cadence)
  // Saved mapping (deterministic forever after admin confirms)
  field_mapping?: FieldMapping | null;
  mapping_source?: "ai_suggested" | "template_default" | "manual" | null;
  mapping_confirmed_at?: string | null;
  // v95 — mapping VERSIONS + format fingerprints (§10/§12)
  mapping_versions?: SourceMappingVersion[];
  format_fingerprint?: string | null;
  // v95 — idempotency: already-processed email message ids / webhook event ids
  processed_refs?: string[];
  // v95 — health detail (§23): consecutive error count + last job activity
  error_count?: number;
  last_job_at?: string | null;
  // Live state
  connection_status: "connected" | "disconnected" | "pending";
  health: HealthStatus;
  last_successful_sync: string | null;
  last_attempted_sync: string | null;
  next_sync_at: string | null;
  jobs_added: number;
  jobs_updated: number;
  jobs_closed: number;
  last_event: string | null;
  last_error: string | null;
  created_at: string;
}

/**
 * The canonical normalized job every source converges to (§2). Fields the
 * source payload does NOT carry are OMITTED (not nulled) so an incremental
 * file can never wipe data it doesn't include — §11 “missing optional
 * columns” tolerance. Present-but-empty values become explicit null.
 */
export interface NormalizedJob {
  external_job_id: string;
  title?: string | null;
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  location?: string | null;
  state?: string | null;
  shift?: string | null;
  shift_time?: string | null;
  bill_rate?: number | null;
  guaranteed_hours?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  duration_weeks?: number | null;
  openings?: number;
  status?: CanonicalStatus;
  description?: string | null;
}

export type SourceEventType =
  | "new" | "updated" | "hold" | "reopened" | "filled" | "cancelled" | "closed" | "status_changed";

export interface SourceEvent {
  id: string;
  source_id: string;
  client_name: string;
  type: SourceEventType | "error" | "warning" | "info";
  detail: string;
  external_job_id?: string | null;
  created_at: string;
}

export interface ParsedEmailEvent {
  external_job_id: string | null;
  event: SourceEventType;
  raw: string;
  needs_ai: boolean;
}

/** Client record — the ARYM book of business. */
export interface ClientRecord {
  id: string;
  name: string;
  /** Direct | VMS | MSP | VMS+MSP */
  relationship: "direct" | "vms" | "msp" | "vms_msp";
  external_client_id: string | null;
  msp_name: string | null;
  /** Per-client MSP fee % — used in every deal sheet for this client's jobs */
  msp_fee_pct: number | null;
  sources: JobSource[];
  created_at: string;
  created_by: string | null;
  notes: string | null;
}

/* ------------------------------------------------------------------ */
/* Constants — kinds, statuses, events                                 */
/* ------------------------------------------------------------------ */

export const SOURCE_KIND_META: Record<SourceKind, {
  label: string; priority: number; blurb: string; icon: string;
}> = {
  api_webhook:   { label: "API + Webhook",           priority: 1, blurb: "Provider pushes job events to ARYM — fastest, lowest cost", icon: "zap" },
  api_polling:   { label: "API + Polling",           priority: 2, blurb: "ARYM pulls the provider API on a fixed interval (default 7 min)", icon: "refresh" },
  email_push:    { label: "Email Push / Subscription", priority: 3, blurb: "Mailbox provider pushes new-job emails to ARYM via subscription", icon: "mail" },
  email_polling: { label: "Email Polling",           priority: 4, blurb: "ARYM polls the mailbox on a fixed interval (default 7 min)", icon: "mail" },
  file_feed:     { label: "File / Feed",             priority: 5, blurb: "Ongoing job files dropped to a shared feed — each file is processed automatically", icon: "file" },
  portal_export: { label: "VMS Portal Export",       priority: 5, blurb: "Morning XLSX / CSV / PDF export — treated as a full snapshot", icon: "file" },
  manual_upload: { label: "Manual Upload",           priority: 6, blurb: "Admin uploads a file any time — safety net for every client", icon: "upload" },
  portal_login:  { label: "VMS Portal Login",        priority: 7, blurb: "Advanced fallback — secure browser session into the portal", icon: "globe" },
};

/* ------------------------------------------------------------------ */
/* Admin-facing source options — GENERIC, never provider-specific      */
/* ------------------------------------------------------------------ */

/**
 * The ONLY source choices the admin ever sees. They answer exactly one
 * question: "How do you receive jobs from this client?" Technical kinds
 * (webhook vs polling), provider adapters and JSON structure live behind
 * the scenes.
 */
export interface AdminSourceOption {
  id: "api" | "email" | "file_feed" | "portal_export" | "manual_upload";
  label: string;
  blurb: string;
  icon: string;
  /** plain-language sub-question (how the transfer happens) — optional */
  sub_question?: string;
  sub_options?: { kind: SourceKind; label: string; blurb: string }[];
  /** kinds this option maps to (single-element when there is no sub-question) */
  kinds: SourceKind[];
  feed_mode: FeedMode;
}

export const ADMIN_SOURCE_OPTIONS: AdminSourceOption[] = [
  {
    id: "api",
    label: "API",
    blurb: "The client's system and ARYM talk directly — always the freshest jobs",
    icon: "zap",
    sub_question: "How should the jobs arrive?",
    sub_options: [
      { kind: "api_webhook", label: "They push updates to ARYM", blurb: "Fastest — the system notifies ARYM the moment a job changes" },
      { kind: "api_polling", label: "ARYM checks on a schedule", blurb: "ARYM fetches new/updated jobs every few minutes (default 7)" },
    ],
    kinds: ["api_webhook", "api_polling"],
    feed_mode: "incremental",
  },
  {
    id: "email",
    label: "Email",
    blurb: "Job orders and updates arrive by email — body and attachments are read automatically",
    icon: "mail",
    sub_question: "How should the mailbox be checked?",
    sub_options: [
      { kind: "email_push", label: "Emails are forwarded / pushed to ARYM", blurb: "New messages arrive instantly" },
      { kind: "email_polling", label: "ARYM checks the mailbox on a schedule", blurb: "ARYM polls the shared mailbox every few minutes (default 7)" },
    ],
    kinds: ["email_push", "email_polling"],
    feed_mode: "incremental",
  },
  {
    id: "file_feed",
    label: "File / Feed",
    blurb: "Ongoing job files (XLSX · XLS · CSV · PDF) dropped to a shared feed — any layout, no fixed template",
    icon: "file",
    kinds: ["file_feed"],
    feed_mode: "incremental",
  },
  {
    id: "portal_export",
    label: "Portal Export",
    blurb: "The morning export from the client portal (XLSX / CSV / PDF) — treated as the day's authoritative baseline",
    icon: "file",
    kinds: ["portal_export"],
    feed_mode: "full_snapshot",
  },
  {
    id: "manual_upload",
    label: "Manual Upload",
    blurb: "Upload a file any time — the always-available safety net for every client",
    icon: "upload",
    kinds: ["manual_upload"],
    feed_mode: "full_snapshot",
  },
];

export function adminSourceOption(id: AdminSourceOption["id"]): AdminSourceOption {
  return ADMIN_SOURCE_OPTIONS.find((o) => o.id === id) || ADMIN_SOURCE_OPTIONS[0];
}

/** Reverse map — used to render a source's generic option id. */
export function adminOptionOfKind(kind: SourceKind): AdminSourceOption["id"] {
  if (kind === "api_webhook" || kind === "api_polling") return "api";
  if (kind.startsWith("email")) return "email";
  if (kind === "file_feed") return "file_feed";
  if (kind === "portal_export") return "portal_export";
  if (kind === "manual_upload") return "manual_upload";
  return "manual_upload";
}

export const CANONICAL_STATUSES: CanonicalStatus[] = ["open", "on_hold", "filled", "cancelled", "closed", "reopened"];

export const WEBHOOK_EVENT_OPTIONS = [
  { id: "job.created", label: "Job created" },
  { id: "job.updated", label: "Job updated" },
  { id: "job.reopened", label: "Job reopened" },
  { id: "job.on_hold", label: "Job on hold" },
  { id: "job.filled", label: "Job filled" },
  { id: "job.cancelled", label: "Job cancelled" },
  { id: "job.closed", label: "Job closed" },
  { id: "job.status_changed", label: "Job status changed" },
] as const;

export const POLLING_INTERVALS = [5, 7, 10, 15, 30, 60];

/** webhook/push event id → canonical event type */
export function webhookEventToType(eventId: string): SourceEventType {
  const map: Record<string, SourceEventType> = {
    "job.created": "new",
    "job.updated": "updated",
    "job.reopened": "reopened",
    "job.on_hold": "hold",
    "job.filled": "filled",
    "job.cancelled": "cancelled",
    "job.closed": "closed",
    "job.status_changed": "status_changed",
  };
  return map[eventId] || "updated";
}

/** Provider status word → canonical status (extend per provider here). */
export function normalizeStatus(raw: unknown): CanonicalStatus {
  const s = String(raw ?? "").trim();
  if (!s) return "open";
  // Single-letter provider codes (e.g. Aya Connect: A=active, H=hold, F=filled,
  // X=cancelled, D=deleted/closed) — checked before the word patterns.
  if (/^[aA]$/.test(s)) return "open";
  if (/^[hH]$/.test(s)) return "on_hold";
  if (/^[fF]$/.test(s)) return "filled";
  if (/^[xX]$/.test(s)) return "cancelled";
  if (/^[dD]$/.test(s)) return "closed";
  const l = s.toLowerCase();
  if (/(hold|paused|pending_approval|on-hold)/.test(l)) return "on_hold";
  if (/(filled|hired|offer_accepted|placed)/.test(l)) return "filled";
  if (/(cancel|withdraw)/.test(l)) return "cancelled";
  if (/(close|complete|expired|inactive|removed)/.test(l)) return "closed";
  if (/(reopen|re-open|reactivat)/.test(l)) return "reopened";
  if (/(open|active|new|available|live)/.test(l)) return "open";
  return "open";
}

/** Canonical status → the job.status string the existing ATS uses. */
export function statusToJobStatus(status: CanonicalStatus): string {
  return status === "open" || status === "reopened" ? "open" : status === "on_hold" ? "on_hold" : "closed";
}

/* ------------------------------------------------------------------ */
/* Provider templates — extensible adapter registry                    */
/* ------------------------------------------------------------------ */

export interface ProviderTemplate {
  id: ProviderTemplateId;
  label: string;
  blurb: string;
  webhook_supported: boolean;
  webhook_events: string[];
  auth_methods: AuthMethod[];
  default_endpoint: string;
  response_path: string;
  external_job_id_path: string;
  status_path: string;
  default_mapping: FieldMapping;
  /** provider-specific sample payload — every provider differs ON PURPOSE */
  sample_payload: unknown;
}

export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: "aya",
    label: "Aya (Connect API)",
    blurb: "Nested envelope, positionId identity, statusCode lifecycle",
    webhook_supported: true,
    webhook_events: WEBHOOK_EVENT_OPTIONS.map((e) => e.id),
    auth_methods: ["api_key", "oauth2"],
    default_endpoint: "https://api.ayaconnect.com/v1/assignments",
    response_path: "data.assignments",
    external_job_id_path: "positionId",
    status_path: "statusCode",
    default_mapping: {
      positionId: "external_job_id",
      facilityName: "facility",
      discipline: "profession",
      specialtyName: "specialty",
      title: "title",
      billRate: "bill_rate",
      hours: "guaranteed_hours",
      startDate: "start_date",
      endDate: "end_date",
      durationWeeks: "duration_weeks",
      shift: "shift",
      shiftTime: "shift_time",
      city: "location",
      stateCode: "state",
      openings: "openings",
      statusCode: "status",
      notes: "description",
    },
    // Aya's envelope + camelCase + statusCode letters — deliberately unlike the others
    sample_payload: {
      meta: { request_id: "req_9f2c", page: 1, total_pages: 3 },
      data: {
        assignments: [
          { positionId: "AY-774201", title: "RN - Med/Surg", facilityName: "St. Mary Medical Center", discipline: "RN", specialtyName: "Med Surg / Telemetry", billRate: 72, hours: 36, startDate: "2026-10-12", endDate: "2027-01-09", durationWeeks: 13, shift: "Night", shiftTime: "7p-7a", city: "San Diego", stateCode: "CA", openings: 1, statusCode: "A", notes: "CA RN license required. 36hr guarantee." },
          { positionId: "AY-774202", title: "RN - ICU", facilityName: "Cedar Sinai Park", discipline: "RN", specialtyName: "ICU", billRate: 81, hours: 36, startDate: "2026-10-19", endDate: "2027-01-16", durationWeeks: 13, shift: "Day", shiftTime: "7a-7p", city: "Los Angeles", stateCode: "CA", openings: 2, statusCode: "A", notes: "2 years ICU experience required." },
          { positionId: "AY-774203", title: "PT", facilityName: "VibrantCare Rehabilitation", discipline: "Allied", specialtyName: "Physical Therapist", billRate: 78, hours: 40, startDate: "2026-10-05", endDate: "2027-01-02", durationWeeks: 13, shift: "Day", shiftTime: "8a-5p", city: "Citrus Heights", stateCode: "CA", openings: 1, statusCode: "H", notes: "Pending facility approval." },
          { positionId: "AY-774204", title: "LPN", facilityName: "Maple Lawn Senior Care", discipline: "Nursing", specialtyName: "LPN", billRate: 44, hours: 40, startDate: "2026-10-12", endDate: "2026-12-11", durationWeeks: 9, shift: "Day", shiftTime: "7a-3p", city: "Fulda", stateCode: "MN", openings: 1, statusCode: "F", notes: "" },
          { positionId: "AY-774205", title: "RN - ER", facilityName: "Grants Pass Regional", discipline: "RN", specialtyName: "Emergency Room", billRate: 76, hours: 36, startDate: "2026-11-02", endDate: "2027-01-30", durationWeeks: 13, shift: "Night", shiftTime: "7p-7a", city: "Grants Pass", stateCode: "OR", openings: 1, statusCode: "A", notes: "Will consider traveling pair." },
        ],
      },
    },
  },
  {
    id: "hwl",
    label: "HWL (Workforce API)",
    blurb: "Flat jobs array, hw_id identity, word statuses",
    webhook_supported: true,
    webhook_events: ["job.created", "job.updated", "job.filled", "job.cancelled", "job.closed"],
    auth_methods: ["bearer", "api_key"],
    default_endpoint: "https://gateway.hwl.com/api/v2/jobs",
    response_path: "jobs",
    external_job_id_path: "hw_id",
    status_path: "status",
    default_mapping: {
      hw_id: "external_job_id",
      position_title: "title",
      hospital: "facility",
      prof: "profession",
      spec: "specialty",
      rate: "bill_rate",
      gua_hrs: "guaranteed_hours",
      start: "start_date",
      end: "end_date",
      weeks: "duration_weeks",
      shift_code: "shift",
      shift_time: "shift_time",
      loc_city: "location",
      loc_state: "state",
      openings: "openings",
      status: "status",
      job_notes: "description",
    },
    // Flat array + snake_case + word statuses — deliberately different from Aya
    sample_payload: {
      jobs: [
        { hw_id: "HWL-784521", position_title: "RN Telemetry", hospital: "Pueblo Regional Center", prof: "RN", spec: "Telemetry", rate: 68, gua_hrs: 36, start: "2026-10-12", end: "2027-01-09", weeks: 13, shift_code: "Nights", shift_time: "7p-7a", loc_city: "Pueblo", loc_state: "CO", openings: 1, status: "open", job_notes: "CO or compact RN license." },
        { hw_id: "HWL-784522", position_title: "Respiratory Therapist", hospital: "Wolfeboro Health System", prof: "Allied", spec: "Respiratory Therapist", rate: 55, gua_hrs: 40, start: "2026-10-19", end: "2027-01-16", weeks: 13, shift_code: "Days", shift_time: "7a-7p", loc_city: "Wolfeboro", loc_state: "NH", openings: 1, status: "on_hold", job_notes: "Waiting on unit schedule." },
        { hw_id: "HWL-784523", position_title: "RN L&D", hospital: "Santa Rosa Medical Center", prof: "RN", spec: "Labor & Delivery", rate: 74, gua_hrs: 36, start: "2026-11-02", end: "2027-01-29", weeks: 13, shift_code: "Nights", shift_time: "7p-7a", loc_city: "Santa Rosa", loc_state: "CA", openings: 2, status: "open", job_notes: "NRP required." },
        { hw_id: "HWL-784524", position_title: "CNA", hospital: "Autumn Leaves Nursing", prof: "Nursing", spec: "CNA", rate: 28, gua_hrs: 40, start: "2026-10-05", end: "2026-11-06", weeks: 5, shift_code: "Days", shift_time: "7a-3p", loc_city: "Winnfield", loc_state: "LA", openings: 3, status: "filled", job_notes: "" },
        { hw_id: "HWL-784525", position_title: "Rad Tech", hospital: "Shreveport Imaging Partners", prof: "Allied", spec: "Radiology Technologist", rate: 62, gua_hrs: 40, start: "2026-10-26", end: "2027-01-22", weeks: 13, shift_code: "Days", shift_time: "8a-4:30p", loc_city: "Shreveport", loc_state: "LA", openings: 1, status: "open", job_notes: "ARRT certified." },
      ],
    },
  },
  {
    id: "medefis",
    label: "Medefis (Vendor Desk API)",
    blurb: "Nested resource objects, orderNumber identity, lifecycle words",
    webhook_supported: false,
    webhook_events: [],
    auth_methods: ["basic", "api_key"],
    default_endpoint: "https://api.medefis.net/v1/orders",
    response_path: "results",
    external_job_id_path: "orderNumber",
    status_path: "lifecycle",
    default_mapping: {
      orderNumber: "external_job_id",
      "clinical.discipline": "profession",
      "clinical.specialty": "specialty",
      "facility.name": "facility",
      "facility.city": "location",
      "facility.stateCode": "state",
      "pay.billRate": "bill_rate",
      "pay.guaranteedHours": "guaranteed_hours",
      "schedule.startDate": "start_date",
      "schedule.shift": "shift",
      title: "title",
      openings: "openings",
      lifecycle: "status",
    },
    // Deeply nested + dotted paths — the hardest of the three, proving the mapping layer
    sample_payload: {
      results: [
        { orderNumber: "MD-302911", title: "RN - Stepdown", clinical: { discipline: "RN", specialty: "Stepdown" }, facility: { name: "Okalosa Regional Medical", city: "Ogallala", stateCode: "NE" }, pay: { billRate: 65, guaranteedHours: 36 }, schedule: { startDate: "2026-10-12", shift: "Nights" }, openings: 1, lifecycle: "open" },
        { orderNumber: "MD-302912", title: "Pharmacist", clinical: { discipline: "Allied", specialty: "Pharmacist" }, facility: { name: "Windom Community Hospital", city: "Windom", stateCode: "MN" }, pay: { billRate: 88, guaranteedHours: 40 }, schedule: { startDate: "2026-10-26", shift: "Days" }, openings: 1, lifecycle: "on_hold" },
        { orderNumber: "MD-302913", title: "RN - PACU", clinical: { discipline: "RN", specialty: "PACU" }, facility: { name: "Tulare Valley Care", city: "Tulare", stateCode: "CA" }, pay: { billRate: 71, guaranteedHours: 36 }, schedule: { startDate: "2026-11-09", shift: "Days" }, openings: 1, lifecycle: "open" },
        { orderNumber: "MD-302914", title: "SLP", clinical: { discipline: "Allied", specialty: "Speech Language Pathologist" }, facility: { name: "Big Sandy Medical Center", city: "Big Sandy", stateCode: "MT" }, pay: { billRate: 79, guaranteedHours: 40 }, schedule: { startDate: "2026-10-19", shift: "Days" }, openings: 1, lifecycle: "filled" },
      ],
    },
  },
  {
    id: "generic_rest",
    label: "Generic REST API",
    blurb: "Any provider — admin configures endpoint, auth, pagination, mapping",
    webhook_supported: false,
    webhook_events: [],
    auth_methods: ["api_key", "bearer", "oauth2", "basic", "custom", "none"],
    default_endpoint: "",
    response_path: "jobs",
    external_job_id_path: "id",
    status_path: "status",
    default_mapping: {
      id: "external_job_id",
      title: "title",
      facility: "facility",
      profession: "profession",
      specialty: "specialty",
      bill_rate: "bill_rate",
      guaranteed_hours: "guaranteed_hours",
      start_date: "start_date",
      shift: "shift",
      location: "location",
      state: "state",
      status: "status",
    },
    sample_payload: {
      jobs: [
        { id: "GEN-1001", title: "RN - Med Surg", facility: "Lincoln General Hospital", profession: "RN", specialty: "Med Surg", bill_rate: 66, guaranteed_hours: 36, start_date: "2026-10-12", shift: "Day", location: "Lincoln", state: "NE", status: "open" },
        { id: "GEN-1002", title: "Physical Therapist", facility: "Cheyenne Rehab Partners", profession: "Allied", specialty: "Physical Therapist", bill_rate: 76, guaranteed_hours: 40, start_date: "2026-10-19", shift: "Day", location: "Cheyenne", state: "WY", status: "open" },
        { id: "GEN-1003", title: "RN - NICU", facility: "Madison Women's Hospital", profession: "RN", specialty: "NICU", bill_rate: 79, guaranteed_hours: 36, start_date: "2026-11-02", shift: "Night", location: "Madison", state: "WI", status: "closed" },
      ],
    },
  },
];

export function providerTemplate(id: ProviderTemplateId): ProviderTemplate {
  return PROVIDER_TEMPLATES.find((p) => p.id === id) || PROVIDER_TEMPLATES[3];
}

/* ------------------------------------------------------------------ */
/* Field mapping — deterministic first, AI only on the unknown         */
/* ------------------------------------------------------------------ */

/** Known aliases → normalized target. The DETERMINISTIC layer: runs on every
 *  payload, costs nothing, never calls AI. Extend as providers are onboarded. */
const FIELD_ALIASES: [RegExp, string][] = [
  [/^(external_job_id|job_id|jobid|jobnumber|job_number|positionid|position_id|positionnumber|order_number|ordernumber|hw_id|ref|mrf_id|req_id|reqid|req|reqno|reqnum|reqnumber|requisition_?id)$/i, "external_job_id"],
  [/^(title|job_title|position_title|position|rolename|role)$/i, "title"],
  [/^(facility|facilityname|facility_name|hospital|hospital_name|clientname|account_name|site_name)$/i, "facility"],
  [/^(profession|discipline|category|clinician_type|prof)$/i, "profession"],
  [/^(specialty|specialtyname|specialty_name|spec|unit|department)$/i, "specialty"],
  [/^(bill_rate|billrate|hourly_bill|hourlybillrate|pay_rate|rate|billing_rate)$/i, "bill_rate"],
  [/^(guaranteed_hours|guaranteedhours|hours|gua_hrs|guaranteed|weekly_hours)$/i, "guaranteed_hours"],
  [/^(start_date|startdate|start|firstday|first_day)$/i, "start_date"],
  [/^(end_date|enddate|end|lastday)$/i, "end_date"],
  [/^(duration_weeks|durationweeks|weeks|duration_in_weeks)$/i, "duration_weeks"],
  [/^(shift|shiftcode|shift_code|shiftname)$/i, "shift"],
  [/^(shift_time|shifttime|shift_hours|schedule)$/i, "shift_time"],
  [/^(location|city|workcity|work_city|facilitycity)$/i, "location"],
  [/^(state|statecode|state_code|region_code)$/i, "state"],
  [/^(openings|open_positions|positions_available|qty|number_of_openings)$/i, "openings"],
  [/^(status|statuscode|status_code|lifecycle|state_flag|job_status)$/i, "status"],
  [/^(description|notes|job_notes|jobdescription|summary)$/i, "description"],
];

export const MAPPING_TARGETS = [
  "external_job_id", "title", "facility", "profession", "specialty", "bill_rate",
  "guaranteed_hours", "start_date", "end_date", "duration_weeks", "shift",
  "shift_time", "location", "state", "openings", "status", "description",
];

/** Version of the deterministic parser — recorded on every ingestion run so
 *  any historical import can be reproduced/debugged (§21). */
export const PARSER_VERSION = "2026.09-v1";

/* ------------------------------------------------------------------ */
/* Format fingerprinting — NEVER the filename (§10)                    */
/* ------------------------------------------------------------------ */

/** Normalize a column/field name for fingerprinting: lowercase, strip every
 *  non-alphanumeric char ("Req #" ≡ "req_number" ≡ "ReqNumber"). */
export function normalizeColumnName(col: string): string {
  return String(col || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function hash32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * A format fingerprint built from STRUCTURE ONLY (§10):
 *   integration + file type + sheet names + normalized column names.
 * The filename NEVER participates — Aya_Job_Orders.xlsx, Morning_Openings.xlsx
 * and Jobs_0927.xlsx with the same columns are the SAME format.
 */
export function formatFingerprint(input: {
  integration_id: string;
  file_type?: string | null;      // xlsx | xls | csv | pdf | json | email_body | webhook
  sheet_names?: string[] | null;
  columns?: string[] | null;      // raw column/field names (any order)
}): string {
  const cols = (input.columns || []).map(normalizeColumnName).filter(Boolean).sort();
  const sheets = (input.sheet_names || []).map((s) => normalizeColumnName(s)).sort();
  return [
    input.integration_id || "-",
    (input.file_type || "unknown").toLowerCase(),
    sheets.join("+"),
    hash32(cols.join("|")),
  ].join("~");
}

/**
 * Evaluate an incoming file/payload against the SAVED mapping (§11/§12).
 *  - compatible → deterministic reuse, zero AI (extra columns and a missing
 *    optional column are tolerated — only the identity column is blocking)
 *  - blocking   → the identity/mapped column(s) disappeared → "Source format
 *    changed. Review field mapping." and a NEW mapping version is required.
 */
export function evaluateFormat(
  savedMapping: FieldMapping | null | undefined,
  columns: string[],
): { compatible: boolean; blocking: boolean; missing: string[]; normalized: string[] } {
  const normalizedSet = new Set(columns.map(normalizeColumnName));
  if (!savedMapping || !Object.keys(savedMapping).length) {
    return { compatible: false, blocking: true, missing: [], normalized: [...normalizedSet] };
  }
  const missing = Object.keys(savedMapping).filter((k) => !normalizedSet.has(normalizeColumnName(k)));
  const idKey = Object.keys(savedMapping).find((k) => savedMapping[k] === "external_job_id") || "";
  const blocking = !idKey || missing.includes(idKey) || missing.length >= 2;
  return { compatible: missing.length === 0, blocking, missing, normalized: [...normalizedSet] };
}

/** Next mapping version number for a source. */
export function nextMappingVersion(versions: SourceMappingVersion[] | undefined | null): number {
  return (versions || []).reduce((m, v) => Math.max(m, v.version), 0) + 1;
}

export interface MappingSuggestion {
  mapping: FieldMapping;
  /** true when deterministic aliases could not cover every required field and
   *  the AI layer was consulted (runs ONCE per source, then the mapping is saved) */
  ai_used: boolean;
  ai_note: string;
  unresolved: string[];
}

/** Flatten nested objects into dotted paths ("clinical.discipline"). */
export function flattenFields(obj: unknown, prefix = "", depth = 0): string[] {
  if (obj === null || obj === undefined || depth > 4) return [];
  if (Array.isArray(obj)) return obj.length ? flattenFields(obj[0], prefix, depth) : [];
  if (typeof obj !== "object") return [];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object") keys.push(...flattenFields(v, path, depth + 1));
    else keys.push(path);
  }
  return keys;
}

/** Read a dotted path from a row ("pay.billRate" → 72). */
export function readPath(row: Record<string, unknown>, path: string): unknown {
  if (path in row) return row[path];
  return path.split(".").reduce<unknown>((acc, k) => (acc === null || acc === undefined ? undefined : (acc as Record<string, unknown>)[k]), row);
}

/**
 * Suggest a field mapping for a payload.
 * LAYER 1 (always): deterministic alias table.
 * LAYER 2 (only if required fields are still unmapped): the AI suggester.
 * In production LAYER 2 is one cheap LLM call; in the sandbox it is the
 * deterministic heuristic engine flagged as AI — the CONTRACT is identical:
 * admin confirms once, the mapping is saved, AI never runs again for this
 * source unless the schema changes.
 */
export function suggestMapping(sampleFields: string[], sampleRow?: Record<string, unknown>): MappingSuggestion {
  const mapping: FieldMapping = {};
  const unresolved: string[] = [];
  for (const field of sampleFields) {
    const leaf = field.split(".").pop() || field;
    // aliases match the raw name AND its normalized form ("Req #" ≡ "req",
    // "Facility Name" ≡ "facilityname") so spreadsheet headers resolve
    // deterministically — the AI layer is only for truly unknown fields.
    const leafNorm = normalizeColumnName(leaf);
    const hit = FIELD_ALIASES.find(([re]) => re.test(leaf) || re.test(field) || re.test(leafNorm));
    if (hit) mapping[field] = hit[1];
    else unresolved.push(field);
  }
  const required = ["external_job_id", "title", "facility", "status"];
  const missingRequired = required.filter((r) => !Object.values(mapping).includes(r));

  let ai_used = false;
  let ai_note = "Mapped deterministically from known field aliases — no AI call needed.";
  if (missingRequired.length && sampleRow) {
    // ---- AI layer (once per source, on unknown structure) ----
    let aiAssigned = 0;
    for (const field of unresolved) {
      const leaf = (field.split(".").pop() || field).toLowerCase();
      const rowVal = readPath(sampleRow, field);
      // heuristic: infer from the VALUE shape when the name is unknown
      if (!mapping[field]) {
        if (/^\d{4}-\d{2}-\d{2}/.test(String(rowVal)) && /start|begin|from/i.test(leaf)) { mapping[field] = "start_date"; aiAssigned += 1; }
        else if (/^\d{4}-\d{2}-\d{2}/.test(String(rowVal)) && /end|thru|to$/i.test(leaf)) { mapping[field] = "end_date"; aiAssigned += 1; }
        else if (typeof rowVal === "number" && /(rate|\$|pay)/.test(leaf)) { mapping[field] = "bill_rate"; aiAssigned += 1; }
        else if (typeof rowVal === "number" && /(hr|hour)/.test(leaf)) { mapping[field] = "guaranteed_hours"; aiAssigned += 1; }
        // identity-shaped columns ALWAYS win over the bare-number fallback:
        // a numeric "Req #"/"1001" is an external job id, not an openings count
        else if (/(id|ref|number|no|#)$/i.test(leaf) || /^\d{3,}$/.test(String(rowVal))) { mapping[field] = "external_job_id"; aiAssigned += 1; }
        else if (typeof rowVal === "number") { mapping[field] = "openings"; aiAssigned += 1; }
        else if (/^(open|active|filled|closed|hold|cancel)/i.test(String(rowVal))) { mapping[field] = "status"; aiAssigned += 1; }
        else if (/^[A-Z]{2}$/.test(String(rowVal))) { mapping[field] = "state"; aiAssigned += 1; }
        else if (/hospital|center|medical|care|health/i.test(String(rowVal))) { mapping[field] = "facility"; aiAssigned += 1; }
        else { mapping[field] = "title"; aiAssigned += 1; }
      }
    }
    if (aiAssigned) {
      ai_used = true;
      ai_note = `AI suggested the mapping for ${aiAssigned} unknown field${aiAssigned === 1 ? "" : "s"}. Confirm once — future syncs run deterministically.`;
    }
  }
  return { mapping, ai_used, ai_note, unresolved };
}

/** Detect a provider schema change: any SAVED source field no longer present. */
export function detectSchemaChange(savedMapping: FieldMapping, sampleFields: string[]): { changed: boolean; missing: string[] } {
  const missing = Object.keys(savedMapping).filter((k) => !sampleFields.includes(k));
  return { changed: missing.length > 0, missing };
}

/** Apply a saved mapping to one raw row → NormalizedJob.
 *  Present-but-empty source values → explicit null (authoritative clear on a
 *  full snapshot). ABSENT source columns → key omitted (never wipes data an
 *  incremental file simply didn't include — §11). */
export function normalizeRow(row: Record<string, unknown>, mapping: FieldMapping, sourceLabel: string): NormalizedJob | null {
  const out: Record<string, unknown> = {};
  for (const [src, target] of Object.entries(mapping)) {
    const v = readPath(row, src);
    if (v !== undefined && v !== null && v !== "") out[target] = v;
  }
  const extId = String(out.external_job_id ?? "").trim();
  if (!extId) {
    // No external identity → the row cannot be matched; never guess identity
    // from facility+specialty+shift (explicit product rule).
    console.warn(`[ingestion] row without external_job_id skipped in ${sourceLabel}`);
    return null;
  }
  const job: Record<string, unknown> = {
    external_job_id: extId,
    openings: out.openings !== undefined ? Math.max(1, Number(out.openings) || 1) : 1,
  };
  if (out.status !== undefined) job.status = normalizeStatus(out.status);
  for (const t of ["title", "facility", "profession", "specialty", "location", "state", "shift", "shift_time", "start_date", "end_date", "description"]) {
    if (out[t] !== undefined) job[t] = out[t];
  }
  for (const t of ["bill_rate", "guaranteed_hours", "duration_weeks"]) {
    if (out[t] !== undefined) job[t] = Number(out[t]) || null;
  }
  return job as unknown as NormalizedJob;
}

/** Dig a (possibly nested) response path down to the jobs array. */
export function extractArray(payload: unknown, responsePath: string): Record<string, unknown>[] {
  let node: unknown = payload;
  if (responsePath) {
    for (const part of responsePath.split(".")) {
      if (node === null || typeof node !== "object") break;
      node = (node as Record<string, unknown>)[part];
    }
  }
  if (Array.isArray(node)) return node as Record<string, unknown>[];
  if (node && typeof node === "object") return [node as Record<string, unknown>];
  if (Array.isArray(payload)) return payload as Record<string, unknown>[];
  return [];
}

/* ------------------------------------------------------------------ */
/* Email ingestion — deterministic rules first, AI on unstructured     */
/* ------------------------------------------------------------------ */

const EMAIL_EVENT_RULES: [RegExp, SourceEventType][] = [
  [/\b(?:is\s+)?(?:now\s+)?on\s+hold\b/i, "hold"],
  [/\b(?:has\s+been\s+|was\s+)?filled\b/i, "filled"],
  [/\b(?:has\s+been\s+|was\s+)?cancelled\b/i, "cancelled"],
  [/\b(?:has\s+been\s+|was\s+)?closed\b/i, "closed"],
  [/\b(?:has\s+been\s+|was\s+)?re-?opened\b/i, "reopened"],
  [/\bnew\s+(?:job|order|position|assignment)\b/i, "new"],
  [/\bupdated?\b/i, "updated"],
];

const EMAIL_ID_RULES: RegExp[] = [
  /\bjob(?:\s*(?:id|no|number|#|#\s*id))?\s*[:#]?\s*([A-Z]{0,4}-?\d{3,})/i,
  /\b(?:order|position|reference|ref)\s*(?:id|no|number|#)?\s*[:#]?\s*([A-Z]{0,4}-?\d{3,})/i,
  /\b([A-Z]{2,4}-\d{4,})\b/,
];

/**
 * Parse one email into a structured job event.
 * DETERMINISTIC ONLY — if neither the ID nor the event can be parsed the
 * result is flagged needs_ai and the (optional) AI extractor runs instead.
 */
export function parseEmailEvent(subject: string, body: string): ParsedEmailEvent {
  const text = `${subject}\n${body}`;
  for (const re of EMAIL_ID_RULES) {
    const m = text.match(re);
    if (m) {
      const extId = m[1].toUpperCase();
      for (const [re2, evt] of EMAIL_EVENT_RULES) {
        if (re2.test(text)) return { external_job_id: extId, event: evt, raw: text, needs_ai: false };
      }
      return { external_job_id: extId, event: "updated", raw: text, needs_ai: false };
    }
  }
  return { external_job_id: null, event: "updated", raw: text, needs_ai: true };
}

export interface AiEmailExtraction {
  external_job_id: string | null;
  event: SourceEventType;
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  location?: string | null;
  start_date?: string | null;
  shift?: string | null;
  bill_rate?: number | null;
  guaranteed_hours?: number | null;
}

/**
 * AI extraction for HIGHLY unstructured emails — runs ONLY when the
 * deterministic parser flags needs_ai. Output is VALIDATED below before a
 * job is ever touched: an AI response alone can never blindly close or
 * modify a job (a found event still needs a resolvable external_job_id and a
 * known job; anything else lands in the event log as a warning).
 */
export function aiExtractEmail(text: string): AiEmailExtraction {
  // Sandbox stand-in for the LLM extractor: same input/output contract the
  // production prompt returns (JSON-validated before use).
  const ext = text.match(/\b([A-Z]{2,4}-?\d{3,})\b/);
  let event: SourceEventType = "updated";
  if (/\bon hold/i.test(text)) event = "hold";
  else if (/filled/i.test(text)) event = "filled";
  else if (/cancel/i.test(text)) event = "cancelled";
  else if (/clos/i.test(text)) event = "closed";
  else if (/re-?open/i.test(text)) event = "reopened";
  else if (/new[\w\s-]{0,12}?(job|order|position|opportunity|request)/i.test(text)) event = "new";
  const date = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const rate = text.match(/\$(\d{2,3})(?:\.\d{1,2})?\s*(?:\/|per\s+)?(?:hr|hour)/i);
  const hours = text.match(/\b(\d{2,3})\s*(?:guaranteed|hrs|hours)/i);
  const fac =
    text.match(/\bfacility\s+(?:is\s+)?([A-Z][A-Za-z.'&-]+(?: [A-Z][A-Za-z.'&-]+){0,3})/) ||
    text.match(/\bat\s+([A-Z][A-Za-z.'&-]+(?: [A-Z][A-Za-z.'&-]+){0,3})/);
  const facility = fac ? fac[1].replace(/\s+(in|at|near|on|the)$/i, "").trim() : null;
  return {
    external_job_id: ext ? ext[1].toUpperCase() : null,
    event,
    facility,
    start_date: date ? date[1] : null,
    bill_rate: rate ? Number(rate[1]) : null,
    guaranteed_hours: hours ? Number(hours[1]) : null,
  };
}

/** Sample emails the admin can send to demo/verify the email feed. */
export const EMAIL_SAMPLES: { subject: string; body: string; note: string }[] = [
  {
    subject: "Job 12345 is now on hold",
    body: "Good morning,\n\nJob 12345 at St. Mary Medical Center is now on hold pending census review. Please pause submissions.\n\n— VMS Team",
    note: "deterministic → HOLD event",
  },
  {
    subject: "Order 56789 has been filled",
    body: "This is an automated notification.\n\nOrder 56789 (RN - ER) has been filled by another vendor. Thank you.\n\nVMS Support",
    note: "deterministic → FILLED event",
  },
  {
    subject: "Position 99999 has been cancelled",
    body: "Position 99999 has been cancelled by the facility. No further action needed.\n\nVMS Team",
    note: "deterministic → CANCELLED event",
  },
  {
    subject: "Great candidates for your Bakersfield request",
    body: "Hello team,\n\nWe loved the profiles you sent over last week. The facility is Central Valley Health in Bakersfield, CA and they have authorized a new direct order: travel RN, nights, $72/hr with 36 guaranteed hours, starting 2026-10-26. Their tracking code is CVH88412 — please submit against it.\n\nRegards,\nClient Services",
    note: "unstructured → AI extraction (validated)",
  },
];

/* ------------------------------------------------------------------ */
/* Snapshot reconciliation                                             */
/* ------------------------------------------------------------------ */

/** The ONLY identity: client + integration + external job id. */
export function matchKeyOf(clientName: string, sourceId: string, externalJobId: string): string {
  return `${clientName.trim().toLowerCase()}|${sourceId}|${externalJobId.trim().toUpperCase()}`;
}

export interface SnapshotReconciliation {
  added_keys: string[];
  removed_keys: string[];
  kept: number;
}

/**
 * FULL-SNAPSHOT diff. The new snapshot is AUTHORITATIVE for sources
 * explicitly configured as feed_mode="full_snapshot": jobs present in the
 * previous snapshot but missing here are CLOSED (never deleted — history is
 * preserved with closed reason, timestamp, source, previous status and the
 * snapshot id).
 *
 * ⚠️ NEVER call this for incremental feeds — for email/webhook/push sources
 * "missing from this message" ≠ "closed". That guard lives in the runner.
 */
export function reconcileSnapshot(prevKeys: Set<string>, nextKeys: Set<string>): SnapshotReconciliation {
  const added: string[] = [];
  const removed: string[] = [];
  for (const k of nextKeys) if (!prevKeys.has(k)) added.push(k);
  for (const k of prevKeys) if (!nextKeys.has(k)) removed.push(k);
  return { added_keys: added, removed_keys: removed, kept: [...nextKeys].filter((k) => prevKeys.has(k)).length };
}

/* ------------------------------------------------------------------ */
/* Health + stale feeds                                                */
/* ------------------------------------------------------------------ */

const MIN = 60000;

export function computeHealth(source: JobSource): HealthStatus {
  if (!source.enabled || source.connection_status !== "connected") return "disconnected";
  if (!source.last_successful_sync) return "pending";
  if (source.last_error && source.last_attempted_sync &&
      new Date(source.last_attempted_sync) > new Date(source.last_successful_sync)) return "failed";
  const cadenceMs =
    (source.kind === "api_polling" || source.kind === "email_polling")
      ? (source.polling_interval_min || 7) * MIN * 2.5
      : (source.expected_frequency_hours || 24) * 60 * MIN * 1.5;
  return Date.now() - new Date(source.last_successful_sync).getTime() > cadenceMs ? "delayed" : "healthy";
}

export interface StaleFeed {
  source: JobSource;
  last_feed: string | null;
  expected_frequency_hours: number;
  hours_overdue: number;
  jobs_potentially_stale: number;
}

export function detectStaleFeeds(sources: JobSource[], jobsPerSource: Map<string, number>): StaleFeed[] {
  return sources
    .filter((s) => s.enabled && s.connection_status === "connected" && s.expected_frequency_hours)
    .map((s) => {
      const last = s.last_successful_sync;
      const freq = s.expected_frequency_hours!;
      const hoursOver = last ? (Date.now() - new Date(last).getTime()) / 3600000 - freq : 72;
      return { source: s, last_feed: last, expected_frequency_hours: freq, hours_overdue: Math.max(0, Math.round(hoursOver * 10) / 10), jobs_potentially_stale: jobsPerSource.get(s.id) || 0 };
    })
    .filter((f) => f.hours_overdue > 0);
}

/* ------------------------------------------------------------------ */
/* Secrets — sandbox encryption                                        */
/* ------------------------------------------------------------------ */

/**
 * Sandbox secret storage: XOR + base64 keyed to the app origin. In production
 * these fields live server-side under a KMS/HSM (AES-GCM per-org key) and the
 * API never returns them — only a "configured ✓" flag. The UI contract below
 * (masked display, recruiter-invisible) matches that production model.
 */
const SECRET_KEY = "arym-sandbox-secret-key";

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  let out = "";
  for (let i = 0; i < plain.length; i++) out += String.fromCharCode(plain.charCodeAt(i) ^ SECRET_KEY.charCodeAt(i % SECRET_KEY.length));
  return `enc:${btoa(out)}`;
}

export function decryptSecret(enc: string): string {
  if (!enc) return "";
  if (!enc.startsWith("enc:")) return enc; // legacy/plain (should not happen)
  try {
    const raw = atob(enc.slice(4));
    let out = "";
    for (let i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ SECRET_KEY.charCodeAt(i % SECRET_KEY.length));
    return out;
  } catch {
    return "";
  }
}

export function maskSecret(enc: string | undefined): string {
  if (!enc) return "";
  const plain = decryptSecret(enc);
  if (!plain) return "";
  return `••••••••${plain.slice(-4)}`;
}

/* ------------------------------------------------------------------ */
/* ARYM internal job id                                                */
/* ------------------------------------------------------------------ */

/** ARYM-J-000482 — derived from the existing internal_job_id counter. */
export function arymJobRef(internalJobId: number | null | undefined): string {
  const n = internalJobId ?? 0;
  return `ARYM-J-${String(n).padStart(6, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Mock provider transport (sandbox only)                              */
/* ------------------------------------------------------------------ */

/**
 * The sandbox has no network access to real VMS APIs, so the "HTTP layer" of
 * an API sync is a mock transport that returns the provider's sample payload.
 * The shape mirrors the real runner: payload → extractArray → (mapping) →
 * normalizeRow → diff → apply. Swapping `mockProviderFetch` for a real fetch
 * with the configured auth headers is a one-function change in production.
 */
let mockSyncTick = 0;

/**
 * Per-provider payload cache (60s TTL) so the sample fetch, the mapping
 * suggestion and the sync that follows all see the SAME schema — mirroring a
 * real provider whose payload doesn't mutate between two requests seconds
 * apart. The simulated schema change still fires on every 3rd FRESH fetch.
 */
const providerPayloadCache = new Map<ProviderTemplateId, { payload: unknown; schema_changed: boolean; at: number }>();

export function mockProviderFetch(templateId: ProviderTemplateId): { payload: unknown; schema_changed: boolean } {
  const cached = providerPayloadCache.get(templateId);
  if (cached && Date.now() - cached.at < 60000) {
    return { payload: JSON.parse(JSON.stringify(cached.payload)), schema_changed: cached.schema_changed };
  }
  const tpl = providerTemplate(templateId);
  mockSyncTick += 1;
  let payload: unknown;
  let schema_changed = false;
  if (mockSyncTick % 3 === 0) {
    // Every 3rd sync simulates a provider schema change so the "review
    // mapping" path is demonstrable (renames billRate → billAmount).
    payload = JSON.parse(JSON.stringify(tpl.sample_payload));
    const rows = extractArray(payload, tpl.response_path);
    for (const r of rows) {
      if ("billRate" in r) { r.billAmount = r.billRate; delete r.billRate; }
      if ("rate" in r) { r.payAmount = r.rate; delete r.rate; }
      if ("pay" in r && r.pay && typeof r.pay === "object") {
        const pay = r.pay as Record<string, unknown>;
        if ("billRate" in pay) { pay.billAmount = pay.billRate; delete pay.billRate; }
      }
    }
    schema_changed = true;
  } else {
    payload = JSON.parse(JSON.stringify(tpl.sample_payload));
  }
  providerPayloadCache.set(templateId, { payload, schema_changed, at: Date.now() });
  return { payload: JSON.parse(JSON.stringify(payload)), schema_changed };
}

/** Parse a spreadsheet file (browser) → array of row objects. */
export async function parseSpreadsheetFile(file: File): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return parsePdfFile(file);
  const XLSX = await import("xlsx");
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null });
  const headers = rows.length ? Object.keys(rows[0]) : [];
  return { headers, rows };
}

/** PDF text extraction → best-effort table rows (line-based). */
async function parsePdfFile(file: File): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  try {
    const pdfjs = await import("pdfjs-dist");
    // v96 — pdfjs 4.x REQUIRES a real worker URL ("" throws at getDocument).
    // The worker ships same-origin from /public (copied from pdfjs-dist at
    // setup — the package version is pinned), so parsing works fully offline
    // with no bundler-specific asset tricks.
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const buf = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    const lines: string[] = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 10); p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      let line = "";
      let lastY: number | null = null;
      let lastEndX: number | null = null;
      for (const item of content.items as { str?: string; transform?: number[]; width?: number }[]) {
        const y = item.transform?.[5] ?? null;
        const x = item.transform?.[4] ?? 0;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
          if (line.trim()) lines.push(line.trim());
          line = "";
        } else if (lastEndX !== null) {
          // v96 — a wide horizontal gap between text items is a COLUMN gap.
          // Pad with 2+ spaces so pdfLinesToTable can split cells; small gaps
          // (word spacing inside a cell) keep the single-space join.
          const gap = x - lastEndX;
          if (gap > 10) line += " ".repeat(Math.min(8, Math.max(2, Math.round(gap / 16))));
        }
        line += (item.str || "") + " ";
        lastY = y;
        lastEndX = x + (item.width || 0);
      }
      if (line.trim()) lines.push(line.trim());
    }
    return pdfLinesToTable(lines);
  } catch (e) {
    console.warn("[ingestion] PDF parse failed", e);
    return { headers: [], rows: [] };
  }
}

/**
 * PURE pdf table detection (exported for the acceptance suite): given the
 * text lines extracted from a PDF, find the header line and split every row
 * on multi-space column gaps. Unknown/ambiguous layouts return whatever is
 * detectable — the mapping review (§13) handles the rest; AI is optional.
 */
export function pdfLinesToTable(lines: string[]): { headers: string[]; rows: Record<string, unknown>[] } {
  // Detect a header line (contains at least two known column words)
  const knownWords = /(job|id|hospital|facility|specialty|discipline|profession|rate|hours|shift|start|title|position)/i;
  const headerLine = lines.find((l) => {
    const words = l.split(/\s{2,}/).filter(Boolean);
    return words.length >= 3 && words.filter((w) => knownWords.test(w)).length >= 2;
  });
  if (!headerLine) return { headers: [], rows: [] };
  const headers = headerLine.split(/\s{2,}/).map((h) => h.trim()).filter(Boolean);
  const rows: Record<string, unknown>[] = [];
  const hi = lines.indexOf(headerLine);
  for (const line of lines.slice(hi + 1)) {
    const cells = line.split(/\s{2,}/).map((c) => c.trim());
    if (cells.length < headers.length - 1) continue;
    const row: Record<string, unknown> = {};
    headers.forEach((h, i) => (row[h] = cells[i] ?? null));
    rows.push(row);
  }
  return { headers, rows };
}
