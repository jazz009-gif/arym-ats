/**
 * SANDBOX MOCK ADAPTER — DEVELOPMENT ONLY
 *
 * This is a lightweight in-memory mock that returns the EXACT same
 * response contracts as the FastAPI backend. It contains NO business
 * logic and NO separate database. It exists ONLY so the UI can be
 * visually tested in the sandbox where FastAPI cannot run continuously.
 *
 * In production:
 *   - Set NEXT_PUBLIC_API_BASE_URL to the real FastAPI server URL
 *   - This mock is completely bypassed
 *   - All requests go to FastAPI → PostgreSQL → R2
 *
 * DO NOT add business logic here. DO NOT add a database here.
 * This is static fixture data only.
 */

import { JOB_FIXTURES } from "./jobs-fixture";
import { EXCEL_CANDIDATES } from "./excel-candidates";
// v99 — feed drafts stamp start dates as yyyy-MM-dd
import { format } from "date-fns";
// v104 — the sandbox ingestion core: pure pipeline + mapping registry +
// mock provider scenarios + deduped notifications (production-parity path)
import {
  planFileImport,
  fingerprintOf,
  mappingRecordKey,
  runIngestPipeline,
  previewPipeline,
  rowsToIngestRows,
  simulateApiCall,
  makeNotification,
  pushDeduped,
  deliverNotification,
  recordImportRun,
  migrateIngestionMappings,
  redactFeedsForAdmin,
  API_SCENARIOS,
  EMAIL_SCENARIOS,
  type SandboxMappingRecord,
  type SandboxNotification,
  type ImportRun,
  type ApiScenario,
  type EmailScenario,
} from "./ingestion-sandbox";
import type { IngestRow } from "./ingestion-apply";
import { suggestJobFieldMapping, remapSaved as remapSavedHeaders } from "./ingestion-sandbox";
// direct pure helpers from the shared field map
import { evaluateSavedMapping, jobPayloadFromRow, mappedRowOf } from "./job-field-map";
// v148 — deal-sheet profitability math (pure lib, shared with the tests).
// Every saved deal-sheet record computes its results HERE, server-side, so
// the UI can never persist numbers the backend didn't produce.
import {
  dealCalcResult,
  DEAL_CALC_DEFAULTS,
  type DealCalcInputs,
  type DealCalcResult,
  type DealCostItem,
  type DealCostFrequency,
} from "./deal-calc";
// v104 — engine functions used by the sandbox endpoints (static imports —
// bundled, never require()'d at runtime)
import { extractArray, mockProviderFetch, normalizeRow, parseEmailEvent, providerTemplate } from "./ingestion";
// v110 — PHASE 1 EMAIL INTEGRATION AUTOMATION core (pure — same contract as
// ingestion-sandbox.ts): sources, fixtures, schedule math, 14-point tester
import {
  EMAIL_FIXTURE_META,
  EMAIL_POLL_MINUTES,
  EMAIL_PROVIDER_META,
  FORWARDING_INSTRUCTIONS,
  attachmentHashOf,
  classifyIncoming,
  computeScheduleView,
  makeEmailFixture,
  makeForwardingAddress,
  nextPollAt,
  parseAllowlist,
  parseBodyTable,
  parseStatusEvent,
  redactEmailSource,
  runEmailConfigTests,
  senderMatches,
  type EmailFixtureKind,
  type EmailMessage,
  type EmailProcessSummary,
  type EmailPollMinutes,
  type EmailSourceRecord,
} from "./email-integration";

// ==================== TYPES (match FastAPI Pydantic schemas) ====================

export interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  organization_id: string;
  organization_name: string;
  is_active: boolean;
  /** v164 — password hygiene: when this login's password was last changed
   *  (the super dashboard surfaces the stalest one per organization). */
  last_password_changed_at?: string;
  /** v135 — the user's EFFECTIVE permission map (role matrix + personal
   *  overrides, resolved at login/me/refresh) so the shell can gate the nav
   *  for non-admin roles. Optional — older sessions carry none. */
  permissions?: Record<string, boolean>;
  /** v139 — the SECONDARY ADMIN flag (resolved at login/me/refresh from the
   *  secondaryAdminIds set): routes the user to the ADMIN nav row + the
   *  admin overview dashboard while every tab stays permission-gated.
   *  Optional — older sessions carry none. */
  is_secondary_admin?: boolean;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
}

export interface Candidate {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  /** v48 — "everyone" | "team_only" (manager-created candidates can be team-only) */
  visibility?: string | null;
  profession: string | null;
  specialty: string | null;
  /** Permanent / Travel / Per Diem — what the candidate is looking for */
  looking_for?: string | null;
  secondary_specialty?: string | null;
  years_experience: number | null;
  location: string | null;
  address: string | null;
  state: string | null;
  zipcode: string | null;
  country?: string | null;
  city?: string | null;
  employment_status?: string | null;
  certificates?: string[];
  referral_name?: string | null;
  available_in: string | null;
  availability: string;
  preferred_communication?: string | null;
  requested_time_off?: { from: string; to: string; note?: string | null }[] | null;
  status: string;
  source: string | null;
  job_types: string | null;
  notes: string | null;
  skills: string[];
  has_resume: boolean;
  has_ssn: boolean;
  ssn_last_four: string | null;
  ssn_full: boolean;
  ssn_full_value: string | null;
  has_dl: boolean;
  dl_expiry: string | null;
  has_covid: boolean;
  has_certificate: boolean;
  cert_expiry: string | null;
  has_license: boolean;
  license_expiry: string | null;
  has_references: boolean;
  has_skill_checklist: boolean;
  ai_highlights: string | null;
  highlights_data: string | null;
  experience_data: string | null;
  references_data: string | null;
  education_data: string | null;
  assigned_recruiter_id: string | null;
  /** When the candidate entered THIS recruiter's funnel — drives the funnel numbering (#1, #2, …).
   *  Re-contacting does NOT change it; remove-from-funnel clears it. */
  funnel_added_at?: string | null;
  last_contacted_at: string | null;
  last_contact_method: string | null;
  last_responded_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  contact_logs: any[];
  files: any[];
  submissions: any[];
}

export interface Job {
  id: string;
  internal_job_id?: number | null;
  title: string;
  client: string | null;
  client_id: string | null;
  facility: string | null;
  profession: string | null;
  specialty: string | null;
  description: string | null;
  location: string | null;
  state: string | null;
  /** v72 — facility ZIP code, shown on the location line (jobs table + stage lists) */
  zipcode?: string | null;
  employment_type: string;
  shift: string | null;
  shift_time?: string | null;
  shift_pattern?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  duration_weeks?: number | null;
  gsa_lodging_daily?: number | null;
  gsa_meals_daily?: number | null;
  guaranteed_hours: number | null;
  weekly_pay: number | null;
  bill_rate: number | null;
  duration: string | null;
  openings: number;
  required_experience_years: number | null;
  status: string;
  /** v94 — hot job: "Hot Job" chip + assigned recruiter shown under the status badge */
  is_hot?: boolean | null;
  /** v109 — Posted Date from the client's sheet/feed (the Jobs list shows it
   *  under the Job ID; created_at stays the fallback when the sheet has none) */
  posted_at?: string | null;
  /** v94 — free-text recruiter names (Excel import's Recruiter column) — used when
   *  the job has no assigned_to ids (manager assignment overwrites this). */
  assigned_names?: string[] | null;
  skills: string[];
  organization_id: string;
  /** v54 — the manager who owns this client relationship (the manager dashboard's
   *  Assigned Clients board lists ONLY clients assigned to them) */
  assigned_manager_id?: string | null;
  calculation_inputs: any | null;
  calculation_results: any | null;
  created_at: string;
  updated_at: string;
}

export interface SubmissionNote {
  id: string;
  note: string;
  user_name: string;
  user_role: string;
  created_at: string;
  important?: boolean;
  /** v42 — note category picked by the recruiter: internally_submitted | feedback |
   *  offer | rejected | external_sub (Submitted stage) or an Active/Onboarding type */
  note_type?: string | null;
}

/** Deal-sheet snapshot frozen at submission time — what was saved, by whom. */
export interface DealSheetSnapshot {
  bill_rate: number;
  guaranteed_hours: number;
  w2_hourly: number;
  ot_rate: number;
  ot_hours: number;
  lodging_day: number;
  meals_day: number;
  on_call_rate: number;
  additional_bonus: number;
  bonus_note: string | null;
  /** v154 — "sab jagah see profile me add kro orientation hours": the
   *  orientation setup rides EVERY saved sheet (submissions, see profile,
   *  pipeline, onboarding, placement). */
  orientation_hours: number;
  orientation_pay_rate: number | null;
  orientation_pay_mode: "w2" | "custom";
  weekly_w2: number;
  weekly_travel: number;
  weekly_gross_pay: number;
  gross_profit: number;
  actual_gm: number;
  target_gm: number;
  take_home: number;
}

/** Audit trail entry — who changed the saved deal sheet and what changed. */
export interface DealSheetChange {
  id: string;
  user_name: string;
  user_role: string;
  summary: string;
  created_at: string;
}

export interface Submission {
  id: string;
  candidate_id: string;
  job_id: string;
  stage: string;
  status: string;
  notes: string | null;
  // ATS workflow timeline — recruiter submit → submittal review → AM approve → client feedback
  internal_job_id: number | null;
  activity_notes: SubmissionNote[];
  // Deal sheet saved at submission + audit trail of later changes
  deal_sheet: DealSheetSnapshot | null;
  deal_sheet_saved_by: string | null;
  deal_sheet_saved_at: string | null;
  deal_sheet_changes: DealSheetChange[];
  last_activity_at: string | null;
  created_at: string;
  updated_at: string;
  candidate_name: string;
  candidate_specialty: string | null;
  candidate_location: string | null;
  job_title: string;
  client: string | null;
  job_location: string | null;
  // v82 — the job's FACILITY (the hospital name — the tile shows this, NOT the
  // client) + the job's profession / specialty for the tile's job-info line
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  // Job's start / end date — shown in expanded view
  start_date: string | null;
  end_date: string | null;
  // Onboarding pipeline stage (only on PLACED submissions with a future start date):
  // started_onboarding → not_responding → ready_to_start
  onboarding_stage?: string | null;
  // Compliance completion % (0–100) — how much of the onboarding paperwork pack is done
  compliance_pct?: number | null;
  // FDI packet status — send | waiting | not_received
  fdi_status?: string | null;
  // Placement pipeline stage (only on PLACED submissions already started):
  // first_day → extension → terminated / end_soon → completed → rebook
  placement_stage?: string | null;
  // When the assignment actually ended (termination date or the end date) — starts
  // the candidate's 30-day Inactive timeline in the funnel
  placement_ended_at?: string | null;
  // Extension column on the Placement page: none → requested (recruiter sent it)
  // → approved (client approved). "requested" already disables the Request-extension button.
  extension_status?: "none" | "requested" | "approved" | null;
  // Legacy boolean flag (kept for backward compatibility with older stores)
  extension_requested?: boolean | null;
}

// ==================== FIXTURE DATA ====================

// ===== VMS clients list (admin-controlled; default VMS vendors) =====
// In production, this list comes from admin settings (GET /api/v1/settings).
const VMS_CLIENTS = ["Aya", "HWL", "Medefis", "OSM", "Medical Solutions"];

// v69 — stable VMS client IDs shown under the client name (one stacked cell:
// "Aya" on top, "1329953" below). Any client outside this map gets a
// deterministic 7-digit ID derived from its name so IDs never drift.
const VMS_CLIENT_IDS: Record<string, string> = {
  "Aya": "1329953",
  "OSM": "1463974",
  "HWL": "1417829",
  "Medefis": "1396420",
  "Medical Solutions": "1478331",
};
function clientIdOf(clientName?: string | null): string | null {
  const name = (clientName || "").trim();
  if (!name) return null;
  if (VMS_CLIENT_IDS[name]) return VMS_CLIENT_IDS[name];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 9000000;
  return String(1000000 + h);
}
// v72 — job ZIP codes. Real zips for the well-known cities in the book of
// business; every other city gets a DETERMINISTIC state-correct 5-digit zip
// (first digit = the real USPS region for the state) so the location line can
// always show "City, ST 12345" and the value never drifts between reloads.
const CITY_ZIPS: Record<string, string> = {
  "Albuquerque": "87102", "Anchorage": "99501", "Birmingham": "35203", "Carlsbad": "88220",
  "Casper": "82601", "Cheyenne": "82001", "Citrus Heights": "95610", "Dallas": "75201",
  "Eugene": "97401", "Fulda": "56131", "Gig Harbor": "98332", "Grants": "87020",
  "Hertford": "27944", "Hollister": "95023", "Idaho Falls": "83402", "Jamaica Plain": "02130",
  "Kennewick": "99336", "Kilgore": "75662", "La Jara": "81110", "Laconia": "03246",
  "Las Vegas": "89101", "Lincoln": "68508", "Lompoc": "93436", "Longmont": "80501",
  "Madison": "53703", "Marquette": "49855", "New Bedford": "02740", "New Ulm": "56073",
  "Ogallala": "69153", "Oklahoma City": "73102", "Payson": "85541", "Pueblo": "81003",
  "Puyallup": "98371", "Red Bluff": "96080", "Roswell": "88201", "Sacramento": "95814",
  "Santa Fe": "87501", "Santa Rosa": "95404", "Shreveport": "71101", "Sierra Vista": "85635",
  "Skowhegan": "04976", "Sulphur": "70663", "Tahoka": "79373", "Tulare": "93274",
  "Turlock": "95380", "Utqiagvik": "99723", "Waco": "76701", "West Palm Beach": "33401",
  "Windom": "56101", "Winnfield": "71483", "Wolfeboro": "03894", "Ypsilanti": "48197",
  "Big Sandy": "59520", "Cresco": "52136", "Courtland": "23837", "Sheridan": "82801",
};
// USPS ZIP first digit by state — keeps the fallback zips region-correct.
const STATE_ZIP_FIRST: Record<string, string> = {
  CT: "0", MA: "0", ME: "0", NH: "0", NJ: "0", NY: "0", RI: "0", VT: "0", PR: "0",
  DE: "1", PA: "1",
  DC: "2", MD: "2", NC: "2", SC: "2", VA: "2", WV: "2",
  AL: "3", FL: "3", GA: "3", MS: "3", TN: "3",
  IN: "4", KY: "4", MI: "4", OH: "4",
  IA: "5", MN: "5", MT: "5", ND: "5", SD: "5", WI: "5",
  IL: "6", KS: "6", MO: "6", NE: "6",
  AR: "7", LA: "7", OK: "7", TX: "7",
  AZ: "8", CO: "8", ID: "8", NM: "8", NV: "8", UT: "8", WY: "8",
  AK: "9", CA: "9", HI: "9", OR: "9", WA: "9",
};
function zipForLocation(location?: string | null, state?: string | null): string | null {
  const loc = (location || "").trim();
  if (!loc) return null;
  const city = loc.split(",")[0].trim();
  if (!city) return null;
  const known = CITY_ZIPS[city] || CITY_ZIPS[city.replace(/\b\w/g, (c) => c.toUpperCase())];
  if (known) return known;
  const st = ((state || loc.split(",")[1] || "").trim().toUpperCase());
  const first = STATE_ZIP_FIRST[st] || "1";
  let h = 0;
  for (let i = 0; i < city.length; i++) h = (h * 33 + city.charCodeAt(i)) % 9000;
  return first + String(1000 + h);
}

/** Every client the admin added (the VMS book of business) — the stage-list
 *  Client filter lists ALL of them, not just the ones with live pipeline. */
function allClientNames(): string[] {
  const set = new Set<string>(VMS_CLIENTS);
  mockJobs.forEach((j) => { const c = (j.client || "").trim(); if (c) set.add(c); });
  return [...set].sort((a, b) => a.localeCompare(b));
}
/** v69 — split a comma-separated query param into a clean array (hoisted, so
 *  every list endpoint can use it before its local helpers). */
function csv0(v?: string): string[] {
  return v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

/** Submission workflow stages — the 6-stage pipeline the user described:
 *  Internally Submitted (recruiter side: NEW / REVIEW) → Externally Submitted
 *  (2nd stage — profile sent to the client: APPROVED) → Client Feedback →
 *  Interview → Offer → Rejected (client passed). PLACED = hired. */
export const STAGE_LABELS: Record<string, string> = {
  NEW: "Internally Submitted",
  REVIEW: "Internally Submitted",
  APPROVED: "Externally Submitted",
  FEEDBACK: "Client Feedback",
  INTERVIEW: "Interview",
  OFFER: "Offer",
  PLACED: "Placed",
  REJECTED: "Rejected",
};

// Default target gross-margin % for the recommended pay package.
// Single knob — admin settings will drive this per-org in production.
const TARGET_GM_DEFAULT = 20;

/** Deal-sheet recommended package gross — EXACTLY the same math as dealSheet(),
 *  so the jobs-list row and the expanded deal sheet always show the SAME number
 *  (never BR × hours; always the calculated pay-package gross). */
function calcRecommendedGross(
  billRate: number | null | undefined,
  hours: number | null | undefined,
  lodging: number,
  meals: number,
): number {
  const h = hours || 36;
  const weeklyBill = (billRate || 0) * h;
  const stipendWeekly = (lodging + meals) * 7;
  const recW2 = Math.max(8, Math.round(((weeklyBill * (1 - TARGET_GM_DEFAULT / 100) - stipendWeekly) / Math.max(h, 1)) * 100) / 100);
  return Math.round(recW2 * h + stipendWeekly);
}

/** v101 — the weekly gross a FRESHLY imported job shows on the Jobs list —
 *  EXACTLY the math jobs.create runs (GSA lodging/meals by state + the same
 *  package formula). Exported for the Excel-mapping preview so the preview
 *  row looks identical to the row that will land in the list. */
export function importedWeeklyGrossOf(
  state: string | null | undefined,
  billRate: number | null | undefined,
  hours: number | null | undefined,
): number {
  const gsa = GSA_BY_STATE[(state || "").toUpperCase()] || { lodging: 110, meals: 76 };
  return calcRecommendedGross(billRate, hours, gsa.lodging, gsa.meals);
}

/** Core weekly deal math — shared by dealSheet(), the submission snapshot builder
 *  and updateDealSheet(), so every number in the app uses the SAME formula. */
function computeDealResult(
  billRate: number, hours: number,
  w2: number, otRate: number, otHours: number,
  lodging: number, meals: number,
  onCall = 0, callBack = 0, addBonus = 0,
) {
  const weeklyBill = billRate * hours;
  const weeklyW2 = w2 * hours;
  const weeklyOt = otRate * otHours;
  const weeklyLodging = lodging * 7;
  const weeklyMeals = meals * 7;
  const grossPay = weeklyW2 + weeklyOt + weeklyLodging + weeklyMeals + onCall + callBack + addBonus;
  const grossProfit = weeklyBill - grossPay;
  const gm = weeklyBill > 0 ? (grossProfit / weeklyBill) * 100 : 0;
  const takeHome = Math.round(weeklyW2 * 0.78 + weeklyLodging + weeklyMeals);
  return {
    weekly_bill: Math.round(weeklyBill),
    weekly_w2: Math.round(weeklyW2),
    weekly_ot: Math.round(weeklyOt),
    weekly_lodging: Math.round(weeklyLodging),
    weekly_meals: Math.round(weeklyMeals),
    weekly_travel: Math.round(weeklyLodging + weeklyMeals),
    weekly_on_call: Math.round(onCall),
    weekly_call_back: Math.round(callBack),
    additional_bonus: Math.round(addBonus),
    weekly_gross_pay: Math.round(grossPay),
    gross_profit: Math.round(grossProfit),
    actual_gm: Math.round(gm * 10) / 10,
    target_gm: TARGET_GM_DEFAULT,
    achieved: gm >= TARGET_GM_DEFAULT,
    errors: [],
    warnings: [],
    take_home: takeHome,
  };
}

/** Deal-sheet snapshot for a submission — frozen copy of the job's recommended
 *  package (optionally with an overridden W-2 to reflect later edits). */
function buildDealSnapshot(j: Job, w2Override?: number): DealSheetSnapshot {
  const lodgingMax = j.gsa_lodging_daily ?? 110;
  const mealsMax = j.gsa_meals_daily ?? 76;
  const hours = j.guaranteed_hours || 36;
  const br = j.bill_rate || 80;
  const weeklyBill = br * hours;
  const stipendWeekly = (lodgingMax + mealsMax) * 7;
  const recW2 = Math.max(8, Math.round(((weeklyBill * (1 - TARGET_GM_DEFAULT / 100) - stipendWeekly) / Math.max(hours, 1)) * 100) / 100);
  const otRate = Math.round(recW2 * 1.5 * 100) / 100;
  const w2 = w2Override ?? recW2;
  const r = computeDealResult(br, hours, w2, otRate, 0, lodgingMax, mealsMax);
  // v154 — the org's orientation setup freezes INTO the snapshot (the sheets
  // show it everywhere; the recruiter edits the hours on the saved sheet).
  const _org154 = getDealSheetSettings();
  return {
    bill_rate: br, guaranteed_hours: hours,
    w2_hourly: w2, ot_rate: otRate, ot_hours: 0,
    lodging_day: lodgingMax, meals_day: mealsMax,
    on_call_rate: 0, additional_bonus: 0, bonus_note: null,
    orientation_hours: _org154.orientation_hours_default || 0,
    orientation_pay_rate: _org154.orientation_pay_mode === "custom" ? (_org154.orientation_pay_rate ?? null) : null,
    orientation_pay_mode: _org154.orientation_pay_mode || "w2",
    weekly_w2: r.weekly_w2, weekly_travel: r.weekly_travel,
    weekly_gross_pay: r.weekly_gross_pay, gross_profit: r.gross_profit,
    actual_gm: r.actual_gm, target_gm: r.target_gm, take_home: r.take_home,
  };
}

let _id = 0;
const uid = () => `mock-${++_id}`;

const NOW = new Date().toISOString();
const NOW_MS = Date.now();
const DAY_MS = 86400000;
/** ISO timestamp `days` ago — used to stagger fixture timelines. */
const ago = (days: number) => new Date(NOW_MS - days * DAY_MS).toISOString();
/** ISO timestamp `hrs` hours ago — notification seeds stay inside the 3-day window. */
const agoHrs = (hrs: number) => new Date(NOW_MS - hrs * 3600000).toISOString();
/** ISO timestamp `mins` minutes ago. */
const agoMin = (mins: number) => new Date(NOW_MS - mins * 60000).toISOString();

const ORG_ID = "org-001";
const ADMIN_ID = "user-admin";
const RECRUITER_ID = "user-recruiter";

const mockUsers: Record<string, AuthUser> = {
  "admin@example.com": {
    id: ADMIN_ID, email: "admin@example.com", first_name: "Admin", last_name: "User",
    role: "admin", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
    last_password_changed_at: agoHrs(24 * 38),
  },
  "recruiter@example.com": {
    id: RECRUITER_ID, email: "recruiter@example.com", first_name: "Riya", last_name: "Recruiter",
    role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
    last_password_changed_at: agoHrs(24 * 76),
  },
  // v89 — the SUPER ADMIN (4th role, platform level). Sits ABOVE the org admin:
  // manages multiple organizations, their admins and the platform trail.
  // ADDITIVE — admin / manager / recruiter log in exactly as before.
  "superadmin@example.com": {
    id: "user-superadmin", email: "superadmin@example.com", first_name: "Super", last_name: "Admin",
    role: "superadmin", organization_id: "platform", organization_name: "ATS Platform HQ", is_active: true,
  },
};

const candidateNames = [
  { fn: "Aisha", ln: "Khan", em: "aisha.khan@example.com", prof: "RN", sp: "ICU", yrs: 6, loc: "Los Angeles", state: "CA", zip: "90001", ai: "2 weeks", src: "LinkedIn", av: "Morning", lf: "Travel", pc: "Call" },
  { fn: "Rohit", ln: "Sharma", em: "rohit.sharma@example.com", prof: "RN", sp: "ER", yrs: 4, loc: "Austin", state: "TX", zip: "73301", ai: "immediately", src: "Referral", av: "Evening", lf: "Travel", pc: "Text" },
  { fn: "Priya", ln: "Nair", em: "priya.nair@example.com", prof: "Allied", sp: "Surgical Tech", yrs: 8, loc: "Seattle", state: "WA", zip: "98101", ai: "1 month", src: "Job Board", av: "Morning", lf: "Permanent", pc: "Email" },
  { fn: "Mohit", ln: "Verma", em: "mohit.verma@example.com", prof: "Allied", sp: "X-Ray Tech", yrs: 5, loc: "New York", state: "NY", zip: "10001", ai: "immediately", src: "Indeed", av: "Afternoon", lf: "Travel", pc: "Call" },
  { fn: "Sneha", ln: "Patel", em: "sneha.patel@example.com", prof: "Allied", sp: "Physical Therapist", yrs: 3, loc: "Miami", state: "FL", zip: "33101", ai: "2 weeks", src: "LinkedIn", av: "Morning", lf: "Per Diem", pc: "Text" },
  { fn: "Arjun", ln: "Reddy", em: "arjun.reddy@example.com", prof: "RN", sp: "ICU", yrs: 10, loc: "Chicago", state: "IL", zip: "60601", ai: "3 months", src: "TNS", av: "Evening", lf: "Travel", pc: "Call" },
  { fn: "Karan", ln: "Mehta", em: "karan.mehta@example.com", prof: "Allied", sp: "Occupational Therapist", yrs: 2, loc: "Denver", state: "CO", zip: "80202", ai: "immediately", src: "CareerBuilder", av: "Afternoon", lf: "Permanent", pc: "Email" },
  { fn: "Maria", ln: "Garcia", em: "maria.garcia@example.com", prof: "LPN/LVN", sp: "MedSurg", yrs: 5, loc: "Houston", state: "TX", zip: "77002", ai: "2 weeks", src: "Referral", av: "Morning", lf: "Travel", pc: "Call" },
  { fn: "David", ln: "Wilson", em: "david.wilson@example.com", prof: "RN", sp: "OR", yrs: 9, loc: "Atlanta", state: "GA", zip: "30301", ai: "immediately", src: "Indeed", av: "Afternoon", lf: "Travel", pc: "Text" },
  { fn: "Anjali", ln: "Desai", em: "anjali.desai@example.com", prof: "Non-IT", sp: "Medical Coder", yrs: 4, loc: "Boston", state: "MA", zip: "02101", ai: "2 weeks", src: "Direct", av: "Morning", lf: "Permanent", pc: "Call" },
  // ===== Funnel seeds — 12 candidates Riya has contacted & is working with (12/500) =====
  // cda = created days ago (funnel clock + "new leads" demo); contact history below flips them into the funnel
  { fn: "Sarah", ln: "Mitchell", em: "sarah.mitchell@example.com", prof: "RN", sp: "ICU", yrs: 7, loc: "Phoenix", state: "AZ", zip: "85001", ai: "2 weeks", src: "LinkedIn", av: "Morning", lf: "Travel", pc: "Call", cda: 6 },
  { fn: "James", ln: "Carter", em: "james.carter@example.com", prof: "RN", sp: "ER", yrs: 5, loc: "Dallas", state: "TX", zip: "75201", ai: "immediately", src: "Indeed", av: "Evening", lf: "Travel", pc: "Text", cda: 5 },
  { fn: "Laura", ln: "Kim", em: "laura.kim@example.com", prof: "Allied", sp: "Physical Therapist", yrs: 6, loc: "San Diego", state: "CA", zip: "92101", ai: "1 month", src: "Referral", av: "Afternoon", lf: "Permanent", pc: "Email", cda: 4 },
  { fn: "Daniel", ln: "Lopez", em: "daniel.lopez@example.com", prof: "LPN/LVN", sp: "LTC", yrs: 3, loc: "Albuquerque", state: "NM", zip: "87101", ai: "2 weeks", src: "Job Board", av: "Morning", lf: "Per Diem", pc: "Call", cda: 8 },
  { fn: "Emily", ln: "Chen", em: "emily.chen@example.com", prof: "RN", sp: "MedSurg", yrs: 4, loc: "Columbus", state: "OH", zip: "43201", ai: "immediately", src: "Indeed", av: "Morning", lf: "Travel", pc: "Text", cda: 0 },
  { fn: "Michael", ln: "Brown", em: "michael.brown@example.com", prof: "Allied", sp: "Respiratory Therapist", yrs: 8, loc: "Charlotte", state: "NC", zip: "28201", ai: "1 month", src: "CareerBuilder", av: "Afternoon", lf: "Travel", pc: "Call", cda: 0 },
  { fn: "Jessica", ln: "Taylor", em: "jessica.taylor@example.com", prof: "RN", sp: "PCU", yrs: 6, loc: "Nashville", state: "TN", zip: "37201", ai: "2 weeks", src: "LinkedIn", av: "Evening", lf: "Travel", pc: "Call", cda: 11 },
  { fn: "Robert", ln: "White", em: "robert.white@example.com", prof: "LPN/LVN", sp: "Home Health", yrs: 9, loc: "Kansas City", state: "MO", zip: "64101", ai: "3 months", src: "TNS", av: "Morning", lf: "Permanent", pc: "Email", cda: 11 },
  { fn: "Amanda", ln: "Foster", em: "amanda.foster@example.com", prof: "RN", sp: "NICU", yrs: 11, loc: "Portland", state: "OR", zip: "97201", ai: "1 month", src: "Referral", av: "Night", lf: "Travel", pc: "Call", cda: 16 },
  { fn: "Kevin", ln: "Patel", em: "kevin.patel@example.com", prof: "Allied", sp: "SLP", yrs: 5, loc: "Houston", state: "TX", zip: "77002", ai: "2 weeks", src: "Indeed", av: "Afternoon", lf: "Travel", pc: "Text", cda: 14 },
  { fn: "Nicole", ln: "Adams", em: "nicole.adams@example.com", prof: "RN", sp: "Telemetry", yrs: 7, loc: "Detroit", state: "MI", zip: "48201", ai: "immediately", src: "Direct", av: "Evening", lf: "Per Diem", pc: "Call", cda: 20 },
  { fn: "Brian", ln: "Turner", em: "brian.turner@example.com", prof: "Allied", sp: "CT Tech", yrs: 4, loc: "Denver", state: "CO", zip: "80202", ai: "2 weeks", src: "Job Board", av: "Morning", lf: "Travel", pc: "Email", cda: 12 },
];

// ===== Outreach history per candidate — powers the Activities timeline =====
// [method, outcome, note, user, daysAgo]
// ===== v41: THE WORKING SET IS 5 CANDIDATES — every note/activity fully synced =====
// cand-1 Aisha (ACTIVE placement) · cand-2 Rohit + cand-3 Priya (ONBOARDING)
// cand-5 Sneha (SUBMITTED) · cand-8 Maria (FUNNEL). Everyone else stays an
// untouched pool candidate — no half-linked notes anywhere.
const CONTACT_HISTORY: Record<string, Array<[string, string | null, string, string, number]>> = {
  // cand-1 Aisha Khan — ACTIVE on assignment (started 21d ago); last recruiter
  // touchpoint 16d ago (drives the touchbase suggestion); timesheet note lands on
  // the placement submission from the compliance side (2d ago).
  "cand-1": [
    ["call", "connected", "Discussed travel ICU opportunities — very interested, available in 2 weeks.", "Riya Recruiter", 34],
    ["email", "sent", "Sent 3 matching ICU travel jobs with pay packages.", "Riya Recruiter", 33],
    ["note", null, "Candidate prefers night shifts, open to travel in CA and TX.", "Riya Recruiter", 31],
    ["call", "connected", "Interview prep done — she is confident about Riverside's ICU unit.", "Riya Recruiter", 26],
    ["call", "connected", "Week-1 check-in — settling in well, unit is happy with her.", "Riya Recruiter", 16],
  ],
  // cand-2 Rohit Sharma — ONBOARDING, starts in 5d, NOT RESPONDING (call/text silent
  // since Monday) + BG check came back with a discrepancy (compliance note on the submission).
  // v43 — the chase attempts are documented as NOTES (attempt-worded → last contacted
  // only, never "last responded"); bare attempts would be silent anyway.
  "cand-2": [
    ["call", "connected", "Discussed ER travel contract in Austin. Asked for job details by email.", "Riya Recruiter", 15],
    ["email", "sent", "Shared the ER travel job with the pay package.", "Riya Recruiter", 14],
    ["call", "connected", "Offer walk-through done — he accepted, start date confirmed.", "Riya Recruiter", 9],
    ["note", null, "Onboarding chase — no answer, not picking up since Monday.", "Riya Recruiter", 1],
    ["sms", "sent", "Texted him the pending onboarding checklist — no reply.", "Riya Recruiter", 0.5],
  ],
  // cand-3 Priya Nair — ONBOARDING, starts in 9d, license verification hit at the board
  // (compliance note on the submission).
  "cand-3": [
    ["call", "connected", "Called back — interested in travel surgical tech positions.", "Riya Recruiter", 23],
    ["email", "sent", "Sent submittal package preview for review.", "Riya Recruiter", 11],
    ["call", "connected", "Offer accepted — she is excited about the facility.", "Riya Recruiter", 8],
  ],
  // cand-5 Sneha Patel — SUBMITTED, interviewed yesterday, client decision expected this week.
  "cand-5": [
    ["call", "connected", "Spoke about PT travel contract — available in 2 weeks.", "Riya Recruiter", 21],
    ["note", null, "Wants Midwest locations only, prefers 5x8 shifts.", "Riya Recruiter", 20],
    ["call", "connected", "Interview prep call done — shared facility details.", "Riya Recruiter", 2],
  ],
  // cand-8 Maria Garcia — FUNNEL. Replied 6d ago (interested), then went quiet:
  // recruiter texted 3d ago + called 1.2d ago with NO response since (24h+ unanswered
  // → the "follow up or clean up" AI rec). Her notes carry the classic funnel
  // situations: docs missing, RTR pending, pay gap, no matching job, referral given.
  // v43 — pre-connection attempts (no answer / voicemail before she ever replied)
  // are dropped: they never happened in the story the timeline tells.
  "cand-8": [
    ["call", "connected", "Discussed LTC travel contract — very interested, asked for details by text.", "Riya Recruiter", 6],
    ["note", null, "She sent her license and BLS — rest of the compliance docs still missing.", "Riya Recruiter", 5],
    ["note", null, "She is asking $6/hr more than the bill rate — pay gap to close.", "Riya Recruiter", 4.5],
    ["note", null, "RTR not sent yet — waiting on the rate terms sheet from the client.", "Riya Recruiter", 4],
    ["note", null, "No matching LPN job in Houston right now — checking other branches.", "Riya Recruiter", 3.5],
    ["note", null, "She referred her coworker Sarah (LPN, Dallas) — a warm lead to call.", "Riya Recruiter", 2.5],
    ["sms", "sent", "Texted her two LPN contracts with pay details.", "Riya Recruiter", 3],
    ["note", null, "Follow-up call — still no answer.", "Riya Recruiter", 1.2],
  ],
};

let mockCandidates: Candidate[] = candidateNames.map((c, i) => {
  const cid = `cand-${i + 1}`;
  const history = CONTACT_HISTORY[cid] || [];
  const contact_logs = history.map((h, k) => ({
    id: `cl-${i + 1}-${k + 1}`, method: h[0], outcome: h[1], note: h[2],
    user_name: h[3], created_at: ago(h[4]),
    // Mark the second-to-last contact log as important so the new "important" feature has a demo entry
    important: (cid === "cand-1" && k === history.length - 2),
  }));
  const lastLog = contact_logs.length ? contact_logs[contact_logs.length - 1] : null;
  const lastResponse = [...contact_logs].reverse().find((l) => l.outcome === "connected" || l.outcome === "replied") || null;
  return {
  id: cid,
  first_name: c.fn,
  last_name: c.ln,
  email: c.em,
  phone: `+1-555-000-${String(1000 + i).slice(-4)}`,
  profession: c.prof,
  specialty: c.sp,
  looking_for: (c as any).lf || null,
  secondary_specialty: null,
  years_experience: c.yrs,
  location: c.loc,
  address: null,
  state: c.state,
  zipcode: (c as any).zip || null,
  available_in: c.ai,
  availability: (c as any).av || "Morning",
  preferred_communication: (c as any).pc || "Call",
  requested_time_off: null,
  status: "available",
  source: c.src,
  job_types: "permanent,travel",
  notes: null,
  skills: [c.sp, "BLS", "ACLS"],
  has_resume: i < 3 || [10, 12, 18].includes(i),
  has_ssn: false,
  ssn_last_four: null,
  ssn_full: false,
  ssn_full_value: null,
  has_dl: false,
  dl_expiry: null,
  has_covid: false,
  has_certificate: false,
  cert_expiry: null,
  has_license: false,
  license_expiry: null,
  has_references: false,
  has_skill_checklist: false,
  ai_highlights: null,
  highlights_data: null,
  experience_data: null,
  references_data: null,
  education_data: null,
  assigned_recruiter_id: null,
  funnel_added_at: null,
  last_contacted_at: lastLog ? lastLog.created_at : null,
  last_contact_method: lastLog ? lastLog.method : null,
  last_responded_at: lastResponse ? lastResponse.created_at : null,
  created_by: i % 2 === 0 ? "Admin User" : "Riya Recruiter",
  created_at: ago((c as any).cda ?? 30 - i * 2),
  updated_at: ago((c as any).cda ?? 30 - i * 2),
  contact_logs,
  files: [],
  submissions: [],
  };
});

// ===== Funnel seeds — v41: the WHOLE working set is 5 candidates =====
// status "assigned" + assigned_recruiter_id = in that recruiter's pipeline.
// profile_completion / profile_updated_at powers the funnel table's Profile % column.
const FUNNEL_IDS = ["cand-1", "cand-2", "cand-3", "cand-5", "cand-8"];
const FUNNEL_PROFILE_PCT: Record<string, number> = {
  "cand-1": 92, "cand-2": 74, "cand-3": 68, "cand-5": 81, "cand-8": 57,
};
mockCandidates.forEach((c) => {
  if (FUNNEL_IDS.includes(c.id)) {
    c.status = "assigned";
    c.assigned_recruiter_id = RECRUITER_ID;
    c.created_by = "Riya Recruiter";
    // Funnel numbering: entry order = first time the recruiter contacted them
    c.funnel_added_at = c.contact_logs?.length ? c.contact_logs[0].created_at : c.created_at;
    (c as any).profile_completion = FUNNEL_PROFILE_PCT[c.id] ?? 50;
    (c as any).profile_updated_at = c.last_contacted_at;
  }
});

// ===== Lead-sheet candidates (Sarim Data NY AZ.xlsx — 1788 imported leads) =====
// Freshly imported: status "available", never contacted (no contact logs, no funnel entry),
// spread over the last ~90 days. Mock phones are deterministic per index (NY 646 / AZ 520).
mockCandidates.push(
  ...EXCEL_CANDIDATES.map((row, i) => {
    const [name, email, prof, sp, state, loc, src, facility, shift, daysAgo] = row;
    const parts = name.trim().split(/\s+/);
    const first = parts[0] || name;
    const last = parts.slice(1).join(" ");
    const area = state === "AZ" ? "520" : "646";
    const n = 1000 + (i * 7717) % 9000;
    const phone = `+1-${area}-${String(Math.floor(n / 100)).padStart(3, "0")}-${String(n % 100).padStart(2, "0")}${String((i * 13) % 90 + 10)}`;
    const av = /night/i.test(shift) ? "Night" : /pm|7:00 p|11:|12:/i.test(shift) ? "Evening" : "Morning";
    return {
      id: `ecand-${i + 1}`,
      first_name: first,
      last_name: last,
      email: email || `lead${i + 1}@lead-sheet.local`,
      phone,
      profession: prof,
      specialty: sp,
      looking_for: "Travel",
      secondary_specialty: null,
      years_experience: (i % 15) + 1,
      location: loc,
      address: null,
      state,
      zipcode: null,
      available_in: "2 weeks",
      availability: av,
      preferred_communication: "Call",
      requested_time_off: null,
      status: "available",
      source: src,
      job_types: "travel",
      // Where the lead came from — the facility + shift from the client's sheet
      notes: `Lead sheet import — ${facility}${shift ? ` • shift: ${shift}` : ""}`,
      skills: [sp, "BLS"],
      has_resume: i % 4 === 0,
      has_ssn: false,
      ssn_last_four: null,
      ssn_full: false,
      ssn_full_value: null,
      has_dl: false,
      dl_expiry: null,
      has_covid: false,
      has_certificate: false,
      cert_expiry: null,
      has_license: false,
      license_expiry: null,
      has_references: false,
      has_skill_checklist: false,
      ai_highlights: null,
      highlights_data: null,
      experience_data: null,
      references_data: null,
      education_data: null,
      assigned_recruiter_id: null,
      funnel_added_at: null,
      last_contacted_at: null,
      last_contact_method: null,
      last_responded_at: null,
      created_by: "Admin User",
      created_at: ago(daysAgo),
      updated_at: ago(daysAgo),
      contact_logs: [],
      files: [],
      submissions: [],
    } as Candidate;
  })
);

// ===== Funnel category helpers (single source of truth — dashboard + funnel list) =====
/** Funnel timeline: how many days a candidate stays in the funnel after their LAST
 *  REPLY. v43 — the clock resets ONLY when the candidate responds (a mere call /
 *  email / SMS attempt or a note does NOT extend it — "funnel ki timing last
 *  responded se hi update ho"). Never-responded candidates count from the day
 *  they entered the funnel. Default 10 days — the ADMIN decides how many to keep. */
const FUNNEL_WINDOW_DEFAULT = 10;
let _funnelWindowDays = FUNNEL_WINDOW_DEFAULT;
if (typeof window !== "undefined") {
  const saved = Number(window.localStorage.getItem("ats_funnel_window_days"));
  if (saved >= 2 && saved <= 60) _funnelWindowDays = saved;
}
export function getFunnelWindowDays(): number {
  // v152 — the "Funnel — days" the admin set in Pipeline days DRIVES the
  // funnel window; a legacy dedicated-store value (≠ default) still wins.
  if (_funnelWindowDays !== FUNNEL_WINDOW_DEFAULT) return _funnelWindowDays;
  const fd = Number(_commsTemplates.stage_days?.funnel);
  if (Number.isFinite(fd) && fd >= 2 && fd <= 60) return Math.round(fd);
  return FUNNEL_WINDOW_DEFAULT;
}
export function setFunnelWindowDays(days: number): number {
  const d = Math.round(days);
  _funnelWindowDays = Number.isFinite(d) && d > 0 ? Math.max(2, Math.min(60, d)) : FUNNEL_WINDOW_DEFAULT;
  if (typeof window !== "undefined") window.localStorage.setItem("ats_funnel_window_days", String(_funnelWindowDays));
  return _funnelWindowDays;
}
/** Max candidates a recruiter can keep in their funnel — admin-configurable (default 500). */
const FUNNEL_LIMIT_DEFAULT = 500;
let _funnelLimit = FUNNEL_LIMIT_DEFAULT;
if (typeof window !== "undefined") {
  const savedLimit = Number(window.localStorage.getItem("ats_funnel_limit"));
  if (savedLimit >= 1 && savedLimit <= 5000) _funnelLimit = savedLimit;
}
export function getFunnelLimit(): number {
  return _funnelLimit;
}
export function setFunnelLimit(n: number): number {
  const d = Math.round(n);
  _funnelLimit = Number.isFinite(d) && d > 0 ? Math.max(1, Math.min(5000, d)) : FUNNEL_LIMIT_DEFAULT;
  if (typeof window !== "undefined") window.localStorage.setItem("ats_funnel_limit", String(_funnelLimit));
  return _funnelLimit;
}

/** v145 — admin-configurable outreach templates + pipeline stage target days.
 *  Saved in Settings → "Templates & Pipeline" (admin only). The email dialog
 *  merges the email / offer templates into its dropdown, the SMS dialog
 *  prefills from the message template. Empty string = not set — the dialogs
 *  fall back to their own built-in defaults. */
export interface CommsTemplates {
  email_template: string;
  offer_email_template: string;
  /** v150 — the termination email joins the panel on the Deal Sheets page
   *  ("email template for offer, for termination … iss page me"). */
  termination_email_template: string;
  message_template: string;
  facebook_template: string;
  followup_template: string;
  interview_template: string;
  /** Target days a candidate should sit in each pipeline stage (key = stage key). */
  stage_days: Record<string, number>;
  /** v152 — "add template ka bhi option dena": admin-built templates beyond
   *  the built-ins (the panel's dropdown lists them beside the fixed four). */
  custom_templates: { key: string; label: string; body: string }[];
}

const COMMS_TEMPLATES_DEFAULT: CommsTemplates = {
  email_template: "",
  offer_email_template: "",
  termination_email_template: "",
  message_template: "",
  facebook_template: "",
  followup_template: "",
  interview_template: "",
  stage_days: {},
  custom_templates: [],
};

function loadCommsTemplates(): CommsTemplates {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("ats_comms_templates");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...COMMS_TEMPLATES_DEFAULT, ...parsed,
          stage_days: { ...(parsed.stage_days || {}) },
          custom_templates: sanitizeCustomTemplates(parsed.custom_templates),
        };
      }
    } catch { /* corrupted save — fall back to defaults */ }
  }
  return { ...COMMS_TEMPLATES_DEFAULT, stage_days: {}, custom_templates: [] };
}
let _commsTemplates: CommsTemplates = loadCommsTemplates();

/** v152 — custom templates sanitize: key/label strings (label ≤ 60), body a
 *  string, duplicates collapse on the key, garbage entries dropped. */
function sanitizeCustomTemplates(raw: any): { key: string; label: string; body: string }[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: { key: string; label: string; body: string }[] = [];
  for (const t of raw) {
    const key = String(t?.key || "").trim().slice(0, 80);
    const label = String(t?.label || "").trim().slice(0, 60);
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label, body: String(t?.body ?? "") });
  }
  return out;
}

export function getCommsTemplates(): CommsTemplates {
  return _commsTemplates;
}

export function setCommsTemplates(next: Partial<CommsTemplates>): CommsTemplates {
  _commsTemplates = {
    ...COMMS_TEMPLATES_DEFAULT,
    ..._commsTemplates,
    ...next,
    stage_days: { ..._commsTemplates.stage_days, ...(next.stage_days || {}) },
    custom_templates: sanitizeCustomTemplates(next.custom_templates ?? _commsTemplates.custom_templates),
  };
  if (typeof window !== "undefined") window.localStorage.setItem("ats_comms_templates", JSON.stringify(_commsTemplates));
  return _commsTemplates;
}

/** v150 — a TRUE reset: setCommsTemplates MERGES stage_days, so an empty
 *  object can never clear old keys (bun runs every test file in ONE process
 *  and the v150 comms tests must not leak into the v145 defaults test). The
 *  tests restore through this; a future "reset to defaults" action can call
 *  the same thing. */
export function resetCommsTemplates(): CommsTemplates {
  _commsTemplates = { ...COMMS_TEMPLATES_DEFAULT, stage_days: {} };
  if (typeof window !== "undefined") window.localStorage.setItem("ats_comms_templates", JSON.stringify(_commsTemplates));
  return _commsTemplates;
}

/** v153 — U.S. State Minimum Wage Rates (2026) — the user's table, seeded as
 *  the per-state wage table's starting point ($/hr). Where a state lists
 *  several regional rates the HIGHEST is used as the strict compliance floor
 *  (NY 17.00 NYC/LI/WC · OR 16.80 Portland Metro); federal-FLSA states sit at
 *  7.25. Admin-editable — the panel's "State minimum wages" list edits it. */
export const STATE_MIN_WAGES_2026: Record<string, number> = {
  DC: 18.4, WA: 17.13, NY: 17.0, CT: 16.94, CA: 16.9, OR: 16.8, HI: 16.0, RI: 16.0,
  NJ: 15.92, CO: 15.16, AZ: 15.15, ME: 15.1, DE: 15.0, FL: 15.0, IL: 15.0, MD: 15.0,
  MA: 15.0, MO: 15.0, NE: 15.0, VT: 14.42, AK: 14.0, MI: 13.73, VA: 12.77, NV: 12.0,
  NM: 12.0, SD: 11.85, MN: 11.41, AR: 11.0, OH: 11.0, MT: 10.85, WV: 8.75, AL: 7.25,
  GA: 7.25, ID: 7.25, IN: 7.25, IA: 7.25, KS: 7.25, KY: 7.25, LA: 7.25, MS: 7.25,
  NH: 7.25, NC: 7.25, ND: 7.25, OK: 7.25, PA: 7.25, SC: 7.25, TN: 7.25, TX: 7.25,
  UT: 7.25, WI: 7.25, WY: 7.25,
};

/** v145 — org deal-sheet financial defaults (Settings → "Deal Sheet Financials").
 *  The admin card existed but its save endpoint was never wired — now it
 *  persists (same localStorage pattern as the funnel window) and feeds the
 *  Deal Sheets calculator its defaults (payroll load + workers comp = the 23%
 *  burden the deal sheet uses). */
export interface OrgDealSheetSettings {
  target_gm_pct: number;
  msp_fee_pct: number;
  overhead_weekly: number;
  payroll_load_pct: number;
  workers_comp_pct: number;
  benefits_weekly: number;
  background_check_cost: number;
  credentialing_cost: number;
  drug_screen_cost: number;
  /** v149 — the LEAD fee, one-time per deal, fed by the admin beside the
   *  fixed trio. Only the admin sets it (the endpoint is admin-guarded);
   *  every deal sheet carries it automatically. */
  lead_fee: number;
  /** v151 — the "Deal sheet calculation" panel asks the WHOLE fixed set:
   *  the ATS cost (+ basis) replaced the per-deal ask, orientation hours get
   *  an org default (the recruiter still fills the real hours per sheet),
   *  the overtime rule (weekly 40-hr or California after-8-per-day) applies
   *  to every sheet, and state_min_wages is the per-state wage table the
   *  sheets validate their W-2 pay against ("har state ka minimum wage se
   *  zyada hona chahiye"). */
  ats_cost: number;
  ats_basis: "one_time" | "per_week";
  orientation_hours_default: number;
  /** v152 — orientation pay: "w2" (the sheet pays orientation hours at the
   *  W-2 rate) or "custom" — "as per clients", where the RATE is asked. */
  orientation_pay_mode: "w2" | "custom";
  orientation_pay_rate: number | null;
  /** v153 — "add orientation hours … clients ke according admin daal sake ki
   *  iss clients ka itna rate": client name → orientation rate ($/hr). */
  orientation_client_rates: Record<string, number>;
  overtime_rule: "weekly_40" | "ca_daily_8";
  state_min_wages: Record<string, number>;
  /** v152 — the org's own minimum W-2 rate ($/hr, 0 = off): a sheet's W-2
   *  pay must sit above it ("state minimum wage or set minimum w2"). */
  minimum_w2: number;
  default_ot_multiplier: number;
  default_ot_hours: number;
  minimum_wage_override: number | null;
  take_home_tax_pct: number;
  /** v146 — per-JOB-TYPE deal-sheet presets: contract / permanent / per diem
   *  each start the calculator with their OWN numbers ("har job type ki deal
   *  sheet alag — apne hisab se set hoga"). */
  types: { contract: DealTypeConfig; permanent: DealTypeConfig; per_diem: DealTypeConfig };
  /** v146 — MSP fee PER CLIENT per job type ("msp fee alag hoti h har client
   *  ke liye aur job type ke liye") — missing client or missing type falls
   *  back to that type's org default. */
  client_msp: Record<string, { contract: number; permanent: number; per_diem: number }>;
  /** v148 — the org's Additional Company Costs LIBRARY (admin-fed in the
   *  Deal Sheets tab): ATS fee, VATS fee, onboarding, or any custom line.
   *  Ships EMPTY — the admin enters every label and amount; nothing is
   *  invented here. New deal sheets seed from it and may edit their copy. */
  company_cost_items: DealCostItem[];
}

export interface DealTypeConfig {
  msp_pct: number;
  ot_multiplier: number;
  guaranteed_hours: number;
  weeks: number;
  training_hours: number;
  housing_day: number;
  meals_day: number;
  min_gm_pct: number;
}

const DEAL_SHEET_SETTINGS_DEFAULT: OrgDealSheetSettings = {
  target_gm_pct: 20,
  msp_fee_pct: 1,
  overhead_weekly: 0,
  payroll_load_pct: 18,
  workers_comp_pct: 5,
  benefits_weekly: 0,
  background_check_cost: 0,
  credentialing_cost: 0,
  drug_screen_cost: 0,
  lead_fee: 0, // v149 — the admin feeds it; nothing is invented here
  ats_cost: 0, // v150 — the org's default ATS cost (was a per-deal ask; overhead_weekly above now feeds the panel too)
  ats_basis: "one_time", // v150
  orientation_hours_default: 0, // v151 — org default; the recruiter fills the sheet's real hours
  orientation_pay_mode: "w2", // v152 — "custom" = as per clients → the rate is asked
  orientation_pay_rate: null, // v152 — the asked rate ($/hr) when the mode is "custom"
  orientation_client_rates: {}, // v153 — per-client orientation rates (client → $/hr)
  overtime_rule: "weekly_40", // v151 — "ca_daily_8" = California (8hr regular, baad OT)
  state_min_wages: STATE_MIN_WAGES_2026, // v153 — seeded with the 2026 table (admin-editable)
  minimum_w2: 0, // v152 — the org's own W-2 floor (0 = off)
  default_ot_multiplier: 1.5,
  default_ot_hours: 0,
  minimum_wage_override: null,
  take_home_tax_pct: 22,
  // v146 — the three job types the admin asked for, each its own starting math.
  // Contract mirrors the org's worked sheet (BR $63 / pay $17.90 / 26 wks);
  // permanent carries no stipends and no training; per diem runs shorter.
  types: {
    contract: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 26, training_hours: 16, housing_day: 110, meals_day: 68, min_gm_pct: 15 },
    permanent: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 52, training_hours: 0, housing_day: 0, meals_day: 0, min_gm_pct: 20 },
    per_diem: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 13, training_hours: 0, housing_day: 110, meals_day: 68, min_gm_pct: 15 },
  },
  client_msp: {},
  // v148 — the Additional Company Costs library starts EMPTY (the admin feeds
  // every line; the app never invents an amount).
  company_cost_items: [],
};

function loadDealSheetSettings(): OrgDealSheetSettings {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("ats_deal_sheet_settings");
      if (saved) return normalizeDealSheetSettings({ ...DEAL_SHEET_SETTINGS_DEFAULT, ...JSON.parse(saved) });
    } catch { /* corrupted save — fall back to defaults */ }
  }
  return { ...DEAL_SHEET_SETTINGS_DEFAULT };
}
let _dealSheetSettings: OrgDealSheetSettings = loadDealSheetSettings();

export function getDealSheetSettings(): OrgDealSheetSettings {
  return _dealSheetSettings;
}

export function updateDealSheetSettings(next: Partial<OrgDealSheetSettings>): OrgDealSheetSettings {
  _dealSheetSettings = normalizeDealSheetSettings({ ...DEAL_SHEET_SETTINGS_DEFAULT, ..._dealSheetSettings, ...next });
  if (typeof window !== "undefined") window.localStorage.setItem("ats_deal_sheet_settings", JSON.stringify(_dealSheetSettings));
  return _dealSheetSettings;
}

/** v146 — deep-merge the nested deal-type presets and the per-client MSP map so
 *  a PATCH carrying only one type (or one client) never clobbers the others,
 *  and any partial/legacy saved shape still produces a complete config. */
function normalizeDealSheetSettings(s: OrgDealSheetSettings): OrgDealSheetSettings {
  const d = DEAL_SHEET_SETTINGS_DEFAULT;
  const mergedTypes = { contract: { ...d.types.contract }, permanent: { ...d.types.permanent }, per_diem: { ...d.types.per_diem } };
  for (const k of ["contract", "permanent", "per_diem"] as const) {
    if (s.types?.[k]) mergedTypes[k] = { ...d.types[k], ...s.types[k] };
  }
  const clientMsp: OrgDealSheetSettings["client_msp"] = { ...(s.client_msp || {}) };
  for (const [client, v] of Object.entries(clientMsp)) {
    clientMsp[client] = { contract: Number(v?.contract) || 0, permanent: Number(v?.permanent) || 0, per_diem: Number(v?.per_diem) || 0 };
  }
  // v148 — the company-cost library normalizes defensively: a corrupted or
  // legacy saved store still yields clean {id,label,amount,frequency} lines.
  const FREQS: DealCostFrequency[] = ["one_time", "per_week", "per_month", "per_hour"];
  const costItems: DealCostItem[] = (Array.isArray((s as any).company_cost_items) ? (s as any).company_cost_items : [])
    .slice(0, 24)
    .map((c: any, idx: number) => ({
      id: String(c?.id ?? "").trim() || `cost-${idx + 1}`,
      label: String(c?.label ?? "").trim().slice(0, 60) || `Cost ${idx + 1}`,
      amount: Math.max(0, Number(c?.amount) || 0),
      frequency: FREQS.includes(c?.frequency) ? (c.frequency as DealCostFrequency) : ("one_time" as DealCostFrequency),
    }));
  return {
    ...s,
    // v149 — the admin-fed lead fee normalizes like the fixed trio: garbage
    // in the saved store reads as 0, negatives clamp to 0.
    lead_fee: Math.max(0, Number((s as any).lead_fee) || 0),
    // v150 — the fixed-cost panel's new scalars normalize the same way.
    overhead_weekly: Math.max(0, Number((s as any).overhead_weekly) || 0),
    ats_cost: Math.max(0, Number((s as any).ats_cost) || 0),
    ats_basis: (s as any).ats_basis === "per_week" ? "per_week" : "one_time",
    // v151 — orientation default, overtime rule and the per-state wage table
    // normalize the same way (garbage in the saved store reads as defaults;
    // wage values clamp to ≥ 0 and states stay 2-letter uppercase).
    orientation_hours_default: Math.max(0, Number((s as any).orientation_hours_default) || 0),
    // v152 — orientation pay mode ("custom" = as per clients → rate asked)
    // and the org's minimum W-2 floor normalize like the other scalars.
    orientation_pay_mode: (s as any).orientation_pay_mode === "custom" ? "custom" : "w2",
    orientation_pay_rate: (s as any).orientation_pay_mode === "custom" && Number((s as any).orientation_pay_rate) > 0 ? Number((s as any).orientation_pay_rate) : null,
    // v153 — per-client orientation rates (client name → $/hr; junk names
    // dropped, everything else clamped ≥ 0).
    orientation_client_rates: Object.fromEntries(
      Object.entries((s as any).orientation_client_rates || {})
        .filter(([c]) => typeof c === "string" && c.trim().length > 0)
        .map(([c, r]) => [c.trim().slice(0, 80), Math.max(0, Number(r) || 0)]),
    ),
    // v153 — the wage table seeds with the 2026 rates: the saved entries keep
    // their sanitize pass (2-letter states, ≥ 0), and an org that never saved
    // a table (or saved it EMPTY) reads the 2026 seeds.
    state_min_wages: (() => {
      const _w = Object.fromEntries(
        Object.entries((s as any).state_min_wages || {})
          .filter(([st, w]) => /^[A-Za-z]{2}$/.test(st) && Number.isFinite(Number(w)))
          .map(([st, w]) => [st.toUpperCase(), Math.max(0, Number(w))]),
      );
      return Object.keys(_w).length > 0 ? _w : STATE_MIN_WAGES_2026;
    })(),
    minimum_w2: Math.max(0, Number((s as any).minimum_w2) || 0),
    overtime_rule: (s as any).overtime_rule === "ca_daily_8" ? "ca_daily_8" : "weekly_40",
    types: mergedTypes,
    client_msp: clientMsp,
    company_cost_items: costItems,
  };
}

// ==================== v148 — DEAL SHEET RECORDS ====================
// The Deal Sheets tab's STANDALONE deal sheets: full Sections A–F records
// with a draft → pending_approval → approved/rejected workflow. Everything
// the spec demands of the data layer lives here:
//   • MSP fee resolved SERVER-SIDE from the client record — a request body
//     can NEVER carry it (recruiters cannot overwrite the client's fee).
//   • Results computed SERVER-SIDE by deal-calc (the UI mirrors the math,
//     but the stored numbers are always the backend's).
//   • Historical snapshots: the applied MSP %, every input and every result
//     are frozen INTO the record; an approved sheet never silently moves
//     when the client profile changes later.
//   • Revision history: every financial change on a draft appends who / what
//     / when and bumps the revision.
//   • Org scoping: each record pins its organization; reads filter by it.

export type DealSheetStatus = "draft" | "pending_approval" | "approved" | "rejected";
export type DealMspSource = "client" | "type_default" | "not_configured";

export interface DealSheetRecord {
  id: string;
  org_id: string;
  status: DealSheetStatus;
  deal_type: "contract" | "permanent" | "per_diem";
  // Section A — Deal Information (populated from the existing records)
  job_id: string | null;
  job_no: number | null;
  job_title: string | null;
  client: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  recruiter_id: string | null;
  recruiter_name: string | null;
  manager_id: string | null;
  manager_name: string | null;
  employment_type: string | null;
  work_location: string | null;
  // Section D — the applied MSP, snapshotted with its SOURCE
  msp_fee_pct: number;
  msp_source: DealMspSource;
  // Sections B + C — the calculation inputs and company-cost lines at save time
  inputs: DealCalcInputs;
  costs: DealCostItem[];
  // Section E + F — server-computed results snapshot
  results: DealCalcResult;
  // integrity — who created / edited / approved, and every change
  revision: number;
  created_by: string;
  created_by_id: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string | null;
  approved_by: string | null;
  approved_by_id: string | null;
  approved_at: string | null;
  decision_note: string | null;
  changes: DealSheetChange[];
}

const DEAL_SHEET_RECORDS_KEY = "ats_deal_sheet_records_v1";

function loadDealSheetRecords(): DealSheetRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(DEAL_SHEET_RECORDS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((r: any) => r && typeof r === "object" && r.id && r.org_id && r.inputs && r.results) : [];
  } catch {
    return []; // corrupted store — fall back to empty, never crash the tab
  }
}

function saveDealSheetRecords(rows: DealSheetRecord[]) {
  if (typeof window !== "undefined") window.localStorage.setItem(DEAL_SHEET_RECORDS_KEY, JSON.stringify(rows));
}

/** v148 — sanitize company-cost lines from a request: cap count, whitelist
 *  the frequency, clamp amounts at ≥ 0, never trust labels longer than 60. */
function sanitizeDealCosts(raw: any): DealCostItem[] {
  if (!Array.isArray(raw)) return [];
  const FREQS: DealCostFrequency[] = ["one_time", "per_week", "per_month", "per_hour"];
  return raw.slice(0, 20).map((c: any, idx: number) => ({
    id: String(c?.id ?? "").trim().slice(0, 40) || `cost-${idx + 1}-${Date.now().toString(36)}`,
    label: String(c?.label ?? "").trim().slice(0, 60) || `Cost ${idx + 1}`,
    amount: Math.max(0, Number(c?.amount) || 0),
    frequency: FREQS.includes(c?.frequency) ? (c.frequency as DealCostFrequency) : ("one_time" as DealCostFrequency),
  }));
}

/** v148 — sanitize the calculation inputs from a request: every number
 *  coerced + clamped ≥ 0, booleans coerced, whitelists enforced, anything
 *  missing falls back to the seed (the org/type defaults or the job seed).
 *  msp_pct is carried from the SEED only — the resolver overwrites it right
 *  after; a body-supplied MSP is never trusted. */
function sanitizeDealInputs(raw: any, seed: DealCalcInputs): DealCalcInputs {
  const r = raw && typeof raw === "object" ? raw : {};
  const n = (v: unknown, fb: number): number => {
    const x = typeof v === "string" ? parseFloat(v) : (v as number);
    return Number.isFinite(x) ? Math.max(0, x as number) : fb;
  };
  const basis = r.ats_basis === "per_week" ? "per_week" : r.ats_basis === "one_time" ? "one_time" : seed.ats_basis;
  const orientationRateRaw = r.orientation_pay_rate;
  const orientationRate = orientationRateRaw == null || orientationRateRaw === "" ? null : Math.max(0, Number(orientationRateRaw) || 0);
  const workingDays = n(r.working_days_per_week, Number(seed.working_days_per_week) || 7);
  return {
    msp_pct: Number(seed.msp_pct) || 0, // overwritten by the resolver — never trusted from the body
    bill_rate: n(r.bill_rate, seed.bill_rate),
    pay_rate: n(r.pay_rate, seed.pay_rate),
    ot_multiplier: n(r.ot_multiplier, seed.ot_multiplier),
    guaranteed_hours: n(r.guaranteed_hours, seed.guaranteed_hours),
    weeks: n(r.weeks, seed.weeks),
    training_hours: n(r.training_hours, seed.training_hours),
    housing_day: n(r.housing_day, seed.housing_day),
    meals_day: n(r.meals_day, seed.meals_day),
    burden_pct: n(r.burden_pct, seed.burden_pct),
    min_gm_pct: Math.min(100, n(r.min_gm_pct, seed.min_gm_pct)),
    ats_cost: n(r.ats_cost, seed.ats_cost),
    ats_basis: basis,
    background_check_cost: n(r.background_check_cost, seed.background_check_cost),
    credentialing_cost: n(r.credentialing_cost, seed.credentialing_cost),
    drug_screen_cost: n(r.drug_screen_cost, seed.drug_screen_cost),
    // v149 — accepted here for the type, but create/update FORCE it from the
    // org settings right after — a body lead_cost never survives.
    lead_cost: n(r.lead_cost, Number(seed.lead_cost) || 0),
    // v150 — overhead joins the same pattern (typed here, forced after).
    overhead_weekly: n(r.overhead_weekly, Number(seed.overhead_weekly) || 0),
    // v151 — the overtime rule is org-fed (typed here, forced after); the
    // state minimum wage rides the sheet ($/hr, ≥ 0).
    overtime_rule: r.overtime_rule === "ca_daily_8" ? "ca_daily_8" : "weekly_40",
    state_min_wage: Math.max(0, n(r.state_min_wage, Number(seed.state_min_wage) || 0)),
    // v152 — the org's own minimum W-2 floor rides the same way ($/hr, ≥ 0).
    minimum_w2: Math.max(0, n(r.minimum_w2, Number(seed.minimum_w2) || 0)),
    ot_eligible: !!r.ot_eligible,
    ot_hours_per_week: n(r.ot_hours_per_week, Number(seed.ot_hours_per_week) || 0),
    ot_bill_multiplier: n(r.ot_bill_multiplier, Number(seed.ot_bill_multiplier) || 1.5) || 1.5,
    working_days_per_week: workingDays > 0 ? workingDays : 7,
    orientation_pay_rate: orientationRate,
    bonus_total: n(r.bonus_total, Number(seed.bonus_total) || 0),
    reimbursement_total: n(r.reimbursement_total, Number(seed.reimbursement_total) || 0),
    other_comp_weekly: n(r.other_comp_weekly, Number(seed.other_comp_weekly) || 0),
    costs: [],
  };
}

/** v148 — THE MSP single source of truth: the CLIENT RECORD's fee wins
 *  (including an explicitly-configured 0% — the resolver distinguishes
 *  "configured 0" from "not configured"), the deal-type default is the
 *  working fallback, and a client record with NO fee reads as
 *  "not_configured" — flagged for review, never silently 0. */
function resolveDealMspFor(orgId: string, dealType: "contract" | "permanent" | "per_diem", clientName: string | null): { pct: number; source: DealMspSource } {
  const settings = getDealSheetSettings();
  const typePct = settings.types?.[dealType]?.msp_pct ?? DEAL_CALC_DEFAULTS.msp_pct;
  const name = (clientName || "").trim().toLowerCase();
  if (!name) return { pct: typePct, source: "type_default" };
  const rec = Object.values(loadClientRecords()).find((r) =>
    r.org_id === orgId &&
    ((r.name || "").trim().toLowerCase() === name || (r.job_list_name || "").trim().toLowerCase() === name),
  );
  if (!rec) return { pct: typePct, source: "type_default" };
  if (rec.msp_fee_pct != null) return { pct: Number(rec.msp_fee_pct) || 0, source: "client" };
  return { pct: typePct, source: "not_configured" };
}

/** v148 — the job's employment type maps onto the deal type (the same rule
 *  the calculator UI uses): per diem → per_diem, permanent → permanent,
 *  everything else (travel / contract / local…) → contract. */
function dealTypeFromEmployment(t: string | null | undefined): "contract" | "permanent" | "per_diem" {
  const s = (t || "").toLowerCase();
  if (s.includes("per diem") || s.includes("per_diem") || s.includes("per-diem")) return "per_diem";
  if (s.includes("perm")) return "permanent";
  return "contract";
}

/** v148 — human-readable diff of a deal-sheet edit (feeds the revision
 *  history): every changed input line, the MSP move, and the money lines. */
function dealSheetDiffStrings(oldRec: DealSheetRecord, inputs: DealCalcInputs, costs: DealCostItem[], results: DealCalcResult, msp: { pct: number; source: DealMspSource }): string[] {
  const o = oldRec.inputs;
  const fmt = (v: unknown, d = 2) => `$${(Number(v) || 0).toFixed(d)}`;
  const eq = (a: unknown, b: unknown) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.0001;
  const diffs: string[] = [];
  if (!eq(o.bill_rate, inputs.bill_rate)) diffs.push(`Bill rate ${fmt(o.bill_rate)} → ${fmt(inputs.bill_rate)}/hr`);
  if (!eq(o.pay_rate, inputs.pay_rate)) diffs.push(`Pay rate ${fmt(o.pay_rate)} → ${fmt(inputs.pay_rate)}/hr`);
  if (!eq(o.guaranteed_hours, inputs.guaranteed_hours)) diffs.push(`Guaranteed hours ${o.guaranteed_hours} → ${inputs.guaranteed_hours}/wk`);
  if (!eq(o.weeks, inputs.weeks)) diffs.push(`Duration ${o.weeks} → ${inputs.weeks} wks`);
  if (!!o.ot_eligible !== !!inputs.ot_eligible) diffs.push(`Overtime ${o.ot_eligible ? "enabled" : "disabled"} → ${inputs.ot_eligible ? "enabled" : "disabled"}`);
  if (inputs.ot_eligible && !eq(o.ot_hours_per_week, inputs.ot_hours_per_week)) diffs.push(`OT hours ${o.ot_hours_per_week ?? 0} → ${inputs.ot_hours_per_week ?? 0}/wk`);
  if (inputs.ot_eligible && !eq(o.ot_bill_multiplier, inputs.ot_bill_multiplier)) diffs.push(`OT bill ×${o.ot_bill_multiplier ?? 1.5} → ×${inputs.ot_bill_multiplier ?? 1.5}`);
  if (!eq(o.housing_day, inputs.housing_day)) diffs.push(`Housing ${fmt(o.housing_day, 0)} → ${fmt(inputs.housing_day, 0)}/day`);
  if (!eq(o.meals_day, inputs.meals_day)) diffs.push(`M&IE ${fmt(o.meals_day, 0)} → ${fmt(inputs.meals_day, 0)}/day`);
  if (!eq(o.working_days_per_week ?? 7, inputs.working_days_per_week ?? 7)) diffs.push(`Working days ${o.working_days_per_week ?? 7} → ${inputs.working_days_per_week ?? 7}/wk`);
  if (!eq(o.training_hours, inputs.training_hours)) diffs.push(`Orientation hours ${o.training_hours} → ${inputs.training_hours}`);
  if (!eq(o.bonus_total, inputs.bonus_total)) diffs.push(`Bonus ${fmt(o.bonus_total, 0)} → ${fmt(inputs.bonus_total, 0)}`);
  if (!eq(o.reimbursement_total, inputs.reimbursement_total)) diffs.push(`Reimbursement ${fmt(o.reimbursement_total, 0)} → ${fmt(inputs.reimbursement_total, 0)}`);
  if (!eq(o.other_comp_weekly, inputs.other_comp_weekly)) diffs.push(`Other comp ${fmt(o.other_comp_weekly, 0)} → ${fmt(inputs.other_comp_weekly, 0)}/wk`);
  if (!eq(o.ats_cost, inputs.ats_cost) || o.ats_basis !== inputs.ats_basis) diffs.push(`ATS cost updated`);
  if (!eq(o.background_check_cost, inputs.background_check_cost) || !eq(o.credentialing_cost, inputs.credentialing_cost) || !eq(o.drug_screen_cost, inputs.drug_screen_cost)) diffs.push(`Fixed costs updated`);
  const costKey = (list: DealCostItem[]) => JSON.stringify((list || []).map((c) => [c.label, c.amount, c.frequency]));
  if (costKey(oldRec.costs) !== costKey(costs)) diffs.push(`Company cost lines updated`);
  if (!eq(oldRec.msp_fee_pct, msp.pct) || oldRec.msp_source !== msp.source) diffs.push(`MSP fee ${oldRec.msp_fee_pct}% → ${msp.pct}% (${msp.source.replace("_", " ")})`);
  if (!eq(oldRec.results.grossProfit, results.grossProfit)) diffs.push(`Gross profit ${fmt(oldRec.results.grossProfit)} → ${fmt(results.grossProfit)}`);
  if (!eq(oldRec.results.gmPct, results.gmPct)) diffs.push(`GM ${Number(oldRec.results.gmPct).toFixed(1)}% → ${Number(results.gmPct).toFixed(1)}%`);
  return diffs;
}

/** Submitted candidates get their own funnel category: they sit in it for this many
 *  days from the submission (default 10 — admin decides, gear on the Funnel page),
 *  then 5 more days under the normal categories, then they leave the funnel and
 *  return to the candidates list. */
const SUBMITTED_FUNNEL_DAYS_DEFAULT = 10;
let _submittedFunnelDays = SUBMITTED_FUNNEL_DAYS_DEFAULT;
if (typeof window !== "undefined") {
  const savedSd = Number(window.localStorage.getItem("ats_submitted_funnel_days"));
  if (savedSd >= 2 && savedSd <= 60) _submittedFunnelDays = savedSd;
}
export function getSubmittedFunnelDays(): number {
  // v152 — the "Submitted — days" the admin set in Pipeline days DRIVES the
  // funnel's submitted clock; a legacy dedicated-store value (≠ default)
  // still wins as the override.
  if (_submittedFunnelDays !== SUBMITTED_FUNNEL_DAYS_DEFAULT) return _submittedFunnelDays;
  const sd = Number(_commsTemplates.stage_days?.submitted);
  if (Number.isFinite(sd) && sd >= 2 && sd <= 60) return Math.round(sd);
  return SUBMITTED_FUNNEL_DAYS_DEFAULT;
}
export function setSubmittedFunnelDays(days: number): number {
  const d = Math.round(days);
  _submittedFunnelDays = Number.isFinite(d) && d > 0 ? Math.max(2, Math.min(60, d)) : SUBMITTED_FUNNEL_DAYS_DEFAULT;
  if (typeof window !== "undefined") window.localStorage.setItem("ats_submitted_funnel_days", String(_submittedFunnelDays));
  return _submittedFunnelDays;
}
/** After the submitted window, the candidate gets this many grace days in the funnel
 *  (under the normal categories) before going back to the candidates list. */
export const SUBMITTED_FUNNEL_GRACE_DAYS = 5;

/** v76 — the candidate's MERGED submittal packet: one PDF per candidate served
 *  from /public/packets ("Leo Sub Packet Updated.pdf" format the user shared —
 *  Travel Candidate Profile + resume + references + skills checklist). The
 *  View Packet button on the Submitted page opens exactly this file. */
function packetUrlFor(candidateName?: string | null): string | null {
  const slug = (candidateName || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? `/packets/${slug}.pdf` : null;
}
/** v79 — the default submittal packet structure (the user's own list). Each
 *  submission can override the ORDER and MEMBERSHIP via packet-sections. */
const DEFAULT_PACKET_SECTIONS = [
  "Cover sheet",
  "Highlight",
  "Resume",
  "Skill checklist",
  "References",
  "License",
  "Certificate",
  "Covid card",
  "Driving license",
];
/** How many candidates are currently in the given recruiter's funnel. */
function funnelCountFor(recruiterId: string): number {
  return mockCandidates.filter((c) => c.status === "assigned" && c.assigned_recruiter_id === recruiterId).length;
}
/** The candidate's most recent submission (Job ID / job / facility / stage) — powers the AI panel. */
function lastSubmissionFor(candidateId: string) {
  const subs = mockSubmissions
    .filter((s) => s.candidate_id === candidateId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const s = subs[0];
  if (!s) return null;
  return {
    submission_id: s.id,
    job_id: s.job_id,
    internal_job_id: s.internal_job_id ?? null,
    job_title: s.job_title,
    facility: s.client || s.job_location,
    stage: s.stage,
    stage_label: STAGE_LABELS[s.stage] || s.stage,
    created_at: s.created_at,
  };
}
/** Potential = the candidate's reply came within the last 3 days. */
export const FUNNEL_POTENTIAL_DAYS = 3;
/** Not responded = no reply for 4+ days (never replied, or last reply is 4+ days old). */
export const FUNNEL_NO_RESPONSE_DAYS = 4;

const daysSince = (iso: string | null): number =>
  iso ? Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS) : Number.POSITIVE_INFINITY;

/** Days since the candidate's last REPLY (v43 — attempts/notes do NOT reset the
 *  funnel clock; never-responded candidates count from their funnel entry). */
export function funnelDaysSinceActivity(c: { last_responded_at?: string | null; funnel_added_at?: string | null; created_at?: string | null }): number {
  if (c.last_responded_at) return daysSince(c.last_responded_at);
  return daysSince(c.funnel_added_at || c.created_at || null);
}
/** Days left before the candidate falls out of the funnel (negative = overdue / already out). */
export function funnelDaysLeft(c: { last_responded_at?: string | null; funnel_added_at?: string | null; created_at?: string | null }): number {
  return getFunnelWindowDays() - funnelDaysSinceActivity(c);
}
/** Potential — replied within the last 3 days (active conversation). */
export function isFunnelPotential(c: { last_responded_at?: string | null }): boolean {
  return daysSince(c.last_responded_at || null) <= FUNNEL_POTENTIAL_DAYS;
}
/** Not responded — no reply for 6+ days. Candidates who never replied count from
 *  the FIRST contact attempt (they've been silent since entering the pipeline). */
export function isFunnelNoResponse(c: any): boolean {
  if (c.last_responded_at) return daysSince(c.last_responded_at) >= FUNNEL_NO_RESPONSE_DAYS;
  const firstTouch = c.contact_logs?.length ? c.contact_logs[0].created_at : c.last_contacted_at;
  return firstTouch ? daysSince(firstTouch) >= FUNNEL_NO_RESPONSE_DAYS : false;
}
/** Exiting soon — ≤2 days left on the funnel timeline (negative = already out, clean up). */
export function isFunnelExitingSoon(c: { last_responded_at?: string | null; funnel_added_at?: string | null; created_at?: string | null }): boolean {
  return funnelDaysSinceActivity(c) >= getFunnelWindowDays() - 2;
}
/** New leads — candidates added TODAY; the recruiter emails / calls / texts them. */
export function isFunnelNewLead(c: { created_at?: string }): boolean {
  return daysSince(c.created_at || null) < 1;
}
/** v43 — the old "fake late note" anti-cheat is RETIRED: the funnel clock now resets
 *  ONLY on candidate replies, so recruiter notes can't extend a candidate's stay
 *  anymore — the cheat is structurally impossible and the auto-cleanup is gone.
 *  Funnel clean-up is a manual action gated by the 24-hour rule (a candidate can
 *  only be cleaned up 24h after entering the funnel). */
/** Inactive — the candidate's assignment (placement) has ENDED — completed, or terminated
 *  early — and they haven't been re-placed yet: they're back in the recruiter's funnel
 *  waiting for the next job pitch. Replaces the old "clean up" bucket — a completed
 *  candidate is the easiest re-placement a recruiter can make, so they stay visible.
 *  ALSO covers candidates who came BACK to the funnel — rejected by the client, ghosted
 *  during onboarding, backed out: the user wants ONE bucket (Inactive) for all of them
 *  (no separate "Rejected by client" pill — just "Inactive • Xd left"). */
export function isFunnelInactive(c: any): boolean {
  return !!endedPlacementFor(c.id) || !!c.funnel_returned_at;
}
/** The candidate's ended placement (completed / terminated / end date passed) — null when none. */
export function endedPlacementFor(candidateId: string): Submission | null {
  return mockSubmissions.find(s =>
    s.candidate_id === candidateId && s.status === "active" && s.stage === "PLACED" &&
    (s.placement_stage === "terminated" || s.placement_stage === "completed" ||
      (s.end_date && new Date(s.end_date).getTime() < Date.now()))
  ) || null;
}
/** How long an ended-placement candidate stays in the funnel's Inactive bucket
 *  (terminated or completed → 30 days to re-pitch them, then back to the candidates list). */
export const FUNNEL_INACTIVE_DAYS = 30;
/** When the Inactive countdown started — the termination date, or the assignment end date. */
export function inactiveSinceFor(sub: Submission): string | null {
  return (sub.placement_ended_at || sub.end_date || null) as string | null;
}
/** Days left on the 30-day Inactive timeline (negative = already out). */
export function inactiveDaysLeftFor(sub: Submission): number {
  const since = inactiveSinceFor(sub);
  return since == null ? FUNNEL_INACTIVE_DAYS : FUNNEL_INACTIVE_DAYS - daysSince(since);
}
/** The candidate's CURRENT (still-running) placement or onboarding — they must NOT
 *  show in the funnel while they're in onboarding or on assignment (the user's rule:
 *  onboarding → only Onboarding page; started placement → only Placement page).
 *  Ended placements (terminated / completed / end date passed) DON'T count — those
 *  candidates are back in the funnel as Inactive. */
export function hasOngoingPlacement(candidateId: string): boolean {
  return mockSubmissions.some(s =>
    s.candidate_id === candidateId && s.status === "active" && s.stage === "PLACED" &&
    s.placement_stage !== "terminated" && s.placement_stage !== "completed" &&
    !(s.end_date && new Date(s.end_date).getTime() < Date.now())
  );
}
/** Returned-to-funnel window — a candidate who came BACK to the funnel (rejected by
 *  the client, not responding, or backed out of onboarding) stays for 20 days, then
 *  5 more grace days in the funnel (also back in the candidates list), then out.
 *  v75 — REJECTED candidates follow the user's rule instead: 10 days in submitted
 *  status, then just 5 days in the funnel (REJECTED_FUNNEL_DAYS) — not the 20-day
 *  return window the ghosted / backed-out cases keep. */
export const FUNNEL_RETURN_DAYS = 20;
export const FUNNEL_RETURN_GRACE_DAYS = 5;
export const REJECTED_FUNNEL_DAYS = 5;
/** Put the candidate back into the recruiter's funnel with a return reason
 *  ("Rejected by client" / "Not responding" / "Backed out of onboarding")
 *  and the funnel-stay window in days (rejected → 5, ghosted / backout → 20).
 *  The reason lands on the candidate's activity log — it shows in the funnel
 *  expanded row's view-notes area. */
export function returnCandidateToFunnel(candidateId: string, reason: string, windowDays: number = FUNNEL_RETURN_DAYS): void {
  const c = mockCandidates.find(x => x.id === candidateId);
  if (!c) return;
  const now = new Date().toISOString();
  c.status = "assigned";
  c.assigned_recruiter_id = RECRUITER_ID;
  // v43 — a return is a FRESH funnel entry: the 24-hour cleanup clock (and the
  // never-responded fallback window) restarts from today.
  c.funnel_added_at = now;
  (c as any).funnel_returned_at = now;
  (c as any).funnel_return_reason = reason;
  (c as any).funnel_return_days = windowDays;
  (c as any).returned_to_lists = false;
  c.contact_logs = c.contact_logs || [];
  c.contact_logs.unshift({
    id: uid(), method: "status_change", outcome: "in_funnel",
    note: `${reason} — back in your funnel for ${windowDays} days, then ${FUNNEL_RETURN_GRACE_DAYS} more grace days, then the candidates list.`,
    user_name: "Admin User", created_at: now,
  } as any);
}
/** Lazy sweep — returned candidates (rejected / backout) past their return window
 *  (per candidate: rejected 5 days, ghosted / backout 20) get flagged back into the
 *  candidates list, and past window+grace they leave the funnel. */
export function sweepReturnedFromFunnel(): number {
  let removed = 0;
  mockCandidates.forEach((c) => {
    const ret = (c as any).funnel_returned_at as string | undefined;
    if (!ret || c.status !== "assigned" || c.assigned_recruiter_id !== RECRUITER_ID) return;
    const win = ((c as any).funnel_return_days as number | undefined) || FUNNEL_RETURN_DAYS;
    const age = daysSince(ret);
    const total = win + FUNNEL_RETURN_GRACE_DAYS;
    if (age >= win && age < total && !(c as any).returned_to_lists) {
      (c as any).returned_to_lists = true;
      c.contact_logs = c.contact_logs || [];
      c.contact_logs.unshift({
        id: uid(), method: "status_change", outcome: "in_funnel",
        note: `Back in the candidates list — the ${win}-day return window expired. Leaves the funnel in ${total - age} day${total - age === 1 ? "" : "s"}.`,
        user_name: "Admin User", created_at: new Date().toISOString(),
      } as any);
    }
    if (age >= total) {
      c.status = "available";
      c.assigned_recruiter_id = null;
      c.funnel_added_at = null;
      (c as any).returned_to_lists = false;
      (c as any).funnel_returned_at = null;
      (c as any).funnel_return_days = null;
      c.contact_logs = c.contact_logs || [];
      c.contact_logs.unshift({
        id: uid(), method: "status_change", outcome: "remove_from_funnel",
        note: `Returned to the candidates list — the return window (${total} days) expired.`,
        user_name: "Admin User", created_at: new Date().toISOString(),
      } as any);
      removed++;
    }
  });
  return removed;
}
/** Lazy sweep — Inactive candidates (terminated / completed placement) past the
 *  30-day re-pitch timeline leave the funnel AND their placement record disappears
 *  (it only shows while the candidate is in the funnel). */
export function sweepExpiredInactiveFromFunnel(): number {
  let removed = 0;
  mockCandidates.forEach((c) => {
    if (c.status !== "assigned" || c.assigned_recruiter_id !== RECRUITER_ID) return;
    const sub = endedPlacementFor(c.id);
    if (!sub) return;
    if (inactiveDaysLeftFor(sub) > 0) return;
    c.status = "available";
    c.assigned_recruiter_id = null;
    c.funnel_added_at = null;
    c.contact_logs = c.contact_logs || [];
    c.contact_logs.unshift({
      id: uid(), method: "status_change", outcome: "remove_from_funnel",
      note: `Returned to the candidates list — the ${FUNNEL_INACTIVE_DAYS}-day inactive window after the assignment ended has expired.`,
      user_name: "Admin User", created_at: new Date().toISOString(),
    } as any);
    removed++;
  });
  return removed;
}

// ===== Funnel "Submitted" category — submitted candidates get their own bucket =====
/** The candidate's NEWEST submission that is still live (not rejected / placed / withdrawn). */
export function newestActiveSubmissionFor(candidateId: string): Submission | null {
  const subs = mockSubmissions
    .filter((s) => s.candidate_id === candidateId && s.status === "active" && !["REJECTED", "PLACED"].includes(s.stage))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return subs[0] || null;
}
/** Funnel "Submitted" — the candidate is in the funnel AND actively submitted, within
 *  the submitted window (10 days by default — the admin's gear). After the window they
 *  fall back to the normal funnel categories for the grace period (but they're already
 *  back in the candidates list), then leave.
 *  NOTE: a candidate whose submission reached ONBOARDING disappears from the funnel
 *  AND the Submitted page entirely (only Onboarding shows them) — enforced by the
 *  hasOngoingPlacement() exclusion in funnelList. */
export function isFunnelSubmitted(c: any): boolean {
  const s = newestActiveSubmissionFor(c.id);
  if (!s) return false;
  return daysSince(s.created_at) < getSubmittedFunnelDays();
}
/** Auto-return lifecycle (no API — runs lazily on funnel / candidates / dashboard reads):
 *  • Day 10 (window, or whatever the admin sets): the candidate goes BACK to the candidates
 *    list (returned_to_lists) but stays in the funnel for the 5-day grace period.
 *  • Day 15 (window + grace): fully out of the funnel — assignment cleared. */
export function sweepExpiredSubmittedFromFunnel(): number {
  let removed = 0;
  mockCandidates.forEach((c) => {
    if (c.status !== "assigned" || c.assigned_recruiter_id !== RECRUITER_ID) return;
    const s = newestActiveSubmissionFor(c.id);
    if (!s) return;
    const age = daysSince(s.created_at);
    const total = getSubmittedFunnelDays() + SUBMITTED_FUNNEL_GRACE_DAYS;
    // Window done → back in the candidates list, 5 grace days left in the funnel
    if (age >= getSubmittedFunnelDays() && age < total && !(c as any).returned_to_lists) {
      (c as any).returned_to_lists = true;
      c.contact_logs = c.contact_logs || [];
      c.contact_logs.unshift({
        id: uid(),
        method: "status_change",
        outcome: "in_funnel",
        note: `Back in the candidates list — the ${getSubmittedFunnelDays()}-day submitted window expired. Leaves the funnel in ${total - age} day${total - age === 1 ? "" : "s"}.`,
        user_name: "Admin User",
        created_at: new Date().toISOString(),
      });
    }
    // Window + grace done → out of the funnel for good
    if (age >= total) {
      c.status = "available";
      c.assigned_recruiter_id = null;
      c.funnel_added_at = null;
      (c as any).returned_to_lists = false;
      c.contact_logs = c.contact_logs || [];
      c.contact_logs.unshift({
        id: uid(),
        method: "status_change",
        outcome: "remove_from_funnel",
        note: `Returned to the candidates list — the submitted window (${total} days) expired on this submission.`,
        user_name: "Admin User",
        created_at: new Date().toISOString(),
      });
      removed++;
    }
  });
  return removed;
}

// ==================== SUBMITTED STAGES (the 6-stage pipeline) ====================
// Submitted = tracking what's happening with a submission. The stages:
//   • Internally Submitted (1st stage) — the recruiter submitted (NEW / submittal review)
//   • Externally Submitted (2nd stage) — the profile was sent to the client (AM approved)
//   • Client Feedback  — the client came back with feedback
//   • Interview        — the candidate is interviewing
//   • Offer            — an offer came in
//   • Rejected         — the client passed
// Status column (separate from stages): Follow up — NO timing shown, just the label.
/** Newest activity note on a submission (sorted defensively — seeds are oldest-first). */
function newestSubmissionNote(s: Submission): SubmissionNote | null {
  const notes = [...(s.activity_notes || [])].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  return notes[0] || null;
}

/** Client responded — the NEWEST note mentions the client and arrived within the last
 *  2 days (no API — inferred from submission notes). Shown as "check now" highlights. */
export function isSubmissionClientResponded(s: Submission): boolean {
  const last = newestSubmissionNote(s);
  return !!last
    && /client/i.test(last.note || "")
    && daysSince(last.created_at) <= 2
    && ["REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage);
}

/** Stage category of an active (non-placed) submission — drives the Submitted box,
 *  the filter chips and the stage badges. Internally = recruiter side (NEW/REVIEW),
 *  externally = already at the client (APPROVED). */
export function submissionCategory(s: Submission):
  "internally_submitted" | "externally_submitted" | "client_feedback" | "interview" | "offer" | "rejected" {
  switch (s.stage) {
    case "NEW":
    case "REVIEW": return "internally_submitted"; // 1st stage — recruiter submitted, internal
    case "APPROVED": return "externally_submitted"; // 2nd stage — sent to the client
    case "FEEDBACK": return "client_feedback";
    case "INTERVIEW": return "interview";
    case "OFFER": return "offer";
    case "REJECTED": return "rejected";
    default: return "internally_submitted";
  }
}

/** Status of a submission (the Status column) — SEPARATE from the stages.
 *   client_responded | follow_up | new — no timing is displayed, just the label. */
export function submissionStatus(s: Submission): "client_responded" | "follow_up" | "new" {
  if (isSubmissionClientResponded(s)) return "client_responded";
  const age = daysSince(s.created_at);
  if (age < 1) return "new";
  return "follow_up";
}

const jobData = [
  // 211 real jobs from OSM Open Jobs Excel — see src/lib/jobs-fixture.ts
  // (kept here only for type reference; actual data imported below)
];

// GSA per-diem by state (FY2026 CONUS, simplified)
const GSA_BY_STATE: Record<string, { lodging: number; meals: number }> = {
  CA: { lodging: 160, meals: 87 }, TX: { lodging: 116, meals: 79 }, WA: { lodging: 130, meals: 80 },
  NY: { lodging: 155, meals: 84 }, IL: { lodging: 140, meals: 80 }, FL: { lodging: 130, meals: 76 },
  CO: { lodging: 110, meals: 68 }, GA: { lodging: 120, meals: 74 }, MA: { lodging: 165, meals: 84 },
};

// Stagger created_at dates so "Job added" column shows variety (NOW_MS/DAY_MS defined above)

let mockJobs: Job[] = JOB_FIXTURES.map((j, i) => {
  const gsa = GSA_BY_STATE[(j.state || "").toUpperCase()] || { lodging: 110, meals: 76 };
  // Compute end_date from start_date + duration_weeks
  let end_date: string | null = null;
  if (j.start_date && (j.duration_weeks || 0) > 0) {
    const s = new Date(j.start_date);
    s.setDate(s.getDate() + (j.duration_weeks as number) * 7);
    end_date = s.toISOString().split("T")[0];
  }
  return {
    id: j.id || `job-${i + 1}`,
    internal_job_id: j.internal_job_id ?? 1000 + i,
    title: j.title || "Untitled",
    client: j.client || null,
    client_id: j.client_id || null,
    facility: j.facility || null,
    profession: j.profession || null,
    specialty: j.specialty || null,
    description: j.description || null,
    location: j.location || null,
    state: j.state || null,
    // v72 — ZIP for the location line ("Fulda, MN 56131")
    zipcode: j.zipcode || zipForLocation(j.location, j.state),
    employment_type: j.employment_type || "travel",
    shift: j.shift || null,
    shift_time: j.shift_time || null,
    shift_pattern: j.shift_pattern || null,
    start_date: j.start_date || null,
    end_date,
    duration_weeks: j.duration_weeks ?? null,
    gsa_lodging_daily: gsa.lodging,
    gsa_meals_daily: gsa.meals,
    guaranteed_hours: j.guaranteed_hours ?? null,
    // Weekly gross = deal-sheet calculated package gross (NOT BR × hours)
    weekly_pay: calcRecommendedGross(j.bill_rate, j.guaranteed_hours, gsa.lodging, gsa.meals),
    bill_rate: j.bill_rate ?? null,
    duration: j.duration || null,
    openings: j.openings || 1,
    required_experience_years: j.required_experience_years ?? null,
    status: j.status || "open",
    // v94 — seed a visible spread of hot jobs (every 8th job starting at #4)
    is_hot: i % 8 === 3,
    skills: j.skills || [],
    organization_id: ORG_ID,
    calculation_inputs: null,
    calculation_results: null,
    created_at: new Date(NOW_MS - i * 3600000).toISOString(),
    updated_at: new Date(NOW_MS - i * 3600000).toISOString(),
  } as Job;
});

// ===== Submissions — recruiter submit → submittal review → AM approve → client feedback =====
// Each submission freezes a deal-sheet snapshot at submit time (saved_by) and keeps an
// audit trail (deal_sheet_changes) of every later edit — who changed what, and when.

const RIYA = { name: "Riya Recruiter", role: "recruiter" };
const ADMIN = { name: "Admin User", role: "admin" };
const COMPLIANCE = { name: "Compliance Team", role: "compliance" };

interface TimelineEntry { who: { name: string; role: string }; note: string; afterHours: number; type?: string | null }

function mkSubmission(
  id: string, candidateId: string, jobId: string, stage: string, daysAgo: number,
  timeline: TimelineEntry[],
  dealEdit?: { by: { name: string; role: string }; w2: number; afterHours: number; summary: string },
): Submission {
  const c = mockCandidates.find((x) => x.id === candidateId)!;
  const j = mockJobs.find((x) => x.id === jobId)!;
  const submittedAt = new Date(NOW_MS - daysAgo * DAY_MS);
  const at = (hours: number) => new Date(submittedAt.getTime() + hours * 3600000).toISOString();
  const activity_notes: SubmissionNote[] = [
    { id: `${id}-n0`, note: "Submitted candidate to job — profile shared for submittal review.", user_name: RIYA.name, user_role: RIYA.role, created_at: submittedAt.toISOString(), note_type: "internally_submitted" },
    ...timeline.map((t, k) => ({ id: `${id}-n${k + 1}`, note: t.note, user_name: t.who.name, user_role: t.who.role, created_at: at(t.afterHours), note_type: t.type ?? null })),
  ];
  const changes: DealSheetChange[] = [];
  let snapshot = buildDealSnapshot(j);
  if (dealEdit) {
    // Snapshot reflects the EDITED values; the audit entry keeps the diff.
    snapshot = buildDealSnapshot(j, dealEdit.w2);
    const editAt = at(dealEdit.afterHours);
    changes.push({ id: `${id}-dc1`, user_name: dealEdit.by.name, user_role: dealEdit.by.role, summary: dealEdit.summary, created_at: editAt });
    activity_notes.push({ id: `${id}-ndc`, note: `Deal sheet updated — ${dealEdit.summary}`, user_name: dealEdit.by.name, user_role: dealEdit.by.role, created_at: editAt });
  }
  const lastAt = activity_notes[activity_notes.length - 1].created_at;
  return {
    id, candidate_id: candidateId, job_id: jobId, stage, status: "active", notes: null,
    internal_job_id: j.internal_job_id ?? null,
    activity_notes,
    deal_sheet: snapshot,
    deal_sheet_saved_by: RIYA.name,
    deal_sheet_saved_at: submittedAt.toISOString(),
    deal_sheet_changes: changes,
    last_activity_at: lastAt, created_at: submittedAt.toISOString(), updated_at: lastAt,
    candidate_name: `${c.first_name} ${c.last_name}`,
    candidate_specialty: c.specialty, candidate_location: c.location,
    job_title: j.title, client: j.client || j.facility || null, job_location: j.location,
    // v82 — the tile shows the FACILITY (the hospital — NOT the client, e.g.
    // "Aya is the client, the facility is the hospital name") + the job's
    // profession + specialty line ("Job ID → profession+specialty → facility → location")
    facility: j.facility || null,
    profession: j.profession || null,
    specialty: j.specialty || null,
    start_date: j.start_date || null,
    end_date: j.end_date || null,
  };
}

let mockSubmissions: Submission[] = [
  // ===== v41: 4 submissions across the 5-candidate working set =====
  // cand-1 Aisha Khan — ACTIVE placement at Riverside Medical (started 21d ago,
  // 13-week assignment). Last timeline note = the compliance-side timesheet flag (2d ago)
  // → drives the "call for timesheet" task + the urgent AI alert.
  mkSubmission("sub-1", "cand-1", "job-9", "PLACED", 30, [
    { who: ADMIN, note: "Submittal review complete — profile looks good.", afterHours: 5 },
    { who: ADMIN, note: "Approved by account manager — sending to client today.", afterHours: 24 },
    { who: ADMIN, note: "Client interested — interview scheduled for this week.", afterHours: 72 },
    { who: RIYA, note: "Interview done — client loved her ICU background. Offer coming.", afterHours: 120 },
    { who: RIYA, note: "Offer accepted — start date confirmed with the facility.", afterHours: 168 },
    { who: ADMIN, note: "Assignment started — first day confirmed by the facility.", afterHours: 216 },
    { who: RIYA, note: "Week-1 check-in done — she is happy at the unit, no concerns.", afterHours: 360 },
    { who: COMPLIANCE, note: "Timesheet for last week is still pending — Aisha hasn't submitted her hours yet.", afterHours: 672 },
  ]),
  // cand-2 Rohit Sharma — ONBOARDING (starts in 5d): candidate NOT RESPONDING + a
  // background-check discrepancy from the compliance team.
  mkSubmission("sub-2", "cand-2", "job-20", "PLACED", 12, [
    { who: ADMIN, note: "Submittal review complete — profile looks good.", afterHours: 5 },
    { who: ADMIN, note: "Approved by account manager — sending to client today.", afterHours: 24 },
    { who: ADMIN, note: "Client interested — interview scheduled for this week.", afterHours: 72 },
    { who: RIYA, note: "Interview done — client very happy, offer extended.", afterHours: 120 },
    { who: RIYA, note: "Offer accepted — onboarding started, start date confirmed.", afterHours: 168 },
    { who: COMPLIANCE, note: "Background check ordered — awaiting results.", afterHours: 216 },
    { who: COMPLIANCE, note: "Background check came back with a discrepancy — needs review before clearance.", afterHours: 264 },
  ]),
  // cand-3 Priya Nair — ONBOARDING (starts in 9d): license verification hit at the board.
  mkSubmission("sub-3", "cand-3", "job-3", "PLACED", 10, [
    { who: ADMIN, note: "Approved by account manager — sending to client today.", afterHours: 24 },
    { who: ADMIN, note: "Client moved fast — interview scheduled this week.", afterHours: 60 },
    { who: RIYA, note: "Interview done — offer accepted, start date confirmed.", afterHours: 120 },
    { who: COMPLIANCE, note: "State license verification submitted to the board — in progress.", afterHours: 168 },
    { who: COMPLIANCE, note: "License verification hit — the board flagged the application as incomplete, additional documents required.", afterHours: 192 },
  ]),
  // cand-5 Sneha Patel — SUBMITTED (Offer stage, v76): the client's decision came in —
  // OFFER extended, so the recruiter's own Submitted page shows Add notes + Accept
  // offer / Reject offer for her (the user: "jab offer ajaye toh recruiter side me bhi
  // dashboard me uss candidate ko submitted me add notes aur uske neeche accept offer
  // aur reject offer dikhe").
  mkSubmission("sub-4", "cand-5", "job-1", "OFFER", 5, [
    { who: ADMIN, note: "Submittal review complete — profile looks good.", afterHours: 5 },
    { who: ADMIN, note: "Approved by account manager — sending to client today.", afterHours: 24 },
    { who: ADMIN, note: "Client received profile — feedback expected in a few days.", afterHours: 48 },
    { who: ADMIN, note: "Client interested — interview scheduled.", afterHours: 72 },
    { who: RIYA, note: "Interview done — client liked her.", afterHours: 96, type: "feedback" },
    // v117 — afterHours 90 (was 120): the offer landed ~30 hrs ago, so the
    // Pipeline page's momentum cards demo BOTH buckets — Sneha = Offers > 24 hrs
    // (chase), Ryan Park's morning offer = Offers < 24 hrs (fresh).
    { who: ADMIN, note: "Client called back — OFFER extended at the confirmed bill rate. Waiting on the candidate's decision.", afterHours: 90 },
  ]),
];

// Start dates drive the Onboarding (start in the future) vs Placement (already started) split
{
  const isoDate = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY_MS).toISOString().split("T")[0];
  // sub-1 Aisha — ACTIVE: started 21d ago, 13-week assignment (ends in 70d)
  const s1 = mockSubmissions.find(s => s.id === "sub-1");
  if (s1) {
    s1.start_date = isoDate(-21); s1.end_date = isoDate(70);
    s1.placement_stage = "first_day"; s1.extension_requested = false; (s1 as any).extension_status = "none";
  }
  // sub-2 Rohit — ONBOARDING: starts in 5d, not responding, compliance 60%
  const s2 = mockSubmissions.find(s => s.id === "sub-2");
  if (s2) { s2.start_date = isoDate(5); s2.onboarding_stage = "not_responding"; s2.compliance_pct = 60; s2.fdi_status = "waiting"; }
  // sub-3 Priya — ONBOARDING: starts in 9d, license verification stuck at 55%
  const s3 = mockSubmissions.find(s => s.id === "sub-3");
  if (s3) { s3.start_date = isoDate(9); s3.onboarding_stage = "license_verification"; s3.compliance_pct = 55; s3.fdi_status = "waiting"; }

  // Aisha — BLS card expiring in 12 days (drives the docs-expiring task + renewal suggestion)
  const aisha = mockCandidates.find(c => c.id === "cand-1");
  if (aisha) {
    aisha.has_certificate = true;
    aisha.cert_expiry = isoDate(12);
    (aisha as any).certificates = ["BLS"];
    (aisha as any).profile_updated_at = ago(2);
    // v42 — SSN/DOB privacy demo: recruiters see ONLY •••-••-4821 and "Aug 15" (year hidden)
    aisha.has_ssn = true;
    aisha.ssn_last_four = "4821";
    aisha.ssn_full_value = "128664821";
    aisha.ssn_full = true;
    (aisha as any).date_of_birth = "1990-08-15";
  }
}

let mockActivities: any[] = [
  // Global activity feed — v41: synced with the 5-candidate working set
  { id: "act-1", type: "candidate_added", title: "Candidate created: Aisha Khan", description: "RN • ICU • Los Angeles, CA — added by Riya Recruiter", candidate_id: "cand-1", job_id: null, submission_id: null, user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: NOW },
  { id: "act-2", type: "note_added", title: "Note added on Aisha Khan", description: "Called about travel ICU position — very interested, available in 2 weeks.", candidate_id: "cand-1", job_id: null, submission_id: null, user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: NOW },
  { id: "act-3", type: "call_connected", title: "Call — candidate responded: Rohit Sharma", description: "Discussed ER travel contract in Austin. Asked for job details by email.", candidate_id: "cand-2", job_id: null, submission_id: null, user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: NOW },
  { id: "act-4", type: "email_sent", title: "Email sent to Rohit Sharma", description: "Shared the ER travel job with the pay package.", candidate_id: "cand-2", job_id: null, submission_id: null, user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: NOW },
  { id: "act-5", type: "candidate_submitted", title: "Aisha Khan submitted to Job #009 — RN ICU", description: "Submitted by recruiter — waiting for submittal review.", candidate_id: "cand-1", job_id: "job-9", submission_id: "sub-1", user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: ago(1) },
  { id: "act-6", type: "note_added", title: "Note on submission — Priya Nair", description: "Submittal review complete — profile looks good.", candidate_id: "cand-3", job_id: "job-3", submission_id: "sub-3", user_id: ADMIN_ID, user_name: "Admin User", created_at: NOW },
  { id: "act-7", type: "stage_changed", title: "Submission approved by AM — Priya Nair", description: "Stage: Submittal Review → AM Approved. Sending to client.", candidate_id: "cand-3", job_id: "job-3", submission_id: "sub-3", user_id: ADMIN_ID, user_name: "Admin User", created_at: NOW },
  { id: "act-8", type: "note_added", title: "Note on submission — Sneha Patel", description: "Interview done — client liked her, decision expected this week.", candidate_id: "cand-5", job_id: "job-1", submission_id: "sub-4", user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: NOW },
  { id: "act-9", type: "note_added", title: "Note on Maria Garcia", description: "Follow-up call — still no answer.", candidate_id: "cand-8", job_id: null, submission_id: null, user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: ago(1) },
  { id: "act-10", type: "call_connected", title: "Call — candidate responded: Maria Garcia", description: "Discussed LTC travel contract — very interested, asked for details by text.", candidate_id: "cand-8", job_id: null, submission_id: null, user_id: RECRUITER_ID, user_name: "Riya Recruiter", created_at: ago(6) },
];

// ==================== v44/v45 NOTIFICATIONS ====================
// The bell feed. Pushed live when:
//   1. the recruiter submits a candidate            → type "submission"
//   2. ANYONE adds a note on a pipeline candidate   → type "note" (funnel / submitted /
//      onboarding / placement — submission notes included)
//   3. a candidate is added to the funnel           → type "funnel" (individual OR mass —
//      a mass add carries mass_count + mass_channel → "N candidates added to your funnel")
//   plus stage moves (interview / rejected / externally submitted), extension
//   requests and withdrawals (submission events).
//
// v45 bell rules:
//   - YOUR OWN actions never appear (actor_id === viewer is filtered out at read time)
//   - only the LAST 3 DAYS are visible
//   - the badge counts unread; opening the bell marks everything read
//   - the panel paginates 10 at a time
type NotifType = "submission" | "note" | "funnel" | "stage" | "extension" | "withdraw" | "job_assign" | "cand_assign" | "task_assign";

let mockNotifications: any[] = [
  // ===== Seed — the same 5-candidate story, all within the last 3 days, newest first =====
  { id: "ntf-1", type: "note" as NotifType, title: "Admin User added a note on Priya Nair", description: "License verification hit — waiting on the updated license document.", candidate_id: "cand-3", submission_id: "sub-3", actor_id: ADMIN_ID, read: false, created_at: agoMin(18) },
  { id: "ntf-2", type: "note" as NotifType, title: "Compliance Team added a note on Aisha Khan", description: "Timesheet for last week is still pending — Aisha hasn't submitted her hours yet.", candidate_id: "cand-1", actor_id: "system-compliance", read: false, created_at: agoMin(45) },
  { id: "ntf-3", type: "stage" as NotifType, title: "Sneha Patel moved to Interview", description: "Submission #001 — PTA advanced to the Interview stage.", candidate_id: "cand-5", submission_id: "sub-4", actor_id: ADMIN_ID, read: false, created_at: agoMin(90) },
  { id: "ntf-4", type: "note" as NotifType, title: "Admin User added a note on Sneha Patel", description: "Interview done — client liked her, decision expected this week.", candidate_id: "cand-5", submission_id: "sub-4", actor_id: ADMIN_ID, read: false, created_at: agoHrs(3) },
  { id: "ntf-5", type: "note" as NotifType, title: "Compliance Team added a note on Rohit Sharma", description: "BG discrepancy flagged — background check shows a mismatch that needs an update.", candidate_id: "cand-2", actor_id: "system-compliance", read: false, created_at: agoHrs(5) },
  { id: "ntf-6", type: "submission" as NotifType, title: "Aisha Khan submitted to #009 — RN ICU", description: "Internally submitted — waiting for submittal review.", candidate_id: "cand-1", job_id: "job-9", submission_id: "sub-1", actor_id: RECRUITER_ID, read: false, created_at: agoHrs(8) },
  { id: "ntf-7", type: "note" as NotifType, title: "Admin User added a note on Aisha Khan", description: "Week-1 check-in — she is happy at the unit, no concerns.", candidate_id: "cand-1", actor_id: ADMIN_ID, read: false, created_at: agoHrs(20) },
  { id: "ntf-8", type: "funnel" as NotifType, title: "Maria Garcia added to your funnel", description: "Added from the candidates list.", candidate_id: "cand-8", actor_id: RECRUITER_ID, read: false, created_at: agoHrs(26) },
  { id: "ntf-9", type: "note" as NotifType, title: "Compliance Team added a note on Maria Garcia", description: "Follow-up call — still no answer.", candidate_id: "cand-8", actor_id: "system-compliance", read: false, created_at: agoHrs(30) },
  { id: "ntf-10", type: "submission" as NotifType, title: "Sneha Patel submitted to #001 — PTA", description: "Internally submitted by the recruiter.", candidate_id: "cand-5", job_id: "job-1", submission_id: "sub-4", actor_id: RECRUITER_ID, read: false, created_at: agoHrs(48) },
  { id: "ntf-11", type: "submission" as NotifType, title: "Priya Nair submitted to #003 — RN MedSurg", description: "Internally submitted by the recruiter.", candidate_id: "cand-3", job_id: "job-3", submission_id: "sub-3", actor_id: RECRUITER_ID, read: false, created_at: agoHrs(56) },
  { id: "ntf-12", type: "stage" as NotifType, title: "Priya Nair moved to Externally Submitted", description: "Submission #003 — RN MedSurg approved internally and sent to the client.", candidate_id: "cand-3", submission_id: "sub-3", actor_id: ADMIN_ID, read: false, created_at: agoHrs(60) },
  { id: "ntf-13", type: "funnel" as NotifType, title: "4 candidates added to your funnel", description: "Mass email — 4 candidates entered the funnel together.", candidate_id: "cand-8", mass_count: 4, mass_channel: "email", actor_id: "system-mass", read: true, created_at: agoHrs(64) },
  { id: "ntf-14", type: "note" as NotifType, title: "Compliance Team added a note on Rohit Sharma", description: "Drug & physical screening scheduled for Friday.", candidate_id: "cand-2", actor_id: "system-compliance", read: true, created_at: agoHrs(70) },
  { id: "ntf-15", type: "note" as NotifType, title: "Compliance Team added a note on Aisha Khan", description: "BLS certification expires in 12 days — renewal reminder sent.", candidate_id: "cand-1", actor_id: "system-compliance", read: false, created_at: agoHrs(12) },
  { id: "ntf-16", type: "note" as NotifType, title: "Admin User added a note on Priya Nair", description: "Client asked for two more references — recruiter to follow up.", candidate_id: "cand-3", submission_id: "sub-3", actor_id: ADMIN_ID, read: false, created_at: agoHrs(16) },
  { id: "ntf-17", type: "note" as NotifType, title: "Compliance Team added a note on Rohit Sharma", description: "Onboarding documents still incomplete — offer letter and I-9 pending.", candidate_id: "cand-2", actor_id: "system-compliance", read: false, created_at: agoHrs(40) },
];

/** v56 — display name + role of WHOEVER is signed in right now. Notes, deal-sheet
 *  edits and other timeline entries used to hardcode "Admin User"/"Riya Recruiter",
 *  so a note written by the MANAGER (or Aarav/Neha) was attributed to the wrong
 *  person in bells and task cards. Every runtime-authored entry now carries the
 *  real session identity. */
function sessionUserName(): string {
  const u = Object.values(mockUsers).find((x) => x.id === _currentUserId);
  return u ? `${u.first_name} ${u.last_name}` : "Riya Recruiter";
}
function sessionUserRole(): string {
  const u = Object.values(mockUsers).find((x) => x.id === _currentUserId);
  return u?.role === "admin" ? "admin" : u?.role === "manager" ? "manager" : "recruiter";
}

/** Push one notification. Newest first. actor_id = who DID it (their own actions
 *  are hidden from their own bell at read time). read starts false.
 *  target_user_id (v48) — when set, ONLY that user (+ admin) sees the item
 *  (job/candidate assignments are private between manager and the recruiter). */
function pushNotification(n: { type: NotifType; title: string; description?: string; candidate_id?: string | null; job_id?: string | null; submission_id?: string | null; mass_count?: number; mass_channel?: string; actor_id?: string | null; target_user_id?: string | null }) {
  mockNotifications.unshift({
    id: uid(),
    created_at: new Date().toISOString(),
    actor_id: _currentUserId || RECRUITER_ID,
    read: false,
    ...n,
  });
  if (mockNotifications.length > 40) mockNotifications.length = 40;
}

/** The candidate's current stage list view — open the list where the candidate
 *  is NOW, never the profile. */
function pipelineViewOf(candidateId: string | null | undefined): "funnel" | "submitted" | "onboarding" | "placement" {
  if (candidateId) {
    const c = mockCandidates.find((x) => x.id === candidateId);
    if (c && c.status === "assigned") {
      const active = mockSubmissions.find(
        (s) => s.candidate_id === c.id && s.status === "active" && s.stage !== "REJECTED"
      );
      if (active) {
        if (active.stage === "PLACED") {
          const started = active.start_date && new Date(active.start_date).getTime() <= Date.now();
          return started ? "placement" : "onboarding";
        }
        return "submitted";
      }
      return "funnel";
    }
  }
  return "funnel";
}

// ==================== v41 SIGNAL ENGINE ====================
// Tasks are NOT hand-entered. The engine reads each candidate's MERGED timeline
// (contact logs + every submission note — recruiter, AM, compliance) and OPENS a
// task when a problem signal appears in a note. A later resolution note CLOSES it.
// Because tasks + AI alerts both re-derive from the same note state, fixing the
// underlying issue (e.g. adding a note "timesheet received") makes the task AND
// the AI alert disappear on the next refresh — nothing goes stale.

export interface TriggerNote { note: string; author: string; role: string; created_at: string }

export interface OpenSignal {
  key: string;                  // signal id (timesheet, bg_flag, no_reply…)
  task_key: string;             // stable key — links the AI panel's "Task added" chip
  stage: "active" | "onboarding" | "submitted" | "funnel";
  priority: number;             // 0 replied · 1 critical · 2 act today · 3 follow-up · 4 redirect · 5 default
  title: string;
  subtitle: string;
  badge: string;
  badge_tone: "emerald" | "amber" | "red" | "slate" | "blue" | "violet";
  trigger: TriggerNote | null;  // the note that opened it — shown with author + time
}

interface SignalDef {
  key: string;
  stage: "active" | "onboarding" | "submitted" | "funnel";
  topic: RegExp;                // the note must be ABOUT this topic…
  open: RegExp;                 // …and carry a problem word to OPEN
  close: RegExp;                // a later topic note with a resolution word CLOSES
  priority: number;
  badge: string;
  badge_tone: OpenSignal["badge_tone"];
  title: (n: string) => string;
  subtitle: (n: string) => string;
}

const SIGNAL_DEFS: SignalDef[] = [
  // ===== ACTIVE (on assignment) =====
  {
    key: "timesheet", stage: "active",
    topic: /timesheet|time sheet/i,
    open: /pending|not submitted|hasn'?t submitted|haven'?t submitted|missing|late|overdue|still/i,
    close: /received|submitted|approved|processed|uploaded|resolved|caught up|done|cleared/i,
    priority: 2, badge: "Timesheet", badge_tone: "red",
    title: (n) => `Call ${n} — timesheet pending`,
    subtitle: (n) => `${n}'s hours are not in yet — chase before the payroll cutoff`,
  },
  {
    key: "call_off", stage: "active",
    topic: /call ?off|no ?show|called out|absent|shift coverage/i,
    open: /called (out|off)|no ?show|didn'?t show|absent (today|this|last)|left mid/i,
    close: /back at work|covered|resolved|returned|spoke|talked|sorted/i,
    priority: 1, badge: "Call off", badge_tone: "red",
    title: (n) => `${n} called off — check the unit and the candidate`,
    subtitle: () => `Confirm what happened, whether the shift got covered and how the client reacted`,
  },
  {
    key: "termination", stage: "active",
    topic: /terminat|ended early|contract ended|released early/i,
    open: /terminat|ended early|contract ended early|released early/i,
    close: /re-?placed|new contract|new job|pitched|resolved|started at/i,
    priority: 1, badge: "Terminated", badge_tone: "red",
    title: (n) => `Call ${n} today — assignment terminated`,
    subtitle: () => `Client ended the assignment early — call the candidate and pitch a new contract while they're free`,
  },
  {
    key: "extension", stage: "active",
    topic: /extension|extend/i,
    open: /requested|asked to extend|wants to extend|extension pending|waiting on/i,
    close: /approved|accepted|declined|closed|resolved|confirmed with/i,
    priority: 3, badge: "Extension", badge_tone: "blue",
    title: (n) => `Follow up the extension for ${n}`,
    subtitle: () => `Client asked to extend — confirm the new end date and get the updated deal sheet approved`,
  },
  // ===== ONBOARDING (offer accepted → start date) =====
  {
    key: "bg_flag", stage: "onboarding",
    topic: /background check|bg check|bg report|background report|background/i,
    open: /discrepanc|flag|hit|failed|review|issue|problem/i,
    close: /clear|cleared|passed|no issues|resolved|approved|complete|came back clean/i,
    priority: 2, badge: "BG check", badge_tone: "red",
    title: (n) => `BG check flagged — ${n}`,
    subtitle: () => `Background check came back with a discrepancy — review the report and update the client on a possible start delay`,
  },
  {
    key: "felony", stage: "onboarding",
    topic: /felony|criminal record|criminal hit/i,
    open: /felony|criminal record|criminal hit/i,
    close: /resolved|cleared|false positive|waived|explained|client ok|client okay/i,
    priority: 1, badge: "Felony hit", badge_tone: "red",
    title: (n) => `Felony hit on ${n}'s background check — review with the AM`,
    subtitle: () => `Do not clear onboarding until this is reviewed — loop in the account manager and document the outcome`,
  },
  {
    key: "license", stage: "onboarding",
    topic: /license|licensure/i,
    open: /hit|stuck|incomplete|failed|pending|expire|expired|flag|denied|rejected|snag/i,
    close: /verified|approved|cleared|received|issued|resolved|complete|renewed|came through/i,
    priority: 2, badge: "License", badge_tone: "amber",
    title: (n) => `License verification stuck — ${n}`,
    subtitle: () => `Board flagged the application — collect the additional documents and keep the client posted on the start date`,
  },
  {
    key: "docs_pending", stage: "onboarding",
    topic: /\bdocs\b|documents|paperwork|packet|fdi|i-9|w-4|immuniz|upload|compliance pack/i,
    open: /pending|missing|not received|waiting|awaiting|incomplete|not uploaded|still needed/i,
    close: /received|uploaded|complete|collected|submitted|resolved|cleared|all clear/i,
    priority: 3, badge: "Docs pending", badge_tone: "amber",
    title: (n) => `Collect pending onboarding docs — ${n}`,
    subtitle: () => `Compliance pack incomplete — send the checklist and offer to help upload`,
  },
  {
    key: "drug_physical", stage: "onboarding",
    topic: /drug screen|drug test|\bphysical\b/i,
    open: /pending|scheduled|failed|diluted|awaiting|outstanding|queued/i,
    close: /passed|cleared|completed|done|negative|came back/i,
    priority: 3, badge: "Drug & physical", badge_tone: "amber",
    title: (n) => `Physical & drug screen — ${n}`,
    subtitle: () => `Result outstanding — chase the clinic and update the compliance %`,
  },
  {
    key: "no_reply", stage: "onboarding",
    topic: /./i,
    open: /no reply|not picking|not responding|no answer|ghost|not reachable|unreachable|silent/i,
    close: /replied|connected|spoke|responded|reached|talked|picked up|came back/i,
    priority: 1, badge: "Not responding", badge_tone: "red",
    title: (n) => `Chase ${n} — not responding`,
    subtitle: () => `No reply to calls or texts — try every means (email + call + text), the start date is close`,
  },
  {
    key: "start_delayed", stage: "onboarding",
    topic: /start date|\bstart\b/i,
    open: /pushed|delayed|postponed|moved|slipped/i,
    close: /confirmed|scheduled|set|rescheduled|locked/i,
    priority: 3, badge: "Start delayed", badge_tone: "amber",
    title: (n) => `Start date moved — re-confirm with ${n}`,
    subtitle: () => `Facility pushed the start date — confirm the new date with the candidate and update the client`,
  },
  // ===== SUBMITTED (in client workflow) — v42: AI recommendations only (the
  // Submitted task group keeps its stage-based tasks; these never auto-create one) =====
  {
    key: "sub_no_response", stage: "submitted",
    topic: /submit|submittal|client|feedback|interview|offer|profile/i,
    open: /internally submitted|submitted candidate|submitted to job|submitted the profile|profile shared for submittal/i,
    close: /client (received|responded|replied|interested|passed)|feedback (expected|received|coming)|interview (scheduled|done|feedback)|offer (extended|received|accepted|coming)|rejected/i,
    priority: 2, badge: "Client update", badge_tone: "blue",
    title: (n) => `No client update yet on ${n}'s submission`,
    subtitle: () => `The submission is sitting with the client — call the client manager for a status update instead of waiting`,
  },
  {
    key: "sub_feedback", stage: "submitted",
    topic: /feedback|interview|client|offer/i,
    open: /feedback (received|came|aya|arrived|from)|client (liked|loved|was impressed|impressed|has concerns|raised concerns|gave feedback|sent feedback)|(positive|negative|mixed|great|good) feedback/i,
    close: /feedback (relayed|shared|passed|forwarded)|relayed (the )?feedback|candidate informed|coach(ed)?|next round scheduled/i,
    priority: 1, badge: "Feedback", badge_tone: "violet",
    title: (n) => `Feedback received on ${n}'s submission — act on it`,
    subtitle: () => `If the feedback is positive, push for the next round or the offer today; if there are concerns, coach the candidate first`,
  },
  {
    key: "sub_offer", stage: "submitted",
    topic: /offer|interview|client|feedback/i,
    open: /offer (received|extended|made|came|aya)|got (an )?offer|offer from|offered (her|him|them|the)/i,
    close: /offer (accepted|declined|negotiated|closed)|accepted the offer|onboarding started|started onboarding|placement (started|created)/i,
    priority: 1, badge: "Offer", badge_tone: "emerald",
    title: (n) => `Offer for ${n} — lock the details today`,
    subtitle: () => `Confirm the rate and start date with the candidate, then start BG + drug screen immediately so the placement doesn't stall`,
  },
  {
    key: "sub_rejected", stage: "submitted",
    topic: /reject|client|feedback|interview|offer|submit/i,
    open: /reject|declined|passed on (him|her|them|the candidate)|client passed|not moving forward/i,
    close: /reason (noted|documented|recorded|on record)|redirect|submitted to (a )?new|pitched (a )?new|next submission/i,
    priority: 2, badge: "Rejected", badge_tone: "red",
    title: (n) => `${n} was rejected — get the reason and redirect`,
    subtitle: () => `Put the rejection reason on record, tell the candidate honestly, then line up the next submission while the profile is warm`,
  },
  {
    key: "sub_external", stage: "submitted",
    topic: /external|submi/i,
    open: /externally submitted|external submission|already (submitted|interviewing) (elsewhere|with)|with another agency|submitted elsewhere/i,
    close: /not submitted externally|no (other|external) submission|confirmed.*exclusiv|not submitted elsewhere/i,
    priority: 3, badge: "External check", badge_tone: "amber",
    title: (n) => `Check external submissions for ${n}`,
    subtitle: () => `The candidate may already be submitted elsewhere — confirm before pushing to the client, duplicate submissions damage the relationship`,
  },
  // ===== FUNNEL (v43 — being courted) =====
  {
    key: "funnel_docs", stage: "funnel",
    topic: /\bdocs?\b|documents|paperwork|compliance pack|credential/i,
    open: /pending|missing|incomplete|not (all )?sent|sent (some|partial|only)|waiting|awaiting|still needed|partial/i,
    close: /received|uploaded|complete|collected|submitted|all (sent|clear|docs|received)|full package|everything (received|in)/i,
    priority: 3, badge: "Docs pending", badge_tone: "amber",
    title: (n) => `Collect ${n}'s pending docs`,
    subtitle: () => `The profile is missing documents — chase the FULL package; partial docs stall the submittal later`,
  },
  {
    key: "funnel_rtr", stage: "funnel",
    topic: /\brtr\b|rate terms|rate confirmation|rate sheet/i,
    open: /rtr (pending|not sent|needed|awaiting|pending)|send (the |her |his )?rtr|rtr not|needs? (the )?rtr|waiting on (the )?rtr|not sent yet/i,
    close: /rtr (sent|shared|signed|received|done|confirmed|out)|sent the rtr|signed the rtr/i,
    priority: 3, badge: "RTR", badge_tone: "blue",
    title: (n) => `Send the RTR to ${n}`,
    subtitle: () => `The RTR is still pending — send it so the candidate can lock the rate and terms`,
  },
  {
    key: "funnel_no_job", stage: "funnel",
    topic: /(no|not) matching|no (job|opening|roles?) (right now|available|for)|nothing (available|open|matching)|no suitable|checking other/i,
    open: /no matching|no job|nothing available|nothing open|no openings|no suitable|checking other|don'?t have anything/i,
    close: /found (a|one|new)|job (came|opened|matched)|matching job|new (job|requirement|order)|pitched/i,
    priority: 3, badge: "No job", badge_tone: "amber",
    title: (n) => `No matching job for ${n} right now`,
    subtitle: () => `Keep them warm — a referral or a fresh job order unblocks this; don't let the conversation die`,
  },
  {
    key: "funnel_rate", stage: "funnel",
    topic: /pay|\brate\b|money|wage|bill rate|pay package|compensation/i,
    open: /asking (for )?(more|\$|too much)|wants? more (money|pay)|more money|too high|above (the )?bill|pay gap|negotiat|higher pay|paying more|wants?\s+\$|asking\s+\$/i,
    close: /agreed|accepted|aligned|settled|came down|ok(ay)? with|comfortable|closed|met in the middle/i,
    priority: 3, badge: "Pay gap", badge_tone: "red",
    title: (n) => `Align pay expectations with ${n}`,
    subtitle: () => `They're asking above the bill rate — reset expectations or find a better-paying package before it dies`,
  },
  {
    key: "funnel_referral", stage: "funnel",
    topic: /referr/i,
    open: /referred|gave a referral|referral (given|received|came|from)|has a referral|named (a|his|her)|warm lead/i,
    close: /referral (added|created|contacted|logged|called)|called the referral|added the referral|referral (is )?in the (system|funnel)/i,
    priority: 3, badge: "Referral", badge_tone: "violet",
    title: (n) => `${n} gave a referral — log and follow up`,
    subtitle: () => `A referral is the warmest lead there is — call them today while the goodwill is fresh`,
  },
];

/** Which pipeline stage a working candidate is sitting in right now. */
function candidatePipelineStage(cand: any, subs: any[]): OpenSignal["stage"] {
  const placed = subs.filter(s => s.stage === "PLACED" && s.status === "active");
  const started = placed.find(s => !s.start_date || new Date(s.start_date).getTime() <= Date.now());
  if (started) return "active";
  if (placed.length) return "onboarding";
  if (subs.some(s => s.status === "active" && ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage))) return "submitted";
  return "funnel";
}

/** Merged chronological timeline — contact logs + every submission note (who + when).
 *  v43 — silent logs (bare call / email / SMS attempts) are NOT part of the story:
 *  only notes and real events drive the signals. */
function mergedTimeline(cand: any, subs: any[]): TriggerNote[] {
  const items: TriggerNote[] = [];
  (cand.contact_logs || []).forEach((l: any) => {
    if (l.silent || !l.note) return;
    items.push({ note: detectText(l.note, l.note_type), author: l.user_name || "—", role: /admin|compliance/i.test(l.user_name || "") ? "admin" : "recruiter", created_at: l.created_at });
  });
  subs.forEach((s) => (s.activity_notes || []).forEach((n: any) =>
    items.push({ note: detectText(n.note, n.note_type), author: n.user_name || "—", role: n.user_role || "recruiter", created_at: n.created_at })));
  return items.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

/** v43 — notes are shown (and fed to the engine) EXACTLY as the recruiter wrote
 *  them — no hints are appended anymore, and the note-type badges are gone. The
 *  signal engine reads the recruiter's own wording, nothing else. */
const detectText = (raw: unknown, _noteType?: unknown): string => String(raw || "");

/** Walk the timeline once per signal — problem note OPENS it, later resolution note CLOSES it. */
function detectSignals(cand: any, subs: any[]): { stage: OpenSignal["stage"]; signals: OpenSignal[] } {
  const stage = candidatePipelineStage(cand, subs);
  const timeline = mergedTimeline(cand, subs);
  const out: OpenSignal[] = [];

  // v43 — Active + Onboarding run the full signal walk; FUNNEL runs its own defs
  // (docs pending / RTR / no job / pay gap / referral) so those situations become
  // tasks. Submitted stays out — the Submitted group keeps its stage-based tasks.
  if (stage === "active" || stage === "onboarding" || stage === "funnel") {
    for (const def of SIGNAL_DEFS) {
      if (def.stage !== stage) continue;
      let open: TriggerNote | null = null;
      for (const t of timeline) {
        if (!def.topic.test(t.note)) continue;
        if (open && def.close.test(t.note)) open = null;      // resolution → closed
        else if (def.open.test(t.note)) open = t;             // problem → open (latest wins)
      }
      if (open) {
        out.push({
          key: def.key, task_key: `${def.key}:${cand.id}`, stage,
          priority: def.priority, title: def.title(cand.first_name),
          subtitle: def.subtitle(cand.first_name),
          badge: def.badge, badge_tone: def.badge_tone, trigger: open,
        });
      }
    }
    // Data-driven signals (no note needed)
    if (stage === "active") {
      subs.filter(s => s.stage === "PLACED" && s.status === "active").forEach((s) => {
        const ext = (s as any).extension_status ?? (s.extension_requested ? "requested" : "none");
        if (ext === "requested") {
          out.push({
            key: "extension", task_key: `extension:${cand.id}`, stage, priority: 3,
            title: `Follow up the extension for ${cand.first_name}`,
            subtitle: `Client asked to extend — confirm the new end date and get the updated deal sheet approved`,
            badge: "Extension", badge_tone: "blue", trigger: null,
          });
        }
      });
      const expDays = [cand.cert_expiry, cand.license_expiry].filter(Boolean)
        .map((d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / DAY_MS))
        .filter((d: number) => d >= 0 && d <= 14)
        .sort((a: number, b: number) => a - b)[0];
      const renewedRecently = timeline.some(t =>
        /renew|new cert|re-?cert|uploaded new|extended/i.test(t.note) &&
        Date.now() - new Date(t.created_at).getTime() < 30 * DAY_MS);
      if (expDays !== undefined && !renewedRecently) {
        out.push({
          key: "docs_expiring", task_key: `docs_expiring:${cand.id}`, stage, priority: 3,
          title: `${cand.first_name}'s BLS/license expires in ${expDays} day${expDays === 1 ? "" : "s"} — start the renewal`,
          subtitle: `An expiring credential mid-assignment can suspend the placement — get the renewal moving now`,
          badge: "Expiring", badge_tone: "amber", trigger: null,
        });
      }
    }
  }
  return { stage, signals: out };
}

// ==================== AI INSIGHTS (Groq-quality fallback — the route reuses this) ====================

export interface AiInsight {
  id: string;
  stage: string;               // active | onboarding | submitted | funnel
  priority: number;            // 1 act now · 2 today · 3 good to do
  title: string;
  why: string;
  candidate_id: string | null;
  candidate_name: string | null;
  task_title: string | null;   // one click → Make Task
  task_key: string | null;     // matches an existing task → "Task added" chip
}

export interface DailyLog {
  stage: string;
  candidate_id: string;
  candidate_name: string;
  note: string;
  author: string;
  role: string;
  created_at: string;
}

/** The AI alert copy per signal — "task is auto-created, alert explains WHY it's urgent". */
const SIGNAL_ADVICE: Record<string, { priority: number; title: (n: string) => string; why: (n: string) => string; task: (n: string) => string }> = {
  timesheet: { priority: 1, title: (n) => `Urgent: call ${n} for the timesheet`, why: (n) => `If the timesheet stays pending, the incentive gets held up — call ${n} now and get last week's hours submitted before the payroll cutoff.`, task: (n) => `Call ${n} — timesheet` },
  call_off: { priority: 1, title: (n) => `${n} called off — protect the client relationship`, why: (n) => `A call-off leaves the unit short-staffed — check whether the shift got covered, how the client reacted and whether ${n} is okay for the next shift.`, task: (n) => `Follow up ${n}'s call-off` },
  termination: { priority: 1, title: (n) => `Call ${n} today — assignment terminated`, why: (n) => `The client ended the assignment early — call ${n} while they're free, pitch a new contract the same day and log their availability.`, task: (n) => `Call ${n} — re-pitch after termination` },
  // ===== v42 — Submitted stage advice =====
  sub_no_response: { priority: 2, title: (n) => `No client update yet on ${n}'s submission`, why: (n) => `The submission is sitting with the client without a response — call the client manager for a status update; a nudge often speeds the feedback up.`, task: (n) => `Call client — follow up on ${n}'s submission` },
  sub_feedback: { priority: 1, title: (n) => `Feedback received on ${n}'s submission — act on it`, why: (n) => `The client sent feedback on ${n} — if it's positive, push for the next round or the offer today; if there are concerns, coach ${n} before anything else.`, task: (n) => `Act on ${n}'s client feedback` },
  sub_offer: { priority: 1, title: (n) => `Offer for ${n} — lock the details today`, why: (n) => `An offer is on the table — confirm the rate and start date with ${n}, then start BG + drug screen immediately so the placement doesn't stall.`, task: (n) => `Close ${n}'s offer — rate + start date` },
  sub_rejected: { priority: 2, title: (n) => `${n} was rejected — get the reason and redirect`, why: (n) => `Put the rejection reason on record and tell ${n} honestly — then line up the next submission while the profile is still warm.`, task: (n) => `Redirect ${n} after rejection` },
  sub_external: { priority: 2, title: (n) => `Check external submissions for ${n}`, why: (n) => `${n} may already be submitted elsewhere — confirm before pushing to the client; duplicate submissions damage the client relationship.`, task: (n) => `Confirm ${n}'s external submission status` },
  extension: { priority: 2, title: (n) => `Confirm the extension details with ${n}`, why: (n) => `The client asked to extend — confirm the new end date with ${n} and get the updated deal sheet approved so payroll doesn't break mid-extension.`, task: (n) => `Confirm ${n}'s extension dates` },
  bg_flag: { priority: 1, title: (n) => `Update the client about ${n}'s BG discrepancy`, why: (n) => `The background check came back with a flag — review the report first, then give the client a realistic start-date update before they hear it from the facility.`, task: (n) => `Review ${n}'s BG report + update client` },
  felony: { priority: 1, title: (n) => `Felony hit — review before any clearance`, why: (n) => `${n}'s background check shows a criminal record hit — loop in the account manager today and document the outcome before onboarding moves forward.`, task: (n) => `Review ${n}'s felony hit with the AM` },
  license: { priority: 1, title: (n) => `License verification hit — get the pending documents`, why: (n) => `The board flagged the application as incomplete — ask ${n} for the additional documents today and keep the client posted so the start date doesn't slip silently.`, task: (n) => `Chase ${n}'s license documents` },
  docs_pending: { priority: 2, title: (n) => `Collect ${n}'s pending onboarding docs`, why: (n) => `The compliance pack is incomplete — send the checklist and offer to hop on a call and upload together; every pending day pushes the start date.`, task: (n) => `Collect ${n}'s docs` },
  drug_physical: { priority: 2, title: (n) => `Chase the physical & drug screen result for ${n}`, why: (n) => `The result is outstanding — chase the clinic; a failed or diluted test needs a retest scheduled immediately to protect the start date.`, task: (n) => `Chase ${n}'s drug screen` },
  no_reply: { priority: 1, title: (n) => `${n} is not responding — try every means`, why: (n) => `No reply to calls or texts and the start date is close — email, call AND text today, we need to get them started. Still silent? Flag a possible back-out to the AM.`, task: (n) => `Chase ${n} — every channel` },
  start_delayed: { priority: 2, title: (n) => `Re-confirm the new start date with ${n}`, why: (n) => `The facility moved the start — confirm the new date with ${n} in writing, then update the client and the deal-sheet dates.`, task: (n) => `Re-confirm ${n}'s start date` },
  docs_expiring: { priority: 2, title: (n) => `Start the renewal — credential expiring soon`, why: (n) => `An expiring BLS/license mid-assignment can suspend the placement and pause pay — start the renewal now, don't wait for expiry week.`, task: (n) => `Start ${n}'s renewal` },
  // ===== v43 — Funnel stage advice =====
  funnel_docs: { priority: 3, title: (n) => `Collect ${n}'s pending docs`, why: (n) => `${n}'s profile is missing documents — chase the FULL package; partial docs stall the submittal the day a matching job finally opens.`, task: (n) => `Collect ${n}'s pending docs` },
  funnel_rtr: { priority: 3, title: (n) => `Send the RTR to ${n}`, why: (n) => `The RTR is still pending — send it so ${n} can lock the rate and terms; without it the submission can't move when a job opens.`, task: (n) => `Send ${n} the RTR` },
  funnel_no_job: { priority: 3, title: (n) => `No matching job for ${n} right now`, why: (n) => `Nothing matches ${n} today — keep them warm (a quick text, a status check) and watch for a fresh job order; don't let the conversation die.`, task: (n) => `Find a matching job for ${n}` },
  funnel_rate: { priority: 2, title: (n) => `Align pay expectations with ${n}`, why: (n) => `${n} is asking above the bill rate — reset expectations now or find a better-paying package before the conversation dies on its own.`, task: (n) => `Align pay with ${n}` },
  funnel_referral: { priority: 2, title: (n) => `${n} gave a referral — call them today`, why: (n) => `A referral is the warmest lead there is — log ${n}'s referral, call them today while the goodwill is fresh, and feed your funnel.`, task: (n) => `Call ${n}'s referral` },
};

/**
 * Build AI insights from the 4 stage boxes' daily logs (the last 7 days of notes/activities)
 * + the precomputed "opportunities" (touchbase, job match, client nudges).
 * This is the single source of truth for the AI panel — the /api/ai/dashboard-insights
 * route uses it as the fallback and as the grounding contract for Groq.
 */
export function buildInsightsFromLogs(
  logs: DailyLog[],
  opportunities: AiInsight[] = [],
): AiInsight[] {
  const out: AiInsight[] = [];
  let n = 0;
  const push = (i: Omit<AiInsight, "id">) => out.push({ id: `ins-${++n}`, ...i });

  // 1) Signal alerts — walk each candidate's logs like the task engine does
  const byCand = new Map<string, DailyLog[]>();
  logs.forEach((l) => {
    if (!byCand.has(l.candidate_id)) byCand.set(l.candidate_id, []);
    byCand.get(l.candidate_id)!.push(l);
  });
  byCand.forEach((entries, cid) => {
    const name = entries[0]?.candidate_name?.split(" ")[0] || "the candidate";
    const stage = entries[0]?.stage || "funnel";   // defs only fire in their own stage
    const sorted = [...entries].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    for (const def of SIGNAL_DEFS) {
      if (def.stage !== stage) continue;
      let open: DailyLog | null = null;
      for (const t of sorted) {
        if (!def.topic.test(t.note || "")) continue;
        if (open && def.close.test(t.note || "")) open = null;
        else if (def.open.test(t.note || "")) open = t;
      }
      if (!open) continue;
      const advice = SIGNAL_ADVICE[def.key];
      if (!advice) continue;
      push({
        stage, priority: advice.priority,
        title: advice.title(name), why: advice.why(name),
        candidate_id: cid, candidate_name: open.candidate_name,
        task_title: advice.task(name), task_key: `${def.key}:${cid}`,
      });
    }
  });

  // 2) Opportunities — touchbase / job match / client nudges (precomputed where the store lives)
  opportunities.forEach((o) => push(o));

  // Cross-stage mix — pure priority order, no stage bucketing.
  // v43 — cap 10: the p1/p2 pool is deep now (5 stages of signals + cleanup nudge);
  // 8 was cutting the funnel cleanup recommendation out of the panel.
  out.sort((a, b) => a.priority - b.priority);
  return out.slice(0, 10);
}

// Recruiter-made tasks (AI suggestion → Make Task) + ignored insight keys — session state
let mockTasks: Array<{ id: string; candidate_id: string; candidate_name: string; title: string; note: string | null; task_key: string | null; stage: string; created_at: string }> = [];
let _taskN = 0;
const ignoredInsightKeys = new Set<string>();
// v42 — tasks the recruiter IGNORED from the Task card expansion (the paired AI
// alert shares the task_key, so it disappears with the task — nothing lingers)
const ignoredTaskKeys = new Set<string>();

// ==================== MOCK API (same contracts as FastAPI) ====================

// Simple JWT-like token (NOT real JWT — just a mock for sandbox)
function mockToken(userId: string): string {
  return btoa(JSON.stringify({ sub: userId, type: "access", exp: Date.now() + 1800000 }));
}

function mockRefreshToken(userId: string): string {
  return btoa(JSON.stringify({ sub: userId, type: "refresh", exp: Date.now() + 604800000 }));
}

function decodeMockToken(token: string): any {
  try { return JSON.parse(atob(token)); } catch { return null; }
}

// Token store for the current session
let _currentUserId: string | null = null;

// ==================== v77 — CLIENT COVERSHEETS ====================
// The MANAGER uploads one coversheet file PER CLIENT (Aya gets its own,
// Medefis its own, OSM its own…). NOT every client needs one — a missing
// entry simply means "no coversheet for this client" (optional by design).
// The coversheet rides as page 1 of that client's externally-submitted
// submittal packet. Stored in-memory — the mock resets on page reload.
// v97 — a coversheet can now be MULTI-FILE (2–3 pages of the same form).
// `files` carries every page; `file_name`/`url`/`data_url` stay mirroring the
// DEFAULT page so the manager's packet-fill flow keeps working unchanged.
export interface CoverSheetFile {
  id: string;
  file_name: string;
  url: string | null;
  data_url: string | null;
  is_default: boolean;
  uploaded_at: string;
  uploaded_by: string;
}
const clientCoversheets = new Map<string, { file_name: string; url: string | null; data_url: string | null; uploaded_at: string; uploaded_by: string; files?: CoverSheetFile[] }>();

/**
 * v80 — coversheets MIRROR to localStorage. The in-memory Map is per JS-realm;
 * in dev the /candidate/[id] standalone route gets its OWN module instance, so
 * a coversheet uploaded by the manager (main app) was invisible to the
 * recruiter's candidate-profile page (and the pre-submit preview silently fell
 * back to the generated cover sheet). Mirroring to localStorage makes the
 * per-client coversheet available across routes, tabs and reloads — which also
 * matches reality: the client's cover-sheet FORM is static agency config.
 */
const COVERSHEET_LS_KEY = "ats_client_coversheets_v1";
function loadCoversheetMirror() {
  try {
    const raw = localStorage.getItem(COVERSHEET_LS_KEY);
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, { file_name: string; url: string | null; data_url: string | null; uploaded_at: string; uploaded_by: string }>;
      for (const [k, v] of Object.entries(obj)) clientCoversheets.set(k, v);
    }
  } catch { /* ignore corrupt mirror */ }
  // v86 — the user's REAL Kaiser/AMN "Supplier Partner Candidate Checklist"
  // ships in /public and is pre-attached to the Aya client as the demo default
  // (Aya had no coversheet before — nothing is replaced; a manager can still
  // upload their own per client, which takes priority over this seed).
  if (!clientCoversheets.has("Aya")) {
    clientCoversheets.set("Aya", {
      file_name: "Kaiser Coverhseet 18.pdf",
      url: "/kaiser-coversheet.pdf",
      data_url: null,
      uploaded_at: new Date().toISOString(),
      uploaded_by: "admin@example.com",
    });
  }
}
function saveCoversheetMirror() {
  try {
    const obj: Record<string, unknown> = {};
    clientCoversheets.forEach((v, k) => { obj[k] = v; });
    localStorage.setItem(COVERSHEET_LS_KEY, JSON.stringify(obj));
  } catch { /* storage full / unavailable — keep memory-only */ }
}
if (typeof window !== "undefined") loadCoversheetMirror();

export const mockApi = {
  // ===== AUTH =====
  auth: {
    login: (email: string, password: string): TokenResponse => {
      const user = mockUsers[email.toLowerCase()];
      if (!user) throw { status: 401, detail: "Invalid email or password" };
      // v133 — the directory powers mean something at the door: a DEACTIVATED
      // account cannot open the SaaS ("agr mai usse deactivate krdu kya
      // mtlb" — this: no login), and a REVOKED authorization cannot either
      // until the admin restores it (sign-out-everywhere stays signed out).
      if (user.is_active === false) throw { status: 401, detail: "This account is deactivated — contact your admin" };
      if (revokedAuthAt[user.id]) throw { status: 401, detail: "Authorization revoked — contact your admin to restore access" };
      // v156 — the recorded password rules the door once set: change-password
      // verifies against it, so login must honor it too. The FIRST login in a
      // fresh browser records itself as the baseline.
      const pwStore156 = lsRead156(USER_PASSWORDS_KEY) || {};
      if (pwStore156[user.email] && pwStore156[user.email] !== password) {
        throw { status: 401, detail: "Incorrect password" };
      }
      pwStore156[user.email] = password;
      lsWrite156(USER_PASSWORDS_KEY, pwStore156);
      // v156 — SINGLE-SESSION per account: a new login signs the older device
      // out. Different users (admin + secondary admin) log in in parallel —
      // the lock is per-ACCOUNT, not per-org.
      patchLoginSessions156((list) => {
        const others = list.filter((s) => s.user_id !== user.id);
        // v158 — a plausible demo IP + device: the mock cannot see the real
        // network, so each login records a simulated address (103.x.x.x,
        // ARYM's demo range) and a browser stamp — the Team sessions board
        // and the Settings card show both.
        const octet = () => 10 + Math.floor(Math.random() * 240);
        const devices = ["Web browser — Chrome / Windows", "Web browser — Safari / Mac", "Web browser — Chrome / Android", "Web browser — Edge / Windows"];
        return [{
          // v157 (fix) — the bare uid counter RESETS on every page reload (the
          // mock module re-evaluates), so two logins across a reload collided
          // on the same id and terminating one row wiped BOTH. The timestamp
          // prefix keeps ids unique for the browser's lifetime.
          id: `sess-${Date.now().toString(36)}-${uid()}`,
          user_id: user.id, email: user.email,
          name: `${user.first_name} ${user.last_name}`,
          role: user.role,
          device: devices[Math.floor(Math.random() * devices.length)],
          ip: `103.${octet()}.${octet()}.${octet()}`,
          created_at: new Date().toISOString(), last_active_at: new Date().toISOString(),
        }, ...others];
      });
      _currentUserId = user.id;
      return {
        access_token: mockToken(user.id),
        refresh_token: mockRefreshToken(user.id),
        token_type: "bearer",
        expires_in: 1800,
        // v135 — the login payload carries the user's EFFECTIVE permissions
        // so the shell can gate the nav for non-admin roles for real
        // v139 — plus the SECONDARY ADMIN flag (the shell routes them to the
        // admin row + the admin overview)
        user: { ...user, is_secondary_admin: secondaryAdminIds.has(user.id), permissions: effectiveUserPerms(user) },
      };
    },
    me: (): AuthUser => {
      if (!_currentUserId) throw { status: 401, detail: "Could not validate credentials" };
      const user = Object.values(mockUsers).find(u => u.id === _currentUserId);
      if (!user) throw { status: 401, detail: "Could not validate credentials" };
      // v135 — session restores re-read the CURRENT effective map (an admin
      // flipping a switch applies on the next login/me without a re-login
      // needing new storage)
      return { ...user, is_secondary_admin: secondaryAdminIds.has(user.id), permissions: effectiveUserPerms(user) };
    },
    refresh: (refreshToken: string): TokenResponse => {
      const decoded = decodeMockToken(refreshToken);
      if (!decoded || decoded.type !== "refresh") throw { status: 401, detail: "Invalid refresh token" };
      const user = Object.values(mockUsers).find(u => u.id === decoded.sub);
      if (!user) throw { status: 401, detail: "Invalid refresh token" };
      // v133 — a deactivated / revoked user's session cannot renew itself
      if (user.is_active === false) throw { status: 401, detail: "This account is deactivated — contact your admin" };
      if (revokedAuthAt[user.id]) throw { status: 401, detail: "Authorization revoked — contact your admin to restore access" };
      _currentUserId = user.id;
      return {
        access_token: mockToken(user.id),
        refresh_token: mockRefreshToken(user.id),
        token_type: "bearer",
        expires_in: 1800,
        user: { ...user, is_secondary_admin: secondaryAdminIds.has(user.id), permissions: effectiveUserPerms(user) },
      };
    },
  },

  // ===== CANDIDATES =====
  candidates: {
    list: (params: { q?: string; profession?: string; specialty?: string; state?: string; source?: string; availability?: string; available_in?: string; status?: string; page?: number; page_size?: number; sort_by?: string; sort_order?: string }) => {
      const csv = (v?: string) => v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
      // Lazy sweep — submitted funnel members past the window come BACK here (day 10+)
      sweepExpiredSubmittedFromFunnel();
      let items = [...mockCandidates];
      // Only show available + unassigned (recruitable) — PLUS submitted funnel members whose
      // 10-day window expired (returned_to_lists: in the candidates list, 5 grace days left in the funnel)
      items = items.filter(c => (c.status === "available" && !c.assigned_recruiter_id) || (c as any).returned_to_lists === true);
      // v48 — "team only" candidates (added by the manager) stay inside the team;
      // anyone outside the manager's team never sees them in the lists.
      items = items.filter(c => (c as any).visibility !== "team_only" || _currentUserId === MANAGER_ID || _currentUserId === ADMIN_ID || TEAM_RECRUITER_IDS.includes(_currentUserId || ""));
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter(c => c.first_name.toLowerCase().includes(q) || c.last_name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || (c.specialty || "").toLowerCase().includes(q) || (c.profession || "").toLowerCase().includes(q));
      }
      // Multi-select CSV filters — same contract as Jobs list
      const profs = csv(params.profession);
      if (profs.length) items = items.filter(c => profs.includes(c.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter(c => specs.some((s) => (c.specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter(c => sts.includes((c.state || "").toUpperCase()));
      const srcs = csv(params.source).map((s) => s.toLowerCase());
      if (srcs.length) items = items.filter(c => srcs.some((s) => (c.source || "").toLowerCase().includes(s)));
      const avs = csv(params.availability).map((a) => a.toLowerCase());
      if (avs.length) items = items.filter(c => avs.includes((c.availability || "").toLowerCase()));
      const ais = csv(params.available_in).map((a) => a.toLowerCase());
      if (ais.length) items = items.filter(c => ais.some((a) => (c.available_in || "").toLowerCase().includes(a)));
      if (params.status) items = items.filter(c => c.status === params.status);

      // Sort
      const sortBy = params.sort_by || "updated_at";
      const sortOrder = params.sort_order || "desc";
      items.sort((a: any, b: any) => {
        let cmp = 0;
        if (sortBy === "name") cmp = a.first_name.localeCompare(b.first_name);
        else if (sortBy === "updated_at") cmp = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
        else if (sortBy === "last_contacted") cmp = (a.last_contacted_at ? new Date(a.last_contacted_at).getTime() : 0) - (b.last_contacted_at ? new Date(b.last_contacted_at).getTime() : 0);
        else if (sortBy === "last_responded") cmp = (a.last_responded_at ? new Date(a.last_responded_at).getTime() : 0) - (b.last_responded_at ? new Date(b.last_responded_at).getTime() : 0);
        else if (sortBy === "profile_completion") cmp = 0; // computed client-side
        return sortOrder === "asc" ? cmp : -cmp;
      });

      const page = params.page || 1;
      const pageSize = params.page_size || 20;
      const start = (page - 1) * pageSize;
      // last_submission (Job ID / job / facility / stage) powers the expanded-row AI panel
      const paged = items.slice(start, start + pageSize).map((c: any) => ({
        ...c,
        last_submission: lastSubmissionFor(c.id),
      }));
      return { items: paged, total: items.length, page, page_size: pageSize };
    },

    /** My Funnel — candidates THIS recruiter has contacted (status assigned to them).
     *  funnel_status: new_leads | potential | submitted | inactive | no_response | exiting
     *  channel: mass_email | mass_sms | mass_call (how they were last contacted) */
    funnelList: (params: { q?: string; funnel_status?: string; channel?: string; profession?: string; specialty?: string; state?: string; source?: string; availability?: string; page?: number; page_size?: number; sort_by?: string; sort_order?: string; team?: string; recruiter_id?: string }) => {
      // Lazy sweeps first — expired submitted-window members, returned candidates past
      // their 20+5 day window, and inactive candidates past the 30-day re-pitch timeline
      // all go back to the candidates list
      sweepExpiredSubmittedFromFunnel();
      sweepReturnedFromFunnel();
      sweepExpiredInactiveFromFunnel();
      const csv = (v?: string) => v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
      // v51 — team scope for the manager: team=1 (the whole team) or recruiter_id=<member>
      const scopeIds = teamScopeIdsOf(params) || [RECRUITER_ID];
      let items = mockCandidates.filter(c => c.status === "assigned" && !!c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id));
      // The user's visibility rule: a candidate in onboarding or ON ASSIGNMENT shows
      // ONLY there (Onboarding / Placement page) — NOT in the funnel. Ended placements
      // (terminated / completed) come back as Inactive, so they still show.
      items = items.filter(c => !hasOngoingPlacement(c.id));
      // Funnel numbering — position = entry order (funnel_added_at, oldest = #1).
      // Computed over the WHOLE funnel so the number stays stable under any filter/sort.
      const fullFunnel = [...mockCandidates]
        .filter(c => c.status === "assigned" && !!c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id))
        .sort((a, b) => new Date(a.funnel_added_at || a.created_at).getTime() - new Date(b.funnel_added_at || b.created_at).getTime());
      const funnelNo = new Map(fullFunnel.map((c, i) => [c.id, i + 1]));
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter(c => c.first_name.toLowerCase().includes(q) || c.last_name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || (c.specialty || "").toLowerCase().includes(q) || (c.profession || "").toLowerCase().includes(q));
      }
      // Funnel category filter (single-select)
      const fs = params.funnel_status || "";
      if (fs === "potential") items = items.filter(c => isFunnelPotential(c));
      else if (fs === "no_response") items = items.filter(c => isFunnelNoResponse(c));
      else if (fs === "exiting") items = items.filter(c => isFunnelExitingSoon(c));
      else if (fs === "inactive") items = items.filter(c => isFunnelInactive(c));
      else if (fs === "new_leads") items = items.filter(c => isFunnelNewLead(c));
      else if (fs === "submitted") items = items.filter(c => isFunnelSubmitted(c));
      // Channel filter — how the candidate was LAST contacted (mass email / mass SMS / mass call)
      const ch = params.channel || "";
      if (ch === "mass_email" || ch === "mass_sms" || ch === "mass_call") {
        items = items.filter(c => (c.last_contact_method || "") === ch);
      }
      // Same attribute filters as the candidates list
      const profs = csv(params.profession);
      if (profs.length) items = items.filter(c => profs.includes(c.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter(c => specs.some((s) => (c.specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter(c => sts.includes((c.state || "").toUpperCase()));
      const srcs = csv(params.source).map((s) => s.toLowerCase());
      if (srcs.length) items = items.filter(c => srcs.some((s) => (c.source || "").toLowerCase().includes(s)));
      const avs = csv(params.availability).map((a) => a.toLowerCase());
      if (avs.length) items = items.filter(c => avs.includes((c.availability || "").toLowerCase()));

      // Sort — same fields as candidates list (+ funnel_no: entry order, the default)
      const sortBy = params.sort_by || "funnel_no";
      const sortOrder = params.sort_order || "asc";
      items.sort((a: any, b: any) => {
        let cmp = 0;
        if (sortBy === "funnel_no") cmp = (funnelNo.get(a.id) || 0) - (funnelNo.get(b.id) || 0);
        else if (sortBy === "name") cmp = a.first_name.localeCompare(b.first_name);
        else if (sortBy === "updated_at") cmp = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
        else if (sortBy === "last_contacted") cmp = (a.last_contacted_at ? new Date(a.last_contacted_at).getTime() : 0) - (b.last_contacted_at ? new Date(b.last_contacted_at).getTime() : 0);
        else if (sortBy === "last_responded") cmp = (a.last_responded_at ? new Date(a.last_responded_at).getTime() : 0) - (b.last_responded_at ? new Date(a.last_responded_at).getTime() : 0);
        return sortOrder === "asc" ? cmp : -cmp;
      });

      const page = params.page || 1;
      const pageSize = params.page_size || 20;
      const start = (page - 1) * pageSize;
      // Funnel "Submitted" category fields — the badge on the funnel rows (days left on
      // the 10-day submitted clock, or the 5-day grace countdown once they're back in the lists)
      const paged = items.slice(start, start + pageSize).map((c: any) => {
        const sub = newestActiveSubmissionFor(c.id);
        const subAge = sub ? daysSince(sub.created_at) : null;
        const ended = endedPlacementFor(c.id);
        const ret = c.funnel_returned_at as string | undefined;
        return {
          ...c,
          assigned_recruiter_name: c.assigned_recruiter_id ? userNameOf(c.assigned_recruiter_id) : null,
          funnel_no: funnelNo.get(c.id) ?? null,
          last_submission: lastSubmissionFor(c.id),
          funnel_submitted: !!sub && subAge != null && subAge < getSubmittedFunnelDays(),
          funnel_submitted_age: subAge,
          funnel_submitted_days_left: subAge != null ? Math.max(0, getSubmittedFunnelDays() - subAge) : null,
          funnel_grace_days_left: subAge != null ? Math.max(0, getSubmittedFunnelDays() + SUBMITTED_FUNNEL_GRACE_DAYS - subAge) : null,
          // Inactive bucket — ONE bucket for everyone back in the funnel after being
          // placed / in onboarding: terminated / completed placement (30-day re-pitch
          // timeline) AND rejected by client / ghosted / backed out (20-day return
          // window). The UI shows only "Inactive • Xd left" — no dates, no separate
          // "Rejected by client" pill (the reason lives in the expanded-row banner).
          funnel_inactive: !!ended || !!ret,
          funnel_inactive_end: ended?.end_date ?? null,
          funnel_inactive_job: ended?.job_title ?? null,
          funnel_inactive_reason: ended
            ? (ended.placement_stage === "terminated" ? "Terminated" : ended.placement_stage === "completed" ? "Completed" : "Assignment ended")
            : ((ret ? (c as any).funnel_return_reason : null) || "Back in funnel"),
          // v75 — per-candidate return window (rejected → 5 days, ghosted / backout → 20)
          funnel_inactive_days_left: ended
            ? Math.max(0, inactiveDaysLeftFor(ended))
            : ret
              ? Math.max(0, (((c as any).funnel_return_days as number | undefined) || FUNNEL_RETURN_DAYS) - daysSince(ret))
              : null,
          // Kept for backward compatibility — the UI renders only the merged Inactive pill
          funnel_return_days_left: ret ? Math.max(0, (((c as any).funnel_return_days as number | undefined) || FUNNEL_RETURN_DAYS) - daysSince(ret)) : null,
          funnel_return_reason: (ret ? (c as any).funnel_return_reason : null) || null,
        };
      });
      return { items: paged, total: items.length, page, page_size: pageSize, funnel_limit: getFunnelLimit(), funnel_window_days: getFunnelWindowDays(), funnel_submitted_days: getSubmittedFunnelDays() };
    },

    get: (id: string): Candidate => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      // in_pipeline — the candidate is already in the recruiter's world (funnel,
      // submitted, onboarding or active). The contact flow uses this so a call to a
      // pipeline member NEVER shows the "Adding to your funnel" dialog again.
      (c as any).in_pipeline =
        c.status === "assigned" ||
        mockSubmissions.some(s => s.candidate_id === id && s.status === "active");
      // v42 — attach the live submissions so the profile page knows the pipeline stage
      // (drives the stage-aware Add-note type picker on the Activities tab)
      c.submissions = mockSubmissions.filter(s => s.candidate_id === id);
      return c;
    },

    create: (data: any): Candidate => {
      const now = new Date().toISOString();
      const creatorName = sessionUserName();
      const newCand: Candidate = {
        id: uid(), first_name: data.first_name, last_name: data.last_name, email: data.email.toLowerCase(),
        phone: data.phone || null, profession: data.profession || null, specialty: data.specialty || null,
        looking_for: data.looking_for || null, secondary_specialty: data.secondary_specialty || null,
        years_experience: data.years_experience ?? null, location: data.location || null,
        address: data.address || null, state: data.state || null, zipcode: data.zipcode || null,
        country: data.country || null, city: data.city || null,
        employment_status: data.employment_status || null,
        certificates: data.certificates || [], referral_name: data.referral_name || null,
        available_in: data.available_in || null, availability: data.availability || "morning",
        preferred_communication: data.preferred_communication || null, requested_time_off: null,
        source: data.source || null, job_types: data.job_types || null,
        notes: data.notes || null, skills: data.skills || [], has_resume: !!data.has_resume, has_ssn: false,
        ssn_last_four: null, ssn_full: false, ssn_full_value: null, has_dl: false, dl_expiry: null, has_covid: false,
        has_certificate: (data.certificates || []).length > 0, cert_expiry: null, has_license: false, license_expiry: null,
        has_references: false, has_skill_checklist: false, ai_highlights: null, highlights_data: null,
        experience_data: null, references_data: null, education_data: null,
        // v48 — manager-added candidates stay in the org POOL (they can be assigned
        // to a recruiter later); recruiter-added go straight into their own funnel.
        assigned_recruiter_id: _currentUserId === MANAGER_ID ? (data.assigned_recruiter_id || null) : _currentUserId,
        // "assigned" = in recruiter's funnel/pipeline (my funnel status)
        status: _currentUserId === MANAGER_ID ? "available" : "assigned",
        // v48 — visibility picked at creation: "everyone" | "team_only"
        visibility: (data as any).visibility || "everyone",
        // Last contacted / last responded both start at creation time
        last_contacted_at: now, last_contact_method: "created",
        last_responded_at: now, created_by: creatorName,
        created_at: now, updated_at: now,
        contact_logs: [], files: [], submissions: [],
      };
      // Seed the recruiter's add-note into Activities — raw note text ("Candidate added by X: " prefix stripped)
      // so the profile's Activities tab immediately shows what the recruiter wrote.
      if (data.notes && String(data.notes).trim()) {
        const rawNote = String(data.notes).replace(/^Candidate added by [^:]+:\s*/, "").trim();
        if (rawNote) {
          newCand.contact_logs.push({
            id: uid(), method: "note", outcome: "note", note: rawNote,
            user_name: creatorName, created_at: now, important: false,
          } as any);
        }
      }
      mockCandidates.unshift(newCand);
      return newCand;
    },

    update: (id: string, data: any): Candidate => {
      const idx = mockCandidates.findIndex(c => c.id === id);
      if (idx === -1) throw { status: 404, detail: "Candidate not found" };
      const fieldMap: Record<string, string> = {
        first_name: "first_name", last_name: "last_name", years_experience: "years_experience",
        available_in: "available_in", job_types: "job_types",
      };
      for (const [key, val] of Object.entries(data)) {
        const fieldName = fieldMap[key] || key;
        (mockCandidates[idx] as any)[fieldName] = val;
      }
      mockCandidates[idx].updated_at = new Date().toISOString();
      return mockCandidates[idx];
    },

    contactLog: (id: string, method: string, outcome: string | null, note: string | null, meta?: any) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      const now = new Date().toISOString();

      // v43 — activities update ONLY when something actually HAPPENED (a reply, an
      // added note, a status change). A bare Call / Email / SMS click is just an
      // ATTEMPT: it bumps "last contacted" and feeds the channel chips, but leaves
      // NO timeline entry (silent). Notes are always recorded — even attempt-worded
      // ones ("tried call — no response") — they just never count as a response.
      const negativeOutcomes = ["wrong_number", "wrong_contact_info", "do_not_contact", "deceased", "not_available", "retired", "not_interested", "dnr", "dnh", "remove_from_funnel"];
      const outreachMethods = ["call", "email", "sms", "mass_call", "mass_email", "mass_sms"];
      const attemptOutcomes = ["tried", "sent", "no_answer", "left_voicemail"];
      const silent = !note && outreachMethods.includes(method) && attemptOutcomes.includes(outcome || "");

      const log = { id: uid(), method, outcome, note, user_name: sessionUserName(), user_role: sessionUserRole(), created_at: now, note_type: (meta as any)?.note_type || null, silent } as any;
      c.contact_logs.unshift(log);
      c.last_contacted_at = now;
      c.last_contact_method = method;
      // Outcomes that must NEVER put a candidate into the funnel
      // Real outreach methods (a note alone must not funnel a candidate — only an explicit add does)
      const isNegative = negativeOutcomes.includes(outcome || "");
      // v43 — ATTEMPT-worded notes ("tried call", "no response", "left voicemail",
      // "lvm", "texted"…) record an OUTREACH ATTEMPT, not a candidate response:
      // they bump last contacted only, never "last responded".
      const ATTEMPT_NOTE_RE = /\btried\b|\bno response\b|\bno reply\b|not picking|\bnot responding\b|\bno answer\b|not reachable|(left )?(a )?voicemail\b|\blvm\b|\btexted\b|\btext\b (?=.*no reply)/i;
      const noteIsAttempt = !!note && ATTEMPT_NOTE_RE.test(note);
      // v43 — the 24-hour cleanup rule: a candidate can only be cleaned up 24 hours
      // after they entered the funnel. "Clean up" = Remove from funnel / Not
      // interested on a pipeline member. The "added by mistake" UNDO is exempt.
      if (
        (outcome === "remove_from_funnel" || outcome === "not_interested") &&
        c.status === "assigned" && c.funnel_added_at && !(meta as any)?.undo
      ) {
        const hrsIn = Math.floor((Date.now() - new Date(c.funnel_added_at).getTime()) / 3600000);
        if (hrsIn < 24) {
          throw {
            status: 400,
            detail: hrsIn < 1
              ? "24-hour rule — they just entered your funnel; you can clean up only after 24 hours"
              : `24-hour rule — ${c.first_name} entered your funnel ${hrsIn}h ago; you can clean up only after 24 hours`,
          };
        }
      }
      // v44/v45 — comms NEVER auto-funnel on their own: a bare Call / Email / SMS
      // click only bumps "last contacted". The funnel entry paths are:
      //   1. the explicit "Add to funnel" button (outcome "in_funnel"), or
      //   2. the OLD candidates-list flow (meta.auto_funnel) — the 1-minute call
      //      timer expiry and the email / SMS direct add with the Undo card.
      let funnelFull = false;
      const wantsFunnel = outcome === "in_funnel" || !!(meta as any)?.auto_funnel;
      const funnelAssign = () => {
        if (funnelCountFor(_currentUserId || "") >= getFunnelLimit()) { funnelFull = true; return; }
        c.assigned_recruiter_id = _currentUserId;
        c.status = "assigned";
        if (!c.funnel_added_at) c.funnel_added_at = new Date().toISOString();
      };
      if (c.status !== "assigned" && !isNegative && wantsFunnel) {
        funnelAssign();
      }
      // A connected call / a reply is the candidate RESPONDING — the funnel clock resets
      if ((outcome === "connected" || outcome === "replied") && !noteIsAttempt) c.last_responded_at = now;
      // "Not interested" is still a RESPONSE from the candidate — it updates last responded too
      if (outcome === "not_interested") c.last_responded_at = now;
      // A recruiter note IS the record of what happened: unless it is attempt-worded
      // ("tried call — no response"), it documents a real exchange → the candidate
      // responded (last responded updates → funnel timing refreshes).
      if ((outcome === "in_funnel" || outcome === "note" || outcome === "logged") && note && !noteIsAttempt) c.last_responded_at = now;
      if (outcome === "wrong_number" || outcome === "wrong_contact_info" || outcome === "do_not_contact" || outcome === "deceased") c.status = "not_available";
      if (outcome === "not_available" || outcome === "retired") c.status = "not_available";
      if (wantsFunnel && !funnelFull) funnelAssign();
      // Remove from funnel — the candidate goes back to the normal candidates list.
      // Any pending return-window state is cleared with it (fresh start if they ever
      // come back), and their ended-placement record disappears from the Placement
      // page too (it only shows while the candidate is in the funnel).
      if (outcome === "remove_from_funnel") {
        c.status = "available";
        c.assigned_recruiter_id = null;
        c.funnel_added_at = null;
        (c as any).funnel_returned_at = null;
        (c as any).funnel_return_reason = null;
        (c as any).returned_to_lists = false;
      }
      // v44 — cleaned_up is always false: the anti-cheat retired with the
      // response-based funnel clock. The flag stays in the contract for compat.
      // ===== v44/v45 notification pushes =====
      const candidateName = `${c.first_name} ${c.last_name}`;
      if (wantsFunnel && !funnelFull && c.status === "assigned") {
        pushNotification({
          type: "funnel",
          title: `${candidateName} added to your funnel`,
          description: note ? note : "Added from the candidates list.",
          candidate_id: c.id,
        });
      } else if (method === "note" && note && c.status === "assigned") {
        pushNotification({
          type: "note",
          title: `${log.user_name} added a note on ${candidateName}`,
          description: note.length > 120 ? `${note.slice(0, 117)}…` : note,
          candidate_id: c.id,
        });
      }
      return { ...log, funnel_full: funnelFull, cleaned_up: false, funnel_count: funnelCountFor(_currentUserId || ""), funnel_limit: getFunnelLimit() };
    },

    submittalData: {
      get: (id: string) => {
        const c = mockCandidates.find(c => c.id === id);
        if (!c) throw { status: 404, detail: "Not found" };
        return {
          highlights: c.highlights_data ? JSON.parse(c.highlights_data) : null,
          ai_highlights: c.ai_highlights,
          education: c.education_data ? JSON.parse(c.education_data) : [],
          experience: c.experience_data ? JSON.parse(c.experience_data) : [],
          references: c.references_data ? JSON.parse(c.references_data) : [],
        };
      },
      update: (id: string, data: any) => {
        const c = mockCandidates.find(c => c.id === id);
        if (!c) throw { status: 404, detail: "Not found" };
        if (data.highlights !== undefined) c.highlights_data = JSON.stringify(data.highlights);
        if (data.experience !== undefined) c.experience_data = JSON.stringify(data.experience);
        if (data.references !== undefined) { c.references_data = JSON.stringify(data.references); c.has_references = true; }
        if (data.education !== undefined) c.education_data = JSON.stringify(data.education);
        if (data.ai_highlights !== undefined) c.ai_highlights = data.ai_highlights;
        return { success: true };
      },
    },

    matchingJobs: (id: string) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Not found" };
      const jobs = mockJobs.filter(j => j.status === "open").map(j => {
        let score = 0; const reasons: string[] = [];
        if (c.profession && j.specialty?.toLowerCase().includes(c.profession.toLowerCase())) { score += 30; reasons.push("Profession match"); }
        if (c.specialty && j.specialty?.toLowerCase().includes(c.specialty.toLowerCase().split(" ")[0])) { score += 25; reasons.push("Specialty match"); }
        if (c.location && j.location?.toLowerCase().includes(c.location.toLowerCase().split(",")[0])) { score += 15; reasons.push("Location match"); }
        if (c.state && j.location?.includes(c.state)) { score += 10; reasons.push("State match"); }
        if (c.job_types && j.employment_type) { const types = c.job_types.split(","); if (types.includes(j.employment_type)) { score += 15; reasons.push("Job type match"); } }
        return { id: j.id, title: j.title, client: j.client, location: j.location, employment_type: j.employment_type, openings: j.openings, required_experience_years: j.required_experience_years, match_score: Math.min(score, 100), match_reasons: reasons };
      }).filter(j => j.match_score > 0).sort((a, b) => b.match_score - a.match_score);
      return { candidate_name: `${c.first_name} ${c.last_name}`, candidate_preferences: { profession: c.profession, specialty: c.specialty, location: c.location, state: c.state, job_types: c.job_types, years_experience: c.years_experience }, matching_jobs: jobs, note: jobs.length === 0 ? "No matching jobs. Upload resume for better matching." : `Found ${jobs.length} matching job(s).` };
    },

    /** Merged per-candidate activity timeline — created → outreach (calls/emails/
     *  messages/notes) → submissions + their workflow notes (AM included). */
    activities: (id: string) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      const items: any[] = [];
      // 1) Candidate created — timeline starts here
      items.push({
        id: `ca-${c.id}-created`, type: "candidate_created", title: "Candidate created",
        description: `${c.profession || "—"} • ${c.specialty || "—"} • ${c.location || "—"}`,
        user_name: c.created_by || "—", user_role: null,
        created_at: c.created_at, submission_id: null, internal_job_id: null,
      });
      // 2) Outreach history — notes and REAL events only (v43 — silent logs, i.e.
      //    bare call / email / SMS attempts with no note, bump "last contacted" but
      //    never show up here — only real activity does)
      (c.contact_logs || []).forEach((log) => {
        if (log.silent) return;
        let type = "note_added", title = "Note added";
        if (log.method === "call" || log.method === "mass_call") {
          if (log.method === "mass_call") { type = "call_no_response"; title = "Mass call — dialed"; }
          else if (log.outcome === "connected") { type = "call_connected"; title = "Call — candidate responded"; }
          else if (log.outcome === "contacted") { type = "call_connected"; title = "Call — connected / voicemail"; }
          else if (log.outcome === "tried") { type = "call_no_response"; title = "Tried calling — no pickup"; }
          else { type = "call_no_response"; title = `Call — ${String(log.outcome || "no answer").replace(/_/g, " ")}`; }
        } else if (log.method === "mass_email") { type = "email_sent"; title = "Mass email sent"; }
        else if (log.method === "email") {
          if (log.outcome === "tried") { type = "email_sent"; title = "Tried emailing — opened in your mail app"; }
          else { type = "email_sent"; title = "Email sent"; }
        } else if (log.method === "mass_sms") { type = "sms_sent"; title = "Mass text sent"; }
        else if (log.method === "sms") {
          if (log.outcome === "tried") { type = "sms_sent"; title = "Tried texting — opened in your messenger"; }
          else { type = "sms_sent"; title = "Message sent"; }
        } else if (log.method === "status_change") {
          // Human titles per status outcome — "Not interested — by <recruiter>" etc.
          const outcomeTitles: Record<string, string> = {
            in_funnel: "Added to funnel",
            not_interested: "Not interested",
            remove_from_funnel: "Removed from funnel",
            retired: "Marked retired",
            wrong_contact_info: "Wrong contact info",
            wrong_number: "Wrong number",
            do_not_contact: "Do not contact",
            dnr: "DNR (Do Not Reach)",
            dnh: "DNH (Do Not Hire)",
            not_available: "Not available",
          };
          title = outcomeTitles[log.outcome || ""] || `Status changed — ${String(log.outcome || "").replace(/_/g, " ")}`;
        }
        items.push({
          id: log.id, type, title, description: log.note,
          user_name: log.user_name, user_role: null,
          created_at: log.created_at, submission_id: null, internal_job_id: null,
          important: !!log.important,
          note_type: (log as any).note_type || null,
        });
      });
      // 3) Submissions — the submitted event + every workflow note on them
      mockSubmissions.filter(s => s.candidate_id === id).forEach((s) => {
        items.push({
          id: `sa-${s.id}-submitted`, type: "candidate_submitted",
          title: `Submitted to Job #${String(s.internal_job_id ?? 0).padStart(3, "0")} — ${s.job_title}`,
          description: `${s.client || ""}${s.job_location ? ` · ${s.job_location}` : ""}`,
          user_name: s.deal_sheet_saved_by || s.activity_notes?.[0]?.user_name || "—", user_role: "recruiter",
          created_at: s.created_at, submission_id: s.id, internal_job_id: s.internal_job_id,
          latest_stage: s.stage,
        });
        (s.activity_notes || []).forEach((n, idx) => {
          if (idx === 0) return; // first note IS the submitted event above
          let type = "submission_note", title = "Submission note", description = n.note;
          if (n.note.startsWith("Stage moved:")) { type = "stage_changed"; title = "Stage changed"; description = n.note.replace("Stage moved:", "").trim(); }
          else if (n.note.startsWith("Deal sheet updated")) { type = "deal_sheet_changed"; title = "Deal sheet updated"; description = n.note.replace("Deal sheet updated —", "").trim(); }
          items.push({
            id: `sa-${s.id}-n${idx}`, type, title, description,
            user_name: n.user_name, user_role: n.user_role,
            created_at: n.created_at, submission_id: s.id, internal_job_id: s.internal_job_id,
            important: !!n.important,
            note_type: (n as any).note_type || null,
          });
        });
      });
      // Reverse-chronological — latest first (timeline reads newest → oldest)
      items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      return { items, total: items.length };
    },

    /** List only important activities for this candidate — surfaced on profile header. */
    importantActivities: (id: string) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      const items: any[] = [];
      // Important contact-log notes (silent attempts are never important)
      (c.contact_logs || []).forEach((log) => {
        if (log.important && !log.silent) {
          let type = "note_added", title = "Note added";
          if (log.method === "call") {
            if (log.outcome === "connected") { type = "call_connected"; title = "Call — candidate responded"; }
            else { type = "call_no_response"; title = `Call — ${String(log.outcome || "no answer").replace(/_/g, " ")}`; }
          } else if (log.method === "email") { type = "email_sent"; title = "Email sent"; }
          else if (log.method === "sms") { type = "sms_sent"; title = "Message sent"; }
          items.push({
            id: log.id, type, title, description: log.note,
            user_name: log.user_name, user_role: null,
            created_at: log.created_at, important: true,
          });
        }
      });
      // Important submission notes
      mockSubmissions.filter(s => s.candidate_id === id).forEach((s) => {
        (s.activity_notes || []).forEach((n, idx) => {
          if (idx === 0) return;
          if (n.important) {
            let type = "submission_note", title = "Submission note", description = n.note;
            if (n.note.startsWith("Stage moved:")) { type = "stage_changed"; title = "Stage changed"; description = n.note.replace("Stage moved:", "").trim(); }
            else if (n.note.startsWith("Deal sheet updated")) { type = "deal_sheet_changed"; title = "Deal sheet updated"; description = n.note.replace("Deal sheet updated —", "").trim(); }
            items.push({
              id: `sa-${s.id}-n${idx}`, type, title, description,
              user_name: n.user_name, user_role: n.user_role,
              created_at: n.created_at, submission_id: s.id, important: true,
            });
          }
        });
      });
      items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      return { items, total: items.length };
    },

    /** Toggle the important flag on a contact log or submission note by activity ID. */
    toggleImportant: (candidateId: string, activityId: string, important: boolean) => {
      const c = mockCandidates.find(c => c.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      // Try contact log first
      const log = (c.contact_logs || []).find((l: any) => l.id === activityId);
      if (log) { log.important = important; return { ok: true, important }; }
      // Try submission note (activity IDs are `sa-{subId}-n{idx}`)
      const m = activityId.match(/^sa-(.+)-n(\d+)$/);
      if (m) {
        const subId = m[1]; const idx = parseInt(m[2]);
        const sub = mockSubmissions.find(s => s.id === subId);
        if (sub && sub.activity_notes && sub.activity_notes[idx]) {
          sub.activity_notes[idx].important = important;
          return { ok: true, important };
        }
      }
      throw { status: 404, detail: "Activity not found" };
    },

    uploadDocument: (id: string, docType: string, fileName: string, fileSize: number, meta?: any) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Not found" };
      const flagMap: Record<string, string> = { resume: "has_resume", ssn: "has_ssn", dl: "has_dl", covid: "has_covid", certificate: "has_certificate", license: "has_license", references: "has_references", skill_checklist: "has_skill_checklist" };
      if (flagMap[docType]) (c as any)[flagMap[docType]] = true;
      // Apply expiry metadata for license/dl/covid/certificate
      if (meta?.expiry_month && meta?.expiry_year) {
        const expiry = `${meta.expiry_year}-${String(meta.expiry_month).padStart(2, "0")}-01`;
        if (docType === "license") c.license_expiry = expiry;
        if (docType === "dl") c.dl_expiry = expiry;
        if (docType === "certificate") c.cert_expiry = expiry;
      }
      if (docType === "ssn" && meta?.ssn_last_four) { c.ssn_last_four = meta.ssn_last_four; c.ssn_full = !!meta.ssn_full; if (meta.ssn_full_value) c.ssn_full_value = meta.ssn_full_value; }
      const file = { id: uid(), file_name: fileName, kind: docType, uploaded_by: sessionUserName(), created_at: new Date().toISOString(), note: meta?.note || null, cert_type: meta?.cert_type || null, license_number: meta?.license_number || null };
      c.files.unshift(file);
      c.updated_at = new Date().toISOString();
      return { id: file.id, file_name: fileName, doc_type: docType, uploaded_by: file.uploaded_by };
    },

    submittalPacket: (id: string) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Not found" };
      // In production this would merge all docs into a single PDF; in mock we just count
      const total = c.files.length;
      return { success: true, total_files: total, message: "Submittal packet generated (mock — would merge all docs in production)" };
    },

    parseResume: (id: string) => {
      const c = mockCandidates.find(c => c.id === id);
      if (!c) throw { status: 404, detail: "Not found" };
      if (!c.has_resume) throw { status: 400, detail: "No resume uploaded" };
      const highlights = `Experienced ${c.profession} with ${c.years_experience || "several"} years in ${c.specialty || "healthcare"}. Strong clinical background with proven patient care skills.`;
      c.ai_highlights = highlights;
      return { success: true, highlights, education: [], experience: [], skills: [], note: "AI parsed. Please review." };
    },
  },

  // ===== JOBS =====
  jobs: {
    list: (params: { q?: string; status?: string; profession?: string; specialty?: string; state?: string; shift?: string; employment_type?: string; client?: string; sort_by?: string; sort_order?: string; page?: number; page_size?: number }) => {
      const csv = (v?: string) => v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
      let items = [...mockJobs];
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter(j =>
          j.title.toLowerCase().includes(q) ||
          (j.client || "").toLowerCase().includes(q) ||
          (j.facility || "").toLowerCase().includes(q) ||
          (j.client_id || "").toLowerCase().includes(q) ||
          (j.id || "").toLowerCase().includes(q)
        );
      }
      if (params.status) items = items.filter(j => j.status === params.status);
      const profs = csv(params.profession);
      if (profs.length) items = items.filter(j => profs.includes(j.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter(j => specs.some((s) => (j.specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter(j => sts.includes((j.state || "").toUpperCase()));
      const shs = csv(params.shift).map((s) => s.toLowerCase());
      if (shs.length) items = items.filter(j => shs.some((s) => (j.shift || "").toLowerCase().includes(s)) || shs.some((s) => (j.shift_time || "").toLowerCase().includes(s)) || shs.some((s) => (j.shift_pattern || "").toLowerCase().includes(s)));
      const etypes = csv(params.employment_type);
      if (etypes.length) items = items.filter(j => etypes.includes(j.employment_type));
      const clients = csv(params.client).map((c) => c.toLowerCase());
      if (clients.length) items = items.filter(j => clients.some((c) => (j.client || "").toLowerCase().includes(c)));

      // Sort
      const sortBy = params.sort_by || "created_at";
      const sortOrder = params.sort_order || "desc";
      items.sort((a: any, b: any) => {
        let cmp = 0;
        if (sortBy === "title") cmp = a.title.localeCompare(b.title);
        else if (sortBy === "created_at") cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        else if (sortBy === "updated_at") cmp = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
        else if (sortBy === "weekly_pay") cmp = (a.weekly_pay || 0) - (b.weekly_pay || 0);
        else if (sortBy === "bill_rate") cmp = (a.bill_rate || 0) - (b.bill_rate || 0);
        else if (sortBy === "openings") cmp = (a.openings || 0) - (b.openings || 0);
        else if (sortBy === "client") cmp = (a.client || "").localeCompare(b.client || "");
        return sortOrder === "asc" ? cmp : -cmp;
      });

      const page = params.page || 1;
      const pageSize = params.page_size || 20;
      const start = (page - 1) * pageSize;
      // Attach submission_count to each item (computed)
      const paged = items.slice(start, start + pageSize).map(j => ({
        ...j,
        submission_count: mockSubmissions.filter(s => s.job_id === j.id && s.status === "active").length,
      }));
      return { items: paged, total: items.length, page, page_size: pageSize };
    },
    get: (id: string) => {
      const j = mockJobs.find(j => j.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      return { ...j, submission_count: mockSubmissions.filter(s => s.job_id === j.id && s.status === "active").length };
    },
    create: (data: any): Job => {
      const gsa = GSA_BY_STATE[(data.state || "").toUpperCase()] || { lodging: 110, meals: 76 };
      // v100 — the requested JOB ID (the client's own ID from a sheet / feed)
      // wins when it is a free number; otherwise the next auto ID (collision-
      // safe, so explicit IDs never block the sequence).
      const requested = Number((data as any).internal_job_id);
      const takenIds = new Set(mockJobs.map(j => j.internal_job_id));
      let nextInternal = (mockJobs.reduce((m, j) => Math.max(m, j.internal_job_id || 1000), 1000) || 1000) + 1;
      while (takenIds.has(nextInternal)) nextInternal += 1;
      const newJob: Job = {
        id: uid(),
        internal_job_id: Number.isFinite(requested) && requested > 0 && !takenIds.has(requested) ? requested : nextInternal,
        title: data.title, client: data.client || null, client_id: data.client_id || null,
        facility: data.facility || null, profession: data.profession || null, specialty: data.specialty || null,
        description: data.description || null, location: data.location || null, state: data.state || null,
        // v49 — typed location detail + multi-client support (manager Add Job)
        // v72 — zip falls back to the deterministic city zip when not typed
        city: data.city || null, zipcode: data.zipcode || zipForLocation(data.location, data.state), country: data.country || null,
        clients: (Array.isArray(data.clients) && data.clients.length ? data.clients : (data.client ? [data.client] : [])) as any,
        employment_type: data.employment_type || "permanent", shift: data.shift || null,
        shift_time: data.shift_time || null,
        start_date: data.start_date || null,
        end_date: data.end_date || null,
        duration_weeks: data.duration_weeks ?? null,
        gsa_lodging_daily: gsa.lodging, gsa_meals_daily: gsa.meals,
        guaranteed_hours: data.guaranteed_hours ?? null,
        weekly_pay: data.weekly_pay ?? calcRecommendedGross(data.bill_rate, data.guaranteed_hours, gsa.lodging, gsa.meals),
        bill_rate: data.bill_rate ?? null, duration: data.duration || null,
        openings: data.openings || 1, required_experience_years: data.required_experience_years ?? null,
        status: data.status || "open", is_hot: !!data.is_hot,
        // v109 — the sheet's Posted Date travels with the job (Jobs list shows
        // it under the Job ID; the Job model carries it as posted_at)
        posted_at: data.posted_at || null,
        // v108 — the ingestion lifecycle mirror: every job gets vms_status at
        // create time so a re-import of the SAME rows diffs clean (previously
        // vms_status stayed undefined and every repeat import churned
        // "status → open" as a fake update).
        vms_status: ((): string => {
          const s = String(data.status || "open");
          return s === "hold" ? "on_hold" : s;
        })() as any,
        assigned_to: (Array.isArray(data.assigned_to) && data.assigned_to.length ? data.assigned_to : []) as any,
        assigned_names: (Array.isArray(data.assigned_names) && data.assigned_names.length ? data.assigned_names : null) as any,
        skills: data.skills || [], organization_id: ORG_ID,
        calculation_inputs: data.calculation_inputs || null,
        calculation_results: data.calculation_results || null,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      } as Job;
      // Compute end_date from start_date + duration_weeks if not provided
      if (!newJob.end_date && newJob.start_date && (data.duration_weeks || 0) > 0) {
        const s = new Date(newJob.start_date);
        s.setDate(s.getDate() + (data.duration_weeks as number) * 7);
        newJob.end_date = s.toISOString().split("T")[0];
      }
      mockJobs.unshift(newJob);
      return newJob;
    },
    update: (id: string, data: any): Job => {
      const idx = mockJobs.findIndex(j => j.id === id);
      if (idx === -1) throw { status: 404, detail: "Job not found" };
      for (const [key, val] of Object.entries(data)) {
        if (val !== undefined) (mockJobs[idx] as any)[key] = val;
      }
      // Recompute end_date if start_date/duration changed
      const j: any = mockJobs[idx];
      const dw = j.duration_weeks || 0;
      if (j.start_date && dw > 0) {
        const s = new Date(j.start_date);
        s.setDate(s.getDate() + dw * 7);
        j.end_date = s.toISOString().split("T")[0];
      }
      // Keep weekly gross in sync with the deal-sheet math after edits
      j.weekly_pay = calcRecommendedGross(j.bill_rate, j.guaranteed_hours, j.gsa_lodging_daily ?? 110, j.gsa_meals_daily ?? 76);
      mockJobs[idx].updated_at = new Date().toISOString();
      return mockJobs[idx];
    },

    // ===== Meta endpoints (filter dropdown sources) =====
    // Clients = VMS vendors (admin-controlled; admin adds more in production via settings)
    metaClients: () => ({
      clients: [...VMS_CLIENTS],
    }),
    metaSpecialties: () => ({
      specialties: Array.from(new Set(mockJobs.map((j) => j.specialty).filter(Boolean) as string[])).sort(),
    }),

    // ===== Deal sheet (mirrors backend/app/services/deal_engine.py) =====
    // TARGET_GM is the default target gross-margin % the recommended package aims for.
    // Admin will be able to override per-org in settings (single knob here for now).
    dealSheet: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      // v151 — "har state ka minimum wage se zyada hona chahiye": the job's
      // state wage (the org's per-state table) beats the org override beats
      // the legacy $8 floor. Orientation default + the overtime rule ride
      // along so the job's calculator starts from the org setup.
      const _orgSettings = getDealSheetSettings();
      const _st = String(j.state || "").toUpperCase().slice(0, 2);
      const stateMinWage = _orgSettings.state_min_wages?.[_st] ?? _orgSettings.minimum_wage_override ?? 8;
      const lodgingMax = j.gsa_lodging_daily ?? 110;
      const mealsMax = j.gsa_meals_daily ?? 76;
      const hours = j.guaranteed_hours || 36;
      const br = j.bill_rate || 80;
      const weeklyBill = br * hours;
      const stipendWeekly = (lodgingMax + mealsMax) * 7;
      // Recommended W2 chosen so the pay package targets the default GM%
      const weeklyGrossTarget = weeklyBill * (1 - TARGET_GM_DEFAULT / 100);
      const recW2 = Math.max(8, Math.round(((weeklyGrossTarget - stipendWeekly) / Math.max(hours, 1)) * 100) / 100);
      const otMultiplier = 1.5;
      const recommended = computeDealResult(br, hours, recW2, Math.round(recW2 * otMultiplier * 100) / 100, 0, lodgingMax, mealsMax);
      return {
        job_id: j.id,
        title: j.title,
        client: j.client,
        location: j.location,
        state: j.state || "CA",
        profession: j.profession,
        specialty: j.specialty,
        employment_type: j.employment_type,
        shift: j.shift,
        shift_time: j.shift_time,
        guaranteed_hours: hours,
        bill_rate: br,
        weekly_pay: recommended.weekly_gross_pay, // list row shows this SAME number
        min_wage: stateMinWage,
        minimum_w2: _orgSettings.minimum_w2 || 0,
        orientation_hours_default: _orgSettings.orientation_hours_default || 0,
        initial_orientation_hours: _orgSettings.orientation_hours_default || 0,
        orientation_pay_mode: _orgSettings.orientation_pay_mode || "w2",
        orientation_pay_rate: _orgSettings.orientation_pay_rate ?? null,
        overtime_rule: _orgSettings.overtime_rule || "weekly_40",
        gsa_lodging_max: lodgingMax,
        gsa_meals_max: mealsMax,
        gsa_area: "GSA Standard CONUS",
        ot_multiplier: otMultiplier,
        target_gm: TARGET_GM_DEFAULT,
        recommended_w2: recW2,
        recommended_result: recommended,
        initial_w2: recW2,
        initial_ot_hours: 0,
        initial_ot_rate: Math.round(recW2 * otMultiplier * 100) / 100,
        initial_lodging: lodgingMax,
        initial_meals: mealsMax,
      };
    },

    dealSheetCalculate: (id: string, input: any) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      const hours = j.guaranteed_hours || 36;
      const br = j.bill_rate || 80;
      return computeDealResult(
        br, hours,
        Number(input.w2_hourly) || 0,
        Number(input.ot_rate) || 0,
        Number(input.ot_hours) || 0,
        Number(input.lodging_day) || 0,
        Number(input.meals_day) || 0,
        Number(input.on_call) || 0,
        Number(input.call_back) || 0,
        Number(input.additional_bonus) || 0,
      );
    },

    notesSummary: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      const raw = (j.description || "").trim();
      const sentences = raw.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 3);
      const summary = sentences.length > 1 ? sentences.slice(0, Math.min(3, sentences.length)).join(" ") : raw || "No notes available.";
      return { summary, mode: "smart" };
    },

    jobCopy: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      // Default copy format (admin can override later via settings)
      const lines = [
        `Job Details:`,
        `Job type: ${j.employment_type === "travel" || j.employment_type === "contract" ? "Travel" : j.employment_type === "permanent" ? "Permanent" : "Per Diem"}`,
        `Job Title: ${j.title}`,
        `Facility: ${j.facility || j.client || "—"}`,
        `Location: ${j.location || "—"}`,
        `Shift: ${j.shift_time || j.shift || "—"}`,
        `Gross weekly Pay: ${j.weekly_pay ? `$${j.weekly_pay.toLocaleString()}` : "—"}`,
        `Duration: ${j.duration || "—"}`,
        `Guranteed Hours: ${j.guaranteed_hours || "—"}hrs/week`,
      ];
      return { text: lines.join("\n") };
    },
  },

  // ===== v77 — CLIENTS: per-client coversheet management (manager) =====
  clients: {
    coversheets: () => ({
      items: allClientNames().map((name) => {
        const cs = clientCoversheets.get(name);
        return {
          client: name,
          client_id: clientIdOf(name),
          file_name: cs?.file_name || null,
          url: cs?.url || null,
          data_url: cs?.data_url || null,
          uploaded_at: cs?.uploaded_at || null,
          uploaded_by: cs?.uploaded_by || null,
        };
      }),
    }),
    setCoverSheet: (client: string, fileName: string, url?: string | null, dataUrl?: string | null) => {
      const name = (client || "").trim();
      if (!name) throw { status: 400, detail: "Client is required" };
      if (!fileName || !fileName.trim()) throw { status: 400, detail: "Coversheet file is required" };
      clientCoversheets.set(name, {
        file_name: fileName.trim(),
        url: url || null,
        data_url: dataUrl || null,
        uploaded_at: new Date().toISOString(),
        uploaded_by: sessionUserName(),
      });
      saveCoversheetMirror();
      return { ok: true, client: name, file_name: fileName.trim() };
    },
    removeCoverSheet: (client: string) => {
      const name = (client || "").trim();
      if (!name) throw { status: 400, detail: "Client is required" };
      clientCoversheets.delete(name);
      saveCoversheetMirror();
      return { ok: true, client: name };
    },
  },

  // ===== SUBMISSIONS =====
  submissions: {
    list: (params: { candidate_id?: string; job_id?: string; stage?: string }) => {
      let items = [...mockSubmissions];
      if (params.candidate_id) items = items.filter(s => s.candidate_id === params.candidate_id);
      if (params.job_id) items = items.filter(s => s.job_id === params.job_id);
      if (params.stage) items = items.filter(s => s.stage === params.stage);
      return { items, total: items.length, page: 1, page_size: 50 };
    },
    create: (candidateId: string, jobId: string) => {
      const c = mockCandidates.find(c => c.id === candidateId);
      const j = mockJobs.find(j => j.id === jobId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      if (!j) throw { status: 404, detail: "Job not found" };
      const existing = mockSubmissions.find(s => s.candidate_id === candidateId && s.job_id === jobId);
      if (existing) throw { status: 409, detail: "Already submitted" };
      const now = new Date().toISOString();
      const creatorName = sessionUserName();
      const sub: Submission = {
        id: uid(), candidate_id: candidateId, job_id: jobId, stage: "NEW", status: "active",
        notes: null,
        // Internal ATS job ID — recruiters track submissions by this
        internal_job_id: j.internal_job_id ?? null,
        activity_notes: [
          { id: uid(), note: "Submitted candidate to job — profile shared for submittal review.", user_name: creatorName, user_role: _currentUserId === ADMIN_ID ? "admin" : "recruiter", created_at: now },
        ],
        // Freeze the deal sheet as it was when submitted + who saved it (audit trail starts empty)
        deal_sheet: buildDealSnapshot(j),
        deal_sheet_saved_by: creatorName,
        deal_sheet_saved_at: now,
        deal_sheet_changes: [],
        last_activity_at: now, created_at: now,
        updated_at: now, candidate_name: `${c.first_name} ${c.last_name}`,
        candidate_specialty: c.specialty, candidate_location: c.location,
        job_title: j.title, client: j.client || j.facility || null, job_location: j.location,
        // v82 — tile job-info lines: profession+specialty / facility (hospital) / location
        facility: j.facility || null,
        profession: j.profession || null,
        specialty: j.specialty || null,
        start_date: j.start_date || null,
        end_date: j.end_date || null,
      };
      mockSubmissions.unshift(sub);
      // v44 — the recruiter's submission lands in the bell
      pushNotification({
        type: "submission",
        title: `${sub.candidate_name} submitted to #${sub.internal_job_id != null ? String(sub.internal_job_id).padStart(3, "0") : "—"} — ${sub.job_title}`,
        description: `Internally submitted by ${creatorName} — waiting for submittal review.`,
        candidate_id: candidateId,
        job_id: jobId,
        submission_id: sub.id,
      });
      return sub;
    },
    // Add a note/update to the submission timeline (recruiter "any update?" etc.)
    addNote: (id: string, note: string, noteType?: string | null) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (!note || !note.trim()) throw { status: 400, detail: "Note is required" };
      const now = new Date().toISOString();
      // v77 — a "Request changes" note flags the submission: the recruiter's own
      // Submitted page then shows the Update Packet button on this row until the
      // fixed packet is uploaded (updatePacket clears the flag again).
      if (noteType === "change_request") (sub as any).change_requested = true;
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(), note: note.trim(),
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
        note_type: noteType || null,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      // v44 — a note on a submission (by anyone) lands in the bell
      pushNotification({
        type: "note",
        title: `${sessionUserName()} added a note on ${sub.candidate_name}`,
        description: note.trim().length > 120 ? `${note.trim().slice(0, 117)}…` : note.trim(),
        candidate_id: sub.candidate_id,
        submission_id: sub.id,
      });
      return sub;
    },
    updateStage: (id: string, stage: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Not found" };
      const oldStage = sub.stage;
      sub.stage = stage;
      sub.last_activity_at = new Date().toISOString();
      sub.updated_at = new Date().toISOString();
      // Auto-timeline note for stage changes (review → approved → client feedback…)
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(),
        note: `Stage moved: ${STAGE_LABELS[oldStage] || oldStage} → ${STAGE_LABELS[stage] || stage}`,
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: new Date().toISOString(),
      });
      // v45 — every stage move lands in the bell (interview move, rejected,
      // internally / externally submitted, offer…) — click opens the Submitted
      // page with the candidate searched
      pushNotification({
        type: "stage",
        title:
          stage === "REJECTED"
            ? `${sub.candidate_name} rejected — Submission #${String(sub.internal_job_id ?? 0).padStart(3, "0")}`
            : `${sub.candidate_name} moved to ${STAGE_LABELS[stage] || stage}`,
        description: `Submission #${String(sub.internal_job_id ?? 0).padStart(3, "0")} — ${sub.job_title}: ${STAGE_LABELS[oldStage] || oldStage} → ${STAGE_LABELS[stage] || stage}.`,
        candidate_id: sub.candidate_id,
        submission_id: sub.id,
      });
      // Offer landed / placed → the candidate is OFF the market. Any OTHER active
      // submissions for the same candidate auto-close — the Account Manager updates
      // those clients (the user: "baaki job se AM khud krlega"). The candidate now
      // shows ONLY on the Onboarding / Placement page.
      if (stage === "PLACED") {
        const now = new Date().toISOString();
        mockSubmissions.forEach(other => {
          if (other.id === id || other.candidate_id !== sub.candidate_id || other.status !== "active" || other.stage === "PLACED") return;
          other.status = "withdrawn";
          other.updated_at = now;
          other.activity_notes = other.activity_notes || [];
          other.activity_notes.push({
            id: uid(),
            note: "Candidate accepted another offer — Account Manager will update the client.",
            user_name: "Admin User", user_role: "admin", created_at: now,
          });
        });
      }
      // Rejected by the client → the candidate goes BACK to the recruiter's funnel
      // marked REJECTED for the user's 5-day window (v75 — was the 20-day return
      // window; the user: "10 din submitted status aur uske baad 5 din funnel me").
      if (stage === "REJECTED") {
        returnCandidateToFunnel(sub.candidate_id, "Rejected by client", REJECTED_FUNNEL_DAYS);
      }
      return sub;
    },
    /** v75 — OFFER stage: the manager ACCEPTS the offer → the submission becomes
     *  PLACED with a future start date → the candidate lands on the ONBOARDING
     *  page (the offer-accepted queue). Any other active submissions for the same
     *  candidate auto-close — they're off the market now. */
    acceptOffer: (id: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      const now = new Date().toISOString();
      const start = new Date(Date.now() + 14 * DAY_MS).toISOString();
      sub.stage = "PLACED";
      sub.start_date = start;
      (sub as any).onboarding_stage = "started_onboarding";
      (sub as any).placement_stage = (sub as any).placement_stage || "first_day";
      sub.last_activity_at = now;
      sub.updated_at = now;
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(),
        note: `Offer accepted — candidate moves to Onboarding (start ${new Date(start).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}).`,
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
        note_type: "offer_accepted",
      });
      // The candidate is OFF the market — other active submissions auto-close.
      mockSubmissions.forEach(other => {
        if (other.id === id || other.candidate_id !== sub.candidate_id || other.status !== "active" || other.stage === "PLACED") return;
        other.status = "withdrawn";
        other.updated_at = now;
        other.activity_notes = other.activity_notes || [];
        other.activity_notes.push({
          id: uid(),
          note: "Candidate accepted another offer — Account Manager will update the client.",
          user_name: "Admin User", user_role: "admin", created_at: now,
        });
      });
      pushNotification({
        type: "stage",
        title: `${sub.candidate_name} accepted the offer`,
        description: `Starts ${new Date(start).toLocaleDateString("en-US", { month: "short", day: "numeric" })} — moved to the Onboarding page.`,
        candidate_id: sub.candidate_id,
        submission_id: sub.id,
      });
      return sub;
    },
    /** v77 — UPDATE PACKET: after the manager's "Request changes", the recruiter
     *  uploads the fixed merged submittal packet from their own Submitted page.
     *  Clears the change_requested flag, remembers the override URL (the View
     *  Packet button now opens THE RECRUITER'S file) and drops a timeline note
     *  + bell notification so the manager knows it's ready for re-review. */
    updatePacket: (id: string, fileName: string, url?: string | null) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (!fileName || !fileName.trim()) throw { status: 400, detail: "Packet file is required" };
      const now = new Date().toISOString();
      (sub as any).change_requested = false;
      (sub as any).packet_override_url = url || null;
      (sub as any).packet_file_name = fileName.trim();
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(),
        note: `Submittal packet updated (${fileName.trim()}) — awaiting manager re-review.`,
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
        note_type: "packet_updated",
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      pushNotification({
        type: "note",
        title: `${sub.candidate_name}'s submittal packet was updated`,
        description: `${sessionUserName()} uploaded ${fileName.trim()} — ready for re-review.`,
        candidate_id: sub.candidate_id,
        submission_id: sub.id,
      });
      return sub;
    },
    /** v79 — PACKET STRUCTURE: the View Packet rail's section order is EDITABLE
     *  per submission (reorder with ↑/↓, remove with ✕). GET returns the saved
     *  order or the default; PUT saves it on the submission. */
    packetSections: (id: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      return { sections: ((sub as any).packet_sections as string[] | undefined) || DEFAULT_PACKET_SECTIONS };
    },
    setPacketSections: (id: string, sections: unknown) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (!Array.isArray(sections) || sections.length === 0 || sections.some(s => typeof s !== "string" || !s.trim())) {
        throw { status: 400, detail: "A non-empty sections array is required" };
      }
      (sub as any).packet_sections = (sections as string[]).map(s => s.trim());
      return { sections: (sub as any).packet_sections };
    },
    // Edit the saved deal sheet — records WHO changed WHAT in the audit trail
    // and drops a timeline note so the change is visible in submission activities.
    updateDealSheet: (id: string, input: any) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (!sub.deal_sheet) throw { status: 400, detail: "No saved deal sheet on this submission" };
      const old = sub.deal_sheet;
      const w2 = Number(input.w2_hourly) || old.w2_hourly;
      const otRate = Number(input.ot_rate) || old.ot_rate;
      const otHours = Number(input.ot_hours) || 0;
      const lodging = Number(input.lodging_day) || old.lodging_day;
      const meals = Number(input.meals_day) || old.meals_day;
      const onCallRate = Number(input.on_call_rate) || 0;
      const addBonus = Number(input.additional_bonus) || 0;
      const bonusNote = (input.bonus_note != null ? String(input.bonus_note) : (old.bonus_note || "")).trim();
      // v154 — the editable orientation hours ride the saved sheet too.
      const orientHrs154 = input.orientation_hours != null
        ? Math.max(0, Number(input.orientation_hours) || 0)
        : Math.max(0, Number(old.orientation_hours) || 0);
      // Bonus note is required when additional bonus > 0
      if (addBonus > 0 && !bonusNote) throw { status: 400, detail: "Bonus note required when additional bonus > 0" };
      // Human-readable diff of what changed
      const fmt = (n: number, d = 2) => `$${n.toFixed(d)}`;
      const diffs: string[] = [];
      if (Math.abs(w2 - old.w2_hourly) > 0.001) diffs.push(`W-2 ${fmt(old.w2_hourly)} → ${fmt(w2)}/hr`);
      if (Math.abs(otRate - old.ot_rate) > 0.001) diffs.push(`OT rate ${fmt(old.ot_rate)} → ${fmt(otRate)}/hr`);
      if (otHours !== old.ot_hours) diffs.push(`OT hours ${old.ot_hours} → ${otHours}`);
      if (Math.abs(lodging - old.lodging_day) > 0.001) diffs.push(`Lodging ${fmt(old.lodging_day, 0)} → ${fmt(lodging, 0)}/day`);
      if (Math.abs(meals - old.meals_day) > 0.001) diffs.push(`M&IE ${fmt(old.meals_day, 0)} → ${fmt(meals, 0)}/day`);
      if (Math.abs(onCallRate - old.on_call_rate) > 0.001) diffs.push(`On-call ${fmt(old.on_call_rate, 0)} → ${fmt(onCallRate, 0)}/wk`);
      if (Math.abs(addBonus - old.additional_bonus) > 0.001) diffs.push(`Bonus ${fmt(old.additional_bonus, 0)} → ${fmt(addBonus, 0)}`);
      if (bonusNote !== (old.bonus_note || "")) diffs.push(`Bonus note updated`);
      // v154 — orientation hours show in the audit trail like every other field
      if (orientHrs154 !== Math.max(0, Number(old.orientation_hours) || 0)) diffs.push(`Orientation hours ${Math.max(0, Number(old.orientation_hours) || 0)} → ${orientHrs154}`);
      if (diffs.length === 0) throw { status: 400, detail: "No changes to save" };
      const r = computeDealResult(old.bill_rate, old.guaranteed_hours, w2, otRate, otHours, lodging, meals, onCallRate, 0, addBonus);
      const now = new Date().toISOString();
      const userName = sessionUserName();
      const userRole = sessionUserRole();
      sub.deal_sheet = {
        ...sub.deal_sheet,
        w2_hourly: w2, ot_rate: otRate, ot_hours: otHours, lodging_day: lodging, meals_day: meals,
        on_call_rate: onCallRate, additional_bonus: addBonus, bonus_note: bonusNote || null,
        orientation_hours: orientHrs154,
        weekly_w2: r.weekly_w2, weekly_travel: r.weekly_travel,
        weekly_gross_pay: r.weekly_gross_pay, gross_profit: r.gross_profit,
        actual_gm: r.actual_gm, take_home: r.take_home,
      };
      sub.deal_sheet_changes = sub.deal_sheet_changes || [];
      sub.deal_sheet_changes.push({ id: uid(), user_name: userName, user_role: userRole, summary: diffs.join(", "), created_at: now });
      // Visible on the submission activity timeline too
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({ id: uid(), note: `Deal sheet updated — ${diffs.join(", ")}`, user_name: userName, user_role: userRole, created_at: now });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },
    pipeline: () => {
      // v48 — scope to the signed-in recruiter's candidates (team seeds must not leak in)
      const stages = ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"];
      const mine = (sid: string) => {
        const c = mockCandidates.find(x => x.id === sid);
        return !!c && c.assigned_recruiter_id === RECRUITER_ID;
      };
      return { columns: stages.map(stage => ({ stage, items: mockSubmissions.filter(s => s.stage === stage && s.status === "active" && mine(s.candidate_id)) })) };
    },

    // ===== The Submitted page — same shape as the funnel list, but for submissions =====
    // Active (non-placed) submissions, staged (the 6-stage pipeline) + searchable + paginated.
    submittedList: (params: { category?: string; q?: string; profession?: string; specialty?: string; state?: string; client?: string; source?: string; availability?: string; sort_by?: string; sort_order?: string; page?: number; page_size?: number; team?: string; recruiter_id?: string; day?: string; offer_age?: string }) => {
      const page = params.page || 1;
      const pageSize = params.page_size || 20;
      // v48 — only THIS recruiter's candidates (team members keep their own pipelines)
      // v51 — team scope for the manager: team=1 or recruiter_id=<member>
      const scopeIds = teamScopeIdsOf(params) || [RECRUITER_ID];
      const mineSub = (s: Submission) => {
        const c = mockCandidates.find(x => x.id === s.candidate_id);
        return !!c && !!c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id);
      };
      const active = mockSubmissions.filter(s => s.status === "active" && s.stage !== "PLACED" && mineSub(s));
      // v120 — ADDITIVE: the admin Pipeline's Today / Yesterday quick filter.
      // A submission counts for the day it ENTERED its bucket: offer rows by
      // the day the offer landed (the SAME "Stage moved → Offer" note the
      // pipeline payload uses), every pre-offer row by its submitted day.
      const dayTarget = params.day === "today" || params.day === "yesterday"
        ? localDayKey((params.day === "today" ? new Date() : new Date(Date.now() - 86400000)).toISOString())
        : null;
      const dayPool = dayTarget
        ? active.filter(s => localDayKey(submissionCategory(s) === "offer" ? submissionOfferEnteredAt(s) : s.created_at) === dayTarget)
        : active;
      const enriched = dayPool.map(s => {
        const cand = mockCandidates.find(c => c.id === s.candidate_id);
        // v72 — facility name + zip join (the Job cell shows facility / location+zip)
        const job = mockJobs.find(x => x.id === s.job_id);
        const age = daysSince(s.created_at);
        return {
          ...s,
          facility: job?.facility ?? null,
          job_zipcode: job?.zipcode || zipForLocation(job?.location, job?.state),
          category: submissionCategory(s),
          status: submissionStatus(s),
          client_responded: isSubmissionClientResponded(s),
          age_days: age,
          email: cand?.email ?? null,
          phone: cand?.phone ?? null,
          profession: cand?.profession ?? null,
          state: cand?.state ?? null,
          // v69 — client ID stacked under the client name (one cell, two lines)
          client_id: clientIdOf(s.client),
          // v69 — source + availability ride on the row so the Submitted filter
          // dropdown can mirror the funnel's (Source + Availability rows)
          source: (cand as any)?.source ?? null,
          availability: (cand as any)?.availability ?? null,
          assigned_recruiter_id: cand?.assigned_recruiter_id ?? null,
          assigned_recruiter_name: cand?.assigned_recruiter_id ? userNameOf(cand.assigned_recruiter_id) : null,
          // v76 — the candidate's merged submittal packet PDF (View Packet button).
          // v77 — a recruiter-updated packet (after Request changes) overrides the default file.
          packet_url: ((s as any).packet_override_url as string | null) || packetUrlFor(s.candidate_name),
          // Contacting from the Submitted page: funnel members get the no-timer panel,
          // everyone else gets the normal timer/Undo flow.
          in_funnel: cand?.status === "assigned" && !!cand?.assigned_recruiter_id && scopeIds.includes(cand.assigned_recruiter_id),
        };
      });
      // Stage counts — the Submitted box on the dashboard + the filter chips (the 6 stages)
      // v73 — "all" now EXCLUDES rejected (they dropped out of every default list)
      const counts = {
        all: enriched.filter(x => x.category !== "rejected").length,
        internally_submitted: enriched.filter(x => x.category === "internally_submitted").length,
        externally_submitted: enriched.filter(x => x.category === "externally_submitted").length,
        client_feedback: enriched.filter(x => x.category === "client_feedback").length,
        interview: enriched.filter(x => x.category === "interview").length,
        offer: enriched.filter(x => x.category === "offer").length,
        rejected: enriched.filter(x => x.category === "rejected").length,
      };
      // Filter options for the dropdown — distinct values across the ACTIVE submissions
      const uniq = (arr: (string | null | undefined)[]) =>
        [...new Set(arr.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
      const filterOptions = {
        professions: uniq(enriched.map(x => x.profession)),
        specialties: uniq(enriched.map(x => x.candidate_specialty)),
        states: uniq(enriched.map(x => x.state)),
        // v69 — ALL admin-added clients (the whole VMS book), not just live ones
        clients: allClientNames(),
      };
      let items = enriched;
      if (params.category && params.category !== "all") items = items.filter(x => x.category === params.category);
      // v73 — REJECTED drops out of the default "All" list on EVERY page (the user:
      // "rejected wala click krte hi waha se ht jaye aur submitted candidate bhi gyb
      // ho jaye") — a rejected submission only appears under the explicit Rejected
      // filter chip on the recruiter's Submitted page.
      else items = items.filter(x => x.category !== "rejected");
      // v122 — ADDITIVE: the admin Pipeline's Offers card sub-rows (< 24 hrs /
      // > 24 hrs sitting at OFFER). The age keys on the SAME clock the pipeline
      // payload uses (submissionOfferEnteredAt — the day the offer landed) and
      // the SAME resolver rule the pipelineBucketOf helper applies: unknown age
      // can't be proven fresh → the > 24 hrs bucket. Standalone recruiter /
      // manager pages never send this param.
      if (params.offer_age === "fresh" || params.offer_age === "stale") {
        items = items.filter(x => {
          const at = submissionOfferEnteredAt(x as Submission);
          const h = at ? Math.max(0, (Date.now() - new Date(at).getTime()) / 3600000) : null;
          return params.offer_age === "fresh" ? h != null && h < 24 : h == null || h >= 24;
        });
      }
      // v69 — Client filter (multi-select, matches the jobs list behavior)
      const cls = csv0(params.client).map((c) => c.toLowerCase());
      if (cls.length) items = items.filter(x => cls.some((c) => (x.client || "").toLowerCase().includes(c)));
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter(x =>
          x.candidate_name.toLowerCase().includes(q) ||
          (x.job_title || "").toLowerCase().includes(q) ||
          (x.client || "").toLowerCase().includes(q) ||
          (x.candidate_specialty || "").toLowerCase().includes(q)
        );
      }
      // Attribute filters — same dropdown as everywhere else (profession / specialty / state)
      const csv = (v?: string) => v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const profs = csv(params.profession);
      if (profs.length) items = items.filter(x => profs.includes(x.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter(x => specs.some((s) => (x.candidate_specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter(x => sts.includes((x.state || "").toUpperCase()));
      // v69 — Source + Availability (same filter rows as the funnel)
      const srcs = csv(params.source).map((v) => v.toLowerCase());
      if (srcs.length) items = items.filter(x => srcs.includes((x.source || "").toLowerCase()));
      const avs = csv(params.availability).map((v) => v.toLowerCase());
      if (avs.length) items = items.filter(x => avs.includes((x.availability || "").toLowerCase()));
      // Sort — newest submission first by default
      const sortBy = params.sort_by || "submitted";
      const dir = (params.sort_order === "asc" ? 1 : -1);
      items = [...items].sort((a, b) => {
        if (sortBy === "name") return a.candidate_name.localeCompare(b.candidate_name) * dir;
        if (sortBy === "last_activity") return (new Date(a.last_activity_at || a.created_at).getTime() - new Date(b.last_activity_at || b.created_at).getTime()) * dir;
        return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * dir;
      });
      const start = (page - 1) * pageSize;
      return { items: items.slice(start, start + pageSize), total: items.length, page, page_size: pageSize, counts, filter_options: filterOptions };
    },

    // ===== The Onboarding page — same shape as the Submitted page =====
    // PLACED submissions whose start date is still ahead — the offer-accepted queue,
    // staged through: Docs Pending → Compliance → Credentialing → Ready to Start.
    onboardingList: (params: { category?: string; q?: string; profession?: string; specialty?: string; state?: string; client?: string; source?: string; availability?: string; sort_by?: string; sort_order?: string; page?: number; page_size?: number; team?: string; recruiter_id?: string; day?: string }) => {
      const page = params.page || 1;
      const pageSize = params.page_size || 20;
      // v48 — scope to this recruiter's candidates; v51 — team scope for the manager
      const scopeIds = teamScopeIdsOf(params) || [RECRUITER_ID];
      const mineSub = (s: Submission) => {
        const c = mockCandidates.find(x => x.id === s.candidate_id);
        return !!c && !!c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id);
      };
      const pool = mockSubmissions.filter(s =>
        s.status === "active" && s.stage === "PLACED" &&
        s.start_date && new Date(s.start_date).getTime() > Date.now() &&
        mineSub(s)
      );
      // v120 — ADDITIVE: the day filter keys on the row's LAST PIPELINE ACTIVITY
      // (the submission's timeline clock) — "onboarding me aaj kya chal raha hai".
      const dayTargetOnb = params.day === "today" || params.day === "yesterday"
        ? localDayKey((params.day === "today" ? new Date() : new Date(Date.now() - 86400000)).toISOString())
        : null;
      const dayPoolOnb = dayTargetOnb
        ? pool.filter(s => localDayKey(s.last_activity_at || s.created_at) === dayTargetOnb)
        : pool;
      const enriched = dayPoolOnb.map(s => {
        const cand = mockCandidates.find(c => c.id === s.candidate_id);
        // v72 — facility name + zip join (the Job cell shows facility / location+zip)
        const job = mockJobs.find(x => x.id === s.job_id);
        const daysToStart = s.start_date ? Math.ceil((new Date(s.start_date).getTime() - Date.now()) / DAY_MS) : 0;
        // Compliance docs are due 3 days before the start date
        const dueDate = s.start_date
          ? new Date(new Date(s.start_date).getTime() - 3 * DAY_MS).toISOString().split("T")[0]
          : null;
        return {
          ...s,
          onboarding_category: s.onboarding_stage || "started_onboarding",
          days_to_start: daysToStart,
          compliance_pct: s.compliance_pct ?? 0,
          due_date: dueDate,
          fdi_status: s.fdi_status || "not_received",
          facility: job?.facility ?? null,
          job_zipcode: job?.zipcode || zipForLocation(job?.location, job?.state),
          email: cand?.email ?? null,
          phone: cand?.phone ?? null,
          profession: cand?.profession ?? null,
          state: cand?.state ?? null,
          // v69 — client ID stacked under the client name (one cell, two lines)
          client_id: clientIdOf(s.client),
          // v69 — source + availability ride on the row so the Onboarding filter
          // dropdown can mirror the funnel's (Source + Availability rows)
          source: (cand as any)?.source ?? null,
          availability: (cand as any)?.availability ?? null,
          assigned_recruiter_id: cand?.assigned_recruiter_id ?? null,
          assigned_recruiter_name: cand?.assigned_recruiter_id ? userNameOf(cand.assigned_recruiter_id) : null,
          in_funnel: cand?.status === "assigned" && !!cand?.assigned_recruiter_id && scopeIds.includes(cand.assigned_recruiter_id),
        };
      });
      // Stage counts — the Onboarding filter chips (6 stages)
      const counts = {
        all: enriched.length,
        started_onboarding: enriched.filter(x => x.onboarding_category === "started_onboarding").length,
        bg_drug: enriched.filter(x => x.onboarding_category === "bg_drug").length,
        license_verification: enriched.filter(x => x.onboarding_category === "license_verification").length,
        not_responding: enriched.filter(x => x.onboarding_category === "not_responding").length,
        start_delayed: enriched.filter(x => x.onboarding_category === "start_delayed").length,
        ready_to_start: enriched.filter(x => x.onboarding_category === "ready_to_start").length,
      };
      // Attribute options — same dropdown as the Submitted page
      const uniq = (arr: (string | null | undefined)[]) =>
        [...new Set(arr.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
      const filterOptions = {
        professions: uniq(enriched.map(x => x.profession)),
        specialties: uniq(enriched.map(x => x.candidate_specialty)),
        states: uniq(enriched.map(x => x.state)),
        // v69 — ALL admin-added clients (the whole VMS book), not just live ones
        clients: allClientNames(),
      };
      let items = enriched;
      if (params.category && params.category !== "all") items = items.filter(x => x.onboarding_category === params.category);
      // v69 — Client filter (multi-select, matches the jobs list behavior)
      const cls = csv0(params.client).map((c) => c.toLowerCase());
      if (cls.length) items = items.filter(x => cls.some((c) => (x.client || "").toLowerCase().includes(c)));
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter(x =>
          x.candidate_name.toLowerCase().includes(q) ||
          (x.job_title || "").toLowerCase().includes(q) ||
          (x.client || "").toLowerCase().includes(q) ||
          (x.candidate_specialty || "").toLowerCase().includes(q)
        );
      }
      const csv = (v?: string) => v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const profs = csv(params.profession);
      if (profs.length) items = items.filter(x => profs.includes(x.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter(x => specs.some((s) => (x.candidate_specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter(x => sts.includes((x.state || "").toUpperCase()));
      // v69 — Source + Availability (same filter rows as the funnel)
      const srcs = csv(params.source).map((v) => v.toLowerCase());
      if (srcs.length) items = items.filter(x => srcs.includes((x.source || "").toLowerCase()));
      const avs = csv(params.availability).map((v) => v.toLowerCase());
      if (avs.length) items = items.filter(x => avs.includes((x.availability || "").toLowerCase()));
      // Sort — soonest start date first by default
      const sortBy = params.sort_by || "start";
      const dir = (params.sort_order === "asc" ? 1 : -1);
      items = [...items].sort((a, b) => {
        if (sortBy === "name") return a.candidate_name.localeCompare(b.candidate_name) * dir;
        if (sortBy === "compliance") return ((a.compliance_pct || 0) - (b.compliance_pct || 0)) * dir;
        if (sortBy === "due") return ((new Date(a.due_date || "9999-12-31").getTime() - new Date(b.due_date || "9999-12-31").getTime()) * dir);
        if (sortBy === "last_activity") return (new Date(a.last_activity_at || a.created_at).getTime() - new Date(b.last_activity_at || b.created_at).getTime()) * dir;
        return ((new Date(a.start_date || "9999-12-31").getTime() - new Date(b.start_date || "9999-12-31").getTime()) * dir);
      });
      const start = (page - 1) * pageSize;
      return { items: items.slice(start, start + pageSize), total: items.length, page, page_size: pageSize, counts, filter_options: filterOptions };
    },

    // ===== The Placement page — candidates already ON ASSIGNMENT =====
    // PLACED submissions whose start date has passed. Staged through:
    // First Day → Extension → Terminated / End Soon → Completed → Rebook.
    placementList: (params: { category?: string; q?: string; profession?: string; specialty?: string; state?: string; client?: string; source?: string; availability?: string; sort_by?: string; sort_order?: string; page?: number; page_size?: number; team?: string; recruiter_id?: string; day?: string }) => {
      const page = params.page || 1;
      const pageSize = params.page_size || 20;
      // v48 — scope to this recruiter's candidates; v51 — team scope for the manager
      const scopeIds = teamScopeIdsOf(params) || [RECRUITER_ID];
      const mineSub = (s: Submission) => {
        const c = mockCandidates.find(x => x.id === s.candidate_id);
        return !!c && !!c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id);
      };
      const pool = mockSubmissions.filter(s =>
        s.status === "active" && s.stage === "PLACED" &&
        (!s.start_date || new Date(s.start_date).getTime() <= Date.now()) &&
        mineSub(s)
      );
      // v120 — ADDITIVE: the day filter keys on the START DATE — the consultant
      // who entered the Placements bucket (started on assignment) that day.
      // start_date is written as a yyyy-MM-dd UTC string, so the target uses
      // the SAME shape (utcDayTarget) — like with like.
      const dayTargetPlc = params.day === "today" || params.day === "yesterday" ? utcDayTarget(params.day as "today" | "yesterday") : null;
      const dayPoolPlc = dayTargetPlc
        ? pool.filter(s => (s.start_date ? s.start_date.slice(0, 10) === dayTargetPlc : false))
        : pool;
      const enriched = dayPoolPlc.map(s => {
        const cand = mockCandidates.find(c => c.id === s.candidate_id);
        // v72 — facility name + zip join (the Job cell shows facility / location+zip)
        const job = mockJobs.find(x => x.id === s.job_id);
        const daysToEnd = s.end_date ? Math.ceil((new Date(s.end_date).getTime() - Date.now()) / DAY_MS) : null;
        const daysSinceStart = s.start_date ? Math.ceil((Date.now() - new Date(s.start_date).getTime()) / DAY_MS) : null;
        // Stage — explicit when seeded, otherwise derived from the timeline.
        // 6 stages: first_day → extension → terminated / end_soon → completed → rebook.
        // (Feedback is gone; a mid-assignment consultant without an extension is REBOOKED.)
        const fallbackStage =
          daysToEnd != null && daysToEnd < 0 ? "completed"
          : daysToEnd != null && daysToEnd <= 14 ? "end_soon"
          : daysSinceStart != null && daysSinceStart <= 7 ? "first_day"
          : "rebook";
        // GM $/hr — the weekly gross profit spread over the guaranteed weekly hours
        const ds = s.deal_sheet;
        const gmHr = ds && ds.guaranteed_hours > 0
          ? Math.round((ds.gross_profit / ds.guaranteed_hours) * 100) / 100
          : null;
        // Extension column: none → requested (recruiter sent) → approved (client approved)
        const extStatus: "none" | "requested" | "approved" =
          (s as any).extension_status || (s.extension_requested ? (s.placement_stage === "extension_approved" ? "approved" : "requested") : "none");
        return {
          ...s,
          placement_category: s.placement_stage || fallbackStage,
          days_to_end: daysToEnd,
          days_since_start: daysSinceStart,
          gm_hr: gmHr,
          extension_status: extStatus,
          extension_requested: extStatus !== "none",
          // Terminated / Completed rows: how long the candidate has left in the funnel's
          // Inactive bucket (the 30-day re-pitch timeline) — shown under the stage badge
          funnel_inactive_days_left: inactiveDaysLeftFor(s),
          facility: job?.facility ?? null,
          job_zipcode: job?.zipcode || zipForLocation(job?.location, job?.state),
          email: cand?.email ?? null,
          phone: cand?.phone ?? null,
          profession: cand?.profession ?? null,
          state: cand?.state ?? null,
          // v69 — client ID stacked under the client name (one cell, two lines)
          client_id: clientIdOf(s.client),
          // v69 — source + availability ride on the row so the Placement filter
          // dropdown can mirror the funnel's (Source + Availability rows)
          source: (cand as any)?.source ?? null,
          availability: (cand as any)?.availability ?? null,
          assigned_recruiter_id: cand?.assigned_recruiter_id ?? null,
          assigned_recruiter_name: cand?.assigned_recruiter_id ? userNameOf(cand.assigned_recruiter_id) : null,
          in_funnel: cand?.status === "assigned" && !!cand?.assigned_recruiter_id && scopeIds.includes(cand.assigned_recruiter_id),
        };
      });
      // Terminated / Completed placements stay visible ONLY while the candidate is still
      // in the recruiter's funnel (Inactive) — the moment the recruiter removes them from
      // the pipeline (or the 30-day timeline expires), the placement record goes too.
      const visible = enriched.filter(x => {
        if (x.placement_category !== "terminated" && x.placement_category !== "completed") return true;
        const cand = mockCandidates.find(c => c.id === (x as any).candidate_id);
        return !!cand && cand.status === "assigned";
      });
      // Stage counts — the Placement box on the dashboard + the filter chips (6 stages)
      const counts = {
        all: visible.length,
        first_day: visible.filter(x => x.placement_category === "first_day").length,
        extension: visible.filter(x => x.placement_category === "extension").length,
        terminated: visible.filter(x => x.placement_category === "terminated").length,
        end_soon: visible.filter(x => x.placement_category === "end_soon").length,
        completed: visible.filter(x => x.placement_category === "completed").length,
        rebook: visible.filter(x => x.placement_category === "rebook").length,
      };
      void enriched;
      // Attribute options — same dropdown as the Submitted / Onboarding pages
      const uniq = (arr: (string | null | undefined)[]) =>
        [...new Set(arr.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
      const filterOptions = {
        professions: uniq(visible.map(x => x.profession)),
        specialties: uniq(visible.map(x => x.candidate_specialty)),
        states: uniq(visible.map(x => x.state)),
        // v69 — ALL admin-added clients (the whole VMS book), not just live ones
        clients: allClientNames(),
      };
      let items = visible;
      if (params.category && params.category !== "all") items = items.filter(x => x.placement_category === params.category);
      // v69 — Client filter (multi-select, matches the jobs list behavior)
      const cls = csv0(params.client).map((c) => c.toLowerCase());
      if (cls.length) items = items.filter(x => cls.some((c) => (x.client || "").toLowerCase().includes(c)));
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter(x =>
          x.candidate_name.toLowerCase().includes(q) ||
          (x.job_title || "").toLowerCase().includes(q) ||
          (x.client || "").toLowerCase().includes(q) ||
          (x.candidate_specialty || "").toLowerCase().includes(q)
        );
      }
      const csv = (v?: string) => v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const profs = csv(params.profession);
      if (profs.length) items = items.filter(x => profs.includes(x.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter(x => specs.some((s) => (x.candidate_specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter(x => sts.includes((x.state || "").toUpperCase()));
      // v69 — Source + Availability (same filter rows as the funnel)
      const srcs = csv(params.source).map((v) => v.toLowerCase());
      if (srcs.length) items = items.filter(x => srcs.includes((x.source || "").toLowerCase()));
      const avs = csv(params.availability).map((v) => v.toLowerCase());
      if (avs.length) items = items.filter(x => avs.includes((x.availability || "").toLowerCase()));
      // Sort — GM $/hr (highest first) by default, per the user's "GM $/hr ke hisab se"
      const sortBy = params.sort_by || "gm";
      const dir = (params.sort_order === "asc" ? 1 : -1);
      items = [...items].sort((a, b) => {
        if (sortBy === "name") return a.candidate_name.localeCompare(b.candidate_name) * dir;
        if (sortBy === "gm") return (((a.gm_hr || 0) - (b.gm_hr || 0)) * dir);
        if (sortBy === "start") return ((new Date(b.start_date || "0000-01-01").getTime() - new Date(a.start_date || "0000-01-01").getTime()) * dir);
        if (sortBy === "end") return ((new Date(a.end_date || "9999-12-31").getTime() - new Date(b.end_date || "9999-12-31").getTime()) * dir);
        if (sortBy === "last_activity") return (new Date(a.last_activity_at || a.created_at).getTime() - new Date(b.last_activity_at || b.created_at).getTime()) * dir;
        return ((new Date(b.start_date || "0000-01-01").getTime() - new Date(a.start_date || "0000-01-01").getTime()) * dir);
      });
      // Total GM — the recruiter's money shot: sum of GM $/hr (+ estimated weekly GM)
      // across the CURRENTLY FILTERED placements (responds to stage chips & filters)
      const withGm = items.filter((x: any) => x.gm_hr != null);
      const total_gm_hr = withGm.length
        ? Math.round(withGm.reduce((n: number, x: any) => n + x.gm_hr, 0) * 100) / 100
        : null;
      const total_weekly_gm = withGm.length
        ? Math.round(withGm.reduce((n: number, x: any) => n + x.gm_hr * (x.deal_sheet?.guaranteed_hours || 0), 0))
        : null;
      const start = (page - 1) * pageSize;
      return { items: items.slice(start, start + pageSize), total: items.length, page, page_size: pageSize, counts, filter_options: filterOptions, total_gm_hr, total_weekly_gm };
    },

    // Request extension — NOTES ARE COMPULSORY. Flips the Extension column to
    // "Requested" (button disables — no double requests) and lands the reason on the
    // placement timeline. When the CLIENT approves, the column flips to "Approved".
    requestExtension: (id: string, note?: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (sub.stage !== "PLACED") throw { status: 400, detail: "Only placements can request an extension" };
      const current: "none" | "requested" | "approved" = (sub as any).extension_status || (sub.extension_requested ? "requested" : "none");
      if (current === "requested") throw { status: 409, detail: "Extension already requested — waiting for the client to approve" };
      if (current === "approved") throw { status: 409, detail: "Extension already approved by the client" };
      if (!note || !note.trim()) throw { status: 400, detail: "Note required." };
      const now = new Date().toISOString();
      (sub as any).extension_status = "requested";
      sub.extension_requested = true;
      // The request IS the Extension stage — the row moves there (requested or approved both live under Extension)
      sub.placement_stage = "extension";
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(), note: `Extension requested — ${note.trim()}`,
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      // v44 — extension requests land in the bell
      pushNotification({
        type: "extension",
        title: `Extension requested — ${sub.candidate_name}`,
        description: note!.trim().length > 120 ? `${note!.trim().slice(0, 117)}…` : note!.trim(),
        candidate_id: sub.candidate_id,
        submission_id: sub.id,
      });
      return sub;
    },

    // Follow up button — drops the automatic "Any update?" note on the submission timeline
    followUp: (id: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      const now = new Date().toISOString();
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(), note: "Any update from the client?",
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },

    // Withdraw — pull the submission back from the client (removed from the Submitted page).
    // NOTES ARE COMPULSORY — the withdrawal reason lands on the timeline.
    // Onboarding rows (placed + future start) CAN be withdrawn — the candidate backs out.
    withdraw: (id: string, note?: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      // Only started placements are protected — onboarding (future start) can back out
      const isOnboarding = sub.stage === "PLACED" && sub.start_date && new Date(sub.start_date).getTime() > Date.now();
      if (sub.stage === "PLACED" && !isOnboarding) throw { status: 400, detail: "Cannot withdraw — candidate already started (placement)" };
      if (!note || !note.trim()) throw { status: 400, detail: "Withdrawal note is required — tell us why you are pulling this back" };
      const now = new Date().toISOString();
      sub.status = "withdrawn";
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(), note: `Withdrawal reason: ${note.trim()}`,
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
      });
      sub.activity_notes.push({
        id: uid(), note: "Submission withdrawn — pulled back from the client.",
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      // Onboarding backout → the candidate returns to the recruiter's funnel with the
      // backout status (20-day return window). The reason is already on the timeline.
      if (isOnboarding) {
        returnCandidateToFunnel(sub.candidate_id, "Backed out of onboarding");
      }
      // v44 — a withdrawal is a submission event: it lands in the bell
      pushNotification({
        type: "withdraw",
        title: `Submission withdrawn — ${sub.candidate_name}`,
        description: note!.trim().length > 120 ? `${note!.trim().slice(0, 117)}…` : note!.trim(),
        candidate_id: sub.candidate_id,
        submission_id: sub.id,
      });
      return sub;
    },

    // Ghosted — the candidate stopped responding during onboarding ("not responding ke
    // baad candidate ne ghost krdiya"). The onboarding file is closed (submission
    // withdrawn) and the candidate lands back in the recruiter's funnel under the
    // INACTIVE status — the funnel shows them as "Inactive • Xd left" like every other
    // returned candidate, and the reason ("Ghosted — not responding") shows in the
    // expanded row's Inactive banner.
    ghost: (id: string) => {
      const sub = mockSubmissions.find(s => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (sub.stage !== "PLACED") throw { status: 400, detail: "Only onboarding candidates can be marked ghosted" };
      const now = new Date().toISOString();
      sub.status = "withdrawn";
      sub.activity_notes = sub.activity_notes || [];
      sub.activity_notes.push({
        id: uid(), note: "Candidate ghosted — stopped responding during onboarding. Moved to the funnel as Inactive.",
        user_name: sessionUserName(),
        user_role: sessionUserRole(),
        created_at: now,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      returnCandidateToFunnel(sub.candidate_id, "Ghosted — not responding");
      return sub;
    },
  },

  // ===== DASHBOARD =====
  dashboard: {
    /** v49 — demo recruiter's dashboard. The parameterized impl below
     *  (_recruiterDash) is shared with the manager's TEAM dashboard. */
    recruiter: () => (mockApi.dashboard as any)._recruiterDash(RECRUITER_ID),

    _recruiterDash: (recId: string) => {
      // Lazy sweeps — submitted-window members, returned candidates and inactive
      // candidates past their windows all go back to the candidates list
      sweepExpiredSubmittedFromFunnel();
      sweepReturnedFromFunnel();
      sweepExpiredInactiveFromFunnel();
      // Same visibility rule as the funnel list — onboarding / on-assignment candidates
      // don't count in the funnel breakdown (they show only on their own page)
      const myFunnel = mockCandidates.filter(c => c.assigned_recruiter_id === recId && c.status === "assigned")
        .filter(c => !hasOngoingPlacement(c.id));
      const window = getFunnelWindowDays();
      // v48 — the recruiter's OWN candidates only (team seeds must not leak in)
      const isMine = (sid: string) => {
        const c = mockCandidates.find(x => x.id === sid);
        return !!c && c.assigned_recruiter_id === recId;
      };
      const submitted = mockSubmissions.filter(s => ["APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage) && isMine(s.candidate_id));
      const placed = mockSubmissions.filter(s => s.stage === "PLACED" && s.status === "active" && isMine(s.candidate_id));
      // Onboarding = start date still in the future; Placement = already started
      const onboarding = placed.filter(s => s.start_date && new Date(s.start_date).getTime() > Date.now());
      const placement = placed.filter(s => !s.start_date || new Date(s.start_date).getTime() <= Date.now());

      // Funnel breakdown — new leads / potential / submitted / inactive / not responded / exiting soon
      // (the old "clean up" bucket moved into the AI suggestions panel)
      const newLeadsCount = myFunnel.filter(c => isFunnelNewLead(c)).length;
      const potentialCount = myFunnel.filter(c => isFunnelPotential(c)).length;
      const submittedInFunnelCount = myFunnel.filter(c => isFunnelSubmitted(c)).length;
      const noResponseCount = myFunnel.filter(c => isFunnelNoResponse(c)).length;
      const exitingCount = myFunnel.filter(c => isFunnelExitingSoon(c)).length;
      const inactiveCount = myFunnel.filter(c => isFunnelInactive(c)).length;

      // Top tiles — Candidates / Jobs / Interact (outreach in the last 7 days)
      const interactionsCount = mockCandidates.reduce(
        (n, c) => n + (c.contact_logs || []).filter(l => l.created_at && daysSince(l.created_at) <= 7).length, 0
      );

      // v43 — follow-up reminders ONLY for candidates who RESPONDED (the reply-back
      // list below). Candidates we merely called / texted with no reply get NO
      // "follow up" nag — the AI cleanup recommendation handles those instead.
      // Funnel signal tasks (docs pending / RTR / no job / pay gap / referral) flow
      // in from detectSignals above.
      const responded = myFunnel
        .filter(c => c.last_responded_at && daysSince(c.last_responded_at) <= FUNNEL_POTENTIAL_DAYS)
        .sort((a, b) => new Date(b.last_responded_at!).getTime() - new Date(a.last_responded_at!).getTime())
        .slice(0, 5)
        .map(c => {
          const replyLog = [...(c.contact_logs || [])].reverse().find(l => l.outcome === "connected" || l.outcome === "replied");
          return { id: c.id, first_name: c.first_name, last_name: c.last_name, specialty: c.specialty, replied_at: c.last_responded_at, note: replyLog?.note || null };
        });

      // ===== v41 SIGNAL ENGINE — tasks + AI alerts derive from notes/activities =====
      // Working set = this recruiter's pipeline candidates (funnel + submitted + onboarding + active)
      const workingSet = mockCandidates.filter(c => c.assigned_recruiter_id === recId);
      const subsOf = (cid: string) => mockSubmissions.filter(s => s.candidate_id === cid);
      const stageOf = (c: any) => candidatePipelineStage(c, subsOf(c.id));
      const candById = (cid: string) => mockCandidates.find(c => c.id === cid);
      const lastNote = (sub: any) => (sub.activity_notes || []).slice(-1)[0]?.note || "";

      type TaskItem = {
        id: string;
        kind: string;
        stage: "active" | "onboarding" | "submitted" | "funnel";
        title: string;
        subtitle: string;
        note: string | null;
        note_author: string | null;
        note_role: string | null;
        note_at: string | null;
        badge: string | null;
        badge_tone: "emerald" | "amber" | "red" | "slate" | "blue" | "violet";
        priority: number; // 0 replied · 1 critical · 2 act today · 3 follow-up · 4 redirect · 5 default
        task_key: string | null;
        candidate_id: string | null;
        candidate_name: string | null;
        specialty: string | null;
        email: string | null;
        phone: string | null;
      };
      const mkItem = (o: Partial<TaskItem> & { id: string; stage: TaskItem["stage"]; title: string; priority: number }): TaskItem => ({
        kind: "task", subtitle: "", note: null, note_author: null, note_role: null, note_at: null,
        badge: null, badge_tone: "slate", task_key: null,
        candidate_id: null, candidate_name: null, specialty: null, email: null, phone: null, ...o,
      } as TaskItem);

      // 1) Signal tasks (Active + Onboarding) — opened by notes (author + time kept) or data
      const signalTasks: TaskItem[] = [];
      workingSet.forEach((c) => {
        const { signals } = detectSignals(c, subsOf(c.id));
        signals.forEach((sg) => {
          signalTasks.push(mkItem({
            id: `sig-${sg.key}-${c.id}`, kind: sg.key, stage: sg.stage,
            title: sg.title, subtitle: sg.subtitle,
            note: sg.trigger?.note ?? null, note_author: sg.trigger?.author ?? null,
            note_role: sg.trigger?.role ?? null, note_at: sg.trigger?.created_at ?? null,
            badge: sg.badge, badge_tone: sg.badge_tone, priority: sg.priority, task_key: sg.task_key,
            candidate_id: c.id, candidate_name: `${c.first_name} ${c.last_name}`,
            specialty: c.specialty, email: c.email ?? null, phone: c.phone ?? null,
          }));
        });
      });

      // 2) Submitted group — client responses on top (0), offer aging (2), follow-ups (3),
      //    interviewed (3), redirect (4)
      const clientRespondedIds = new Set<string>();
      const submittedTasks: TaskItem[] = [];
      [...mockSubmissions]
        .filter(s => ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage) && s.status === "active" && isMine(s.candidate_id))
        .forEach(s => {
          const notes = [...(s.activity_notes || [])].sort(
            (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          const last = notes[0];
          if (last && /client/i.test(last.note || "") && daysSince(last.created_at) <= 2) {
            clientRespondedIds.add(s.id);
            submittedTasks.push(mkItem({
              id: `cr-${s.id}`, kind: "client_response", stage: "submitted", priority: 0,
              title: `Client responded for ${s.candidate_name} — check now`,
              subtitle: `${s.job_title} at ${s.client}`,
              badge: "Client responded", badge_tone: "emerald",
              note: last.note, note_author: last.user_name, note_role: last.user_role, note_at: last.created_at,
              candidate_id: s.candidate_id, candidate_name: s.candidate_name,
              specialty: s.candidate_specialty,
              email: candById(s.candidate_id)?.email ?? null, phone: candById(s.candidate_id)?.phone ?? null,
              task_key: `client_response:${s.candidate_id}`,
            }));
          }
        });
      mockSubmissions
        .filter(s => ["NEW", "REVIEW", "APPROVED", "FEEDBACK"].includes(s.stage) && s.status === "active" && daysSince(s.created_at) >= 1 && !clientRespondedIds.has(s.id) && isMine(s.candidate_id))
        .forEach(s => {
          const age = daysSince(s.created_at);
          const last = (s.activity_notes || []).slice(-1)[0];
          submittedTasks.push(mkItem({
            id: `fu-${s.id}`, kind: "submitted", stage: "submitted", priority: age >= 3 ? 2 : 3,
            title: `Follow up submission — ${s.candidate_name}`,
            subtitle: `${s.job_title} at ${s.client} • submitted ${age}d ago`,
            badge: "Follow up", badge_tone: age >= 3 ? "red" : "blue",
            note: lastNote(s) || null, note_author: last?.user_name ?? null, note_role: last?.user_role ?? null, note_at: last?.created_at ?? null,
            candidate_id: s.candidate_id, candidate_name: s.candidate_name,
            specialty: s.candidate_specialty,
            email: candById(s.candidate_id)?.email ?? null, phone: candById(s.candidate_id)?.phone ?? null,
            task_key: `followup_sub:${s.id}`,
          }));
        });
      mockSubmissions.filter(s => s.stage === "OFFER" && s.status === "active" && daysSince(s.last_activity_at) >= 3 && isMine(s.candidate_id)).forEach(s => {
        const quiet = daysSince(s.last_activity_at);
        const last = (s.activity_notes || []).slice(-1)[0];
        submittedTasks.push(mkItem({
          id: `oa-${s.id}`, kind: "offer_aging", stage: "submitted", priority: 2,
          title: `Offer out to ${s.candidate_name} for ${quiet} day${quiet === 1 ? "" : "s"} — call to close`,
          subtitle: `${s.job_title} at ${s.client}`,
          badge: "Offer aging", badge_tone: "amber",
          note: lastNote(s) || null, note_author: last?.user_name ?? null, note_role: last?.user_role ?? null, note_at: last?.created_at ?? null,
          candidate_id: s.candidate_id, candidate_name: s.candidate_name,
          specialty: s.candidate_specialty,
          email: candById(s.candidate_id)?.email ?? null, phone: candById(s.candidate_id)?.phone ?? null,
          task_key: `offer_aging:${s.id}`,
        }));
      });
      mockSubmissions.filter(s => s.stage === "INTERVIEW" && s.status === "active" && !clientRespondedIds.has(s.id) && isMine(s.candidate_id)).forEach(s => {
        const last = (s.activity_notes || []).slice(-1)[0];
        submittedTasks.push(mkItem({
          id: `iv-${s.id}`, kind: "submitted", stage: "submitted", priority: 3,
          title: `Interviewed — ${s.candidate_name}`,
          subtitle: `${s.job_title} at ${s.client}`,
          badge: "Interviewed", badge_tone: "violet",
          note: lastNote(s) || null, note_author: last?.user_name ?? null, note_role: last?.user_role ?? null, note_at: last?.created_at ?? null,
          candidate_id: s.candidate_id, candidate_name: s.candidate_name,
          specialty: s.candidate_specialty,
          email: candById(s.candidate_id)?.email ?? null, phone: candById(s.candidate_id)?.phone ?? null,
          task_key: `interviewed:${s.id}`,
        }));
      });
      mockSubmissions.filter(s => s.stage === "REJECTED" && s.status === "active" && daysSince(s.created_at) <= 20 && isMine(s.candidate_id)).forEach(s => {
        const last = (s.activity_notes || []).slice(-1)[0];
        submittedTasks.push(mkItem({
          id: `rd-${s.id}`, kind: "redirect", stage: "submitted", priority: 4,
          title: `Redirect ${s.candidate_name} to other jobs`,
          subtitle: `${s.job_title} at ${s.client} — client passed`,
          badge: "Redirect", badge_tone: "amber",
          note: lastNote(s) || null, note_author: last?.user_name ?? null, note_role: last?.user_role ?? null, note_at: last?.created_at ?? null,
          candidate_id: s.candidate_id, candidate_name: s.candidate_name,
          specialty: s.candidate_specialty,
          email: candById(s.candidate_id)?.email ?? null, phone: candById(s.candidate_id)?.phone ?? null,
          task_key: `redirect:${s.id}`,
        }));
      });

      // 3) Funnel group — replies ON TOP (0). v43 — no "no reply • contacted Xd ago"
      //    follow-up nags; the funnel SIGNAL tasks (docs / RTR / no job / pay gap /
      //    referral) come through signalTasks, and silent non-responders are the AI
      //    cleanup recommendation's job.
      const funnelTasks: TaskItem[] = [
        ...responded.map(c => mkItem({
          id: `resp-${c.id}`, kind: "response", stage: "funnel", priority: 0,
          title: `${c.first_name} ${c.last_name}`,
          subtitle: `Replied ${c.replied_at ? `${daysSince(c.replied_at) <= 0 ? "today" : `${daysSince(c.replied_at)}d ago`}` : "recently"}${c.note ? ` — ${c.note}` : ""}`,
          badge: "Reply back", badge_tone: "emerald",
          note: c.note, note_author: null, note_role: null,
          note_at: c.replied_at ?? null,
          candidate_id: c.id, candidate_name: `${c.first_name} ${c.last_name}`, specialty: c.specialty,
          email: candById(c.id)?.email ?? null, phone: candById(c.id)?.phone ?? null,
          task_key: `reply_back:${c.id}`,
        })),
      ];

      // 4) Recruiter-made tasks (AI suggestion → Make Task) — land in the candidate's CURRENT stage group
      //    v49 — scoped to THIS recruiter's candidates so team merges don't duplicate them
      //    v55 — tasks the MANAGER assigned ("Add task to recruiter") surface with a
      //          Manager badge + the manager as the note author
      const madeTasks: TaskItem[] = mockTasks
        .filter(t => {
          // v160 — assignee-routed tasks (the admin's "Add to reporting
          // manager" / AI Make-Task) surface for their assignee too
          if ((t as any).assignee_id && (t as any).assignee_id === recId) return true;
          const oc = candById(t.candidate_id);
          return !!oc && oc.assigned_recruiter_id === recId;
        })
        .map(t => {
        const c = candById(t.candidate_id);
        const stage = c ? stageOf(c) : (t.stage as TaskItem["stage"]);
        const fromMgr = !!(t as any).from_manager;
        const mgrName = userNameOf((t as any).created_by || MANAGER_ID);
        return mkItem({
          id: t.id, kind: fromMgr ? "manager_task" : "made_task", stage, priority: 2,
          title: t.title,
          subtitle: fromMgr
            ? `Assigned by ${mgrName} — follow up and keep the timeline updated`
            : (t.note || "Added from an AI recommendation"),
          badge: fromMgr ? "Manager" : "Task", badge_tone: "violet",
          note: t.note,
          note_author: fromMgr ? `${mgrName} (Manager)` : "You",
          note_role: fromMgr ? "manager" : "recruiter",
          note_at: t.created_at,
          task_key: t.task_key,
          candidate_id: t.candidate_id, candidate_name: t.candidate_name,
          specialty: c?.specialty ?? null, email: c?.email ?? null, phone: c?.phone ?? null,
        });
      });

      const allTasks = [...signalTasks, ...submittedTasks, ...funnelTasks, ...madeTasks]
        .filter(t => !t.task_key || !ignoredTaskKeys.has(t.task_key));
      const byStage = (st: TaskItem["stage"]) =>
        allTasks.filter(t => t.stage === st).sort((a, b) => a.priority - b.priority);
      const taskGroups = [
        { key: "active", label: "Active", count: byStage("active").length, items: byStage("active") },
        { key: "onboarding", label: "Onboarding", count: byStage("onboarding").length, items: byStage("onboarding") },
        { key: "submitted", label: "Submitted", count: byStage("submitted").length, items: byStage("submitted") },
        { key: "funnel", label: "Funnel", count: byStage("funnel").length, items: byStage("funnel") },
      ];

      // Daily logs — the 4 stage boxes' notes/activities from the last 7 days. This is
      // EXACTLY what the AI reads (nothing else): POSTed to /api/ai/dashboard-insights.
      const daily_logs: DailyLog[] = workingSet.flatMap((c) => {
        const stage = stageOf(c);
        return mergedTimeline(c, subsOf(c.id))
          .filter(t => daysSince(t.created_at) <= 7)
          .map(t => ({ stage, candidate_id: c.id, candidate_name: `${c.first_name} ${c.last_name}`, note: t.note, author: t.author, role: t.role, created_at: t.created_at }));
      }).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      // Opportunities — suggestions WITHOUT an auto-task (recruiter decides via Make Task):
      // touchbase (active, 15d+ quiet → suggestion ONLY, never a task), job match, client nudges
      const opportunities: AiInsight[] = [];
      workingSet.forEach((c) => {
        if (stageOf(c) !== "active") return;
        const touches = mergedTimeline(c, subsOf(c.id)).filter(t => t.role === "recruiter");
        const lastTouch = touches[touches.length - 1];
        const d = lastTouch ? daysSince(lastTouch.created_at) : 99;
        if (d >= 15) {
          opportunities.push({
            id: `opp-touch-${c.id}`, stage: "active", priority: 3,
            title: `It's been ${d} days since you last spoke with ${c.first_name} — try connecting, a referral might help`,
            why: `${c.first_name} is on assignment and doing fine — a quick touchbase keeps the relationship warm and often surfaces referrals to similar units.`,
            candidate_id: c.id, candidate_name: `${c.first_name} ${c.last_name}`,
            task_title: `Touchbase with ${c.first_name}`, task_key: `touchbase:${c.id}`,
          });
        }
      });
      let matchN = 0;
      workingSet
        .filter(c => stageOf(c) === "funnel" && c.last_responded_at && daysSince(c.last_responded_at) <= FUNNEL_POTENTIAL_DAYS)
        .sort((a, b) => new Date(b.last_responded_at!).getTime() - new Date(a.last_responded_at!).getTime())
        .forEach((c) => {
          if (matchN >= 2) return;
          const best = mockApi.candidates.matchingJobs(c.id).matching_jobs[0];
          if (best && best.match_score >= 55) {
            matchN++;
            const jobNo = String(best.id).replace("job-", "");
            const d = daysSince(c.last_responded_at!);
            opportunities.push({
              id: `opp-match-${c.id}`, stage: "funnel", priority: 3,
              title: `New job matches ${c.first_name} ${c.last_name} — send it while they're warm`,
              why: `Job #${jobNo.padStart(3, "0")} ${best.title} at ${best.client} (${best.location}) — ${best.match_score}% match. ${c.first_name} replied ${d <= 0 ? "today" : `${d} day${d === 1 ? "" : "s"} ago`}.`,
              candidate_id: c.id, candidate_name: `${c.first_name} ${c.last_name}`,
              task_title: `Send ${c.first_name} the matched job`, task_key: `job_match:${c.id}`,
            });
          }
        });

      // v43 — the CLEANUP recommendation: candidates we reached out to who never
      // replied, with 24hrs+ gone since the last touch (and since they entered the
      // funnel). The recruiter decides: follow up once more, or clean up and reach
      // fresh candidates. Suggestion ONLY — cleanup itself is gated by the 24-hour rule.
      let cleanupN = 0;
      workingSet
        .filter(c => stageOf(c) === "funnel")
        .filter(c => c.funnel_added_at && daysSince(c.funnel_added_at) >= 1)
        .filter(c => !c.last_responded_at || daysSince(c.last_responded_at) >= 2)
        .filter(c => c.last_contacted_at && daysSince(c.last_contacted_at) >= 1)
        .sort((a, b) => funnelDaysLeft(a) - funnelDaysLeft(b))
        .forEach((c) => {
          if (cleanupN >= 2) return;
          cleanupN++;
          const d = daysSince(c.last_contacted_at!);
          opportunities.push({
            id: `opp-cleanup-${c.id}`, stage: "funnel", priority: 2,
            title: `No response from ${c.first_name} ${c.last_name} — 24hrs are up: follow up once more or clean up`,
            why: `You reached out and it's been ${d <= 1 ? "over a day" : `${d} days`} with no reply. Either follow up one more time, or clean them up and reach fresh candidates — dead leads shouldn't sit in your funnel.`,
            candidate_id: c.id, candidate_name: `${c.first_name} ${c.last_name}`,
            task_title: `Clean up ${c.first_name} — no response`, task_key: `cleanup:${c.id}`,
          });
        });

      // AI insights — the fallback engine runs here so the panel is NEVER empty;
      // the client also POSTs the logs to /api/ai/dashboard-insights for the Groq pass.
      const ai = buildInsightsFromLogs(daily_logs, opportunities)
        .filter(i => !i.task_key || !ignoredInsightKeys.has(i.task_key));
      // Externally Submitted / Client Feedback / Interview / Offer / Rejected), same shape as the funnel stats
      const submittedActive = mockSubmissions.filter(s => s.status === "active" && s.stage !== "PLACED");
      const submittedCategories = {
        internally_submitted: submittedActive.filter(s => submissionCategory(s) === "internally_submitted").length,
        externally_submitted: submittedActive.filter(s => submissionCategory(s) === "externally_submitted").length,
        client_feedback: submittedActive.filter(s => submissionCategory(s) === "client_feedback").length,
        interview: submittedActive.filter(s => submissionCategory(s) === "interview").length,
        offer: submittedActive.filter(s => submissionCategory(s) === "offer").length,
        rejected: submittedActive.filter(s => submissionCategory(s) === "rejected").length,
      };

      // Onboarding stages — the Onboarding box on the dashboard (6 stages: Started /
      // BG & Drug Check / License Verification / Not Responding / Start Delayed / Ready),
      // same shape as the funnel stats
      const onboardingCategories = {
        started_onboarding: onboarding.filter(s => (s.onboarding_stage || "started_onboarding") === "started_onboarding").length,
        bg_drug: onboarding.filter(s => (s.onboarding_stage || "started_onboarding") === "bg_drug").length,
        license_verification: onboarding.filter(s => (s.onboarding_stage || "started_onboarding") === "license_verification").length,
        not_responding: onboarding.filter(s => (s.onboarding_stage || "started_onboarding") === "not_responding").length,
        start_delayed: onboarding.filter(s => (s.onboarding_stage || "started_onboarding") === "start_delayed").length,
        ready_to_start: onboarding.filter(s => (s.onboarding_stage || "started_onboarding") === "ready_to_start").length,
      };

      // Placement stages — the Placement box on the dashboard (6 stages: First Day /
      // Feedback / Extension / Extension Approved / End Soon / Completed)
      const placementCategories = {
        first_day: placement.filter(s => (s.placement_stage || "first_day") === "first_day").length,
        extension: placement.filter(s => (s.placement_stage || "first_day") === "extension").length,
        terminated: placement.filter(s => (s.placement_stage || "first_day") === "terminated").length,
        end_soon: placement.filter(s => (s.placement_stage || "first_day") === "end_soon").length,
        completed: placement.filter(s => (s.placement_stage || "first_day") === "completed").length,
        rebook: placement.filter(s => (s.placement_stage || "first_day") === "rebook").length,
      };

      return {
        stats: {
          candidates_count: mockCandidates.length,
          jobs_count: mockJobs.length,
          interactions_count: interactionsCount,
        },
        funnel: {
          funnel_count: myFunnel.length,
          funnel_limit: getFunnelLimit(),
          funnel_window_days: window,
          funnel_submitted_days: getSubmittedFunnelDays(),
          new_leads_count: newLeadsCount,
          potential_count: potentialCount,
          funnel_submitted_count: submittedInFunnelCount,
          no_response_count: noResponseCount,
          exiting_count: exitingCount,
          inactive_count: inactiveCount,
          // Total = every active submission on the Submitted page (non-placed)
          submitted_count: submittedActive.length, submitted_categories: submittedCategories,
          onboarding_count: onboarding.length, onboarding_categories: onboardingCategories,
          placement_count: placement.length, placement_categories: placementCategories
        },
        task_groups: taskGroups,
        ai_recommendations: ai,
        daily_logs,
        ai_opportunities: opportunities,
        ignored_insights: [...ignoredInsightKeys],
      };
    },
  },

  // ===== TASKS — recruiter-made tasks (AI suggestion → Make Task) =====
  tasks: {
    list: () => ({ items: mockTasks }),
    ignore: (key: string) => {
      if (key) {
        ignoredTaskKeys.add(key);
        ignoredInsightKeys.add(key); // the paired AI alert dies with the task
      }
      return { ok: true, ignored: [...ignoredTaskKeys] };
    },
    create: (body: { candidate_id?: string | null; assignee_id?: string | null; title: string; note?: string | null; task_key?: string | null }) => {
      // v160 — candidate-less "Make Task" from the admin's AI recommendations:
      // the task routes straight to the assignee (the reporting manager) with
      // a notification, and lands in THEIR task panel.
      if (body.assignee_id && !body.candidate_id) {
        const u = Object.values(mockUsers).find((x) => x.id === body.assignee_id);
        if (!u) throw { status: 404, detail: "Assignee not found" };
        const t = {
          id: `mtask-${++_taskN}`,
          candidate_id: "",
          candidate_name: userNameOf(body.assignee_id),
          title: (body.title || "").trim() || `Follow up with ${userNameOf(body.assignee_id)}`,
          note: body.note?.trim() || null,
          task_key: body.task_key || null,
          stage: "team",
          created_at: new Date().toISOString(),
          from_admin: true,
          created_by: _currentUserId || "admin",
          assignee_id: body.assignee_id,
          assignee_name: userNameOf(body.assignee_id),
        } as any;
        mockTasks.push(t);
        persistAssigneeTasks();
        if (body.task_key) ignoredInsightKeys.add(body.task_key);
        pushNotification({
          type: "task_assign" as NotifType,
          title: `New task from the admin`,
          description: t.title,
          target_user_id: body.assignee_id,
          actor_id: _currentUserId || undefined,
        } as any);
        return t;
      }
      const c = mockCandidates.find(x => x.id === body.candidate_id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      const subs = mockSubmissions.filter(s => s.candidate_id === c.id);
      const stage = candidatePipelineStage(c, subs);
      const t = {
        id: `mtask-${++_taskN}`,
        candidate_id: c.id,
        candidate_name: `${c.first_name} ${c.last_name}`,
        title: (body.title || "").trim() || `Follow up with ${c.first_name}`,
        note: body.note?.trim() || null,
        task_key: body.task_key || null,
        stage,
        created_at: new Date().toISOString(),
      };
      mockTasks.push(t);
      // v56 — "Make Task" on an AI recommendation must REMOVE the card from the
      // AI list for good: persist the insight key so the reload-synced ignore
      // list keeps it hidden (the paired task itself is NOT ignored — only the
      // suggestion dies with the task).
      if (body.task_key) ignoredInsightKeys.add(body.task_key);
      return t;
    },
  },

  // ===== AI Prefs — ignored suggestions (recruiter's Ignore button) =====
  aiPrefs: {
    ignore: (key: string) => { if (key) ignoredInsightKeys.add(key); return { ok: true, ignored: [...ignoredInsightKeys] }; },
    list: () => ({ ignored: [...ignoredInsightKeys] }),
  },

  // ===== ACTIVITIES =====
  activities: {
    list: (params: { page?: number; page_size?: number }) => {
      const page = params.page || 1;
      const pageSize = params.page_size || 30;
      const start = (page - 1) * pageSize;
      return { items: mockActivities.slice(start, start + pageSize), total: mockActivities.length, page, page_size: pageSize };
    },
  },

  // ===== SETTINGS =====
  settings: {
    get: () => {
      // v156 — the Organization card fields ride the org profile store
      // (name / logo picture / website / LinkedIn — "organisation me naam aur
      // logo ke picture aur fir uske baad company website, linkedin")
      const prof = getOrgProfile156();
      return {
        organization: { id: ORG_ID, name: prof.name, slug: "demo-org", is_active: true, website: prof.website, linkedin: prof.linkedin, logo: prof.logo },
        feature_flags: [{ key: "ai_matching", description: "AI job matching", enabled: false }],
        pipeline_stages: [
          { key: "NEW", label: "New" }, { key: "SUBMITTED", label: "Submitted" },
          { key: "INTERVIEW", label: "Interview" }, { key: "OFFER", label: "Offer" }, { key: "PLACED", label: "Placed" },
        ],
      };
    },
    smsStatus: () => ({ sms_configured: false, provider: null, daily_limit: 100 }),
    // Funnel timeline (days) — the admin decides how long candidates stay in the funnel
    getFunnelWindow: () => ({ funnel_window_days: getFunnelWindowDays() }),
    setFunnelWindow: (days: number) => ({ funnel_window_days: setFunnelWindowDays(days) }),
    // Funnel size cap — the admin decides how many candidates a recruiter's funnel can hold (default 500)
    getFunnelLimit: () => ({ funnel_limit: getFunnelLimit() }),
    setFunnelLimit: (n: number) => ({ funnel_limit: setFunnelLimit(n) }),
    // v145 — admin outreach templates + pipeline stage target days (Settings → Templates & Pipeline)
    getCommsTemplates: () => getCommsTemplates(),
    // v145 — org deal-sheet financial defaults (Settings → Deal Sheet Financials; endpoint now actually wired)
    // v149 — the WRITE side is ADMIN-ONLY ("dealsheet ki calculation … admin
    // hi kar sakta h"): fixed costs, the lead fee, the deal-type presets and
    // the cost library are the admin's setup — a granted-tab recruiter can
    // READ the settings (the builder shows them read-only) but a PATCH 403s.
    getDealSheetSettings: () => getDealSheetSettings(),
    updateDealSheetSettings: (body: Partial<OrgDealSheetSettings>) => {
      requireAdmin();
      return updateDealSheetSettings(body);
    },
    // v150 — the comms templates write joins the admin wall (the Settings
    // page was already admin-only; the Deal Sheets panel renders admin-only
    // too, and the endpoint now enforces it for everyone else).
    setCommsTemplates: (body: Partial<CommsTemplates>) => {
      requireAdmin();
      return setCommsTemplates(body);
    },
  },

  // ===== NOTIFICATIONS =====
  notifications: {
    // v46 — the bell feed with the user's rules:
    //   - NO time window — every notification stays visible (the old "last 3 days" cap was removed)
    //   - YOUR OWN actions never show (your own updates never hit your own bell)
    //   - a recruiter only sees notifications about THEIR candidates; admin sees all
    //   - each item carries `view` = the stage list where the candidate is NOW
    //     (never the profile) + `q` = the name to search there
    //   - unread_count drives the badge; markAllRead() clears it when the bell opens
    list: () => {
      const viewer = _currentUserId || "";
      const isAdmin = viewer === ADMIN_ID;
      // v55 — the manager's bell is a TEAM-LEADERSHIP feed with exactly two
      // streams: (1) every note the team's SUBMITTED / ONBOARDING / PLACEMENT
      // candidates receive (from anyone — admin, compliance, the recruiter),
      // (2) every candidate a team recruiter SUBMITS — retitled so the manager
      // sees WHO submitted WHOM. Funnel chatter, stage moves, extensions and
      // withdrawals stay off the manager's bell; the RECRUITER feed is untouched
      // (recruiters already know what they submitted — they only follow notes).
      const isManager = viewer === MANAGER_ID;
      const teamRecruiterSet = new Set(TEAM_RECRUITER_IDS);
      const items = mockNotifications
        .filter((n) => n.actor_id !== viewer)
        // v48 — targeted notifications (assignments) are only for the target user
        .filter((n) => !n.target_user_id || n.target_user_id === viewer || isAdmin)
        .filter((n) => {
          if (isAdmin) return true;
          if (isManager) {
            if (n.type !== "note" && n.type !== "submission") return false;
            if (!n.candidate_id) return false;
            const c = mockCandidates.find((x) => x.id === n.candidate_id);
            if (!c || !c.assigned_recruiter_id || !teamRecruiterSet.has(c.assigned_recruiter_id)) return false;
            if (n.type === "note") {
              const stage = pipelineViewOf(n.candidate_id);
              return stage === "submitted" || stage === "onboarding" || stage === "placement";
            }
            return true;
          }
          // Recruiter scope: their own pipeline candidates (or org-wide system events)
          if (!n.candidate_id) return true;
          const c = mockCandidates.find((x) => x.id === n.candidate_id);
          return !c || c.assigned_recruiter_id === viewer;
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .map((n) => {
          // funnel-add → the funnel page itself; notes → the candidate's current stage
          // list; submission / stage / extension / withdraw (internally sub,
          // externally sub, rejected, interview…) → the Submitted page with the
          // candidate searched
          const isFunnel = n.type === "funnel";
          const isNote = n.type === "note";
          const view = isFunnel ? "funnel" : isNote ? pipelineViewOf(n.candidate_id) : "submitted";
          const cand = mockCandidates.find((x) => x.id === n.candidate_id);
          const q = cand ? `${cand.first_name} ${cand.last_name}` : undefined;
          // v55 — manager-facing rewrites:
          //   submission → the title carries WHO did it: "{recruiter} submitted {candidate} to #NNN — {job}"
          //   note → the description carries the owner recruiter + the stage the candidate sits in
          if (isManager && n.type === "submission") {
            const actorName = userNameOf(n.actor_id);
            const candName = cand ? `${cand.first_name} ${cand.last_name}` : "a candidate";
            const job = n.job_id ? mockJobs.find((x) => x.id === n.job_id) : null;
            let jobPart = "";
            if (job) {
              const jobNo = (job as any).internal_job_id ?? Number(String(job.id).replace(/\D/g, "")) ?? 0;
              jobPart = ` to #${String(jobNo).padStart(3, "0")} — ${(job as any).title}`;
            }
            return { ...n, title: `${actorName} submitted ${candName}${jobPart}`, view, q };
          }
          if (isManager && n.type === "note" && cand) {
            const ownerName = cand.assigned_recruiter_id ? userNameOf(cand.assigned_recruiter_id) : null;
            const stageLabel = pipelineViewOf(n.candidate_id).replace(/^\w/, (m) => m.toUpperCase());
            const prefix = ownerName ? `${ownerName}'s candidate · ${stageLabel} — ` : `${stageLabel} — `;
            return { ...n, description: `${prefix}${n.description || ""}`.slice(0, 180), view, q };
          }
          return {
            ...n,
            view,
            q: isFunnel ? undefined : q,
          };
        });
      return { items, unread_count: items.filter((n) => !n.read).length };
    },
    // Opening the bell = everything read at once
    markAllRead: () => {
      mockNotifications.forEach((n) => { n.read = true; });
      return { success: true };
    },
  },
};

// ==================== ADAPTER: routes mock calls to either mock or FastAPI ====================

/**
 * In production: NEXT_PUBLIC_API_BASE_URL = "https://api.yourdomain.com"
 * (NEXT_PUBLIC_API_URL is accepted as an alias)
 * In sandbox: neither set → uses mock adapter
 */
const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL || "";
export const IS_MOCK = !API_BASE;

export { API_BASE };

// ==================== v48 — MANAGER / TEAM ACCOUNT ====================
// The manager oversees a TEAM of recruiters. They see every team member's
// funnel (Submitted / Onboarding / Placement) with a recruiter filter, can
// assign jobs to recruiters (assigned jobs pin to the top of the recruiter's
// job list), assign candidates into a recruiter's funnel, pull people back
// out of a funnel, and submit candidates to jobs on behalf of the team.

const MANAGER_ID = "user-manager";
const REC2_ID = "user-rec-2";
const REC3_ID = "user-rec-3";
// v160 — a FOURTH recruiter whose pipeline went quiet three+ weeks ago: the
// admin dashboard's recruiter-follow-up AI rule ("iss recruiter ne sub nhi
// kiya kaafi time se") needs a genuinely quiet recruiter to demo against.
const REC4_ID = "user-rec-4";
/** The manager's team — Riya (the seeded demo recruiter) + Aarav + Neha + Farhan. */
const TEAM_RECRUITER_IDS = [RECRUITER_ID, REC2_ID, REC3_ID, REC4_ID];

// v69 — DEACTIVATE / REMOVE. "Ex employee" everywhere: the moment a recruiter is
// deactivated (or removed), EVERY spot that shows their name reads "Ex Employee"
// (assigned-to columns, recruiter chips, dashboard cards, notifications…).
const exEmployeeIds = new Set<string>();
const removedRecruiterIds = new Set<string>();
/** v69 — weekly targets per recruiter, shown on the My Team row:
 *  GM $K/wk · Submissions · Placements — progress renders as "2/12" style.
 *  v128 — CALLS joins the weekly target (calls made vs the call target) and
 *  every value is EDITABLE from the admin Team page's per-user settings. */
/** v129 — EVERY target factor is OPTIONAL ("call aur baki koi factor target
 *  me rkhna ho toh sab optional h") — a user the admin never set targets for
 *  simply carries no targets (the UI tiles read "actual / —"). */
type UserTargets = { gm_k?: number; subs?: number; placements?: number; calls?: number };
const RECRUITER_TARGETS: Record<string, UserTargets> = {
  [RECRUITER_ID]: { gm_k: 12, subs: 4, placements: 2, calls: 50 },
  [REC2_ID]: { gm_k: 15, subs: 5, placements: 2, calls: 60 },
  [REC3_ID]: { gm_k: 12, subs: 4, placements: 3, calls: 45 },
};
// v133 — GM per MONTH ("gm per month krna h — target monthly or weekly basis
// pr target changes hoinge"): every user's targets carry a BASIS — weekly
// (default, everything seeded before reads weekly) or monthly. Stored apart
// from the factor numbers so the REPLACE semantics of userSetTargets can
// never clobber the basis, and the tiles read $/WK or $/MO accordingly.
type TargetPeriod = "weekly" | "monthly";
const TARGET_PERIODS: Record<string, TargetPeriod> = {};
const targetPeriodOf = (userId: string): TargetPeriod => TARGET_PERIODS[userId] || "weekly";
const recruiterTargetsOf = (recId: string) => ({ ...RECRUITER_TARGETS[recId], period: targetPeriodOf(recId) });

// v128 — the MANAGER's OWN weekly bar (team GM $k/wk + team placements/wk),
// set from the Team page's manager settings right next to his recruiters'
// targets. Kept separate from RECRUITER_TARGETS so no manager file changes.
const MANAGER_TARGETS: Record<string, { gm_k?: number; placements?: number }> = {
  [MANAGER_ID]: { gm_k: 30, placements: 6 },
};
const managerTargetsOf = (mgrId: string) => ({ ...MANAGER_TARGETS[mgrId], period: targetPeriodOf(mgrId) });

// v133 — MANAGER ASSIGNED CLIENTS ("manager ko assigned clients bhi de — tile
// me GM in assigned client"): which CLIENTS of the book each manager drives.
// The manager's row renders a GM tile computed from THESE clients' running
// placements (the same weekly_gm adminClientStats already computes for the
// Assigned Clients board). In-memory — a reload resets to the seed.
const MANAGER_CLIENTS: Record<string, string[]> = {};

// v127 — ADMIN TEAM DIRECTORY state (ADDITIVE — no manager.* helper touched):
// (1) MANAGER_ASSIGNMENTS — which recruiters sit under WHICH manager. Seeded
//     with the manager's existing team; a recruiter MAY appear under several
//     managers at once (the admin can assign the same recruiter to a second
//     manager from the Team page). In-memory — a reload resets to the seed,
//     exactly like the rest of the mock.
// (2) secondaryAdminIds — users promoted to SECONDARY ADMIN from the Team
//     page (they carry the admin's user-management powers).
// (3) revokedAuthAt — users whose authorization was REVOKED (all sessions
//     killed; the row shows a badge until the admin restores it).
const MANAGER_ASSIGNMENTS: Record<string, string[]> = {
  [MANAGER_ID]: [...TEAM_RECRUITER_IDS],
};
const secondaryAdminIds = new Set<string>();
const revokedAuthAt: Record<string, string> = {};
// (4) v129 — USER_PERM_OVERRIDES — per-person PERMISSION overrides from the
//     Team page's Permissions dialog ("manager ko permission dena"): what
//     THIS manager / secondary admin can do, on top of their role matrix.
//     In-memory like every other directory power.
const USER_PERM_OVERRIDES: Record<string, Record<string, boolean>> = {};
/** v129 — the recruiting-family roles: they all carry targets, activity and
 *  manager-team assignment (the Add-member dialog offers every one of them). */
const isRecruitingRole = (role: string) => role === "recruiter" || role === "team_lead" || role === "senior_recruiter";

// --- Manager + team recruiter accounts (mock login ignores passwords) ---
mockUsers["manager@example.com"] = {
  id: MANAGER_ID, email: "manager@example.com", first_name: "Vikram", last_name: "Singh",
  role: "manager", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
};
mockUsers["aarav@example.com"] = {
  id: REC2_ID, email: "aarav@example.com", first_name: "Aarav", last_name: "Sharma",
  role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
};
mockUsers["neha@example.com"] = {
  id: REC3_ID, email: "neha@example.com", first_name: "Neha", last_name: "Kapoor",
  role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
};
mockUsers["farhan@example.com"] = {
  id: REC4_ID, email: "farhan@example.com", first_name: "Farhan", last_name: "Qureshi",
  role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
};
// v136 — the EMPLOYEE demo account ("kaise karu mai employee me login mujhe
// bhi toh pta chale"): the 5th quick-role on the login page. Plain staff —
// the employee permission matrix (every switch ON) governs their nav; no
// targets, no team, no tiles — the Team page lists them under Employees.
mockUsers["employee@example.com"] = {
  id: "user-employee", email: "employee@example.com", first_name: "Kiran", last_name: "Patil",
  role: "employee", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
};
// v139 — the SECONDARY ADMIN demo account: the 6th quick-role on the login
// page ("manle agr secondary admin bnaya toh usko bhi employee me login krwa
// bs"). Stored as a recruiter wearing the secondary-admin badge (the same
// store shape userSetSecondaryAdmin produces) — at login the shell routes
// them to the ADMIN row + the admin overview, permission-gated: default row
// [Dashboard(admin) · Jobs · Pipeline · Clients · Team · Reports · Deal
// Sheets], Billing + Settings optional until granted. No targets, no team.
mockUsers["secondary@example.com"] = {
  id: "user-secondary", email: "secondary@example.com", first_name: "Anita", last_name: "Desai",
  role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
};
secondaryAdminIds.add("user-secondary");

/** Display name for a user id — team views + notifications. v69 — a deactivated
 *  or removed recruiter's name reads "Ex Employee" EVERYWHERE it renders. */
function userNameOf(userId: string): string {
  if (exEmployeeIds.has(userId)) return "Ex Employee";
  const u = Object.values(mockUsers).find((x) => x.id === userId);
  return u ? `${u.first_name} ${u.last_name}` : "Team";
}

/** v51 — team scope for the stage lists (funnel / submitted / onboarding / placement):
 *  team=1 → the WHOLE team's candidates; recruiter_id=<team member> → just that
 *  recruiter's. null → the logged-in demo recruiter (default recruiter behavior). */
function teamScopeIdsOf(params: { team?: string | number; recruiter_id?: string }): string[] | null {
  if (params.team === "1" || (params.team as unknown) === 1) return TEAM_RECRUITER_IDS;
  if (params.recruiter_id && TEAM_RECRUITER_IDS.includes(params.recruiter_id)) return [params.recruiter_id];
  return null;
}

/** v120 — LOCAL calendar-day key (yyyy-MM-dd in the BROWSER's timezone — the
 *  mock API runs client-side, so this is the same clock the UI formats with).
 *  Powers the admin Pipeline's Today / Yesterday quick filter (ADDITIVE: only
 *  the admin Pipeline sends `day`; the recruiter / manager pages never do). */
function localDayKey(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** v120 — the day key the `day` filter targets, as an ISO-UTC date string —
 *  the SAME shape the seeds / accept-offer write into start_date, so the
 *  Placements day filter compares like with like. */
function utcDayTarget(day: "today" | "yesterday"): string {
  return (day === "today" ? new Date() : new Date(Date.now() - 86400000)).toISOString().slice(0, 10);
}

/** v120 — when did the OFFER land? Module-level so the Submitted list's day
 *  filter and the admin pipeline payload share ONE rule: the LAST
 *  "Stage moved: … → Offer" timeline note (updateStage writes it at runtime),
 *  falling back to last_activity_at / created_at (honest proxy — a real
 *  backend should track stage_entered_at). */
function submissionOfferEnteredAt(s: Submission): string | null {
  const moves = ((s.activity_notes as any[]) || [])
    .filter((n) => /→\s*Offer\s*$/.test(String(n?.note || "")))
    .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  const last = moves[moves.length - 1];
  return last?.created_at || s.last_activity_at || s.created_at || null;
}

// --- Job assignment seed: recruiters see assigned jobs PINNED at the top ---
function assignJobSeed(jobId: string, recruiterIds: string[]) {
  const j = mockJobs.find((x) => x.id === jobId) as any;
  if (j) {
    j.assigned_to = recruiterIds;
    // Seeds count as "assigned today" on the manager's Assigned Clients cards
    j.updated_at = new Date().toISOString();
  }
}
assignJobSeed("job-2", [RECRUITER_ID]);            // Riya logs in → pinned job on top
assignJobSeed("job-9", [RECRUITER_ID, REC2_ID]);   // shared order
assignJobSeed("job-5", [REC3_ID]);
assignJobSeed("job-7", [REC2_ID, REC3_ID]);

// --- Team candidate + submission seeds ---
type TeamStage = "funnel" | "submitted" | "onboarding" | "placement" | "pool";
interface TeamSeed {
  fn: string; ln: string; prof: string; sp: string; yrs: number;
  loc: string; state: string; src: string; lf: string;
  stage: TeamStage;
  jobId?: string;            // for submitted / onboarding / placement
  subStage?: string;         // NEW | APPROVED | FEEDBACK | INTERVIEW | OFFER | REJECTED
  onboardingStage?: string;  // started_onboarding | bg_drug | not_responding | ready_to_start
  compliance?: number;
  placementStage?: string;   // first_day | rebook | end_soon | extension
  startInDays?: number;      // onboarding: days until start
  startedAgo?: number;       // placement: days since start
  endsInDays?: number;       // placement: days until end
  funnelDays?: number;       // days since they entered the funnel
  note?: string;             // last contact note
  // v120 — an optional FRESH submission-level last activity (hours ago) + the
  // timeline note that carries it. The admin Pipeline's Today / Yesterday
  // quick filter demos need onboarding rows whose pipeline activity lands
  // today / yesterday — without touching the manager's task feed (that reads
  // the candidate's OWN note clock, which stays on its fresh cadence).
  lastActivityHrsAgo?: number;
  activityNote?: string;
  // v120 — submit the submission a few HOURS ago (today), bypassing the
  // ago()-in-days floor — powers the "submitted today" pipeline demo.
  submittedHrsAgo?: number;
}

const AARAV_SEEDS: TeamSeed[] = [
  { fn: "Marcus", ln: "Reed", prof: "RN", sp: "ICU", yrs: 6, loc: "Phoenix", state: "AZ", src: "LinkedIn", lf: "Travel", stage: "funnel", funnelDays: 6, note: "Intro call — interested in ICU travel, docs pending." },
  { fn: "Tara", ln: "Singh", prof: "Allied", sp: "Physical Therapist", yrs: 4, loc: "Denver", state: "CO", src: "Referral", lf: "Permanent", stage: "funnel", funnelDays: 9, note: "Wants CO only — sent two permanent options." },
  { fn: "Jamal", ln: "Wright", prof: "LPN/LVN", sp: "LTC", yrs: 7, loc: "Memphis", state: "TN", src: "Indeed", lf: "Travel", stage: "funnel", funnelDays: 3, note: "No answer after first call — will retry tomorrow." },
  { fn: "Elena", ln: "Flores", prof: "RN", sp: "ER", yrs: 9, loc: "San Antonio", state: "TX", src: "Job Board", lf: "Travel", stage: "funnel", funnelDays: 12, note: "RTR sent — waiting for signature." },
  { fn: "Dana", ln: "Brooks", prof: "Allied", sp: "Rad Tech", yrs: 5, loc: "Tucson", state: "AZ", src: "Direct", lf: "Per Diem", stage: "funnel", funnelDays: 1, note: "New lead from referral — first call scheduled." },
  { fn: "Chris", ln: "Yuan", prof: "RN", sp: "Telemetry", yrs: 3, loc: "Sacramento", state: "CA", src: "LinkedIn", lf: "Travel", stage: "funnel", funnelDays: 15, note: "Pay gap — asking $5 above bill rate." },
  { fn: "Omar", ln: "Ali", prof: "RN", sp: "MedSurg", yrs: 5, loc: "Houston", state: "TX", src: "Referral", lf: "Travel", stage: "submitted", jobId: "job-3", subStage: "INTERVIEW", funnelDays: 14, submittedHrsAgo: 528, note: "Client interview done — feedback expected this week." },
  { fn: "Lily", ln: "Chen", prof: "Allied", sp: "SLP", yrs: 6, loc: "Portland", state: "OR", src: "Indeed", lf: "Travel", stage: "submitted", jobId: "job-6", subStage: "APPROVED", funnelDays: 8, submittedHrsAgo: 540, note: "Externally submitted — waiting on the client." },
  { fn: "Ryan", ln: "Park", prof: "RN", sp: "PCU", yrs: 4, loc: "Chicago", state: "IL", src: "Job Board", lf: "Travel", stage: "submitted", jobId: "job-7", subStage: "OFFER", funnelDays: 18, submittedHrsAgo: 532, note: "Offer out — rate confirmed, BG in progress." },
  { fn: "Grace", ln: "Kim", prof: "Allied", sp: "Surgical Tech", yrs: 8, loc: "Seattle", state: "WA", src: "Direct", lf: "Travel", stage: "submitted", jobId: "job-2", subStage: "NEW", funnelDays: 2, submittedHrsAgo: 3, note: "Internally submitted — submittal review pending." },
  { fn: "Peter", ln: "Novak", prof: "RN", sp: "OR", yrs: 10, loc: "Boston", state: "MA", src: "LinkedIn", lf: "Travel", stage: "submitted", jobId: "job-4", subStage: "REJECTED", funnelDays: 20, submittedHrsAgo: 536, note: "Client passed — redirecting to other OR orders." },
  { fn: "Hina", ln: "Patel", prof: "RN", sp: "NICU", yrs: 11, loc: "Atlanta", state: "GA", src: "Referral", lf: "Travel", stage: "onboarding", jobId: "job-9", onboardingStage: "started_onboarding", compliance: 55, startInDays: 9, submittedHrsAgo: 544, note: "Onboarding pack sent — half the docs collected.", lastActivityHrsAgo: 4, activityNote: "Onboarding pack re-sent — candidate confirmed receipt." },
  { fn: "Samir", ln: "Gupta", prof: "LPN/LVN", sp: "Home Health", yrs: 6, loc: "Miami", state: "FL", src: "Job Board", lf: "Permanent", stage: "onboarding", jobId: "job-8", onboardingStage: "ready_to_start", compliance: 92, startInDays: 4, submittedHrsAgo: 548, note: "All clearances done — ready for Monday start.", lastActivityHrsAgo: 30, activityNote: "Start-date logistics confirmed with the facility." },
  { fn: "Nina", ln: "Alvarez", prof: "RN", sp: "ICU", yrs: 8, loc: "Dallas", state: "TX", src: "LinkedIn", lf: "Travel", stage: "placement", jobId: "job-10", placementStage: "first_day", startedAgo: 1, endsInDays: 88, submittedHrsAgo: 528, note: "Week-1 check-in scheduled — settling in well." },
  { fn: "Leo", ln: "Martins", prof: "Allied", sp: "Physical Therapist", yrs: 7, loc: "Nashville", state: "TN", src: "TNS", lf: "Travel", stage: "placement", jobId: "job-12", placementStage: "end_soon", startedAgo: 70, endsInDays: 12, submittedHrsAgo: 536, note: "Assignment ends soon — extension not confirmed yet." },
  { fn: "Zoe", ln: "Adams", prof: "RN", sp: "ER", yrs: 5, loc: "Phoenix", state: "AZ", src: "Indeed", lf: "Travel", stage: "pool" },
];

const NEHA_SEEDS: TeamSeed[] = [
  { fn: "Aiden", ln: "Clark", prof: "RN", sp: "ER", yrs: 6, loc: "Charlotte", state: "NC", src: "LinkedIn", lf: "Travel", stage: "funnel", funnelDays: 4, note: "Interested — availability from next month." },
  { fn: "Maya", ln: "Rao", prof: "Allied", sp: "Occupational Therapist", yrs: 3, loc: "Columbus", state: "OH", src: "Referral", lf: "Permanent", stage: "funnel", funnelDays: 7, note: "Sent OT permanent options — reviewing pay." },
  { fn: "Noah", ln: "Diaz", prof: "RN", sp: "MedSurg", yrs: 4, loc: "El Paso", state: "TX", src: "Job Board", lf: "Travel", stage: "funnel", funnelDays: 2, note: "First call done — sending job list today." },
  { fn: "Ira", ln: "Joshi", prof: "LPN/LVN", sp: "Wound Care", yrs: 8, loc: "Atlanta", state: "GA", src: "Direct", lf: "Per Diem", stage: "funnel", funnelDays: 10, note: "No response in 3 days — try text next." },
  { fn: "Kyle", ln: "Brooks", prof: "Allied", sp: "CT Tech", yrs: 5, loc: "Kansas City", state: "MO", src: "Indeed", lf: "Travel", stage: "funnel", funnelDays: 13, note: "License expiring in 2 months — flagged for renewal." },
  { fn: "Sara", ln: "Ali", prof: "RN", sp: "L&D", yrs: 7, loc: "Detroit", state: "MI", src: "LinkedIn", lf: "Travel", stage: "funnel", funnelDays: 6, note: "Warm lead — wants night shifts only." },
  { fn: "Ben", ln: "Carter", prof: "RN", sp: "Telemetry", yrs: 5, loc: "Denver", state: "CO", src: "Referral", lf: "Travel", stage: "submitted", jobId: "job-11", subStage: "FEEDBACK", funnelDays: 11, note: "Client feedback positive — pushing for interview." },
  { fn: "Divya", ln: "Nair", prof: "Allied", sp: "Respiratory Therapist", yrs: 6, loc: "Birmingham", state: "AL", src: "Job Board", lf: "Travel", stage: "submitted", jobId: "job-13", subStage: "INTERVIEW", funnelDays: 9, note: "Interview Thursday — prep call done." },
  { fn: "Ethan", ln: "Cole", prof: "RN", sp: "OR", yrs: 9, loc: "Nashville", state: "TN", src: "Direct", lf: "Travel", stage: "submitted", jobId: "job-14", subStage: "NEW", funnelDays: 3, note: "Internally submitted — review pending." },
  { fn: "Farah", ln: "Khan", prof: "RN", sp: "L&D", yrs: 8, loc: "New Orleans", state: "LA", src: "LinkedIn", lf: "Travel", stage: "onboarding", jobId: "job-15", onboardingStage: "not_responding", compliance: 35, startInDays: 6, note: "Not responding since Monday — chase every channel." },
  { fn: "Gabe", ln: "Wilson", prof: "Allied", sp: "PTA", yrs: 4, loc: "Orlando", state: "FL", src: "Indeed", lf: "Travel", stage: "onboarding", jobId: "job-5", onboardingStage: "bg_drug", compliance: 20, startInDays: 11, note: "BG + drug screen scheduled Friday." },
  { fn: "Hema", ln: "Shah", prof: "RN", sp: "ICU", yrs: 10, loc: "Tampa", state: "FL", src: "Referral", lf: "Travel", stage: "placement", jobId: "job-16", placementStage: "rebook", startedAgo: 40, endsInDays: 51, submittedHrsAgo: 530, note: "Mid-assignment — unit happy, watching extensions." },
  { fn: "Omar", ln: "Farooq", prof: "LPN/LVN", sp: "LTC", yrs: 9, loc: "Phoenix", state: "AZ", src: "TNS", lf: "Travel", stage: "placement", jobId: "job-17", placementStage: "extension", startedAgo: 25, endsInDays: 66, note: "Extension approved — updated deal sheet saved." },
  // v120 — a FIRST-DAY-TODAY placement: the admin Pipeline's default Today view
  // (Placements card) and the manager's Placement page both demo a consultant
  // who literally started this morning, on the same Dallas ICU order as Nina.
  { fn: "Rosa", ln: "Delgado", prof: "RN", sp: "ICU", yrs: 5, loc: "Dallas", state: "TX", src: "Referral", lf: "Travel", stage: "placement", jobId: "job-10", placementStage: "first_day", startedAgo: 0, endsInDays: 91, note: "Day-one orientation done — badge + unit tour complete." },
  { fn: "Ivy", ln: "Watson", prof: "Allied", sp: "Ultrasound Tech", yrs: 6, loc: "Austin", state: "TX", src: "Indeed", lf: "Travel", stage: "pool" },
];

let _teamSeedN = 0;

function seedTeamCandidate(ownerId: string | null, s: TeamSeed) {
  const inFunnel = s.stage !== "pool";
  const cid = `tcand-${++_teamSeedN}`;
  const createdAt = ago((s.funnelDays ?? 21) + 4);
  // v56 — SUBMITTED / ONBOARDING / PLACEMENT candidates get their last note dated
  // TODAY (staggered across the day) — the manager's note-driven task panel must
  // show same-day notes, never 2-day-old ones. FUNNEL keeps the funnelDays
  // cadence (the inactivity buckets + cleanup rules depend on those dates).
  const noteIsFresh = !!s.note && s.stage !== "funnel";
  const lastNote = s.note
    ? (noteIsFresh ? agoHrs(1 + (_teamSeedN % 8)) : ago(Math.max(0, (s.funnelDays ?? 4) - 1)))
    : null;
  const cand: any = {
    id: cid,
    first_name: s.fn, last_name: s.ln,
    email: `${s.fn.toLowerCase()}.${s.ln.toLowerCase().replace(/\s+/g, "")}@example.com`,
    phone: `+1-555-01${String(20 + _teamSeedN).padStart(2, "0")}`,
    profession: s.prof, specialty: s.sp,
    looking_for: s.lf, secondary_specialty: null,
    years_experience: s.yrs,
    location: s.loc, address: null, state: s.state, zipcode: null,
    country: "US", city: null,
    employment_status: null, certificates: [], referral_name: null,
    available_in: "immediately", availability: "morning",
    preferred_communication: "call", requested_time_off: null,
    status: inFunnel ? "assigned" : "available",
    source: s.src, job_types: "travel,permanent",
    notes: s.note || null, skills: [s.sp, "BLS"],
    has_resume: true, has_ssn: false, ssn_last_four: null, ssn_full: false, ssn_full_value: null,
    has_dl: false, dl_expiry: null, has_covid: true, has_certificate: false, cert_expiry: null,
    has_license: true, license_expiry: null, has_references: false, has_skill_checklist: false,
    ai_highlights: null, highlights_data: null, experience_data: null, references_data: null, education_data: null,
    assigned_recruiter_id: ownerId,
    funnel_added_at: inFunnel ? ago(s.funnelDays ?? 10) : null,
    last_contacted_at: lastNote, last_contact_method: s.note ? "call" : null,
    last_responded_at: lastNote,
    profile_completion: 55 + ((_teamSeedN * 7) % 35),
    profile_updated_at: lastNote,
    created_by: userNameOf(ownerId || MANAGER_ID),
    created_at: createdAt, updated_at: lastNote || createdAt,
    contact_logs: s.note ? [{ id: uid(), method: "call", outcome: "connected", note: s.note, user_name: userNameOf(ownerId || MANAGER_ID), created_at: lastNote, important: false }] : [],
    files: [], submissions: [],
    visibility: "everyone",
  };
  mockCandidates.push(cand);
  return cand;
}

function seedTeamSubmission(ownerId: string, cand: any, s: TeamSeed) {
  const j = mockJobs.find((x) => x.id === s.jobId) as Job | undefined;
  if (!j) return;
  // v120 — submittedHrsAgo puts the SUBMISSION itself hours ago (today) —
  // the "submitted today" demo for the admin Pipeline's default Today view.
  const createdAt = s.submittedHrsAgo != null ? agoHrs(s.submittedHrsAgo) : ago(Math.max(1, (s.funnelDays ?? 8) - 2));
  const ownerName = userNameOf(ownerId);
  // v120 — an optional FRESH pipeline activity (hours ago) + its timeline note,
  // so the admin Pipeline's Today / Yesterday filter has real onboarding rows
  // to show without touching the candidate-level note clock.
  const lastActivity = s.lastActivityHrsAgo != null ? agoHrs(s.lastActivityHrsAgo) : createdAt;
  const sub: any = {
    id: uid(), candidate_id: cand.id, job_id: j.id,
    stage: s.stage === "placement" || s.stage === "onboarding" ? "PLACED" : (s.subStage || "NEW"),
    status: "active",
    notes: null,
    internal_job_id: j.internal_job_id ?? null,
    activity_notes: [
      { id: uid(), note: "Submitted candidate to job — profile shared for submittal review.", user_name: ownerName, user_role: "recruiter", created_at: createdAt },
      ...(s.activityNote
        ? [{ id: uid(), note: s.activityNote, user_name: ownerName, user_role: "recruiter", created_at: lastActivity }]
        : []),
    ],
    deal_sheet: buildDealSnapshot(j),
    deal_sheet_saved_by: ownerName,
    deal_sheet_saved_at: createdAt,
    deal_sheet_changes: [],
    last_activity_at: lastActivity, created_at: createdAt, updated_at: lastActivity,
    candidate_name: `${cand.first_name} ${cand.last_name}`,
    candidate_specialty: cand.specialty, candidate_location: cand.location,
    job_title: j.title, client: j.client || j.facility || null, job_location: j.location,
    start_date: j.start_date || null,
    end_date: j.end_date || null,
  };
  if (s.stage === "onboarding") {
    const start = new Date(Date.now() + (s.startInDays ?? 7) * DAY_MS).toISOString().split("T")[0];
    sub.start_date = start;
    sub.onboarding_stage = s.onboardingStage || "started_onboarding";
    sub.compliance_pct = s.compliance ?? 40;
    sub.fdi_status = "waiting";
  }
  if (s.stage === "placement") {
    const start = new Date(Date.now() - (s.startedAgo ?? 20) * DAY_MS);
    const end = new Date(Date.now() + (s.endsInDays ?? 70) * DAY_MS);
    sub.start_date = start.toISOString().split("T")[0];
    sub.end_date = end.toISOString().split("T")[0];
    sub.placement_stage = s.placementStage || "rebook";
  }
  mockSubmissions.push(sub);
}

seedTeamCandidates(AARAV_SEEDS, REC2_ID);
seedTeamCandidates(NEHA_SEEDS, REC3_ID);
// v160 — Farhan's single, STALE submission (26 days old on HWL): his last
// submission is 3+ weeks back, so the admin's recruiter-quiet rule fires.
const FARHAN_SEEDS: TeamSeed[] = [
  { fn: "Zoya", ln: "Sheikh", prof: "RN", sp: "ICU", yrs: 4, loc: "Columbus", state: "OH", src: "Job Board", lf: "Travel", stage: "submitted", jobId: "job-16", subStage: "NEW", funnelDays: 30, submittedHrsAgo: 624, note: "Submitted three weeks ago — no client movement yet." },
];
seedTeamCandidates(FARHAN_SEEDS, REC4_ID);

// v77 — the manager already sent a "Request changes" on Grace Kim's submittal
// packet (NEW stage, review pending): her submission is flagged change_requested
// with the labelled timeline note, so the RECRUITER's Submitted page shows the
// Update Packet button on her row at seed time and the manager's Submissions
// page shows the "packet update pending" info.
{
  const grace = mockCandidates.find(c => c.first_name === "Grace" && c.last_name === "Kim");
  const graceSub = grace ? mockSubmissions.find(s => s.candidate_id === grace.id && s.status === "active") : null;
  if (graceSub) {
    (graceSub as any).change_requested = true;
    graceSub.activity_notes = graceSub.activity_notes || [];
    graceSub.activity_notes.push({
      id: uid(),
      note: "Coversheet is for the wrong client program — please rebuild the packet with the Aya coversheet and resubmit.",
      user_name: userNameOf(MANAGER_ID), user_role: "manager",
      created_at: agoHrs(3),
      note_type: "change_request",
    });
    graceSub.last_activity_at = agoHrs(3);
  }
}

// v117 — PIPELINE MOMENTUM CARDS demo split: the Pipeline page's "Offers
// < 24 hrs" / "Offers > 24 hrs" cards must both show real data at seed time.
// Ryan Park's offer landed THIS MORNING (interview done last week → offer
// extended today) — the exact timeline note the runtime updateStage() writes,
// dated agoHrs(5), so offer_entered_at resolves FRESH. Sneha Patel's offer
// (sub-4, last note 120 hrs ago) stays in the > 24 hrs bucket.
{
  const ryan = mockCandidates.find((c) => c.first_name === "Ryan" && c.last_name === "Park");
  const ryanSub = ryan
    ? mockSubmissions.find((s) => s.candidate_id === ryan.id && s.status === "active" && s.stage === "OFFER")
    : null;
  if (ryanSub) {
    const at = agoHrs(5);
    (ryanSub.activity_notes = ryanSub.activity_notes || []).push({
      id: uid(),
      note: "Stage moved: Interview → Offer",
      user_name: userNameOf(MANAGER_ID),
      user_role: "manager",
      created_at: at,
    });
    ryanSub.last_activity_at = at;
    ryanSub.updated_at = at;
  }
}

// v77 — ONE of RIYA's funnel candidates is submitted (NEW) and already carries
// the manager's "Request changes": the recruiter's own Submitted page (scope =
// RECRUITER_ID) then shows the UPDATE PACKET button on that row at seed time —
// the recruiter-side half of the user's "manager request changes → recruiter
// update packet" cycle. Riya's seeded candidates all carry active submissions
// already, so a POOL candidate is funnelled under her first (the real flow:
// recruiter funnels → submits → manager requests changes).
{
  const riyasCand = mockCandidates.find(c =>
    c.id.startsWith("cand-") && c.status === "available" && !c.assigned_recruiter_id)
    || mockCandidates.find(c => c.status === "available" && !c.assigned_recruiter_id);
  const ayaJob = mockJobs.find(j => j.client === "Aya") || mockJobs.find(j => !!j.client) || mockJobs[0];
  if (riyasCand && ayaJob) {
    // Funnel the pool candidate under Riya (like assignCandidate does)
    const nowIso = new Date().toISOString();
    riyasCand.assigned_recruiter_id = RECRUITER_ID;
    riyasCand.status = "assigned";
    (riyasCand as any).funnel_added_at = ago(3);
    riyasCand.updated_at = nowIso;
    const sub = mkSubmission(`sub-rc-${riyasCand.id}`, riyasCand.id, ayaJob.id, "NEW", 2, [
      { who: RIYA, note: "Submitted candidate to job — packet sent for submittal review.", afterHours: 2 },
      { who: { name: "Vikram Singh", role: "manager" }, note: "Skills checklist is missing from the packet — rebuild it with the Aya coversheet and resubmit.", afterHours: 30, type: "change_request" },
    ]);
    (sub as any).change_requested = true;
    mockSubmissions.unshift(sub);
  }
}

function seedTeamCandidates(seeds: TeamSeed[], ownerId: string) {
  seeds.forEach((s) => {
    const owner = s.stage === "pool" ? null : ownerId;
    const cand = seedTeamCandidate(owner, s);
    if (s.stage === "submitted" || s.stage === "onboarding" || s.stage === "placement") {
      seedTeamSubmission(ownerId, cand, s);
    }
  });
}

// --- Bucket helper: which manager-funnel column does a submission live in ---
type ManagerBucket = "submitted" | "onboarding" | "placement";
function submissionBucket(s: Submission): ManagerBucket | null {
  if (s.status !== "active") return null;
  if (s.stage === "PLACED") {
    return s.start_date && new Date(s.start_date).getTime() > Date.now() ? "onboarding" : "placement";
  }
  if (["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage)) return "submitted";
  return null;
}

/** Candidate's manager-view stage — "funnel" when they're in a recruiter's
 *  pipeline without an active submission, else the submission's bucket. */
function candidateManagerStage(c: any): "funnel" | ManagerBucket | "pool" {
  if (c.status !== "assigned" || !c.assigned_recruiter_id) return "pool";
  const active = mockSubmissions.find(
    (s) => s.candidate_id === c.id && s.status === "active" && s.stage !== "REJECTED"
  );
  if (!active) return "funnel";
  return submissionBucket(active) || "funnel";
}

function recruiterSummary(recId: string) {
  const u = Object.values(mockUsers).find((x) => x.id === recId);
  const cands = mockCandidates.filter((c) => c.assigned_recruiter_id === recId && c.status === "assigned");
  const buckets = { submitted: 0, onboarding: 0, placement: 0 };
  let funnel = 0;
  cands.forEach((c) => {
    const st = candidateManagerStage(c);
    if (st === "funnel") funnel++;
    else if (st !== "pool") buckets[st as ManagerBucket]++;
  });
  // Weekly GM across this recruiter's running placements
  let gmHr = 0;
  let weeklyGm = 0;
  mockSubmissions.filter((s) => s.status === "active" && s.stage === "PLACED").forEach((s) => {
    const c = mockCandidates.find((x) => x.id === s.candidate_id);
    if (c && c.assigned_recruiter_id === recId && s.deal_sheet) {
      const hours = s.deal_sheet.guaranteed_hours || 36;
      gmHr += s.deal_sheet.gross_profit / hours;
      weeklyGm += s.deal_sheet.gross_profit;
    }
  });
  return {
    id: recId,
    name: exEmployeeIds.has(recId) ? "Ex Employee" : (u ? `${u.first_name} ${u.last_name}` : "Recruiter"),
    email: u?.email || "",
    initials: exEmployeeIds.has(recId) ? "EE" : (u ? `${u.first_name[0] || ""}${u.last_name[0] || ""}`.toUpperCase() : "R"),
    funnel,
    submitted: buckets.submitted,
    onboarding: buckets.onboarding,
    placement: buckets.placement,
    total_pipeline: funnel + buckets.submitted + buckets.onboarding + buckets.placement,
    gm_hr: Math.round(gmHr * 100) / 100,
    weekly_gm: Math.round(weeklyGm),
    // v69 — My Team: ex-employee status + the row's weekly targets
    status: removedRecruiterIds.has(recId) ? "removed" : exEmployeeIds.has(recId) ? "deactivated" : "active",
    targets: recruiterTargetsOf(recId),
  };
}

function bucketCategories(recruiterId?: string) {
  const inScope = (s: Submission) => {
    if (!recruiterId) return true;
    const c = mockCandidates.find((x) => x.id === s.candidate_id);
    return !!c && c.assigned_recruiter_id === recruiterId;
  };
  const active = mockSubmissions.filter((s) => s.status === "active" && inScope(s));
  const submitted = active.filter((s) => ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage));
  const placed = active.filter((s) => s.stage === "PLACED");
  const onboarding = placed.filter((s) => s.start_date && new Date(s.start_date).getTime() > Date.now());
  const placement = placed.filter((s) => !s.start_date || new Date(s.start_date).getTime() <= Date.now());
  return {
    submitted_categories: {
      internally_submitted: submitted.filter((s) => ["NEW", "REVIEW"].includes(s.stage)).length,
      externally_submitted: submitted.filter((s) => s.stage === "APPROVED").length,
      client_feedback: submitted.filter((s) => s.stage === "FEEDBACK").length,
      interview: submitted.filter((s) => s.stage === "INTERVIEW").length,
      offer: submitted.filter((s) => s.stage === "OFFER").length,
      rejected: active.filter((s) => s.stage === "REJECTED").length,
    },
    onboarding_categories: {
      started_onboarding: onboarding.filter((s) => (s.onboarding_stage || "started_onboarding") === "started_onboarding").length,
      bg_drug: onboarding.filter((s) => s.onboarding_stage === "bg_drug").length,
      license_verification: onboarding.filter((s) => s.onboarding_stage === "license_verification").length,
      not_responding: onboarding.filter((s) => s.onboarding_stage === "not_responding").length,
      start_delayed: onboarding.filter((s) => s.onboarding_stage === "start_delayed").length,
      ready_to_start: onboarding.filter((s) => s.onboarding_stage === "ready_to_start").length,
    },
    placement_categories: {
      first_day: placement.filter((s) => (s.placement_stage || "rebook") === "first_day").length,
      extension: placement.filter((s) => s.placement_stage === "extension").length,
      terminated: placement.filter((s) => s.placement_stage === "terminated").length,
      end_soon: placement.filter((s) => (s.placement_stage || "") === "end_soon").length,
      completed: placement.filter((s) => s.placement_stage === "completed").length,
      rebook: placement.filter((s) => !["first_day", "extension", "terminated", "end_soon", "completed"].includes(s.placement_stage || "")).length,
    },
  };
}

// ==================== MANAGER API (same contract style as the rest) ====================

/** v49 — Team funnel candidates in scope → the 6 funnel sub-categories (same
 *  shape as the recruiter dashboard's Funnel card: new leads / potential /
 *  submitted / inactive / not responded / exiting soon). */
function teamFunnelCategories(scopeIds: string[]) {
  const funnelCands = mockCandidates
    .filter(c => c.status === "assigned" && c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id))
    .filter(c => candidateManagerStage(c) === "funnel");
  return {
    new_leads: funnelCands.filter(c => isFunnelNewLead(c)).length,
    potential: funnelCands.filter(c => isFunnelPotential(c)).length,
    funnel_submitted: funnelCands.filter(c => isFunnelSubmitted(c)).length,
    inactive: funnelCands.filter(c => isFunnelInactive(c)).length,
    no_response: funnelCands.filter(c => isFunnelNoResponse(c)).length,
    exiting: funnelCands.filter(c => isFunnelExitingSoon(c)).length,
  };
}

/** v54 — ASSIGNED CLIENTS: the MANAGER'S OWN clients only (seeded via
 *  job.assigned_manager_id) — per client: jobs, jobs assigned today, the team's
 *  subs / onboarding / placement on that client, the blended GM in DOLLARS PER
 *  HOUR (gross profit / guaranteed hours across running deals) and the weekly
 *  GM. All money USD — the client GM badge shows $/hr, never a %. */
function managerClientStats(scopeIds: string[]) {
  const inScope = (candId: string) => {
    const c = mockCandidates.find(x => x.id === candId);
    return !!c && c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id);
  };
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const byClient = new Map<string, {
    client: string; jobs_count: number; jobs_assigned_today: number;
    subs: number; onboarding: number; placement: number;
    gm_profit: number; gm_hours: number; weekly_gm: number;
  }>();
  const touch = (name: string) => {
    if (!byClient.has(name)) byClient.set(name, { client: name, jobs_count: 0, jobs_assigned_today: 0, subs: 0, onboarding: 0, placement: 0, gm_profit: 0, gm_hours: 0, weekly_gm: 0 });
    return byClient.get(name)!;
  };
  // v54 — ONLY the manager's own clients (not the whole org book of business)
  mockJobs.forEach((j) => {
    if ((j as any).assigned_manager_id !== MANAGER_ID) return;
    const name = (j.client || j.facility || "").trim();
    if (!name) return;
    const row = touch(name);
    row.jobs_count += 1;
    const assigned = (j as any).assigned_to || [];
    const updatedAt = j.updated_at ? new Date(j.updated_at).getTime() : 0;
    if (assigned.length > 0 && updatedAt >= todayStart.getTime()) row.jobs_assigned_today += 1;
  });
  // Team activity per client from active submissions — never creates NEW client
  // cards, it only fills the manager's own clients
  mockSubmissions.forEach((s) => {
    if (s.status !== "active") return;
    if (!inScope(s.candidate_id)) return;
    const j = mockJobs.find(x => x.id === s.job_id) as any;
    const name = ((j?.client) || s.client || "").trim();
    if (!name) return;
    const row = byClient.get(name);
    if (!row) return; // not one of the manager's clients
    const bucket = submissionBucket(s);
    if (bucket === "submitted") row.subs += 1;
    else if (bucket === "onboarding") row.onboarding += 1;
    else if (bucket === "placement") row.placement += 1;
    if (s.deal_sheet) {
      row.gm_profit += s.deal_sheet.gross_profit || 0;
      row.gm_hours += s.deal_sheet.guaranteed_hours || 0;
      if (bucket === "placement") row.weekly_gm += s.deal_sheet.gross_profit || 0;
    }
  });
  return [...byClient.values()]
    .map((r) => ({
      client: r.client,
      jobs_count: r.jobs_count,
      jobs_assigned_today: r.jobs_assigned_today,
      subs: r.subs,
      onboarding: r.onboarding,
      placement: r.placement,
      // v54 — GM in DOLLARS PER HOUR (blended over the client's running deals), not a %
      gm_hr: r.gm_hours > 0 ? Math.round((r.gm_profit / r.gm_hours) * 100) / 100 : null,
      weekly_gm: Math.round(r.weekly_gm),
    }))
    .sort((a, b) => (b.subs + b.onboarding + b.placement) - (a.subs + a.onboarding + a.placement) || b.jobs_count - a.jobs_count);
}

/** v54 — the manager's OWN clients. A manager does not own every client in the
 *  org's book of business — the Assigned Clients board lists only the clients
 *  whose jobs carry assigned_manager_id = MANAGER_ID. Seeded as: every client
 *  where the TEAM currently has pipeline activity (so the board is alive) —
 *  the same clients the manager is actually driving day to day. */
function seedManagerClients() {
  const teamSet = new Set(TEAM_RECRUITER_IDS);
  const activeClients = new Set<string>();
  mockSubmissions.forEach((s) => {
    if (s.status !== "active") return;
    const c = mockCandidates.find((x) => x.id === s.candidate_id);
    if (!c || !c.assigned_recruiter_id || !teamSet.has(c.assigned_recruiter_id)) return;
    const j = mockJobs.find((x) => x.id === s.job_id);
    const name = (j?.client || s.client || "").trim();
    if (name) activeClients.add(name);
  });
  mockJobs.forEach((j) => {
    const name = (j.client || j.facility || "").trim();
    (j as any).assigned_manager_id = name && activeClients.has(name) ? MANAGER_ID : null;
  });
}
seedManagerClients();

/** v54 — TEAM-MORALE AI FALLBACK INSIGHTS (manager only). These live in the
 *  FALLBACK payload (used whenever Groq is not configured or fails — the panel
 *  then shows exactly these). Rules (user's spec):
 *  1. A recruiter with NO actives, NOTHING in onboarding and NO submission in
 *     the last 1 week → tell the manager to BOOST them by name — push for a
 *     submission and give guidance.
 *  2. No submission for 2 WEEKS → tell the manager to ASK what's the problem.
 *  3. The recruiter with the MOST submissions in the team this week (the Friday
 *     leaderboard) → CONGRATULATE them by name — raises morale. */
function managerTeamInsights(recIds: string[]) {
  const DAY_MS = 86400000;
  const now = Date.now();
  const weekAgo = now - 7 * DAY_MS;
  const twoWeeksAgo = now - 14 * DAY_MS;
  const per = recIds.map((rid) => {
    const candIds = new Set(
      mockCandidates.filter((c) => c.assigned_recruiter_id === rid).map((c) => c.id)
    );
    const subs = mockSubmissions.filter((s) => candIds.has(s.candidate_id));
    const lastSubAt = subs.reduce<number>((m, s) => Math.max(m, new Date(s.created_at).getTime()), 0);
    const subsThisWeek = subs.filter((s) => new Date(s.created_at).getTime() >= weekAgo).length;
    const actives = subs.filter((s) => s.status === "active" && s.stage === "PLACED").length;
    const onboarding = subs.filter((s) => s.status === "active" && s.stage !== "PLACED" && submissionBucket(s) === "onboarding").length;
    return { rid, name: userNameOf(rid), lastSubAt, subsThisWeek, actives, onboarding };
  });
  const out: Array<{ id: string; stage: string; priority: number; title: string; why: string; candidate_id: null; candidate_name: string; task_title: null; task_key: null }> = [];
  per.forEach((p) => {
    if (p.lastSubAt > 0 && p.lastSubAt < twoWeeksAgo) {
      out.push({
        id: `mgr-ask-${p.rid}`, stage: "team", priority: 1,
        title: `Ask ${p.name} what's the problem`,
        why: `${p.name} has not submitted a candidate for two weeks. Sit down together, find the real blocker — pipeline quality, job fit or outreach — and clear it this week.`,
        candidate_id: null, candidate_name: p.name, task_title: null, task_key: null,
      });
    } else if (p.lastSubAt < weekAgo && p.actives === 0 && p.onboarding === 0) {
      out.push({
        id: `mgr-boost-${p.rid}`, stage: "team", priority: 1,
        title: `Boost ${p.name} — push for a submission`,
        why: `${p.name} has no actives, nothing in onboarding and no submissions this week. Share the hottest open jobs, review the funnel together and coach the outreach — the goal is a submission this week.`,
        candidate_id: null, candidate_name: p.name, task_title: null, task_key: null,
      });
    }
  });
  const top = per.filter((p) => p.subsThisWeek > 0).sort((a, b) => b.subsThisWeek - a.subsThisWeek)[0];
  if (top) {
    out.push({
      id: "mgr-top-week", stage: "team", priority: 3,
      title: `Congratulate ${top.name} — top submitter this week`,
      why: `${top.name} leads the team with ${top.subsThisWeek} submission${top.subsThisWeek > 1 ? "s" : ""} this week. A public shout-out keeps the momentum going and lifts everyone's morale.`,
      candidate_id: null, candidate_name: top.name, task_title: null, task_key: null,
    });
  }
  return out;
}

// ==================== v55 — MANAGER NOTE-TASKS ====================
// The manager's Task panel is NOTE-driven: every note the team's Submitted /
// Onboarding / Placement candidates received in the last 7 days becomes a task
// card (one per candidate — the LATEST note). Each card carries
// [Add task to recruiter] + [Ignore]: adding creates a REAL task on the OWNING
// recruiter's board (their panel picks it up through candidate ownership) and
// notifies them; clicking the green "Added" state again removes it. Submitted
// cards START "already added" — the recruiter already owns their submission
// follow-ups (the signal engine puts those on the recruiter's own board).
// Funnel-stage notes stay recruiter-only.

/** candidateId → explicit assignment state. Unset = derive from the stage:
 *  submitted ⇒ already with the recruiter, everything else ⇒ not yet assigned. */
const mgrNoteAssigned = new Map<string, boolean>();

/** v160 — the recruiter's REPORTING MANAGER ("uss manager ke liye task bnao
 *  jiski team h ye"): the manager assigned to the jobs the recruiter actually
 *  submitted to (most submissions wins); falls back to the first manager
 *  assigned anywhere, then the first active manager. Powers the admin's
 *  "Add to reporting manager" button and the manager-target insight. */
function managerOfRecruiter(rid: string): string | null {
  const managers = Object.values(mockUsers).filter((u) => u.role === "manager" && u.is_active !== false);
  if (!managers.length) return null;
  // v160 — the manager's OWN team roster wins (team_recruiter_ids on the user)
  const byRoster = managers.find((m) => Array.isArray((m as any).team_recruiter_ids) && (m as any).team_recruiter_ids.includes(rid));
  if (byRoster) return byRoster.id;
  const candIds = new Set(mockCandidates.filter((c) => c.assigned_recruiter_id === rid).map((c) => c.id));
  const jobIds = new Set(mockSubmissions.filter((s) => candIds.has(s.candidate_id)).map((s) => s.job_id));
  const counts = new Map<string, number>();
  mockJobs.forEach((j) => {
    const m = (j as any).assigned_manager_id;
    if (m && jobIds.has(j.id)) counts.set(m, (counts.get(m) || 0) + 1);
  });
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  const byAssign = managers.find((m) => mockJobs.some((j) => (j as any).assigned_manager_id === m.id));
  return (byAssign || managers[0]).id;
}

/** v160 — task_key of the real task the admin's "Add to reporting manager"
 *  creates on the reporting manager's board. */
const managerTaskKey = (candidateId: string) => `managerTask:${candidateId}`;

// v160 — ASSIGNEE TASKS PERSIST across page reloads: the admin assigns on
// THEIR session, the manager logs in on a FRESH page load — the client-side
// module state resets on reload, so assignee-routed tasks must survive in
// localStorage (same store pattern as comms templates / funnel limits).
const ASSIGNEE_TASKS_KEY = "ats_assignee_tasks_v1";
function loadPersistedAssigneeTasks() {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(ASSIGNEE_TASKS_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw) as any[];
    for (const t of arr) {
      if (!t?.task_key || mockTasks.some((x) => x.task_key === t.task_key)) continue;
      mockTasks.push(t as any);
    }
  } catch { /* corrupted store — ignore */ }
}
function persistAssigneeTasks() {
  if (typeof window === "undefined") return;
  try {
    const arr = mockTasks.filter((t: any) => (t as any).assignee_id);
    window.localStorage.setItem(ASSIGNEE_TASKS_KEY, JSON.stringify(arr));
  } catch { /* quota — ignore */ }
}
loadPersistedAssigneeTasks();

function ensureManagerAssignedTask(c: any, managerId: string) {
  const key = managerTaskKey(c.id);
  if (mockTasks.some((t) => t.task_key === key)) return;
  mockTasks.push({
    id: `mtask-${++_taskN}`,
    candidate_id: c.id,
    candidate_name: `${c.first_name} ${c.last_name}`,
    title: `Follow up — ${c.first_name} ${c.last_name}`,
    note: `Escalated by the admin — review ${c.first_name}'s progress with ${userNameOf(c.assigned_recruiter_id)}.`,
    task_key: key,
    stage: candidatePipelineStage(c, mockSubmissions.filter((s) => s.candidate_id === c.id)),
    created_at: new Date().toISOString(),
    from_admin: true,
    created_by: _currentUserId || "admin",
    assignee_id: managerId,
    assignee_name: userNameOf(managerId),
  } as any);
  persistAssigneeTasks();
  pushNotification({
    type: "task_assign" as NotifType,
    title: `The admin assigned you a task`,
    description: `${c.first_name} ${c.last_name} — follow up on ${userNameOf(c.assigned_recruiter_id)}'s candidate and keep the timeline moving.`,
    candidate_id: c.id,
    target_user_id: managerId,
    actor_id: _currentUserId || undefined,
  } as any);
}

/** v160 — the ADMIN dashboard's sharper AI rules (they ride the same "AI
 *  Recommended" list as managerTeamInsights):
 *  (1) a client 10+ days without a submission → "focus on the client", with a
 *      Make-Task traction plan routed to that client's reporting manager;
 *  (2) a manager whose team missed its submission target two weeks running
 *      (target = the team's trailing-4-week weekly average, floor 1);
 *  (3) a recruiter 3+ weeks without a submission → Make Task routed to their
 *      reporting manager. Candidate-less insights carry assignee_id so the
 *      panel's "Make Task" creates a REAL task on that manager's board. */
function adminAiInsights(recIds: string[]) {
  const DAY = 86400000;
  const now = Date.now();
  const out: Array<Record<string, any>> = [];
  // (1) client traction — "agr client me bahot din se koi sub na ho toh client
  //     pr dhyan dene ko kaho"
  const lastSubByClient = new Map<string, string>();
  mockSubmissions.forEach((s) => {
    if (!s.client) return;
    const cur = lastSubByClient.get(s.client);
    if (!cur || String(s.created_at).localeCompare(cur) > 0) lastSubByClient.set(s.client, String(s.created_at));
  });
  new Set(mockJobs.map((j) => j.client).filter(Boolean)).forEach((client) => {
    const name = client as string;
    const last = lastSubByClient.get(name);
    const days = last ? Math.floor((now - new Date(last).getTime()) / DAY) : null;
    if (days === null || days < 10) return;
    const openJobs = mockJobs.filter((j) => j.client === name && j.status === "open").length;
    const subCandIds = new Set(mockSubmissions.filter((s) => s.client === name).map((s) => s.candidate_id));
    const rid = mockCandidates.find((c) => subCandIds.has(c.id) && c.assigned_recruiter_id)?.assigned_recruiter_id;
    const mid = rid ? managerOfRecruiter(rid) : null;
    out.push({
      id: `ai-client-${name.replace(/\s+/g, "-").toLowerCase()}`, stage: "clients", priority: 1,
      title: `Focus on ${name} — ${days} days without a submission`,
      why: `${name} has ${openJobs} open job${openJobs === 1 ? "" : "s"} and hasn't seen a submission in ${days} days — put recruiters on it this week to rebuild traction.`,
      candidate_id: null, candidate_name: name,
      task_title: `Traction plan for ${name}`, task_key: `clientfocus:${name}`,
      assignee_id: mid, assignee_name: mid ? userNameOf(mid) : null,
    });
  });
  // (2) manager targets — "manager ki isne apna target achieve nhi kiya do
  //     week se" (this week AND last week below the trailing average)
  const managerIds = [...new Set(recIds.map((rid) => managerOfRecruiter(rid)).filter(Boolean))] as string[];
  managerIds.forEach((mid) => {
    const team = recIds.filter((rid) => managerOfRecruiter(rid) === mid);
    if (!team.length) return;
    const weekly = [0, 1, 2, 3].map((w) => {
      const from = now - (w + 1) * 7 * DAY;
      const to = now - w * 7 * DAY;
      return team.reduce((n, rid) => {
        const candIds = new Set(mockCandidates.filter((c) => c.assigned_recruiter_id === rid).map((c) => c.id));
        return n + mockSubmissions.filter((s) => candIds.has(s.candidate_id)).filter((s) => {
          const t = new Date(s.created_at).getTime();
          return t >= from && t < to;
        }).length;
      }, 0);
    });
    // v160 — the team's weekly target = a fixed 5 submissions per recruiter
    // (the agency's standing quota) — a trailing average would let a slow
    // quarter redefine "target" downward.
    const target = Math.max(1, team.length * 5);
    if (weekly[0] < target && weekly[1] < target) {
      out.push({
        id: `ai-mgrtarget-${mid}`, stage: "team", priority: 1,
        title: `${userNameOf(mid)}'s team missed its target two weeks running`,
        why: `${weekly[0]} submission${weekly[0] === 1 ? "" : "s"} this week and ${weekly[1]} last week against the team's ${target}/week target (5 per recruiter) — sit with the team, clear the blockers and reset the weekly plan.`,
        candidate_id: null, candidate_name: userNameOf(mid),
        task_title: `Review ${userNameOf(mid)}'s team plan`, task_key: `mgrtarget:${mid}`,
        assignee_id: mid, assignee_name: userNameOf(mid),
      });
    }
  });
  // (3) recruiters 3+ weeks quiet — "recruiter iske sub nhi hue h 3 weeks se
  //     make task"
  recIds.forEach((rid) => {
    const candIds = new Set(mockCandidates.filter((c) => c.assigned_recruiter_id === rid).map((c) => c.id));
    const subs = mockSubmissions.filter((s) => candIds.has(s.candidate_id));
    const last = subs.reduce<number>((m, s) => Math.max(m, new Date(s.created_at).getTime()), 0);
    const days = last ? Math.floor((now - last) / DAY) : null;
    if (days === null || days < 21) return;
    const mid = managerOfRecruiter(rid);
    out.push({
      id: `ai-recquiet-${rid}`, stage: "team", priority: 1,
      title: `${userNameOf(rid)} hasn't submitted in ${days} days`,
      why: `Three weeks without a submission — review ${userNameOf(rid)}'s funnel and job assignments, then reset the weekly plan together.`,
      candidate_id: null, candidate_name: userNameOf(rid),
      task_title: `Get ${userNameOf(rid)} submitting again`, task_key: `recquiet:${rid}`,
      assignee_id: mid, assignee_name: mid ? userNameOf(mid) : null,
    });
  });
  return out;
}

/** task_key of the real task "Add task to recruiter" creates on the recruiter's board. */
const managerNoteTaskKey = (candidateId: string) => `mgrtask:${candidateId}`;

/** v56 — make "Added to {recruiter}'s tasks" REAL. Whenever a manager note card
 *  shows as added (an explicit toggle OR the Submitted-stage default), the
 *  matching follow-up task must actually exist on the OWNING recruiter's board —
 *  this is what guarantees the recruiter sees it. Idempotent by task_key.
 *  `datedToNote` — default-added Submitted cards keep the NOTE's timestamp (the
 *  task has effectively existed since the note landed); an explicit
 *  "Add task to recruiter" click stamps NOW. */
function ensureManagerNoteTask(
  c: any,
  stage: string,
  note: { note: string; author: string; created_at: string } | null,
  datedToNote = false
) {
  const key = managerNoteTaskKey(c.id);
  if (mockTasks.some((t) => t.task_key === key)) return;
  mockTasks.push({
    id: `mtask-${++_taskN}`,
    candidate_id: c.id,
    candidate_name: `${c.first_name} ${c.last_name}`,
    title: `Follow up — ${c.first_name} ${c.last_name}`,
    note: note ? `${note.note} — ${note.author}` : null,
    task_key: key,
    stage,
    created_at: datedToNote && note ? note.created_at : new Date().toISOString(),
    from_manager: true,
    created_by: MANAGER_ID,
  } as any);
}

Object.assign(mockApi, {
  manager: {
    /** Team dashboard — per-recruiter funnel stats + scoped totals + stage breakdown. */
    dashboard: (recruiterId?: string) => {
      const recruiters = TEAM_RECRUITER_IDS.map(recruiterSummary);
      const scope = recruiterId && TEAM_RECRUITER_IDS.includes(recruiterId) ? recruiterId : undefined;
      const scoped = scope ? recruiters.filter((r) => r.id === scope) : recruiters;
      const totals = scoped.reduce(
        (acc, r) => ({
          funnel: acc.funnel + r.funnel,
          submitted: acc.submitted + r.submitted,
          onboarding: acc.onboarding + r.onboarding,
          placement: acc.placement + r.placement,
          gm_hr: Math.round((acc.gm_hr + r.gm_hr) * 100) / 100,
          weekly_gm: acc.weekly_gm + r.weekly_gm,
        }),
        { funnel: 0, submitted: 0, onboarding: 0, placement: 0, gm_hr: 0, weekly_gm: 0 }
      );
      const cats = bucketCategories(scope);
      const scopeIds = scope ? [scope] : TEAM_RECRUITER_IDS;
      return {
        recruiters,
        totals: {
          ...totals,
          team_size: TEAM_RECRUITER_IDS.length,
          pool_count: mockCandidates.filter((c) => c.status === "available" && !c.assigned_recruiter_id).length,
          open_jobs: mockJobs.filter((j) => j.status === "open").length,
        },
        breakdown: cats,
        // v49 — funnel card sub-stats + assigned clients (shown before the tasks panel)
        funnel_categories: teamFunnelCategories(scopeIds),
        assigned_clients: managerClientStats(scopeIds),
      };
    },

    /** Team recruiter list — for filter dropdowns + assignment dialogs.
     *  v69 — carries ex-employee status so the UI can badge them. */
    recruiters: () => ({
      items: TEAM_RECRUITER_IDS.map((id) => {
        const u = Object.values(mockUsers).find((x) => x.id === id)!;
        const ex = exEmployeeIds.has(id);
        return {
          id: u.id,
          name: ex ? "Ex Employee" : `${u.first_name} ${u.last_name}`,
          email: u.email,
          initials: ex ? "EE" : `${u.first_name[0]}${u.last_name[0]}`.toUpperCase(),
          status: removedRecruiterIds.has(id) ? "removed" : ex ? "deactivated" : "active",
        };
      }),
    }),

    /** v69 — DEACTIVATE: the recruiter's name reads "Ex Employee" everywhere it
     *  renders (assigned-to cells, recruiter chips, dashboard cards, the My Team
     *  row). Nothing else moves — their pipeline stays exactly as it is. */
    deactivateRecruiter: (recId: string) => {
      if (!TEAM_RECRUITER_IDS.includes(recId)) throw { status: 404, detail: "Recruiter not found" };
      exEmployeeIds.add(recId);
      const u = Object.values(mockUsers).find((x) => x.id === recId);
      if (u) u.is_active = false;
      return { success: true, id: recId, status: "deactivated" };
    },

    /** v69 — REMOVE (only reachable after deactivate):
     *  1) every FUNNEL candidate goes back to the GLOBAL candidates list
     *     (available + unassigned — the whole team sees them in the pool);
     *  2) Submitted / Onboarding / Placement records DO NOT move — they keep
     *     rendering with "Ex Employee" as the assigned recruiter;
     *  3) the recruiter's name reads "Ex Employee" everywhere, forever. */
    removeRecruiter: (recId: string) => {
      if (!TEAM_RECRUITER_IDS.includes(recId)) throw { status: 404, detail: "Recruiter not found" };
      exEmployeeIds.add(recId);
      const u = Object.values(mockUsers).find((x) => x.id === recId);
      if (u) u.is_active = false;
      let released = 0;
      let kept = 0;
      mockCandidates.forEach((c) => {
        if (c.assigned_recruiter_id !== recId) return;
        const st = candidateManagerStage(c);
        if (st === "funnel") {
          // back to the global candidate list — unassigned pool member
          c.assigned_recruiter_id = null;
          c.status = "available";
          (c as any).funnel_added_at = null;
          released += 1;
        } else if (st !== "pool") {
          // submitted / onboarding / placement — records stay, name shows Ex Employee
          kept += 1;
        }
      });
      removedRecruiterIds.add(recId);
      return { success: true, id: recId, status: "removed", funnel_released: released, records_kept: kept };
    },

    /** v55 — TEAM TASKS + AI RECOMMENDATIONS: the manager's Task column is
     *  NOTE-DRIVEN — one card per team candidate in Submitted / Onboarding /
     *  Placement that received a note in the last 7 days (the latest note, with
     *  author + time), each with [Add task to recruiter] + [Ignore]. The
     *  recruiter's funnel-group tasks stay recruiter-only. The AI list carries
     *  the team-morale fallback rules (managerTeamInsights) whenever Groq is
     *  not available. */
    tasks: (recruiterId?: string) => {
      const recs = recruiterId && TEAM_RECRUITER_IDS.includes(recruiterId) ? [recruiterId] : TEAM_RECRUITER_IDS;
      const impl = (mockApi.dashboard as any)._recruiterDash;
      const datas = recs.map((id) => impl(id));
      const dedupe = <T extends { id: string }>(rows: T[]) => {
        const m = new Map<string, T>();
        rows.forEach((r) => { if (!m.has(r.id)) m.set(r.id, r); });
        return [...m.values()];
      };
      const daily_logs = dedupe(datas.flatMap((d: any) => d.daily_logs))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      // v54 — the manager's AI list never contains FUNNEL-stage candidate
      // insights (recruiter-level funnel tips don't apply to the manager view)
      const mergedInsights = dedupe(datas.flatMap((d: any) => d.ai_recommendations)).filter((r: any) => r.stage !== "funnel");
      const mergedOpps = dedupe(datas.flatMap((d: any) => d.ai_opportunities)).filter((r: any) => r.stage !== "funnel");

      // v55 — build the note-task cards (one per candidate). v56 — the card
      // ALWAYS carries the candidate's LATEST note (newest-first pick, so a note
      // added today replaces the 2-day-old one the same day), the ignore key is
      // PER-NOTE (ignoring hides THIS note; a NEW note on the candidate re-opens
      // the card with a fresh key), and an "added" card materializes the real
      // task on the owning recruiter's board.
      const weekAgo = Date.now() - 7 * 86400000;
      const stageBadge: Record<string, { label: string; tone: "emerald" | "blue" | "amber" }> = {
        active: { label: "Active", tone: "emerald" },
        onboarding: { label: "Onboarding", tone: "blue" },
        submitted: { label: "Submitted", tone: "amber" },
      };
      const noteItems: any[] = [];
      TEAM_RECRUITER_IDS.forEach((rid) => {
        mockCandidates
          .filter((c) => c.assigned_recruiter_id === rid && c.status === "assigned")
          .forEach((c) => {
            const subs = mockSubmissions.filter((s) => s.candidate_id === c.id);
            const stage = candidatePipelineStage(c, subs);
            if (stage === "funnel") return; // funnel notes belong to the recruiter's own board
            const timeline = mergedTimeline(c, subs)
              .filter((t) => new Date(t.created_at).getTime() >= weekAgo)
              .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
            if (!timeline.length) return;
            const last = timeline[0]; // v56 — ALWAYS the newest note (same-day updates)
            const meta = stageBadge[stage];
            // Submission-stage cards start "already added" — the task really sits
            // on the recruiter's board; an explicit toggle wins over the default.
            const assigned = mgrNoteAssigned.has(c.id) ? mgrNoteAssigned.get(c.id)! : stage === "submitted";
            // v56 — "Added to {recruiter}'s tasks" must be TRUE: materialize the
            // real task on the owning recruiter's board whenever a card shows added.
            if (assigned) ensureManagerNoteTask(c, stage, last, stage === "submitted" && !mgrNoteAssigned.has(c.id));
            const excerpt = last.note.length > 88 ? `${last.note.slice(0, 85)}…` : last.note;
            noteItems.push({
              id: `mgrnote-${c.id}`,
              kind: "note_task",
              stage,
              priority: 2,
              title: `${c.first_name} ${c.last_name}`,
              subtitle: `${userNameOf(rid)}'s candidate — ${excerpt}`,
              note: last.note,
              note_author: last.author,
              note_role: last.role,
              note_at: last.created_at,
              badge: meta.label,
              badge_tone: meta.tone,
              task_key: `mgrnote:${c.id}:${last.created_at}`,
              candidate_id: c.id,
              candidate_name: `${c.first_name} ${c.last_name}`,
              specialty: c.specialty ?? null,
              email: c.email ?? null,
              phone: c.phone ?? null,
              recruiter_id: rid,
              recruiter_name: userNameOf(rid),
              assigned,
            });
          });
      });
      const visibleNotes = noteItems
        .filter((t) => !ignoredTaskKeys.has(t.task_key))
        .sort((a, b) => new Date(b.note_at).getTime() - new Date(a.note_at).getTime());
      // v160 — tasks the ADMIN assigned TO THIS MANAGER ("Add to reporting
      // manager" + the AI Make-Task routing) surface in the manager's own
      // groups with an Admin-task badge — the admin's escalation, delivered.
      const assigneeTasks: any[] = mockTasks
        .filter((t: any) => (t as any).assignee_id === MANAGER_ID && !ignoredTaskKeys.has(t.task_key))
        .map((t: any) => ({
          id: t.id,
          kind: "note_task",
          stage: ["active", "onboarding", "submitted"].includes(t.stage) ? t.stage : "active",
          priority: 1,
          title: t.candidate_name || userNameOf(MANAGER_ID),
          subtitle: t.candidate_id
            ? `Assigned to you by the admin — ${t.title}`
            : `Admin follow-up — ${t.title}`,
          note: t.note,
          note_author: "Admin",
          note_role: "admin",
          note_at: t.created_at,
          badge: "Admin task",
          badge_tone: "blue",
          task_key: t.task_key,
          candidate_id: t.candidate_id || null,
          candidate_name: t.candidate_name || null,
          specialty: null,
          email: null,
          phone: null,
          recruiter_id: null,
          recruiter_name: null,
          assigned: true,
        }));
      const managerVisible = [...visibleNotes, ...assigneeTasks];
      // v54 groups — Active / Onboarding / Submitted ONLY (no funnel group)
      const labels: Record<string, string> = { active: "Active", onboarding: "Onboarding", submitted: "Submitted" };
      const task_groups = ["active", "onboarding", "submitted"].map((k) => {
        const items = managerVisible.filter((it) => it.stage === k);
        return { key: k, label: labels[k], count: items.length, items };
      });

      return {
        task_groups,
        // v54 — recruiter-level fallback insights + the manager's TEAM insights
        // (boost / ask-what's-wrong / congratulate). They ride in BOTH lists:
        // ai_recommendations is the panel's first paint, ai_opportunities carries
        // them to /api/ai/dashboard-insights whose no-Groq fallback re-emits the
        // candidate-less ones — so the rules show EVERY time Groq is unavailable.
        ai_recommendations: [...mergedInsights, ...managerTeamInsights(recs)],
        ai_opportunities: [...mergedOpps, ...managerTeamInsights(recs)],
        daily_logs,
        ignored_insights: [...new Set(datas.flatMap((d: any) => d.ignored_insights))],
      };
    },

    /** v55 — "Add task to recruiter" on a manager note card: creates a REAL task
     *  on the OWNING recruiter's board (their Task panel picks it up through the
     *  candidate ownership) and notifies them. The toggle's other half lives in
     *  unassignNoteTask — clicking the "Added" state again removes the task. */
    assignNoteTask: (candidateId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      mgrNoteAssigned.set(candidateId, true);
      const subs = mockSubmissions.filter((s) => s.candidate_id === c.id);
      const stage = candidatePipelineStage(c, subs);
      const timeline = mergedTimeline(c, subs)
        .filter((t) => new Date(t.created_at).getTime() >= Date.now() - 7 * 86400000)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      ensureManagerNoteTask(c, stage, timeline[0] || null);
      pushNotification({
        type: "task_assign" as NotifType,
        title: `${userNameOf(MANAGER_ID)} assigned you a task`,
        description: `${c.first_name} ${c.last_name} — follow up on the latest note and keep the timeline updated.`,
        candidate_id: c.id,
        target_user_id: c.assigned_recruiter_id,
        actor_id: MANAGER_ID,
      });
      return { success: true, assigned: true };
    },

    /** v55 — the toggle's other half: remove the manager-assigned task from the
     *  recruiter's board (the card flips back to "Add task to recruiter"). */
    unassignNoteTask: (candidateId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      mgrNoteAssigned.set(candidateId, false);
      mockTasks = mockTasks.filter((t) => t.task_key !== managerNoteTaskKey(candidateId));
      return { success: true, assigned: false };
    },

    /** v49/v54 — STAGE CANDIDATE LISTS for the dashboard funnel (Funnel / Submitted /
     *  Onboarding / Placement). Each row carries "assigned to recruiter" so the
     *  manager always sees who owns the candidate. */
    stageLists: (recruiterId?: string) => {
      const scopeIds = recruiterId && TEAM_RECRUITER_IDS.includes(recruiterId) ? [recruiterId] : TEAM_RECRUITER_IDS;
      const scopeCands = mockCandidates.filter(
        (c) => c.status === "assigned" && c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id)
      );
      const recName = (id: string | null) => (id ? userNameOf(id) : "Pool");
      const funnel = scopeCands
        .filter((c) => candidateManagerStage(c) === "funnel")
        .map((c: any) => ({
          id: c.id,
          candidate_id: c.id,
          name: `${c.first_name} ${c.last_name}`,
          profession: c.profession,
          specialty: c.specialty,
          state: c.state,
          recruiter_id: c.assigned_recruiter_id,
          recruiter_name: recName(c.assigned_recruiter_id),
          funnel_days: daysSince(c.funnel_added_at || c.created_at || null),
          last_note: (c.contact_logs || []).slice(-1)[0]?.note || null,
          last_responded_at: c.last_responded_at,
        }))
        .sort((a: any, b: any) => b.funnel_days - a.funnel_days);
      const subs = mockSubmissions.filter((s) => {
        if (s.status !== "active") return false;
        const c = mockCandidates.find((x) => x.id === s.candidate_id);
        return !!c && c.assigned_recruiter_id && scopeIds.includes(c.assigned_recruiter_id);
      });
      const bucket = (b: ManagerBucket) =>
        subs.filter((s) => submissionBucket(s) === b).map((s: any) => {
          const c = mockCandidates.find((x) => x.id === s.candidate_id) as any;
          return {
            id: s.id,
            candidate_id: s.candidate_id,
            name: s.candidate_name,
            profession: c?.profession || null,
            specialty: s.candidate_specialty,
            state: c?.state || null,
            recruiter_id: c?.assigned_recruiter_id || null,
            recruiter_name: recName(c?.assigned_recruiter_id || null),
            job_title: s.job_title,
            client: s.client,
            internal_job_id: s.internal_job_id ?? null,
            submission_stage: b === "submitted" ? s.stage : null,
            submission_stage_label: b === "submitted"
              ? ({ NEW: "Internally Submitted", REVIEW: "Internally Submitted", APPROVED: "Externally Submitted", FEEDBACK: "Client Feedback", INTERVIEW: "Interview", OFFER: "Offer" } as any)[s.stage] || s.stage
              : null,
            onboarding_stage: b === "onboarding" ? (s.onboarding_stage || "started_onboarding") : null,
            compliance_pct: b === "onboarding" ? (s.compliance_pct ?? null) : null,
            placement_stage: b === "placement" ? (s.placement_stage || "rebook") : null,
            start_date: s.start_date || null,
            end_date: s.end_date || null,
            gm_hr: s.deal_sheet ? Math.round((s.deal_sheet.gross_profit / (s.deal_sheet.guaranteed_hours || 36)) * 100) / 100 : null,
            submitted_at: s.created_at,
          };
        });
      return {
        funnel,
        submitted: bucket("submitted"),
        onboarding: bucket("onboarding"),
        placement: bucket("placement"),
      };
    },

    /** v49 — RECRUITER ACTIVITY (My Team expand): submit count, funnel adds,
     *  GM%, calls / SMS / emails / notes / dealsheets — with a daily / weekly /
     *  monthly window. */
    recruiterActivity: (recId: string, period: string) => {
      const days = period === "monthly" ? 30 : period === "weekly" ? 7 : 1;
      const start = new Date();
      if (period === "daily") start.setHours(0, 0, 0, 0);
      else start.setTime(start.getTime() - days * DAY_MS);
      const startMs = start.getTime();
      const myCands = mockCandidates.filter((c) => c.assigned_recruiter_id === recId);
      const candIds = new Set(myCands.map((c) => c.id));
      const inWin = (iso?: string | null) => !!iso && new Date(iso).getTime() >= startMs;

      const mySubs = mockSubmissions.filter((s) => candIds.has(s.candidate_id));
      const submittedCount = mySubs.filter((s) => inWin(s.created_at)).length;
      const funnelAdded = myCands.filter((c) => inWin(c.funnel_added_at)).length;

      // GM% — deal sheets saved in the window (weight by weekly gross)
      let profit = 0, gross = 0;
      mySubs.forEach((s) => {
        if (!s.deal_sheet || !inWin(s.deal_sheet_saved_at || s.created_at)) return;
        profit += s.deal_sheet.gross_profit || 0;
        gross += s.deal_sheet.weekly_gross_pay || 0;
      });

      // Outreach — the recruiter's candidates' contact logs in the window
      let calls = 0, sms = 0, emails = 0, notes = 0;
      myCands.forEach((c) => {
        (c.contact_logs || []).forEach((l: any) => {
          if (!inWin(l.created_at)) return;
          if (l.method === "call") calls += 1;
          else if (l.method === "sms") sms += 1;
          else if (l.method === "email") emails += 1;
          else if (l.method === "note") notes += 1;
        });
      });

      const dealsheets = mySubs.filter((s) => inWin(s.deal_sheet_saved_at)).length;
      const placedNow = mySubs.filter((s) => submissionBucket(s) === "placement");
      const placements = mySubs.filter((s) => s.stage === "PLACED" && s.status === "active" && inWin(s.start_date)).length;
      const interviews = mySubs.filter((s) => s.stage === "INTERVIEW" && s.status === "active").length;
      // v69 — My Team expand: OFFERS out + the recruiter's whole ACTIVE pipeline
      // (every live submission — submitted / onboarding / on assignment)
      const offers = mySubs.filter((s) => s.stage === "OFFER" && s.status === "active").length;
      const active_candidates = mySubs.filter((s) => s.status === "active" && s.stage !== "REJECTED").length;

      // Running weekly GM from live placements (same math as recruiterSummary)
      let weeklyGm = 0;
      placedNow.forEach((s: any) => {
        if (s.deal_sheet) weeklyGm += s.deal_sheet.gross_profit || 0;
      });

      return {
        period,
        submitted: submittedCount,
        funnel_added: funnelAdded,
        gm_pct: gross > 0 ? Math.round((profit / gross) * 1000) / 10 : null,
        gm_profit_weekly: Math.round(weeklyGm),
        calls, sms, emails, notes,
        dealsheets,
        placements,
        interviews,
        offers,
        active_candidates,
        active_placements: placedNow.length,
      };
    },

    /** One recruiter's full pipeline — the "My Team → member" drill-down. */
    recruiterDetail: (recId: string) => {
      const summary = recruiterSummary(recId);
      const cands = mockCandidates
        .filter((c) => c.assigned_recruiter_id === recId && c.status === "assigned")
        .map((c) => {
          const st = candidateManagerStage(c);
          const active = mockSubmissions.find(
            (s) => s.candidate_id === c.id && s.status === "active" && s.stage !== "REJECTED"
          );
          return {
            id: c.id,
            first_name: c.first_name,
            last_name: c.last_name,
            email: c.email,
            phone: c.phone,
            profession: c.profession,
            specialty: c.specialty,
            state: c.state,
            stage: st,
            stage_label: st === "funnel" ? "In Funnel" : st === "submitted" ? "Submitted" : st === "onboarding" ? "Onboarding" : st === "placement" ? "On Assignment" : "Pool",
            job_title: active?.job_title || null,
            client: active?.client || null,
            internal_job_id: active?.internal_job_id ?? null,
            submission_stage: active && active.stage !== "PLACED" ? active.stage : null,
            compliance_pct: active?.compliance_pct ?? null,
            gm_hr: active?.deal_sheet && st === "placement"
              ? Math.round((active.deal_sheet.gross_profit / (active.deal_sheet.guaranteed_hours || 36)) * 100) / 100
              : null,
            profile_completion: (c as any).profile_completion ?? null,
            funnel_added_at: c.funnel_added_at || c.created_at,
            funnel_days: daysSince(c.funnel_added_at || c.created_at || null),
            last_contacted_at: c.last_contacted_at,
            last_note: (c.contact_logs || []).slice(-1)[0]?.note || null,
          };
        })
        .sort((a, b) => a.funnel_days - b.funnel_days);
      return { recruiter: summary, candidates: cands };
    },

    /** Org-wide candidate list — recruiter filter + stage filter + search. */
    candidates: (params: { q?: string; recruiter_id?: string; stage?: string; visibility?: string; page?: number; page_size?: number }) => {
      let items = [...mockCandidates];
      if (params.recruiter_id === "none") items = items.filter((c) => !c.assigned_recruiter_id || c.status === "available");
      else if (params.recruiter_id) items = items.filter((c) => c.assigned_recruiter_id === params.recruiter_id && c.status === "assigned");
      if (params.q) {
        const q = params.q.toLowerCase();
        items = items.filter((c) =>
          `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.specialty || "").toLowerCase().includes(q) ||
          (c.profession || "").toLowerCase().includes(q)
        );
      }
      const mapped = items.map((c) => {
        const st = candidateManagerStage(c);
        const active = mockSubmissions.find(
          (s) => s.candidate_id === c.id && s.status === "active" && s.stage !== "REJECTED"
        );
        return {
          id: c.id,
          first_name: c.first_name,
          last_name: c.last_name,
          email: c.email,
          phone: c.phone,
          profession: c.profession,
          specialty: c.specialty,
          state: c.state,
          location: c.location,
          status: c.status,
          stage: st,
          stage_label: st === "funnel" ? "In Funnel" : st === "submitted" ? "Submitted" : st === "onboarding" ? "Onboarding" : st === "placement" ? "On Assignment" : "Pool",
          owner_id: (c as any).status === "assigned" ? c.assigned_recruiter_id : null,
          owner_name: c.assigned_recruiter_id && c.status === "assigned" ? userNameOf(c.assigned_recruiter_id) : "Pool",
          visibility: (c as any).visibility || "everyone",
          job_title: active?.job_title || null,
          client: active?.client || null,
          internal_job_id: active?.internal_job_id ?? null,
          updated_at: c.updated_at,
          last_contacted_at: c.last_contacted_at,
          created_by: c.created_by,
          created_at: c.created_at,
        };
      });
      let out = mapped;
      if (params.stage && params.stage !== "all") out = out.filter((c) => c.stage === params.stage);
      if (params.visibility === "team_only" || params.visibility === "everyone") out = out.filter((c) => c.visibility === params.visibility);
      out.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
      const page = params.page || 1;
      const pageSize = params.page_size || 25;
      const start = (page - 1) * pageSize;
      return { items: out.slice(start, start + pageSize), total: out.length, page, page_size: pageSize };
    },

    /** Assign a candidate into a recruiter's funnel. */
    assignCandidate: (candidateId: string, recruiterId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      if (!TEAM_RECRUITER_IDS.includes(recruiterId)) throw { status: 400, detail: "Not a team recruiter" };
      const now = new Date().toISOString();
      const wasInFunnel = c.status === "assigned" && c.assigned_recruiter_id;
      c.assigned_recruiter_id = recruiterId;
      c.status = "assigned";
      if (!c.funnel_added_at) (c as any).funnel_added_at = now;
      c.updated_at = now;
      (c as any).contact_logs = (c as any).contact_logs || [];
      (c as any).contact_logs.push({
        id: uid(), method: "status_change", outcome: "assigned_by_manager",
        note: wasInFunnel ? `Reassigned to ${userNameOf(recruiterId)} by ${userNameOf(MANAGER_ID)} (manager).` : `Assigned to ${userNameOf(recruiterId)} by ${userNameOf(MANAGER_ID)} (manager).`,
        user_name: userNameOf(MANAGER_ID), created_at: now, important: false,
      });
      pushNotification({
        type: "cand_assign" as NotifType,
        title: `${c.first_name} ${c.last_name} assigned to you`,
        description: `${userNameOf(MANAGER_ID)} added this candidate to your funnel — start the outreach.`,
        candidate_id: c.id,
        target_user_id: recruiterId,
        actor_id: MANAGER_ID,
      });
      return c;
    },

    /** Pull a candidate OUT of a recruiter's funnel — back to the org pool. */
    removeFromFunnel: (candidateId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      const ownerId = c.assigned_recruiter_id;
      const now = new Date().toISOString();
      c.assigned_recruiter_id = null;
      c.status = "available";
      (c as any).funnel_added_at = null;
      c.updated_at = now;
      (c as any).contact_logs = (c as any).contact_logs || [];
      (c as any).contact_logs.push({
        id: uid(), method: "status_change", outcome: "remove_from_funnel",
        note: `Removed from ${ownerId ? userNameOf(ownerId) : "the"} funnel by ${userNameOf(MANAGER_ID)} (manager).`,
        user_name: userNameOf(MANAGER_ID), created_at: now, important: false,
      });
      if (ownerId) {
        pushNotification({
          type: "cand_assign" as NotifType,
          title: `${c.first_name} ${c.last_name} removed from your funnel`,
          description: `${userNameOf(MANAGER_ID)} moved this candidate back to the pool.`,
          candidate_id: c.id,
          target_user_id: ownerId,
          actor_id: MANAGER_ID,
        });
      }
      return c;
    },

    /** Manager submits a candidate to a job on behalf of the team
     *  (optionally funnelling them under a recruiter first). */
    submitCandidate: (candidateId: string, jobId: string, recruiterId?: string | null) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      const j = mockJobs.find((x) => x.id === jobId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      if (!j) throw { status: 404, detail: "Job not found" };
      const existing = mockSubmissions.find((s) => s.candidate_id === candidateId && s.job_id === jobId && s.status === "active");
      if (existing) throw { status: 409, detail: `${c.first_name} is already submitted to this job` };
      const now = new Date().toISOString();
      // Funnelling under a recruiter happens first (defaults to the current owner)
      const owner = recruiterId || (c.status === "assigned" ? c.assigned_recruiter_id : TEAM_RECRUITER_IDS[0]);
      if (owner && (owner !== c.assigned_recruiter_id || c.status !== "assigned")) {
        c.assigned_recruiter_id = owner;
        c.status = "assigned";
        if (!c.funnel_added_at) (c as any).funnel_added_at = now;
      }
      const actorName = _currentUserId === MANAGER_ID ? userNameOf(MANAGER_ID) : userNameOf(_currentUserId || RECRUITER_ID);
      const sub: any = {
        id: uid(), candidate_id: c.id, job_id: j.id, stage: "NEW", status: "active",
        notes: null,
        internal_job_id: j.internal_job_id ?? null,
        activity_notes: [
          { id: uid(), note: `Submitted by ${actorName} (manager) — profile shared for submittal review.`, user_name: actorName, user_role: "manager", created_at: now },
        ],
        deal_sheet: buildDealSnapshot(j),
        deal_sheet_saved_by: actorName,
        deal_sheet_saved_at: now,
        deal_sheet_changes: [],
        last_activity_at: now, created_at: now, updated_at: now,
        candidate_name: `${c.first_name} ${c.last_name}`,
        candidate_specialty: c.specialty, candidate_location: c.location,
        job_title: j.title, client: j.client || j.facility || null, job_location: j.location,
        start_date: j.start_date || null,
        end_date: j.end_date || null,
      };
      mockSubmissions.unshift(sub);
      c.updated_at = now;
      pushNotification({
        type: "submission" as NotifType,
        title: `${sub.candidate_name} submitted to #${sub.internal_job_id != null ? String(sub.internal_job_id).padStart(3, "0") : "—"} — ${sub.job_title}`,
        description: `Submitted by ${actorName} (manager) — owned by ${userNameOf(owner || "")}.`,
        candidate_id: c.id,
        job_id: j.id,
        submission_id: sub.id,
        target_user_id: owner || undefined,
      });
      return sub;
    },

    /** All jobs with their assigned recruiters — the assignment panel. */
    jobs: () => ({
      items: mockJobs.map((j) => decorateJobAssignments(j)).slice(0, 40),
    }),

    /** Assign a job to recruiters — each gets it pinned at the top of their job list. */
    assignJob: (jobId: string, recruiterIds: string[]) => {
      const j = mockJobs.find((x) => x.id === jobId);
      if (!j) throw { status: 404, detail: "Job not found" };
      const valid = recruiterIds.filter((id) => TEAM_RECRUITER_IDS.includes(id));
      (j as any).assigned_to = valid;
      j.updated_at = new Date().toISOString();
      valid.forEach((rid) => {
        pushNotification({
          type: "job_assign" as NotifType,
          title: `New job assigned — ${j.title}`,
          description: `${userNameOf(MANAGER_ID)} assigned you ${j.title} at ${j.facility || j.client || "the client"}${j.location ? ` (${j.location})` : ""}. It is pinned at the top of your Jobs.`,
          job_id: j.id,
          target_user_id: rid,
          actor_id: MANAGER_ID,
        });
      });
      return decorateJobAssignments(j);
    },
  },
} as any);

/** Job + assignment decoration (assigned_to ids + names).
 *  v94 — jobs imported from Excel carry free-text recruiter names (no ids);
 *  the decoration falls back to those until a manager assigns real users. */
function decorateJobAssignments(j: any) {
  const ids: string[] = j.assigned_to || [];
  return {
    ...j,
    submission_count: mockSubmissions.filter((s) => s.job_id === j.id && s.status === "active").length,
    assigned_to: ids,
    assigned_names: ids.length ? ids.map((id) => userNameOf(id)) : (j.assigned_names || []),
  };
}

// --- Jobs list v49: assignment fields + ORDER — assigned jobs TOP (any status:
//    open / hold / closed), then Open, then Hold, then Closed ---
const _baseJobsList = mockApi.jobs.list.bind(mockApi.jobs);
(mockApi.jobs as any).list = (params: any) => {
  const res: any = _baseJobsList(params);
  const viewer = _currentUserId || "";
  const isTeamRecruiter = !!viewer && TEAM_RECRUITER_IDS.includes(viewer);
  const isManagerView = viewer === MANAGER_ID || viewer === ADMIN_ID;
  let items: any[] = res.items.map((j: any) => decorateJobAssignments(j));
  // "every job assigned to me sits on top — open, closed or hold"
  // — assigned block pinned on top; below it Open, then Hold, then Closed.
  const rank = (j: any) => {
    const assigned = j.assigned_to || [];
    const mineTop = isTeamRecruiter && assigned.includes(viewer);
    const mgrTop = isManagerView && assigned.length > 0;
    if (mineTop || mgrTop) return 0;
    if (j.status === "open") return 1;
    if (j.status === "on_hold") return 2;
    return 3;
  };
  items.sort((a, b) => rank(a) - rank(b)); // stable — keeps the server sort inside each block
  return { ...res, items };
};
// Job detail also carries assignment info (expanded rows / dialogs read it)
const _baseJobsGet = mockApi.jobs.get.bind(mockApi.jobs);
(mockApi.jobs as any).get = (id: string) => decorateJobAssignments(_baseJobsGet(id));

// ==================== v86 — ADMIN CONSOLE (start) ====================
// admin@example.com gets its own console: an org-wide overview, USER management
// (add / activate / deactivate) and per-CLIENT visibility (jobs, submissions,
// which client has which coversheet). Mock-first and ADDITIVE — the manager and
// recruiter views/flows are untouched.

/** v89 — the RAW role of the signed-in user (sessionUserRole() collapses
 *  superadmin to the recruiter fallback, which the shared views would read). */
function sessionRole(): string {
  const u = Object.values(mockUsers).find((x) => x.id === _currentUserId);
  return u?.role || "recruiter";
}

/** v89 — super-admin-only guard for the platform console APIs. */
function requireSuperAdmin() {
  if (sessionRole() !== "superadmin") throw { status: 403, detail: "Super admin access required" };
}

/** Admin-only guard — every console API throws 403 for any other role.
 *  v89 (ADDITIVE): the superadmin is a superset — it may open an org's
 *  admin console. admin / manager / recruiter behaviour is unchanged.
 *  v138 — TAB-SCOPED console access: a non-admin GRANTED the tab (the
 *  per-person Permissions dialog's tab list → e.g. view_clients for the
 *  Clients tab) may call that page's endpoints — the grant IS the access.
 *  The key must read strictly true (an explicit grant; a missing key is
 *  never enough here), and a deactivated account never passes. */
function requireAdmin(tabKey?: string) {
  const r = sessionRole();
  if (r === "admin" || r === "superadmin") return;
  // v139 — a SECONDARY ADMIN is a delegated admin: the console reads their
  // Dashboard tab is built on (org overview · org tasks · client snapshot)
  // answer for them without a tab key. Their REACHABLE surface is still
  // permission-gated by the shell (canSeeView), and tab-scoped endpoints
  // below still demand the explicit grant — billing stays closed until the
  // main admin flips the Billing tab on ("billing optional").
  if (!tabKey && _currentUserId && secondaryAdminIds.has(_currentUserId)) {
    const su = Object.values(mockUsers).find((x) => x.id === _currentUserId);
    if (su && su.is_active !== false) return;
  }
  if (tabKey) {
    const u = Object.values(mockUsers).find((x) => x.id === _currentUserId);
    if (u && u.is_active !== false && effectiveUserPerms(u)[tabKey] === true) return;
  }
  throw { status: 403, detail: "Admin access required" };
}

/** v109 — the manual Excel upload (jobs/import-sheets) is run from the Jobs
 *  page by admins AND managers (recruiters have no Add-Job button). The
 *  endpoint must still answer 403 to a recruiter — the UI hides the button,
 *  the API enforces the same rule. */
function requireJobImporter() {
  const r = sessionRole();
  if (r !== "admin" && r !== "manager" && r !== "superadmin") {
    throw { status: 403, detail: "Admin or manager access required" };
  }
}

/** v109 — the session's working org. Admins are ALWAYS pinned to their own
 *  organization (a body org_id is ignored — tenant isolation is enforced
 *  server-side, never trusted from the client). The super admin may operate
 *  on an explicit org (the platform console passes org_id). */
function sessionOrgId(bodyOrgId?: unknown): string {
  if (sessionRole() === "superadmin") {
    const asked = String(bodyOrgId || "").trim();
    if (asked) return asked;
  }
  return ORG_ID;
}

/** v109 — ARCHIVE GUARD for every import/sync/test path: an archived (or
 *  paused) client takes NO new imports. Nothing is deleted — reactivating
 *  the client is the explicit way back (the archive tests pin 409 + the word
 *  "archived" in the detail). */
function requireClientImportable(orgId: string, client: string) {
  const rec = recordForJobListName(orgId, client);
  const status = rec?.status || "active";
  if (status === "archived") {
    throw { status: 409, detail: `${rec?.name || client} is archived — reactivate the client before importing jobs into it (history and configuration are preserved).` };
  }
  if (status === "paused") {
    throw { status: 409, detail: `${rec?.name || client} is paused — reactivate the client before importing jobs into it (history and configuration are preserved).` };
  }
}

// ==================== v88 — ADMIN AUDIT LOG ====================
// "Who did what, and when" — the complete org trail behind the admin
// console's Audit Log page. Three sources merge, newest first:
//   1. ADMIN_AUDIT — entries pushed live by every mutating admin endpoint
//      (user adds, activations, permission toggles, vendor changes) plus a
//      seeded founding history so the page is never empty on first visit.
//   2. Submission notes — already flowing on active submissions.
//   3. Notification headlines — stage moves, offers, extensions etc.
// ADDITIVE — nothing outside the admin console reads or writes ADMIN_AUDIT.

type AdminAuditCategory = "users" | "permissions" | "vms" | "submissions" | "system";

interface AdminAuditEntry {
  id: string;
  action: string;
  category: AdminAuditCategory;
  text: string;
  who: string;
  at: string;
  /** v167 — when the action targets a specific org, the super trail files it there */
  org_name?: string;
}

const ADMIN_AUDIT: AdminAuditEntry[] = [
  { id: "aud-seed-1", action: "workspace_created", category: "system", text: "Workspace created — Demo Healthcare Staffing", who: "Admin User", at: agoHrs(24 * 45) },
  { id: "aud-seed-2", action: "user_added", category: "users", text: "Manager User added as manager", who: "Admin User", at: agoHrs(24 * 40) },
  { id: "aud-seed-3", action: "user_added", category: "users", text: "Riya Recruiter added as recruiter", who: "Admin User", at: agoHrs(24 * 38) },
  { id: "aud-seed-4", action: "vendor_connected", category: "vms", text: "VMS vendors connected — Aya, HWL, Medefis, OSM, Medical Solutions", who: "Admin User", at: agoHrs(24 * 36) },
  { id: "aud-seed-5", action: "permission_changed", category: "permissions", text: "recruiter — move stage enabled", who: "Admin User", at: agoHrs(24 * 12) },
  { id: "aud-seed-6", action: "coversheet_uploaded", category: "system", text: "Coversheet uploaded for Kaiser Permanente — fillable at submit", who: "admin@example.com", at: agoHrs(24 * 2) },
];

/** v163 — APPEND-ONLY LEDGER — "koi bhi audit delete nhi hona chahiye, jabse
 *  agency ko subscription mila h": the trail lives in a persisted,
 *  append-only ledger (ats_admin_audit_ledger). It is seeded ONCE from the
 *  founding history + the notes/notification feeds, and every entry after
 *  that is APPENDED — so entries survive reloads and logouts and can never
 *  vanish because an underlying submission note or notification was removed.
 *  Nothing in the app ever deletes from it; the Audit page is view-only.
 *  The old derived-every-call feed is gone. */
const ADMIN_AUDIT_LEDGER_LS = "ats_admin_audit_ledger";

function loadAdminAuditLedger(): AdminAuditEntry[] {
  const derivedSeed = (): AdminAuditEntry[] => {
    const subFeed: AdminAuditEntry[] = mockSubmissions
      .filter((s) => s.status === "active")
      .flatMap((s) =>
        ((s.activity_notes as any[]) || []).map((n) => ({
          id: `aud-sub-${n.id}`,
          action: "note_added",
          category: "submissions" as const,
          text: `${s.candidate_name} — ${n.note}`,
          who: n.user_name,
          at: n.created_at,
        })),
      );
    const notifFeed: AdminAuditEntry[] = mockNotifications.map((n) => ({
      id: `aud-ntf-${n.id}`,
      action: n.type === "stage" ? "stage_changed" : `ntf_${n.type}`,
      category: "submissions" as const,
      text: n.description ? `${n.title} — ${n.description}` : n.title,
      who: n.actor_id ? userNameOf(n.actor_id) : "System",
      at: n.created_at,
    }));
    return [...ADMIN_AUDIT, ...subFeed, ...notifFeed].sort((a, b) =>
      String(b.at || "").localeCompare(String(a.at || "")),
    );
  };
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(ADMIN_AUDIT_LEDGER_LS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
      const seeded = derivedSeed();
      window.localStorage.setItem(ADMIN_AUDIT_LEDGER_LS, JSON.stringify(seeded));
      return seeded;
    }
  } catch { /* corrupt state — fall through to the derived seed */ }
  return derivedSeed();
}

/** Append ONE entry — the ONLY write the ledger supports. Persisted
 *  immediately, so a reload or logout never loses it. */
function appendAdminAudit(entry: AdminAuditEntry) {
  try {
    if (typeof window !== "undefined") {
      const ledger = loadAdminAuditLedger();
      ledger.unshift(entry); // newest-first, same order the page renders
      window.localStorage.setItem(ADMIN_AUDIT_LEDGER_LS, JSON.stringify(ledger));
    }
  } catch { /* persistence is best-effort outside the browser */ }
}

/** Live audit push — called by every mutating admin endpoint below. */
function pushAdminAudit(action: string, category: AdminAuditCategory, text: string, orgCtx?: string) {
  const who = _currentUserId ? userNameOf(_currentUserId) : "System";
  appendAdminAudit({ id: `aud-${uid()}`, action, category, text, who, at: new Date().toISOString(), ...(orgCtx ? { org_name: orgCtx } : {}) });
}

const ADMIN_PIPELINE: { stage: string; label: string }[] = [
  { stage: "NEW", label: "New submissions" },
  { stage: "REVIEW", label: "Review" },
  { stage: "APPROVED", label: "Approved" },
  { stage: "FEEDBACK", label: "Feedback" },
  { stage: "INTERVIEW", label: "Interview" },
  { stage: "OFFER", label: "Offer" },
  { stage: "PLACED", label: "Placed" },
];

/** v115 — ORG-WIDE CLIENT SNAPSHOT for the admin dashboard's "Assigned Clients"
 *  board — the SAME card row the MANAGER dashboard already shows, but for the
 *  WHOLE book of business: every client that has jobs, with every recruiter's
 *  active pipeline rolled in. Mirrors managerClientStats() one-to-one (same row
 *  shape, same jobs-assigned-today rule, same GM-per-hour blend, same sort)
 *  minus the assigned_manager_id scoping. ADDITIVE — the manager's helper and
 *  the manager dashboard are untouched. */
function adminClientStats() {
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const byClient = new Map<string, {
    client: string; jobs_count: number; jobs_assigned_today: number;
    subs: number; onboarding: number; placement: number;
    gm_profit: number; gm_hours: number; weekly_gm: number;
  }>();
  const touch = (name: string) => {
    if (!byClient.has(name)) byClient.set(name, { client: name, jobs_count: 0, jobs_assigned_today: 0, subs: 0, onboarding: 0, placement: 0, gm_profit: 0, gm_hours: 0, weekly_gm: 0 });
    return byClient.get(name)!;
  };
  // Cards come from JOBS only (never creates a client from a stray submission)
  mockJobs.forEach((j) => {
    const name = (j.client || j.facility || "").trim();
    if (!name) return;
    const row = touch(name);
    row.jobs_count += 1;
    const assigned = (j as any).assigned_to || [];
    const updatedAt = j.updated_at ? new Date(j.updated_at).getTime() : 0;
    if (assigned.length > 0 && updatedAt >= todayStart.getTime()) row.jobs_assigned_today += 1;
  });
  // Org-wide pipeline per client from active submissions — only fills existing cards
  mockSubmissions.forEach((s) => {
    if (s.status !== "active") return;
    const j = mockJobs.find((x) => x.id === s.job_id) as any;
    const name = ((j?.client) || s.client || "").trim();
    if (!name) return;
    const row = byClient.get(name);
    if (!row) return;
    const bucket = submissionBucket(s);
    if (bucket === "submitted") row.subs += 1;
    else if (bucket === "onboarding") row.onboarding += 1;
    else if (bucket === "placement") row.placement += 1;
    if (s.deal_sheet) {
      row.gm_profit += s.deal_sheet.gross_profit || 0;
      row.gm_hours += s.deal_sheet.guaranteed_hours || 0;
      if (bucket === "placement") row.weekly_gm += s.deal_sheet.gross_profit || 0;
    }
  });
  return [...byClient.values()]
    .map((r) => ({
      client: r.client,
      jobs_count: r.jobs_count,
      jobs_assigned_today: r.jobs_assigned_today,
      subs: r.subs,
      onboarding: r.onboarding,
      placement: r.placement,
      // GM in DOLLARS PER HOUR (blended over the client's running deals) — the
      // same number the manager's board shows, computed the same way
      gm_hr: r.gm_hours > 0 ? Math.round((r.gm_profit / r.gm_hours) * 100) / 100 : null,
      weekly_gm: Math.round(r.weekly_gm),
    }))
    .sort((a, b) => (b.subs + b.onboarding + b.placement) - (a.subs + a.onboarding + a.placement) || b.jobs_count - a.jobs_count);
}

const adminApi = {
  /** Org-wide overview numbers + a merged recent-activity feed */
  overview: () => {
    requireAdmin();
    // v89 — the platform superadmin is not an org user; counts stay identical
    // to v86-v88 for the admin (superadmin filtered — ADDITIVE guard only).
    const users = Object.values(mockUsers).filter((u) => u.role !== "superadmin");
    const active = mockSubmissions.filter((s) => s.status === "active");
    const byStage = ADMIN_PIPELINE.map((p) => ({
      stage: p.stage,
      label: p.label,
      count: active.filter((s) => s.stage === p.stage).length,
    }));
    // recent activity = freshest submission notes + notification headlines
    const noteFeed = active.flatMap((s) =>
      ((s.activity_notes as any[]) || []).slice(-2).map((n) => ({
        id: n.id, who: n.user_name, role: n.user_role, text: n.note, at: n.created_at, kind: "note",
      }))
    );
    const notifFeed = mockNotifications.slice(0, 10).map((n) => ({
      id: n.id, who: n.actor_id ? userNameOf(n.actor_id) : "System", role: "system",
      text: n.title, at: n.created_at, kind: "event",
    }));
    const recent = [...noteFeed, ...notifFeed]
      .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
      .slice(0, 12);
    // v92 — the dashboard's MONEY snapshot (ADDITIVE fields, nothing above
    // changed). Revenue = the deal sheets on running placements: weekly gross
    // profit (agency margin), weekly gross pay (candidate cost) and the avg
    // GM %. pipeline_profit = the weekly GP already locked on OFFER-stage
    // deals — revenue about to start. All USD, all weekly.
    const placedAll = active.filter((s) => s.stage === "PLACED");
    const running = placedAll.filter((s) => s.deal_sheet);
    const offerSheets = active.filter((s) => s.stage === "OFFER" && s.deal_sheet);
    const revenue = {
      running_deals: running.length,
      weekly_gross_profit: running.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0),
      weekly_gross_pay: running.reduce((n, s) => n + (s.deal_sheet!.weekly_gross_pay || 0), 0),
      avg_gm: running.length
        ? Math.round((running.reduce((n, s) => n + (s.deal_sheet!.actual_gm || 0), 0) / running.length) * 10) / 10
        : 0,
      pipeline_profit: offerSheets.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0),
      offer_sheets: offerSheets.length,
    };
    // v92 — the same bucket rule the manager's dashboard uses (ADDITIVE):
    // PLACED + future start = onboarding, PLACED + started = placement,
    // everything before OFFER = still a live submission. Categories mirror the
    // recruiter's Submitted / Onboarding / Placement cards so the admin sees
    // the SAME sub-statuses, org-wide.
    const nowMs = Date.now();
    const submittedSubs = active.filter((s) => ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW"].includes(s.stage));
    const onboardingSubs = placedAll.filter((s) => s.start_date && new Date(s.start_date).getTime() > nowMs);
    const placementSubs = placedAll.filter((s) => !s.start_date || new Date(s.start_date).getTime() <= nowMs);
    const funnel = {
      submissions: {
        count: submittedSubs.length,
        categories: {
          new: submittedSubs.filter((s) => s.stage === "NEW").length,
          review: submittedSubs.filter((s) => s.stage === "REVIEW").length,
          approved: submittedSubs.filter((s) => s.stage === "APPROVED").length,
          feedback: submittedSubs.filter((s) => s.stage === "FEEDBACK").length,
          interview: submittedSubs.filter((s) => s.stage === "INTERVIEW").length,
          rejected: active.filter((s) => s.stage === "REJECTED").length,
        },
      },
      offers: {
        count: active.filter((s) => s.stage === "OFFER").length,
        clients: new Set(active.filter((s) => s.stage === "OFFER").map((s) => s.client).filter(Boolean)).size,
      },
      onboarding: {
        count: onboardingSubs.length,
        categories: {
          started_onboarding: onboardingSubs.filter((s) => (s.onboarding_stage || "started_onboarding") === "started_onboarding").length,
          bg_drug: onboardingSubs.filter((s) => s.onboarding_stage === "bg_drug").length,
          license_verification: onboardingSubs.filter((s) => s.onboarding_stage === "license_verification").length,
          not_responding: onboardingSubs.filter((s) => s.onboarding_stage === "not_responding").length,
          start_delayed: onboardingSubs.filter((s) => s.onboarding_stage === "start_delayed").length,
          ready_to_start: onboardingSubs.filter((s) => s.onboarding_stage === "ready_to_start").length,
        },
      },
      placement: {
        count: placementSubs.length,
        categories: {
          first_day: placementSubs.filter((s) => (s.placement_stage || "rebook") === "first_day").length,
          extension: placementSubs.filter((s) => s.placement_stage === "extension").length,
          terminated: placementSubs.filter((s) => s.placement_stage === "terminated").length,
          end_soon: placementSubs.filter((s) => (s.placement_stage || "") === "end_soon").length,
          completed: placementSubs.filter((s) => s.placement_stage === "completed").length,
          rebook: placementSubs.filter((s) => !["first_day", "extension", "terminated", "end_soon", "completed"].includes(s.placement_stage || "")).length,
        },
      },
    };
    // v93 — REVENUE TREND (ADDITIVE): gross profit EARNED per period, prorated
    // from the deal sheets of placements that were running inside the window —
    // weekly GP × active days / 7, capped at "now" so the current month /
    // quarter shows earned-to-date. monthly = the last 6 calendar months,
    // quarterly = Q1–Q4 of the current year.
    const gpOf = (s: Submission) => s.deal_sheet?.gross_profit || 0;
    const earnedGpBetween = (fromMs: number, toMs: number) => {
      let sum = 0;
      for (const s of placedAll) {
        if (!s.deal_sheet || !s.start_date) continue;
        const startMs = new Date(s.start_date).getTime();
        if (startMs >= toMs) continue;
        const endMs = s.end_date ? new Date(s.end_date).getTime() : toMs;
        const a = Math.max(startMs, fromMs);
        const b = Math.min(endMs, toMs, nowMs);
        if (b <= a) continue;
        sum += (gpOf(s) * (b - a)) / (DAY_MS * 7);
      }
      return Math.round(sum);
    };
    const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const chartMonthly = [5, 4, 3, 2, 1, 0].map((back) => {
      const from = new Date(nowMs);
      from.setDate(1); from.setHours(0, 0, 0, 0); from.setMonth(from.getMonth() - back);
      const to = new Date(from); to.setMonth(to.getMonth() + 1);
      return { label: MONTHS_SHORT[from.getMonth()], value: earnedGpBetween(from.getTime(), to.getTime()) };
    });
    const chartQuarterly = [0, 1, 2, 3].map((q) => {
      const y = new Date(nowMs).getFullYear();
      const from = new Date(y, q * 3, 1).getTime();
      const to = new Date(y, q * 3 + 3, 1).getTime();
      return { label: `Q${q + 1}`, value: earnedGpBetween(from, to) };
    });
    // v93 — MOMENTUM (ADDITIVE): how many submissions / offers / onboardings /
    // placements ENTERED in the selected window vs the window right before it —
    // powers the "↑ 12.4% vs last week" chips on the dashboard KPI cards.
    // Entry-date proxy until the backend tracks stage_entered_at:
    // submissions / offers / onboarding → the submission's created_at,
    // placements → the assignment start_date.
    const inRange = (t: string | null | undefined, fromMs: number, toMs: number) => {
      if (!t) return false;
      const ms = new Date(t).getTime();
      return ms >= fromMs && ms < toMs;
    };
    const momentumOf = (dates: (string | null | undefined)[], days: number) => {
      const count = dates.filter((t) => inRange(t, nowMs - days * DAY_MS, nowMs + 60000)).length;
      const prev = dates.filter((t) => inRange(t, nowMs - 2 * days * DAY_MS, nowMs - days * DAY_MS)).length;
      const pct = prev > 0 ? Math.round(((count - prev) / prev) * 1000) / 10 : count > 0 ? 100 : 0;
      return { count, prev, pct };
    };
    const revenuePeriod = {
      weekly: {
        submissions: momentumOf(active.map((s) => s.created_at), 7),
        offers: momentumOf(active.filter((s) => s.stage === "OFFER").map((s) => s.created_at), 7),
        onboarding: momentumOf(onboardingSubs.map((s) => s.created_at), 7),
        placements: momentumOf(placementSubs.map((s) => s.start_date), 7),
      },
      monthly: {
        submissions: momentumOf(active.map((s) => s.created_at), 30),
        offers: momentumOf(active.filter((s) => s.stage === "OFFER").map((s) => s.created_at), 30),
        onboarding: momentumOf(onboardingSubs.map((s) => s.created_at), 30),
        placements: momentumOf(placementSubs.map((s) => s.start_date), 30),
      },
    };
    // v159 — SUBMISSIONS TREND ("dashboard me monthly, quarterly aur submission
    // ka bhi graph dikha bhai wo daily weekly"): org-wide submissions CREATED
    // per period — daily (last 14 days), weekly (last 8 Monday-anchored
    // weeks), monthly (last 6 months), quarterly (Q1–Q4 of this year). The
    // dashboard's SubmissionsTrendCard renders these as bar charts.
    const subsTrend = {
      daily: [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((back) => {
        const from = new Date(nowMs); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - back);
        const to = new Date(from); to.setDate(to.getDate() + 1);
        return { label: `${from.getMonth() + 1}/${from.getDate()}`, value: active.filter((s) => inRange(s.created_at, from.getTime(), to.getTime())).length };
      }),
      weekly: [7, 6, 5, 4, 3, 2, 1, 0].map((back) => {
        const from = new Date(nowMs); from.setHours(0, 0, 0, 0);
        const dow = (from.getDay() + 6) % 7; // Monday = 0
        from.setDate(from.getDate() - dow - back * 7);
        const to = new Date(from); to.setDate(to.getDate() + 7);
        return { label: `${from.getMonth() + 1}/${from.getDate()}`, value: active.filter((s) => inRange(s.created_at, from.getTime(), to.getTime())).length };
      }),
      monthly: [5, 4, 3, 2, 1, 0].map((back) => {
        const from = new Date(nowMs); from.setDate(1); from.setHours(0, 0, 0, 0); from.setMonth(from.getMonth() - back);
        const to = new Date(from); to.setMonth(to.getMonth() + 1);
        return { label: MONTHS_SHORT[from.getMonth()], value: active.filter((s) => inRange(s.created_at, from.getTime(), to.getTime())).length };
      }),
      quarterly: [0, 1, 2, 3].map((q) => {
        const y = new Date(nowMs).getFullYear();
        return { label: `Q${q + 1}`, value: active.filter((s) => inRange(s.created_at, new Date(y, q * 3, 1).getTime(), new Date(y, q * 3 + 3, 1).getTime())).length };
      }),
    };
    return {
      users_total: users.length,
      users_active: users.filter((u) => u.is_active).length,
      recruiters: users.filter((u) => u.role === "recruiter").length,
      managers: users.filter((u) => u.role === "manager").length,
      admins: users.filter((u) => u.role === "admin").length,
      candidates_total: mockCandidates.length,
      jobs_total: mockJobs.length,
      jobs_open: mockJobs.filter((j) => j.status === "open").length,
      submissions_total: active.length,
      offers: active.filter((s) => s.stage === "OFFER").length,
      placements: active.filter((s) => s.stage === "PLACED").length,
      clients_total: new Set(mockJobs.map((j) => j.client).filter(Boolean)).size,
      by_stage: byStage.filter((b) => b.count > 0 || ["NEW", "OFFER", "PLACED"].includes(b.stage)),
      recent,
      // v92 — the dashboard extensions (ADDITIVE — every old field above stays)
      // v93 — revenue gains chart (monthly/quarterly) + period momentum
      revenue: { ...revenue, chart: { monthly: chartMonthly, quarterly: chartQuarterly }, period: revenuePeriod },
      funnel,
      subs_trend: subsTrend,
    };
  },

  /** v115 — ORG-WIDE Assigned Clients board data for the admin dashboard
   *  (GET /api/v1/admin/client-snapshot). The manager's
   *  /manager/dashboard.assigned_clients, org-wide. ADDITIVE. */
  clientSnapshot: () => {
    requireAdmin();
    return { clients: adminClientStats() };
  },

  /** v115 — ORG-WIDE TASK + AI FEED for the admin dashboard's Task + AI panel
   *  (GET /api/v1/admin/tasks) — the SAME panel the recruiter and manager
   *  dashboards already render. Mirrors manager.tasks() one-to-one (the same
   *  note-driven cards, the same dedupe/merge) but scoped to EVERY recruiter
   *  in the organization, not just the manager's team. The ignore + assign
   *  state (ignoredTaskKeys / mgrNoteAssigned) is SHARED on purpose: ignoring
   *  or adding a note-task in the admin console behaves identically for the
   *  manager, and vice versa. ADDITIVE — manager.tasks() is untouched. */
  tasks: () => {
    requireAdmin();
    // Every recruiter in the org (a superset of the seeded team — covers
    // admins' later Add-User hires). Ex-employees stay included: their
    // candidates and notes still exist and still need follow-up.
    const recIds = Object.values(mockUsers)
      .filter((u) => u.role === "recruiter" && !removedRecruiterIds.has(u.id))
      .map((u) => u.id);
    const impl = (mockApi.dashboard as any)._recruiterDash;
    const datas = recIds.map((id) => impl(id));
    const dedupe = <T extends { id: string }>(rows: T[]) => {
      const m = new Map<string, T>();
      rows.forEach((r) => { if (!m.has(r.id)) m.set(r.id, r); });
      return [...m.values()];
    };
    const daily_logs = dedupe(datas.flatMap((d: any) => d.daily_logs))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    // recruiter-level funnel tips don't apply to the org-wide panel either
    const mergedInsights = dedupe(datas.flatMap((d: any) => d.ai_recommendations)).filter((r: any) => r.stage !== "funnel");
    const mergedOpps = dedupe(datas.flatMap((d: any) => d.ai_opportunities)).filter((r: any) => r.stage !== "funnel");

    // One note card per org candidate in Submitted / Onboarding / Placement
    // that received a note in the last 7 days — the LATEST note, with author.
    const weekAgo = Date.now() - 7 * 86400000;
    const stageBadge: Record<string, { label: string; tone: "emerald" | "blue" | "amber" }> = {
      active: { label: "Active", tone: "emerald" },
      onboarding: { label: "Onboarding", tone: "blue" },
      submitted: { label: "Submitted", tone: "amber" },
    };
    const noteItems: any[] = [];
    recIds.forEach((rid) => {
      mockCandidates
        .filter((c) => c.assigned_recruiter_id === rid && c.status === "assigned")
        .forEach((c) => {
          const subs = mockSubmissions.filter((s) => s.candidate_id === c.id);
          const stage = candidatePipelineStage(c, subs);
          if (stage === "funnel") return; // funnel notes belong to the recruiter's own board
          const timeline = mergedTimeline(c, subs)
            .filter((t) => new Date(t.created_at).getTime() >= weekAgo)
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
          if (!timeline.length) return;
          const last = timeline[0]; // ALWAYS the newest note (same-day updates)
          const meta = stageBadge[stage];
          // Submission-stage cards start "already added" — the task really sits
          // on the owning recruiter's board; an explicit toggle wins over the default.
          const assigned = mgrNoteAssigned.has(c.id) ? mgrNoteAssigned.get(c.id)! : stage === "submitted";
          if (assigned) ensureManagerNoteTask(c, stage, last, stage === "submitted" && !mgrNoteAssigned.has(c.id));
          const excerpt = last.note.length > 88 ? `${last.note.slice(0, 85)}…` : last.note;
          noteItems.push({
            id: `mgrnote-${c.id}`,
            kind: "note_task",
            stage,
            priority: 2,
            title: `${c.first_name} ${c.last_name}`,
            subtitle: `${userNameOf(rid)}'s candidate — ${excerpt}`,
            note: last.note,
            note_author: last.author,
            note_role: last.role,
            note_at: last.created_at,
            badge: meta.label,
            badge_tone: meta.tone,
            task_key: `mgrnote:${c.id}:${last.created_at}`,
            candidate_id: c.id,
            candidate_name: `${c.first_name} ${c.last_name}`,
            specialty: c.specialty ?? null,
            email: c.email ?? null,
            phone: c.phone ?? null,
            recruiter_id: rid,
            recruiter_name: userNameOf(rid),
            assigned,
          });
        });
    });
    const visibleNotes = noteItems
      .filter((t) => !ignoredTaskKeys.has(t.task_key))
      .sort((a, b) => new Date(b.note_at).getTime() - new Date(a.note_at).getTime());
    // v160 — the dashboard task groups ("clients(koi indication), billings, fir
    // active, onboarding, offer … submitted wala mt dikhao"): SIX → FIVE groups
    // — clients · billings · active · onboarding · offer. The SUBMITTED group
    // is GONE (those cards now live only on the owning recruiter's board) and
    // the recruiters group became the AI recommendations' Make-Task cards.
    const labels: Record<string, string> = { clients: "Clients", billings: "Billings", active: "Active", onboarding: "Onboarding", offer: "Offer" };

    // v159 — the OFFER group ("offer wale"): org candidates with an ACTIVE
    // submission at the OFFER stage — candidatePipelineStage folds OFFER into
    // "submitted", so the offer cards build straight off the submissions. The
    // same note-card shape (latest note + author, ignorable) as the others.
    // v160 — every candidate card also carries its recruiter's REPORTING
    // MANAGER (the "Add to reporting manager" button's target) + the live
    // manager-assigned toggle state.
    const offerItems: any[] = [];
    mockSubmissions
      .filter((s) => s.status === "active" && s.stage === "OFFER")
      .forEach((s) => {
        const c = mockCandidates.find((x) => x.id === s.candidate_id);
        if (!c || !c.assigned_recruiter_id) return;
        const timeline = mergedTimeline(c, mockSubmissions.filter((x) => x.candidate_id === c.id))
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        const last = timeline[0];
        const rid = c.assigned_recruiter_id;
        const assigned = mgrNoteAssigned.has(c.id) ? mgrNoteAssigned.get(c.id)! : false;
        const mgrId = managerOfRecruiter(rid);
        const taskKey = `mgroffer:${c.id}:${last?.created_at || s.created_at}`;
        if (assigned) {
          ensureManagerNoteTask(c, "offer" as any, last ?? { note: "Offer pending — waiting on the client", author: "System", role: "system", created_at: s.created_at }, false);
        }
        const excerpt = last ? (last.note.length > 88 ? `${last.note.slice(0, 85)}…` : last.note) : "Offer out — waiting on the client";
        offerItems.push({
          id: `mgroffer-${c.id}`,
          kind: "note_task",
          stage: "offer",
          priority: 1,
          title: `${c.first_name} ${c.last_name}`,
          subtitle: `${userNameOf(rid)}'s candidate — ${excerpt}`,
          note: last?.note || "Offer extended — waiting on the client's response.",
          note_author: last?.author || "System",
          note_role: last?.role || "system",
          note_at: last?.created_at || s.created_at,
          badge: "Offer",
          badge_tone: "violet",
          task_key: taskKey,
          candidate_id: c.id,
          candidate_name: `${c.first_name} ${c.last_name}`,
          specialty: c.specialty ?? null,
          email: c.email ?? null,
          phone: c.phone ?? null,
          recruiter_id: rid,
          recruiter_name: userNameOf(rid),
          reporting_manager_id: mgrId,
          reporting_manager_name: mgrId ? userNameOf(mgrId) : null,
          manager_assigned: mockTasks.some((t) => t.task_key === managerTaskKey(c.id)),
          assigned,
        });
      });

    // v160 — CLIENT TRACTION ("iss client pr bahot time se sub nhi mili toh
    // traction chahiye") — one card per QUIET client (latest submission 10+
    // days old, or none despite open jobs). v160 indication: 21+ days quiet
    // flips the badge to red. AI-authored, ignorable.
    const QUIET_DAYS = 10;
    const tractionItems: any[] = [];
    const lastSubByClient = new Map<string, string>();
    mockSubmissions.forEach((s) => {
      if (!s.client) return;
      const cur = lastSubByClient.get(s.client);
      if (!cur || String(s.created_at).localeCompare(cur) > 0) lastSubByClient.set(s.client, String(s.created_at));
    });
    for (const client of new Set<string>(mockJobs.map((j) => j.client).filter(Boolean) as string[])) {
      const name = client;
      const last = lastSubByClient.get(name);
      const days = last ? daysSince(last) : null;
      if (days !== null && days < QUIET_DAYS) continue; // v160 — for-of: skip, don't return (a return exits tasks()!)
      const openJobs = mockJobs.filter((j) => j.client === name && j.status === "open").length;
      tractionItems.push({
        id: `clienttask-${name.replace(/\s+/g, "-").toLowerCase()}`,
        kind: "client_task",
        stage: "clients",
        priority: 1,
        title: name,
        subtitle: days === null
          ? `No submission yet — ${openJobs} open job${openJobs === 1 ? "" : "s"} need traction`
          : `No submission in ${days} days — traction needed on ${openJobs} open job${openJobs === 1 ? "" : "s"}`,
        note: days === null
          ? `${name} has open roles but no submissions yet — get matched candidates in front of them this week.`
          : `It's been ${days} days since ${name} saw a submission — push matched candidates this week to rebuild traction.`,
        note_author: "ARYM AI",
        note_role: "system",
        note_at: new Date().toISOString(),
        badge: "Client",
        badge_tone: days !== null && days >= 21 ? "red" : "amber",
        task_key: `clienttask:${name}`,
        candidate_id: null,
        candidate_name: name,
        specialty: null,
        email: null,
        phone: null,
        assigned: false,
      });
    }

    // v161 — BILLINGS ("billings" group) — ARYM's OWN billing ("apni billing
    // ki — ARYM ke paise — itni date ko kat jayenge"): the org's subscription
    // state straight from the billing store — (a) no card on file → setup
    // pending (the user hasn't done billing yet), (b) the NEXT CHARGE at the
    // renewal date with the exact amount, (c) a Due invoice to pay. The
    // deal-sheet cards are GONE (placement billing lives on the candidate,
    // not the admin's task list). Secondary admins without the Billing grant
    // simply get an empty group.
    let billingItems: any[] = [];
    try {
      const b = adminBillingPayload();
      const renewalLabel = new Date(b.renewal).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      const price = b.cycle === "yearly" ? b.price_yearly : b.price_monthly;
      const priceLabel = `$${Number(price).toLocaleString("en-US")}`;
      const cardBase = {
        kind: "billing_task", stage: "billings", priority: 1,
        note_author: "ARYM Billing", note_role: "system", note_at: new Date().toISOString(),
        badge: "Billing",
        candidate_id: null, candidate_name: null, specialty: null, email: null, phone: null,
        reporting_manager_id: null, reporting_manager_name: null,
        assigned: false,
      };
      if (!b.payment_method) {
        billingItems.push({
          ...cardBase,
          id: "billing-setup",
          title: "Billing not set up",
          subtitle: `No payment method on file — add one before ${renewalLabel}`,
          note: `The ${b.plan_name} plan (${b.cycle}) is active but ARYM can't cut the charge without a card on file. Add one from the Billing page before ${renewalLabel} so every seat stays live.`,
          badge_tone: "red",
          task_key: "billing:setup",
        });
      }
      billingItems.push({
        ...cardBase,
        id: "billing-charge",
        priority: 2,
        title: `Next charge — ${priceLabel} on ${renewalLabel}`,
        subtitle: `${b.plan_name} plan · ${b.cycle} — ${b.days_to_renewal} day${b.days_to_renewal === 1 ? "" : "s"} away`,
        note: b.payment_method
          ? `ARYM will cut ${priceLabel} on ${renewalLabel} for the ${b.plan_name} plan (${b.cycle}) — card on file ${b.payment_method.brand} ending ${b.payment_method.last4}.`
          : `ARYM will cut ${priceLabel} on ${renewalLabel} for the ${b.plan_name} plan (${b.cycle}) — no card on file yet, so add one first.`,
        badge_tone: b.payment_method ? "amber" : "red",
        task_key: "billing:charge",
      });
      if (b.amount_due > 0) {
        const dueCount = b.invoices.filter((i: any) => i.org_id === b.org_id && i.status === "Due").length;
        billingItems.push({
          ...cardBase,
          id: "billing-due",
          title: `Invoice due — $${Number(b.amount_due).toLocaleString("en-US")} payable`,
          subtitle: `${dueCount} ARYM invoice${dueCount === 1 ? "" : "s"} due — pay before ${renewalLabel}`,
          note: `ARYM invoiced you $${Number(b.amount_due).toLocaleString("en-US")} for the ${b.plan_name} plan — settle it before ${renewalLabel} or the workspace pauses.`,
          badge_tone: "red",
          task_key: "billing:due",
        });
      }
    } catch { /* secondary admin without the Billing grant — empty group */ }


    // v160 — candidate cards carry their recruiter's REPORTING MANAGER (the
    // "Add to reporting manager" button's target) + the live toggle state.
    const withReportingManager = (it: any) => {
      const mgrId = it.recruiter_id ? managerOfRecruiter(it.recruiter_id) : null;
      return {
        ...it,
        reporting_manager_id: mgrId,
        reporting_manager_name: mgrId ? userNameOf(mgrId) : null,
        manager_assigned: it.candidate_id ? mockTasks.some((t) => t.task_key === managerTaskKey(it.candidate_id)) : false,
      };
    };

    const offerVisible = offerItems.filter((t) => !ignoredTaskKeys.has(t.task_key));
    const tractionVisible = tractionItems.filter((t) => !ignoredTaskKeys.has(t.task_key));
    const billingVisible = billingItems.filter((t) => !ignoredTaskKeys.has(t.task_key));
    const groupItems: Record<string, any[]> = {
      clients: tractionVisible.filter((it) => it.stage === "clients"),
      billings: billingVisible,
      active: visibleNotes.filter((it) => it.stage === "active").map(withReportingManager),
      onboarding: visibleNotes.filter((it) => it.stage === "onboarding").map(withReportingManager),
      offer: offerVisible,
    };
    const task_groups = ["clients", "billings", "active", "onboarding", "offer"].map((k) => ({
      key: k,
      label: labels[k],
      count: groupItems[k].length,
      items: groupItems[k],
    }));

    return {
      task_groups,
      // v160 — org-wide insights + the team-morale rules + the ADMIN's sharper
      // rules: client-traction focus cards, manager target misses (two weeks)
      // and 3-week-quiet recruiters — the latter two with Make Task.
      ai_recommendations: [...mergedInsights, ...managerTeamInsights(recIds), ...adminAiInsights(recIds)],
      ai_opportunities: [...mergedOpps, ...managerTeamInsights(recIds), ...adminAiInsights(recIds)],
      daily_logs,
      ignored_insights: [...new Set(datas.flatMap((d: any) => d.ignored_insights))],
    };
  },

  /** v91 — ORG-WIDE PIPELINE for the admin console Pipeline page.
   *  Every active submission in the organization grouped by the 7 pipeline
   *  stages (NEW → PLACED), with candidate / job / client / recruiter info so
   *  the admin sees the whole agency's pipeline in one screen. ADDITIVE — the
   *  recruiter's scoped /submissions/pipeline endpoint is untouched.
   *  v116 — ADDITIVE per-item fields for the upgraded board: is_hot (the job's
   *  Hot flag, same source the Jobs page chips use) and gp_weekly (the deal
   *  sheet's weekly gross profit — the SAME money number the revenue hero
   *  uses, so OFFER/PLACED columns can show the GP sitting on the board).
   *  v117 — ADDITIVE: the PIPELINE MOMENTUM CARDS moved here from the admin
   *  dashboard — `cards` carries the same bucket counts + momentum the overview
   *  computes (pre-OFFER = submissions, PLACED split by start_date into
   *  onboarding / placements) PLUS the user's offers age split (< 24 hrs fresh
   *  vs > 24 hrs aging). Per-item `start_date` + `offer_entered_at` let the UI
   *  slice the board to exactly a card's candidates. */
  pipeline: () => {
    requireAdmin("view_pipeline");
    const active = mockSubmissions.filter((s) => s.status === "active");
    const recruiterOf = (candidateId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c?.assigned_recruiter_id) return null;
      const u = Object.values(mockUsers).find((x) => x.id === c.assigned_recruiter_id);
      return u ? `${u.first_name} ${u.last_name}` : null;
    };
    // v117 — when did the OFFER land? v120 — the rule moved to the MODULE-LEVEL
    // submissionOfferEnteredAt() so the Submitted list's day filter shares the
    // SAME definition (the LAST "Stage moved: … → Offer" note, falling back to
    // last_activity_at / created_at).
    const nowMs = Date.now();
    const offerEnteredAt = submissionOfferEnteredAt;
    const inRange = (t: string | null | undefined, fromMs: number, toMs: number) => {
      if (!t) return false;
      const ms = new Date(t).getTime();
      return ms >= fromMs && ms < toMs;
    };
    // the SAME momentumOf the overview uses (identical windows + rounding)
    const momentumOf = (dates: (string | null | undefined)[], days: number) => {
      const count = dates.filter((t) => inRange(t, nowMs - days * DAY_MS, nowMs + 60000)).length;
      const prev = dates.filter((t) => inRange(t, nowMs - 2 * days * DAY_MS, nowMs - days * DAY_MS)).length;
      const pct = prev > 0 ? Math.round(((count - prev) / prev) * 1000) / 10 : count > 0 ? 100 : 0;
      return { count, prev, pct };
    };
    // the SAME bucket boundaries as adminApi.overview's funnel
    const submittedSubs = active.filter((s) => ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW"].includes(s.stage));
    const offerSubs = active.filter((s) => s.stage === "OFFER");
    const placedAll = active.filter((s) => s.stage === "PLACED");
    const onboardingSubs = placedAll.filter((s) => s.start_date && new Date(s.start_date).getTime() > nowMs);
    const placementSubs = placedAll.filter((s) => !s.start_date || new Date(s.start_date).getTime() <= nowMs);
    const freshOffers = offerSubs.filter((s) => {
      const t = offerEnteredAt(s);
      return !!t && nowMs - new Date(t).getTime() < DAY_MS;
    });
    const cards = {
      submissions: {
        live: submittedSubs.length,
        // v117 — momentum scoped to the CARD'S OWN bucket (pre-offer created_at),
        // so the "N new this week" line never exceeds the live badge
        momentum: { weekly: momentumOf(submittedSubs.map((s) => s.created_at), 7), monthly: momentumOf(submittedSubs.map((s) => s.created_at), 30) },
      },
      offers: {
        live: offerSubs.length,
        fresh: freshOffers.length,
        stale: offerSubs.length - freshOffers.length,
        // v118 — ADDITIVE: the Offers card keeps the SAME momentum line the
        // original dashboard card had (offers ENTERED this week / month vs the
        // window before — offers are dated by created_at, the overview's rule).
        momentum: { weekly: momentumOf(offerSubs.map((s) => s.created_at), 7), monthly: momentumOf(offerSubs.map((s) => s.created_at), 30) },
      },
      onboarding: {
        live: onboardingSubs.length,
        momentum: { weekly: momentumOf(onboardingSubs.map((s) => s.created_at), 7), monthly: momentumOf(onboardingSubs.map((s) => s.created_at), 30) },
      },
      placements: {
        live: placementSubs.length,
        momentum: { weekly: momentumOf(placementSubs.map((s) => s.start_date), 7), monthly: momentumOf(placementSubs.map((s) => s.start_date), 30) },
      },
    };
    return {
      columns: ADMIN_PIPELINE.map((p) => {
        const items = active
          .filter((s) => s.stage === p.stage)
          .map((s) => {
            // v116 — hot flag comes from the JOB (mockJobs), money from the
            // submission's deal sheet when one has been saved.
            const job = mockJobs.find((x) => x.id === s.job_id) as { is_hot?: boolean } | undefined;
            return {
              id: s.id,
              candidate_id: s.candidate_id,
              candidate_name: s.candidate_name || "—",
              candidate_specialty: s.candidate_specialty || null,
              candidate_location: s.candidate_location || null,
              job_title: s.job_title || "—",
              job_no: s.internal_job_id ?? null,
              client: s.client || null,
              facility: s.facility || null,
              recruiter: recruiterOf(s.candidate_id),
              submitted_at: s.created_at,
              last_activity_at: s.last_activity_at,
              // v117 — ADDITIVE: the item's own stage (the column it sits in) —
              // the UI's momentum-card slices match on it.
              stage: s.stage,
              // v116 — ADDITIVE (older consumers ignore extra fields)
              is_hot: !!(job && (job as any).is_hot),
              gp_weekly: s.deal_sheet ? s.deal_sheet.gross_profit || 0 : null,
              // v117 — ADDITIVE: start_date slices PLACED into onboarding
              // (future start) vs placement (already started); offer_entered_at
              // powers the < 24 hrs / > 24 hrs offer split. Null when N/A.
              start_date: s.start_date || null,
              offer_entered_at: s.stage === "OFFER" ? offerEnteredAt(s) : null,
              // v118 — ADDITIVE: the sub-status each PLACED row carries (the
              // SAME onboarding_stage / placement_stage the recruiter's
              // Onboarding / Placement cards and the overview funnel use) —
              // powers the momentum cards' sub-rows (Ready to start / Ghosting /
              // End soon / Extension) and their click-through candidate lists.
              // Null before OFFER.
              onboarding_stage: s.onboarding_stage || null,
              placement_stage: s.placement_stage || null,
            };
          })
          .sort((a, b) => String(b.submitted_at || "").localeCompare(String(a.submitted_at || "")));
        return { stage: p.stage, label: p.label, items };
      }),
      totals: {
        total: active.length,
        placed: active.filter((s) => s.stage === "PLACED").length,
        offers: active.filter((s) => s.stage === "OFFER").length,
      },
      // v117 — ADDITIVE: the momentum-card numbers for the Pipeline page's top row
      cards,
    };
  },

  /** v160 — the admin's "Add to reporting manager" toggle on the dashboard
   *  task cards: a REAL task on that manager's board (assignee-routed — the
   *  manager's own task panel and dashboard pick it up) + a notification.
   *  Clicking the green "Added" state again removes it. */
  assignManagerTask: (candidateId: string) => {
    requireAdmin();
    const c = mockCandidates.find((x) => x.id === candidateId);
    if (!c) throw { status: 404, detail: "Candidate not found" };
    const rid = c.assigned_recruiter_id;
    if (!rid) throw { status: 400, detail: "Candidate has no recruiter" };
    const mgrId = managerOfRecruiter(rid);
    if (!mgrId) throw { status: 400, detail: "No reporting manager found" };
    ensureManagerAssignedTask(c, mgrId);
    return { success: true, assigned: true, manager_id: mgrId, manager_name: userNameOf(mgrId) };
  },

  unassignManagerTask: (candidateId: string) => {
    requireAdmin();
    const c = mockCandidates.find((x) => x.id === candidateId);
    if (!c) throw { status: 404, detail: "Candidate not found" };
    mockTasks = mockTasks.filter((t) => t.task_key !== managerTaskKey(candidateId));
    persistAssigneeTasks();
    return { success: true, assigned: false };
  },

  /** User directory with per-user workload (candidates owned, submissions).
   *  v127 — ADDITIVE fields: is_secondary_admin (promoted from the Team page),
   *  auth_revoked_at (authorization revoked) and — for managers —
   *  team_recruiter_ids (the recruiters sitting under them). */
  listUsers: () => {
    requireAdmin("view_team_directory");
    // v89 — the platform superadmin never appears in an org's user directory
    return Object.values(mockUsers).filter((u) => u.role !== "superadmin").map((u) => {
      const owned = mockCandidates.filter((c) => c.assigned_recruiter_id === u.id).length;
      const subs = mockSubmissions.filter((s) => {
        const owner = mockCandidates.find((c) => c.id === s.candidate_id);
        return owner?.assigned_recruiter_id === u.id;
      }).length;
      return {
        id: u.id, email: u.email,
        first_name: u.first_name, last_name: u.last_name,
        name: `${u.first_name} ${u.last_name}`,
        role: u.role, is_active: u.is_active,
        organization_name: u.organization_name,
        candidates_owned: owned,
        submissions: subs,
        // v127 — ADDITIVE (older consumers ignore the extra fields)
        is_secondary_admin: secondaryAdminIds.has(u.id),
        auth_revoked_at: revokedAuthAt[u.id] || null,
        ...(u.role === "manager" ? { team_recruiter_ids: [...(MANAGER_ASSIGNMENTS[u.id] || [])] } : {}),
        // v133 — MANAGER ASSIGNED CLIENTS ("manager ko assigned clients bhi
        // de"): the client names the manager drives + the GM tile data — the
        // SAME weekly_gm the Assigned Clients board computes, summed over
        // exactly those clients. A manager with no clients carries none.
        ...(u.role === "manager"
          ? {
              client_ids: [...(MANAGER_CLIENTS[u.id] || [])],
              assigned_clients: (() => {
                const ids = MANAGER_CLIENTS[u.id] || [];
                const stats = adminClientStats().filter((c) => ids.includes(c.client));
                return {
                  count: ids.length,
                  gm_weekly: stats.reduce((n, c) => n + (c.weekly_gm || 0), 0),
                  // v135 — "manager me har client ka alag se gm dikha with
                  // names": the row renders ONE tile PER client from this list
                  items: stats.map((c) => ({ name: c.client, gm_weekly: c.weekly_gm || 0 })),
                };
              })(),
            }
          : {}),
        // v128 — the user's weekly targets (recruiting family: GM $k · subs ·
        // placements · calls; managers: their own GM $k · placements bar).
        // v129 — every factor OPTIONAL: a user with no targets set simply
        // carries none, and PERSONAL permission overrides ride along.
        // v131 — a secondary admin carries NO targets whatever their base
        // role ("uska koi target nhi hona chahiye") — none are emitted.
        ...(!secondaryAdminIds.has(u.id)
          ? isRecruitingRole(u.role) ? { targets: recruiterTargetsOf(u.id) } : u.role === "manager" ? { targets: managerTargetsOf(u.id) } : {}
          : {}),
        ...(USER_PERM_OVERRIDES[u.id] ? { permissions: { ...USER_PERM_OVERRIDES[u.id] } } : {}),
      };
    });
  },

  /** Add a workspace user. v129 — the Team page's Add-member dialog offers
   *  EVERY role (recruiter · senior recruiter · team lead · manager ·
   *  secondary admin — "admins nhi secondary admins add kr") and asks for the
   *  optional weekly targets in the same dialog. A "secondary_admin" is stored
   *  as a recruiter wearing the secondary-admin badge (the delegated powers
   *  come from the secondary_admin permission matrix). */
  createUser: (body: { email?: string; first_name?: string; last_name?: string; role?: string; targets?: Record<string, unknown>; period?: string }) => {
    requireAdmin("view_team_directory");
    const email = String(body.email || "").toLowerCase().trim();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw { status: 400, detail: "A valid email is required" };
    if (!body.first_name?.trim()) throw { status: 400, detail: "First name is required" };
    // v134 — "employee" joins the list ("employee ka bhi neeche dikhana
    // sabse better me"): a plain staff account — no targets, no team, no
    // tiles; the directory lists them in the Employees section at the bottom.
    const role = String(body.role || "recruiter");
    if (!["recruiter", "team_lead", "senior_recruiter", "manager", "secondary_admin", "employee"].includes(role))
      throw { status: 400, detail: "Role must be recruiter, team lead, senior recruiter, manager, secondary admin or employee" };
    if (mockUsers[email]) throw { status: 409, detail: "A user with this email already exists" };
    const storedRole = role === "secondary_admin" ? "recruiter" : role;
    const id = `user-${uid()}`;
    mockUsers[email] = {
      id,
      email,
      first_name: body.first_name!.trim(),
      last_name: (body.last_name || "").trim(),
      role: storedRole,
      organization_id: ORG_ID,
      organization_name: "Demo Healthcare Staffing",
      is_active: true,
    };
    if (role === "secondary_admin") secondaryAdminIds.add(id);
    // v133 — the target BASIS rides along ("gm per month krna h"): monthly or
    // weekly, defaulting to weekly. Everything else stays untouched.
    if (body.period === "monthly") TARGET_PERIODS[id] = "monthly";
    // v129 — optional weekly targets straight from the Add-member dialog:
    // only the factors the admin actually filled get stored (sab optional).
    const t = body.targets || {};
    const num = (v: unknown) => {
      if (v == null || v === "") return undefined;
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n < 0) throw { status: 400, detail: "Targets must be numbers ≥ 0" };
      return n;
    };
    if (role === "secondary_admin") {
      // v131 — a secondary admin carries no targets, whatever was typed
    } else if (isRecruitingRole(storedRole)) {
      const rt: UserTargets = {};
      for (const k of ["gm_k", "subs", "placements", "calls"] as const) {
        const v = num(t[k]);
        if (v !== undefined) rt[k] = v;
      }
      if (Object.keys(rt).length) RECRUITER_TARGETS[id] = rt;
    } else if (storedRole === "manager") {
      const mt: { gm_k?: number; placements?: number } = {};
      for (const k of ["gm_k", "placements"] as const) {
        const v = num(t[k]);
        if (v !== undefined) mt[k] = v;
      }
      if (Object.keys(mt).length) MANAGER_TARGETS[id] = mt;
    }
    pushAdminAudit("user_added", "users", `${body.first_name!.trim()}${body.last_name ? ` ${body.last_name.trim()}` : ""} added as ${role.replace(/_/g, " ")}`);
    return { ...mockUsers[email] };
  },

  /** Activate / deactivate a user (an admin can never lock themselves out) */
  setUserActive: (email: string, isActive: boolean) => {
    requireAdmin("view_team_directory");
    const u = mockUsers[email.toLowerCase()];
    if (!u) throw { status: 404, detail: "User not found" };
    if (!isActive && u.id === _currentUserId) throw { status: 409, detail: "You cannot deactivate your own account" };
    u.is_active = isActive;
    pushAdminAudit(isActive ? "user_activated" : "user_deactivated", "users", `${u.first_name} ${u.last_name} ${isActive ? "activated" : "deactivated"}`);
    return { ...u };
  },

  /* ---- v127 — TEAM DIRECTORY POWERS (ADDITIVE) ---- */

  /** v127 — Assign / unassign a recruiter under a manager (Team page).
   *  v130 — a recruiter sits in ONE manager's team ("recruiters ko duplicate
   *  mt krna"): assigning them to a manager MOVES them out of every other
   *  manager's team first. The response carries the full assignments map so
   *  the UI can repaint every manager row instantly. */
  teamAssignRecruiter: (managerId: string, recruiterId: string, assign: boolean) => {
    requireAdmin("view_team_directory");
    const mgr = Object.values(mockUsers).find((x) => x.id === managerId && x.role === "manager");
    if (!mgr) throw { status: 404, detail: "Manager not found" };
    // v129 — the whole recruiting family (recruiter · team lead · senior
    // recruiter) can sit under a manager
    const rec = Object.values(mockUsers).find((x) => x.id === recruiterId && isRecruitingRole(x.role));
    if (!rec) throw { status: 404, detail: "Recruiter not found" };
    // v131 — a secondary admin can never join a manager's team
    if (secondaryAdminIds.has(recruiterId)) throw { status: 409, detail: "A secondary admin is not a recruiter — they can't join a manager's team" };
    // v130 — single membership: pull the recruiter out of every OTHER team first
    let movedFrom: string | null = null;
    if (assign) {
      for (const [mid, ids] of Object.entries(MANAGER_ASSIGNMENTS)) {
        if (mid === managerId) continue;
        const at = ids.indexOf(recruiterId);
        if (at !== -1) {
          ids.splice(at, 1);
          movedFrom = mid;
        }
      }
    }
    const list = MANAGER_ASSIGNMENTS[managerId] || (MANAGER_ASSIGNMENTS[managerId] = []);
    const at = list.indexOf(recruiterId);
    if (assign && at === -1) list.push(recruiterId);
    if (!assign && at !== -1) list.splice(at, 1);
    const prevMgr = movedFrom ? Object.values(mockUsers).find((x) => x.id === movedFrom) : null;
    pushAdminAudit(assign ? "recruiter_assigned" : "recruiter_unassigned", "users",
      prevMgr
        ? `${rec.first_name} ${rec.last_name} moved from ${prevMgr.first_name} ${prevMgr.last_name}'s team to ${mgr.first_name} ${mgr.last_name}'s team`
        : `${rec.first_name} ${rec.last_name} ${assign ? "assigned to" : "removed from"} ${mgr.first_name} ${mgr.last_name}'s team`);
    return {
      manager_id: managerId,
      recruiter_ids: [...list],
      // v130 — the moved-from manager id (null = fresh assign) + every
      // manager's current list so no row can go stale
      moved_from: movedFrom,
      assignments: Object.fromEntries(Object.entries(MANAGER_ASSIGNMENTS).map(([k, v]) => [k, [...v]])),
    };
  },

  /** v127 — Password reset: mock sends a reset link (audit-trailed). */
  userResetPassword: (email: string) => {
    requireAdmin("view_team_directory");
    const u = mockUsers[email.toLowerCase()];
    if (!u) throw { status: 404, detail: "User not found" };
    pushAdminAudit("password_reset", "users", `Password reset link sent to ${u.email}`);
    return { success: true, email: u.email };
  },

  /** v127 — Revoke authorization: every session for this user is killed
   *  (mock flag + audit). body.restore re-issues access. */
  userRevokeAuth: (email: string, restore?: boolean) => {
    requireAdmin("view_team_directory");
    const u = mockUsers[email.toLowerCase()];
    if (!u) throw { status: 404, detail: "User not found" };
    if (restore) {
      delete revokedAuthAt[u.id];
      pushAdminAudit("authorization_restored", "users", `Authorization restored for ${u.email}`);
      return { success: true, email: u.email, auth_revoked_at: null };
    }
    const at = new Date().toISOString();
    revokedAuthAt[u.id] = at;
    pushAdminAudit("authorization_revoked", "users", `Authorization revoked for ${u.email} — all sessions signed out`);
    return { success: true, email: u.email, auth_revoked_at: at };
  },

  /** v127 — Promote / demote a SECONDARY ADMIN (delegated admin powers).
   *  v131 — promotion also ENDS the person's manager-team membership (a
   *  secondary admin is not a recruiter — "secondary admin recruiter nhi
   *  hoga obviously") and drops any stored weekly targets ("uska koi target
   *  nhi hona chahiye"). */
  userSetSecondaryAdmin: (email: string, enabled: boolean) => {
    requireAdmin("view_team_directory");
    const u = mockUsers[email.toLowerCase()];
    if (!u) throw { status: 404, detail: "User not found" };
    if (u.id === _currentUserId && !enabled) throw { status: 409, detail: "You cannot remove your own admin powers" };
    if (enabled) {
      secondaryAdminIds.add(u.id);
      for (const ids of Object.values(MANAGER_ASSIGNMENTS)) {
        const at = ids.indexOf(u.id);
        if (at !== -1) ids.splice(at, 1);
      }
      delete RECRUITER_TARGETS[u.id];
      delete MANAGER_TARGETS[u.id];
    } else secondaryAdminIds.delete(u.id);
    pushAdminAudit(enabled ? "secondary_admin_granted" : "secondary_admin_revoked", "users",
      `${u.first_name} ${u.last_name} ${enabled ? "promoted to" : "removed as"} secondary admin`);
    return { success: true, email: u.email, is_secondary_admin: enabled };
  },

  /** v128 — set a user's WEEKLY TARGETS from the Team page's settings dialog.
   *  Recruiters carry GM $k/wk · subs/wk · placements/wk · calls/wk; a manager
   *  carries his OWN bar (team GM $k/wk + placements/wk) — his recruiters'
   *  individual targets arrive as one PATCH per user from the same dialog.
   *  v129 — EVERY factor is OPTIONAL ("sab optional h"): only the keys the
   *  admin actually filled arrive here, and the stored set is REPLACED — so a
   *  cleared factor simply stops being tracked. */
  userSetTargets: (userId: string, targets: { gm_k?: number; subs?: number; placements?: number; calls?: number }, period?: string) => {
    requireAdmin("view_team_directory");
    const u = Object.values(mockUsers).find((x) => x.id === userId);
    if (!u) throw { status: 404, detail: "User not found" };
    // v131 — a secondary admin carries no targets ("uska koi target nhi")
    if (secondaryAdminIds.has(u.id)) throw { status: 409, detail: "A secondary admin carries no weekly targets" };
    // v133 — the BASIS rides the same PATCH ("target monthly or weekly basis
    // pr target changes hoinge"): monthly or weekly, stored apart from the
    // factor numbers so a cleared factor never drops the basis.
    if (period === "monthly" || period === "weekly") TARGET_PERIODS[u.id] = period;
    const pick = (v: unknown, label: string) => {
      if (v == null || v === "") return undefined;
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n < 0) throw { status: 400, detail: `${label} must be a number ≥ 0` };
      return n;
    };
    const auditLine = (t: Record<string, number | undefined>, who: string) => {
      const parts = [
        t.gm_k != null ? `GM $${t.gm_k}k` : null,
        t.subs != null ? `${t.subs} subs` : null,
        t.placements != null ? `${t.placements} placements` : null,
        t.calls != null ? `${t.calls} calls` : null,
      ].filter(Boolean);
      pushAdminAudit("targets_updated", "users", `Weekly targets set for ${who} — ${parts.length ? parts.join(" · ") : "all factors cleared (optional)"}`);
    };
    if (isRecruitingRole(u.role)) {
      const t: UserTargets = {
        gm_k: pick(targets.gm_k, "GM target"),
        subs: pick(targets.subs, "Submissions target"),
        placements: pick(targets.placements, "Placements target"),
        calls: pick(targets.calls, "Calls target"),
      };
      RECRUITER_TARGETS[u.id] = t;
      auditLine(t, `${u.first_name} ${u.last_name}`);
      return { user_id: u.id, targets: { ...t, period: targetPeriodOf(u.id) } };
    }
    if (u.role === "manager") {
      const t: { gm_k?: number; placements?: number } = {
        gm_k: pick(targets.gm_k, "GM target"),
        placements: pick(targets.placements, "Placements target"),
      };
      MANAGER_TARGETS[u.id] = t;
      auditLine(t, `manager ${u.first_name} ${u.last_name}`);
      return { user_id: u.id, targets: { ...t, period: targetPeriodOf(u.id) } };
    }
    throw { status: 400, detail: "Targets are set for recruiters and managers" };
  },

  /** v134 — PAGE-LEVEL TARGET BASIS ("add member ke bagal me chahiye weekly
   *  or monthly"): the Team page header's Weekly/Monthly pills flip the basis
   *  for EVERY target-carrying user in one PATCH — managers, their teams and
  *  the top-level recruiters. Secondary admins carry no targets, employees
   *  neither — both are skipped. */
  targetsSetBasis: (period: string) => {
    requireAdmin("view_team_directory");
    if (period !== "weekly" && period !== "monthly") throw { status: 400, detail: "Period must be weekly or monthly" };
    let updated = 0;
    for (const u of Object.values(mockUsers)) {
      if (u.role === "superadmin" || u.role === "employee") continue;
      if (secondaryAdminIds.has(u.id)) continue;
      if (isRecruitingRole(u.role) || u.role === "manager") {
        TARGET_PERIODS[u.id] = period;
        updated += 1;
      }
    }
    pushAdminAudit("target_basis_changed", "users", `Target basis set to ${period} for ${updated} user${updated === 1 ? "" : "s"}`);
    return { period, updated };
  },

  /** v133 — MANAGER ASSIGNED CLIENTS ("manager ko assigned clients bhi de —
   *  tile me GM in assigned client"): SET the full client list for one
   *  manager (the dialog saves the whole ticked set in one PATCH). The GM
   *  tile on the manager's row reads the SAME weekly_gm the Assigned Clients
   *  board computes, summed over exactly these clients. */
  teamAssignClients: (managerId: string, clientIds: string[]) => {
    requireAdmin("view_team_directory");
    const mgr = Object.values(mockUsers).find((x) => x.id === managerId && x.role === "manager");
    if (!mgr) throw { status: 404, detail: "Manager not found" };
    if (secondaryAdminIds.has(managerId)) throw { status: 409, detail: "A secondary admin does not carry assigned clients" };
    const clean = [...new Set((clientIds || []).map((c) => String(c).trim()).filter(Boolean))];
    MANAGER_CLIENTS[managerId] = clean;
    const stats = adminClientStats().filter((c) => clean.includes(c.client));
    const assigned = { count: clean.length, gm_weekly: stats.reduce((n, c) => n + (c.weekly_gm || 0), 0) };
    pushAdminAudit("manager_clients_updated", "users", `${mgr.first_name} ${mgr.last_name} assigned ${clean.length ? `${clean.length} client${clean.length === 1 ? "" : "s"} — ${clean.join(", ")}` : "no clients"}`);
    return { manager_id: managerId, client_ids: clean, assigned_clients: assigned };
  },

  /** v129 — per-person PERMISSION override (Team page → row menu →
   *  Permissions — "manager ko permission dena"): one switch = one PATCH.
   *  The role matrix stays the base; this person's override wins.
   *  v138 — TAB-LEVEL grants: `key` also accepts a LIST of keys (the tab
   *  dialog flips every key a tab rides on in one save — Jobs carries
   *  view_jobs + create_job + edit_job, Candidates add/edit_candidate…). */
  userSetPermission: (userId: string, key: string | string[], enabled: boolean) => {
    requireAdmin("view_team_directory");
    const u = Object.values(mockUsers).find((x) => x.id === userId);
    if (!u) throw { status: 404, detail: "User not found" };
    const keys = Array.isArray(key) ? key : [key];
    if (!keys.length) throw { status: 400, detail: "No permission keys supplied" };
    const map = USER_PERM_OVERRIDES[u.id] || (USER_PERM_OVERRIDES[u.id] = {});
    for (const k of keys) map[k] = enabled;
    pushAdminAudit("user_permission_changed", "permissions", `${u.first_name} ${u.last_name} — ${keys.map((k) => k.replace(/_/g, " ")).join(", ")} ${enabled ? "enabled" : "disabled"} (personal override)`);
    return { user_id: u.id, keys, enabled };
  },

  /** Per-client rollup: jobs, submissions + which coversheet form is attached */
  clients: () => {
    requireAdmin("view_clients");
    const map = new Map<string, { client: string; client_id: string | null; jobs: number; open_jobs: number; submissions: number; coversheet: { file_name: string; uploaded_at: string; uploaded_by: string; fillable: boolean } | null }>();
    for (const j of mockJobs) {
      const name = j.client || j.facility || "Unassigned";
      if (!map.has(name)) map.set(name, { client: name, client_id: j.client_id || null, jobs: 0, open_jobs: 0, submissions: 0, coversheet: null });
      const row = map.get(name)!;
      row.jobs += 1;
      if (j.status === "open") row.open_jobs += 1;
    }
    for (const s of mockSubmissions) {
      if (s.status !== "active") continue;
      const j = mockJobs.find((x) => x.id === s.job_id);
      const name = j?.client || j?.facility || null;
      if (name && map.has(name)) map.get(name)!.submissions += 1;
    }
    for (const row of map.values()) {
      const cs = clientCoversheets.get(row.client);
      if (cs) row.coversheet = { file_name: cs.file_name, uploaded_at: cs.uploaded_at, uploaded_by: cs.uploaded_by, fillable: Boolean(cs.url || cs.data_url) };
    }
    return [...map.values()].sort((a, b) => b.jobs - a.jobs);
  },

  // ==================== v87 — REPORTS ====================
  // Org-wide performance report: totals, stage funnel, 8-week submission
  // trend, per-recruiter performance and per-client breakdown. READ-ONLY —
  // built entirely from the existing mock submissions / jobs / candidates.
  reports: (params: { period?: string; recruiter_id?: string; manager_id?: string; client?: string; job_id?: string; stage?: string } = {}) => {
    requireAdmin("view_reports");

    /* ==================== v142 — REPORTS UPGRADE (ADDITIVE) ====================
     * The v87 contract (totals · funnel · by_stage · weeks · per_recruiter ·
     * per_client) is PRESERVED — same key names, same shapes, and with NO
     * period/filters the numbers match v87 exactly (all-time lens). On top:
     *   · period windows  — today | weekly (Mon–Sun) | monthly | quarterly |
     *     all — LOCAL calendar boundaries (the mock API runs in the browser
     *     realm, so the browser timezone IS the agency clock, the same clock
     *     every other date label in the app formats with). Previous period =
     *     the immediately preceding equivalent window.
     *   · filters — recruiter / manager / client / job / stage, enforced
     *     SERVER-side; the same lens applies to every section.
     *   · viewer scope — admin/superadmin/secondary admin/employee see the
     *     org; a manager sees their assigned team; a plain recruiter sees
     *     their own performance (requireAdmin still gates the tab itself).
     *   · financial gating — money fields ride the EXISTING view_deal_sheets
     *     permission: when it is off, the API strips GM/spread/bill-rate data
     *     (never trust the UI alone).
     *   · honest metrics — every number is derived from EXISTING records
     *     (submissions, deal sheets, contact logs, notes, jobs, targets);
     *     anything the data cannot support is listed in `not_tracked`, never
     *     invented. Counting rules mirror the Teams/Manager views
     *     (recruiterActivity: contact logs land on the candidate's funnel
     *     owner; placements are dated by start_date).
     * ======================================================================== */

    // ---- period windows (local calendar math) ----
    type PeriodKey = "today" | "weekly" | "monthly" | "quarterly" | "all";
    const PERIOD_KEYS: PeriodKey[] = ["today", "weekly", "monthly", "quarterly", "all"];
    const periodKey: PeriodKey = PERIOD_KEYS.includes(params.period as PeriodKey) ? (params.period as PeriodKey) : "all";
    const isAll = periodKey === "all";
    const day0 = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
    const monday0 = (d: Date) => { const x = day0(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }; // Monday
    const month0 = (d: Date) => { const x = day0(d); x.setDate(1); return x; };
    const quarter0 = (d: Date) => { const x = month0(d); x.setMonth(Math.floor(x.getMonth() / 3) * 3); return x; };
    const fdl = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const fdly = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const nowD = new Date();
    const endMs = nowD.getTime();
    let startMs: number | null = null;
    let prevStartMs: number | null = null;
    let prevEndMs: number | null = null;
    let label = "All time";
    let prevLabel: string | null = null;
    if (periodKey === "today") {
      const s = day0(nowD); const ps = day0(new Date(s.getTime() - DAY_MS));
      startMs = s.getTime(); prevStartMs = ps.getTime(); prevEndMs = s.getTime();
      label = fdly(s); prevLabel = fdly(ps);
    } else if (periodKey === "weekly") {
      const s = monday0(nowD); const ps = new Date(s.getTime() - 7 * DAY_MS);
      startMs = s.getTime(); prevStartMs = ps.getTime(); prevEndMs = s.getTime();
      label = `${fdl(s)} – ${fdl(nowD)}, ${nowD.getFullYear()}`;
      prevLabel = `${fdl(ps)} – ${fdl(new Date(s.getTime() - DAY_MS))}, ${ps.getFullYear()}`;
    } else if (periodKey === "monthly") {
      const s = month0(nowD); const ps = month0(new Date(s.getTime() - DAY_MS));
      startMs = s.getTime(); prevStartMs = ps.getTime(); prevEndMs = s.getTime();
      label = nowD.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      prevLabel = ps.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    } else if (periodKey === "quarterly") {
      const s = quarter0(nowD); const ps = quarter0(new Date(s.getTime() - DAY_MS));
      startMs = s.getTime(); prevStartMs = ps.getTime(); prevEndMs = s.getTime();
      const q = (d: Date) => `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
      label = q(nowD); prevLabel = q(ps);
    }
    const inWin = (iso: string | null | undefined, s: number | null, e: number) => {
      if (!iso) return false;
      const t = new Date(iso).getTime();
      return (s == null || t >= s) && t <= e;
    };
    const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
    const deltaPct = (cur: number, prev: number | null): number | null =>
      prev != null && prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
    const daysSince = (iso?: string | null) => (iso ? Math.floor((endMs - new Date(iso).getTime()) / DAY_MS) : null);

    // ---- viewer scope (server-side; the UI gets the same answer) ----
    const viewerId = _currentUserId || ADMIN_ID;
    const viewer = Object.values(mockUsers).find((u) => u.id === viewerId) || null;
    const viewerBaseRole = viewer?.role || "recruiter";
    const viewerIsSecondary = secondaryAdminIds.has(viewerId);
    let scopeIds: string[] | null = null;
    let scope_note = "Org-wide";
    if (!viewerIsSecondary && viewerBaseRole === "manager") {
      const team = [...(MANAGER_ASSIGNMENTS[viewerId] || [])];
      scopeIds = team.length ? team : [viewerId];
      scope_note = `Team scope — ${userNameOf(viewerId)}'s recruiters`;
    } else if (!viewerIsSecondary && viewerBaseRole === "recruiter") {
      scopeIds = [viewerId];
      scope_note = "Own performance";
    }
    const inScope = (userId: string | null | undefined) => !scopeIds || (!!userId && scopeIds.includes(userId));

    // ---- ownership + grouping maps (existing records only — no new tracking) ----
    const ownerOfCand = new Map<string, string | null>(mockCandidates.map((c) => [c.id, c.assigned_recruiter_id || null] as [string, string | null]));
    const ownerOfSub = new Map<string, string | null>(mockSubmissions.map((s) => [s.id, ownerOfCand.get(s.candidate_id) || null] as [string, string | null]));
    const managerOfRecruiter = new Map<string, string>();
    Object.entries(MANAGER_ASSIGNMENTS).forEach(([m, ids]) => ids.forEach((id) => { if (!managerOfRecruiter.has(id)) managerOfRecruiter.set(id, m); }));
    const jobById = new Map<string, Job>(mockJobs.map((j) => [j.id, j] as [string, Job]));
    const clientKeyOf = (s: Submission) => {
      const j = jobById.get(s.job_id);
      return (s.client || j?.client || j?.facility || "Unassigned").trim() || "Unassigned";
    };

    // ---- filters (server-side, same lens everywhere) ----
    const fRecruiter = params.recruiter_id || null;
    const fManager = params.manager_id || null;
    const fClient = params.client || null;
    const fJob = params.job_id || null;
    const fStage = params.stage || null;
    const subPasses = (s: Submission) => {
      if (!inScope(ownerOfSub.get(s.id))) return false;
      if (fRecruiter && ownerOfSub.get(s.id) !== fRecruiter) return false;
      if (fManager) {
        const owner = ownerOfSub.get(s.id);
        if (!owner || managerOfRecruiter.get(owner) !== fManager) return false;
      }
      if (fJob && s.job_id !== fJob) return false;
      if (fStage && s.stage !== fStage) return false;
      if (fClient && clientKeyOf(s) !== fClient) return false;
      return true;
    };

    // ---- base sets ----
    // EVENTS lens: submissions created inside the selected window (status
    // active — the same set rule the v87 funnel counts; withdrawn submissions
    // drop out of active and are reported separately in pipeline.withdrawals).
    const curSubs = mockSubmissions.filter((s) => s.status === "active" && inWin(s.created_at, startMs, endMs) && subPasses(s));
    const prevSubs = prevStartMs != null
      ? mockSubmissions.filter((s) => s.status === "active" && inWin(s.created_at, prevStartMs, prevEndMs!) && subPasses(s))
      : [];
    // PLACEMENT events: dated by start_date (the rule the Teams/Manager views
    // use) with created_at as fallback for placements that never recorded one.
    const placementEvent = (s: Submission, sMs: number | null, eMs: number) =>
      s.status === "active" && s.stage === "PLACED" && (inWin(s.start_date, sMs, eMs) || (!s.start_date && inWin(s.created_at, sMs, eMs)));
    const curPlacements = mockSubmissions.filter((s) => placementEvent(s, startMs, endMs) && subPasses(s));
    const prevPlacements = prevStartMs != null ? mockSubmissions.filter((s) => placementEvent(s, prevStartMs, prevEndMs!) && subPasses(s)) : [];
    // SNAPSHOT lens: the live pipeline right now (ageing, pending, run rates).
    const activeNow = mockSubmissions.filter((s) => s.status === "active" && subPasses(s));
    // All-status events (for the 8-week trend — the v87 rule: every submission created).
    const trendSubs = mockSubmissions.filter((s) => subPasses(s));
    // Deal sheets SAVED in the window (gross spread locked in the period).
    const curSheets = activeNow.filter((s) => s.deal_sheet && inWin(s.deal_sheet_saved_at || s.created_at, startMs, endMs));
    const prevSheets = prevStartMs != null
      ? activeNow.filter((s) => s.deal_sheet && inWin(s.deal_sheet_saved_at || s.created_at, prevStartMs, prevEndMs!))
      : [];

    // ---- funnel math (v87 formulas, on the period set) ----
    const reachedIn = (set: Submission[], stage: string) => set.filter((s) => s.stage === stage).length;
    const reachedSet = (set: Submission[], stages: string[]) => set.filter((s) => stages.includes(s.stage)).length;
    const funnelBase = isAll ? activeNow : curSubs;
    // parity: with no period the v87 snapshot numbers fall out naturally —
    // "Placements" for a bounded period = placements STARTED in the window
    // (the recorded start event), never mixed with the snapshot.
    const placedCount = isAll ? reachedIn(activeNow, "PLACED") : curPlacements.length;
    const curReachedInterviewAll = reachedSet(isAll ? activeNow : curSubs, ["INTERVIEW", "OFFER", "PLACED"]);
    const curReachedOfferAll = reachedSet(isAll ? activeNow : curSubs, ["OFFER", "PLACED"]);
    const prevReachedInterview = reachedSet(prevSubs, ["INTERVIEW", "OFFER", "PLACED"]);
    const prevReachedOffer = reachedSet(prevSubs, ["OFFER", "PLACED"]);

    // ---- 8-week trends (v87 anchor math, on the filtered set) ----
    const WEEK_MS = 7 * 86400000;
    const weeks: { week_start: string; count: number }[] = [];
    const placementsWeeks: { week_start: string; count: number }[] = [];
    for (let i = 7; i >= 0; i--) {
      const wEnd = endMs - i * WEEK_MS;
      const wStart = wEnd - WEEK_MS;
      weeks.push({ week_start: new Date(wStart).toISOString(), count: trendSubs.filter((s) => { const t = new Date(s.created_at).getTime(); return t > wStart && t <= wEnd; }).length });
      placementsWeeks.push({
        week_start: new Date(wStart).toISOString(),
        count: mockSubmissions.filter((s) => placementEvent(s, wStart, wEnd) && subPasses(s)).length,
      });
    }

    // v146 — GRANULARITY-AWARE trend buckets for the submissions report charts:
    // Today / Weekly chip → the last 14 days per day, Monthly chip → trailing
    // 12 weeks per week, Quarterly chip → trailing 12 months per month. The
    // v87 `weeks` / `placements_weeks` 8-week arrays stay untouched for parity.
    const trendGranularity: "day" | "week" | "month" = periodKey === "quarterly" ? "month" : periodKey === "monthly" ? "week" : "day";
    const bucketPush = (sub: { bucket: string; count: number }[], pl: { bucket: string; count: number }[], sMs: number, eMs: number, bucket: string) => {
      sub.push({ bucket, count: trendSubs.filter((s) => inWin(s.created_at, sMs, eMs)).length });
      pl.push({ bucket, count: mockSubmissions.filter((s) => placementEvent(s, sMs, eMs) && subPasses(s)).length });
    };
    const trendBucketsSub: { bucket: string; count: number }[] = [];
    const trendBucketsPl: { bucket: string; count: number }[] = [];
    if (trendGranularity === "day") {
      for (let i = 13; i >= 0; i--) {
        const d = day0(new Date(endMs - i * DAY_MS));
        bucketPush(trendBucketsSub, trendBucketsPl, d.getTime(), d.getTime() + DAY_MS, d.toISOString());
      }
    } else if (trendGranularity === "week") {
      for (let i = 11; i >= 0; i--) {
        const wS = monday0(new Date(endMs - i * 7 * DAY_MS));
        bucketPush(trendBucketsSub, trendBucketsPl, wS.getTime(), wS.getTime() + 7 * DAY_MS, wS.toISOString());
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const mS = month0(nowD);
        mS.setMonth(mS.getMonth() - i);
        bucketPush(trendBucketsSub, trendBucketsPl, mS.getTime(), new Date(mS.getFullYear(), mS.getMonth() + 1, 1).getTime(), mS.toISOString());
      }
    }
    const trend_buckets = {
      granularity: trendGranularity,
      note: trendGranularity === "day" ? "Last 14 days, per day" : trendGranularity === "week" ? "Trailing 12 weeks (Monday-anchored), per week" : "Trailing 12 months, per month",
      submissions: trendBucketsSub,
      placements: trendBucketsPl,
    };

    // ---- recruiter universe + per-window row builder ----
    const recruiterUniverse = Object.values(mockUsers).filter(
      (u) => u.role !== "superadmin" && (u.role === "recruiter" || u.role === "manager" || isRecruitingRole(u.role)),
    );
    const periodDays = startMs == null ? null : Math.max(1, Math.ceil((endMs - startMs) / DAY_MS));
    // target scaling: weekly-basis targets spread over window days /7; monthly /30.
    // Every bounded period gets a prorated slice (window days ÷ 7 or ÷ 30).
    const scaleTargets = (t: { gm_k?: number; subs?: number; placements?: number; calls?: number } | undefined, days: number | null, basis: "weekly" | "monthly") => {
      if (!t || days == null) return { gm_k: null as number | null, subs: null as number | null, placements: null as number | null, calls: null as number | null };
      const k = basis === "weekly" ? days / 7 : days / 30;
      const sc = (v?: number) => (v == null ? null : Math.round(v * k * 10) / 10);
      return { gm_k: sc(t.gm_k), subs: sc(t.subs), placements: sc(t.placements), calls: sc(t.calls) };
    };
    const recruiterWindowRow = (u: { id: string; role: string; first_name: string; last_name: string }, sMs: number | null, eMs: number, isCurrent: boolean) => {
      const owned = mockCandidates.filter((c) => c.assigned_recruiter_id === u.id);
      const ownedIds = new Set(owned.map((c) => c.id));
      // v142 — the SAME filter lens (stage / client / job / scope) as every other section
      const subsAll = mockSubmissions.filter((s) => s.status === "active" && ownedIds.has(s.candidate_id) && subPasses(s));
      const subsWin = subsAll.filter((s) => inWin(s.created_at, sMs, eMs));
      const placedAll = subsAll.filter((s) => s.stage === "PLACED");
      const placements = sMs == null
        ? placedAll.length // all-time lens — the v87 snapshot rule
        : placedAll.filter((s) => inWin(s.start_date, sMs, eMs) || (!s.start_date && inWin(s.created_at, sMs, eMs))).length;
      const sheetsWin = subsAll.filter((s) => s.deal_sheet && inWin(s.deal_sheet_saved_at || s.created_at, sMs, eMs));
      const gmProfit = sMs == null
        ? subsAll.reduce((n, s) => n + (s.deal_sheet?.gross_profit || 0), 0)
        : sheetsWin.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0);
      // Outreach — the SAME counting rule as the Teams/Manager recruiterActivity
      // view: contact logs on the recruiter's own candidates, windowed.
      let calls = 0, emails = 0, sms = 0, notes = 0;
      owned.forEach((c) => {
        ((c as any).contact_logs || []).forEach((l: any) => {
          if (!inWin(l.created_at, sMs, eMs)) return;
          if (l.method === "call") calls += 1;
          else if (l.method === "sms") sms += 1;
          else if (l.method === "email") emails += 1;
          else if (l.method === "note") notes += 1;
        });
      });
      const targets = RECRUITER_TARGETS[u.id];
      const basis = targetPeriodOf(u.id);
      const scaled = scaleTargets(targets, sMs == null ? null : Math.max(1, Math.ceil((eMs - sMs) / DAY_MS)), basis);
      const reached = subsWin.filter((s) => ["INTERVIEW", "OFFER", "PLACED"].includes(s.stage)).length;
      return {
        id: u.id,
        name: `${u.first_name} ${u.last_name}`,
        role: u.role,
        candidates: ownedIds.size,
        candidates_sourced: owned.filter((c) => inWin((c as any).created_at, sMs, eMs)).length,
        submissions: subsWin.length,
        interviews: subsWin.filter((s) => s.stage === "INTERVIEW").length,
        offers: subsWin.filter((s) => s.stage === "OFFER").length,
        placements,
        gm_profit: Math.round(gmProfit),
        gm_run_rate: Math.round(placedAll.filter((s) => !s.start_date || new Date(s.start_date).getTime() <= endMs).reduce((n, s) => n + (s.deal_sheet?.gross_profit || 0), 0)),
        calls, emails, sms, notes,
        funnel_added: owned.filter((c) => inWin((c as any).funnel_added_at, sMs, eMs)).length,
        dealsheets_saved: sheetsWin.length,
        conv_sub_interview: pctOf(reached, subsWin.length),
        targets: { basis, period_days: sMs == null ? null : Math.max(1, Math.ceil((eMs - sMs) / DAY_MS)), ...scaled },
        target_actuals: { gm_k: Math.round(gmProfit / 1000 * 10) / 10, subs: subsWin.length, placements, calls },
        is_current: isCurrent,
      };
    };
    const perRecruiter = recruiterUniverse
      .filter((u) => inScope(u.id) && (!fRecruiter || u.id === fRecruiter) && (!fManager || managerOfRecruiter.get(u.id) === fManager))
      .map((u) => {
        const cur = recruiterWindowRow(u, startMs, endMs, true);
        const prev = prevStartMs != null ? recruiterWindowRow(u, prevStartMs, prevEndMs!, false) : null;
        return {
          ...cur,
          prev: prev ? { submissions: prev.submissions, placements: prev.placements, gm_profit: prev.gm_profit, calls: prev.calls, emails: prev.emails, sms: prev.sms, notes: prev.notes } : null,
          delta: prev ? {
            submissions: deltaPct(cur.submissions, prev.submissions),
            placements: deltaPct(cur.placements, prev.placements),
            gm_profit: deltaPct(cur.gm_profit, prev.gm_profit),
            calls: deltaPct(cur.calls, prev.calls),
          } : null,
        };
      })
      .sort((a, b) => b.submissions - a.submissions || b.placements - a.placements);

    // ---- per-client breakdown (v87 key rule + additive comparison columns) ----
    const clientMap = new Map<string, { client: string; jobs: number; open_jobs: number; submissions: number; interviews: number; offers: number; placements: number; gm_hours: number; gm_profit_active: number; weekly_gm: number; spread_saved: number; start_days: number[]; sheets_saved: number }>();
    for (const j of mockJobs) {
      const name = j.client || j.facility || "Unassigned";
      if (!clientMap.has(name)) clientMap.set(name, { client: name, jobs: 0, open_jobs: 0, submissions: 0, interviews: 0, offers: 0, placements: 0, gm_hours: 0, gm_profit_active: 0, weekly_gm: 0, spread_saved: 0, start_days: [], sheets_saved: 0 });
      const row = clientMap.get(name)!;
      row.jobs += 1;
      if (j.status === "open") row.open_jobs += 1;
    }
    for (const s of activeNow) {
      const name = clientKeyOf(s);
      const row = clientMap.get(name);
      if (!row) continue;
      if (inWin(s.created_at, startMs, endMs)) {
        row.submissions += 1;
        if (s.stage === "INTERVIEW") row.interviews += 1;
        if (s.stage === "OFFER") row.offers += 1;
      }
      if (s.stage === "PLACED" && (isAll ? true : (inWin(s.start_date, startMs, endMs) || (!s.start_date && inWin(s.created_at, startMs, endMs))))) row.placements += 1;
      if (s.deal_sheet) {
        row.gm_profit_active += s.deal_sheet.gross_profit || 0;
        row.gm_hours += s.deal_sheet.guaranteed_hours || 0;
        const started = s.start_date ? new Date(s.start_date).getTime() <= endMs : false;
        if (s.stage === "PLACED" && started) row.weekly_gm += s.deal_sheet.gross_profit || 0;
        if (inWin(s.deal_sheet_saved_at || s.created_at, startMs, endMs)) { row.spread_saved += s.deal_sheet.gross_profit || 0; row.sheets_saved += 1; }
      }
      if (s.stage === "PLACED" && s.start_date && new Date(s.start_date).getTime() <= endMs) {
        const d = Math.max(0, (new Date(s.start_date).getTime() - new Date(s.created_at).getTime()) / DAY_MS);
        row.start_days.push(Math.round(d));
      }
    }
    const prevClientCounts = new Map<string, { submissions: number; placements: number }>();
    for (const s of prevSubs) {
      const name = clientKeyOf(s);
      if (!prevClientCounts.has(name)) prevClientCounts.set(name, { submissions: 0, placements: 0 });
      prevClientCounts.get(name)!.submissions += 1;
    }
    for (const s of prevPlacements) {
      const name = clientKeyOf(s);
      if (prevClientCounts.has(name)) prevClientCounts.get(name)!.placements += 1;
    }
    const perClient = [...clientMap.values()]
      .map((c) => {
        const prev = prevClientCounts.get(c.client) || null;
        return {
          client: c.client,
          jobs: c.jobs,
          open_jobs: c.open_jobs,
          submissions: c.submissions,
          interviews: c.interviews,
          offers: c.offers,
          placements: c.placements,
          gm_hr: c.gm_hours > 0 ? Math.round((c.gm_profit_active / c.gm_hours) * 100) / 100 : null,
          weekly_gm: Math.round(c.weekly_gm),
          spread_saved: Math.round(c.spread_saved),
          fill_rate_pct: pctOf(c.placements, c.jobs),
          avg_days_to_start: c.start_days.length ? Math.round((c.start_days.reduce((a, b) => a + b, 0) / c.start_days.length) * 10) / 10 : null,
          prev: prev ? { submissions: prev.submissions, placements: prev.placements } : null,
          delta: prev ? { submissions: deltaPct(c.submissions, prev.submissions), placements: deltaPct(c.placements, prev.placements) } : null,
        };
      })
      .sort((a, b) => b.submissions - a.submissions || b.jobs - a.jobs);

    // ---- managers section (existing MANAGER_ASSIGNMENTS + MANAGER_TARGETS) ----
    const approvalHoursOf = (s: Submission): number | null => {
      const note = ((s.activity_notes as any[]) || []).find((n) => /approved/i.test(String(n.note || "")) && /account manager|am approved|approved by/i.test(String(n.note || "")));
      if (!note) return null;
      const h = (new Date(note.created_at).getTime() - new Date(s.created_at).getTime()) / 3600000;
      return h >= 0 ? Math.round(h * 10) / 10 : null;
    };
    const managersScope = scopeIds
      ? (viewerBaseRole === "manager" ? [viewerId] : [])
      : Object.keys(MANAGER_ASSIGNMENTS);
    const managers = managersScope
      .filter((mid) => {
        if (fManager) return mid === fManager;
        const m = Object.values(mockUsers).find((u) => u.id === mid);
        return !!m && m.is_active !== false;
      })
      .map((mid) => {
        const teamIds = MANAGER_ASSIGNMENTS[mid] || [];
        const teamRows = perRecruiter.filter((r) => teamIds.includes(r.id));
        const teamSubs = curSubs.filter((s) => teamIds.includes(ownerOfSub.get(s.id) || ""));
        const teamPlacements = curPlacements.filter((s) => teamIds.includes(ownerOfSub.get(s.id) || ""));
        const teamSheets = curSheets.filter((s) => teamIds.includes(ownerOfSub.get(s.id) || ""));
        const activeTeam = activeNow.filter((s) => teamIds.includes(ownerOfSub.get(s.id) || ""));
        const tat = teamSubs.map(approvalHoursOf).filter((h): h is number => h != null);
        const mt = MANAGER_TARGETS[mid];
        const basis = targetPeriodOf(mid);
        const mScaled = scaleTargets(mt, periodDays, basis);
        const gmK = Math.round((teamSheets.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0) / 1000) * 10) / 10;
        return {
          id: mid,
          name: userNameOf(mid),
          recruiters_count: teamIds.length,
          team_submissions: teamSubs.length,
          team_interviews: teamSubs.filter((s) => s.stage === "INTERVIEW").length,
          team_offers: teamSubs.filter((s) => s.stage === "OFFER").length,
          team_placements_started: teamPlacements.length,
          team_gm_saved: Math.round(teamSheets.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0)),
          team_gm_run_rate: Math.round(activeTeam.filter((s) => s.stage === "PLACED" && (!s.start_date || new Date(s.start_date).getTime() <= endMs)).reduce((n, s) => n + (s.deal_sheet?.gross_profit || 0), 0)),
          targets: { basis, gm_k: mScaled.gm_k, placements: mScaled.placements },
          target_actuals: { gm_k: gmK, placements: teamPlacements.length },
          gm_achievement_pct: mScaled.gm_k ? Math.round((gmK / mScaled.gm_k) * 100) : null,
          placements_achievement_pct: mScaled.placements ? Math.round((teamPlacements.length / mScaled.placements) * 100) : null,
          avg_approval_hours: tat.length ? Math.round((tat.reduce((a, b) => a + b, 0) / tat.length) * 10) / 10 : null,
          approvals_recorded: tat.length,
          ageing_over_14d: activeTeam.filter((s) => {
            const d = daysSince((s.last_activity_at || s.updated_at || s.created_at) as string);
            return d != null && d > 14;
          }).length,
          members: teamRows.map((r) => ({ id: r.id, name: r.name, submissions: r.submissions, placements: r.placements, gm_profit: r.gm_profit, calls: r.calls })),
        };
      });

    // ---- jobs section (existing job records; honest about what is not tracked) ----
    const jobsInWin = mockJobs.filter((j) => inWin(j.created_at, startMs, endMs) && (!fClient || (j.client || j.facility || "Unassigned") === fClient) && (!fJob || j.id === fJob));
    const jobsUpdated = mockJobs.filter((j) => j.created_at && new Date(j.created_at).getTime() < (startMs ?? 0) && inWin(j.updated_at, startMs, endMs) && (!fClient || (j.client || j.facility || "Unassigned") === fClient));
    const openJobs = mockJobs.filter((j) => j.status === "open" || j.status === "reopened");
    const jobsFilled = mockJobs.filter((j) => activeNow.some((s) => s.job_id === j.id && s.stage === "PLACED"));
    const jobsUnassigned = openJobs.filter((j) => !((j as any).assigned_to || []).length && !((j as any).assigned_names || []).length);
    const subsByJob = new Map<string, Submission[]>();
    for (const s of activeNow) {
      if (!subsByJob.has(s.job_id)) subsByJob.set(s.job_id, []);
      subsByJob.get(s.job_id)!.push(s);
    }
    const openNoSubs = openJobs.filter((j) => !(subsByJob.get(j.id) || []).length);
    const openSubsNoInterview = openJobs.filter((j) => {
      const set = subsByJob.get(j.id) || [];
      return set.length > 0 && !set.some((s) => ["INTERVIEW", "OFFER", "PLACED"].includes(s.stage));
    });
    const firstSubDays: number[] = [];
    for (const s of curSubs) {
      const j = jobById.get(s.job_id);
      if (!j) continue;
      firstSubDays.push(Math.max(0, Math.round((new Date(s.created_at).getTime() - new Date(j.created_at).getTime()) / DAY_MS)));
    }
    const startedDays = curPlacements
      .filter((s) => s.start_date)
      .map((s) => Math.max(0, Math.round((new Date(s.start_date as string).getTime() - new Date(s.created_at).getTime()) / DAY_MS)));

    // ---- pipeline section (snapshot ageing + period conversions + outcomes) ----
    const pipelineStages = ADMIN_PIPELINE.map((p) => {
      const set = activeNow.filter((s) => s.stage === p.stage);
      const ages = set.map((s) => daysSince((s.last_activity_at || s.updated_at || s.created_at) as string) || 0);
      return {
        stage: p.stage,
        label: p.label,
        count: set.length,
        avg_days_idle: ages.length ? Math.round((ages.reduce((a, b) => a + b, 0) / ages.length) * 10) / 10 : null,
        over_7d: ages.filter((a) => a > 7).length,
        over_14d: ages.filter((a) => a > 14).length,
        over_30d: ages.filter((a) => a > 30).length,
      };
    });
    const rejectedNow = activeNow.filter((s) => s.stage === "REJECTED");
    const rejectedPeriod = curSubs.filter((s) => s.stage === "REJECTED");
    const rejectionReasons = (() => {
      const counts = new Map<string, number>();
      rejectedPeriod.forEach((s) => {
        const notes = ((s.activity_notes as any[]) || []);
        const last = [...notes].reverse().find((n) => /pass|reject|not a fit|withdrew/i.test(String(n.note || "")));
        const reason = last ? String(last.note).slice(0, 120) : "Reason not recorded";
        counts.set(reason, (counts.get(reason) || 0) + 1);
      });
      return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 5);
    })();
    const withdrawnNow = mockSubmissions.filter((s) => s.status === "withdrawn" && subPasses(s));
    const withdrawnPeriod = withdrawnNow.filter((s) => inWin(s.created_at, startMs, endMs));
    const withdrawalReasons = (() => {
      const counts = new Map<string, number>();
      withdrawnPeriod.forEach((s) => {
        const notes = ((s.activity_notes as any[]) || []);
        const last = [...notes].reverse().find((n) => /withdraw/i.test(String(n.note || "")));
        const reason = last ? String(last.note).replace(/^.*—\s*/i, "").slice(0, 120) || "Withdrawn" : "Reason not recorded";
        counts.set(reason, (counts.get(reason) || 0) + 1);
      });
      return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 5);
    })();
    const pendingApprovals = activeNow.filter((s) => ["NEW", "REVIEW"].includes(s.stage));
    const pendingFeedback = activeNow.filter((s) => s.stage === "FEEDBACK");
    const tatAll = curSubs.map(approvalHoursOf).filter((h): h is number => h != null);

    // ---- activity section (existing contact logs + records; Teams/Manager rule) ----
    const scopedRecruiters = perRecruiter;
    const activityTotals = scopedRecruiters.reduce(
      (acc, r) => ({ calls: acc.calls + r.calls, emails: acc.emails + r.emails, sms: acc.sms + r.sms, notes: acc.notes + r.notes, funnel_added: acc.funnel_added + r.funnel_added, submissions: acc.submissions + r.submissions, dealsheets: acc.dealsheets + r.dealsheets_saved }),
      { calls: 0, emails: 0, sms: 0, notes: 0, funnel_added: 0, submissions: 0, dealsheets: 0 },
    );
    const candidatesAdded = mockCandidates.filter((c) => inScope(c.assigned_recruiter_id) && (!fRecruiter || c.assigned_recruiter_id === fRecruiter) && inWin((c as any).created_at, startMs, endMs)).length;
    const tasksOpen = mockTasks.filter((t) => inScope(ownerOfCand.get(t.candidate_id) || null)).length;
    const activityDays = periodDays ?? Math.ceil((endMs - new Date(Math.min(...mockActivities.map((a) => new Date(a.created_at).getTime()), endMs)).getTime()) / DAY_MS);
    const activityTrend: { bucket: string; calls: number; emails: number; sms: number; notes: number }[] = [];
    {
      const useWeekBuckets = (activityDays ?? 0) > 31;
      const span = activityDays ?? 56;
      for (let i = Math.min(span, 92); i >= 0; i -= useWeekBuckets ? 7 : 1) {
        const bEnd = endMs - i * DAY_MS;
        const bStart = bEnd - (useWeekBuckets ? 7 * DAY_MS : DAY_MS);
        const bucket = { bucket: new Date(bStart).toISOString(), calls: 0, emails: 0, sms: 0, notes: 0 };
        mockCandidates.forEach((c) => {
          if (!inScope(c.assigned_recruiter_id)) return;
          ((c as any).contact_logs || []).forEach((l: any) => {
            const t = new Date(l.created_at).getTime();
            if (t > bStart && t <= bEnd) {
              if (l.method === "call") bucket.calls += 1;
              else if (l.method === "email") bucket.emails += 1;
              else if (l.method === "sms") bucket.sms += 1;
              else if (l.method === "note") bucket.notes += 1;
            }
          });
        });
        activityTrend.push(bucket);
      }
    }

    // ---- financial section (gated by the EXISTING view_deal_sheets permission) ----
    const financialsAllowed = !!viewer && viewer.is_active !== false && effectiveUserPerms(viewer)["view_deal_sheets"] === true;
    const runRateSheets = activeNow.filter((s) => s.deal_sheet && s.stage === "PLACED" && (!s.start_date || new Date(s.start_date).getTime() <= endMs));
    const negMargin = runRateSheets.filter((s) => (s.deal_sheet!.actual_gm || 0) < 0 || (s.deal_sheet!.gross_profit || 0) < 0)
      .map((s) => ({ candidate: s.candidate_name, client: clientKeyOf(s), job: s.job_title, gm_pct: s.deal_sheet!.actual_gm, gross_profit_weekly: s.deal_sheet!.gross_profit }));
    const missingFin = activeNow.filter((s) => !s.deal_sheet || !s.deal_sheet.bill_rate);
    const groupSheets = (keyOf: (s: Submission) => string | null) => {
      const m = new Map<string, { key: string; saved: number; run_rate: number; gm_sum: number; sheets: number }>();
      const touch = (k: string) => { if (!m.has(k)) m.set(k, { key: k, saved: 0, run_rate: 0, gm_sum: 0, sheets: 0 }); return m.get(k)!; };
      curSheets.forEach((s) => { const k = keyOf(s); if (k) { const row = touch(k); row.saved += s.deal_sheet!.gross_profit || 0; row.gm_sum += s.deal_sheet!.actual_gm || 0; row.sheets += 1; } });
      runRateSheets.forEach((s) => { const k = keyOf(s); if (k) { const row = touch(k); row.run_rate += s.deal_sheet!.gross_profit || 0; } });
      return [...m.values()].map((r) => ({ key: r.key, spread_saved: Math.round(r.saved), weekly_run_rate: Math.round(r.run_rate), gm_pct: r.sheets ? Math.round((r.gm_sum / r.sheets) * 10) / 10 : null, sheets_saved: r.sheets })).sort((a, b) => b.spread_saved - a.spread_saved || b.weekly_run_rate - a.weekly_run_rate);
    };

    // ---- assemble ----
    const gmRunRate = Math.round(runRateSheets.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0));
    const allSheetsGm = activeNow.filter((s) => s.deal_sheet);
    const avgGmAll = allSheetsGm.length ? Math.round((allSheetsGm.reduce((n, s) => n + (s.deal_sheet!.actual_gm || 0), 0) / allSheetsGm.length) * 10) / 10 : 0;
    const gmProfitAll = Math.round(allSheetsGm.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0));
    const curSheetsGm = Math.round(curSheets.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0));
    const prevSheetsGm = Math.round(prevSheets.reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0));
    // v142 — money masking: a viewer without the Deal Sheets (financial)
    // permission gets ZEROS in the shared totals (the v87 shape stays intact)
    // — the amounts never leave the API. The financial section carries the note.
    const totalsGm = financialsAllowed ? gmProfitAll : 0;
    const totalsAvgGm = financialsAllowed ? avgGmAll : 0;
    const totalsSpreadSaved = financialsAllowed ? curSheetsGm : 0;
    const totalsSpreadPrev = prevStartMs != null ? (financialsAllowed ? prevSheetsGm : 0) : null;
    const totalsSpreadDelta = prevStartMs != null ? (financialsAllowed ? deltaPct(curSheetsGm, prevSheetsGm) : null) : null;
    const outreachTotal = activityTotals.calls + activityTotals.emails + activityTotals.sms;

    /* ---- v143 — TOP STAT CARDS: event-dated funnel metrics + fallouts + money ----
     * The user's card row (Submissions · Interviews · Offers · Placements ·
     * Fallouts · GM/hr · Revenue/wk · Clients · Active recruiters), every card
     * carrying an ABSOLUTE +/- delta against the immediately preceding
     * equivalent window (green up / red down; fallouts invert — a rise is BAD).
     * Dating rule (the deepest the EXISTING records support — nothing new is
     * tracked): stage moves are dated by the auto timeline notes updateStage()
     * writes ("Stage moved: X → Y"), AM approvals additionally by the dated
     * approval notes ("Approved by account manager …"). Without such a note the
     * metric falls back to submissions CREATED in the window that have since
     * reached the stage — the same proxy the funnel and offer-age cards use.
     * Fallouts scan ALL statuses (a ghosted / withdrawn candidate has LEFT the
     * active set — that is the whole point), the funnel-lens cards scan the
     * active set for parity with the v87 counting rules. */
    const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stageMoveDateOf = (s: Submission, labels: string[]): string | null => {
      const re = new RegExp(`→\\s*(?:${labels.map(escRe).join("|")})\\s*$`);
      const dates = ((s.activity_notes as any[]) || [])
        .filter((n) => re.test(String(n.note || "")))
        .map((n) => String(n.created_at || ""))
        .filter(Boolean)
        .sort();
      return dates.length ? dates[dates.length - 1] : null;
    };
    const approvalNoteDateOf = (s: Submission): string | null => {
      const dates = ((s.activity_notes as any[]) || [])
        .filter((n) => /approved by account manager|am approved|→ externally submitted/i.test(String(n.note || "")))
        .map((n) => String(n.created_at || ""))
        .filter(Boolean)
        .sort();
      return dates.length ? dates[dates.length - 1] : null;
    };
    const EXT_REACHED = ["APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"];
    const INT_REACHED = ["INTERVIEW", "OFFER", "PLACED"];
    const OFFER_REACHED = ["OFFER", "PLACED"];
    const eventSubsActive = mockSubmissions.filter((s) => s.status === "active" && subPasses(s));
    const eventSubsAll = mockSubmissions.filter((s) => subPasses(s));
    const datedOrCreated = (s: Submission, dated: string | null, stages: string[], sMs: number | null, eMs: number) =>
      dated ? inWin(dated, sMs, eMs) : stages.includes(s.stage) && inWin(s.created_at, sMs, eMs);
    const extApprovedIn = (sMs: number | null, eMs: number) =>
      eventSubsActive.filter((s) => datedOrCreated(s, approvalNoteDateOf(s), EXT_REACHED, sMs, eMs)).length;
    const interviewsInWin = (sMs: number | null, eMs: number) =>
      eventSubsActive.filter((s) => datedOrCreated(s, stageMoveDateOf(s, ["Interview"]), INT_REACHED, sMs, eMs)).length;
    const offersInWin = (sMs: number | null, eMs: number) =>
      eventSubsActive.filter((s) => datedOrCreated(s, stageMoveDateOf(s, ["Offer"]) || (OFFER_REACHED.includes(s.stage) ? submissionOfferEnteredAt(s) : null), OFFER_REACHED, sMs, eMs)).length;
    // FALLOUTS (the user's "back out" — renamed: ghosted · withdrew · lost to another
    // offer · client-rejected · terminated). Each event is dated by its own timeline
    // note; the candidate counts ONCE per window even with several events.
    const falloutEventsOf = (s: Submission): { date: string; kind: string }[] => {
      const evts: { date: string; kind: string }[] = [];
      ((s.activity_notes as any[]) || []).forEach((n) => {
        const txt = String(n.note || "");
        const at = String(n.created_at || "");
        if (!at) return;
        if (/candidate ghosted/i.test(txt)) evts.push({ date: at, kind: "ghosted" });
        else if (/submission withdrawn/i.test(txt)) evts.push({ date: at, kind: "withdrawn" });
        else if (/accepted another offer/i.test(txt)) evts.push({ date: at, kind: "lost_to_offer" });
      });
      const rej = stageMoveDateOf(s, ["Rejected"]);
      if (rej) evts.push({ date: rej, kind: "rejected" });
      if (s.placement_stage === "terminated") {
        const ended = (s as any).placement_ended_at || s.end_date;
        if (ended) evts.push({ date: ended, kind: "terminated" });
      }
      return evts;
    };
    const falloutWindow = (sMs: number | null, eMs: number) => {
      const parts = { rejected: 0, withdrawn: 0, ghosted: 0, lost_to_offer: 0, terminated: 0 };
      const subs = new Set<string>();
      eventSubsAll.forEach((s) => {
        const hit = falloutEventsOf(s).filter((e) => inWin(e.date, sMs, eMs));
        if (hit.length) {
          subs.add(s.id);
          hit.forEach((e) => { (parts as any)[e.kind] += 1; });
        }
      });
      return { count: subs.size, parts };
    };
    // MONEY cards — from the period's saved deal sheets only (gated upstream)
    const gmHrOf = (set: Submission[]) => {
      const h = set.reduce((n, s) => n + (s.deal_sheet?.guaranteed_hours || 0), 0);
      const g = set.reduce((n, s) => n + (s.deal_sheet?.gross_profit || 0), 0);
      return h > 0 ? Math.round((g / h) * 100) / 100 : null;
    };
    const billingsOf = (set: Submission[]) =>
      Math.round(set.reduce((n, s) => n + (s.deal_sheet ? (s.deal_sheet.bill_rate || 0) * (s.deal_sheet.guaranteed_hours || 0) : 0), 0));
    // SNAPSHOT cards — clients (first job in window = the client appeared) and
    // recruiters (the audit log's dated user_added entries are the only record
    // of when a team member joined)
    const firstJobAt = new Map<string, number>();
    mockJobs.forEach((j) => {
      const name = (j.client || j.facility || "Unassigned").trim() || "Unassigned";
      const tms = j.created_at ? new Date(j.created_at).getTime() : NaN;
      if (Number.isNaN(tms)) return;
      const cur = firstJobAt.get(name);
      if (cur == null || tms < cur) firstJobAt.set(name, tms);
    });
    const newClientsIn = (sMs: number | null, eMs: number) => (sMs == null ? 0 : [...firstJobAt.values()].filter((t) => t >= sMs && t <= eMs).length);
    const recruiterAddsIn = (sMs: number | null, eMs: number) =>
      ADMIN_AUDIT.filter((a) => a.action === "user_added" && /added as (recruiter|manager|secondary admin)/i.test(a.text) && inWin(a.at, sMs, eMs)).length;
    const cards = {
      submissions_ext: {
        cur: extApprovedIn(startMs, endMs),
        prev: prevStartMs != null ? extApprovedIn(prevStartMs, prevEndMs!) : null,
      },
      interviews: {
        cur: interviewsInWin(startMs, endMs),
        prev: prevStartMs != null ? interviewsInWin(prevStartMs, prevEndMs!) : null,
      },
      offers: {
        cur: offersInWin(startMs, endMs),
        prev: prevStartMs != null ? offersInWin(prevStartMs, prevEndMs!) : null,
      },
      placements: { cur: isAll ? placedCount : curPlacements.length, prev: prevStartMs != null ? prevPlacements.length : null },
      fallouts: {
        cur: falloutWindow(startMs, endMs),
        prev: prevStartMs != null ? falloutWindow(prevStartMs, prevEndMs!) : null,
      },
      gm_hr: {
        cur: financialsAllowed ? gmHrOf(curSheets) : null,
        prev: prevStartMs != null && financialsAllowed ? gmHrOf(prevSheets) : null,
      },
      revenue_wk: {
        cur: financialsAllowed ? billingsOf(curSheets) : null,
        prev: prevStartMs != null && financialsAllowed ? billingsOf(prevSheets) : null,
      },
      clients: {
        total: clientMap.size,
        new_in_period: newClientsIn(startMs, endMs),
        new_prev: prevStartMs != null ? newClientsIn(prevStartMs, prevEndMs!) : null,
      },
      recruiters: {
        total: recruiterUniverse.filter((u) => inScope(u.id)).length,
        added_in_period: recruiterAddsIn(startMs, endMs),
        added_prev: prevStartMs != null ? recruiterAddsIn(prevStartMs, prevEndMs!) : null,
      },
    };
    const cardsNote =
      "Card math — Submissions: AM-approved & sent to the client (Externally Submitted stage and beyond). Interviews / Offers: candidates who ENTERED that stage in the window — dated by the stage-move timeline notes, falling back to submissions created in the window that have since reached the stage. Placements: recorded start dates in the window. Fallouts: distinct candidates with a negative exit in the window (client rejection · withdrawal · ghosted · lost to another offer · terminated assignment), dated by their own timeline notes. GM / hr and Revenue / wk: the deal sheets saved in the window (revenue is ESTIMATED billing = bill rate × guaranteed hours — not recognised revenue, not net profit). Clients / Active recruiters: live counts; the delta is the window's net adds (client's first job / the audit log's user-added entries). Every card compares against the immediately preceding equivalent window.";

    /* ---- v144 — MONTHLY FUNNEL REPORT (the Recruiter / Manager report tabs) ----
     * The user's own monthly report sheet, rebuilt from live records: one row
     * per month (trailing 12, newest first) + a Grand Total — Total external
     * submissions · Offers received · Offers accepted · Backout (candidate /
     * process / client) · Total starts · GP $ · Early terminations · Assignments
     * completed · Total ends · TOA · Incentive. HISTORICAL LOG lens: ALL
     * statuses (a submission approved in June and rejected in July is still a
     * June submission — the cards' active-only lens would erase history). Every
     * event is dated by the deepest record that exists: approval / stage-move /
     * offer-accepted timeline notes, start_date, placement_ended_at — with the
     * created-in-month fallback the funnel already uses. Backout · Process and
     * TOA are NOT tracked by the system — the columns ship null (rendered as —)
     * instead of invented numbers; Incentive lives in payroll, not the ATS.
     * GP $ = deal sheets SAVED that month (gross spread, not net profit) and is
     * null SERVER-side without the Deal Sheets permission. */
    const offerAcceptDateOf = (s: Submission): string | null => {
      const dates = ((s.activity_notes as any[]) || [])
        .filter((n) => /offer accepted|→ placed/i.test(String(n.note || "")))
        .map((n) => String(n.created_at || ""))
        .filter(Boolean)
        .sort();
      return dates.length ? dates[dates.length - 1] : null;
    };
    const monthlyEventSubs = mockSubmissions.filter((s) => subPasses(s));
    // v146 — the sheet builder is now GRANULARITY-FREE: one counting pass over a
    // [sMs, eMs) window + a caller-supplied key/label. Monthly / weekly / quarterly
    // logs all run the EXACT same math, so the period chips can drive the
    // recruiter / manager report table ("har report me weekly, monthly quarterly
    // report dikhani h") without duplicating a single formula.
    const sheetRowFor = (sMs: number, eMs: number, key: string, label: string) => {
      const cnt = (pred: (s: Submission) => boolean) => monthlyEventSubs.filter(pred).length;
      const ext = cnt((s) => datedOrCreated(s, approvalNoteDateOf(s), EXT_REACHED, sMs, eMs));
      const off = cnt((s) => datedOrCreated(s, stageMoveDateOf(s, ["Offer"]) || (OFFER_REACHED.includes(s.stage) ? submissionOfferEnteredAt(s) : null), OFFER_REACHED, sMs, eMs));
      const acc = cnt((s) => datedOrCreated(s, offerAcceptDateOf(s), ["PLACED"], sMs, eMs));
      let boCand = 0, boClient = 0;
      monthlyEventSubs.forEach((s) => {
        falloutEventsOf(s).forEach((e) => {
          if (!inWin(e.date, sMs, eMs)) return;
          if (e.kind === "withdrawn" || e.kind === "ghosted" || e.kind === "lost_to_offer") boCand += 1;
          else if (e.kind === "rejected") boClient += 1;
          // terminated is an ASSIGNMENT end — it belongs to Early Termination, not a backout column
        });
      });
      const starts = cnt((s) => s.stage === "PLACED" && (inWin(s.start_date, sMs, eMs) || (!s.start_date && inWin(s.created_at, sMs, eMs))));
      const gp = financialsAllowed
        ? Math.round(monthlyEventSubs.filter((s) => s.deal_sheet && inWin(s.deal_sheet_saved_at || s.created_at, sMs, eMs)).reduce((n, s) => n + (s.deal_sheet!.gross_profit || 0), 0) * 100) / 100
        : null;
      let term = 0, done = 0;
      monthlyEventSubs.forEach((s) => {
        const d = (s as any).placement_ended_at || s.end_date;
        if (!d || !inWin(d, sMs, eMs)) return;
        if (s.placement_stage === "terminated") term += 1;
        else if (s.placement_stage === "completed") done += 1;
      });
      return {
        key,
        label,
        ext_submissions: ext,
        offers_received: off,
        offers_accepted: acc,
        backout_candidate: boCand,
        backout_process: null as number | null,
        backout_client: boClient,
        total_starts: starts,
        gp,
        early_term: term,
        completed: done,
        total_ends: term + done,
        toa: null as number | null,
        incentive: null as number | null,
      };
    };
    const monthlyWindow = (i: number) => {
      const d = month0(nowD); // day-1 anchor — setMonth is safe across months
      d.setMonth(d.getMonth() - i);
      return { y: d.getFullYear(), m: d.getMonth(), sMs: d.getTime(), eMs: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
    };
    const monthlyRowFor = (w: { y: number; m: number; sMs: number; eMs: number }) =>
      sheetRowFor(w.sMs, w.eMs, `${w.y}-${String(w.m + 1).padStart(2, "0")}`, new Date(w.y, w.m, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" }).replace(" ", "-"));
    const monthlyRows = Array.from({ length: 12 }, (_, idx) => monthlyRowFor(monthlyWindow(idx))); // idx 0 = current month (newest first)
    // v146 — WEEKLY log: trailing 12 Monday-anchored weeks; QUARTERLY log:
    // trailing 8 calendar quarters. Newest first, same sheet columns.
    const weeklyWindow = (i: number) => {
      const s = monday0(nowD);
      s.setDate(s.getDate() - 7 * i);
      return { sMs: s.getTime(), eMs: s.getTime() + 7 * DAY_MS };
    };
    const weeklyRows = Array.from({ length: 12 }, (_, idx) => {
      const w = weeklyWindow(idx);
      return sheetRowFor(w.sMs, w.eMs, new Date(w.sMs).toISOString().slice(0, 10), `Wk ${fdl(new Date(w.sMs))}`);
    });
    const quarterlyWindow = (i: number) => {
      const s = quarter0(nowD);
      s.setMonth(s.getMonth() - 3 * i);
      return { sMs: s.getTime(), eMs: new Date(s.getFullYear(), s.getMonth() + 3, 1).getTime() };
    };
    const quarterlyRows = Array.from({ length: 8 }, (_, idx) => {
      const w = quarterlyWindow(idx);
      const qd = new Date(w.sMs);
      return sheetRowFor(w.sMs, w.eMs, `${qd.getFullYear()}-Q${Math.floor(qd.getMonth() / 3) + 1}`, `Q${Math.floor(qd.getMonth() / 3) + 1} '${String(qd.getFullYear()).slice(2)}`);
    });
    const sheetTotalOf = (rows: ReturnType<typeof sheetRowFor>[]) => ({
      key: "total",
      label: "Grand Total",
      ext_submissions: rows.reduce((n, r) => n + r.ext_submissions, 0),
      offers_received: rows.reduce((n, r) => n + r.offers_received, 0),
      offers_accepted: rows.reduce((n, r) => n + r.offers_accepted, 0),
      backout_candidate: rows.reduce((n, r) => n + r.backout_candidate, 0),
      backout_process: null as number | null,
      backout_client: rows.reduce((n, r) => n + r.backout_client, 0),
      total_starts: rows.reduce((n, r) => n + r.total_starts, 0),
      gp: financialsAllowed ? Math.round(rows.reduce((n, r) => n + (r.gp || 0), 0) * 100) / 100 : null,
      early_term: rows.reduce((n, r) => n + r.early_term, 0),
      completed: rows.reduce((n, r) => n + r.completed, 0),
      total_ends: rows.reduce((n, r) => n + r.total_ends, 0),
      toa: null as number | null,
      incentive: null as number | null,
    });
    const monthlyTotal = sheetTotalOf(monthlyRows);
    const weeklyTotal = sheetTotalOf(weeklyRows);
    const quarterlyTotal = sheetTotalOf(quarterlyRows);
    const sheetNotes = (granularity: string) => [
      "Columns follow the agency's own monthly report sheet. Backout · Candidate = the candidate left (withdrew · ghosted · took another offer); Backout · Client = the client rejected the submission; Backout · Process is not recorded by the system yet, so it stays empty.",
      `Counts are the trailing ${granularity} event log across ALL statuses: submissions / offers / acceptances dated by their timeline notes (fallback: created that period), starts by start date, ends by the recorded end event. GP $ = deal sheets saved that period — gross spread, not net profit.`,
      "TOA and Incentive (as per payout month) are not tracked in the ATS — the columns show — instead of invented numbers. Empty rows show — the same way the sheet does.",
    ];
    const monthlyNotes = sheetNotes("12-months");
    const weeklyNotes = sheetNotes("12-week (Monday-anchored)");
    const quarterlyNotes = sheetNotes("8-quarter");

    const aiInsights: { id: string; severity: number; title: string; detail: string; metric: string; suggestion: string }[] = [];
    {
      let n = 0;
      const push = (severity: number, title: string, detail: string, metric: string, suggestion: string) =>
        aiInsights.push({ id: `ai-rep-${++n}`, severity, title, detail, metric, suggestion });
      const idle14 = activeNow.filter((s) => s.stage !== "REJECTED" && (daysSince((s.last_activity_at || s.updated_at || s.created_at) as string) || 0) > 14);
      if (idle14.length) push(1, `${idle14.length} pipeline ${idle14.length === 1 ? "candidate" : "candidates"} idle 14+ days`, `Live submissions with no recorded activity for over two weeks — e.g. ${idle14.slice(0, 3).map((s) => s.candidate_name).join(", ")}. Stage-entry timestamps are not tracked, so this reads days since the last pipeline note.`, `${idle14.length} candidates · >14 days`, "Work the oldest rows first: a call or note resets the clock and unblocks the funnel.");
      const convs = [
        { key: "submission → interview", cur: curReachedInterviewAll, base: funnelBase.length },
        { key: "interview → offer", cur: curReachedOfferAll, base: curReachedInterviewAll },
        { key: "offer → placement", cur: placedCount, base: curReachedOfferAll },
      ].filter((c) => c.base > 0);
      const worst = convs.sort((a, b) => pctOf(a.cur, a.base) - pctOf(b.cur, b.base))[0];
      if (worst && pctOf(worst.cur, worst.base) < 50) push(2, `Biggest drop-off: ${worst.key} (${pctOf(worst.cur, worst.base)}%)`, `${worst.cur} of ${worst.base} made it through — the weakest link in this period's funnel. Historical stage transitions are not tracked, so conversions count submissions created in the period by the stages they have reached.`, `${worst.cur}/${worst.base} · ${pctOf(worst.cur, worst.base)}%`, "Review the rejection reasons below and coach the stage owners on what the client is passing on.");
      if (openNoSubs.length) push(2, `${openNoSubs.length} open ${openNoSubs.length === 1 ? "job has" : "jobs have"} zero submissions`, `Open job orders with no active pipeline — e.g. ${openNoSubs.slice(0, 3).map((j) => j.title).join(", ")}.`, `${openNoSubs.length} jobs · 0 subs`, "Assign recruiters or source against these orders before they age out with the client.");
      if (pendingFeedback.length) push(2, `${pendingFeedback.length} ${pendingFeedback.length === 1 ? "submission is" : "submissions are"} waiting on client feedback`, `${pendingFeedback.slice(0, 3).map((s) => `${s.candidate_name} (${clientKeyOf(s)})`).join(", ")} — feedback-stage momentum decays fast.`, `${pendingFeedback.length} at Client Feedback`, "Chase the client for a decision today; a nudge often converts silence into an interview.");
      if (negMargin.length) push(1, `${negMargin.length} negative-margin ${negMargin.length === 1 ? "placement" : "placements"} running`, `${negMargin.slice(0, 3).map((d) => `${d.candidate} (${d.gm_pct}%)`).join(", ")} — the weekly deal math is underwater.`, `${negMargin.length} ${negMargin.length === 1 ? "deal" : "deals"} · GM < 0%`, "Re-negotiate the bill rate or the pay package at the next extension point.");
      if (missingFin.length) push(2, `${missingFin.length} submissions missing financials`, `Active submissions with no deal sheet (or no bill rate) — GM reporting has blind spots for them.`, `${missingFin.length} submissions`, "Save a deal sheet on each so the spread and GM% roll up correctly.");
      const lowActivity = perRecruiter.filter((r) => r.calls + r.emails + r.sms >= 8 && r.submissions === 0);
      if (lowActivity.length) push(2, `High outreach, zero submissions: ${lowActivity.slice(0, 2).map((r) => r.name).join(", ")}`, `${lowActivity.map((r) => `${r.name} logged ${r.calls + r.emails + r.sms} touches`).join("; ")} but no submission landed this period — activity is not converting.`, `${lowActivity.length} recruiters · 0 subs`, "Check job matching and pay-expectation alignment; the funnel notes flag pay-gap cases.");
      const curAvgGm = curSheets.length ? Math.round((curSheets.reduce((n, s) => n + (s.deal_sheet!.actual_gm || 0), 0) / curSheets.length) * 10) / 10 : null;
      if (curAvgGm != null && curAvgGm < 20) push(2, `GM on deals saved this period is ${curAvgGm}% — below the 20% target`, `${curSheets.length} deal sheets saved in the period average ${curAvgGm}% gross margin.`, `${curAvgGm}% vs 20% target`, "Push bill rates up or restructure stipends before the next batch of submissions.");
      const ups = [
        { label: "Submissions", cur: curSubs.length, prev: prevSubs.length },
        { label: "Placements", cur: curPlacements.length, prev: prevPlacements.length },
        { label: "Gross spread saved", cur: curSheetsGm, prev: prevSheetsGm },
      ].filter((x) => x.prev != null && x.prev > 0 && deltaPct(x.cur, x.prev) !== null && (deltaPct(x.cur, x.prev) as number) >= 20)
        .sort((a, b) => (deltaPct(b.cur, b.prev) as number) - (deltaPct(a.cur, a.prev) as number))[0];
      if (ups) push(3, `${ups.label} up ${deltaPct(ups.cur, ups.prev)}% vs the previous period`, `${ups.cur} this period vs ${ups.prev} in ${prevLabel} — keep whatever changed.`, `${ups.cur} vs ${ups.prev}`, "Note what moved it and repeat it next period.");
    }
    const insightsSorted = aiInsights
      .sort((a, b) => a.severity - b.severity)
      // money topics never leak to a financially-restricted viewer
      .filter((i) => financialsAllowed || !/GM|margin|financial|deal sheet/i.test(`${i.title} ${i.detail}`))
      .slice(0, 8);

    const notTracked = [
      "Qualified-candidate flag — candidates carry no qualification stage, so 'qualified' counts are not available.",
      "Follow-ups — logged as free-text notes, not a structured activity type.",
      "Task completion & overdue tasks — recruiter tasks have no completion state or due dates yet.",
      "Job source (API / Email / File Feed / Manual Upload) — not recorded on job records; a per-job source field is the fix (see recommendation).",
      "Stage-entry timestamps — pipeline ageing reads days since the last activity; historical stage history is not stored.",
      "Submission-to-fill dates — placements are dated by start_date (the recorded start event), so time-to-fill is shown as days from submission to start.",
    ];

    const filtersUsed = { recruiter_id: fRecruiter, manager_id: fManager, client: fClient, job_id: fJob, stage: fStage, source: null as string | null };
    const stripMoney = <T extends Record<string, unknown>>(row: T): T => {
      const clone: any = { ...row };
      delete clone.gm_profit; delete clone.gm_run_rate; delete clone.weekly_gm; delete clone.spread_saved; delete clone.gm_hr; delete clone.targets; delete clone.target_actuals;
      if (clone.prev) { delete clone.prev.gm_profit; }
      if (clone.delta) { delete clone.delta.gm_profit; }
      return clone as T;
    };
    const perRecruiterOut = financialsAllowed ? perRecruiter : perRecruiter.map(stripMoney);
    const perClientOut = financialsAllowed ? perClient : perClient.map(stripMoney);
    const managersOut = financialsAllowed ? managers : managers.map((m) => ({ ...m, team_gm_saved: null as number | null, team_gm_run_rate: null as number | null, targets: null, target_actuals: null, gm_achievement_pct: null as number | null, members: m.members.map((mem) => ({ ...mem, gm_profit: null as number | null })) }));

    return {
      // ===== v87 contract (unchanged shapes; all-time lens reproduces v87 exactly) =====
      totals: {
        submissions: funnelBase.length,
        interviews: reachedIn(isAll ? activeNow : curSubs, "INTERVIEW"),
        offers: reachedIn(isAll ? activeNow : curSubs, "OFFER"),
        placed: placedCount,
        gm_profit: totalsGm,
        avg_gm: totalsAvgGm,
        // v142 — additive context on the same cards
        placements_started: placedCount,
        gross_spread_saved: totalsSpreadSaved,
        active_jobs: openJobs.length,
        active_recruiters: recruiterUniverse.filter((u) => inScope(u.id)).length,
        active_clients: clientMap.size,
        outreach_total: outreachTotal,
        sub_to_interview_pct: pctOf(curReachedInterviewAll, funnelBase.length),
        interview_to_offer_pct: pctOf(curReachedOfferAll, curReachedInterviewAll),
        offer_to_placement_pct: pctOf(placedCount, curReachedOfferAll),
        prev: prevStartMs != null ? {
          submissions: prevSubs.length,
          interviews: reachedIn(prevSubs, "INTERVIEW"),
          offers: reachedIn(prevSubs, "OFFER"),
          placements_started: prevPlacements.length,
          gross_spread_saved: financialsAllowed ? prevSheetsGm : 0,
        } : null,
        delta: prevStartMs != null ? {
          submissions: deltaPct(funnelBase.length, prevSubs.length),
          placements_started: deltaPct(placedCount, prevPlacements.length),
          gross_spread_saved: totalsSpreadDelta,
        } : null,
      },
      funnel: {
        submissions: funnelBase.length,
        interviews: curReachedInterviewAll,
        offers: curReachedOfferAll,
        placed: placedCount,
        conv_interview: pctOf(curReachedInterviewAll, funnelBase.length),
        conv_offer: pctOf(curReachedOfferAll, funnelBase.length),
        conv_placed: pctOf(placedCount, funnelBase.length),
      },
      by_stage: ADMIN_PIPELINE.map((p) => ({
        stage: p.stage,
        label: p.label,
        count: (isAll ? activeNow : curSubs).filter((s) => s.stage === p.stage).length,
      })),
      weeks,
      per_recruiter: perRecruiterOut as any,
      per_client: perClientOut as any,

      // ===== v142 — additive sections =====
      period: {
        key: periodKey,
        label,
        prev_label: prevLabel,
        start: startMs != null ? new Date(startMs).toISOString() : null,
        end: new Date(endMs).toISOString(),
        prev_start: prevStartMs != null ? new Date(prevStartMs).toISOString() : null,
        prev_end: prevEndMs != null ? new Date(prevEndMs).toISOString() : null,
        tz_note: "Date boundaries use the agency's local calendar clock (the workspace timezone).",
      },
      generated_at: new Date().toISOString(),
      financials_allowed: financialsAllowed,
      scope_note,
      filters_used: filtersUsed,
      placements_weeks: placementsWeeks,
      overview: {
        rows: [
          { key: "submissions", label: "Submissions", current: curSubs.length, previous: prevStartMs != null ? prevSubs.length : null, delta_pct: prevStartMs != null ? deltaPct(curSubs.length, prevSubs.length) : null },
          { key: "interviews", label: "Interviews (stage)", current: reachedIn(curSubs, "INTERVIEW"), previous: prevStartMs != null ? reachedIn(prevSubs, "INTERVIEW") : null, delta_pct: prevStartMs != null ? deltaPct(reachedIn(curSubs, "INTERVIEW"), reachedIn(prevSubs, "INTERVIEW")) : null },
          { key: "offers", label: "Offers (stage)", current: reachedIn(curSubs, "OFFER"), previous: prevStartMs != null ? reachedIn(prevSubs, "OFFER") : null, delta_pct: prevStartMs != null ? deltaPct(reachedIn(curSubs, "OFFER"), reachedIn(prevSubs, "OFFER")) : null },
          { key: "placements", label: "Placements started", current: curPlacements.length, previous: prevStartMs != null ? prevPlacements.length : null, delta_pct: prevStartMs != null ? deltaPct(curPlacements.length, prevPlacements.length) : null },
          { key: "spread", label: "Gross spread saved", current: totalsSpreadSaved, previous: totalsSpreadPrev, delta_pct: totalsSpreadDelta },
          { key: "outreach", label: "Outreach (calls + emails + texts)", current: outreachTotal, previous: null, delta_pct: null },
          { key: "candidates", label: "Candidates added", current: candidatesAdded, previous: null, delta_pct: null },
        ],
        conversions: {
          sub_to_interview: pctOf(curReachedInterviewAll, funnelBase.length),
          interview_to_placement: pctOf(placedCount, curReachedOfferAll),
          offer_to_placement: pctOf(placedCount, curReachedOfferAll),
        },
      },
      managers: managersOut as any,
      jobs: {
        received: jobsInWin.length,
        new_jobs: jobsInWin.length,
        updated: jobsUpdated.length,
        open: openJobs.length,
        closed: mockJobs.filter((j) => j.status === "closed").length,
        on_hold: mockJobs.filter((j) => j.status === "on_hold").length,
        filled: jobsFilled.length,
        unassigned: jobsUnassigned.length,
        no_submissions: openNoSubs.length,
        subs_no_interviews: openSubsNoInterview.length,
        avg_days_to_first_submission: firstSubDays.length ? Math.round((firstSubDays.reduce((a, b) => a + b, 0) / firstSubDays.length) * 10) / 10 : null,
        avg_days_to_start: startedDays.length ? Math.round((startedDays.reduce((a, b) => a + b, 0) / startedDays.length) * 10) / 10 : null,
        source_breakdown: {
          tracked: false,
          options: ["API", "Email", "File Feed", "Manual Upload"],
          note: "Job source is not recorded on job records yet — showing this breakdown would be guesswork, so it is marked not tracked.",
        },
      },
      pipeline: {
        stages: pipelineStages,
        conversions: {
          submission_to_interview: pctOf(curReachedInterviewAll, funnelBase.length),
          interview_to_offer: pctOf(curReachedOfferAll, curReachedInterviewAll),
          offer_to_placement: pctOf(placedCount, curReachedOfferAll),
          prev: prevStartMs != null ? {
            submission_to_interview: pctOf(prevReachedInterview, prevSubs.length),
            interview_to_offer: pctOf(prevReachedOffer, prevReachedInterview),
            offer_to_placement: pctOf(prevPlacements.length, prevReachedOffer),
          } : null,
        },
        rejections: {
          period_count: rejectedPeriod.length,
          snapshot_count: rejectedNow.length,
          reasons: rejectionReasons,
          note: "Rejection reasons are read from the submission's own notes where recorded.",
        },
        withdrawals: {
          period_count: withdrawnPeriod.length,
          snapshot_count: withdrawnNow.length,
          reasons: withdrawalReasons,
        },
        pending_approvals: pendingApprovals.length,
        pending_approval_names: pendingApprovals.slice(0, 5).map((s) => s.candidate_name),
        pending_feedback: pendingFeedback.length,
        pending_feedback_names: pendingFeedback.slice(0, 5).map((s) => s.candidate_name),
        approval_turnaround_hours: tatAll.length ? Math.round((tatAll.reduce((a, b) => a + b, 0) / tatAll.length) * 10) / 10 : null,
        approvals_recorded: tatAll.length,
      },
      financial: financialsAllowed ? {
        allowed: true,
        by_client: groupSheets((s) => clientKeyOf(s)),
        by_recruiter: groupSheets((s) => userNameOf(ownerOfSub.get(s.id) || "")).filter((r) => r.key !== "Team"),
        by_manager: groupSheets((s) => {
          const owner = ownerOfSub.get(s.id);
          const mgr = owner ? managerOfRecruiter.get(owner) : null;
          return mgr ? userNameOf(mgr) : null;
        }),
        bill_vs_pay: (() => {
          const withRates = curSheets.filter((s) => s.deal_sheet!.bill_rate > 0);
          const bills = withRates.map((s) => s.deal_sheet!.bill_rate);
          const pays = withRates.map((s) => (s.deal_sheet!.weekly_gross_pay || 0) / Math.max(1, s.deal_sheet!.guaranteed_hours || 36));
          return {
            avg_bill_rate: bills.length ? Math.round((bills.reduce((a, b) => a + b, 0) / bills.length) * 100) / 100 : null,
            avg_pay_per_hour: pays.length ? Math.round((pays.reduce((a, b) => a + b, 0) / pays.length) * 100) / 100 : null,
            note: "Pay = the deal sheet's weekly gross pay ÷ guaranteed hours (the loaded cost base recorded on the sheet).",
          };
        })(),
        gross_spread_saved: curSheetsGm,
        gross_spread_prev: prevStartMs != null ? prevSheetsGm : null,
        gm_pct_saved: curSheets.length ? Math.round((curSheets.reduce((n, s) => n + (s.deal_sheet!.actual_gm || 0), 0) / curSheets.length) * 10) / 10 : null,
        placement_run_rate_weekly: gmRunRate,
        negative_margin: negMargin,
        missing_financials: missingFin.length,
        missing_financial_names: missingFin.slice(0, 5).map((s) => s.candidate_name),
        disclaimer: "Gross spread / GM are margin indicators calculated from deal sheets (bill − recorded pay package). They are NOT net profit — overheads, taxes and actual back-office costs are not tracked. Nothing here is revenue.",
      } : {
        allowed: false,
        note: "Financial data is restricted — the Deal Sheets (financial) permission is off for this account. The API strips GM, spread and rate data, including from exports.",
      },
      activity: {
        totals: { ...activityTotals, candidates_added: candidatesAdded, tasks_open: tasksOpen },
        // v146 — "sabki activities dikhani h": the per-user table now carries
        // EVERY workspace user — recruiters, managers AND the admin bench
        // (admin / secondary admin / employee). Org-wide viewers (admin,
        // secondary, employee) see the whole bench; a manager or recruiter
        // still sees only their own scope. Admins own no candidates, so their
        // outreach reads as honest zeros instead of being silently missing.
        per_user: [
          ...scopedRecruiters.map((r) => ({ id: r.id, name: r.name, role: r.role, calls: r.calls, emails: r.emails, sms: r.sms, notes: r.notes, funnel_added: r.funnel_added, submissions: r.submissions, dealsheets: r.dealsheets_saved, placements: r.placements })),
          ...((scopeIds == null
            ? Object.values(mockUsers)
                .filter((u) => u.role !== "superadmin" && u.role !== "recruiter" && u.role !== "manager" && !isRecruitingRole(u.role))
                .map((u) => {
                  const row = recruiterWindowRow(u, startMs, endMs, true);
                  return { id: u.id, name: `${u.first_name} ${u.last_name}`, role: u.role, calls: row.calls, emails: row.emails, sms: row.sms, notes: row.notes, funnel_added: row.funnel_added, submissions: row.submissions, dealsheets: row.dealsheets_saved, placements: row.placements };
                })
            : []) as any[]),
        ],
        per_user_prev: prevStartMs != null ? recruiterUniverse.filter((u) => inScope(u.id)).map((u) => { const p = recruiterWindowRow(u, prevStartMs, prevEndMs!, false); return { id: u.id, name: `${u.first_name} ${u.last_name}`, calls: p.calls, emails: p.emails, sms: p.sms, notes: p.notes, submissions: p.submissions }; }) : [],
        trend: activityTrend,
        activity_vs_outcome: scopedRecruiters.map((r) => ({
          id: r.id,
          name: r.name,
          outreach: r.calls + r.emails + r.sms,
          submissions: r.submissions,
          interviews: r.interviews,
          placements: r.placements,
          subs_per_outreach: r.calls + r.emails + r.sms > 0 ? Math.round((r.submissions / (r.calls + r.emails + r.sms)) * 100) / 100 : null,
        })),
        attribution_note: "Counted with the SAME rule as the Teams / Manager activity views: contact logs land on the candidate's funnel owner within the window. Contact logs record display names, not user ids — that is the deepest attribution the existing records support.",
        trend_note: `${activityDays ?? 0} days in this period — buckets are ${((activityDays ?? 0) > 31) ? "weekly" : "daily"}.`,
      },
      // ===== v143 — top stat cards (event-dated, absolute deltas) =====
      cards,
      cards_note: cardsNote,
      // ===== v144 — monthly funnel report (Recruiter / Manager report tabs, the user's sheet) =====
      monthly: { rows: monthlyRows, total: monthlyTotal, notes: monthlyNotes },
      // ===== v146 — the SAME sheet at weekly & quarterly granularity: the period
      // chips drive which log the recruiter / manager report table (and its CSV)
      // shows — Weekly chip → 12 weeks, Monthly chip → 12 months, Quarterly → 8 quarters.
      weekly: { rows: weeklyRows, total: weeklyTotal, notes: weeklyNotes },
      quarterly: { rows: quarterlyRows, total: quarterlyTotal, notes: quarterlyNotes },
      trend_buckets,
      ai_insights: insightsSorted,
      options: {
        recruiters: recruiterUniverse.filter((u) => inScope(u.id)).map((u) => ({ id: u.id, name: `${u.first_name} ${u.last_name}` })),
        managers: Object.keys(MANAGER_ASSIGNMENTS).map((mid) => ({ id: mid, name: userNameOf(mid) })),
        clients: [...clientMap.keys()].sort((a, b) => a.localeCompare(b)),
        jobs: mockJobs
          .filter((j) => !fClient || (j.client || j.facility || "Unassigned") === fClient)
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .slice(0, 300)
          .map((j) => ({ id: j.id, title: j.title, internal_job_id: j.internal_job_id ?? null, client: j.client || j.facility || null })),
        jobs_note: "Latest 300 jobs — start typing to find older ones as the book grows.",
        stages: [...ADMIN_PIPELINE.map((p) => ({ stage: p.stage, label: p.label })), { stage: "REJECTED", label: "Rejected" }],
        sources: [],
        sources_tracked: false,
      },
      not_tracked: notTracked,
    };
  },

  // ==================== v87 — PERMISSIONS ====================
  // Role permission matrix (recruiter / manager / admin). The admin toggles
  // what each role can do. Toggles persist in localStorage (same pattern as
  // the funnel-window knob). ADDITIVE — nothing in the existing flows reads
  // this yet, so flipping switches can never break the console.
  permissionGroups: () => ADMIN_PERMISSION_GROUPS,
  permissions: () => {
    requireAdmin("view_team_directory");
    return { matrix: loadAdminPermissions(), groups: ADMIN_PERMISSION_GROUPS };
  },
  setPermission: (role: string, key: string, enabled: boolean) => {
    requireAdmin();
    if (!ADMIN_PERMISSION_DEFAULTS[role]) throw { status: 404, detail: "Unknown role" };
    const matrix = loadAdminPermissions();
    if (!matrix[role]) matrix[role] = { ...ADMIN_PERMISSION_DEFAULTS[role] };
    matrix[role][key] = enabled;
    if (typeof window !== "undefined") window.localStorage.setItem("ats_admin_permissions", JSON.stringify(matrix));
    pushAdminAudit("permission_changed", "permissions", `${role} — ${key.replace(/_/g, " ")} ${enabled ? "enabled" : "disabled"}`);
    return { role, key, enabled };
  },
  resetPermissions: () => {
    requireAdmin();
    if (typeof window !== "undefined") window.localStorage.removeItem("ats_admin_permissions");
    pushAdminAudit("permissions_reset", "permissions", "Permission matrix reset to defaults");
    return { matrix: JSON.parse(JSON.stringify(ADMIN_PERMISSION_DEFAULTS)), groups: ADMIN_PERMISSION_GROUPS };
  },

  // ==================== v88 — AUDIT ====================
  // Merged, newest-first trail: admin actions + submission notes +
  // notification headlines. The UI filters by category and searches.
  audit: () => {
    requireAdmin();
    // v163 — the append-only ledger (seeded once, appended forever):
    // entries can never disappear, reloads and logouts keep them.
    return loadAdminAuditLedger();
  },

  // ==================== v87 — DEAL SHEETS ====================
  // Every deal sheet saved on an active submission — the admin's money view.
  // Rolls up weekly gross, gross profit and GM% from the existing snapshots.
  dealSheets: () => {
    requireAdmin("view_deal_sheets");
    const rows = mockSubmissions
      .filter((s) => s.status === "active" && s.deal_sheet)
      .map((s) => {
        const ds = s.deal_sheet!;
        const j = mockJobs.find((x) => x.id === s.job_id);
        return {
          submission_id: s.id,
          job_no: s.internal_job_id ?? (j as any)?.internal_job_id ?? null,
          candidate: s.candidate_name,
          job_title: s.job_title,
          client: s.client || j?.client || null,
          stage: s.stage,
          stage_label: STAGE_LABELS[s.stage] || s.stage,
          bill_rate: ds.bill_rate,
          guaranteed_hours: ds.guaranteed_hours,
          weekly_gross_pay: ds.weekly_gross_pay,
          gross_profit: ds.gross_profit,
          actual_gm: ds.actual_gm,
          target_gm: ds.target_gm,
          saved_by: s.deal_sheet_saved_by,
          saved_at: s.deal_sheet_saved_at,
          changes: (s.deal_sheet_changes || []).length,
        };
      })
      .sort((a, b) => String(b.saved_at || "").localeCompare(String(a.saved_at || "")));
    const totals = {
      count: rows.length,
      weekly_gross: rows.reduce((n, r) => n + (r.weekly_gross_pay || 0), 0),
      gross_profit: rows.reduce((n, r) => n + (r.gross_profit || 0), 0),
      avg_gm: rows.length
        ? Math.round((rows.reduce((n, r) => n + (r.actual_gm || 0), 0) / rows.length) * 10) / 10
        : 0,
    };
    // v146 — the Deal Sheets page is also the APPROVAL DESK: everything the
    // admin must act on sits next to the money table — submissions awaiting
    // approval (New / Review), saved deal sheets BELOW target ("kisi deal
    // sheet me approval chahiye wo yaha dikhe" — approve before the offer
    // goes out), and everything currently submitted to clients ("neeche
    // submitted wala submission yaha dikhe"). Same records the pipeline owns
    // — no new tracking, just the money-view lens on them.
    const ownerOfCandDs = new Map<string, string | null>(mockCandidates.map((c) => [c.id, c.assigned_recruiter_id || null] as [string, string | null]));
    const jobOfSubDs = (s: Submission) => mockJobs.find((x) => x.id === s.job_id);
    const activeAllDs = mockSubmissions.filter((s) => s.status === "active");
    const deskBase = (s: Submission) => ({
      submission_id: s.id,
      candidate: s.candidate_name,
      job_title: s.job_title,
      client: s.client || jobOfSubDs(s)?.client || null,
      stage_label: STAGE_LABELS[s.stage] || s.stage,
      recruiter: ownerOfCandDs.get(s.candidate_id) ? userNameOf(ownerOfCandDs.get(s.candidate_id)!) : null,
      created_at: s.created_at,
    });
    const pending = activeAllDs
      .filter((s) => ["NEW", "REVIEW"].includes(s.stage))
      .map((s) => ({ ...deskBase(s) }))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const below_target = rows
      .filter((r) => r.actual_gm < r.target_gm && r.stage !== "PLACED")
      .map((r) => ({ submission_id: r.submission_id, candidate: r.candidate, job_title: r.job_title, client: r.client, stage_label: r.stage_label, bill_rate: r.bill_rate, actual_gm: r.actual_gm, target_gm: r.target_gm, saved_by: r.saved_by }));
    const submitted_live = activeAllDs
      .filter((s) => ["APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage))
      .map((s) => ({ ...deskBase(s), bill_rate: s.deal_sheet?.bill_rate ?? null, actual_gm: s.deal_sheet?.actual_gm ?? null, target_gm: s.deal_sheet?.target_gm ?? null }))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    // v147 — MSP FEES LIVE ON THE CLIENTS PAGE ("msp fee kaha se ayegi —
    // clients wale page me"): the calculator gets every org client record's
    // msp_fee_pct keyed by BOTH the record name and its job-list alias, so a
    // client picked off a submission row resolves either way. null → the
    // deal-type default applies.
    const recsDs = Object.values(loadClientRecords()).filter((r) => r.org_id === ORG_ID);
    const clientMspFees: Record<string, number | null> = {};
    for (const rec of recsDs) {
      const fee = rec.msp_fee_pct ?? null;
      clientMspFees[rec.name] = fee;
      const alias = (rec.job_list_name || "").trim();
      if (alias && alias !== rec.name && !(alias in clientMspFees)) clientMspFees[alias] = fee;
    }
    // v147 — DEAL SHEET RUNS ON THE RIGHT JOB ("deal sheet toh sahi job pr
    // deal sheet use krna h"): the calculator opens with a job picker — every
    // OPEN job with the numbers a deal sheet needs pre-filled from it.
    const jobOptions = mockJobs
      .filter((j) => j.status === "open")
      .sort((a, b) => (b.internal_job_id ?? 0) - (a.internal_job_id ?? 0))
      .slice(0, 200)
      .map((j) => ({
        id: j.id,
        job_no: j.internal_job_id ?? null,
        title: j.title,
        client: j.client,
        employment_type: j.employment_type,
        bill_rate: j.bill_rate,
        guaranteed_hours: j.guaranteed_hours,
        weeks: j.duration_weeks ?? null,
        gsa_lodging_daily: j.gsa_lodging_daily ?? null,
        gsa_meals_daily: j.gsa_meals_daily ?? null,
        zipcode: j.zipcode ?? null,
        location: j.location,
        // v148 — the owning manager (Section A of the deal sheet)
        manager_name: j.assigned_manager_id ? userNameOf(j.assigned_manager_id) : null,
      }));
    // v148 — the STANDALONE deal-sheet records (Sections A–F, draft →
    // approval workflow, historical snapshots) + the candidate picker for
    // Section A. Records pin their organization; the list filters by it so
    // one org's deals can never appear in another org's view.
    const records = loadDealSheetRecords()
      .filter((r) => r.org_id === ORG_ID)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const candidate_options = mockCandidates
      .filter((c) => !["archived", "inactive", "blacklisted", "deleted"].includes(String(c.status || "")))
      .sort((a, b) => `${a.first_name} ${a.last_name}`.trim().localeCompare(`${b.first_name} ${b.last_name}`.trim()))
      .slice(0, 300)
      .map((c) => ({
        id: c.id,
        name: `${c.first_name} ${c.last_name}`.trim(),
        recruiter_id: c.assigned_recruiter_id ?? null,
        recruiter_name: c.assigned_recruiter_id ? userNameOf(c.assigned_recruiter_id) : null,
      }));
    return { rows, totals, pending, below_target, submitted_live, client_msp_fees: clientMspFees, job_options: jobOptions, records, candidate_options };
  },

  // ===== v148 — DEAL SHEET RECORDS: create / edit / submit / decide / delete =====
  // The backend half of the redesigned Deal Sheets tab. Every mutation
  // re-computes the financials HERE (deal-calc), re-resolves the MSP from
  // the client record, and freezes a full snapshot into the record.

  dealSheetCreate: (body: any) => {
    requireAdmin("view_deal_sheets");
    const org = sessionOrgId(body?.org_id);
    const settings = getDealSheetSettings();
    const job = body?.job_id ? mockJobs.find((j: any) => j.id === body.job_id) : null;
    if (body?.job_id && !job) throw { status: 404, detail: "Job not found" };
    if (job && job.organization_id && job.organization_id !== org) throw { status: 403, detail: "Job belongs to a different organization" };
    const candidate = body?.candidate_id ? mockCandidates.find((c: any) => c.id === body.candidate_id) : null;
    if (body?.candidate_id && !candidate) throw { status: 404, detail: "Candidate not found" };
    const t: "contract" | "permanent" | "per_diem" = ["contract", "permanent", "per_diem"].includes(body?.deal_type)
      ? body.deal_type
      : dealTypeFromEmployment(job?.employment_type);
    const client = String(job?.client || body?.client || "").trim() || null;
    // Seed: the deal-type config → the job's own numbers → the request body
    // (spec B: rates/hours/duration are entered per job or placement).
    const tCfg = settings.types?.[t];
    const burden = Math.round((((settings.payroll_load_pct || 0) + (settings.workers_comp_pct || 0)) || 0) * 10) / 10;
    const base: DealCalcInputs = {
      ...DEAL_CALC_DEFAULTS,
      msp_pct: tCfg?.msp_pct ?? DEAL_CALC_DEFAULTS.msp_pct,
      ot_multiplier: tCfg?.ot_multiplier ?? DEAL_CALC_DEFAULTS.ot_multiplier,
      ot_bill_multiplier: tCfg?.ot_multiplier ?? DEAL_CALC_DEFAULTS.ot_bill_multiplier,
      guaranteed_hours: tCfg?.guaranteed_hours ?? DEAL_CALC_DEFAULTS.guaranteed_hours,
      weeks: tCfg?.weeks ?? DEAL_CALC_DEFAULTS.weeks,
      training_hours: tCfg?.training_hours ?? 0,
      housing_day: tCfg?.housing_day ?? 0,
      meals_day: tCfg?.meals_day ?? 0,
      min_gm_pct: tCfg?.min_gm_pct ?? DEAL_CALC_DEFAULTS.min_gm_pct,
      burden_pct: burden || DEAL_CALC_DEFAULTS.burden_pct,
      background_check_cost: settings.background_check_cost || 0,
      credentialing_cost: settings.credentialing_cost || 0,
      drug_screen_cost: settings.drug_screen_cost || 0,
      lead_cost: settings.lead_fee || 0, // v149 — the admin-fed lead fee seeds every sheet
      overhead_weekly: settings.overhead_weekly || 0, // v150 — the org's weekly overhead
      ats_cost: settings.ats_cost || 0, // v150 — the org's ATS cost replaces the per-deal ask
      ats_basis: settings.ats_basis || "one_time", // v150
    };
    if (job) {
      if (job.bill_rate != null) base.bill_rate = Number(job.bill_rate) || 0;
      if (job.guaranteed_hours != null) base.guaranteed_hours = Number(job.guaranteed_hours) || 0;
      if (job.duration_weeks != null) base.weeks = Number(job.duration_weeks) || 0;
      if (job.gsa_lodging_daily != null) base.housing_day = Number(job.gsa_lodging_daily) || 0;
      if (job.gsa_meals_daily != null) base.meals_day = Number(job.gsa_meals_daily) || 0;
    }
    const inputs = sanitizeDealInputs(body?.inputs, base);
    const costs = sanitizeDealCosts(body?.costs);
    // v149 — the ADMIN-FED costs are the ORG's numbers, not the request's:
    // fixed costs + the lead fee are forced back from the settings on every
    // create, so a body can never sneak a different BG/lead amount in
    // ("wo admin hi kr sakta h"). Same pattern as the MSP resolver above.
    // v150 — overhead + the ATS cost/basis join the forced set (the "Deal
    // Sheet Calculation — Fixed Cost" panel is their ONLY editor).
    inputs.background_check_cost = settings.background_check_cost || 0;
    inputs.credentialing_cost = settings.credentialing_cost || 0;
    inputs.drug_screen_cost = settings.drug_screen_cost || 0;
    inputs.lead_cost = settings.lead_fee || 0;
    inputs.overhead_weekly = settings.overhead_weekly || 0;
    inputs.ats_cost = settings.ats_cost || 0;
    inputs.ats_basis = settings.ats_basis || "one_time";
    // v151 — the overtime rule applies to EVERY sheet (California or weekly).
    inputs.overtime_rule = settings.overtime_rule || "weekly_40";
    // v152 — the wage floors and the orientation pay ride the org setup too:
    // the job's state wage (the per-state table) + the org's minimum W-2;
    // "as per clients" orientation asks its rate — that rate applies here.
    inputs.minimum_w2 = settings.minimum_w2 || 0;
    const _st152 = String(job?.state || "").toUpperCase().slice(0, 2);
    inputs.state_min_wage = settings.state_min_wages?.[_st152] ?? 0;
    // v153 — "clients ke according": when the pay mode is "as per clients",
    // a rate the admin set FOR THIS CLIENT wins over the org default.
    const _clientRate153 = Number(settings.orientation_client_rates?.[client || ""]);
    inputs.orientation_pay_rate = settings.orientation_pay_mode === "custom"
      ? (Number.isFinite(_clientRate153) && _clientRate153 > 0 ? _clientRate153 : (settings.orientation_pay_rate ?? null))
      : null;
    // THE MSP: resolved from the CLIENT RECORD. A body msp_pct is ALWAYS
    // ignored — nobody overrides the client's fee inside a deal sheet.
    const msp = resolveDealMspFor(org, t, client);
    inputs.msp_pct = msp.pct;
    inputs.costs = costs; // the cost lines ride INTO the computation
    const results = dealCalcResult(inputs);
    const now = new Date().toISOString();
    const rec: DealSheetRecord = {
      id: `dsh-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      org_id: org,
      status: "draft",
      deal_type: t,
      job_id: job?.id ?? null,
      job_no: job?.internal_job_id ?? null,
      job_title: job?.title ?? null,
      client,
      candidate_id: candidate?.id ?? null,
      candidate_name: candidate ? `${candidate.first_name} ${candidate.last_name}`.trim() : null,
      recruiter_id: candidate?.assigned_recruiter_id ?? null,
      recruiter_name: candidate?.assigned_recruiter_id ? userNameOf(candidate.assigned_recruiter_id) : null,
      manager_id: job?.assigned_manager_id ?? null,
      manager_name: job?.assigned_manager_id ? userNameOf(job.assigned_manager_id) : null,
      employment_type: job?.employment_type ?? null,
      work_location: job ? [job.location, job.zipcode].filter(Boolean).join(" ") || null : null,
      msp_fee_pct: msp.pct,
      msp_source: msp.source,
      inputs,
      costs,
      results,
      revision: 1,
      created_by: sessionUserName(),
      created_by_id: _currentUserId || null,
      created_at: now,
      updated_by: null,
      updated_at: null,
      approved_by: null,
      approved_by_id: null,
      approved_at: null,
      decision_note: null,
      changes: [],
    };
    const all = loadDealSheetRecords();
    all.push(rec);
    saveDealSheetRecords(all);
    return rec;
  },

  dealSheetUpdate: (id: string, body: any) => {
    requireAdmin("view_deal_sheets");
    const org = sessionOrgId(body?.org_id);
    const all = loadDealSheetRecords();
    const rec = all.find((r) => r.id === id);
    if (!rec || rec.org_id !== org) throw { status: 404, detail: "Deal sheet not found" };
    if (rec.status !== "draft") {
      throw {
        status: 400,
        detail: rec.status === "approved"
          ? "Approved deal sheets keep their historical values — create a new deal sheet instead"
          : `A ${rec.status.replace("_", " ")} deal sheet cannot be edited`,
      };
    }
    const inputs = sanitizeDealInputs(body?.inputs, rec.inputs);
    const costs = body?.costs !== undefined ? sanitizeDealCosts(body.costs) : rec.costs;
    // v149 — drafts TRACK the org settings for the admin-fed costs too (the
    // admin's current setup always wins over anything the request carries).
    // v150 — overhead + ATS join the tracked set.
    const _s = getDealSheetSettings();
    inputs.background_check_cost = _s.background_check_cost || 0;
    inputs.credentialing_cost = _s.credentialing_cost || 0;
    inputs.drug_screen_cost = _s.drug_screen_cost || 0;
    inputs.lead_cost = _s.lead_fee || 0;
    inputs.overhead_weekly = _s.overhead_weekly || 0;
    inputs.ats_cost = _s.ats_cost || 0;
    inputs.ats_basis = _s.ats_basis || "one_time";
    // v151 — the overtime rule tracks the org setup on drafts too.
    inputs.overtime_rule = _s.overtime_rule || "weekly_40";
    // v152 — the wage floors and the orientation pay track the org setup on
    // drafts as well (the sheet's job supplies the state for the wage table).
    const _draftJob152 = rec.job_id ? mockJobs.find((j: any) => j.id === rec.job_id) : null;
    inputs.minimum_w2 = _s.minimum_w2 || 0;
    const _dst152 = String(_draftJob152?.state || "").toUpperCase().slice(0, 2);
    inputs.state_min_wage = _s.state_min_wages?.[_dst152] ?? 0;
    // v153 — the sheet's own client wins its per-client orientation rate.
    const _draftClientRate153 = Number(_s.orientation_client_rates?.[rec.client || ""]);
    inputs.orientation_pay_rate = _s.orientation_pay_mode === "custom"
      ? (Number.isFinite(_draftClientRate153) && _draftClientRate153 > 0 ? _draftClientRate153 : (_s.orientation_pay_rate ?? null))
      : null;
    // Drafts TRACK the client record: the MSP re-resolves on every edit (an
    // approved sheet never moves — its snapshot is historical).
    const msp = resolveDealMspFor(org, rec.deal_type, rec.client);
    inputs.msp_pct = msp.pct;
    inputs.costs = costs; // the cost lines ride INTO the computation
    const results = dealCalcResult(inputs);
    const diffs = dealSheetDiffStrings(rec, inputs, costs, results, msp);
    if (!diffs.length) throw { status: 400, detail: "No changes to save" };
    const now = new Date().toISOString();
    rec.inputs = inputs;
    rec.costs = costs;
    rec.results = results;
    rec.msp_fee_pct = msp.pct;
    rec.msp_source = msp.source;
    rec.revision += 1;
    rec.changes = [...(rec.changes || []), { id: uid(), user_name: sessionUserName(), user_role: sessionUserRole(), summary: diffs.join(", "), created_at: now }];
    rec.updated_by = sessionUserName();
    rec.updated_at = now;
    saveDealSheetRecords(all);
    return rec;
  },

  dealSheetSubmit: (id: string) => {
    requireAdmin("view_deal_sheets");
    const all = loadDealSheetRecords();
    const rec = all.find((r) => r.id === id && r.org_id === sessionOrgId());
    if (!rec) throw { status: 404, detail: "Deal sheet not found" };
    if (rec.status !== "draft") throw { status: 400, detail: "Only a draft can be submitted for approval" };
    // v151 — the GM% submit floor is GONE ("GM% floor hata de, GM% target bs"):
    // the per-type Target GM % stays the verdict threshold and the approval
    // desk stays the gate — submission itself is never blocked by a margin.
    rec.status = "pending_approval";
    rec.updated_by = sessionUserName();
    rec.updated_at = new Date().toISOString();
    saveDealSheetRecords(all);
    return rec;
  },

  dealSheetDecide: (id: string, body: any) => {
    // The DECISION is the admin's call — main admin / secondary admin /
    // super admin only (requireAdmin with NO tab key). A calculated margin
    // never auto-approves or auto-rejects anything.
    requireAdmin();
    const org = sessionOrgId(body?.org_id);
    const all = loadDealSheetRecords();
    const rec = all.find((r) => r.id === id && r.org_id === org);
    if (!rec) throw { status: 404, detail: "Deal sheet not found" };
    if (rec.status !== "pending_approval") throw { status: 400, detail: "Only a deal sheet submitted for approval can be approved or rejected" };
    const decision = body?.decision === "approved" ? "approved" : body?.decision === "rejected" ? "rejected" : null;
    if (!decision) throw { status: 400, detail: "decision must be 'approved' or 'rejected'" };
    const now = new Date().toISOString();
    rec.status = decision;
    rec.decision_note = (body?.note ? String(body.note).trim().slice(0, 500) : "") || null;
    rec.approved_by = sessionUserName();
    rec.approved_by_id = _currentUserId || null;
    rec.approved_at = now;
    rec.updated_by = sessionUserName();
    rec.updated_at = now;
    saveDealSheetRecords(all);
    return rec;
  },

  dealSheetDelete: (id: string) => {
    requireAdmin("view_deal_sheets");
    const org = sessionOrgId();
    const all = loadDealSheetRecords();
    const rec = all.find((r) => r.id === id);
    if (!rec || rec.org_id !== org) throw { status: 404, detail: "Deal sheet not found" };
    if (rec.status === "approved") throw { status: 400, detail: "An approved deal sheet is part of the record — it cannot be deleted" };
    saveDealSheetRecords(all.filter((r) => r.id !== id));
    return { ok: true, id };
  },
};

// ---- v87 admin state helpers (AFTER adminApi — localStorage-backed) ----

/** Role permission matrix — seeded defaults; the admin's toggles overlay them.
 *  v154 — exported for the tests (the recruiter's Submission-tab default). */
export const ADMIN_PERMISSION_DEFAULTS: Record<string, Record<string, boolean>> = {
  recruiter: {
    view_funnel: true,
    // v154 — the top-bar Submission TAB keys off view_submissions_tab alone:
    // "recruiter ke pass submission tab q dikhri h wo nhi dikhni h" — their
    // funnel/stage pages stay (view_funnel), the tab defaults OFF and comes
    // back only through the per-person dialog.
    view_submissions_tab: false,
    add_to_funnel: true,
    create_submission: true,
    move_stage: true,
    withdraw_submission: true,
    request_extension: true,
    add_candidate: true,
    edit_candidate: true,
    create_job: false,
    edit_job: false,
    // v135 — REAL nav gating: the Jobs TAB keys off this (recruiter default
    // unchanged — jobs stay visible; turning it off hides the tab)
    view_jobs: true,
    view_team: false,
    manage_users: false,
    // v127 — the Team page's user-management powers (admin-only by default)
    reset_password: false,
    revoke_authorization: false,
    assign_recruiters: false,
    grant_secondary_admin: false,
    // v138 — the ADMIN-CONSOLE tab keys: false for every non-admin role —
    // the tab appears only when the admin explicitly grants it per person
    view_pipeline: false,
    view_clients: false,
    view_team_directory: false,
    view_billing: false,
    // v139 — the REMAINING console tab keys go EXPLICIT for the staff roles:
    // the recruiter/manager nav pool is now the full 10-tab universe, so a
    // missing key would read as ALLOWED and leak Reports / Deal Sheets /
    // Settings into their default rows. Explicit false = default row stays
    // exactly what it always was; the per-person dialog grants them.
    view_reports: false,
    view_deal_sheets: false,
    settings_access: false,
    admin_console: false,
  },
  manager: {
    view_funnel: true,
    view_submissions_tab: true, // v154 — the manager's row keeps Submission
    add_to_funnel: true,
    create_submission: true,
    move_stage: true,
    withdraw_submission: true,
    request_extension: true,
    add_candidate: true,
    edit_candidate: true,
    create_job: true,
    edit_job: true,
    // v135 — the Jobs tab gate (manager default unchanged)
    view_jobs: true,
    view_team: true,
    manage_users: false,
    // v127 — the Team page's user-management powers (admin-only by default)
    reset_password: false,
    revoke_authorization: false,
    assign_recruiters: false,
    grant_secondary_admin: false,
    // v138 — the ADMIN-CONSOLE tab keys (see the recruiter matrix note)
    view_pipeline: false,
    view_clients: false,
    view_team_directory: false,
    view_billing: false,
    // v139 — explicit console keys (see the recruiter note): the manager's
    // default row stays [Dashboard · Submission · Jobs · Candidates · My Team]
    view_reports: false,
    view_deal_sheets: false,
    settings_access: false,
    admin_console: false,
  },
  admin: {
    view_funnel: true,
    add_to_funnel: true,
    create_submission: true,
    move_stage: true,
    withdraw_submission: true,
    request_extension: true,
    add_candidate: true,
    edit_candidate: true,
    create_job: true,
    edit_job: true,
    view_jobs: true,
    view_team: true,
    manage_users: true,
    // v127 — the Team page's user-management powers
    reset_password: true,
    revoke_authorization: true,
    assign_recruiters: true,
    grant_secondary_admin: true,
    // v135 — the workspace keys join the ADMIN matrix too (the new
    // Permissions-page group renders them for every role)
    view_deal_sheets: true,
    add_client: true,
    view_reports: true,
    settings_access: true,
    // v138 — the ADMIN-CONSOLE tab keys — the admin IS the console
    view_pipeline: true,
    view_clients: true,
    view_team_directory: true,
    view_billing: true,
    admin_console: true,
  },
  // v128 — the SECONDARY ADMIN matrix: what a promoted (delegated) admin can
  // do. v134 — the matrix follows the user's list: change passwords, add
  // users, remove users, revoke authorization, make secondary admin, deal
  // sheets, add clients, view reports and settings access.
  // v139 — THE SECONDARY ADMIN RIDES THE ADMIN CONSOLE ("isko default me
  // dashboard admin wala, jobs, piepleine, clients, team, report"): their
  // nav row is the admin row filtered by THIS matrix — default ON =
  // [Dashboard(admin) · Jobs · Pipeline · Clients · Team · Reports · Deal
  // Sheets], and Billing + Settings ship OFF as plain OPTIONAL switches
  // ("billing optional, setting bhi optional") — the main admin's per-person
  // dialog can grant either one. The main admin's own password stays
  // untouchable (locked dialog row, no key to flip).
  secondary_admin: {
    view_funnel: true,
    view_submissions_tab: true, // v154 — harmless: their admin row has no Submission tab
    add_to_funnel: true,
    create_submission: true,
    move_stage: true,
    withdraw_submission: true,
    request_extension: true,
    add_candidate: true,
    edit_candidate: true,
    create_job: true,
    edit_job: true,
    view_jobs: true,
    view_team: true,
    manage_users: true,
    reset_password: true,
    revoke_authorization: true,
    assign_recruiters: true,
    grant_secondary_admin: true,
    // v134 — the granular powers that stay matrix-level (not tab rows)
    add_user: true,
    remove_user: true,
    add_client: true,
    // v139 — the CONSOLE TAB defaults: Pipeline / Clients / Team / Reports /
    // Deal Sheets ride ON; Deal Sheets = "del sheet"; Billing + Settings =
    // optional (OFF until granted)
    view_pipeline: true,
    view_clients: true,
    view_team_directory: true,
    view_reports: true,
    view_deal_sheets: true,
    view_billing: false,
    settings_access: false,
    admin_console: false,
  },
  // v135 — the EMPLOYEE matrix ("employee me saari permission de"): the
  // plain-staff role starts with every STAFF switch ON — funnel, submissions,
  // candidates, jobs, team and the workspace keys (deal sheets · add clients
  // · reports). The per-person dialog on the Team page can dial any of them
  // back down for one person; the admin never loses their own powers (the
  // admin role is untouched).
  // v139 — SETTING aur BILLING employee ke liye BAND ("employee me usko…
  // setting aur billing nhi dikgega"): settings_access flips to FALSE and
  // the Staff nav pool doesn't even carry the Settings / Billing rows for a
  // non-secondary role — the employee's dialog never offers them, so they
  // can never be granted. Reports / Deal Sheets ride their existing v135
  // grants (the tabs show, revoke = gone).
  employee: {
    view_funnel: true,
    view_submissions_tab: true, // v154 — the employee's v137 Submission tab stays
    add_to_funnel: true,
    create_submission: true,
    move_stage: true,
    withdraw_submission: true,
    request_extension: true,
    add_candidate: true,
    edit_candidate: true,
    create_job: true,
    edit_job: true,
    view_jobs: true,
    view_team: true,
    manage_users: true,
    reset_password: true,
    revoke_authorization: true,
    assign_recruiters: true,
    grant_secondary_admin: true,
    add_user: true,
    remove_user: true,
    view_deal_sheets: true,
    add_client: true,
    view_reports: true,
    // v139 — Settings + Billing: NEVER for an employee (matrix false + no
    // dialog row + not in the staff nav pool)
    settings_access: false,
    view_billing: false,
    // v138 — the ADMIN-CONSOLE tab keys for the employee: Pipeline / Clients /
    // Team start CLOSED (an explicit per-person grant opens them). The
    // admin_console key never turns on for a non-admin: the Overview / Users /
    // Permissions / VMS / Audit pages stay admin-only.
    view_pipeline: false,
    view_clients: false,
    view_team_directory: false,
    admin_console: false,
  },
};

// v139 — the two EXTRA recruiting-family roles the Add-member dialog offers
// (team lead / senior recruiter) get their own matrix rows: without them a
// created user's base map would be EMPTY and the 10-tab staff universe would
// read every missing key as ALLOWED (full console for a fresh team lead).
// They mirror the recruiter defaults exactly.
ADMIN_PERMISSION_DEFAULTS.team_lead = { ...ADMIN_PERMISSION_DEFAULTS.recruiter };
ADMIN_PERMISSION_DEFAULTS.senior_recruiter = { ...ADMIN_PERMISSION_DEFAULTS.recruiter };

/** Permission groups + labels — the UI renders the matrix straight from this. */
const ADMIN_PERMISSION_GROUPS: { group: string; items: { key: string; label: string; description: string }[] }[] = [
  {
    group: "Funnel",
    items: [
      { key: "view_funnel", label: "View funnel", description: "See and manage their candidate funnel" },
      { key: "add_to_funnel", label: "Add to funnel", description: "Add candidates to the funnel" },
    ],
  },
  {
    group: "Submissions",
    items: [
      { key: "create_submission", label: "Create submissions", description: "Submit candidates to jobs" },
      { key: "move_stage", label: "Move stages", description: "Advance submissions through the pipeline" },
      { key: "withdraw_submission", label: "Withdraw", description: "Pull a submission back from the client" },
      { key: "request_extension", label: "Request extensions", description: "Ask for assignment extensions" },
    ],
  },
  {
    group: "Candidates",
    items: [
      { key: "add_candidate", label: "Add candidates", description: "Create candidate profiles" },
      { key: "edit_candidate", label: "Edit candidates", description: "Update candidate details and documents" },
    ],
  },
  {
    group: "Jobs",
    items: [
      // v135 — the REAL nav gate for the Jobs tab (every role ON by default)
      { key: "view_jobs", label: "View jobs", description: "See the job board and open job orders" },
      { key: "create_job", label: "Create jobs", description: "Open new job orders" },
      { key: "edit_job", label: "Edit jobs", description: "Update job details and requirements" },
    ],
  },
  {
    group: "Administration",
    items: [
      { key: "view_team", label: "View team", description: "See the team dashboard and recruiter activity" },
      { key: "manage_users", label: "Manage users", description: "Add, activate and deactivate workspace users" },
      { key: "reset_password", label: "Reset passwords", description: "Send password reset links to workspace users" },
      { key: "revoke_authorization", label: "Revoke authorization", description: "Sign a user out everywhere and restore access later" },
      { key: "assign_recruiters", label: "Assign recruiters", description: "Assign recruiters to managers on the Team page" },
      { key: "grant_secondary_admin", label: "Grant secondary admin", description: "Promote users to secondary admin with delegated powers" },
    ],
  },
  // v135 — the WORKSPACE group: deal sheets · add clients · reports ·
  // settings — the same keys the secondary-admin curated list carries, now
  // togglable per ROLE on the Permissions page and per PERSON on the Team
  // page (employee ships with all four ON).
  {
    group: "Workspace",
    items: [
      { key: "view_deal_sheets", label: "Deal sheets", description: "See and manage the agency's deal sheets" },
      { key: "add_client", label: "Add clients", description: "Onboard new clients to the agency" },
      { key: "view_reports", label: "View reports", description: "Open the org's reports" },
      { key: "settings_access", label: "Settings access", description: "Open and change org settings" },
    ],
  },
];

/** v135 — the EFFECTIVE permission map a user carries at login: the role
 *  matrix (defaults + the admin's saved toggles) as the base, the person's
 *  overrides on top. This is what makes a permission have a REAL effect —
 *  the top bar filters the nav with it (topbar.tsx) and AppShell bounces a
 *  gated view back to the dashboard (app-shell.tsx). A missing key reads
 *  as ALLOWED everywhere, so older saved matrices behave exactly as before.
 *  v139 — a SECONDARY ADMIN reads the secondary_admin matrix (not their
 *  stored recruiter base role): the dialog, the nav and the API guards all
 *  agree on one matrix for them. */
function effectiveUserPerms(u: { id: string; role: string }): Record<string, boolean> {
  const roleKey = secondaryAdminIds.has(u.id) ? "secondary_admin" : u.role;
  const base = loadAdminPermissions()[roleKey] || ADMIN_PERMISSION_DEFAULTS[roleKey] || {};
  return { ...base, ...(USER_PERM_OVERRIDES[u.id] || {}) };
}

function loadAdminPermissions(): Record<string, Record<string, boolean>> {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem("ats_admin_permissions");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          // v127 — merge over the defaults so matrices saved BEFORE the newer
          // keys (reset_password / revoke_authorization / assign_recruiters /
          // grant_secondary_admin) still fall back to their seeded value
          // instead of reading as "off". Explicit stored values always win.
          const merged: Record<string, Record<string, boolean>> = {};
          for (const role of Object.keys(ADMIN_PERMISSION_DEFAULTS)) {
            merged[role] = { ...ADMIN_PERMISSION_DEFAULTS[role], ...(parsed[role] || {}) };
          }
          return merged;
        }
      }
    }
  } catch { /* ignore corrupt state */ }
  return JSON.parse(JSON.stringify(ADMIN_PERMISSION_DEFAULTS));
}

(mockApi as any).admin = adminApi;

// ==================== v89 — SUPER ADMIN (platform level) ====================
// The 4th role. Sits ABOVE the org admin: manages MULTIPLE organizations,
// the admins inside each org, platform settings and a cross-org audit trail.
// The admin console manages ONE workspace — the super admin manages ALL of
// them. Mock-first and ADDITIVE: admin / manager / recruiter flows untouched.
//
// "Open admin console" (switch into an org) works because requireAdmin()
// now also accepts the superadmin — the org admin experience is identical.
// The switched-into org is tracked CLIENT-side (zustand superOrg), so a page
// reload simply returns the super admin to their platform console.

type SuperOrgPlan = "trial" | "growth" | "enterprise";
type SuperOrgStatus = "active" | "suspended";

interface SuperOrgAdmin {
  name: string;
  email: string;
  is_active: boolean;
  added_at: string;
  added_by: string;
  /** v168 — the platform owner sees the admin's number on the org page */
  phone?: string;
}

interface SuperOrg {
  id: string;
  name: string;
  domain: string;
  plan: SuperOrgPlan;
  status: SuperOrgStatus;
  created_at: string;
  created_by: string;
  is_default: boolean; // seeded fixtures cannot be deleted (like VMS defaults)
  admins: SuperOrgAdmin[];
}

/** Seeded organizations. org-001 IS the live demo workspace (the same data
 *  the admin console shows); the other two carry demo fixture stats. */
const SUPER_ORGS_DEFAULT: SuperOrg[] = [
  {
    id: "org-001", name: "Demo Healthcare Staffing", domain: "demostaffing.com",
    plan: "growth", status: "active", created_at: agoHrs(24 * 45), created_by: "Super Admin",
    is_default: true,
    admins: [
      { name: "Admin User", email: "admin@example.com", is_active: true, added_at: agoHrs(24 * 45), added_by: "Super Admin", phone: "+1 (415) 555-0132" },
    ],
  },
  {
    id: "org-002", name: "Sunrise Medical Group", domain: "sunrisemedical.com",
    plan: "trial", status: "active", created_at: agoHrs(24 * 21), created_by: "Super Admin",
    is_default: false,
    admins: [
      { name: "Priya Nair", email: "priya@sunrisemedical.com", is_active: true, added_at: agoHrs(24 * 21), added_by: "Super Admin", phone: "+1 (628) 555-0141" },
    ],
  },
  {
    id: "org-003", name: "NorthCare Health Partners", domain: "northcare.org",
    plan: "growth", status: "active", created_at: agoHrs(24 * 60), created_by: "Super Admin",
    is_default: false,
    admins: [
      { name: "David Wilson", email: "david@northcare.org", is_active: true, added_at: agoHrs(24 * 60), added_by: "Super Admin", phone: "+1 (312) 555-0177" },
      { name: "Maria Garcia", email: "maria@northcare.org", is_active: true, added_at: agoHrs(24 * 40), added_by: "Super Admin", phone: "+1 (312) 555-0188" },
      { name: "Kevin Patel", email: "kevin@northcare.org", is_active: false, added_at: agoHrs(24 * 30), added_by: "Super Admin", phone: "+1 (312) 555-0199" },
    ],
  },
];

const SUPER_ORGS_LS_KEY = "ats_super_orgs";
function loadSuperOrgs(): SuperOrg[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(SUPER_ORGS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    }
  } catch { /* ignore corrupt state */ }
  return JSON.parse(JSON.stringify(SUPER_ORGS_DEFAULT));
}
function saveSuperOrgs(orgs: SuperOrg[]) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(SUPER_ORGS_LS_KEY, JSON.stringify(orgs));
  } catch { /* storage full — keep memory-only */ }
}

// ---- v89 — SUPER AUDIT (platform trail, mirrors the v88 ADMIN_AUDIT pattern) ----

type SuperAuditCategory = "orgs" | "admins" | "settings" | "submissions" | "system";

interface SuperAuditEntry {
  id: string;
  action: string;
  category: SuperAuditCategory;
  text: string;
  who: string;
  org: string; // "—" for platform-level entries
  at: string;
}

// ==================== v164 — PLATFORM CRASH LEDGER ====================
// "kitne baar crash hua" — every runtime crash the app captures (window
// error + unhandled rejection, wired in the app shell) lands here, org-
// scoped. The ledger is seeded ONCE with the demo workspace's history and
// then only ever APPENDED to — crashes are never rewritten or deleted.

const CRASH_LEDGER_LS = "ats_crash_ledger";

interface CrashEntry {
  id: string;
  org_id: string;
  message: string;
  source: "window_error" | "unhandled_rejection" | "seeded";
  /** v170 — WHERE the crash happened (the app view / feature), when known */
  page?: string;
  at: string;
}

/** Demo history for the live workspace — seeded exactly once, like the audit
 *  trail's founding history. */
const CRASH_SEED: CrashEntry[] = [
  { id: "crash-seed-1", org_id: ORG_ID, message: "Render crash on the Pipeline board — recovered by the error boundary", source: "seeded", at: agoHrs(24 * 2) },
  { id: "crash-seed-2", org_id: ORG_ID, message: "Unhandled promise rejection — import worker retried successfully", source: "seeded", at: agoHrs(24 * 9) },
  { id: "crash-seed-3", org_id: ORG_ID, message: "Page crash on Reports — recovered after reload", source: "seeded", at: agoHrs(24 * 21) },
];

// v170 — "organisation ke hisab se crashes": a second seed round so the
// OTHER organizations have crash history too, each tagged with WHERE it
// happened. Guarded by a marker so it seeds exactly once into existing
// ledgers as well.
const CRASH_SEED_V2_MARKER = "ats_crash_seed_v2";
const CRASH_SEED_V2: CrashEntry[] = [
  { id: "crash-v2-1", org_id: "org-002", message: "Render crash on the Pipeline board — recovered by the error boundary", source: "window_error", page: "Pipeline board", at: agoHrs(24 * 2) },
  { id: "crash-v2-2", org_id: "org-002", message: "Unhandled promise rejection — email pusher retried successfully", source: "unhandled_rejection", page: "Email pusher", at: agoHrs(24 * 5) },
  { id: "crash-v2-3", org_id: "org-002", message: "Render crash on the Candidates list — recovered after reload", source: "window_error", page: "Candidates list", at: agoHrs(24 * 12) },
  { id: "crash-v2-4", org_id: "org-003", message: "Page crash on Reports — recovered after reload", source: "seeded", page: "Reports", at: agoHrs(24 * 8) },
  { id: "crash-v2-5", org_id: "org-003", message: "Window error on the Dashboard widget — recovered by the error boundary", source: "window_error", page: "Dashboard widget", at: agoHrs(24 * 20) },
];

function loadCrashLedger(): CrashEntry[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(CRASH_LEDGER_LS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // v170 — top up older ledgers with the v2 org history once
          if (!window.localStorage.getItem(CRASH_SEED_V2_MARKER)) {
            const have = new Set(parsed.map((c: CrashEntry) => c.id));
            const merged = [...parsed, ...CRASH_SEED_V2.filter((c) => !have.has(c.id))];
            window.localStorage.setItem(CRASH_LEDGER_LS, JSON.stringify(merged));
            window.localStorage.setItem(CRASH_SEED_V2_MARKER, "1");
            return merged;
          }
          return parsed;
        }
      }
      window.localStorage.setItem(CRASH_LEDGER_LS, JSON.stringify([...CRASH_SEED, ...CRASH_SEED_V2]));
      window.localStorage.setItem(CRASH_SEED_V2_MARKER, "1");
      return [...CRASH_SEED, ...CRASH_SEED_V2];
    }
  } catch { /* corrupt state — fall through to the seed */ }
  return [...CRASH_SEED, ...CRASH_SEED_V2];
}

/** APPEND-ONLY crash write — the only mutation the ledger supports. */
function appendCrashEntry(message: string, source: CrashEntry["source"], orgId?: string, page?: string): CrashEntry {
  const entry: CrashEntry = {
    id: `crash-${uid()}`,
    org_id: orgId || ORG_ID,
    message: String(message || "Unknown error").slice(0, 300),
    source,
    page: page ? String(page).slice(0, 60) : undefined,
    at: new Date().toISOString(),
  };
  try {
    if (typeof window !== "undefined") {
      const ledger = loadCrashLedger();
      ledger.unshift(entry);
      window.localStorage.setItem(CRASH_LEDGER_LS, JSON.stringify(ledger));
    }
  } catch { /* best-effort outside the browser */ }
  return entry;
}

const crashesLast30d = (orgId: string) =>
  loadCrashLedger().filter((c) => c.org_id === orgId && c.at && Date.now() - Date.parse(c.at) <= 30 * 24 * 3600e3).length;

// ==================== v165 — GROQ USAGE LEDGER ====================
// "groq kitna use krte h iss organisation me" — every AI call the workspace
// makes (dashboard insights, resume review, email draft) logs here, org-
// scoped. Seed-once history, then APPEND-ONLY — like the crash ledger.

const GROQ_USAGE_LS = "ats_groq_usage";

interface GroqUsageEntry {
  id: string;
  org_id: string;
  endpoint: string;
  at: string;
}

const GROQ_SEED: GroqUsageEntry[] = [
  ["dashboard-insights", 3], ["resume-review", 18], ["email-draft", 26],
  ["dashboard-insights", 46], ["email-draft", 74], ["resume-review", 96],
  ["dashboard-insights", 120], ["email-draft", 168], ["resume-review", 200],
  ["dashboard-insights", 240], ["email-draft", 300], ["dashboard-insights", 430],
  ["resume-review", 500], ["dashboard-insights", 580],
].map(([endpoint, hrs], i) => ({
  id: `groq-seed-${i + 1}`, org_id: ORG_ID, endpoint: String(endpoint), at: agoHrs(Number(hrs)),
}));

function loadGroqUsage(): GroqUsageEntry[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(GROQ_USAGE_LS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
      window.localStorage.setItem(GROQ_USAGE_LS, JSON.stringify(GROQ_SEED));
      return GROQ_SEED;
    }
  } catch { /* corrupt state — fall through to the seed */ }
  return GROQ_SEED;
}

function appendGroqUsage(endpoint: string, orgId?: string): GroqUsageEntry {
  const entry: GroqUsageEntry = {
    id: `groq-${uid()}`,
    org_id: orgId || ORG_ID,
    endpoint: String(endpoint || "ai-call").slice(0, 60),
    at: new Date().toISOString(),
  };
  try {
    if (typeof window !== "undefined") {
      const ledger = loadGroqUsage();
      ledger.unshift(entry);
      window.localStorage.setItem(GROQ_USAGE_LS, JSON.stringify(ledger));
    }
  } catch { /* best-effort outside the browser */ }
  return entry;
}

/** Per-org Groq stats the org overview shows. */
function groqStats(orgId: string) {
  const ledger = loadGroqUsage().filter((g) => g.org_id === orgId);
  const last30 = ledger.filter((g) => g.at && Date.now() - Date.parse(g.at) <= 30 * 24 * 3600e3);
  return {
    groq_calls_30d: last30.length,
    groq_calls_total: ledger.length,
    groq_last_used_at: ledger.length ? ledger.map((g) => g.at).sort().reverse()[0] : null,
  };
}

const SUPER_AUDIT: SuperAuditEntry[] = [
  { id: "sup-seed-1", action: "platform_created", category: "system", text: "Platform provisioned — ATS Platform HQ", who: "Super Admin", org: "—", at: agoHrs(24 * 60) },
  { id: "sup-seed-2", action: "org_created", category: "orgs", text: "NorthCare Health Partners onboarded on the enterprise plan", who: "Super Admin", org: "NorthCare Health Partners", at: agoHrs(24 * 60) },
  { id: "sup-seed-3", action: "org_created", category: "orgs", text: "Demo Healthcare Staffing onboarded on the growth plan", who: "Super Admin", org: "Demo Healthcare Staffing", at: agoHrs(24 * 45) },
  { id: "sup-seed-4", action: "admin_added", category: "admins", text: "Admin User added as org admin", who: "Super Admin", org: "Demo Healthcare Staffing", at: agoHrs(24 * 45) },
  { id: "sup-seed-5", action: "org_created", category: "orgs", text: "Sunrise Medical Group onboarded on the trial plan", who: "Super Admin", org: "Sunrise Medical Group", at: agoHrs(24 * 21) },
  { id: "sup-seed-6", action: "admin_deactivated", category: "admins", text: "Kevin Patel deactivated (left the company)", who: "Super Admin", org: "NorthCare Health Partners", at: agoHrs(24 * 9) },
];

/** Live audit push — called by every mutating super-admin endpoint below. */
function pushSuperAudit(action: string, category: SuperAuditCategory, text: string, org = "—") {
  const who = _currentUserId ? userNameOf(_currentUserId) : "System";
  SUPER_AUDIT.unshift({ id: `sup-${uid()}`, action, category, text, who, org, at: new Date().toISOString() });
}

/** Per-org pipeline stats. org-001 reads the LIVE demo workspace data; the
 *  other orgs carry static fixture numbers (mock = static fixtures by design). */
function superOrgStats(org: SuperOrg) {
  // v164 — per-org HEALTH + MONEY the dashboard needs ("kitne member, kitne
  // active, jobs kaise connect h, kitne clients, gross revenue, last
  // password kab change kiya, kitne baar crash hua"):
  //   members / members_active — seats and how many are live
  //   clients / connected_sources — clients and how many have a job feed on
  //   last_password_change — the STALEST password change in the org
  //   crashes — crash-ledger entries in the last 30 days
  const orgUsers = Object.values(mockUsers).filter((u) => u.organization_id === org.id && u.role !== "superadmin");
  const clients = orgClientRows(org.id);
  const connected = clients.filter((c) => {
    const cfg = integrationFor(org.id, c.client);
    return !!(cfg.api?.enabled || cfg.webhook?.enabled || cfg.gsa_sync?.enabled || cfg.job_board?.enabled || cfg.email_thread?.enabled || cfg.email_inbox?.enabled || cfg.file_feed?.enabled);
  }).length;
  const pwDates = orgUsers.map((u) => u.last_password_changed_at).filter(Boolean) as string[];
  const lastPw = pwDates.length ? pwDates.sort()[0] : null; // oldest = stalest
  if (org.id === ORG_ID) {
    const active = mockSubmissions.filter((s) => s.status === "active");
    return {
      users: orgUsers.length,
      members_active: orgUsers.filter((u) => u.is_active !== false).length,
      clients: clients.length,
      connected_sources: connected,
      last_password_change: lastPw,
      crashes_30d: crashesLast30d(org.id),
      // v165 — Groq AI usage + secondary admins
      secondary_admins: orgUsers.filter((u) => secondaryAdminIds.has(u.id)).length,
      ...groqStats(org.id),
      admins: org.admins.filter((a) => a.is_active).length,
      candidates: mockCandidates.length,
      jobs: mockJobs.length,
      open_jobs: mockJobs.filter((j) => j.status === "open").length,
      submissions: active.length,
      interviews: active.filter((s) => s.stage === "INTERVIEW").length,
      offers: active.filter((s) => s.stage === "OFFER").length,
      placements: active.filter((s) => s.stage === "PLACED").length,
      gm_profit: active.reduce((n, s) => n + (s.deal_sheet?.gross_profit || 0), 0),
      live: true,
    };
  }
  // static fixture stats for the non-demo orgs (deterministic per org id)
  const seedNum = (salt: number) => 3 + ((org.id.charCodeAt(4) + salt) % 9);
  const pwDays = 20 + (org.id.charCodeAt(4) % 55);
  return {
    users: seedNum(1) + 2,
    members_active: seedNum(1) + (org.id.charCodeAt(4) % 3),
    clients: clients.length,
    connected_sources: connected,
    last_password_change: lastPw || new Date(NOW_MS - pwDays * 24 * 3600e3).toISOString(),
    crashes_30d: seedNum(10) % 4,
    // v165 — fixtures: deterministic Groq usage + a couple of secondary admins
    secondary_admins: seedNum(11) % 3,
    groq_calls_30d: 6 + (org.id.charCodeAt(4) % 22),
    groq_calls_total: 40 + (org.id.charCodeAt(4) % 90),
    groq_last_used_at: new Date(NOW_MS - (2 + (org.id.charCodeAt(4) % 30)) * 3600e3).toISOString(),
    admins: org.admins.filter((a) => a.is_active).length,
    candidates: seedNum(2) * 14,
    jobs: seedNum(3) * 2,
    open_jobs: seedNum(4),
    submissions: seedNum(5) * 3,
    interviews: seedNum(6),
    offers: seedNum(7) - 1,
    placements: seedNum(8) - 2,
    gm_profit: seedNum(9) * 810,
    live: false,
  };
}

// ---- v89 — PLATFORM SETTINGS (localStorage-backed like the admin knobs) ----

interface SuperSettings { allow_new_signups: boolean; default_plan: SuperOrgPlan; maintenance_mode: boolean }
const SUPER_SETTINGS_DEFAULT: SuperSettings = { allow_new_signups: true, default_plan: "trial", maintenance_mode: false };
const SUPER_SETTINGS_LS_KEY = "ats_super_settings";
function loadSuperSettings(): SuperSettings {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(SUPER_SETTINGS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return { ...SUPER_SETTINGS_DEFAULT, ...parsed };
      }
    }
  } catch { /* ignore corrupt state */ }
  return { ...SUPER_SETTINGS_DEFAULT };
}

/** v165 — "kab iska subscription khtm hoga, agli billing kab h": per-org
 *  subscription window. The billing store holds each org's renewal date;
 *  orgs without one derive it from the plan (trial 14d, growth 30d). Trials
 *  have NO billing until a card goes on file. */
function subscriptionFor(org: SuperOrg) {
  const rec = loadOrgBilling()[org.id];
  const endsAt = rec?.renewal || isoDaysFromNow(org.plan === "trial" ? 14 : 30);
  const isTrial = org.plan === "trial";
  return {
    billing_cycle: rec?.cycle || "monthly",
    subscription_ends_at: endsAt,
    next_billing_at: isTrial ? null : endsAt,
    payment_on_file: !!rec?.payment_method,
    payment_label: rec?.payment_method ? `${rec.payment_method.brand} ••${rec.payment_method.last4}` : null,
  };
}

const superApi = {
  /** v164 — crash capture: ANY logged-in client can report a runtime crash;
   *  the ledger is append-only (crash health for the dashboard). */
  crash: (body: { message?: string; source?: string; page?: string }) => {
    const source = body.source === "unhandled_rejection" ? "unhandled_rejection" : "window_error";
    // v170 — the reporting shell tags the crash with the app view it happened on
    const entry = appendCrashEntry(String(body.message || "Unknown error"), source, ORG_ID, body.page ? String(body.page) : undefined);
    return { ok: true, id: entry.id };
  },

  /** v165 — Groq usage capture: any logged-in client logs an AI call
   *  (fire-and-forget, append-only). */
  groqLog: (body: { endpoint?: string }) => {
    const entry = appendGroqUsage(String(body.endpoint || "ai-call"), ORG_ID);
    return { ok: true, id: entry.id };
  },

  /** v165 — an org's SECONDARY admins ("admin users aur secondary users
   *  dikhana"): the members promoted from the Team page (v157) + fixture
   *  teams for the non-demo orgs. */
  secondaryAdmins: (orgId: string) => {
    requireSuperAdmin();
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    if (org.id === ORG_ID) {
      return Object.values(mockUsers)
        .filter((u) => u.organization_id === org.id && secondaryAdminIds.has(u.id))
        .map((u) => ({
          name: `${u.first_name} ${u.last_name}`.trim(),
          email: u.email,
          role: u.role,
          is_active: u.is_active !== false,
          org_id: org.id, org_name: org.name,
          promoted_at: null,
        }));
    }
    // deterministic fixture teams
    const n = 1 + (org.id.charCodeAt(4) % 2);
    const pool = [
      { name: "Sara Ahmed", email: `sara@${org.domain}`, role: "manager" },
      { name: "Tom Becker", email: `tom@${org.domain}`, role: "recruiter" },
      { name: "Lea Costa", email: `lea@${org.domain}`, role: "recruiter" },
    ];
    return pool.slice(0, n).map((p) => ({
      name: p.name, email: p.email, role: p.role, is_active: true,
      org_id: org.id, org_name: org.name, promoted_at: null,
    }));
  },

  /** Platform overview — cross-org totals + per-org table + recent trail */
  overview: () => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const stats = orgs.map((o) => {
      const prof = o.id === ORG_ID ? getOrgProfile156() : null;
      return {
        id: o.id, name: o.name, domain: o.domain, plan: o.plan, status: o.status,
        logo: prof?.logo || null,
        website: prof?.website || `https://${o.domain}`,
        created_at: o.created_at, created_by: o.created_by, is_default: o.is_default,
        ...superOrgStats(o),
        ...subscriptionFor(o),
      };
    });
    const sum = (k: keyof ReturnType<typeof superOrgStats>) => stats.reduce((n, s) => n + Number(s[k] || 0), 0);
    return {
      orgs_total: orgs.length,
      orgs_active: orgs.filter((o) => o.status === "active").length,
      orgs_suspended: orgs.filter((o) => o.status === "suspended").length,
      orgs_trial: orgs.filter((o) => o.plan === "trial").length,
      orgs_growth: orgs.filter((o) => o.plan === "growth").length,
      orgs_enterprise: orgs.filter((o) => o.plan === "enterprise").length,
      admins_total: orgs.reduce((n, o) => n + o.admins.filter((a) => a.is_active).length, 0),
      users_total: sum("users"),
      // v164 — the dashboard's health strip: active seats, connected feeds,
      // gross revenue (deal-sheet GM), the stalest password on the platform
      // and 30-day crashes.
      members_active_total: sum("members_active"),
      clients_total: sum("clients"),
      sources_total: sum("connected_sources"),
      crashes_30d_total: sum("crashes_30d"),
      groq_calls_30d_total: sum("groq_calls_30d"),
      last_password_change: stats
        .map((o) => (o as any).last_password_change)
        .filter(Boolean)
        .sort()[0] || null,
      candidates_total: sum("candidates"),
      jobs_total: sum("jobs"),
      submissions_total: sum("submissions"),
      placements_total: sum("placements"),
      gm_profit_total: sum("gm_profit"),
      per_org: stats,
      // v166 — "kitne paise aa rahe h" — the platform revenue trend the dashboard graphs
      revenue: (() => {
        const b = superBillingPayload();
        // v170 — business glance: real cash collected THIS month, paid subs,
        // trials about to end
        const t = new Date();
        const collected = b.invoices
          .filter((i) => i.status === "Paid" && new Date(i.date).getFullYear() === t.getFullYear() && new Date(i.date).getMonth() === t.getMonth())
          .reduce((n, i) => n + i.amount, 0);
        return {
          mrr: b.mrr_total, arr: b.arr_total, outstanding: b.outstanding_total, history: b.revenue_history,
          subs_paid: b.active_subs,
          collected_this_month: collected,
          trials_ending_soon: b.subs.filter((s) => s.trial_ending_soon).length,
        };
      })(),
      recent: SUPER_AUDIT.slice(0, 8),
    };
  },

  /** Organization list (with stats + admins count) */
  orgs: () => {
    requireSuperAdmin();
    // v168 — dunning first: a missed bill suspends the org before it's listed
    applyBillingDunning();
    return loadSuperOrgs().map((o) => {
      // v165 — the identity the admin fed in (logo / website from the org
      // profile store) + the subscription window ("kab khtm hoga, agli
      // billing kab h")
      const prof = o.id === ORG_ID ? getOrgProfile156() : null;
      return {
        id: o.id, name: o.name, domain: o.domain, plan: o.plan, status: o.status,
        created_at: o.created_at, created_by: o.created_by, is_default: o.is_default,
        logo: prof?.logo || null,
        website: prof?.website || `https://${o.domain}`,
        admins_total: o.admins.length,
        admins_active: o.admins.filter((a) => a.is_active).length,
        ...superOrgStats(o),
        ...subscriptionFor(o),
      };
    });
  },

  /** Create a new organization (starts on the chosen plan, no admins yet) */
  createOrg: (body: { name?: string; domain?: string; plan?: string }) => {
    requireSuperAdmin();
    const name = String(body.name || "").trim();
    if (!name) throw { status: 400, detail: "Organization name is required" };
    const plan = (String(body.plan || loadSuperSettings().default_plan) as SuperOrgPlan);
    if (!["trial", "growth", "enterprise"].includes(plan)) throw { status: 400, detail: "Plan must be trial, growth or enterprise" };
    const orgs = loadSuperOrgs();
    if (orgs.some((o) => o.name.toLowerCase() === name.toLowerCase())) {
      throw { status: 409, detail: "An organization with this name already exists" };
    }
    const domain = String(body.domain || "").trim().toLowerCase() || `${name.toLowerCase().replace(/[^a-z0-9]+/g, "")}.com`;
    const org: SuperOrg = {
      id: `org-${uid()}`, name, domain, plan, status: "active",
      created_at: new Date().toISOString(), created_by: sessionUserName(),
      is_default: false, admins: [],
    };
    orgs.unshift(org);
    saveSuperOrgs(orgs);
    pushSuperAudit("org_created", "orgs", `${name} onboarded on the ${plan} plan`, name);
    return { ...org, admins_total: 0, admins_active: 0, ...superOrgStats(org) };
  },

  /** Suspend / reactivate an organization (the default demo org is protected) */
  setOrgStatus: (id: string, status: string) => {
    requireSuperAdmin();
    if (!["active", "suspended"].includes(status)) throw { status: 400, detail: "Status must be active or suspended" };
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === id);
    if (!org) throw { status: 404, detail: "Organization not found" };
    if (org.is_default && status === "suspended") throw { status: 409, detail: "The default organization cannot be suspended" };
    org.status = status as SuperOrgStatus;
    saveSuperOrgs(orgs);
    pushSuperAudit(status === "active" ? "org_activated" : "org_suspended", "orgs", `${org.name} ${status === "active" ? "reactivated" : "suspended"}`, org.name);
    return { id: org.id, status: org.status };
  },

  /** v108 — EDIT an organization (name / domain / plan). Only suspension and
   *  deletion stay blocked for the default demo org — its details MAY change.
   *  Renaming an org never touches clients: client records are keyed by org
   *  ID, so integrations, mappings and import history survive untouched. */
  updateOrg: (body: { id?: string; name?: string; domain?: string; plan?: string }) => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === body.id);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const changes: string[] = [];
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (name.length < 2) throw { status: 400, detail: "Organization name is too short" };
      if (orgs.some((o) => o.id !== org.id && o.name.toLowerCase() === name.toLowerCase())) {
        throw { status: 409, detail: "An organization with this name already exists" };
      }
      if (name !== org.name) { changes.push(`renamed to ${name}`); org.name = name; }
    }
    if (body.domain !== undefined) {
      const domain = String(body.domain).trim().toLowerCase();
      if (domain && domain !== org.domain) { changes.push(`domain set to ${domain}`); org.domain = domain; }
    }
    if (body.plan !== undefined) {
      const plan = String(body.plan);
      if (!["trial", "growth", "enterprise"].includes(plan)) throw { status: 400, detail: "Plan must be trial, growth or enterprise" };
      if (plan !== org.plan) { changes.push(`plan set to ${plan}`); org.plan = plan as SuperOrgPlan; }
    }
    saveSuperOrgs(orgs);
    pushSuperAudit("org_updated", "orgs", `${org.name} updated — ${changes.join(", ") || "no changes"}`, org.name);
    return {
      id: org.id, name: org.name, domain: org.domain, plan: org.plan, status: org.status,
      created_at: org.created_at, created_by: org.created_by, is_default: org.is_default,
      admins_total: org.admins.length,
      admins_active: org.admins.filter((a) => a.is_active).length,
      ...superOrgStats(org),
    };
  },

  /** Delete a NON-default organization (seeded fixtures stay — they carry data) */
  deleteOrg: (id: string) => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === id);
    if (!org) throw { status: 404, detail: "Organization not found" };
    if (org.is_default) throw { status: 409, detail: "The default organization cannot be deleted" };
    saveSuperOrgs(orgs.filter((o) => o.id !== id));
    pushSuperAudit("org_deleted", "orgs", `${org.name} removed from the platform`, org.name);
    return { id, deleted: true };
  },

  /** "Open admin console" — the client flips into org mode from this response */
  switchOrg: (id: string) => {
    requireSuperAdmin();
    const org = loadSuperOrgs().find((o) => o.id === id);
    if (!org) throw { status: 404, detail: "Organization not found" };
    pushSuperAudit("org_console_opened", "orgs", `Super admin opened the admin console for ${org.name}`, org.name);
    return { id: org.id, name: org.name, plan: org.plan, status: org.status };
  },

  /** Admins inside one organization */
  admins: (orgId: string) => {
    requireSuperAdmin();
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    // v166 — the owner sees each admin's working password: the demo org's
    // admin has whatever they logged in with (v156 password store); fixture
    // orgs get deterministic seeded logins.
    const recorded = lsRead156(USER_PASSWORDS_KEY) || {};
    return org.admins.map((a) => ({
      ...a, org_id: org.id, org_name: org.name,
      // v168 — "email aur number": the record's phone, else the demo admin's
      // v156 profile, else a deterministic seeded one
      phone: a.phone
        || (org.id === ORG_ID && a.email === "admin@example.com" ? getUserProfile156(mockUsers["admin@example.com"]?.id).phone : undefined)
        || seededPhoneOf(a.email),
      // the demo org's primary admin logs in with their own (recorded)
      // password — never show them an invented one; fixture admins get
      // deterministic seeded logins
      password: recorded[a.email] || (org.id === ORG_ID && a.email === "admin@example.com" ? null : `${a.name.split(" ")[0]}@${1000 + ((a.email.length * 37) % 9000)}!`),
    }));
  },

  /** Add an org admin (the org admin then manages that workspace's users) */
  addOrgAdmin: (orgId: string, body: { first_name?: string; last_name?: string; email?: string; phone?: string }) => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const email = String(body.email || "").toLowerCase().trim();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw { status: 400, detail: "A valid email is required" };
    if (!body.first_name?.trim()) throw { status: 400, detail: "First name is required" };
    if (org.admins.some((a) => a.email.toLowerCase() === email)) throw { status: 409, detail: "This admin already exists in this organization" };
    const admin: SuperOrgAdmin = {
      name: `${body.first_name!.trim()}${body.last_name?.trim() ? ` ${body.last_name.trim()}` : ""}`,
      email, is_active: true, phone: String(body.phone || "").trim() || seededPhoneOf(email),
      added_at: new Date().toISOString(), added_by: sessionUserName(),
    };
    org.admins.push(admin);
    saveSuperOrgs(orgs);
    pushSuperAudit("admin_added", "admins", `${admin.name} added as org admin`, org.name);
    return { ...admin, org_id: org.id, org_name: org.name };
  },

  /** Activate / deactivate an org admin */
  setOrgAdminActive: (orgId: string, email: string, isActive: boolean) => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const admin = org.admins.find((a) => a.email === email.toLowerCase());
    if (!admin) throw { status: 404, detail: "Admin not found" };
    admin.is_active = isActive;
    saveSuperOrgs(orgs);
    pushSuperAudit(isActive ? "admin_activated" : "admin_deactivated", "admins", `${admin.name} ${isActive ? "activated" : "deactivated"}`, org.name);
    return { ...admin, org_id: org.id, org_name: org.name };
  },

  // ---- v89 — CROSS-ORG AUDIT ----
  // Merges the platform trail (SUPER_AUDIT) with the org trail (ADMIN_AUDIT,
  // submission notes, notification headlines) — newest first, every entry
  // tagged with the organization it belongs to.
  audit: () => {
    requireSuperAdmin();
    const orgName = ORG_ID === "org-001" ? "Demo Healthcare Staffing" : "—";
    // v163 — map the append-only LEDGER, not the founding seed: the platform
    // trail sees every live admin action too.
    const orgFeed: SuperAuditEntry[] = loadAdminAuditLedger().map((e) => ({
      id: `sup-org-${e.id}`,
      action: e.action,
      category: (e.category === "submissions" ? "submissions" : e.category === "system" ? "system" : "admins") as SuperAuditCategory,
      text: e.text,
      who: e.who,
      // v167 — entries that name an org file under THAT org, not the static one
      org: e.org_name || orgName,
      at: e.at,
    }));
    const subFeed: SuperAuditEntry[] = mockSubmissions
      .filter((s) => s.status === "active")
      .flatMap((s) =>
        ((s.activity_notes as any[]) || []).map((n) => ({
          id: `sup-sub-${n.id}`,
          action: "note_added",
          category: "submissions" as const,
          text: `${s.candidate_name} — ${n.note}`,
          who: n.user_name,
          org: orgName,
          at: n.created_at,
        })),
      );
    const notifFeed: SuperAuditEntry[] = mockNotifications.map((n) => ({
      id: `sup-ntf-${n.id}`,
      action: n.type === "stage" ? "stage_changed" : `ntf_${n.type}`,
      category: "submissions" as const,
      text: n.description ? `${n.title} — ${n.description}` : n.title,
      who: n.actor_id ? userNameOf(n.actor_id) : "System",
      org: orgName,
      at: n.created_at,
    }));
    return [...SUPER_AUDIT, ...orgFeed, ...subFeed, ...notifFeed].sort((a, b) =>
      String(b.at || "").localeCompare(String(a.at || "")),
    );
  },

  // ---- v89 — PLATFORM SETTINGS ----
  settings: () => {
    requireSuperAdmin();
    return loadSuperSettings();
  },
  saveSettings: (body: Partial<SuperSettings>) => {
    requireSuperAdmin();
    const next: SuperSettings = { ...loadSuperSettings() };
    if (typeof body.allow_new_signups === "boolean") next.allow_new_signups = body.allow_new_signups;
    if (typeof body.maintenance_mode === "boolean") next.maintenance_mode = body.maintenance_mode;
    if (body.default_plan && ["trial", "growth", "enterprise"].includes(body.default_plan)) next.default_plan = body.default_plan as SuperOrgPlan;
    if (typeof window !== "undefined") window.localStorage.setItem(SUPER_SETTINGS_LS_KEY, JSON.stringify(next));
    const changes: string[] = [];
    if (body.allow_new_signups !== undefined) changes.push(`new signups ${next.allow_new_signups ? "enabled" : "disabled"}`);
    if (body.maintenance_mode !== undefined) changes.push(`maintenance mode ${next.maintenance_mode ? "on" : "off"}`);
    if (body.default_plan) changes.push(`default plan set to ${next.default_plan}`);
    pushSuperAudit("settings_updated", "settings", `Platform settings updated — ${changes.join(", ") || "no changes"}`);
    return next;
  },
};

(mockApi as any).superAdmin = superApi;

// ==================== v90 — BILLING (ADDITIVE) ====================
// Org subscriptions (admin console "Billing" page) + platform revenue
// (super admin "Billing" page). The endpoints below are APPENDED to the
// existing adminApi / superApi objects with Object.assign — nothing above
// this block is modified. State lives in localStorage (ats_org_billing),
// mirroring the v87/v89 knob pattern.

type BillingCycle = "monthly" | "yearly";
type BillingInvoiceStatus = "Paid" | "Due" | "Failed";

interface BillingInvoiceRec {
  id: string;
  number: string;
  org_id: string;
  org_name: string;
  date: string;
  period: string;
  plan: SuperOrgPlan;
  cycle: BillingCycle;
  amount: number;
  status: BillingInvoiceStatus;
  /** v156 — every invoice is issued by ARYM ("arym ke naam se ayega billing") */
  issuer?: string;
}

/** Per-org billing record — plan itself stays on the SuperOrg registry
 *  (single source of truth), the record carries cycle / card / renewal /
 *  invoices issued after the seed history. */
interface OrgBillingRec {
  cycle: BillingCycle;
  payment_method: { brand: string; last4: string; expiry: string; holder: string } | null;
  renewal: string;
  extra_invoices: BillingInvoiceRec[];
}

const isoDaysFromNow = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const periodLabelOf = (iso: string) => {
  const d = new Date(iso);
  return `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
};
const daysUntil = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));
const fmtUsd = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;

/** Self-serve plans (admin can switch between these two) */
const BILLING_PLAN_CATALOG = [
  // v156 — ONE paid plan ("499 ka subscription rakh bs … ek hi plan … jisme ai
  // dal"): Growth at $499/mo with AI parsing included. Enterprise is GONE
  // ("enterprise mt bna q ki kuch bnaya hi nhi maine") — the lineup is
  // Trial (free, informational) + Growth. Trial stays the dashed card in the UI.
  {
    id: "growth" as const, name: "Growth", monthly: 499, yearly: 4990, seats: 50,
    blurb: "One plan — everything in ARYM, AI included.",
    features: ["50 seats included", "AI parsing included", "Unlimited jobs & candidates", "VMS vendors + deal sheets", "Reports, CSV exports & audit log"],
  },
];

/** Price / seat metadata for every plan value an org may hold (trial too).
 *  enterprise stays legacy-only — seeded history may still reference it. */
const BILLING_PLAN_META: Record<SuperOrgPlan, { name: string; monthly: number; yearly: number; seats: number }> = {
  trial: { name: "Trial", monthly: 0, yearly: 0, seats: 3 },
  growth: { name: "Growth", monthly: 499, yearly: 4990, seats: 50 },
  enterprise: { name: "Enterprise", monthly: 499, yearly: 4990, seats: 50 },
};
/** Monthly-equivalent revenue of an org (yearly plans amortize over 12) */
const planMrr = (plan: SuperOrgPlan, cycle: BillingCycle) =>
  cycle === "yearly" ? Math.round(BILLING_PLAN_META[plan].yearly / 12) : BILLING_PLAN_META[plan].monthly;

const ORG_BILLING_DEFAULT: Record<string, OrgBillingRec> = {
  // Demo workspace — Growth monthly on a Visa, renews soon so the Due state shows
  // v161 — the demo org starts with NO card on file ("maine billing toh nhi
  // kari h na abhi ats me") — the dashboard's Billings group then shows the
  // setup-pending card until the admin adds one on the Billing page.
  "org-001": { cycle: "monthly", payment_method: null, renewal: isoDaysFromNow(12), extra_invoices: [] },
  // Sunrise — trial, no card, trial ends in 14 days
  "org-002": { cycle: "monthly", payment_method: null, renewal: isoDaysFromNow(14), extra_invoices: [] },
  // NorthCare — Enterprise billed yearly on an Amex
  "org-003": { cycle: "yearly", payment_method: { brand: "Amex", last4: "1005", expiry: "03/29", holder: "David Wilson" }, renewal: isoDaysFromNow(40), extra_invoices: [] },
};

const ORG_BILLING_LS_KEY = "ats_org_billing";
function loadOrgBilling(): Record<string, OrgBillingRec> {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(ORG_BILLING_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return { ...ORG_BILLING_DEFAULT, ...parsed };
      }
    }
  } catch { /* ignore corrupt state */ }
  return JSON.parse(JSON.stringify(ORG_BILLING_DEFAULT));
}
function saveOrgBilling(all: Record<string, OrgBillingRec>) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(ORG_BILLING_LS_KEY, JSON.stringify(all));
  } catch { /* storage full — keep memory-only */ }
}
/** Billing record for any org — brand-new orgs get a sane default on touch */
function orgBillingFor(orgId: string): OrgBillingRec {
  const all = loadOrgBilling();
  if (!all[orgId]) {
    all[orgId] = { cycle: "monthly", payment_method: null, renewal: isoDaysFromNow(30), extra_invoices: [] };
    saveOrgBilling(all);
  }
  return all[orgId];
}
function persistOrgBilling(orgId: string, rec: OrgBillingRec) {
  saveOrgBilling({ ...loadOrgBilling(), [orgId]: rec });
}

/** Static demo invoice history (seed): 8 monthly Growth invoices for the demo
 *  workspace, 2 yearly Enterprise invoices for the enterprise org, plus the
 *  demo org's UPCOMING Due invoice at its renewal date. Plan changes append
 *  real invoices into the org's persisted extra_invoices on top of these. */
function seededInvoices(orgs: SuperOrg[]): BillingInvoiceRec[] {
  const out: BillingInvoiceRec[] = [];
  let seq = 1;
  const push = (org: SuperOrg, daysAgo: number, plan: SuperOrgPlan, cycle: BillingCycle, amount: number, status: BillingInvoiceStatus, dateOverride?: string) => {
    const date = dateOverride || agoHrs(24 * daysAgo);
    out.push({
      id: `binv-seed-${seq}`, number: `INV-${new Date(date).getFullYear()}-${String(100 + seq++)}`,
      org_id: org.id, org_name: org.name, date, period: periodLabelOf(date),
      plan, cycle, amount, status,
    });
  };
  const demo = orgs.find((o) => o.id === ORG_ID);
  if (demo) {
    for (let m = 1; m <= 8; m++) push(demo, 30 * m, "growth", "monthly", 249, "Paid");
    const rec = orgBillingFor(demo.id);
    const amount = rec.cycle === "yearly" ? BILLING_PLAN_META[demo.plan].yearly : BILLING_PLAN_META[demo.plan].monthly;
    push(demo, 0, demo.plan, rec.cycle, amount, "Due", rec.renewal);
  }
  const ent = orgs.find((o) => o.plan === "enterprise" && o.id !== ORG_ID);
  if (ent) {
    push(ent, 183, "enterprise", "yearly", 4990, "Paid");
    push(ent, 548, "enterprise", "yearly", 4990, "Paid");
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** Issue a real (Paid) invoice today — called by plan/cycle switches */
function issueInvoice(org: SuperOrg, plan: SuperOrgPlan, cycle: BillingCycle): BillingInvoiceRec {
  const rec = orgBillingFor(org.id);
  const inv: BillingInvoiceRec = {
    id: `binv-${uid()}`,
    number: `INV-${new Date().getFullYear()}-${String(900 + rec.extra_invoices.length + 1)}`,
    org_id: org.id, org_name: org.name,
    date: new Date().toISOString(),
    period: periodLabelOf(new Date().toISOString()),
    plan, cycle,
    amount: cycle === "yearly" ? BILLING_PLAN_META[plan].yearly : BILLING_PLAN_META[plan].monthly,
    status: "Paid",
    issuer: "ARYM",
  } as BillingInvoiceRec;
  rec.extra_invoices.unshift(inv);
  persistOrgBilling(org.id, rec);
  return inv;
}

/** Admin console payload — the demo workspace's subscription, card, usage & invoices */
function adminBillingPayload() {
  const orgs = loadSuperOrgs();
  const org = orgs.find((o) => o.id === ORG_ID);
  const rec = orgBillingFor(ORG_ID);
  const plan = (org?.plan || "growth") as SuperOrgPlan;
  const meta = BILLING_PLAN_META[plan];
  const invoices = [...seededInvoices(orgs), ...rec.extra_invoices].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // v156 — every invoice is ARYM-branded ("arym ke naam se ayega billing")
  const branded = invoices.map((i) => ({ ...i, issuer: "ARYM" }));
  // v156 — USAGE IS TWO NUMBERS ("usage me bs itne dikhao kitne active user h,
  // kitne clients h"): active users + clients. The seats bar and the
  // jobs / submissions / placements stats are gone.
  const orgUsers = Object.values(mockUsers).filter((u) => u.organization_id === ORG_ID && u.role !== "superadmin");
  return {
    org_id: ORG_ID,
    org_name: org?.name || "Demo Healthcare Staffing",
    plan, plan_name: meta.name, cycle: rec.cycle,
    price_monthly: meta.monthly, price_yearly: meta.yearly, seats: meta.seats,
    renewal: rec.renewal, days_to_renewal: daysUntil(rec.renewal),
    // v170 — the reminder banner ("sirf admin ko") reads these
    is_trial: plan === "trial",
    trial_days_left: plan === "trial" ? daysUntil(rec.renewal) : null,
    payment_method: rec.payment_method,
    amount_due: invoices.filter((i) => i.org_id === ORG_ID && i.status === "Due").reduce((n, i) => n + i.amount, 0),
    usage: {
      active_users: orgUsers.filter((u) => u.is_active !== false).length,
      clients: allClientNames().length,
    },
    plans: BILLING_PLAN_CATALOG,
    invoices: branded,
  };
}

/** Super admin payload — platform revenue, per-org subscriptions, all invoices */
function superBillingPayload() {
  const orgs = loadSuperOrgs();
  const recs = loadOrgBilling();
  const subs = orgs.map((o) => {
    const rec = recs[o.id] || orgBillingFor(o.id);
    const cycle: BillingCycle = o.plan === "trial" ? "monthly" : rec.cycle;
    return {
      org_id: o.id, org_name: o.name, domain: o.domain,
      plan: o.plan, status: o.status, cycle,
      mrr: o.status === "active" ? planMrr(o.plan, cycle) : 0,
      renewal: rec.renewal, days_to_renewal: daysUntil(rec.renewal),
      payment_on_file: !!rec.payment_method,
      // v170 — "trial over hone wala hai": days left on a trial + the soon flag
      trial_days_left: o.plan === "trial" ? daysUntil(rec.renewal) : null,
      trial_ending_soon: o.plan === "trial" && daysUntil(rec.renewal) <= 7,
    };
  });
  const invoices = [...seededInvoices(orgs), ...orgs.flatMap((o) => recs[o.id]?.extra_invoices || [])]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((i) => ({ ...i, issuer: i.issuer || "ARYM" }));
  const mrrTotal = subs.reduce((n, s) => n + s.mrr, 0);
  // Revenue by month — the live MRR as the base plus any Paid invoices landing in that month
  const now = new Date();
  const history: { month: string; amount: number }[] = [];
  for (let back = 5; back >= 0; back--) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const inMonth = invoices.filter((i) => {
      if (i.status !== "Paid") return false;
      const x = new Date(i.date);
      return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth();
    });
    history.push({ month: `${MONTH_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, amount: mrrTotal + inMonth.reduce((n, i) => n + i.amount, 0) });
  }
  return {
    mrr_total: mrrTotal,
    arr_total: mrrTotal * 12,
    orgs_total: orgs.length,
    active_subs: subs.filter((s) => s.status === "active" && s.plan !== "trial").length,
    trials: subs.filter((s) => s.plan === "trial" && s.status === "active").length,
    outstanding_total: invoices.filter((i) => i.status === "Due").reduce((n, i) => n + i.amount, 0),
    revenue_history: history,
    subs,
    invoices,
    plans: BILLING_PLAN_CATALOG,
  };
}

// v90 — admin endpoints (appended — the v86-v88 methods above are untouched)
Object.assign(adminApi, {
  /** Org subscription, payment method, usage vs seats and invoice history */
  billing: () => {
    requireAdmin("view_billing");
    return adminBillingPayload();
  },

  /** Self-serve plan / billing-cycle switch — updates the org registry,
   *  pushes the renewal date and issues a Paid invoice today */
  setBillingPlan: (body: { plan_id?: string; cycle?: string }) => {
    requireAdmin("view_billing");
    const planId = String(body.plan_id || "");
    if (!["growth"].includes(planId)) throw { status: 400, detail: "Plan must be growth" };
    const cycle = (["monthly", "yearly"].includes(String(body.cycle)) ? String(body.cycle) : "monthly") as BillingCycle;
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === ORG_ID);
    if (!org) throw { status: 404, detail: "Organization not found" };
    org.plan = planId as SuperOrgPlan;
    saveSuperOrgs(orgs);
    const rec = orgBillingFor(ORG_ID);
    rec.cycle = cycle;
    rec.renewal = isoDaysFromNow(cycle === "yearly" ? 365 : 30);
    persistOrgBilling(ORG_ID, rec);
    const inv = issueInvoice(org, planId as SuperOrgPlan, cycle);
    pushAdminAudit("billing_plan_changed", "system", `Subscription switched to ${BILLING_PLAN_META[planId as SuperOrgPlan].name} (${cycle}) — invoice ${inv.number} issued (${fmtUsd(inv.amount)})`);
    return adminBillingPayload();
  },

  /** Update the card on file */
  setPaymentMethod: (body: { brand?: string; last4?: string; expiry?: string; holder?: string }) => {
    requireAdmin();
    const last4 = String(body.last4 || "").trim();
    if (!/^\d{4}$/.test(last4)) throw { status: 400, detail: "Card number must end in exactly 4 digits" };
    const expiry = String(body.expiry || "").trim();
    if (!/^\d{2}\/\d{2}$/.test(expiry)) throw { status: 400, detail: "Expiry must be in MM/YY format" };
    const brand = String(body.brand || "Visa").trim() || "Visa";
    const holder = String(body.holder || "").trim() || sessionUserName();
    const rec = orgBillingFor(ORG_ID);
    rec.payment_method = { brand, last4, expiry, holder };
    persistOrgBilling(ORG_ID, rec);
    pushAdminAudit("billing_payment_updated", "system", `Payment method updated — ${brand} ending ${last4} (expires ${expiry})`);
    return adminBillingPayload();
  },
});

// v90 — super admin endpoints (appended — the v89 methods above are untouched)
Object.assign(superApi, {
  /** Platform revenue, per-org subscriptions and the merged invoice book */
  billing: () => {
    requireSuperAdmin();
    // v168 — dunning first: the invoice book shows the truth (Failed / suspended)
    applyBillingDunning();
    return superBillingPayload();
  },

  /** Move an organization to another plan / cycle (trial allowed here) */
  setOrgPlan: (body: { org_id?: string; plan_id?: string; cycle?: string }) => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const org = orgs.find((o) => o.id === String(body.org_id || ""));
    if (!org) throw { status: 404, detail: "Organization not found" };
    const planId = String(body.plan_id || "");
    if (!["trial", "growth"].includes(planId)) throw { status: 400, detail: "Plan must be trial or growth" };
    const cycle = (["monthly", "yearly"].includes(String(body.cycle)) ? String(body.cycle) : "monthly") as BillingCycle;
    org.plan = planId as SuperOrgPlan;
    saveSuperOrgs(orgs);
    const rec = orgBillingFor(org.id);
    if (planId === "trial") {
      rec.cycle = "monthly";
      rec.renewal = isoDaysFromNow(14);
      persistOrgBilling(org.id, rec);
      pushSuperAudit("org_plan_changed", "orgs", `${org.name} moved to the trial plan`, org.name);
      return superBillingPayload();
    }
    rec.cycle = cycle;
    rec.renewal = isoDaysFromNow(cycle === "yearly" ? 365 : 30);
    persistOrgBilling(org.id, rec);
    const inv = issueInvoice(org, planId as SuperOrgPlan, cycle);
    pushSuperAudit("org_plan_changed", "orgs", `${org.name} moved to the ${planId} plan (${cycle}) — invoice ${inv.number} issued`, org.name);
    return superBillingPayload();
  },
});

// ==================== v94 — CLIENT INTEGRATIONS (ADDITIVE) ====================
// API / Webhook / sync connections per (org × client). The SUPER ADMIN
// configures them on the platform console's Clients page; the org ADMIN only
// SEES the connected state (read-only badges) on their Clients page — no edit
// controls there. State persists in localStorage (ats_client_integrations),
// mirroring the v89/v90 knob pattern.

/** v104 — SUPER-ADMIN sandbox technical config for an API source. The Agency
 *  Admin NEVER sees any of this (they only see a green "API attached" chip);
 *  the Super Admin configures + tests it here in SANDBOX SIMULATION mode. */
export interface ApiSandboxConfig {
  source_name: string;
  provider: string;              // ProviderTemplateId (generic_rest default)
  base_url: string;
  endpoint_path: string;
  auth_type: string;             // api_key | bearer | oauth2 | basic | none
  credential_masked: string;     // placeholder like "sk_test_••••1234" — never a real secret
  sample_json: string;           // the sample response the sandbox "fetches"
  external_id_field: string;     // the provider's External Job ID field
  pagination: "none" | "page" | "cursor";
  page_size: number;
  scenario: string;              // selected ApiScenario for the next test
}

/** v104 — SUPER-ADMIN sandbox technical config for an Email source. */
export interface EmailSandboxConfig {
  source_name: string;
  sender_allowlist: string;      // "@medefis.com, jobs@clientvms.com"
  forward_address: string;       // the forwarding-address placeholder
  sample_subject: string;
  sample_body: string;
  process_attachments: boolean;
  external_id_field: string;     // what the Job ID is called in the email body
}

/** v104 — per-source live state: test result, last import attempt/success,
 *  recent error, counters and the idempotency refs (email message-ids,
 *  webhook event-ids, file fingerprints). */
export interface SourceState {
  last_test: { at: string; ok: boolean; scenario: string; message: string } | null;
  last_attempt: string | null;
  last_success: string | null;
  last_error: string | null;
  added: number;
  updated: number;
  processed_refs: string[];
  mapping_review: boolean;
}

export interface ClientIntegrationConfig {
  // v99 — the API PULL side: we fetch job orders from the CLIENT's endpoint
  api: { enabled: boolean; key: string; endpoint_url: string };
  webhook: { enabled: boolean; url: string; secret: string };
  gsa_sync: { enabled: boolean };
  job_board: { enabled: boolean };
  // v97 — email pusher thread + last sync health (shown on both consoles)
  // v101 — MULTIPLE thread addresses: a client can have 2–3+ mailboxes the job
  // orders arrive on (admin@…, notification@…, recruiter@…). `address` stays
  // the PRIMARY one (first) so older readers keep working.
  email_thread: { enabled: boolean; address: string; addresses?: string[] };
  // v99 — the SECOND email method: a dedicated ARYM inbox the client FORWARDS
  // job emails to (we parse them and create jobs)
  email_inbox: { enabled: boolean; address: string };
  // v104 — File/Feed source (ongoing file drops / sample file processing)
  // + the WhatsApp SANDBOX PLACEHOLDER (never required, never enabled here)
  file_feed: { enabled: boolean };
  whatsapp: { enabled: boolean };
  // v104 — super-admin technical sandbox configs (invisible to Agency Admin)
  api_sandbox: ApiSandboxConfig;
  email_sandbox: EmailSandboxConfig;
  // v104 — per-source live state (status, last test, attempts, errors)
  source_state: Record<string, SourceState>;
  last_sync_at: string | null;
  sync_error: string | null;
  // v99 — per-feed sync health: { at, found, imported } for every method
  feed_sync: Record<string, { at: string; found: number; imported: number }>;
}

/** v99 — the attachable job-feed methods. v104 — File/Feed + the WhatsApp
 *  sandbox placeholder join; manual add/excel still needs no attach. */
export type ClientFeedKind = "api" | "webhook" | "email_thread" | "email_inbox" | "file_feed" | "whatsapp";
export const FEED_LABELS: Record<ClientFeedKind, string> = {
  api: "API pull",
  webhook: "Webhook push",
  email_thread: "Email thread",
  email_inbox: "Email forward",
  file_feed: "File / Feed",
  whatsapp: "WhatsApp (sandbox)",
};
/** The feeds that run the real (sandbox) pipeline — WhatsApp is a placeholder. */
export const PIPELINE_FEEDS: ClientFeedKind[] = ["api", "webhook", "email_thread", "email_inbox", "file_feed"];

/** v99 — one job order extracted from a feed (preview → import). */
export interface FeedJobDraft {
  key: string;
  ref: string;
  title: string;
  client: string;
  facility: string;
  profession: string;
  specialty: string;
  city: string;
  state: string;
  zipcode: string;
  shift_time: string;
  guaranteed_hours: number;
  bill_rate: number;
  duration_weeks: number;
  start_date: string;
  openings: number;
  is_hot: boolean;
  description: string;
}

/** v97/v99 — older saved configs (pre-email-thread / pre-feeds) get the new
 *  fields filled in transparently. v104 — file_feed / whatsapp / sandbox
 *  configs / per-source state all normalize too. */
function normalizeIntegration(cfg: Partial<ClientIntegrationConfig> | undefined, client: string): ClientIntegrationConfig {
  const slug = client.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) || "client";
  const on = slug.length % 2 === 0;
  const hoursAgo = 2 + (slug.length % 22);
  const apiSandbox: ApiSandboxConfig = {
    source_name: `${client} — job orders API`,
    provider: String((cfg?.api_sandbox as any)?.provider || "generic_rest"),
    base_url: String((cfg?.api_sandbox as any)?.base_url || ""),
    endpoint_path: String((cfg?.api_sandbox as any)?.endpoint_path || ""),
    auth_type: String((cfg?.api_sandbox as any)?.auth_type || "api_key"),
    credential_masked: String((cfg?.api_sandbox as any)?.credential_masked || "sk_test_••••" + slug.slice(0, 4)),
    sample_json: String((cfg?.api_sandbox as any)?.sample_json || ""),
    external_id_field: String((cfg?.api_sandbox as any)?.external_id_field || "id"),
    pagination: ((cfg?.api_sandbox as any)?.pagination || "none") as ApiSandboxConfig["pagination"],
    page_size: Number((cfg?.api_sandbox as any)?.page_size || 25),
    scenario: String((cfg?.api_sandbox as any)?.scenario || "success"),
  };
  const emailSandbox: EmailSandboxConfig = {
    source_name: String((cfg?.email_sandbox as any)?.source_name || `${client} — job-order emails`),
    sender_allowlist: String((cfg?.email_sandbox as any)?.sender_allowlist || `@${slug}.com`),
    forward_address: String((cfg?.email_sandbox as any)?.forward_address || `jobs+${slug}@arym-ats.com`),
    sample_subject: String((cfg?.email_sandbox as any)?.sample_subject || "New job orders — weekly export"),
    sample_body: String((cfg?.email_sandbox as any)?.sample_body || "Hi, attached are this week's job orders. Please confirm receipt."),
    process_attachments: (cfg?.email_sandbox as any)?.process_attachments !== false,
    external_id_field: String((cfg?.email_sandbox as any)?.external_id_field || "Job ID"),
  };
  return {
    api: {
      enabled: !!cfg?.api?.enabled,
      key: String(cfg?.api?.key || randToken("ats_live_sk", 24)),
      endpoint_url: String((cfg?.api as any)?.endpoint_url || ""),
    },
    webhook: {
      enabled: !!cfg?.webhook?.enabled,
      url: String(cfg?.webhook?.url || `https://api.arym-ats.com/v1/hooks/jobs/${slug}`),
      secret: String(cfg?.webhook?.secret || randToken("whsec", 16)),
    },
    gsa_sync: { enabled: !!cfg?.gsa_sync?.enabled },
    job_board: { enabled: !!cfg?.job_board?.enabled },
    email_thread: (() => {
      // v101 — collect the saved list + the legacy primary into one deduped list
      const savedList = Array.isArray((cfg?.email_thread as any)?.addresses)
        ? ((cfg?.email_thread as any).addresses as unknown[]).map((a) => String(a).trim())
        : [];
      const primary = String(cfg?.email_thread?.address || "").trim();
      const addresses = Array.from(new Set([primary, ...savedList].filter(Boolean)));
      const fallback = on ? `jobs@${slug || "client"}.example.com` : "";
      return {
        enabled: cfg?.email_thread ? !!cfg.email_thread.enabled : on,
        address: addresses[0] || fallback,
        addresses: addresses.length ? addresses : fallback ? [fallback] : [],
      };
    })(),
    email_inbox: {
      enabled: !!cfg?.email_inbox?.enabled,
      address: String(cfg?.email_inbox?.address || `jobs+${slug}@arym-ats.com`),
    },
    file_feed: { enabled: !!cfg?.file_feed?.enabled },
    // the WhatsApp placeholder is NEVER enabled — Sandbox Simulation / Coming Later
    whatsapp: { enabled: false },
    api_sandbox: apiSandbox,
    email_sandbox: emailSandbox,
    source_state: ((cfg?.source_state && typeof cfg.source_state === "object" ? cfg.source_state : {}) as Record<string, SourceState>),
    last_sync_at: cfg?.last_sync_at || new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
    sync_error: cfg?.sync_error ?? null,
    feed_sync: (cfg?.feed_sync && typeof cfg.feed_sync === "object" ? cfg.feed_sync : {}) as ClientIntegrationConfig["feed_sync"],
  };
}

/** v99 — the URL+inbox defaults derive from the client name the same way
 *  everywhere (UI dialogs prefill them, the API fills them in on save). */
function feedSlugOf(client: string): string {
  return client.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) || "client";
}
const feedWebhookUrlOf = (client: string) => `https://api.arym-ats.com/v1/hooks/jobs/${feedSlugOf(client)}`;
const feedInboxOf = (client: string) => `jobs+${feedSlugOf(client)}@arym-ats.com`;

const CLIENT_INTEGRATIONS_LS_KEY = "ats_client_integrations";

function loadIntegrations(): Record<string, ClientIntegrationConfig> {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(CLIENT_INTEGRATIONS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    }
  } catch { /* ignore corrupt state */ }
  return {};
}
function saveIntegrations(all: Record<string, ClientIntegrationConfig>) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(CLIENT_INTEGRATIONS_LS_KEY, JSON.stringify(all));
  } catch { /* storage full — keep memory-only */ }
}

const integrationKeyOf = (orgId: string, client: string) => `${orgId}::${client.toLowerCase()}`;
const randToken = (prefix: string, len = 12) =>
  `${prefix}_${Array.from({ length: len }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("")}`;

/** Deterministic demo seed: even-named clients start connected (API + webhook),
 *  odd-named start off — so both states are visible without any setup. */
function integrationFor(orgId: string, client: string): ClientIntegrationConfig {
  const key = integrationKeyOf(orgId, client);
  const all = loadIntegrations();
  return normalizeIntegration(all[key], client);
}

/** Clients of an org — the live demo workspace reads the real mock jobs; the
 *  other orgs carry stable demo client names. */
function orgClientRows(orgId: string): { client: string; client_id: string | null; jobs: number; open_jobs: number }[] {
  const map = new Map<string, { client: string; client_id: string | null; jobs: number; open_jobs: number }>();
  const add = (name: string | null | undefined, cid: string | null, status: string | null) => {
    const name2 = (name || "").trim();
    if (!name2) return;
    if (!map.has(name2)) map.set(name2, { client: name2, client_id: cid, jobs: 0, open_jobs: 0 });
    const row = map.get(name2)!;
    row.jobs += 1;
    if (status === "open") row.open_jobs += 1;
  };
  if (orgId === ORG_ID) {
    for (const j of mockJobs) add(j.client || j.facility, j.client_id || null, j.status);
  } else {
    const demo: [string, string, number][] = [
      ["Trinity Health Network", "THN-1001", 6],
      ["Riverside Medical Group", "RMG-2210", 4],
      ["Summit Care Hospitals", "SCH-3095", 3],
    ];
    demo.forEach(([client, cid, jobs], i) => {
      map.set(client, { client, client_id: cid, jobs, open_jobs: Math.max(1, jobs - i) });
    });
  }
  // v95 — clients added from the platform console (records with no jobs yet)
  // must show up on the super admin's list too
  for (const rec of Object.values(loadClientRecords())) {
    if (rec.org_id !== orgId) continue;
    const key = rec.name;
    if (!map.has(key)) map.set(key, { client: rec.name, client_id: rec.client_id, jobs: 0, open_jobs: 0 });
    else if (rec.client_id) map.get(key)!.client_id = rec.client_id;
  }
  return [...map.values()].sort((a, b) => b.jobs - a.jobs);
}

Object.assign(superApi, {
  /** Platform-wide client list with integration configs (super admin only) */
  clients: () => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const out: {
      id: string; org_id: string; org_name: string; org_plan: string;
      client: string; client_id: string | null;
      jobs: number; open_jobs: number;
      integrations: ClientIntegrationConfig;
      // v110 — the email automation source status (state only, no addresses)
      email_automation: { configured: boolean; connected: boolean; enabled: boolean; method: string | null; health: string; pending: number; held: number };
    }[] = [];
    for (const org of orgs) {
      for (const row of orgClientRows(org.id)) {
        out.push({
          id: integrationKeyOf(org.id, row.client),
          org_id: org.id,
          org_name: org.name,
          org_plan: org.plan,
          client: row.client,
          client_id: row.client_id,
          jobs: row.jobs,
          open_jobs: row.open_jobs,
          integrations: integrationFor(org.id, row.client),
          // v110/v111 — the email automation source status (state only — the
          // full config lives behind the Manage dialog); v111 adds the sender
          // domains + last received/processed so the ONE email card + the org
          // health tab read the same single surface
          email_automation: (() => {
            const src = findEmailSource(org.id, row.client);
            return src
              ? { configured: true, connected: src.status === "connected", enabled: src.enabled, method: src.method, health: computeScheduleView(src).health, pending: loadEmailMessages().filter((m) => m.source_id === src.id && m.status === "pending").length, held: loadEmailMessages().filter((m) => m.source_id === src.id && (m.status === "needs_mapping" || m.status === "review")).length, senders: src.sender_allowlist || [], provider: src.provider, last_received_at: src.schedule?.last_email_received_at || null, last_processed_at: src.schedule?.last_email_processed_at || null, last_failure: src.schedule?.last_failure || null }
              : { configured: false, connected: false, enabled: false, method: null, health: "disconnected", pending: 0, held: 0, senders: [], provider: null, last_received_at: null, last_processed_at: null, last_failure: null };
          })(),
        });
      }
    }
    return out;
  },

  /** Save one client's integration config (super admin only) */
  saveClient: (body: { id?: string; integrations?: ClientIntegrationConfig }) => {
    requireSuperAdmin();
    const id = String(body.id || "");
    if (!id.includes("::")) throw { status: 400, detail: "Invalid client reference" };
    const [orgId, ...clientParts] = id.split("::");
    const client = clientParts.join("::");
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    const all = loadIntegrations();
    const prev = integrationFor(orgId, client);
    const b = body.integrations || {} as Partial<ClientIntegrationConfig>;
    const next: ClientIntegrationConfig = {
      api: {
        enabled: !!b.api?.enabled,
        key: (b.api?.key && String(b.api.key).trim()) || prev.api.key,
        // v99 — endpoint + inbox + per-feed health survive a super-admin save
        endpoint_url: String(b.api?.endpoint_url ?? prev.api.endpoint_url ?? "").trim(),
      },
      webhook: {
        enabled: !!b.webhook?.enabled,
        url: String(b.webhook?.url ?? prev.webhook.url ?? "").trim(),
        secret: (b.webhook?.secret && String(b.webhook.secret).trim()) || prev.webhook.secret,
      },
      gsa_sync: { enabled: !!b.gsa_sync?.enabled },
      job_board: { enabled: !!b.job_board?.enabled },
      email_thread: {
        enabled: b.email_thread ? !!b.email_thread.enabled : prev.email_thread.enabled,
        address: String(b.email_thread?.address ?? prev.email_thread.address ?? "").trim(),
        // v101 — the super console only knows the primary; keep the full list
        addresses: prev.email_thread.addresses,
      },
      email_inbox: {
        enabled: b.email_inbox ? !!b.email_inbox.enabled : prev.email_inbox.enabled,
        address: String(b.email_inbox?.address ?? prev.email_inbox.address ?? "").trim(),
      },
      // v104 — File/Feed + WhatsApp placeholder + sandbox configs + per-source
      // state survive a super-admin save (the super UI PATCHes them explicitly)
      file_feed: { enabled: b.file_feed ? !!b.file_feed.enabled : prev.file_feed.enabled },
      whatsapp: { enabled: false },
      api_sandbox: { ...prev.api_sandbox, ...(b.api_sandbox || {}) },
      email_sandbox: { ...prev.email_sandbox, ...(b.email_sandbox || {}) },
      source_state: b.source_state || prev.source_state || {},
      last_sync_at: new Date().toISOString(),
      sync_error: null,
      feed_sync: b.feed_sync || prev.feed_sync || {},
    };
    if (next.webhook.enabled && !next.webhook.url) {
      next.webhook.url = feedWebhookUrlOf(client);
    }
    if (next.email_inbox.enabled && !next.email_inbox.address) {
      next.email_inbox.address = feedInboxOf(client);
    }
    all[integrationKeyOf(orgId, client)] = next;
    saveIntegrations(all);
    pushSuperAudit(
      "client_integration_updated", "orgs",
      `${client} — API ${next.api.enabled ? "connected" : "disconnected"}, webhook ${next.webhook.enabled ? "on" : "off"}, email thread ${next.email_thread.enabled ? "on" : "off"}`,
      org?.name || orgId,
    );
    return { success: true, integrations: next };
  },
});

/** v97/v99 — human-readable problems with a client's connection setup.
 *  v100 — API / webhook need no admin-side config (managed on our side), so
 *  only the email feeds can raise a fault. v104 — a File/Feed source with no
 *  saved mapping and any source stuck in Mapping Review Required fault too. */
function integrationFaults(cfg: ClientIntegrationConfig): string[] {
  const faults: string[] = [];
  if (cfg.email_thread.enabled && !(cfg.email_thread.addresses?.length || cfg.email_thread.address)) faults.push("Email thread address missing");
  if (cfg.email_inbox.enabled && !cfg.email_inbox.address) faults.push("Forward inbox address missing");
  if (cfg.file_feed.enabled && !Object.values(loadIngestionMappings()).some((m) => m.source === "file_feed")) faults.push("File / Feed — no mapping approved yet (first file needs review)");
  for (const [kind, st] of Object.entries(cfg.source_state || {})) {
    if (st.mapping_review) faults.push(`${FEED_LABELS[kind as ClientFeedKind] || kind} — mapping review required`);
  }
  if (cfg.sync_error) faults.push(cfg.sync_error);
  return faults;
}

/** v94 — WRAP admin.clients(): same rollup rows PLUS the per-client job list
 *  (for the expandable rows the admin missed) and the READ-ONLY integration
 *  state (the admin sees "connected", only the super admin can change it). */
const _baseAdminClients = adminApi.clients.bind(adminApi);
adminApi.clients = () => {
  const rows = _baseAdminClients() as ReturnType<typeof _baseAdminClients>;
  return rows.map((row) => {
    const jobDetails = mockJobs
      .filter((j) => (j.client || j.facility || "Unassigned") === row.client)
      .slice(0, 25)
      .map((j) => ({
        id: j.id,
        title: j.title,
        status: j.status,
        is_hot: !!j.is_hot,
        openings: j.openings,
        bill_rate: j.bill_rate,
        profession: j.profession,
        specialty: j.specialty,
        start_date: j.start_date,
        created_at: j.created_at,
      }));
    const cfg = integrationFor(ORG_ID, row.client);
    return {
      ...row,
      job_details: jobDetails,
      integrations: {
        api: cfg.api.enabled,
        webhook: cfg.webhook.enabled,
        gsa_sync: cfg.gsa_sync.enabled,
        job_board: cfg.job_board.enabled,
        // v97 — email pusher thread + sync health (read-only for the admin)
        // v108 — the mailbox ADDRESS is gone: counts only, Super-Admin config
        email_thread: cfg.email_thread.enabled,
        email_threads_configured: (cfg.email_thread.addresses?.length ? cfg.email_thread.addresses : (cfg.email_thread.address ? [cfg.email_thread.address] : [])).filter(Boolean).length,
        last_sync_at: cfg.last_sync_at,
        sync_error: cfg.sync_error,
        faults: integrationFaults(cfg),
      },
    };
  });
};
// ==================== v95 — CLIENTS: FULL PRODUCTION CRUD (ADDITIVE) ====================
// Until now a "client" was just a name derived from jobs + an uploaded
// coversheet. Production needs real client records the admin can ADD, EDIT,
// PAUSE and DELETE, with contacts, notes, location/website details and a
// status — so this store (ats_client_records_v1, localStorage — the same
// mirror pattern as the v94 integrations + v80 coversheets) keeps one record
// per (org × client). Records auto-provision the first time a client appears
// (a job, an Excel import, a coversheet upload), so every client in the book
// of business becomes manageable immediately.
//
// RENAME CASCADE — renaming a client updates EVERYWHERE the name lives:
//   1. mockJobs.client (jobs keep pointing at the client)
//   2. job.client_id (the Job ID = Client ID rule stays intact)
//   3. the manager's coversheet store (clientCoversheets)
//   4. the super admin's integration configs (ats_client_integrations)
//   5. this records store itself
// DELETE GUARD — a client with live jobs cannot be deleted (409); archive it
// instead. Job-less clients delete cleanly (record + coversheet + integrations).

export interface ClientContact {
  id: string;
  name: string;
  role: string;
  email: string;
  phone: string;
}

export type ClientStatus = "active" | "paused" | "archived";

export interface ClientRecord {
  id: string;
  org_id: string;
  name: string;
  // v97 — the EXACT name this client appears under in the job list (jobs page
  // / Excel sheets). Empty → the record name itself is the job-list name.
  job_list_name: string;
  client_id: string | null;
  industry: string;
  location: string;
  website: string;
  // v147 — the client's MSP fee %, set on the Clients page (Add/Edit client).
  // The Deal Sheets calculator picks it up the moment the client is chosen;
  // null → the deal-type default applies. ("msp fee kaha se ayegi — clients
  // wale page me")
  msp_fee_pct: number | null;
  status: ClientStatus;
  notes: string;
  contacts: ClientContact[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

const CLIENT_RECORDS_LS_KEY = "ats_client_records_v1";
const clientRecordKey = (orgId: string, name: string) => `${orgId}::${(name || "").trim().toLowerCase()}`;

function loadClientRecords(): Record<string, ClientRecord> {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(CLIENT_RECORDS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    }
  } catch { /* ignore corrupt state */ }
  return {};
}
function saveClientRecords(all: Record<string, ClientRecord>) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(CLIENT_RECORDS_LS_KEY, JSON.stringify(all));
  } catch { /* storage full — keep memory-only */ }
}

/** The record for a client — auto-provisions an ACTIVE record the first time
 *  the client appears anywhere in the org (job / import / coversheet). */
function clientRecordFor(orgId: string, name: string): ClientRecord {
  const clean = (name || "").trim();
  const all = loadClientRecords();
  const key = clientRecordKey(orgId, clean);
  if (all[key]) return all[key];
  const rec: ClientRecord = {
    id: `cli-${uid()}`,
    org_id: orgId,
    name: clean,
    job_list_name: "",
    client_id: clientIdOf(clean),
    industry: "",
    location: "",
    website: "",
    msp_fee_pct: null,
    status: "active",
    notes: "",
    contacts: [],
    created_by: sessionUserName(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  all[key] = rec;
  saveClientRecords(all);
  return rec;
}

/** Rename a client EVERYWHERE (jobs, job client_ids, coversheets, integration
 *  configs, records). Case-insensitive match, exact new name everywhere. */
function renameClientEverywhere(orgId: string, from: string, to: string) {
  const f = (from || "").trim();
  const t = (to || "").trim();
  if (!f || !t || f.toLowerCase() === t.toLowerCase()) return;
  // 1. jobs (client + the Job ID = Client ID pairing moves with the record)
  for (const j of mockJobs) {
    if ((j.client || "").trim().toLowerCase() === f.toLowerCase()) {
      j.client = t;
      j.updated_at = new Date().toISOString();
    }
  }
  // 2. coversheets — the manager's per-client store
  if (clientCoversheets.has(f)) {
    clientCoversheets.set(t, clientCoversheets.get(f)!);
    clientCoversheets.delete(f);
    saveCoversheetMirror();
  }
  // 3. integration configs (super admin)
  const intgs = loadIntegrations();
  const fik = integrationKeyOf(orgId, f);
  const tik = integrationKeyOf(orgId, t);
  if (intgs[fik]) {
    intgs[tik] = intgs[fik];
    delete intgs[fik];
    saveIntegrations(intgs);
  }
  // 4. the records store itself
  const recs = loadClientRecords();
  const frk = clientRecordKey(orgId, f);
  const trk = clientRecordKey(orgId, t);
  if (recs[frk]) {
    recs[trk] = { ...recs[frk], name: t, updated_at: new Date().toISOString() };
    delete recs[frk];
    saveClientRecords(recs);
  }
  // 5. v108 — the versioned ingestion MAPPINGS follow the rename too: the
  // client keeps recognizing its files under the new name (same org + source
  // + fingerprint identity) and no mapping record is orphaned.
  const migrated = migrateIngestionMappings(loadIngestionMappings(), orgId, f, t);
  saveIngestionMappings(migrated);
}

/** Normalize the contacts array a dialog sends up (drop empty rows). */
function cleanContacts(input: any): ClientContact[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((c: any) => ({
      id: String(c?.id || `ct-${uid()}`),
      name: String(c?.name || "").trim(),
      role: String(c?.role || "").trim(),
      email: String(c?.email || "").trim(),
      phone: String(c?.phone || "").trim(),
    }))
    .filter((c) => c.name || c.email || c.phone);
}

const CLIENT_STATUSES: ClientStatus[] = ["active", "paused", "archived"];
const normStatus = (v: any): ClientStatus => (CLIENT_STATUSES.includes(v) ? v : "active");

/** Every client NAME in the org — jobs first, then record-only clients. */
function orgAllClientNames(orgId: string): string[] {
  const set = new Set<string>();
  if (orgId === ORG_ID) {
    for (const j of mockJobs) { const c = (j.client || "").trim(); if (c) set.add(c); }
  } else {
    for (const row of orgClientRows(orgId)) set.add(row.client);
  }
  for (const rec of Object.values(loadClientRecords())) {
    if (rec.org_id === orgId) set.add(rec.name);
  }
  return [...set];
}

/** Placements running for a client (PLACED submissions on its jobs). */
function clientPlacements(orgId: string, clientName: string): number {
  const jobIds = new Set(
    mockJobs.filter((j) => j.organization_id === orgId && (j.client || j.facility || "").trim() === clientName).map((j) => j.id),
  );
  return mockSubmissions.filter((s) => s.status === "active" && s.stage === "PLACED" && jobIds.has(s.job_id)).length;
}

/** Shared body-shape for clientCreate / clientUpdate / clientCreateSuper.
 *  v147 — msp_fee_pct rides along (null = no per-client override, the
 *  deal-type default applies). */
function clientFieldsFromBody(body: any) {
  return {
    job_list_name: body.job_list_name != null ? String(body.job_list_name).trim() : undefined,
    client_id: body.client_id != null ? String(body.client_id).trim() || null : undefined,
    industry: body.industry != null ? String(body.industry).trim() : undefined,
    location: body.location != null ? String(body.location).trim() : undefined,
    website: body.website != null ? String(body.website).trim() : undefined,
    status: body.status != null ? normStatus(body.status) : undefined,
    notes: body.notes != null ? String(body.notes) : undefined,
    contacts: body.contacts != null ? cleanContacts(body.contacts) : undefined,
    msp_fee_pct:
      body.msp_fee_pct === undefined
        ? undefined
        : body.msp_fee_pct === null || body.msp_fee_pct === ""
          ? null
          : Number.isFinite(Number(body.msp_fee_pct)) && Number(body.msp_fee_pct) >= 0
            ? Number(body.msp_fee_pct)
            : null,
  };
}

/** v97 — the name a record is known by in the JOB LIST (alias or own name). */
const jobListNameOf = (rec: ClientRecord) => (rec.job_list_name || "").trim() || rec.name;

/** Find the client record that owns a job-list client name (by alias or name). */
function recordForJobListName(orgId: string, clientName: string, recs?: ClientRecord[]): ClientRecord | undefined {
  const list = recs || Object.values(loadClientRecords()).filter((r) => r.org_id === orgId);
  const needle = (clientName || "").trim().toLowerCase();
  return list.find((r) => r.name.toLowerCase() === needle || jobListNameOf(r).toLowerCase() === needle);
}

Object.assign(adminApi, {
  /** ADD a client (admin console — "Add client" dialog) */
  clientCreate: (body: any) => {
    requireAdmin("view_clients");
    const name = String(body.name || "").trim();
    if (!name) throw { status: 400, detail: "Client name is required" };
    if (name.length < 2) throw { status: 400, detail: "Client name is too short" };
    const existing = orgAllClientNames(ORG_ID);
    if (existing.some((n) => n.toLowerCase() === name.toLowerCase())) {
      throw { status: 409, detail: `A client named "${name}" already exists` };
    }
    const fields = clientFieldsFromBody(body);
    const rec: ClientRecord = {
      id: `cli-${uid()}`,
      org_id: ORG_ID,
      name,
      job_list_name: fields.job_list_name || "",
      client_id: fields.client_id || clientIdOf(name),
      industry: fields.industry || "",
      location: fields.location || "",
      website: fields.website || "",
      msp_fee_pct: fields.msp_fee_pct ?? null,
      status: fields.status || "active",
      notes: fields.notes || "",
      contacts: fields.contacts || [],
      created_by: sessionUserName(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const all = loadClientRecords();
    all[clientRecordKey(ORG_ID, name)] = rec;
    saveClientRecords(all);
    pushAdminAudit("client_added", "system", `Client added — ${name}${rec.job_list_name && rec.job_list_name !== name ? ` (in job list: ${rec.job_list_name})` : ""}`);
    return rec;
  },

  /** EDIT a client — rename cascades everywhere; job's client_id follows. */
  clientUpdate: (body: any) => {
    requireAdmin("view_clients");
    const current = String(body.client || "").trim();
    if (!current) throw { status: 400, detail: "Client is required" };
    const all = loadClientRecords();
    const key = clientRecordKey(ORG_ID, current);
    const rec = all[key] || clientRecordFor(ORG_ID, current);
    const fields = clientFieldsFromBody(body);
    const next = String(body.name || "").trim();
    // rename → unique-check against every OTHER client, then cascade
    if (next && next.toLowerCase() !== current.toLowerCase()) {
      if (next.length < 2) throw { status: 400, detail: "Client name is too short" };
      const others = orgAllClientNames(ORG_ID).filter((n) => n.toLowerCase() !== current.toLowerCase());
      if (others.some((n) => n.toLowerCase() === next.toLowerCase())) {
        throw { status: 409, detail: `A client named "${next}" already exists` };
      }
      renameClientEverywhere(ORG_ID, current, next);
      const moved = loadClientRecords();
      const movedRec = moved[clientRecordKey(ORG_ID, next)];
      if (fields.job_list_name !== undefined) movedRec.job_list_name = fields.job_list_name;
      if (fields.client_id !== undefined) movedRec.client_id = fields.client_id || clientIdOf(next);
      if (fields.industry !== undefined) movedRec.industry = fields.industry;
      if (fields.location !== undefined) movedRec.location = fields.location;
      if (fields.website !== undefined) movedRec.website = fields.website;
      if (fields.msp_fee_pct !== undefined) movedRec.msp_fee_pct = fields.msp_fee_pct;
      if (fields.status !== undefined) movedRec.status = fields.status;
      if (fields.notes !== undefined) movedRec.notes = fields.notes;
      if (fields.contacts !== undefined) movedRec.contacts = fields.contacts;
      movedRec.updated_at = new Date().toISOString();
      saveClientRecords(moved);
      pushAdminAudit("client_renamed", "system", `Client renamed — ${current} is now ${next}`);
      if (fields.client_id !== undefined) {
        for (const j of mockJobs) {
          if ((j.client || "").trim() === next) j.client_id = movedRec.client_id;
        }
      }
      return movedRec;
    }
    if (fields.job_list_name !== undefined) rec.job_list_name = fields.job_list_name;
    if (fields.client_id !== undefined) rec.client_id = fields.client_id || clientIdOf(rec.name);
    if (fields.industry !== undefined) rec.industry = fields.industry;
    if (fields.location !== undefined) rec.location = fields.location;
    if (fields.website !== undefined) rec.website = fields.website;
    if (fields.msp_fee_pct !== undefined) rec.msp_fee_pct = fields.msp_fee_pct;
    if (fields.status !== undefined) rec.status = fields.status;
    if (fields.notes !== undefined) rec.notes = fields.notes;
    if (fields.contacts !== undefined) rec.contacts = fields.contacts;
    rec.updated_at = new Date().toISOString();
    all[key] = rec;
    saveClientRecords(all);
    // the Job ID = Client ID rule — jobs follow the record's client_id
    if (fields.client_id !== undefined) {
      for (const j of mockJobs) {
        if ((j.client || "").trim() === rec.name) j.client_id = rec.client_id;
      }
    }
    pushAdminAudit(
      "client_updated",
      "system",
      `Client updated — ${rec.name} (${rec.status}${rec.contacts.length ? ` · ${rec.contacts.length} contact${rec.contacts.length === 1 ? "" : "s"}` : ""})`,
    );
    return rec;
  },

  /** DELETE a client — blocked while jobs point at it (archive instead). */
  clientDelete: (body: any) => {
    requireAdmin("view_clients");
    const name = String(body.client || "").trim();
    if (!name) throw { status: 400, detail: "Client is required" };
    const jobCount = mockJobs.filter((j) => (j.client || "").trim() === name).length;
    if (jobCount > 0) {
      throw { status: 409, detail: `Client has ${jobCount} job${jobCount === 1 ? "" : "s"} — archive it instead, or move the jobs first` };
    }
    const all = loadClientRecords();
    delete all[clientRecordKey(ORG_ID, name)];
    saveClientRecords(all);
    if (clientCoversheets.has(name)) {
      clientCoversheets.delete(name);
      saveCoversheetMirror();
    }
    const intgs = loadIntegrations();
    const ik = integrationKeyOf(ORG_ID, name);
    if (intgs[ik]) {
      delete intgs[ik];
      saveIntegrations(intgs);
    }
    pushAdminAudit("client_deleted", "system", `Client deleted — ${name}`);
    return { ok: true, client: name };
  },

  /** Coversheet upload/replace from the ADMIN console — same shared store the
   *  manager uses, so admin + manager always see the same file. */
  clientSetCoversheet: (body: any) => {
    requireAdmin();
    const name = String(body.client || "").trim();
    if (!name) throw { status: 400, detail: "Client is required" };
    const fileName = String(body.file_name || "").trim();
    if (!fileName) throw { status: 400, detail: "Coversheet file is required" };
    clientCoversheets.set(name, {
      file_name: fileName,
      url: body.url || null,
      data_url: body.data_url || null,
      uploaded_at: new Date().toISOString(),
      uploaded_by: sessionUserName(),
    });
    saveCoversheetMirror();
    pushAdminAudit("coversheet_uploaded", "system", `Coversheet uploaded for ${name} — ${fileName}`);
    return { ok: true, client: name, file_name: fileName };
  },

  clientRemoveCoversheet: (body: any) => {
    requireAdmin();
    const name = String(body.client || "").trim();
    if (!name) throw { status: 400, detail: "Client is required" };
    clientCoversheets.delete(name);
    saveCoversheetMirror();
    pushAdminAudit("coversheet_removed", "system", `Coversheet removed for ${name}`);
    return { ok: true, client: name };
  },
});

/** v95 — FINAL wrap of admin.clients(): the v94 rows (jobs rollup + coversheet
 *  + job_details + read-only integrations) PLUS the production record fields
 *  (status / notes / contacts / details / placements) PLUS record-only clients
 *  that have no jobs yet. Archived clients sink to the bottom of the list. */
const _v94AdminClients = adminApi.clients.bind(adminApi);
adminApi.clients = () => {
  const rows = _v94AdminClients() as any[];
  const recs = loadClientRecords();
  const recList = Object.values(recs).filter((r) => r.org_id === ORG_ID);
  const recFor = (clientName: string) => recordForJobListName(ORG_ID, clientName, recList);
  const enriched = rows.map((row) => {
    // v97 — the record may own this job-list name through its alias
    const rec = recFor(row.client) || recs[clientRecordKey(ORG_ID, row.client)];
    // v97 — the coversheet lives under the name it was uploaded with (the job
    // row's key OR the record's own name) — try both
    const cs = clientCoversheets.get(row.client)
      || (rec ? clientCoversheets.get(rec.name) : undefined)
      || (rec ? clientCoversheets.get(jobListNameOf(rec)) : undefined);
    return {
      ...row,
      // v97 — official display name + the alias used in the job list
      display_name: rec?.name || row.client,
      job_list_name: rec ? jobListNameOf(rec) : row.client,
      client_id: rec?.client_id || row.client_id,
      // v147 — the client's MSP fee from its record (null → deal-type default
      // applies; the Deal Sheets calculator reads this)
      msp_fee_pct: rec ? (rec.msp_fee_pct ?? null) : null,
      status: rec?.status || "active",
      notes: rec?.notes || "",
      contacts: rec?.contacts || [],
      industry: rec?.industry || "",
      location: rec?.location || "",
      website: rec?.website || "",
      placements: clientPlacements(ORG_ID, row.client),
      // v99 — FULL job-feed config: the admin attaches / syncs / detaches
      feeds: feedsPayloadFor(ORG_ID, row.client),
      coversheet: cs
        ? {
            file_name: cs.file_name,
            uploaded_at: cs.uploaded_at,
            uploaded_by: cs.uploaded_by,
            fillable: Boolean(cs.url || cs.data_url),
            // v97 — every page of the coversheet (2–3 files form one sheet)
            pages: cs.files?.length || 1,
            files: (cs.files || []).map((f) => ({
              id: f.id, file_name: f.file_name, is_default: f.is_default, uploaded_at: f.uploaded_at, uploaded_by: f.uploaded_by,
            })),
          }
        : null,
    };
  });
  // record-only clients (added but no jobs yet) — they must show up too.
  // v97 — a record whose job-list alias already matched a job-derived row is
  // NOT duplicated here.
  const seen = new Set(rows.map((r) => String(r.client).toLowerCase()));
  const extra = Object.values(recs).filter((r) =>
    r.org_id === ORG_ID &&
    !seen.has(r.name.toLowerCase()) &&
    !seen.has(jobListNameOf(r).toLowerCase()),
  );
  const extraRows = extra.map((rec) => {
    // v97 — record-only rows key integrations by the record name (same key the
    // super console uses); the coversheet may sit under either name
    const cfg = integrationFor(ORG_ID, rec.name);
    const cs = clientCoversheets.get(rec.name) || clientCoversheets.get(jobListNameOf(rec));
    return {
      client: rec.name,
      display_name: rec.name,
      job_list_name: jobListNameOf(rec),
      client_id: rec.client_id,
      jobs: 0,
      open_jobs: 0,
      submissions: 0,
      placements: 0,
      coversheet: cs
        ? {
            file_name: cs.file_name,
            uploaded_at: cs.uploaded_at,
            uploaded_by: cs.uploaded_by,
            fillable: Boolean(cs.url || cs.data_url),
            pages: cs.files?.length || 1,
            files: (cs.files || []).map((f) => ({
              id: f.id, file_name: f.file_name, is_default: f.is_default, uploaded_at: f.uploaded_at, uploaded_by: f.uploaded_by,
            })),
          }
        : null,
      job_details: [] as any[],
      integrations: {
        api: cfg.api.enabled, webhook: cfg.webhook.enabled, gsa_sync: cfg.gsa_sync.enabled, job_board: cfg.job_board.enabled,
        email_thread: cfg.email_thread.enabled, email_threads_configured: (cfg.email_thread.addresses?.length ? cfg.email_thread.addresses : (cfg.email_thread.address ? [cfg.email_thread.address] : [])).filter(Boolean).length,
        last_sync_at: cfg.last_sync_at, sync_error: cfg.sync_error, faults: integrationFaults(cfg),
      },
      // v99 — full job-feed config on record-only rows too
      feeds: feedsPayloadFor(ORG_ID, rec.name),
      status: rec.status,
      msp_fee_pct: rec.msp_fee_pct ?? null,
      notes: rec.notes,
      contacts: rec.contacts,
      industry: rec.industry,
      location: rec.location,
      website: rec.website,
    };
  });
  const all = [...enriched, ...extraRows];
  const rank = (r: any) => (r.status === "archived" ? 1 : 0);
  return all.sort((a, b) => rank(a) - rank(b) || b.jobs - a.jobs || a.client.localeCompare(b.client));
};

// ==================== v95 — SUPER ADMIN: PLATFORM CLIENT MANAGEMENT ====================
// The super admin's Clients page can now ADD a client under any organization
// and EDIT its details (name / ID / industry / location / website / status /
// notes / contacts). Integrations stay in saveClient (PATCH).

Object.assign(superApi, {
  /** Platform-level "Add client" (super admin) */
  clientCreateSuper: (body: any) => {
    requireSuperAdmin();
    const orgId = String(body.org_id || "").trim();
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const name = String(body.name || "").trim();
    if (!name) throw { status: 400, detail: "Client name is required" };
    if (name.length < 2) throw { status: 400, detail: "Client name is too short" };
    const existing = orgAllClientNames(orgId);
    if (existing.some((n) => n.toLowerCase() === name.toLowerCase())) {
      throw { status: 409, detail: `A client named "${name}" already exists in ${org.name}` };
    }
    const fields = clientFieldsFromBody(body);
    const rec: ClientRecord = {
      id: `cli-${uid()}`,
      org_id: orgId,
      name,
      job_list_name: fields.job_list_name || "",
      client_id: fields.client_id || clientIdOf(name),
      industry: fields.industry || "",
      location: fields.location || "",
      website: fields.website || "",
      msp_fee_pct: fields.msp_fee_pct ?? null,
      status: fields.status || "active",
      notes: fields.notes || "",
      contacts: fields.contacts || [],
      created_by: "Super Admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const all = loadClientRecords();
    all[clientRecordKey(orgId, name)] = rec;
    saveClientRecords(all);
    pushSuperAudit("client_added", "orgs", `Client added — ${name} (organization ${org.name})`, org.name);
    return rec;
  },

  /** Platform-level "Edit details" (super admin) — integrations untouched */
  clientUpdateSuper: (body: any) => {
    requireSuperAdmin();
    const id = String(body.id || "");
    if (!id.includes("::")) throw { status: 400, detail: "Invalid client reference" };
    const [orgId, ...clientParts] = id.split("::");
    const client = clientParts.join("::");
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const all = loadClientRecords();
    const key = clientRecordKey(orgId, client);
    let rec = all[key] || null;
    if (!rec) {
      // v109 — the id may arrive lowercased from a job-derived client ("Aya
      // Healthcare" → "org::aya healthcare"). Resolve the CANONICAL display
      // name first: updating such a client must rest on the existing record /
      // job-derived name, never create a second lowercase record next to it.
      const canonical = orgAllClientNames(orgId).find((n) => n.toLowerCase() === client.toLowerCase());
      const recKey = clientRecordKey(orgId, canonical || client);
      rec = all[recKey] || null;
      if (!rec) {
        // job-derived client with no record yet — provision it under the
        // canonical name so there is exactly ONE record for the client
        rec = clientRecordFor(orgId, canonical || client);
      }
      rec.status = rec.status || "active";
    }
    const fields = clientFieldsFromBody(body);
    if (fields.job_list_name !== undefined) rec.job_list_name = fields.job_list_name;
    if (fields.client_id !== undefined) rec.client_id = fields.client_id || clientIdOf(rec.name);
    if (fields.industry !== undefined) rec.industry = fields.industry;
    if (fields.location !== undefined) rec.location = fields.location;
    if (fields.website !== undefined) rec.website = fields.website;
    if (fields.msp_fee_pct !== undefined) rec.msp_fee_pct = fields.msp_fee_pct;
    if (fields.status !== undefined) rec.status = fields.status;
    if (fields.notes !== undefined) rec.notes = fields.notes;
    if (fields.contacts !== undefined) rec.contacts = fields.contacts;
    rec.updated_at = new Date().toISOString();
    // v109 — persist under the record's OWN key (the canonical name), never
    // under the raw (possibly lowercased) id — that was the duplicate's origin
    all[clientRecordKey(orgId, rec.name)] = rec;
    saveClientRecords(all);
    pushSuperAudit("client_updated", "orgs", `Client details updated — ${rec.name} (${org.name})`, org.name);
    return rec;
  },
});

/** v95 — super clients() rows now carry the record's status + details + contact
 *  count (records exist for any org the super admin added clients to). */
const _v94SuperClients = (superApi as any).clients.bind(superApi);
(superApi as any).clients = () => {
  const rows = _v94SuperClients() as any[];
  const recs = loadClientRecords();
  return rows.map((row) => {
    // v97 — match the record by name OR its job-list alias
    const recList = Object.values(recs).filter((r) => r.org_id === row.org_id);
    const rec = recordForJobListName(row.org_id, row.client, recList) || recs[clientRecordKey(row.org_id, row.client)];
    const cfg = integrationFor(row.org_id, row.client);
    return {
      ...row,
      display_name: rec?.name || row.client,
      job_list_name: rec ? jobListNameOf(rec) : row.client,
      status: rec?.status || "active",
      // v147 — the record's MSP fee rides the super rows too (the shared
      // ClientFormDialog edits it from either console)
      msp_fee_pct: rec ? (rec.msp_fee_pct ?? null) : null,
      contacts_count: rec?.contacts?.length || 0,
      industry: rec?.industry || "",
      location: rec?.location || "",
      website: rec?.website || "",
      notes: rec?.notes || "",
      contacts: rec?.contacts || [],
      client_id: rec?.client_id || row.client_id,
      // v97/v109 — the SUPER console owns the technical configuration: the
      // email-thread pusher card needs the mailbox address to display and
      // edit, so the FULL config stays here (the redaction is the ADMIN
      // payload's job — feedsPayloadFor/redactFeedsForAdmin). The count is
      // kept alongside for the collapsed chips.
      integrations: {
        ...row.integrations,
        email_thread: {
          enabled: cfg.email_thread.enabled,
          address: cfg.email_thread.address || "",
          addresses: cfg.email_thread.addresses || [],
        },
        email_threads_configured: (cfg.email_thread.addresses?.length ? cfg.email_thread.addresses : (cfg.email_thread.address ? [cfg.email_thread.address] : [])).filter(Boolean).length,
        last_sync_at: cfg.last_sync_at,
        sync_error: cfg.sync_error,
        faults: integrationFaults(cfg),
      },
    };
  });
};

// ==================== v97 — COVERSHEET PAGES + RECRUITER SELF-ASSIGN ====================

Object.assign(adminApi, {
  /** v97 — REPLACE a client's coversheet with a multi-page set (2–3 files form
   *  ONE coversheet). Every file carries is_default; the default page's data
   *  mirrors to the top-level url/data_url so the manager's packet-fill flow
   *  keeps working unchanged. A full rewrite — the admin sends the whole set. */
  clientSetCoversheetFiles: (body: any) => {
    requireAdmin();
    const name = String(body.client || "").trim();
    if (!name) throw { status: 400, detail: "Client is required" };
    const incoming: any[] = Array.isArray(body.files) ? body.files : [];
    if (!incoming.length) throw { status: 400, detail: "At least one coversheet page is required" };
    if (incoming.length > 5) throw { status: 400, detail: "A coversheet can have at most 5 pages" };
    const now = new Date().toISOString();
    // v97 — pages re-sent from the dialog keep their stored payload when the
    // client only carries the metadata (id + file_name, empty data_url)
    const prevFiles = clientCoversheets.get(name)?.files || [];
    const files: CoverSheetFile[] = incoming.map((f, i) => {
      const id = String(f.id || `cs-${uid()}`);
      const prevSame = prevFiles.find((p) => p.id === id);
      return {
        id,
        file_name: String(f.file_name || `coversheet-page-${i + 1}`).trim(),
        url: f.url || (f.data_url ? null : prevSame?.url || null),
        data_url: f.data_url || prevSame?.data_url || null,
        is_default: !!f.is_default,
        uploaded_at: now,
        uploaded_by: sessionUserName(),
      };
    });
    const defIdx = files.findIndex((f) => f.is_default);
    const def = files[defIdx >= 0 ? defIdx : 0];
    files.forEach((f, i) => { f.is_default = i === (defIdx >= 0 ? defIdx : 0); });
    clientCoversheets.set(name, {
      file_name: def.file_name,
      url: def.url,
      data_url: def.data_url,
      uploaded_at: now,
      uploaded_by: sessionUserName(),
      files,
    });
    saveCoversheetMirror();
    pushAdminAudit(
      "coversheet_uploaded", "system",
      `Coversheet updated for ${name} — ${files.length} page${files.length === 1 ? "" : "s"}, default: ${def.file_name}`,
    );
    return { ok: true, client: name, pages: files.length, default: def.file_name };
  },
});

// ==================== v99 — ADMIN JOB FEEDS (ADDITIVE) ====================
// The admin Clients page manages HOW a client's jobs stay updated:
//   API (2 ways)      — API pull (fetch the client's endpoint) + Webhook push
//   Email (2 ways)    — Email thread (parse the thread's emails) + Email
//                       forward (client forwards to a dedicated ARYM inbox)
//   Manual (2 ways)   — Add job / Excel upload (the v98 Add-Job dialog)
// Sync = PREVIEW first: extracted job orders land in a preview table and only
// the rows the admin ticks are imported as real jobs. Nothing else on the
// admin/recruiter/manager consoles is touched by this block.

/** Deterministic-enough PRNG so a preview's rows stay stable for the hour. */
function _feedPrng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h |= 0; h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FEED_POOL = {
  professions: ["RN", "LPN / LVN", "Radiology Tech", "Respiratory Therapist", "Physical Therapist", "Surgical Tech", "Phlebotomist", "Medical Assistant"],
  specialties: ["ICU", "Emergency", "Med-Surg", "Telemetry", "OR", "Cath Lab", "L&D", "PACU", "Step-down", "Oncology"],
  shifts: ["Day 3x12", "Night 3x12", "Day 4x10", "Night 4x10", "Mid 3x12", "Day 5x8", "Rotating 3x12"],
  locations: [
    ["Phoenix", "AZ", "85004"], ["Denver", "CO", "80202"], ["Austin", "TX", "78701"],
    ["Charlotte", "NC", "28202"], ["Columbus", "OH", "43215"], ["Nashville", "TN", "37203"],
    ["Sacramento", "CA", "95814"], ["Tampa", "FL", "33602"], ["Portland", "OR", "97205"],
    ["Pittsburgh", "PA", "15222"], ["Boise", "ID", "83702"], ["Milwaukee", "WI", "53202"],
  ],
  facilities: ["Main Campus", "Medical Center", "Regional Hospital", "North Tower", "West Wing", "Children's Hospital"],
};

/** Generate the job orders a feed "extracted" — realistic demo data, deduped
 *  against the jobs the client ALREADY has so re-syncs eventually run dry. */
function feedOrderDrafts(client: string, feed: ClientFeedKind, want: number): FeedJobDraft[] {
  const hourBucket = Math.floor(Date.now() / 3600_000);
  const rnd = _feedPrng(`${client}|${feed}|${hourBucket}`);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
  const existing = new Set(
    mockJobs
      .filter((j) => (j.client || "").trim().toLowerCase() === client.trim().toLowerCase())
      .map((j) => `${(j.title || "").toLowerCase()}|${(j.facility || "").toLowerCase()}|${(j.shift_time || "").toLowerCase()}`),
  );
  const drafts: FeedJobDraft[] = [];
  let guard = 0;
  while (drafts.length < want && guard < 40) {
    guard += 1;
    const prof = pick(FEED_POOL.professions);
    const spec = pick(FEED_POOL.specialties);
    const shift = pick(FEED_POOL.shifts);
    const [city, state, zip] = pick(FEED_POOL.locations);
    const facility = `${client.split(" ")[0]} ${pick(FEED_POOL.facilities)}`;
    const gh = pick([36, 40]);
    const br = prof === "RN" ? 62 + Math.floor(rnd() * 34) : 38 + Math.floor(rnd() * 26);
    const startDate = format(new Date(Date.now() + (7 + Math.floor(rnd() * 28)) * 86400_000), "yyyy-MM-dd");
    const title = [prof, spec, shift, facility].filter(Boolean).join(" - ");
    const key = `${title}|${facility}|${shift}`.toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    const ref = `${feed.slice(0, 3).toUpperCase()}-${1000 + Math.floor(rnd() * 9000)}`;
    drafts.push({
      key: `draft-${hourBucket}-${guard}-${Math.floor(rnd() * 1e6)}`,
      ref,
      title,
      client,
      facility,
      profession: prof,
      specialty: spec,
      city,
      state,
      zipcode: zip,
      shift_time: shift,
      guaranteed_hours: gh,
      bill_rate: br,
      duration_weeks: pick([8, 13, 26]),
      start_date: startDate,
      openings: 1 + Math.floor(rnd() * 3),
      is_hot: rnd() < 0.25,
      description: `Imported via ${FEED_LABELS[feed]} for ${client}. Source ref ${ref}.`,
    });
  }
  return drafts;
}

/** The "source" line a preview shows — where these orders came from.
 *  v100 — API / webhook are managed on our side, so no URL drama. */
function feedSourceLine(cfg: ClientIntegrationConfig, feed: ClientFeedKind): string {
  // v108 — NON-TECHNICAL lines only: this string ships in the ADMIN API
  // response (sync preview), so no mailbox addresses, endpoints or internals.
  if (feed === "api") return "Client API — job orders pulled just now";
  if (feed === "webhook") return "Webhook — latest push from the client's system parsed";
  if (feed === "file_feed") return "File / Feed — job files processed through the saved mapping";
  if (feed === "whatsapp") return "WhatsApp — Sandbox Simulation · Coming Later";
  if (feed === "email_thread") {
    const count = (cfg.email_thread.addresses?.length ? cfg.email_thread.addresses : (cfg.email_thread.address ? [cfg.email_thread.address] : [])).filter(Boolean).length;
    return count > 1
      ? `Client email threads (${count} connected) — latest email parsed`
      : "Client email thread — latest email parsed";
  }
  return "Forward inbox — latest forwarded email parsed";
}

Object.assign(adminApi, {
  /** v99 — ATTACH / EDIT / DETACH a client's job feeds (admin console).
   *  Feeds written under EVERY name the client is known by (record name +
   *  job-list alias) so every reader finds the same config. */
  clientSaveFeeds: (body: { client?: string; feeds?: Partial<Record<ClientFeedKind, any>> }) => {
    requireAdmin();
    const client = String(body.client || "").trim();
    if (!client) throw { status: 400, detail: "Client is required" };
    const b = body.feeds || {};
    const all = loadIntegrations();
    // the config starts from whatever key the row reader uses, then is copied
    // to every alias key (record name / job-list name)
    const rec = recordForJobListName(ORG_ID, client);
    const primaryKey = integrationKeyOf(ORG_ID, client);
    const cfg = integrationFor(ORG_ID, client);
    if (b.api) {
      // v100 — the API connection is set up on OUR side (the admin never
      // touches endpoints or keys): attaching just flips it on.
      cfg.api = {
        enabled: !!b.api.enabled,
        key: (b.api.key && String(b.api.key).trim()) || cfg.api.key,
        endpoint_url: String(b.api.endpoint_url ?? cfg.api.endpoint_url ?? "").trim(),
      };
      if (b.api.enabled) {
        cfg.source_state = { ...cfg.source_state, api: { ...stateOf(cfg, "api"), last_attempt: null, last_error: null, mapping_review: false } };
      }
    }
    if (b.webhook) {
      cfg.webhook = {
        enabled: !!b.webhook.enabled,
        url: String(b.webhook.url ?? cfg.webhook.url ?? "").trim() || feedWebhookUrlOf(client),
        secret: (b.webhook.secret && String(b.webhook.secret).trim()) || cfg.webhook.secret,
      };
      if (b.webhook.enabled) {
        cfg.source_state = { ...cfg.source_state, webhook: { ...stateOf(cfg, "webhook"), last_attempt: null, last_error: null, mapping_review: false } };
      }
    }
    if (b.email_thread) {
      // v108 — the AGENCY ADMIN attaches the email feed with one click; the
      // MAILBOXES themselves are Super-Admin technical config (the admin API
      // never reads or writes addresses). Values sent by the admin are IGNORED
      // — the existing super-admin configuration is preserved untouched.
      const hadAddresses = !!(cfg.email_thread.addresses?.length || String(cfg.email_thread.address || "").trim());
      cfg.email_thread = {
        enabled: !!b.email_thread.enabled,
        address: String(cfg.email_thread.address ?? "").trim(),
        addresses: cfg.email_thread.addresses ?? [],
      };
      if (cfg.email_thread.enabled && !hadAddresses) {
        throw { status: 409, detail: "Email thread attached — but no mailbox is connected yet. The ARYM team connects the client's mailboxes (Super Admin → organization → Clients & integrations); nothing else is needed from you." };
      }
    }
    if (b.email_inbox) {
      // v108 — same rule: attach/detach only. The forward-inbox address is
      // Super-Admin config and is never accepted from (or shown to) the admin.
      const hadInbox = !!String(cfg.email_inbox.address || "").trim();
      cfg.email_inbox = {
        enabled: !!b.email_inbox.enabled,
        address: String(cfg.email_inbox.address ?? "").trim(),
      };
      if (cfg.email_inbox.enabled && !hadInbox) {
        throw { status: 409, detail: "Email forward attached — but the forwarding inbox is not set up yet. The ARYM team configures it (Super Admin → organization → Clients & integrations); nothing else is needed from you." };
      }
    }
    if (b.file_feed) {
      // v104 — the File/Feed source: enabled here, the first file then teaches
      // ARYM the format (mapping review) before anything imports
      cfg.file_feed = { enabled: !!b.file_feed.enabled };
    }
    if (b.whatsapp) {
      // v104 — the WhatsApp placeholder is sandbox-only and can never be enabled
      cfg.whatsapp = { enabled: false };
    }
    cfg.sync_error = null;
    const keys = new Set<string>([primaryKey, rec ? integrationKeyOf(ORG_ID, rec.name) : "", rec && jobListNameOf(rec) !== rec.name ? integrationKeyOf(ORG_ID, jobListNameOf(rec)) : ""]);
    keys.delete("");
    for (const k of keys) { all[k] = { ...cfg, feed_sync: { ...cfg.feed_sync } }; }
    saveIntegrations(all);
    const parts: string[] = [];
    (Object.keys(FEED_LABELS) as ClientFeedKind[]).forEach((k) => {
      if (b[k]) parts.push(`${FEED_LABELS[k]} ${k === "whatsapp" ? "(sandbox placeholder)" : b[k].enabled ? "attached" : "detached"}`);
    });
    pushAdminAudit("client_feeds_updated", "system", `Job feeds updated — ${client}: ${parts.join(", ") || "no changes"}`);
    return { success: true, feeds: cfg };
  },

  /** v99 — SYNC step 1: extract job orders from ONE attached feed and return
   *  them as a PREVIEW (nothing is imported yet). */
  clientFeedPreview: (body: { client?: string; feed?: ClientFeedKind }) => {
    requireAdmin();
    const client = String(body.client || "").trim();
    const feed = body.feed as ClientFeedKind;
    if (!client) throw { status: 400, detail: "Client is required" };
    if (!feed || !FEED_LABELS[feed]) throw { status: 400, detail: "Unknown feed" };
    // v109 — an archived / paused client's feeds do not sync
    requireClientImportable(ORG_ID, client);
    const cfg = integrationFor(ORG_ID, client);
    const on = feed === "api" ? cfg.api.enabled
      : feed === "webhook" ? cfg.webhook.enabled
      : feed === "email_thread" ? cfg.email_thread.enabled
      : feed === "file_feed" ? cfg.file_feed.enabled
      : cfg.email_inbox.enabled;
    if (!on) throw { status: 400, detail: `${FEED_LABELS[feed]} is not attached for ${client}` };
    if (feed === "whatsapp") throw { status: 400, detail: "WhatsApp is a sandbox placeholder — coming later. API, Email, File/Feed and Manual Upload are unaffected." };
    const st = stateOf(cfg, feed);
    if (st.mapping_review) {
      throw { status: 409, detail: `${FEED_LABELS[feed]} — mapping review required. The source's file/payload structure changed; approve the updated mapping before importing.` };
    }
    const jobs = feedOrderDrafts(client, feed, 2 + Math.floor(Math.random() * 3));
    // v104 — the attempt is recorded even when it finds nothing new
    saveSourceState(client, feed, (s) => ({ ...s, last_attempt: new Date().toISOString() }));
    return {
      feed,
      label: FEED_LABELS[feed],
      source: feedSourceLine(cfg, feed),
      checked_at: new Date().toISOString(),
      jobs,
    };
  },

  /** v99 — SYNC step 2 (v104 — SHARED PIPELINE): the ticked preview rows go
   *  through the SAME validation + upsert path as File/Feed, email
   *  attachments, API imports and manual uploads. Identity is
   *  client + source + the source's own reference: importing the same order
   *  again UPDATES the job instead of duplicating it. */
  clientFeedImport: (body: { client?: string; feed?: ClientFeedKind; jobs?: FeedJobDraft[] }) => {
    requireAdmin();
    const client = String(body.client || "").trim();
    const feed = body.feed as ClientFeedKind;
    const drafts = Array.isArray(body.jobs) ? body.jobs : [];
    if (!client) throw { status: 400, detail: "Client is required" };
    if (!feed || !FEED_LABELS[feed]) throw { status: 400, detail: "Unknown feed" };
    if (feed === "whatsapp") throw { status: 400, detail: "WhatsApp is a sandbox placeholder — nothing to import." };
    if (!drafts.length) throw { status: 400, detail: "Select at least one job order to import" };
    // v109 — an archived / paused client takes NO imports
    requireClientImportable(ORG_ID, client);

    const clientName = dClientOf(client);
    const sourceId = `${feed}:${clientName}`;
    const rows: IngestRow[] = drafts.map((d) => ({
      external_job_id: String(d.ref || "").trim() || `${feed.slice(0, 3).toUpperCase()}-${d.key}`,
      title: d.title,
      facility: d.facility || null,
      profession: d.profession || null,
      specialty: d.specialty || null,
      location: d.city || null,
      city: d.city || null,
      state: d.state || null,
      zipcode: d.zipcode || null,
      shift: d.shift_time || null,
      bill_rate: d.bill_rate ?? null,
      guaranteed_hours: d.guaranteed_hours ?? null,
      duration_weeks: d.duration_weeks ?? null,
      start_date: d.start_date || null,
      openings: d.openings || 1,
      status: "open",
      description: d.description || null,
      _draft: d,
    } as IngestRow & { _draft: FeedJobDraft }));

    const result = runClientPipeline(client, feed, rows, {
      sourceRef: `sync:${clientName}:${new Date().toISOString().slice(0, 16)}`,
      label: FEED_LABELS[feed],
    });

    const created = result.added;
    // sync health on every key the client is known by
    const all = loadIntegrations();
    const rec = recordForJobListName(ORG_ID, client);
    const keys = new Set<string>([integrationKeyOf(ORG_ID, client), rec ? integrationKeyOf(ORG_ID, rec.name) : ""]);
    keys.delete("");
    const now = new Date().toISOString();
    for (const k of keys) {
      const cfg = integrationFor(ORG_ID, client);
      cfg.last_sync_at = now;
      cfg.feed_sync = { ...cfg.feed_sync, [feed]: { at: now, found: drafts.length, imported: created + result.updated } };
      all[k] = cfg;
    }
    saveIntegrations(all);
    pushAdminAudit(
      "jobs_imported", "system",
      `${created} new · ${result.updated} updated for ${client} via ${FEED_LABELS[feed]}${result.invalid ? ` (${result.invalid} invalid)` : ""}${result.duplicates ? ` (${result.duplicates} in-file duplicates)` : ""}`,
    );
    return {
      created,
      added: result.added,
      updated: result.updated,
      unchanged: result.unchanged,
      invalid: result.invalid,
      duplicates: result.duplicates,
      invalid_rows: result.invalid_rows,
      found: drafts.length,
      feed,
      label: FEED_LABELS[feed],
      last_sync_at: now,
    };
  },
});

/** v108 — ADMIN-SAFE feeds payload (Agency Admin). The API response — not just
 *  the UI — must never expose API keys, webhook secrets, credentials, private
 *  technical endpoints or mailbox addresses:
 *   • api.key / webhook.secret → masked fingerprint ("visible: last 4") so the
 *     admin can tell a value exists without ever seeing it
 *   • api.endpoint_url → DROPPED (private technical endpoint)
 *   • email_thread.addresses / email_inbox.address → counts only (mailboxes are
 *     Super-Admin technical config)
 *  The SUPER admin console reads /super/clients, which keeps the real values —
 *  that is their job. */
function feedsPayloadFor(orgId: string, client: string) {
  const cfg = integrationFor(orgId, client);
  const fileMappings = Object.values(loadIngestionMappings())
    .filter((m) => m.org_id === orgId && m.client_key === client.toLowerCase() && m.source === "file_feed")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  // v110 — the EMAIL AUTOMATION source status (redacted — method/state only,
  // no addresses, no tokens): drives the admin tile's email card.
  const emailSrc = findEmailSource(orgId, client);
  return {
    // v108 — the ONE shared redaction (pure helper in ingestion-sandbox.ts,
    // regression-tested): keys/secrets masked, endpoint URLs and mailbox
    // addresses dropped, config booleans kept. faults stay computed here.
    ...redactFeedsForAdmin({ ...cfg, faults: integrationFaults(cfg) }),
    file_feed_mapping: fileMappings[0]
      ? { version: fileMappings[0].version, file_type: fileMappings[0].file_type, updated_at: fileMappings[0].updated_at, status: fileMappings[0].status, headers: fileMappings[0].versions[fileMappings[0].versions.length - 1]?.sample_headers || [] }
      : null,
    email_automation: emailSrc
      ? {
          configured: true,
          connected: emailSrc.status === "connected",
          enabled: emailSrc.enabled,
          method: emailSrc.method,
          health: computeScheduleView(emailSrc).health,
          pending: loadEmailMessages().filter((m) => m.source_id === emailSrc.id && m.status === "pending").length,
          held: loadEmailMessages().filter((m) => m.source_id === emailSrc.id && (m.status === "needs_mapping" || m.status === "review")).length,
          // v111 — the admin's Email card shows the approved SENDER DOMAINS
          // (routing rules — never technical internals like tokens)
          senders: emailSrc.sender_allowlist || [],
          provider: emailSrc.provider,
          last_received_at: emailSrc.schedule?.last_email_received_at || null,
          last_processed_at: emailSrc.schedule?.last_email_processed_at || null,
          last_failure: emailSrc.schedule?.last_failure || null,
        }
      : { configured: false, connected: false, enabled: false, method: null, health: "disconnected", pending: 0, held: 0, senders: [], provider: null, last_received_at: null, last_processed_at: null, last_failure: null },
  };
}

/** v97 — RECRUITER SELF-ASSIGN: a recruiter picks up any ACTIVE (open) job by
 *  themselves — as many as they want. Picked-up jobs behave exactly like
 *  manager-assigned ones: pinned at the top of their Jobs list. */
(mockApi.jobs as any).selfAssign = (jobId: string, remove: boolean) => {
  const viewer = _currentUserId || "";
  if (!viewer || !TEAM_RECRUITER_IDS.includes(viewer)) {
    throw { status: 403, detail: "Only team recruiters can self-assign" };
  }
  const j = mockJobs.find((x) => x.id === jobId);
  if (!j) throw { status: 404, detail: "Job not found" };
  const cur: string[] = (j as any).assigned_to || [];
  if (remove) {
    (j as any).assigned_to = cur.filter((id) => id !== viewer);
    j.updated_at = new Date().toISOString();
    return decorateJobAssignments(j);
  }
  if (j.status !== "open") {
    throw { status: 409, detail: "Only active (open) jobs can be picked up — this one is " + j.status.replace("_", " ") };
  }
  if (!cur.includes(viewer)) {
    (j as any).assigned_to = [...cur, viewer];
    j.updated_at = new Date().toISOString();
  }
  return decorateJobAssignments(j);
};

/* ==================================================================== */
/* v104 — SANDBOX JOB INGESTION BACKEND                                  */
/*                                                                        */
/* Wires the PURE sandbox core (src/lib/ingestion-sandbox.ts) to the      */
/* mock stores. ONE shared pipeline for API, Email, File/Feed and Manual  */
/* Upload; a versioned field-mapping registry keyed by structural         */
/* fingerprint; deduped Super-Admin notifications.                        */
/* ==================================================================== */

const INGESTION_MAPPINGS_LS_KEY = "ats_ingestion_mappings";
const INGESTION_NOTIFICATIONS_LS_KEY = "ats_ingestion_notifications";

// v108 — ONE shared import-run history (every source, both consoles read it)
const INGESTION_RUNS_LS_KEY = "ats_ingestion_import_runs";

function loadIngestionRuns(): ImportRun[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(INGESTION_RUNS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // v108 — guard against duplicate ids left by earlier sessions
          // (HMR counter resets); keep the first occurrence, drop the rest
          const seen = new Set<string>();
          return parsed.filter((r: ImportRun) => {
            if (!r?.id || seen.has(r.id)) return false;
            seen.add(r.id);
            return true;
          });
        }
      }
    }
  } catch { /* corrupt state — start clean */ }
  return [];
}

function saveIngestionRuns(list: ImportRun[]) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(INGESTION_RUNS_LS_KEY, JSON.stringify(list));
  } catch { /* storage full — memory only */ }
}

function loadIngestionMappings(): Record<string, SandboxMappingRecord> {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(INGESTION_MAPPINGS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    }
  } catch { /* corrupt state — start clean */ }
  return {};
}

function saveIngestionMappings(all: Record<string, SandboxMappingRecord>) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(INGESTION_MAPPINGS_LS_KEY, JSON.stringify(all));
  } catch { /* storage full — memory only */ }
}

function loadIngestionNotifications(): SandboxNotification[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(INGESTION_NOTIFICATIONS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch { /* corrupt state — start clean */ }
  return [];
}

function saveIngestionNotifications(list: SandboxNotification[]) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(INGESTION_NOTIFICATIONS_LS_KEY, JSON.stringify(list));
  } catch { /* storage full — memory only */ }
}

/** Push a sandbox notification (deduped on the unresolved dedupe_key) and
 *  "deliver" it through the mock email adapter (real delivery is a drop-in
 *  swap of deliverNotification — §7 adapter). */
function pushIngestionNotification(n: SandboxNotification) {
  const list = loadIngestionNotifications();
  const { list: next, duplicate } = pushDeduped(list, n);
  if (duplicate) return false;
  // mark ONLY the new notification delivered — `next` already contains it
  saveIngestionNotifications(next.map((x) => (x.id === n.id ? deliverNotification(x, "mock") : x)));
  return true;
}

/** per-source state accessor (undefined-safe). */
function stateOf(cfg: ClientIntegrationConfig, feed: string): SourceState {
  return (
    cfg.source_state?.[feed] || {
      last_test: null, last_attempt: null, last_success: null,
      last_error: null, added: 0, updated: 0, processed_refs: [], mapping_review: false,
    }
  );
}

/** mutate + persist one client's per-source state (all alias keys). */
function saveSourceState(client: string, feed: string, fn: (s: SourceState) => SourceState) {
  const all = loadIntegrations();
  const rec = recordForJobListName(ORG_ID, client);
  const keys = new Set<string>([
    integrationKeyOf(ORG_ID, client),
    rec ? integrationKeyOf(ORG_ID, rec.name) : "",
    rec && jobListNameOf(rec) !== rec.name ? integrationKeyOf(ORG_ID, jobListNameOf(rec)) : "",
  ]);
  keys.delete("");
  for (const k of keys) {
    const cfg = integrationFor(ORG_ID, client);
    cfg.source_state = { ...cfg.source_state, [feed]: fn(stateOf(cfg, feed)) };
    all[k] = cfg;
  }
  saveIntegrations(all);
}

/** The display name a client's rows carry in the job list (record alias). */
function dClientOf(client: string): string {
  const rec = recordForJobListName(ORG_ID, client);
  return rec ? jobListNameOf(rec) || rec.name : client;
}

/** The job-list name of a record (or the name itself) — same helper the
 *  client rows use; declared late in this file, so guard it. */
function safeJobListNameOf(rec: { name: string } & Record<string, unknown> | undefined): string {
  if (!rec) return "";
  try {
    const jln = (jobListNameOf as (r: unknown) => string)(rec);
    return jln || rec.name;
  } catch {
    return rec.name;
  }
}

/** Convert a NormalizedJob (the pure engine's output) into the ATS job
 *  payload the shared jobs.create path understands — EXACTLY the same
 *  25-variable payload the manual Excel import builds. */
function payloadFromNormalized(n: Record<string, unknown>, client: string): Record<string, unknown> {
  const prof = String(n.profession || "").trim();
  const spec = String(n.specialty || "").trim();
  const shift = String(n.shift || "").trim();
  const fac = String(n.facility || "").trim();
  const title = String(n.title || [prof, spec, shift, fac].filter(Boolean).join(" - ") || "Imported Job");
  return {
    title,
    employment_type: "travel,contract",
    client,
    clients: [client],
    facility: fac || null,
    profession: prof || null,
    specialty: spec || null,
    location: String(n.location || "").trim() || null,
    city: String(n.location || "").trim() || null,
    state: String(n.state || "").toUpperCase() || null,
    shift_time: shift || null,
    guaranteed_hours: (n.guaranteed_hours as number) ?? null,
    bill_rate: (n.bill_rate as number) ?? null,
    duration: (n.duration_weeks as number) ? `${n.duration_weeks} week assignment` : null,
    duration_weeks: (n.duration_weeks as number) ?? null,
    start_date: String(n.start_date || "") || null,
    end_date: String(n.end_date || "") || null,
    // v109 — Hot Job + Posted Date flow through every source the same way
    is_hot: !!n.is_hot,
    posted_at: String(n.posted_at || "") || null,
    openings: (n.openings as number) || 1,
    description: String(n.description || "") || null,
    status: statusToJobStatusOf(String(n.status || "open")),
  };
}

/** engine status word → the ATS job.status the Jobs page renders. */
function statusToJobStatusOf(status: string): string {
  return status === "open" || status === "reopened" ? "open" : status === "on_hold" ? "on_hold" : "closed";
}

/**
 * THE shared pipeline runner for one client + feed — used by feed syncs,
 * API test imports, email simulations, File/Feed imports and manual uploads.
 * Identity = client + source + external Job ID; handlers create through the
 * existing jobs.create (so every payload lands with the same math) and stamp
 * the external identity + the creating source for later matching.
 */
function runClientPipeline(
  client: string,
  feed: string,
  rows: IngestRow[],
  opts: { sourceRef?: string | null; label?: string; closeMissing?: boolean; snapshotId?: string; silentEvents?: boolean } = {},
) {
  const clientName = dClientOf(client);
  const sourceId = `${feed}:${clientName}`;
  const label = opts.label || FEED_LABELS[feed as ClientFeedKind] || String(feed);
  const events: { type: string; detail: string; ext?: string | null }[] = [];
  // delivery-level idempotency ONLY applies to push sources (email message-ids,
  // webhook event-ids). A FILE re-uploaded by the user is a legitimate retry —
  // its row-level identity matching already guarantees no duplicates.
  const dedupeRefs = feed === "email_thread" || feed === "email_inbox" || feed === "webhook" || feed === "api";

  const existingJobs = mockJobs.filter((j) => (j.client || "").toLowerCase() === clientName.toLowerCase()) as any[];
  // §7/v110 — the scoped identity is CLIENT + External Job ID across sources.
  // An authoritative FULL snapshot therefore reconciles the WHOLE client (a
  // job of ANY source that is missing from it closes — history preserved);
  // incremental imports match the source's own jobs first and adopt
  // cross-source ones (§18), never closing anything.
  const sourceOwned = existingJobs.filter((j) => (j as any).integration_id === sourceId || (j as any).ingest_source === sourceId);
  const result = runIngestPipeline(
    opts.closeMissing ? existingJobs : sourceOwned,
    existingJobs,
    {
      client: clientName,
      sourceId,
      sourceLabel: label,
      sourceKind: feed === "api" ? "api_pull" : (feed as "webhook" | "email_thread" | "email_inbox" | "file_feed" | "manual_upload"),
      rows,
      closeMissing: !!opts.closeMissing,
      snapshotId: opts.snapshotId,
      sourceRef: opts.sourceRef ?? null,
      processedRefs: dedupeRefs ? stateOf(integrationFor(ORG_ID, client), String(feed)).processed_refs : [],
    },
    {
      create: (payload, extId) => {
        const job = mockApi.jobs.create({ ...(payload as any), client: (payload as any)?.client || clientName, clients: [(payload as any)?.client || clientName] }) as any;
        // stamp the EXTERNAL identity + creating source — the next import of
        // the same external ID matches THIS job (update, never duplicate)
        job.external_job_id = extId;
        job.integration_id = sourceId;
        job.ingest_source = sourceId;
        job.ingest_source_kind = String(feed);
        return job;
      },
      persist: (job) => {
        job.updated_at = new Date().toISOString();
      },
      event: (type, detail, ext) => events.push({ type, detail, ext }),
    },
  );

  // per-source state: attempt/success/counters + idempotency refs
  saveSourceState(client, String(feed), (s) => ({
    ...s,
    last_attempt: new Date().toISOString(),
    last_success: result.invalid === rows.length && rows.length > 0 ? s.last_success : new Date().toISOString(),
    last_error: result.invalid > 0 && result.added + result.updated === 0 && rows.length > 0
      ? `${result.invalid} row${result.invalid === 1 ? "" : "s"} could not be imported — see the import results`
      : null,
    added: (s.added || 0) + result.added,
    updated: (s.updated || 0) + result.updated,
    processed_refs: opts.sourceRef && dedupeRefs
      ? [...(s.processed_refs || []), opts.sourceRef].slice(-300)
      : s.processed_refs,
  }));

  // notifications — import succeeded (useful: new jobs) / failed / missing ids
  if (result.added > 0) {
    pushIngestionNotification(makeNotification({
      org_id: ORG_ID, client: clientName, source: String(feed), source_label: label,
      issue_type: "import_succeeded", severity: "info",
      title: `${label} imported ${result.added} new job${result.added === 1 ? "" : "s"}`,
      message: `${clientName} — ${result.added} new · ${result.updated} updated · ${result.unchanged} unchanged${result.invalid ? ` · ${result.invalid} invalid` : ""}. Sandbox data lives in this browser profile.`,
      dedupe_key: `import_succeeded:${clientName}:${feed}`,
      action_client: clientName,
    }));
  }
  if (result.invalid > 0) {
    const noId = result.invalid_rows.filter((r) => /no external job ID|No Job ID/i.test(r.reason)).length;
    pushIngestionNotification(makeNotification({
      org_id: ORG_ID, client: clientName, source: String(feed), source_label: label,
      issue_type: noId ? "external_id_missing" : "import_failed",
      severity: "warning",
      title: noId
        ? `${label}: ${noId} row${noId === 1 ? "" : "s"} missing the Job ID`
        : `${label}: ${result.invalid} row${result.invalid === 1 ? "" : "s"} failed validation`,
      message: `${clientName} — valid rows were imported; the failed rows were skipped with reasons (identity is client + Job ID). Nothing was guessed.`,
      dedupe_key: `import_failed:${clientName}:${feed}`,
      action_client: clientName,
    }));
  }
  if (opts.closeMissing && result.closed > 0) {
    pushIngestionNotification(makeNotification({
      org_id: ORG_ID, client: clientName, source: String(feed), source_label: label,
      issue_type: "import_succeeded", severity: "info",
      title: `${label} full snapshot closed ${result.closed} job${result.closed === 1 ? "" : "s"}`,
      message: `${clientName} — jobs missing from the authoritative snapshot were closed with their history preserved (never deleted).`,
      dedupe_key: `snapshot_closed:${clientName}:${feed}`,
      action_client: clientName,
    }));
  }

  // v108 — IMPORT RUN HISTORY: every run of the shared pipeline lands in the
  // ONE history store (org-scoped) — the Agency Admin's "Recent imports" and
  // the Super Admin's "Import history & health" both read this. Nothing is
  // double-bookkept and nothing is hidden: invalid rows keep their reasons.
  const invalidReasons: string[] = (result.invalid_rows || []).map((r) => String(r.reason || ""));
  const outcome: ImportRun["outcome"] =
    rows.length === 0 ? "empty"
      : result.added + result.updated === 0 && result.unchanged === 0 && result.invalid > 0 ? "failed"
      : result.invalid > 0 ? "partial"
      : "ok";
  saveIngestionRuns(
    recordImportRun(loadIngestionRuns(), {
      // v108 — id = timestamp + counter: the counter alone resets when the
      // module reloads (HMR) while the history persists in localStorage —
      // that produced duplicate React keys in the history lists.
      id: `run-${Date.now().toString(36)}-${++_id}`,
      org_id: ORG_ID,
      client: clientName,
      source: String(feed),
      source_label: label,
      at: new Date().toISOString(),
      added: result.added,
      updated: result.updated,
      unchanged: result.unchanged,
      invalid: result.invalid,
      duplicates: result.duplicates || 0,
      closed: result.closed || 0,
      outcome,
      invalid_reasons: invalidReasons.slice(0, 5),
      invalid_reasons_total: invalidReasons.length,
      source_ref: opts.sourceRef ?? null,
      triggered_by: sessionUserName(),
    }),
  );
  return { ...result, events };
}

/* -------------------------------------------------------------------- */
/* v104 — SUPER-ADMIN technical endpoints (sandbox source tests/sims)    */
/* -------------------------------------------------------------------- */

Object.assign(superApi, {
  /** v104 — SANDBOX NOTIFICATION CENTER (Super Admin). Deduped, resolvable,
   *  with a mock email-delivery state. No real email is ever sent. */
  ingestionNotifications: () => {
    requireSuperAdmin();
    const items = loadIngestionNotifications();
    return {
      items,
      unread: items.filter((n) => !n.resolved).length,
      delivery_mode: "mock (sandbox — no real emails are sent)",
    };
  },

  ingestionNotificationResolve: (body: { id?: string; resolve_all?: boolean }) => {
    requireSuperAdmin();
    const list = loadIngestionNotifications();
    const now = new Date().toISOString();
    const next = list.map((n) =>
      body.resolve_all || n.id === body.id
        ? { ...n, resolved: true, resolved_at: now }
        : n,
    );
    saveIngestionNotifications(next);
    return { success: true, resolved: next.filter((n) => n.resolved).length };
  },

  /** v104 — list the saved mapping versions for the notification/inspect panel */
  ingestionMappings: (body: { org_id?: string; client?: string }) => {
    requireSuperAdmin();
    const orgId = String(body.org_id || ORG_ID);
    const clientKey = String(body.client || "").toLowerCase();
    return Object.values(loadIngestionMappings())
      .filter((m) => m.org_id === orgId && (!clientKey || m.client_key === clientKey))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  /** v108 — IMPORT HISTORY for the org management page ("Import history &
   *  health" tab). Newest first; optionally narrowed to one client. The
   *  org scope is enforced server-side — a super admin may list any org's
   *  history explicitly, an admin endpoint (below) never leaves its org. */
  ingestionHistory: (body: { org_id?: string; client?: string; limit?: number }) => {
    requireSuperAdmin();
    const orgId = String(body.org_id || ORG_ID);
    const clientKey = String(body.client || "").toLowerCase();
    const limit = Math.min(Math.max(Number(body.limit) || 50, 1), 200);
    return loadIngestionRuns()
      .filter((r) => r.org_id === orgId && (!clientKey || r.client.toLowerCase() === clientKey))
      .slice(0, limit);
  },
});

/* -------------------------------------------------------------------- */
/* v104 — ADMIN + PIPELINE endpoints (called by both consoles)           */
/* -------------------------------------------------------------------- */

Object.assign(adminApi, {
  /** v108 — RECENT IMPORTS for the Agency Admin (own org ONLY). Rows come
   *  from the ONE shared import-run history; the org filter is applied
   *  server-side so no other organization's rows can ever appear. */
  ingestionHistory: (body: { client?: string; limit?: number } = {}) => {
    requireAdmin();
    const clientKey = String(body.client || "").toLowerCase();
    const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 200);
    return loadIngestionRuns()
      .filter((r) => r.org_id === ORG_ID && (!clientKey || r.client.toLowerCase() === clientKey))
      .slice(0, limit);
  },

  /** v104 — TEST a source connection in SANDBOX SIMULATION mode.
   *  A passed mock test NEVER claims a real provider was contacted.
   *  v109 — a TECHNICAL source test is Super-Admin-only (the Agency Admin
   *  never runs provider simulations); the super console calls this same
   *  route for the org it is working in. */
  clientSourceTest: (body: { client?: string; source?: string; scenario?: string; org_id?: string }) => {
    requireSuperAdmin();
    const client = String(body.client || "").trim();
    const source = String(body.source || "api") as ClientFeedKind;
    if (!client) throw { status: 400, detail: "Client is required" };
    const orgId = sessionOrgId(body.org_id);
    requireClientImportable(orgId, client);
    const cfg = integrationFor(orgId, client);
    const clientName = dClientOf(client);
    const scenario = String(body.scenario || cfg.api_sandbox.scenario || "success") as ApiScenario;
    let result: { ok: boolean; message: string; detail: string; label: string };

    if (source === "api") {
      const sim = simulateApiCall({
        provider: (cfg.api_sandbox.provider as any) || "generic_rest",
        scenario,
        base_url: cfg.api_sandbox.base_url,
        endpoint_path: cfg.api_sandbox.endpoint_path,
        auth_type: cfg.api_sandbox.auth_type,
        external_id_path: cfg.api_sandbox.external_id_field,
        response_path: providerTemplate((cfg.api_sandbox.provider as any) || "generic_rest").response_path,
      });
      result = { ok: sim.ok, message: sim.message, detail: sim.detail, label: "API connection test" };
    } else if (source === "webhook") {
      const ok = true;
      result = {
        ok, message: "Test event accepted",
        detail: "Sandbox simulation — a signed test event reached the ARYM endpoint and the signature verified. The client's system still has to be pointed at this URL in production.",
        label: "Webhook test",
      };
    } else if (source === "email_thread" || source === "email_inbox") {
      const addr = source === "email_thread"
        ? (cfg.email_thread.addresses?.[0] || cfg.email_thread.address)
        : cfg.email_inbox.address;
      const ok = !!addr;
      result = {
        ok,
        message: ok ? "Mailbox reachable (sandbox)" : "No mailbox configured",
        detail: ok
          ? `Sandbox simulation — the ${source === "email_thread" ? "thread mailbox" : "forward inbox"} ${addr} accepts messages and the parser is active. No real mailbox was contacted.`
          : "Attach a mailbox address first.",
        label: "Email test",
      };
    } else if (source === "file_feed") {
      const rec = Object.values(loadIngestionMappings()).find((m) => m.org_id === ORG_ID && m.client_key === clientName.toLowerCase() && m.source === "file_feed" && m.status === "active");
      result = rec
        ? { ok: true, message: `Saved mapping v${rec.version} ready`, detail: `File / Feed is ready — files matching "${rec.file_type}" structure v${rec.version} import deterministically.`, label: "File / Feed test" }
        : { ok: false, message: "No mapping approved yet", detail: "Upload the first sample file and approve its column mapping — after that, files of the same structure import automatically.", label: "File / Feed test" };
    } else {
      throw { status: 400, detail: "WhatsApp is a sandbox placeholder — coming later." };
    }

    saveSourceState(client, source, (s) => ({
      ...s,
      last_test: { at: new Date().toISOString(), ok: result.ok, scenario, message: result.message },
      last_error: result.ok ? null : `${result.label}: ${result.message}`,
    }));
    if (!result.ok) {
      pushIngestionNotification(makeNotification({
        org_id: ORG_ID, client: clientName, source, source_label: FEED_LABELS[source] || source,
        issue_type: "source_test_failed", severity: "error",
        title: `${FEED_LABELS[source] || source} test failed — ${clientName}`,
        message: result.detail,
        dedupe_key: `test_failed:${clientName}:${source}`,
        action_client: clientName,
      }));
    }
    return { ...result, sandbox: true, scenario, scenarios: API_SCENARIOS };
  },

  /** v104 — TEST IMPORT for the API source: runs the mock provider payload
   *  through the SAME shared pipeline (extract → normalize → match →
   *  create/update). Clearly a sandbox simulation. */
  clientSourceTestImport: (body: { client?: string; source?: string; org_id?: string }) => {
    // v109 — a technical sandbox test-import is Super-Admin-only (an archived
    // client takes NO imports — the archive guard answers 409 first)
    requireSuperAdmin();
    const client = String(body.client || "").trim();
    const source = String(body.source || "api") as ClientFeedKind;
    if (!client) throw { status: 400, detail: "Client is required" };
    if (source !== "api" && source !== "webhook") throw { status: 400, detail: "Test import runs against the API/webhook source" };
    const orgId = sessionOrgId(body.org_id);
    requireClientImportable(orgId, client);
    const cfg = integrationFor(orgId, client);
    const tpl = providerTemplate((cfg.api_sandbox.provider as any) || "generic_rest");
    const { payload } = mockProviderFetchSafe(cfg.api_sandbox.provider);
    const rows = extractArray(payload, tpl.response_path)
      .map((r) => normalizeRow(r, tpl.default_mapping, tpl.label))
      .filter(Boolean) as unknown as Record<string, unknown>[];
    const clientName = dClientOf(client);
    const ingestRows: IngestRow[] = rows.map((n) => ({
      external_job_id: String(n.external_job_id),
      ...n,
      _normalized: n,
    } as IngestRow));
    const result = runClientPipeline(client, source === "api" ? "api" : "webhook", ingestRows, {
      sourceRef: null, // test imports are repeatable by design
      label: source === "api" ? "API pull (test import)" : "Webhook (test import)",
    });
    return {
      sandbox: true,
      message: `SANDBOX SIMULATION — ${result.added} new · ${result.updated} updated · ${result.unchanged} unchanged. No real provider was contacted.`,
      added: result.added, updated: result.updated, unchanged: result.unchanged,
      invalid: result.invalid, duplicates: result.duplicates,
      invalid_rows: result.invalid_rows,
      provider: tpl.label,
      note: "The External Job ID mapping comes from the saved provider template — jobs match by client + source + External Job ID.",
    };
  },

  /** v104 — FILE PLAN: decide what happens to a file BEFORE importing
   *  (saved mapping / compatible rename / first-time review / format
   *  change / invalid). Nothing imports here. */
  clientFilePlan: (body: { client?: string; source?: string; filename?: string; file_type?: string; sheet_names?: string[]; headers?: string[]; rows?: string[][]; org_id?: string }) => {
    requireAdmin();
    const client = String(body.client || "").trim();
    if (!client) throw { status: 400, detail: "Client is required" };
    // v109 — an admin is ALWAYS pinned to its own org (a body org_id is never
    // trusted); the super admin may plan a file for an explicit org
    const orgId = sessionOrgId(body.org_id);
    requireClientImportable(orgId, client);
    const clientName = dClientOf(client);
    const source = String(body.source || "manual_upload");
    const records = Object.values(loadIngestionMappings());
    const plan = planFileImport({
      records,
      orgId,
      clientKey: clientName,
      source,
      filename: String(body.filename || ""),
      file_type: String(body.file_type || "xlsx"),
      sheet_names: Array.isArray(body.sheet_names) ? body.sheet_names : [],
      headers: Array.isArray(body.headers) ? body.headers : [],
      sample_rows: Array.isArray(body.rows) ? body.rows.slice(0, 25) : [],
      ai_mode: "auto",
    });
    // notify exactly once per unresolved problem
    if (plan.action === "needs_mapping") {
      pushIngestionNotification(makeNotification({
        org_id: ORG_ID, client: clientName, source, source_label: "File mapping",
        issue_type: "mapping_uncertain", severity: "warning",
        title: `First ${plan.file_type.toUpperCase()} of this format — mapping review needed`,
        message: `${clientName}: ${plan.reason}`,
        dedupe_key: `needs_mapping:${clientName}:${source}:${plan.fingerprint}`,
        action_client: clientName,
      }));
    }
    if (plan.action === "review_required") {
      saveSourceState(client, source === "file_feed" ? "file_feed" : "manual_upload", (s) => ({ ...s, mapping_review: true }));
      pushIngestionNotification(makeNotification({
        org_id: ORG_ID, client: clientName, source, source_label: "File mapping",
        issue_type: "format_changed", severity: "error",
        title: `Source format changed — mapping review required`,
        message: `${clientName}: ${plan.reason}${plan.missing_saved_columns.length ? ` Missing columns: ${plan.missing_saved_columns.join(", ")}.` : ""}`,
        dedupe_key: `format_changed:${clientName}:${source}:${plan.fingerprint}`,
        action_client: clientName,
      }));
    }
    return plan;
  },

  /** v104 — SAVE (approve) a field mapping for a client + source + structure.
   *  Versioned: the previous versions are kept for audit and re-recognition. */
  clientFileMappingSave: (body: { client?: string; source?: string; filename?: string; file_type?: string; sheet_names?: string[]; headers?: string[]; mapping?: Record<string, string>; source_type?: string; org_id?: string }) => {
    requireAdmin();
    const client = String(body.client || "").trim();
    if (!client) throw { status: 400, detail: "Client is required" };
    const orgId = sessionOrgId(body.org_id);
    const clientName = dClientOf(client);
    const source = String(body.source || "manual_upload");
    const headers = Array.isArray(body.headers) ? body.headers : [];
    const mapping = body.mapping && typeof body.mapping === "object" ? body.mapping : {};
    if (!Object.values(mapping).includes("job_id")) {
      throw { status: 400, detail: "Map one column to Job ID — jobs are matched by client + Job ID" };
    }
    const fileType = String(body.file_type || "xlsx");
    const sheetNames = Array.isArray(body.sheet_names) ? body.sheet_names : [];
    const fp = fingerprintOf(fileType, sheetNames, headers, clientName, source);
    const key = mappingRecordKey(orgId, clientName, source, fp);
    const all = loadIngestionMappings();
    const prev = all[key];
    const version = (prev?.version || 0) + 1;
    const record: SandboxMappingRecord = {
      key,
      org_id: orgId,
      client_key: clientName.toLowerCase(),
      source,
      file_type: fileType,
      sheet_names: sheetNames,
      fingerprint: fp,
      mapping,
      version,
      versions: [
        ...(prev?.versions || []),
        {
          version,
          mapping,
          confirmed_at: new Date().toISOString(),
          confirmed_by: _currentUserId || "admin",
          source_type: (body.source_type as any) || "manual",
          fingerprint: fp,
          sample_headers: headers,
          note: body.filename || null,
        },
      ],
      status: "active",
      updated_at: new Date().toISOString(),
    };
    all[key] = record;
    saveIngestionMappings(all);
    // the review flag clears the moment an approved mapping lands
    saveSourceState(client, source === "file_feed" ? "file_feed" : "manual_upload", (s) => ({ ...s, mapping_review: false }));
    pushAdminAudit("mapping_saved", "system", `Field mapping v${version} approved for ${clientName} (${source}, ${fileType})`);
    return { success: true, version, fingerprint: fp, key };
  },

  /** v104 — FILE IMPORT through the shared pipeline. Used by the File/Feed
   *  source, email attachments and the manual Excel upload. */
  clientFileImport: (body: {
    client?: string; source?: string; filename?: string; sheet_name?: string;
    headers?: string[]; rows?: string[][]; mapping?: Record<string, string>;
    feed_mode?: "incremental" | "full_snapshot"; approve_mapping?: boolean; file_type?: string; org_id?: string;
  }) => {
    requireAdmin();
    const client = String(body.client || "").trim();
    if (!client) throw { status: 400, detail: "Client is required" };
    const orgId = sessionOrgId(body.org_id);
    // v109 — an archived / paused client takes NO imports (explicit
    // reactivation is the way back; nothing is deleted)
    requireClientImportable(orgId, client);
    const clientName = dClientOf(client);
    const source = String(body.source || "manual_upload");
    const headers = Array.isArray(body.headers) ? body.headers : [];
    const rawRows = Array.isArray(body.rows) ? body.rows : [];
    let mapping = body.mapping && typeof body.mapping === "object" ? { ...body.mapping } : {};

    // no mapping supplied? reuse the saved one for this structure
    if (!Object.keys(mapping).length) {
      const fp = fingerprintOf(String(body.file_type || "xlsx"), [String(body.sheet_name || "")], headers, clientName, source);
      const { record, compatible } = (() => {
        const records = Object.values(loadIngestionMappings());
        const exact = records.find((r) => r.org_id === orgId && r.client_key === clientName.toLowerCase() && r.source === source && r.fingerprint === fp && r.status === "active");
        if (exact) return { record: exact, compatible: null };
        const tolerant = records
          .filter((r) => r.org_id === orgId && r.client_key === clientName.toLowerCase() && r.source === source && r.status === "active")
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
          .find((r) => { const ev = evaluateSavedMapping(r.mapping, headers); return ev.identityPresent && ev.matchedColumns / Math.max(1, Object.keys(r.mapping).length) >= 0.8; });
        return { record: null, compatible: tolerant || null };
      })();
      if (record) mapping = record.mapping;
      else if (compatible) mapping = remapSavedHeaders(compatible.mapping, headers);
    }
    if (!Object.values(mapping).includes("job_id")) {
      throw { status: 409, detail: "Mapping review required — no approved mapping maps a column to Job ID for this file yet." };
    }

    // header → column index (rows are string cells)
    const idxOf = new Map<string, number>();
    headers.forEach((h, i) => { const n = h.toLowerCase().replace(/[^a-z0-9]/g, ""); if (n && !idxOf.has(n)) idxOf.set(n, i); });
    const colMapping: Record<number, string> = {};
    for (const [col, field] of Object.entries(mapping)) {
      const idx = idxOf.get(col.toLowerCase().replace(/[^a-z0-9]/g, ""));
      if (idx !== undefined) colMapping[idx] = field;
    }
    // v108 — a mapping that matches ZERO of the file's headers would silently
    // import nothing. That is never acceptable: fail loudly so the user sees
    // "review the mapping" instead of an empty success.
    if (!Object.keys(colMapping).length && rawRows.length > 0) {
      throw { status: 409, detail: "The approved mapping does not match this file's columns — review the field mapping before importing." };
    }

    const opts = { defaultClient: clientName };
    const { valid, invalid } = rowsToIngestRows(rawRows, colMapping, opts);
    const isSnapshot = body.feed_mode === "full_snapshot" && !!body.approve_mapping;
    const result = runClientPipeline(client, source === "file_feed" ? "file_feed" : "manual_upload", valid, {
      sourceRef: `${source}:${clientName}:${String(body.filename || "")}:${rawRows.length}`,
      label: source === "file_feed" ? "File / Feed" : "Manual upload",
      closeMissing: isSnapshot,
      snapshotId: isSnapshot ? `snap-${Date.now()}` : undefined,
    });
    return {
      added: result.added,
      updated: result.updated,
      unchanged: result.unchanged,
      duplicates: result.duplicates,
      created: result.added,
      failed: invalid.length + result.invalid,
      invalid: invalid.length + result.invalid,
      invalid_rows: [...result.invalid_rows, ...invalid.map((r) => ({ row: r.row, reason: r.reason }))],
      skipReasons: invalid.reduce<Record<string, number>>((acc, r) => { acc[r.reason] = (acc[r.reason] || 0) + 1; return acc; }, {}),
      closed: result.closed,
      snapshot_id: result.snapshot_id,
      feed_mode: isSnapshot ? "full_snapshot" : "incremental",
      // v108 — pipeline events (new/updated-with-fields/…): the UI uses them
      // for accurate results; keeping them on the response costs nothing
      events: result.events,
    };
  },

  /** v104 — MANUAL Excel/CSV upload (the Jobs-page + Clients-page dialog).
   *  Same shared pipeline, same mapping registry — one entry point for the
   *  Add-Job dialog so manual upload is never a separate import system.
   *  v109 — role-guarded (admin / manager / super — the recruiter never sees
   *  the Add-Job button and the API refuses them too) + the ARCHIVE GUARD:
   *  an archived or paused client takes no manual imports either. */
  jobImportSheets: (body: { filename?: string; sheet_name?: string; headers?: string[]; rows?: string[][]; mapping?: Record<string, string>; default_client?: string }) => {
    requireJobImporter();
    const client = String(body.default_client || "").trim();
    if (client) requireClientImportable(ORG_ID, client);
    const headers = Array.isArray(body.headers) ? body.headers : [];
    const rawRows = Array.isArray(body.rows) ? body.rows : [];
    const mapping = body.mapping && typeof body.mapping === "object" ? { ...body.mapping } : {};
    if (!Object.values(mapping).includes("job_id")) {
      // manual rows without an identity column still import as plain jobs
      // (the dialog maps them) — the pipeline only REQUIRES identity when it
      // is present-but-unmapped; here the admin chose the columns, so rows
      // without a Job ID get auto IDs (legacy behavior).
      const colMapping: Record<number, string> = {};
      const idxOf = new Map<string, number>();
      headers.forEach((h, i) => { const n = h.toLowerCase().replace(/[^a-z0-9]/g, ""); if (n && !idxOf.has(n)) idxOf.set(n, i); });
      for (const [col, field] of Object.entries(mapping)) {
        const idx = idxOf.get(col.toLowerCase().replace(/[^a-z0-9]/g, ""));
        if (idx !== undefined) colMapping[idx] = field;
      }
      let created = 0;
      const failures: { row: number; reason: string }[] = [];
      rawRows.forEach((cells, i) => {
        const mapped = mappedRowOf(cells, colMapping);
        if (!mapped) return;
        try {
          const payload = jobPayloadFromRow(mapped, { defaultClient: client || undefined });
          if (!payload) return;
          mockApi.jobs.create(payload as any);
          created += 1;
        } catch (e: any) {
          failures.push({ row: i + 1, reason: String(e?.detail || e?.message || "row rejected") });
        }
      });
      return { created, added: created, updated: 0, unchanged: 0, duplicates: 0, failed: failures.length, invalid: failures.length, invalid_rows: failures, skipReasons: failures.reduce<Record<string, number>>((a, r) => { a[r.reason] = (a[r.reason] || 0) + 1; return a; }, {}), mapping_version: null, mapping_action: null, feed_mode: "incremental" };
    }
    // identity present — the FULL shared path (idempotent upsert + registry)
    if (!client) throw { status: 400, detail: "Client is required when the sheet has a Job ID column" };
    const r = (adminApi as any).clientFileImport({
      client,
      source: "manual_upload",
      filename: body.filename,
      sheet_name: body.sheet_name,
      headers,
      rows: rawRows,
      mapping,
      feed_mode: "incremental",
      file_type: String(body.filename || "").toLowerCase().endsWith(".csv") ? "csv" : "xlsx",
    });
    return { ...r, mapping_action: "import_saved" };
  },

  /** v104 — EMAIL SIMULATION (sandbox): the 6 fallback scenarios run through
   *  the SAME pipeline. No real mailbox / SMTP / IMAP / Graph is touched. */
  clientEmailSimulate: (body: { client?: string; source?: string; scenario?: EmailScenario; org_id?: string }) => {
    // v109 — the email sandbox simulations are technical (Super Admin only)
    requireSuperAdmin();
    const client = String(body.client || "").trim();
    const source = String(body.source || "email_thread") as ClientFeedKind;
    const scenario = String(body.scenario || "valid_with_attachment") as EmailScenario;
    if (!client) throw { status: 400, detail: "Client is required" };
    const orgId = sessionOrgId(body.org_id);
    requireClientImportable(orgId, client);
    if (source !== "email_thread" && source !== "email_inbox") throw { status: 400, detail: "Pick an email source" };
    const cfg = integrationFor(ORG_ID, client);
    const clientName = dClientOf(client);
    const messageId = `<sim-${scenario}-${clientName.toLowerCase().replace(/[^a-z0-9]/g, "")}@mail.client.example>`;

    // duplicate scenario — a FIXED message-id so the second run is a no-op
    if (scenario === "duplicate") {
      const st = stateOf(cfg, source);
      const firstRun = !(st.processed_refs || []).includes(messageId);
      const sample = buildEmailSheetRows(clientName, 2);
      let stats = { added: 0, updated: 0, invalid: 0 };
      if (firstRun) {
        const { valid } = rowsToIngestRows(sample.rows, sheetColMapping(sample.headers, sample.mapping), { defaultClient: clientName });
        const r = runClientPipeline(client, source, valid, { sourceRef: messageId, label: FEED_LABELS[source] });
        stats = { added: r.added, updated: r.updated, invalid: r.invalid };
      } else {
        saveSourceState(client, source, (s) => ({ ...s, last_attempt: new Date().toISOString() }));
      }
      return {
        sandbox: true, scenario,
        message: firstRun
          ? `First delivery processed — ${stats.added} new · ${stats.updated} updated.`
          : "Duplicate email — this message-id was already processed, so it was SKIPPED (idempotent; nothing imported twice).",
        duplicate: !firstRun,
        message_id: messageId,
      };
    }

    if (scenario === "body_only") {
      const parsed = (parseEmailEventSafe as (s: string, b: string) => { external_job_id: string | null; event: string; needs_ai: boolean })(
        "Job 12345 is now on hold",
        `Job 12345 at ${clientName} General is now on hold pending census review. Please pause submissions.`,
      );
      if (!parsed.external_job_id) {
        return { sandbox: true, scenario, message: "The email body had no parseable Job ID — logged as a warning, no job touched.", applied: false };
      }
      const target = mockJobs.find((j) => (j.client || "").toLowerCase() === clientName.toLowerCase() && String((j as any).external_job_id || j.internal_job_id) === parsed.external_job_id);
      if (!target) {
        return { sandbox: true, scenario, message: `Parsed ${parsed.event.toUpperCase()} for job ${parsed.external_job_id} — but no job with that ID exists for ${clientName} yet. Logged as a warning; nothing was guessed.`, applied: false };
      }
      if (parsed.event !== "updated") {
        (target as any).vms_status = parsed.event === "hold" ? "on_hold" : parsed.event;
        target.status = parsed.event === "hold" ? "on_hold" : "closed";
        target.updated_at = new Date().toISOString();
      }
      saveSourceState(client, source, (s) => ({ ...s, last_attempt: new Date().toISOString(), last_success: new Date().toISOString() }));
      return {
        sandbox: true, scenario,
        message: `Parsed deterministically: job ${parsed.external_job_id} → ${parsed.event.toUpperCase()}${parsed.event !== "updated" ? " — the existing job was updated" : " (no field change)"}.`,
        applied: true,
      };
    }

    if (scenario === "unsupported_attachment") {
      return {
        sandbox: true, scenario,
        message: "Attachment roster-photos.zip is not a job file (unsupported type) — reported in the email result; the email body was still checked and nothing was imported from the attachment.",
        applied: false,
      };
    }
    if (scenario === "malformed_attachment") {
      return {
        sandbox: true, scenario,
        message: "Attachment jobs.xlsx could not be parsed (corrupt workbook) — the import FAILED SAFELY: nothing was imported and no job was touched. Retry with a valid export.",
        applied: false,
      };
    }
    if (scenario === "missing_external_id") {
      const rows = buildEmailSheetRows(clientName, 3).rows.map((r) => r.map((c, i) => (i === 0 ? "" : c)));
      const result = runClientPipeline(client, source, rows.map((cells) => ({
        external_job_id: "",
        title: cells[1] || "Email order",
        facility: cells[2] || null,
        status: "open",
      } as IngestRow)), { sourceRef: `missing-id:${Date.now()}`, label: FEED_LABELS[source] });
      return {
        sandbox: true, scenario,
        message: `${result.invalid} row${result.invalid === 1 ? "" : "s"} arrived without a Job ID — identity cannot be resolved, so they were rejected with reasons and the source was flagged for review. Valid rows still imported.`,
        added: result.added, invalid: result.invalid,
        applied: result.added > 0,
      };
    }

    // valid_with_attachment — the sheet rides through the saved mapping
    const sheet = buildEmailSheetRows(clientName, 3);
    // the attachment has the client's OWN sheet structure — reuse the client's
    // most recent active mapping whichever source approved it (file_feed,
    // manual upload or the email source itself)
    const saved = Object.values(loadIngestionMappings())
      .filter((m) => m.org_id === ORG_ID && m.client_key === clientName.toLowerCase() && m.status === "active")
      .sort((a, b) => {
        const pref = (m: SandboxMappingRecord) => (m.source === source ? 0 : 1);
        return pref(a) - pref(b) || b.updated_at.localeCompare(a.updated_at);
      })[0];
    if (!saved) {
      return {
        sandbox: true, scenario,
        message: "The attachment parsed, but no approved mapping exists for this client yet — run the manual Excel upload (or File/Feed upload) once and approve the mapping; after that attachments import automatically.",
        needs_mapping: true,
        applied: false,
      };
    }
    const { valid } = rowsToIngestRows(sheet.rows, sheetColMapping(sheet.headers, sheet.mapping), { defaultClient: clientName });
    const result = runClientPipeline(client, source, valid, { sourceRef: messageId, label: FEED_LABELS[source] });
    return {
      sandbox: true, scenario,
      message: `Attachment jobs.xlsx parsed through saved mapping v${saved.version} — ${result.added} new · ${result.updated} updated · ${result.unchanged} unchanged.`,
      added: result.added, updated: result.updated,
      mapping_version: saved.version,
      applied: true,
    };
  },
});

/** header → column index for a named mapping over a sheet. */
function sheetColMapping(headers: string[], named: Record<string, string>): Record<number, string> {
  const idxOf = new Map<string, number>();
  headers.forEach((h, i) => { const n = h.toLowerCase().replace(/[^a-z0-9]/g, ""); if (n && !idxOf.has(n)) idxOf.set(n, i); });
  const out: Record<number, string> = {};
  for (const [col, field] of Object.entries(named)) {
    const idx = idxOf.get(col.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (idx !== undefined) out[idx] = field;
  }
  return out;
}

/** 2-3 demo rows shaped like the client's own sheet (Job ID · Profession -
 *  Speciality · Facility · Shift · BR · Hours) for the email simulation. */
function buildEmailSheetRows(clientName: string, n: number): { headers: string[]; rows: string[][]; mapping: Record<string, string> } {
  const headers = ["Job ID", "Profession - Speciality", "Facility Name", "Shift", "Bill Rate", "Guaranteed Hours"];
  const mapping = { "Job ID": "job_id", "Profession - Speciality": "profession_specialty", "Facility Name": "facility", Shift: "shift_time", "Bill Rate": "bill_rate", "Guaranteed Hours": "guaranteed_hours" };
  const base = 5700 + Math.floor(Date.now() / 60000) % 300;
  const rows: string[][] = Array.from({ length: n }, (_, i) => [
    String(base + i),
    i % 2 === 0 ? "RN - ICU" : "PT - Physical Therapist",
    `${clientName.split(" ")[0]} ${i % 2 === 0 ? "Regional Medical Center" : "Rehab Partners"}`,
    i % 2 === 0 ? "Night 3x12" : "Day 5x8",
    i % 2 === 0 ? "78" : "52",
    "36",
  ]);
  return { headers, rows, mapping };
}

/** Safe wrapper — the provider payload cache lives in ingestion.ts. */
function mockProviderFetchSafe(providerId: string): { payload: unknown } {
  try {
    return mockProviderFetch((providerId as any) || "generic_rest");
  } catch {
    const tpl = providerTemplate((providerId as any) || "generic_rest");
    return { payload: JSON.parse(JSON.stringify(tpl.sample_payload)) };
  }
}

function parseEmailEventSafe(subject: string, body: string): { external_job_id: string | null; event: string; needs_ai: boolean } {
  try {
    return parseEmailEvent(subject, body);
  } catch {
    return { external_job_id: null, event: "updated", needs_ai: true };
  }
}

/* ==================================================================== */
/* v110 — PHASE 1: EMAIL INTEGRATION AUTOMATION (sandbox backend)       */
/*                                                                        */
/* Wires the PURE email core (src/lib/email-integration.ts) to the mock   */
/* stores. Recurring job emails — direct mailbox (OAuth-simulated) or an  */
/* ARYM forwarding address — are received into a simulated inbox and      */
/* processed through the ONE shared pipeline:                             */
/*   Receive → sender check → dedupe (message-id + attachment hash) →     */
/*   mapping plan (first format = approval gate) → shared pipeline        */
/*   (External Job ID upsert) → history + deduped notifications.          */
/*                                                                        */
/* SCHEDULER (honest sandbox): the schedule math + next-poll timestamps   */
/* are real; the tick runs while the workspace is open (catch-up on       */
/* read). Production swaps in a server-side worker — documented limit.    */
/* ==================================================================== */

const EMAIL_SOURCES_LS_KEY = "ats_email_sources";
const EMAIL_MESSAGES_LS_KEY = "ats_email_messages";
const EMAIL_HISTORY_LS_KEY = "ats_email_processing_history";

function loadEmailSources(): Record<string, EmailSourceRecord> {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(EMAIL_SOURCES_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    }
  } catch { /* corrupt state — start clean */ }
  return {};
}

function saveEmailSources(all: Record<string, EmailSourceRecord>) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(EMAIL_SOURCES_LS_KEY, JSON.stringify(all));
  } catch { /* storage full — memory only */ }
}

/** The ONE email source per org + client (the config surface of Phase 1). */
function findEmailSource(orgId: string, client: string): EmailSourceRecord | null {
  const key = `${orgId}::${String(client || "").trim().toLowerCase()}`;
  return loadEmailSources()[key] || null;
}

function emailSourceKeyOf(orgId: string, client: string): string {
  return `${orgId}::${String(client || "").trim().toLowerCase()}`;
}

/** v111 — §5: a sender domain approved for TWO clients of the same
 *  organization is ambiguous routing. Never guess — the callers surface the
 *  conflict so an authorized human confirms the client mapping. */
function emailDomainConflicts(orgId: string, client: string, allowlist: string[]): { client: string; entries: string[] }[] {
  const entries = (allowlist || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!entries.length) return [];
  const out: { client: string; entries: string[] }[] = [];
  for (const s of Object.values(loadEmailSources())) {
    if (s.org_id !== orgId) continue;
    if (s.client.trim().toLowerCase() === String(client).trim().toLowerCase()) continue;
    const shared = (s.sender_allowlist || []).filter((e) => entries.includes(e.trim().toLowerCase()));
    if (shared.length) out.push({ client: s.client, entries: shared });
  }
  return out;
}

function defaultEmailSchedule(): EmailSourceRecord["schedule"] {
  return {
    last_email_received_at: null, last_email_processed_at: null, last_successful_sync_at: null,
    last_poll_at: null, next_poll_at: null, last_reconciliation_at: null,
    last_failure_at: null, last_failure: null, consecutive_failures: 0,
    processed_message_ids: [], processed_hashes: [],
  };
}

/** Load messages (newest first, capped at 300 — the simulated inbox). */
function loadEmailMessages(): EmailMessage[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(EMAIL_MESSAGES_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch { /* corrupt state — start clean */ }
  return [];
}

function saveEmailMessages(list: EmailMessage[]) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(EMAIL_MESSAGES_LS_KEY, JSON.stringify(list.slice(0, 300)));
  } catch { /* storage full — memory only */ }
}

/** One email-processing history record (§12 — detailed, org-scoped). */
export interface EmailProcessingRecord {
  id: string;
  org_id: string;
  client: string;
  source_id: string;
  message_id: string;
  subject: string;
  from: string;
  received_at: string;
  at: string;
  attachments: string[];
  detected_client: string;
  mapping_version: number | null;
  added: number;
  updated: number;
  unchanged: number;
  rejected: number;
  closed: number;
  status: "processed" | "partial" | "failed" | "duplicate" | "quarantined" | "needs_mapping" | "review";
  failure_reason: string | null;
  retry: { count: number; last_at: string | null; next_at: string | null } | null;
  triggered_by: string;
  sandbox: true;
}

function loadEmailHistory(): EmailProcessingRecord[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(EMAIL_HISTORY_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch { /* corrupt state — start clean */ }
  return [];
}

function saveEmailHistory(list: EmailProcessingRecord[]) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(EMAIL_HISTORY_LS_KEY, JSON.stringify(list.slice(0, 300)));
  } catch { /* storage full — memory only */ }
}

/** The integration-feed key an email source drives (the mapping registry +
 *  pipeline source): mailbox → the client's thread; forwarding → the ARYM
 *  forward inbox. Manual Excel upload stays manual_upload, File/Feed stays
 *  file_feed — email never becomes a fourth category, it IS one of the two
 *  existing email feeds. */
const emailFeedKeyOf = (src: EmailSourceRecord): "email_thread" | "email_inbox" =>
  src.method === "forwarding" ? "email_inbox" : "email_thread";

/** Attach the email feed on the client tile (server-side — never via the
 *  admin feeds endpoint, so no 409 and no address round-trip). */
function attachEmailFeed(orgId: string, client: string, src: EmailSourceRecord) {
  const feedKey = emailFeedKeyOf(src);
  const addr = src.method === "forwarding" ? src.forwarding_address || "" : src.mailbox_account || "";
  const all = loadIntegrations();
  const rec = recordForJobListName(orgId, client);
  const keys = new Set<string>([
    integrationKeyOf(orgId, client),
    rec ? integrationKeyOf(orgId, rec.name) : "",
    rec && jobListNameOf(rec) !== rec.name ? integrationKeyOf(orgId, jobListNameOf(rec)) : "",
  ]);
  keys.delete("");
  for (const k of keys) {
    const cfg = normalizeIntegration(all[k], client);
    if (feedKey === "email_thread") {
      const addresses = Array.from(new Set([...(cfg.email_thread.addresses || []), addr].filter(Boolean)));
      cfg.email_thread = { enabled: true, address: addresses[0] || addr, addresses };
    } else {
      cfg.email_inbox = { enabled: true, address: addr || cfg.email_inbox.address };
    }
    cfg.sync_error = null;
    all[k] = cfg;
  }
  saveIntegrations(all);
}

/**
 * THE EMAIL PROCESSING STEP — one message, end to end. Never throws:
 * every failure is recorded (message status + history + deduped
 * notification) so a bad email can never corrupt existing jobs.
 */
function processEmailInternal(
  orgId: string,
  source: EmailSourceRecord,
  msg: EmailMessage,
  triggeredBy: string,
): { message: EmailMessage; record: EmailProcessingRecord } {
  const now = new Date().toISOString();
  const feedKey = emailFeedKeyOf(source);
  const clientName = dClientOf(source.client);
  const schedule = source.schedule || defaultEmailSchedule();

  const recordBase = {
    id: `epr-${Date.now().toString(36)}-${++_id}`,
    org_id: orgId,
    client: clientName,
    source_id: source.id,
    message_id: msg.message_id,
    subject: msg.subject,
    from: msg.from,
    received_at: msg.received_at,
    at: now,
    attachments: (msg.attachments || []).map((a) => a.name),
    detected_client: clientName,
    mapping_version: null as number | null,
    added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0,
    status: "failed" as EmailProcessingRecord["status"],
    failure_reason: null as string | null,
    retry: null as EmailProcessingRecord["retry"],
    triggered_by: triggeredBy,
    sandbox: true as const,
  };

  const finish = (message: EmailMessage, record: EmailProcessingRecord) => {
    // persist the message + the history record
    const msgs = loadEmailMessages();
    saveEmailMessages([message, ...msgs.filter((m) => m.id !== message.id)]);
    saveEmailHistory([record, ...loadEmailHistory()].slice(0, 300));
    return { message, record };
  };

  const persistSource = (fn: (s: EmailSourceRecord["schedule"]) => EmailSourceRecord["schedule"]) => {
    const all = loadEmailSources();
    const key = emailSourceKeyOf(orgId, source.client);
    const cur = all[key];
    if (cur) {
      cur.schedule = { ...defaultEmailSchedule(), ...cur.schedule, ...fn({ ...defaultEmailSchedule(), ...cur.schedule }) };
      cur.updated_at = now;
      all[key] = cur;
      saveEmailSources(all);
    }
  };

  // ---- 1. delivery-level idempotency (§7) --------------------------------
  if (schedule.processed_message_ids.includes(msg.message_id)) {
    const record: EmailProcessingRecord = { ...recordBase, status: "duplicate", failure_reason: "This message-id was already processed — skipped (idempotent)." };
    return finish({ ...msg, status: "duplicate", result: {
      at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0,
      status_text: "Duplicate delivery — skipped, nothing imported twice.", parts: [], triggered_by: triggeredBy,
    } }, record);
  }

  // ---- 2. sender verification (§5) ---------------------------------------
  // a message an authorized admin explicitly acted on (mapping approval) is
  // released — they are looking at THIS delivery and approving it
  if (!senderMatches(source.sender_allowlist, msg.from) && !msg.sender_released) {
    if (source.quarantine_unknown) {
      pushIngestionNotification(makeNotification({
        org_id: orgId, client: clientName, source: feedKey, source_label: FEED_LABELS[feedKey],
        issue_type: "email_quarantined", severity: "warning",
        title: `Email from an unrecognized sender — quarantined`,
        message: `${clientName}: ${msg.from} is not on the approved sender list (${source.sender_allowlist.join(", ") || "none configured"}). Subject "${msg.subject}". Nothing was imported — approve the sender to release it.`,
        dedupe_key: `email_quarantined:${clientName}:${msg.from}`,
        action_client: clientName,
      }));
      persistSource((s) => ({ ...s, last_email_received_at: msg.received_at }));
      const record: EmailProcessingRecord = { ...recordBase, status: "quarantined", failure_reason: `Sender ${msg.from} is not approved — quarantined per the source's security setting.` };
      return finish({ ...msg, status: "quarantined", quarantine_reason: `Sender not on the approved list`, result: null }, record);
    }
  }

  // ---- 3. the client must be importable (archive guard) ------------------
  try {
    requireClientImportable(orgId, source.client);
  } catch (e: any) {
    persistSource((s) => ({ ...s, last_failure_at: now, last_failure: String(e?.detail || "client not importable") }));
    const record: EmailProcessingRecord = { ...recordBase, status: "failed", failure_reason: String(e?.detail || "The client is archived or paused — reactivate it to process email imports."), retry: { count: 0, last_at: now, next_at: null } };
    return finish({ ...msg, status: "failed", result: { at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0, status_text: String(e?.detail || "failed"), parts: [], triggered_by: triggeredBy } }, record);
  }

  // ---- 4. collect the data parts (attachments + body table) --------------
  const supported = (msg.attachments || []).filter((a) => (a.kind === "xlsx" || a.kind === "xls" || a.kind === "csv") && a.headers && a.rows);
  const bodyTable = parseBodyTable(msg.body);
  const contentHashes = supported.map((a) => a.hash);

  // content-level idempotency: the SAME attachment content never imports twice
  if (supported.length > 0 && supported.every((a) => schedule.processed_hashes.includes(a.hash))) {
    persistSource((s) => ({
      ...s,
      processed_message_ids: [...s.processed_message_ids, msg.message_id].slice(-300),
      last_email_processed_at: now,
    }));
    const record: EmailProcessingRecord = { ...recordBase, status: "duplicate", failure_reason: "The attachment content was already processed (identical hash) — skipped (idempotent)." };
    return finish({ ...msg, status: "duplicate", result: {
      at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0,
      status_text: "Duplicate content — this exact file was already imported. Skipped.", parts: [], triggered_by: triggeredBy,
    } }, record);
  }

  // ---- 5. NO data parts → deterministic status event (§5/§9) -------------
  if (!supported.length && !bodyTable) {
    const ev = parseStatusEvent(msg.subject, msg.body);
    if (ev.external_job_id && !ev.needs_ai) {
      const target = mockJobs.find((j) =>
        (j.client || "").toLowerCase() === clientName.toLowerCase() &&
        String((j as any).external_job_id || j.internal_job_id || "") === String(ev.external_job_id));
      if (target) {
        if (ev.event !== "updated") {
          (target as any).vms_status = ev.event === "hold" ? "on_hold" : ev.event;
          target.status = ev.event === "hold" ? "on_hold" : ev.event === "reopened" ? "open" : "closed";
          target.updated_at = now;
        }
        persistSource((s) => ({
          ...s, last_email_processed_at: now, last_successful_sync_at: now,
          processed_message_ids: [...s.processed_message_ids, msg.message_id].slice(-300),
          last_failure: null, consecutive_failures: 0,
        }));
        saveSourceState(source.client, feedKey, (s) => ({ ...s, last_attempt: now, last_success: now, updated: (s.updated || 0) + 1 }));
        const record: EmailProcessingRecord = {
          ...recordBase, status: "processed", updated: 1,
          failure_reason: null,
        };
        return finish({ ...msg, status: "processed", result: {
          at: now, mapping_version: null, added: 0, updated: 1, unchanged: 0, rejected: 0, closed: 0,
          status_text: `Deterministic ${ev.event.toUpperCase()} event — existing job ${ev.external_job_id} updated (never duplicated).`, parts: [{ name: "email body", kind: "body_table", added: 0, updated: 1, unchanged: 0, rejected: 0 }], triggered_by: triggeredBy,
        } }, record);
      }
      // §7 — unknown External Job ID: route for review, never guess
      pushIngestionNotification(makeNotification({
        org_id: orgId, client: clientName, source: feedKey, source_label: FEED_LABELS[feedKey],
        issue_type: "external_id_missing", severity: "warning",
        title: `Status update for unknown job ${ev.external_job_id} — routed for review`,
        message: `${clientName}: the email (${msg.subject}) updates job ${ev.external_job_id}, but no job with that External Job ID exists for this client yet. Nothing was guessed or created — release it after the job exists.`,
        dedupe_key: `email_unknown_job:${clientName}:${ev.external_job_id}`,
        action_client: clientName,
      }));
      persistSource((s) => ({ ...s, last_email_processed_at: now, processed_message_ids: [...s.processed_message_ids, msg.message_id].slice(-300) }));
      const record: EmailProcessingRecord = { ...recordBase, status: "review", failure_reason: `No job with External Job ID ${ev.external_job_id} exists for this client — routed for review (never guessed).` };
      return finish({ ...msg, status: "review", result: { at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0, status_text: record.failure_reason!, parts: [], triggered_by: triggeredBy } }, record);
    }
    persistSource((s) => ({ ...s, last_email_processed_at: now, processed_message_ids: [...s.processed_message_ids, msg.message_id].slice(-300) }));
    const record: EmailProcessingRecord = { ...recordBase, status: "failed", failure_reason: "No job data — the email carries no supported attachment, no table and no parseable Job ID event." };
    return finish({ ...msg, status: "failed", result: { at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0, status_text: record.failure_reason!, parts: [], triggered_by: triggeredBy } }, record);
  }

  // ---- 6. data parts → the shared pipeline through the mapping plan ------
  // §8 — close missing jobs ONLY for an explicitly declared full snapshot AND
  // a source that permits closure. Partial/incremental never closes anything.
  const closeMissing = !!msg.declares_full_snapshot && !!source.allow_snapshot_close;

  const planSource = feedKey;
  const records = Object.values(loadIngestionMappings());
  const summary: EmailProcessSummary = {
    at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0,
    status_text: "", parts: [], triggered_by: triggeredBy,
  };
  let holdAction: "needs_mapping" | "review" | null = null;
  let holdReason = "";

  for (const part of [...supported, ...(bodyTable ? [{ name: "email body table", kind: "body_table" as const, mime: "text/plain", size: msg.body.length, hash: attachmentHashOf({ name: "email body table", kind: "body_table", headers: bodyTable.headers, rows: bodyTable.rows }), headers: bodyTable.headers, rows: bodyTable.rows, parse_error: null as string | null }] : [])]) {
    const plan = planFileImport({
      records,
      orgId,
      clientKey: clientName,
      source: planSource,
      filename: part.name,
      file_type: part.kind === "csv" ? "csv" : part.kind === "body_table" ? "csv" : part.kind,
      sheet_names: [part.name],
      headers: part.headers || [],
      sample_rows: (part.rows || []).slice(0, 25),
      ai_mode: "auto",
    });

    if (plan.action === "needs_mapping" || plan.action === "review_required") {
      holdAction = plan.action === "needs_mapping" ? "needs_mapping" : "review";
      holdReason = plan.reason;
      if (plan.action === "review_required") {
        saveSourceState(source.client, feedKey, (s) => ({ ...s, mapping_review: true }));
        pushIngestionNotification(makeNotification({
          org_id: orgId, client: clientName, source: feedKey, source_label: FEED_LABELS[feedKey],
          issue_type: "format_changed", severity: "error",
          title: `Email format changed — mapping review required`,
          message: `${clientName}: ${plan.reason}${plan.missing_saved_columns.length ? ` Missing columns: ${plan.missing_saved_columns.join(", ")}.` : ""} The email is held — approve the new mapping version to import it. Nothing was mis-mapped.`,
          dedupe_key: `format_changed:${clientName}:${feedKey}:${plan.fingerprint}`,
          action_client: clientName,
        }));
      } else {
        pushIngestionNotification(makeNotification({
          org_id: orgId, client: clientName, source: feedKey, source_label: FEED_LABELS[feedKey],
          issue_type: "mapping_uncertain", severity: "warning",
          title: `New email format — mapping approval required`,
          message: `${clientName}: ${plan.reason} The email is held with its suggested mapping — approve once and every later email of this format imports automatically.`,
          dedupe_key: `needs_mapping:${clientName}:${feedKey}:${plan.fingerprint}`,
          action_client: clientName,
        }));
      }
      persistSource((s) => ({ ...s, last_email_received_at: msg.received_at, last_email_processed_at: now }));
      const record: EmailProcessingRecord = { ...recordBase, status: holdAction, failure_reason: holdReason };
      return finish({ ...msg, status: holdAction, result: { ...summary, status_text: holdReason } }, record);
    }

    // supported + body_table parts carry a grid — map and import
    if (part.headers && part.rows) {
      const colMapping = sheetColMapping(part.headers, plan.mapping || {});
      if (!Object.keys(colMapping).length) {
        pushIngestionNotification(makeNotification({
          org_id: orgId, client: clientName, source: feedKey, source_label: FEED_LABELS[feedKey],
          issue_type: "import_failed", severity: "error",
          title: `Email attachment could not be mapped`,
          message: `${clientName}: the approved mapping does not match "${part.name}" — review the field mapping before importing. Nothing was imported.`,
          dedupe_key: `email_map_fail:${clientName}:${feedKey}`,
          action_client: clientName,
        }));
        persistSource((s) => ({ ...s, last_failure_at: now, last_failure: `Mapping does not match ${part.name}`, consecutive_failures: (s.consecutive_failures || 0) + 1 }));
        const record: EmailProcessingRecord = { ...recordBase, status: "failed", failure_reason: `The approved mapping does not match ${part.name} — nothing was imported.`, retry: { count: 0, last_at: now, next_at: null } };
        return finish({ ...msg, status: "failed", result: { ...summary, status_text: record.failure_reason! } }, record);
      }
      const { valid, invalid } = rowsToIngestRows(part.rows, colMapping, { defaultClient: clientName });
      let result;
      try {
        result = runClientPipeline(source.client, feedKey, valid, {
          sourceRef: `${msg.message_id}:${part.hash}`,
          label: `${FEED_LABELS[feedKey]} (email)`,
          closeMissing,
          snapshotId: closeMissing ? `snap-${msg.id}` : undefined,
        });
      } catch (e: any) {
        persistSource((s) => ({ ...s, last_failure_at: now, last_failure: String(e?.detail || "import failed"), consecutive_failures: (s.consecutive_failures || 0) + 1 }));
        const record: EmailProcessingRecord = { ...recordBase, status: "failed", failure_reason: String(e?.detail || e?.message || "The import failed safely — nothing was imported."), retry: { count: 0, last_at: now, next_at: null } };
        return finish({ ...msg, status: "failed", result: { ...summary, status_text: record.failure_reason! } }, record);
      }
      summary.mapping_version = plan.mapping_version;
      summary.added += result.added;
      summary.updated += result.updated;
      summary.unchanged += result.unchanged;
      summary.closed += result.closed || 0;
      summary.rejected += invalid.length + result.invalid;
      summary.parts.push({
        name: part.name, kind: part.kind,
        added: result.added, updated: result.updated, unchanged: result.unchanged,
        rejected: invalid.length + result.invalid,
        error: result.invalid_rows?.[0]?.reason || null,
      });
    }
  }

  summary.status_text = closeMissing
    ? `Full snapshot processed — ${summary.added} new · ${summary.updated} updated · ${summary.closed} closed (explicitly authorized).`
    : `Processed through approved mapping v${summary.mapping_version ?? "—"} — ${summary.added} new · ${summary.updated} updated · ${summary.unchanged} unchanged${summary.rejected ? ` · ${summary.rejected} rejected` : ""}.`;

  // ---- 7. persist the outcome (schedule + message + history) -------------
  persistSource((s) => ({
    ...s,
    last_email_processed_at: now,
    last_successful_sync_at: now,
    last_failure: null,
    consecutive_failures: 0,
    processed_message_ids: [...s.processed_message_ids, msg.message_id].slice(-300),
    processed_hashes: [...s.processed_hashes, ...contentHashes].slice(-300),
  }));

  const outcome: EmailProcessingRecord["status"] =
    summary.added + summary.updated === 0 && summary.rejected > 0 && summary.unchanged === 0 ? "partial" : "processed";
  const record: EmailProcessingRecord = {
    ...recordBase,
    status: outcome,
    mapping_version: summary.mapping_version,
    added: summary.added, updated: summary.updated, unchanged: summary.unchanged,
    rejected: summary.rejected, closed: summary.closed,
    failure_reason: summary.rejected && summary.added + summary.updated === 0 ? `${summary.rejected} row(s) rejected — ${summary.parts[0]?.error || "see the import results"}` : null,
  };
  return finish({ ...msg, status: "processed", result: summary }, record);
}

/**
 * THE SCHEDULER TICK (sandbox): due polls + daily reconciliation catch up
 * while the workspace is open. Production runs this server-side (documented
 * sandbox limitation — the UI labels it honestly).
 */
function emailTickInternal(): void {
  const now = new Date().toISOString();
  const sources = Object.values(loadEmailSources()).filter((s) => s.org_id === ORG_ID);
  const msgs = loadEmailMessages();
  for (const src of sources) {
    if (src.status !== "connected" || !src.enabled) continue;
    const view = computeScheduleView(src, now);
    if (!view.poll_due && !view.reconciliation_due) continue;
    const pending = msgs.filter((m) => m.source_id === src.id && m.status === "pending");
    // advance the schedule regardless of whether anything was waiting
    const all = loadEmailSources();
    const key = emailSourceKeyOf(ORG_ID, src.client);
    const cur = all[key];
    if (cur) {
      cur.schedule = {
        ...defaultEmailSchedule(), ...cur.schedule,
        last_poll_at: now,
        next_poll_at: nextPollAt(now, cur.poll_minutes),
        ...(view.reconciliation_due ? { last_reconciliation_at: now } : {}),
      };
      all[key] = cur;
      saveEmailSources(all);
      for (const m of pending) {
        try {
          processEmailInternal(ORG_ID, cur, m, "scheduled poll");
        } catch { /* never break the tick on one bad message */ }
      }
    }
  }
}

/* -------------------------------------------------------------------- */
/* v110 — EMAIL ENDPOINTS (adminApi: the Agency Admin's own org ONLY;    */
/* superApi: the same handlers with an explicit org for the platform)    */
/* -------------------------------------------------------------------- */

function emailSourcePayload(orgId: string, src: EmailSourceRecord | null) {
  return {
    source: src ? redactEmailSource(src) : null,
    schedule_view: src ? computeScheduleView(src) : null,
    fixture_kinds: EMAIL_FIXTURE_META,
    poll_options: EMAIL_POLL_MINUTES,
    provider_meta: EMAIL_PROVIDER_META,
    forwarding_instructions: FORWARDING_INSTRUCTIONS,
  };
}

/** The shared email endpoint set. `requireRole` + `orgOf` differ between the
 *  admin (own org, pinned server-side) and super (explicit org) surfaces. */
function buildEmailEndpoints(requireRole: () => void, orgOf: (body?: any) => string) {
  return {
    /** List the org's email sources (+ catch-up tick). */
    emailSources: (body: { org_id?: string } = {}) => {
      requireRole();
      emailTickInternal();
      const orgId = orgOf(body);
      const items = Object.values(loadEmailSources())
        .filter((s) => s.org_id === orgId)
        .map((s) => ({ ...redactEmailSource(s), schedule_view: computeScheduleView(s) }));
      return { items, sandbox: true };
    },

    /** One client's email source + its inbox (the automation dialog loader). */
    emailSourceGet: (body: { client?: string }) => {
      requireRole();
      emailTickInternal();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      if (!client) throw { status: 400, detail: "Client is required" };
      const src = findEmailSource(orgId, client);
      const messages = src
        ? loadEmailMessages().filter((m) => m.source_id === src.id).slice(0, 100)
        : [];
      return {
        ...emailSourcePayload(orgId, src),
        messages,
        client,
        sandbox: true,
      };
    },

    /** CREATE / UPDATE the email source (the wizard's config step). */
    emailSourceSave: (body: {
      client?: string; method?: string; provider?: string; mailbox_account?: string;
      sender_allowlist?: string; poll_minutes?: number; push_enabled?: boolean;
      quarantine_unknown?: boolean; allow_snapshot_close?: boolean;
    }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      if (!client) throw { status: 400, detail: "Client is required" };
      requireClientImportable(orgId, client);
      const method = body.method === "forwarding" ? "forwarding" : "mailbox";
      const provider = body.provider === "m365" ? "m365" : body.provider === "gmail" ? "gmail" : null;
      if (method === "mailbox" && !provider) throw { status: 400, detail: "Pick a mailbox provider (Gmail or Microsoft 365)" };
      const allowlist = parseAllowlist(String(body.sender_allowlist || ""));
      // v110 — the allowlist may be empty while the source is a DRAFT (the
      // wizard fills it in step 4); ACTIVATION (schedule paused:false) is the
      // hard gate that requires at least one approved sender.
      const poll = (EMAIL_POLL_MINUTES as readonly number[]).includes(Number(body.poll_minutes)) ? (Number(body.poll_minutes) as EmailPollMinutes) : 10;

      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const prev = all[key];
      const now = new Date().toISOString();
      let fwd = { address: prev?.forwarding_address || "", code: prev?.forwarding_verify_code || "" };
      if (method === "forwarding" && !fwd.address) {
        const made = makeForwardingAddress(client);
        fwd = { address: made.address, code: made.code };
      }
      const src: EmailSourceRecord = {
        id: prev?.id || `emsrc-${Date.now().toString(36)}-${++_id}`,
        org_id: orgId,
        client,
        method,
        provider: method === "mailbox" ? provider : null,
        mailbox_account: method === "mailbox" ? (prev?.mailbox_account || String(body.mailbox_account || "").trim() || null) : null,
        sender_allowlist: allowlist,
        forwarding_address: method === "forwarding" ? fwd.address : prev?.forwarding_address || null,
        forwarding_verified: method === "forwarding" ? !!prev?.forwarding_verified : false,
        forwarding_verify_code: method === "forwarding" ? fwd.code || null : null,
        poll_minutes: poll,
        push_enabled: body.push_enabled !== false,
        push_state: prev?.push_state || (body.push_enabled === false ? "off" : "unavailable"),
        enabled: prev?.enabled ?? false, // activates AFTER approval + tests (wizard step 12)
        quarantine_unknown: body.quarantine_unknown !== false,
        allow_snapshot_close: !!body.allow_snapshot_close,
        oauth: prev?.oauth || null,
        status: prev?.status === "connected" ? "connected" : (method === "mailbox" ? (prev?.oauth ? "connected" : "awaiting_connection") : (prev?.forwarding_verified ? "connected" : "awaiting_connection")),
        created_at: prev?.created_at || now,
        updated_at: now,
        created_by: prev?.created_by || sessionUserName(),
        schedule: prev?.schedule || defaultEmailSchedule(),
      };
      if (src.method === "mailbox" && body.mailbox_account) src.mailbox_account = String(body.mailbox_account).trim();
      all[key] = src;
      saveEmailSources(all);
      pushAdminAudit("email_source_saved", "system", `Email source configured — ${client} (${method === "mailbox" ? `${provider} mailbox` : "ARYM forwarding"}, poll ${src.poll_minutes} min)`);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true };
    },

    /** OAuth CONNECT (sandbox simulation — the password is NEVER asked for,
     *  the token NEVER leaves the store). */
    emailSourceConnect: (body: { client?: string; provider?: string; account?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "Configure the email source first" };
      const provider = body.provider === "m365" ? "m365" : "gmail";
      const account = String(body.account || "").trim() || `jobs@${client.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 14) || "client"}.example.com`;
      const now = new Date().toISOString();
      src.method = "mailbox";
      src.provider = provider;
      src.mailbox_account = account;
      src.oauth = {
        account,
        token_masked: `••••${Math.random().toString(36).slice(2, 6)}`,
        connected_at: now,
        expires_at: new Date(Date.now() + 45 * 24 * 3600_000).toISOString(),
      };
      src.status = "connected";
      src.push_state = src.push_enabled ? "active" : "off";
      src.schedule = { ...defaultEmailSchedule(), ...src.schedule, next_poll_at: nextPollAt(now, src.poll_minutes) };
      src.updated_at = now;
      all[key] = src;
      saveEmailSources(all);
      attachEmailFeed(orgId, client, src);
      pushAdminAudit("email_mailbox_connected", "system", `${EMAIL_PROVIDER_META[provider].label} mailbox connected (sandbox) — ${client} (${account})`);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true, simulated: true };
    },

    /** DISCONNECT / REVOKE (§2A). */
    emailSourceDisconnect: (body: { client?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "No email source configured" };
      src.oauth = null;
      src.status = "disconnected";
      src.push_state = "off";
      src.enabled = false;
      src.updated_at = new Date().toISOString();
      all[key] = src;
      saveEmailSources(all);
      pushAdminAudit("email_mailbox_disconnected", "system", `Email source disconnected — ${client}`);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true };
    },

    /** Simulated token expiry (sandbox demonstration — drives the
     *  "authorization expired → reconnect" flow). */
    emailSourceExpireToken: (body: { client?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "No email source configured" };
      src.oauth = null;
      src.status = "awaiting_connection";
      src.push_state = "unavailable";
      src.updated_at = new Date().toISOString();
      all[key] = src;
      saveEmailSources(all);
      const clientName = dClientOf(client);
      pushIngestionNotification(makeNotification({
        org_id: orgId, client: clientName, source: emailFeedKeyOf(src), source_label: FEED_LABELS[emailFeedKeyOf(src)],
        issue_type: "mailbox_auth_expired", severity: "error",
        title: `Mailbox authorization expired — reconnect required`,
        message: `${clientName}: the ${src.provider ? EMAIL_PROVIDER_META[src.provider].label : "mailbox"} OAuth grant expired. Emails are NOT being processed until an authorized user reconnects the mailbox. SANDBOX SIMULATION.`,
        dedupe_key: `mailbox_auth_expired:${clientName}`,
        action_client: clientName,
      }));
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true, simulated: true };
    },

    /** Simulate push availability (§3 — push where supported, polling always
     *  as the REQUIRED fallback). */
    emailSourcePushState: (body: { client?: string; available?: boolean }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "No email source configured" };
      src.push_state = body.available === false ? "unavailable" : src.push_enabled ? "active" : "off";
      src.updated_at = new Date().toISOString();
      all[key] = src;
      saveEmailSources(all);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true, simulated: true };
    },

    /** Forwarding: (re)generate the address; VERIFY the code (§2B). */
    emailForwardingInit: (body: { client?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "Configure the email source first" };
      const made = makeForwardingAddress(client);
      src.method = "forwarding";
      src.forwarding_address = made.address;
      src.forwarding_verify_code = made.code;
      src.forwarding_verified = false;
      src.status = src.forwarding_verified ? "connected" : "awaiting_connection";
      src.updated_at = new Date().toISOString();
      all[key] = src;
      saveEmailSources(all);
      // §2B — ARYM mails the verification code to the new address; the sandbox
      // delivers that message straight into the simulated inbox (honestly
      // labeled) so the admin can copy the code exactly as they would from
      // their real mailbox.
      const now = new Date().toISOString();
      const verificationEmail: EmailMessage = {
        id: `eml-verify-${Date.now().toString(36)}-${++_id}`,
        org_id: orgId,
        source_id: src.id,
        client,
        message_id: `<verify-${made.code.toLowerCase()}@arym-ats.email>`,
        from: "verify@arym-ats.email",
        to: made.address,
        subject: `ARYM forwarding verification — your code is ${made.code}`,
        body: `Welcome to ARYM email ingestion.\n\nYour verification code for ${client} is: ${made.code}\n\nEnter this code in the ARYM setup wizard to confirm you receive mail at ${made.address}.`,
        received_at: now,
        sent_at: now,
        transport: "sample",
        attachments: [],
        declares_full_snapshot: false,
        status: "processed",
        result: { at: now, mapping_version: null, added: 0, updated: 0, unchanged: 0, rejected: 0, closed: 0, status_text: "ARYM system email — no processing required.", parts: [], triggered_by: "arym-system" },
        sandbox: true,
      };
      saveEmailMessages([verificationEmail, ...loadEmailMessages()]);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true, verification_email: verificationEmail };
    },

    emailForwardingVerify: (body: { client?: string; code?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src || !src.forwarding_address) throw { status: 404, detail: "No forwarding address to verify" };
      const code = String(body.code || "").trim().toUpperCase();
      if (!code || code !== String(src.forwarding_verify_code || "").toUpperCase()) {
        throw { status: 400, detail: "That verification code does not match — check the code ARYM sent to the forwarding address and try again." };
      }
      const now = new Date().toISOString();
      src.forwarding_verified = true;
      src.status = "connected";
      src.push_state = src.push_enabled ? "active" : "off";
      src.schedule = { ...defaultEmailSchedule(), ...src.schedule, next_poll_at: nextPollAt(now, src.poll_minutes) };
      src.updated_at = now;
      all[key] = src;
      saveEmailSources(all);
      attachEmailFeed(orgId, client, src);
      pushAdminAudit("email_forwarding_verified", "system", `Forwarding address verified — ${client} (${src.forwarding_address})`);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true };
    },

    /** Automation settings: pause/resume, interval, security switches.
     *  v111 — sender_allowlist is applied BEFORE the activation gate so the
     *  simple setup flow can send domains + activate in one call. */
    emailSourceSchedule: (body: { client?: string; paused?: boolean; poll_minutes?: number; push_enabled?: boolean; allow_snapshot_close?: boolean; quarantine_unknown?: boolean; sender_allowlist?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "No email source configured" };
      const now = new Date().toISOString();
      if (body.sender_allowlist !== undefined) {
        const list = parseAllowlist(String(body.sender_allowlist || ""));
        if (!list.length) throw { status: 400, detail: "Add at least one approved sender domain (for example @company.com)" };
        src.sender_allowlist = list;
      }
      if (body.paused !== undefined) {
        // activation gate — automatic processing needs at least one approved
        // sender (otherwise every email would be quarantined) and a live
        // connection (mailbox OAuth or verified forwarding)
        if (!body.paused) {
          if (!src.sender_allowlist.length) throw { status: 400, detail: "Add at least one approved sender domain before activating automatic processing" };
          if (src.status !== "connected") throw { status: 400, detail: src.method === "mailbox" ? "Connect the mailbox with OAuth before activating" : "Verify the forwarding address before activating" };
        }
        src.enabled = !body.paused;
        if (!body.paused) src.schedule = { ...defaultEmailSchedule(), ...src.schedule, next_poll_at: nextPollAt(now, src.poll_minutes), consecutive_failures: 0 };
      }
      if (body.poll_minutes !== undefined) {
        if (!(EMAIL_POLL_MINUTES as readonly number[]).includes(Number(body.poll_minutes))) throw { status: 400, detail: "Polling interval must be 5, 10 or 15 minutes" };
        src.poll_minutes = Number(body.poll_minutes) as EmailPollMinutes;
        src.schedule = { ...defaultEmailSchedule(), ...src.schedule, next_poll_at: nextPollAt(now, src.poll_minutes) };
      }
      if (body.push_enabled !== undefined) {
        src.push_enabled = !!body.push_enabled;
        src.push_state = body.push_enabled ? "active" : "off";
      }
      if (body.allow_snapshot_close !== undefined) src.allow_snapshot_close = !!body.allow_snapshot_close;
      if (body.quarantine_unknown !== undefined) src.quarantine_unknown = !!body.quarantine_unknown;
      src.updated_at = now;
      all[key] = src;
      saveEmailSources(all);
      // v111 — a domain approved for TWO clients of the same org is ambiguous
      // routing (§5): never guess — surface it so a human confirms the mapping
      const conflicts = emailDomainConflicts(orgId, client, src.sender_allowlist);
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true, ...(conflicts.length ? { domain_conflicts: conflicts, warning: `This domain is also approved for another client (${conflicts.map((c) => c.client).join(", ")}) — confirm the emails actually belong to ${client}.` } : {}) };
    },

    /** Release a quarantined sender (add to the approved list + un-quarantine
     *  the message so the next sync processes it). */
    emailApproveSender: (body: { client?: string; sender?: string; message_id?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const sender = String(body.sender || "").trim().toLowerCase();
      if (!sender) throw { status: 400, detail: "Sender is required" };
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const src = all[key];
      if (!src) throw { status: 404, detail: "No email source configured" };
      if (!src.sender_allowlist.includes(sender)) src.sender_allowlist = [...src.sender_allowlist, sender];
      src.updated_at = new Date().toISOString();
      all[key] = src;
      saveEmailSources(all);
      if (body.message_id) {
        const msgs = loadEmailMessages();
        const msg = msgs.find((m) => m.id === body.message_id);
        if (msg && msg.status === "quarantined") {
          msg.status = "pending";
          saveEmailMessages(msgs.map((m) => (m.id === msg.id ? msg : m)));
        }
      }
      return { ...emailSourcePayload(orgId, src), success: true, sandbox: true };
    },

    /** SANDBOX: deliver one fixture email into the simulated inbox. With push
     *  active the message is processed immediately (§3); otherwise it waits
     *  for the poll / Sync Now. Clearly labeled a sandbox simulation. */
    emailSimulateIncoming: (body: { client?: string; scenario?: string; day?: number }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      if (!client) throw { status: 400, detail: "Client is required" };
      const src = findEmailSource(orgId, client);
      if (!src) throw { status: 400, detail: "Set up the email source first — the inbox does not exist before that." };
      const scenario = (String(body.scenario || "daily_xlsx") as EmailFixtureKind);
      if (!EMAIL_FIXTURE_META.some((f) => f.id === scenario)) throw { status: 400, detail: "Unknown email scenario" };
      const stamp = `${Date.now().toString(36)}-${++_id}`;
      // an explicit day pins the content (tests); a manual "Receive test
      // email" rotates the day so each delivery is fresh content — sending
      // the byte-identical sheet again is a DUPLICATE by design (§7)
      const day = Number(body.day) || ((Math.floor(Date.now() / 60000) % 27) + 1); // minute-rotating fresh content
      const msg = makeEmailFixture(scenario, { orgId, sourceId: src.id, client, stamp, day });
      // v111 — the sandbox DEMO email comes from the source's APPROVED sender
      // (a real client's job mail always matches the configured domains). The
      // explicit unknown_sender fixture keeps its stranger address so the
      // quarantine / hold-for-review demo stays reachable.
      if (scenario !== "unknown_sender" && !senderMatches(src.sender_allowlist, msg.from)) {
        const approved = (src.sender_allowlist || []).find((r) => String(r).startsWith("@")) || (src.sender_allowlist || [])[0];
        if (approved) msg.from = String(approved).startsWith("@") ? `jobs@${String(approved).slice(1)}` : String(approved);
      }
      // duplicate fixture — keep the SAME message-id as the last daily mail so
      // the second delivery is a true duplicate for the idempotency demo
      if (scenario === "duplicate") {
        const last = loadEmailMessages().find((m) => m.source_id === src.id && m.attachments.some((a) => a.name === "daily-job-orders.xlsx"));
        if (last) msg.message_id = last.message_id;
      }
      const now = new Date().toISOString();
      msg.received_at = now;
      msg.sent_at = now;
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const cur = all[key];
      if (cur) {
        cur.schedule = { ...defaultEmailSchedule(), ...cur.schedule, last_email_received_at: now };
        all[key] = cur;
        saveEmailSources(all);
      }
      saveEmailMessages([msg, ...loadEmailMessages()]);
      let processed = null as ReturnType<typeof processEmailInternal> | null;
      if (src.status === "connected" && src.enabled && src.push_state === "active") {
        processed = processEmailInternal(orgId, src, msg, "push event (sandbox)");
      }
      return {
        success: true,
        sandbox: true,
        simulated: true,
        message: processed?.message || msg,
        processed: !!processed,
        note: processed
          ? "Push event processed immediately (sandbox simulation)."
          : "Delivered to the inbox — processed on the next poll, via Sync Now, or manually (sandbox simulation).",
      };
    },

    /** MANUAL "process now" for one message (approval gates respected). */
    emailProcessMessage: (body: { message_id?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const msgs = loadEmailMessages();
      const msg = msgs.find((m) => m.id === String(body.message_id || ""));
      if (!msg) throw { status: 404, detail: "Email not found" };
      const src = findEmailSource(orgId, msg.client);
      if (!src) throw { status: 404, detail: "The email source for this client no longer exists" };
      const { message, record } = processEmailInternal(orgId, src, msg, sessionUserName());
      return { success: true, message, record, sandbox: true };
    },

    /** Sync Now (§3/§11) — manual poll: processes every pending message of
     *  the source and advances the schedule. v111 — `include_failed` (Super
     *  Admin technical action) also retries FAILED messages; idempotency
     *  guards make a retry safe (already-processed deliveries are skipped). */
    emailSyncNow: (body: { client?: string; include_failed?: boolean }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const src = findEmailSource(orgId, client);
      if (!src) throw { status: 404, detail: "No email source configured" };
      const now = new Date().toISOString();
      const retryable = loadEmailMessages().filter(
        (m) => m.source_id === src.id && (m.status === "pending" || (body.include_failed && m.status === "failed")),
      );
      const results: { message_id: string; subject: string; status: string; summary: string }[] = [];
      for (const m of retryable) {
        const { message } = processEmailInternal(orgId, src, m, `${sessionUserName()} — manual sync`);
        results.push({
          message_id: m.message_id,
          subject: m.subject,
          status: message.status,
          summary: message.result?.status_text || "",
        });
      }
      const all = loadEmailSources();
      const key = emailSourceKeyOf(orgId, client);
      const cur = all[key];
      if (cur) {
        cur.schedule = {
          ...defaultEmailSchedule(), ...cur.schedule,
          last_poll_at: now,
          next_poll_at: nextPollAt(now, cur.poll_minutes),
          last_reconciliation_at: now, // a manual sync also reconciles (safe catch-up)
        };
        all[key] = cur;
        saveEmailSources(all);
      }
      return {
        success: true, sandbox: true,
        polled: retryable.length,
        results,
        message: retryable.length
          ? `Synced ${retryable.length} email${retryable.length === 1 ? "" : "s"} — ${results.filter((r) => r.status === "processed").length} processed, ${results.filter((r) => r.status === "needs_mapping" || r.status === "review").length} held for mapping approval, ${results.filter((r) => r.status === "duplicate").length} duplicates skipped${body.include_failed ? `, ${results.filter((r) => r.status === "failed").length} still failed` : ""}.`
          : "Sync complete — no pending emails. The next scheduled poll is set.",
        next_poll_at: cur ? nextPollAt(now, cur.poll_minutes) : null,
      };
    },

    /** Approve the mapping for a held email (needs_mapping / review) and —
     *  unless save_only — process the email immediately after. The mapping
     *  goes into the SAME versioned registry as every other source. */
    emailApproveMapping: (body: { message_id?: string; mapping?: Record<string, string>; save_only?: boolean }) => {
      requireRole();
      const orgId = orgOf(body);
      const msgs = loadEmailMessages();
      const msg = msgs.find((m) => m.id === String(body.message_id || ""));
      if (!msg) throw { status: 404, detail: "Email not found" };
      const src = findEmailSource(orgId, msg.client);
      if (!src) throw { status: 404, detail: "The email source for this client no longer exists" };
      const mapping = body.mapping && typeof body.mapping === "object" ? { ...body.mapping } : {};
      if (!Object.values(mapping).includes("job_id")) {
        throw { status: 400, detail: "Map one column to Job ID — jobs are matched by client + External Job ID" };
      }
      const part = (msg.attachments || []).find((a) => a.headers && a.rows);
      const headers = part?.headers || parseBodyTable(msg.body)?.headers || [];
      if (!headers.length) throw { status: 400, detail: "The email has no data part to map" };
      const saved = (adminApi as any).clientFileMappingSave({
        client: src.client,
        source: emailFeedKeyOf(src),
        filename: part?.name || "email body table",
        file_type: part?.kind === "csv" ? "csv" : "xlsx",
        sheet_names: [part?.name || "email body table"],
        headers,
        mapping,
        org_id: orgId,
      });
      // the review flag on the EMAIL feed clears the moment an approval lands
      saveSourceState(src.client, emailFeedKeyOf(src), (s) => ({ ...s, mapping_review: false }));
      if (body.save_only) {
        return { success: true, version: saved.version, sandbox: true, processed: false };
      }
      const fresh = loadEmailMessages().find((m) => m.id === msg.id) || msg;
      // the admin is approving THIS delivery explicitly — release the sender
      // gate for it and (for convenience) remember the sender as approved
      fresh.sender_released = true;
      if (!src.sender_allowlist.includes(String(fresh.from).toLowerCase())) {
        const all2 = loadEmailSources();
        const srcRec = all2[emailSourceKeyOf(orgId, src.client)];
        if (srcRec) {
          srcRec.sender_allowlist = [...srcRec.sender_allowlist, String(fresh.from).trim().toLowerCase()];
          srcRec.updated_at = new Date().toISOString();
          all2[emailSourceKeyOf(orgId, src.client)] = srcRec;
          saveEmailSources(all2);
        }
      }
      const { message } = processEmailInternal(orgId, src, fresh, `${sessionUserName()} — after mapping approval`);
      return { success: true, version: saved.version, message, sandbox: true, processed: message.status === "processed" };
    },

    /** Email processing history (§12) — org-scoped, optionally per client. */
    emailHistory: (body: { client?: string; limit?: number }) => {
      requireRole();
      const orgId = orgOf(body);
      const clientKey = String(body.client || "").toLowerCase();
      const limit = Math.min(Math.max(Number(body.limit) || 50, 1), 200);
      return loadEmailHistory()
        .filter((r) => r.org_id === orgId && (!clientKey || r.client.toLowerCase() === clientKey))
        .slice(0, limit);
    },

    /** THE 14-POINT CONFIG TESTER (§10) — TEST MODE: preview math only, no
     *  job is created/updated/closed, and a pass NEVER marks the mailbox
     *  connected. */
    emailRunTests: (body: { client?: string; scenario?: string }) => {
      requireRole();
      const orgId = orgOf(body);
      const client = String(body.client || "").trim();
      const src = findEmailSource(orgId, client);
      if (!src) throw { status: 400, detail: "Configure the email source first — the tests run against a configured source." };
      const scenario = (String(body.scenario || "daily_xlsx") as EmailFixtureKind);
      const stamp = `test-${Date.now().toString(36)}`;
      const fixture = makeEmailFixture(scenario, { orgId, sourceId: src.id, client, stamp });
      const part = fixture.attachments.find((a) => a.headers && a.rows);
      const bodyTable = part ? null : parseBodyTable(fixture.body);
      const headers = part?.headers || bodyTable?.headers || [];
      const feedKey = emailFeedKeyOf(src);
      const saved = Object.values(loadIngestionMappings())
        .filter((m) => m.org_id === orgId && m.client_key === dClientOf(client).toLowerCase() && m.source === feedKey && m.status === "active")
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      // the sample existing job — for the update/status tests
      const clientName = dClientOf(client);
      const sampleJob = mockJobs.find((j) => (j.client || "").toLowerCase() === clientName.toLowerCase() && (j as any).external_job_id);
      let fixtureJobId: string | null = null;
      if (part?.rows?.[0]) {
        const sug = suggestJobFieldMapping(headers, part.rows.slice(0, 10), "auto");
        const idIdx = Object.entries(sug.mapping).find(([, f]) => f === "job_id")?.[0];
        if (idIdx !== undefined) fixtureJobId = part.rows[0][Number(idIdx)] || null;
      }
      const { rows, summary } = runEmailConfigTests({
        source: src,
        fixture,
        savedMappingVersion: saved?.version ?? null,
        savedMapping: saved?.mapping ?? null,
        headers,
        firstRow: part?.rows?.[0] || bodyTable?.rows?.[0] || [],
        existingJob: sampleJob ? { external_job_id: String((sampleJob as any).external_job_id), status: sampleJob.status, bill_rate: sampleJob.bill_rate ?? null } : null,
        fixtureJobId,
        orgId,
        clientName,
        processedMessageIds: src.schedule?.processed_message_ids || [],
        processedHashes: src.schedule?.processed_hashes || [],
      });
      // record the outcome honestly — a pass never flips connection state
      saveSourceState(client, feedKey, (s) => ({
        ...s,
        last_test: { at: new Date().toISOString(), ok: !rows.some((r) => r.result === "fail"), scenario, message: summary },
      }));
      return { rows, summary, sandbox: true, simulated: true, scenario };
    },
  };
}

Object.assign(adminApi, buildEmailEndpoints(
  () => requireAdmin(),
  () => ORG_ID, // an Agency Admin is ALWAYS pinned to its own organization
));

Object.assign(superApi as any, buildEmailEndpoints(
  () => requireSuperAdmin(),
  (body?: any) => sessionOrgId(body?.org_id), // the platform console passes the org explicitly
));

/** Super route wrapper — the platform console passes org_id explicitly. */
Object.assign(superApi as any, {
  emailSourceGet: (body: { client?: string; org_id?: string }) => {
    requireSuperAdmin();
    emailTickInternal();
    const orgId = sessionOrgId(body.org_id);
    const client = String(body.client || "").trim();
    if (!client) throw { status: 400, detail: "Client is required" };
    const src = findEmailSource(orgId, client);
    const messages = src ? loadEmailMessages().filter((m) => m.source_id === src.id).slice(0, 100) : [];
    return { ...emailSourcePayload(orgId, src), messages, client, sandbox: true };
  },
});

// ==================== v156 — SECURITY + ORG PROFILE (ADDITIVE) ====================
// (1) REAL active-login sessions — the Settings → Security card finally has a
//     backend (the old /auth/sessions fetch 404'd silently and the card always
//     showed "No active sessions").
// (2) SINGLE-SESSION LOGIN ("ek hi bnda login kr sake") — a new login on the
//     SAME account signs the older device out. DIFFERENT users (the admin and
//     the secondary admin) can still be logged in at the same time — the lock
//     is per-ACCOUNT, not per-org.
// (3) Password verification — login records the password that opened the door;
//     change-password verifies against it before switching (8+ chars). The
//     email stays locked ("verify hone ke baad uska email aese change nhi hoga").
// (4) Org profile — name / logo / website / LinkedIn + the user's phone.

const LOGIN_SESSIONS_KEY = "ats_login_sessions";
const USER_PASSWORDS_KEY = "ats_user_passwords";
const ORG_PROFILE_KEY = "ats_org_profile";
const USER_PROFILES_KEY = "ats_user_profiles";
/** v157 — the emailed password-change verification code (single use, 10 min) */
const PASSWORD_CODE_KEY = "ats_password_code";

interface LoginSessionRec {
  id: string; user_id: string; email: string; name: string; role: string;
  device: string; ip: string; created_at: string; last_active_at: string;
  /** v157 — the UI badges the secondary admin's login with this */
  is_secondary_admin?: boolean;
}

function lsRead156(key: string): any {
  if (typeof window === "undefined") return null;
  try { const raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function lsWrite156(key: string, v: any) {
  if (typeof window !== "undefined") window.localStorage.setItem(key, JSON.stringify(v));
}

/** v156 — the org profile store (Settings → Organization: name / logo / website / LinkedIn) */
function getOrgProfile156(): { name: string; website: string; linkedin: string; logo: string } {
  return { name: "Demo Healthcare Staffing", website: "", linkedin: "", logo: "", ...(lsRead156(ORG_PROFILE_KEY) || {}) };
}

/** v156 — per-user profile extras (Settings → Profile: phone) keyed by user id */
function getUserProfile156(userId: string): { first_name?: string; last_name?: string; phone?: string } {
  const all = lsRead156(USER_PROFILES_KEY) || {};
  return all[userId] || {};
}

function patchLoginSessions156(fn: (list: LoginSessionRec[]) => LoginSessionRec[]) {
  const next = fn(lsRead156(LOGIN_SESSIONS_KEY) || []);
  lsWrite156(LOGIN_SESSIONS_KEY, next);
  return next;
}

Object.assign(mockApi.auth as any, {
    /** v157 — ACTIVE LOGINS = the ADMIN ACCOUNTS' sessions only ("active
     *  logins session admin ke aur secondary admin ke yaha dikhega"): the
     *  primary admin's and the secondary admin's open sessions — recruiter
     *  device noise stays off this list. Each row carries is_secondary_admin
     *  so the UI can badge Anita's login. */
    sessions: (): LoginSessionRec[] => {
      requireAdmin();
      // v158 — reading the list IS activity: bump the caller's last-active stamp
      const nowIso = new Date().toISOString();
      patchLoginSessions156((list) => list.map((s) => (s.user_id === _currentUserId ? { ...s, last_active_at: nowIso } : s)));
      return (lsRead156(LOGIN_SESSIONS_KEY) || [] as LoginSessionRec[])
        .filter((s: LoginSessionRec) => {
          const u = Object.values(mockUsers).find((x) => x.id === s.user_id);
          if (!u || u.organization_id !== ORG_ID) return false;
          return s.user_id === ADMIN_ID || secondaryAdminIds.has(s.user_id);
        })
        .map((s: LoginSessionRec) => ({ ...s, is_secondary_admin: secondaryAdminIds.has(s.user_id) }))
        .sort((a: LoginSessionRec, b: LoginSessionRec) => String(b.created_at).localeCompare(String(a.created_at)));
    },

    /** v158 — TEAM SESSIONS ("teams me manager secondary admin ya recruiter
     *  sabke active session aur last active session dikhana, IP bhi"): EVERY
     *  active org user with their open session (device · IP · since) and the
     *  last-active stamp — no session in the store → null (Offline). The
     *  admin's own read refreshes THEIR stamp (reading is activity). */
    teamSessions: () => {
      requireAdmin();
      const nowIso = new Date().toISOString();
      patchLoginSessions156((list) => list.map((s) => (s.user_id === _currentUserId ? { ...s, last_active_at: nowIso } : s)));
      const store = lsRead156(LOGIN_SESSIONS_KEY) || [] as LoginSessionRec[];
      return Object.values(mockUsers)
        .filter((u) => u.organization_id === ORG_ID && u.role !== "superadmin" && u.is_active !== false)
        .map((u) => {
          const sess = store.find((s: LoginSessionRec) => s.user_id === u.id);
          return {
            user_id: u.id,
            name: `${u.first_name} ${u.last_name}`.trim(),
            email: u.email,
            role: u.role,
            is_secondary_admin: secondaryAdminIds.has(u.id),
            session: sess
              ? { id: sess.id, device: sess.device, ip: sess.ip, created_at: sess.created_at, last_active_at: u.id === _currentUserId ? nowIso : sess.last_active_at }
              : null,
          };
        })
        .sort((a: any, b: any) => (a.session ? (b.session ? String(b.session.last_active_at).localeCompare(String(a.session.last_active_at)) : -1) : b.session ? 1 : a.name.localeCompare(b.name)));
    },

    /** v157 — terminate a login. The PRIMARY admin can terminate ANY admin
     *  session ("wo terminate bhi kr sakta h dusre ke" — the secondary
     *  admin's device included); a secondary admin can only end their own. */
    revokeSession: (sessionId: string) => {
      requireAdmin();
      const target = (lsRead156(LOGIN_SESSIONS_KEY) || [] as LoginSessionRec[]).find((s) => s.id === sessionId);
      if (!target) throw { status: 404, detail: "Session not found" };
      if (_currentUserId !== ADMIN_ID && target.user_id !== _currentUserId) {
        throw { status: 403, detail: "Only the primary admin can terminate another admin's session" };
      }
      const left = patchLoginSessions156((list) => list.filter((s) => s.id !== sessionId));
      const tUser = Object.values(mockUsers).find((u) => u.id === target.user_id);
      pushAdminAudit("session_terminated", "system", `Session terminated for ${tUser?.email || target.email}${_currentUserId !== target.user_id ? " by the primary admin" : ""}`);
      return { revoked: sessionId, sessions: left };
    },

    /** v157 — EMAIL VERIFICATION for the password change ("change password
     *  pr verify chahiye uske email se"): a 6-digit code is generated and
     *  "emailed" to the signed-in address (valid 10 minutes, single use).
     *  The demo UI renders the mock email inline so the flow is testable. */
    sendPasswordCode: () => {
      if (!_currentUserId) throw { status: 401, detail: "Not signed in" };
      const user = Object.values(mockUsers).find((u) => u.id === _currentUserId);
      if (!user) throw { status: 401, detail: "Not signed in" };
      const code = String(Math.floor(100000 + Math.random() * 900000));
      lsWrite156(PASSWORD_CODE_KEY, {
        code,
        email: user.email,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
      pushAdminAudit("password_code_sent", "system", `Password verification code emailed to ${user.email} — valid 10 minutes`);
      return { sent: true, email: user.email, expires_in_min: 10, demo_code: code };
    },

    /** v157 — change-password: EMAIL CODE first ("verify chahiye uske email
     *  se"), then the current password, then the rotation. The email is NOT
     *  changeable here — it stays verified-locked. */
    changePassword: (body: { current_password?: string; new_password?: string; email_code?: string }) => {
      if (!_currentUserId) throw { status: 401, detail: "Not signed in" };
      const user = Object.values(mockUsers).find((u) => u.id === _currentUserId);
      if (!user) throw { status: 401, detail: "Not signed in" };
      // 1) the emailed code gates the switch
      const rec = lsRead156(PASSWORD_CODE_KEY);
      if (!rec || !rec.code) throw { status: 400, detail: "Verification code required — request one from your email first" };
      if (rec.email !== user.email) throw { status: 400, detail: "Verification code was sent to a different address" };
      if (new Date(rec.expires_at).getTime() < Date.now()) throw { status: 400, detail: "Verification code expired — request a new one" };
      if (String(body.email_code || "").trim() !== rec.code) throw { status: 400, detail: "Incorrect verification code" };
      // single use — burn it the moment it verifies
      lsWrite156(PASSWORD_CODE_KEY, null);
      // 2) the password that opened the door must match
      const stored = lsRead156(USER_PASSWORDS_KEY) || {};
      const onFile = stored[user.email];
      if (onFile && String(body.current_password || "") !== onFile) {
        throw { status: 400, detail: "Current password is incorrect" };
      }
      const next = String(body.new_password || "");
      if (next.length < 8) throw { status: 400, detail: "New password must be 8+ characters" };
      stored[user.email] = next;
      lsWrite156(USER_PASSWORDS_KEY, stored);
      // every device signs out — with single-session there is only this one
      patchLoginSessions156((list) => list.filter((s) => s.user_id !== user.id));
      user.last_password_changed_at = new Date().toISOString();
      pushAdminAudit("password_changed", "system", `Password changed for ${user.email} (verified by email code) — all devices logged out`);
      return { ok: true, email: user.email, message: "Password changed — sign in again with the new password" };
    },
});

Object.assign(mockApi.settings as any, {
    /** v156 — Organization card data: name / logo picture / website / LinkedIn */
    getOrgProfile: () => getOrgProfile156(),

    setOrgProfile: (body: { name?: string; website?: string; linkedin?: string; logo?: string }) => {
      requireAdmin();
      const cur = getOrgProfile156();
      const next = {
        name: typeof body.name === "string" && body.name.trim() ? body.name.trim() : cur.name,
        website: String(body.website ?? cur.website ?? "").trim(),
        linkedin: String(body.linkedin ?? cur.linkedin ?? "").trim(),
        logo: typeof body.logo === "string" ? body.logo : cur.logo,
      };
      lsWrite156(ORG_PROFILE_KEY, next);
      pushAdminAudit("org_profile_updated", "system", `Organization profile updated — ${next.name}`);
      return next;
    },

    /** v156 — the signed-in user's profile extras (phone; first/last stay editable) */
    getMyProfile: () => {
      if (!_currentUserId) throw { status: 401, detail: "Not signed in" };
      const user = Object.values(mockUsers).find((u) => u.id === _currentUserId);
      if (!user) throw { status: 401, detail: "Not signed in" };
      return { email: user.email, role: user.role, first_name: user.first_name, last_name: user.last_name, ...getUserProfile156(user.id) };
    },

    setMyProfile: (body: { first_name?: string; last_name?: string; phone?: string }) => {
      if (!_currentUserId) throw { status: 401, detail: "Not signed in" };
      const user = Object.values(mockUsers).find((u) => u.id === _currentUserId);
      if (!user) throw { status: 401, detail: "Not signed in" };
      const all = lsRead156(USER_PROFILES_KEY) || {};
      const cur = all[user.id] || {};
      all[user.id] = {
        first_name: typeof body.first_name === "string" && body.first_name.trim() ? body.first_name.trim() : (cur.first_name || user.first_name),
        last_name: typeof body.last_name === "string" && body.last_name.trim() ? body.last_name.trim() : (cur.last_name || user.last_name),
        phone: String(body.phone ?? cur.phone ?? "").trim(),
      };
      lsWrite156(USER_PROFILES_KEY, all);
      return { email: user.email, role: user.role, ...all[user.id] };
    },
});

// v156 (fix) — /api/v1/integrations FINALLY has a backend: the Clients /
// Email Sending / AI Parsing cards were added in v145 over an endpoint that
// never existed — they sat on skeletons forever. The store is localStorage
// ("ats_integrations"), seeded from the org's client list.
const INTEGRATIONS_KEY = "ats_integrations";

function getIntegrations156() {
  const seeded = {
    vms: allClientNames().map((name) => ({
      name,
      mode: "manual",
      client_fee_pct: 0,
      api_key: "",
      inbox_email: "",
      sender_emails: "",
      status: "Not connected",
      last_imported_at: null as string | null,
    })),
    email: { provider: "smtp", from_email: "", api_key: "", smtp_host: "", smtp_port: 587 },
    ai: { provider: "groq", model: "", api_key: "", base_url: "" },
  };
  const stored = lsRead156(INTEGRATIONS_KEY) || {};
  return {
    vms: stored.vms && stored.vms.length ? stored.vms : seeded.vms,
    email: { ...seeded.email, ...(stored.email || {}) },
    ai: { ...seeded.ai, ...(stored.ai || {}) },
  };
}

Object.assign(mockApi.settings as any, {
  /** v156 (fix) — GET/PUT the integrations bundle (vms connections, email
   *  sending config, AI parsing config) — admin only. */
  getIntegrations: () => {
    requireAdmin();
    return getIntegrations156();
  },
  setIntegrations: (body: { vms?: any[]; email?: any; ai?: any }) => {
    requireAdmin();
    const cur = getIntegrations156();
    const next = {
      vms: Array.isArray(body.vms) ? body.vms : cur.vms,
      email: body.email ? { ...cur.email, ...body.email } : cur.email,
      ai: body.ai ? { ...cur.ai, ...body.ai } : cur.ai,
    };
    lsWrite156(INTEGRATIONS_KEY, next);
    pushAdminAudit("integrations_updated", "system", "Integration settings updated (clients / email / AI)");
    return next;
  },
});

// ==================== v167 — OWNER NOTES + ORG ANNOUNCEMENTS ====================
// "super admin aur organisation ke sath kaam" — the working relationship in
// one place: (1) the owner's PRIVATE notes per organization (calls, promises,
// follow-ups) and (2) ANNOUNCEMENTS the owner posts that land in the org's
// own console dashboard. Append-only — nothing edits or deletes history.

const ORG_NOTES_KEY = "ats_org_notes";

interface OrgNoteRec {
  id: string;
  org_id: string;
  kind: "note" | "announcement";
  text: string;
  who: string;
  at: string;
}

function loadOrgNotes(): Record<string, OrgNoteRec[]> {
  const raw = lsRead156(ORG_NOTES_KEY);
  if (raw && typeof raw === "object") return raw;
  // first boot seeds a little history so both consoles show the feature
  const seed: Record<string, OrgNoteRec[]> = {
    [ORG_ID]: [
      { id: "onote-seed-1", org_id: ORG_ID, kind: "announcement", text: "Scheduled platform maintenance this Sunday, 02:00–03:00 UTC — the console may be briefly unavailable. No data will be lost.", who: "Super Admin", at: agoHrs(24 * 2) },
      { id: "onote-seed-2", org_id: ORG_ID, kind: "note", text: "Kickoff call done — they want a weekly GM report every Monday. Follow up Friday about the second recruiter seat.", who: "Super Admin", at: agoHrs(24 * 6) },
    ],
    "org-002": [
      { id: "onote-seed-3", org_id: "org-002", kind: "note", text: "Trial ends soon — renewal call booked; they asked about the Growth monthly price.", who: "Super Admin", at: agoHrs(24 * 9) },
    ],
  };
  lsWrite156(ORG_NOTES_KEY, seed);
  return seed;
}

function appendOrgNote(rec: OrgNoteRec) {
  const all = loadOrgNotes();
  all[rec.org_id] = [rec, ...(all[rec.org_id] || [])];
  lsWrite156(ORG_NOTES_KEY, all);
}

// super side — the relationship trail + the composer
Object.assign(superApi, {
  /** v167 — the owner's notes + announcements for one organization (newest first) */
  orgNotes: (orgId: string) => {
    requireSuperAdmin();
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    return {
      org_id: org.id, org_name: org.name,
      notes: (loadOrgNotes()[orgId] || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))),
    };
  },

  /** v167 — save a private note or post an announcement (append-only) */
  orgNoteAdd: (body: { org_id?: string; kind?: string; text?: string }) => {
    requireSuperAdmin();
    const orgId = String(body.org_id || "");
    const kind: "note" | "announcement" = body.kind === "announcement" ? "announcement" : "note";
    const text = String(body.text || "").trim();
    if (text.length < 3) throw { status: 400, detail: "Write at least a few words" };
    if (text.length > 600) throw { status: 400, detail: "Keep it under 600 characters" };
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const rec: OrgNoteRec = { id: `onote-${uid()}`, org_id: orgId, kind, text, who: sessionUserName(), at: new Date().toISOString() };
    appendOrgNote(rec);
    const snippet = `"${text.slice(0, 80)}${text.length > 80 ? "…" : ""}"`;
    pushAdminAudit(
      kind === "announcement" ? "org_announcement_sent" : "org_note_added",
      "system",
      kind === "announcement" ? `Announcement sent to ${org.name} — ${snippet}` : `Private note added on ${org.name} — ${snippet}`,
      org.name,
    );
    return { ok: true };
  },
});

// org side — what the platform owner has told THIS org (the dashboard card)
Object.assign(adminApi, {
  /** v167 — the owner's announcements for the session's organization.
   *  v171 — platform announcements (audience + schedule) merge in: audience
   *  "all" reaches everyone, "org" only that org, "admins" only the primary
   *  admin role; a future scheduled_at stays hidden until its time comes. */
  announcements: () => {
    requireAdmin();
    const orgId = sessionOrgId();
    const now = Date.now();
    const role = sessionUserRole();
    const local = (loadOrgNotes()[orgId] || [])
      .filter((n) => n.kind === "announcement")
      .map((n) => ({ id: n.id, kind: "announcement" as const, text: n.text, who: n.who, at: n.at, platform: false }));
    const platform = loadAnnouncements()
      .filter((a) => (a.scheduled_at ? Date.parse(a.scheduled_at) <= now : true))
      .filter((a) => (a.audience === "all" ? true : a.audience === "org" ? a.org_id === orgId : role === "admin"))
      .map((a) => ({ id: a.id, kind: "announcement" as const, text: a.message, who: a.created_by, at: a.scheduled_at || a.created_at, platform: true }));
    return [...platform, ...local].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
  },
});

// ==================== v168 — CONTACTS, CRASHES + BILLING DUNNING ====================
// (1) Every admin's phone for the org page ("admin user ka email aur uska
//     number chahiye"). (2) The org page's Crashes tab (the append-only
//     crash ledger, org-wise). (3) MISSED BILL → AUTO-SUSPEND ("agr kisi
//     agency ka agla bill nhi aya toh suspend automatic h ya mujhe kuch krna
//     hoga?") — pehle MANUALLY karna padta tha; ab nahi: a REAL issued invoice
//     still "Due" 3 days past its date flips to "Failed", the org SUSPENDS
//     itself, the trail is audited and a Platform notice lands in the org's
//     console. Settling the invoice (Mark paid) brings the org back.

/** v168 — a deterministic demo phone for admins without one on record */
function seededPhoneOf(email: string): string {
  const h = String(email || "").split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return `+1 (${200 + (h % 700)}) 555-${String(1000 + ((h * 7) % 9000))}`;
}

Object.assign(superApi, {
  /** v168 — the Crashes tab: this org's crash ledger, newest first */
  orgCrashes: (orgId: string) => {
    requireSuperAdmin();
    const org = loadSuperOrgs().find((o) => o.id === orgId);
    if (!org) throw { status: 404, detail: "Organization not found" };
    const rows = loadCrashLedger()
      .filter((c) => c.org_id === orgId)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return {
      org_id: org.id, org_name: org.name,
      crashes_30d: rows.filter((c) => new Date(c.at).getTime() > Date.now() - 30 * 86400000).length,
      rows,
    };
  },

  /** v168 — settle a failed invoice; a suspended org comes back automatically */
  invoiceMarkPaid: (body: { invoice_id?: string }) => {
    requireSuperAdmin();
    const id = String(body.invoice_id || "");
    const billing = loadOrgBilling();
    let inv: BillingInvoiceRec | undefined;
    let hitOrgId = "";
    let hitRec: OrgBillingRec | undefined;
    for (const [oid, r] of Object.entries(billing)) {
      const hit = (r.extra_invoices || []).find((i) => i.id === id);
      if (hit) { inv = hit; hitOrgId = oid; hitRec = r; break; }
    }
    if (!inv || !hitRec) throw { status: 404, detail: "Invoice not found" };
    if (inv.status !== "Paid") {
      inv.status = "Paid";
      persistOrgBilling(hitOrgId, hitRec);
      const orgs = loadSuperOrgs();
      const org = orgs.find((o) => o.id === hitOrgId);
      if (org?.status === "suspended") {
        org.status = "active";
        saveSuperOrgs(orgs);
        appendOrgNote({ id: `onote-${uid()}`, org_id: org.id, kind: "announcement", text: `Access restored — invoice ${inv.number} has been settled. Welcome back!`, who: "ARYM Platform", at: new Date().toISOString() });
        pushAdminAudit("org_reactivated_billing", "system", `${org.name} reactivated — invoice ${inv.number} settled`, org.name);
      } else {
        pushAdminAudit("invoice_marked_paid", "system", `Invoice ${inv.number} (${org?.name || hitOrgId}) marked paid`, org?.name);
      }
    }
    return { ok: true };
  },
});

const BILLING_GRACE_MS = 3 * 24 * 60 * 60 * 1000;
const OVERDUE_SEED_ID = "binv-overdue-ncare";

/** v168 — one REAL unpaid invoice in the book (NorthCare, Growth monthly,
 *  issued 5 days ago) so the dunning mechanic is visible on first boot */
function ensureOverdueSeed168(): void {
  const rec = orgBillingFor("org-003");
  if ((rec.extra_invoices || []).some((i) => i.id === OVERDUE_SEED_ID)) return;
  const date = isoDaysFromNow(-5);
  rec.extra_invoices = [{
    id: OVERDUE_SEED_ID, number: "INV-2026-777", org_id: "org-003", org_name: "NorthCare Health Partners",
    date, period: periodLabelOf(date), plan: "growth", cycle: "monthly",
    amount: BILLING_PLAN_META.growth.monthly, status: "Due", issuer: "ARYM",
  }, ...(rec.extra_invoices || [])];
  persistOrgBilling("org-003", rec);
}

function applyBillingDunning(): void {
  if (typeof window === "undefined") return;
  ensureOverdueSeed168();
  const now = Date.now();
  const orgs = loadSuperOrgs();
  const billing = loadOrgBilling();
  let changed = false;
  for (const [orgId, rec] of Object.entries(billing)) {
    for (const inv of rec.extra_invoices || []) {
      if (inv.status !== "Due") continue;
      if (now - new Date(inv.date).getTime() <= BILLING_GRACE_MS) continue;
      const org = orgs.find((o) => o.id === orgId);
      if (!org || org.status !== "active" || org.plan === "trial") continue;
      inv.status = "Failed";
      org.status = "suspended";
      changed = true;
      appendOrgNote({ id: `onote-${uid()}`, org_id: org.id, kind: "announcement", text: `Account suspended automatically — invoice ${inv.number} (${fmtUsd(inv.amount)}) has been unpaid for more than 3 days. Settle it from the Billings page to restore access.`, who: "ARYM Platform", at: new Date().toISOString() });
      pushAdminAudit("org_auto_suspended_billing", "system", `${org.name} auto-suspended — invoice ${inv.number} unpaid past the 3-day grace window`, org.name);
    }
  }
  if (changed) {
    saveSuperOrgs(orgs);
    saveOrgBilling(billing); // v168 — the Failed status must persist too
  }
}

// ==================== v169 — OWNER COSTS & PROFIT ("apne liye revenue calculate") ====================
// The platform owner's own ledger: hosting, AI, storage, banner/marketing,
// maintenance, misc — every rupee the platform SPENDS, month-wise, against
// the money it EARNS (paid invoices). Plus the maintenance banner: when the
// owner flips it on, every org console shows a maintenance notice.

type PlatformCostCategory = "hosting" | "ai" | "storage" | "banner" | "maintenance" | "other";

interface PlatformCostEntry {
  id: string;
  /** "YYYY-MM" — the month the cost belongs to */
  month: string;
  category: PlatformCostCategory;
  amount: number;
  /** null = platform-wide kharcha; else attributed to one org */
  org_id: string | null;
  note?: string;
  at: string;
  by: string;
}

const COSTS_LS_KEY = "ats_platform_costs";
const COST_CATEGORIES: PlatformCostCategory[] = ["hosting", "ai", "storage", "banner", "maintenance", "other"];
const MAINTENANCE_LS_KEY = "ats_maintenance_mode";
const MAINTENANCE_DEFAULT_MSG = "Scheduled maintenance — ARYM platform updates are in progress. Your data is safe; some features may be briefly unavailable.";

const monthKeyOf = (iso: string) => String(iso).slice(0, 7);
const monthKeyOffset = (back: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function loadCostEntries(): PlatformCostEntry[] {
  try {
    const raw = window.localStorage.getItem(COSTS_LS_KEY);
    if (raw) return JSON.parse(raw) as PlatformCostEntry[];
  } catch {}
  // Seed — six months of the owner's running costs so the calculator
  // shows a real picture on first boot
  const now = new Date().toISOString();
  const e = (seq: number, back: number, category: PlatformCostCategory, amount: number, note: string, org_id: string | null = null): PlatformCostEntry => ({
    id: `cost-seed-${seq}`, month: monthKeyOffset(back), category, amount, org_id, note, at: now, by: "Super Admin",
  });
  const seeds: PlatformCostEntry[] = [
    e(1, 0, "hosting", 180, "App servers + CDN"),
    e(2, 0, "ai", 95, "Resume parsing + matching"),
    e(3, 0, "ai", 30, "Parsing overage — demo workspace", "org-001"),
    e(4, 0, "storage", 40, "File storage + backups"),
    e(5, 1, "hosting", 180, "App servers + CDN"),
    e(6, 1, "ai", 120, "Resume parsing + matching"),
    e(7, 1, "maintenance", 120, "Server migration weekend"),
    e(8, 1, "banner", 60, "Diwali campaign"),
    e(9, 2, "hosting", 175, "App servers + CDN"),
    e(10, 2, "ai", 88, "Resume parsing + matching"),
    e(11, 2, "storage", 35, "File storage + backups"),
    e(12, 3, "hosting", 175, "App servers + CDN"),
    e(13, 3, "ai", 76, "Resume parsing + matching"),
    e(14, 3, "banner", 45, "Job-fair banner ads"),
    e(15, 4, "hosting", 170, "App servers + CDN"),
    e(16, 4, "ai", 64, "Resume parsing + matching"),
    e(17, 5, "hosting", 170, "App servers + CDN"),
    e(18, 5, "ai", 58, "Resume parsing + matching"),
    e(19, 5, "storage", 30, "File storage + backups"),
  ];
  window.localStorage.setItem(COSTS_LS_KEY, JSON.stringify(seeds));
  return seeds;
}

Object.assign(superApi, {
  /** v169 — the owner's cost book: entries + month-wise revenue/cost/profit */
  costs: () => {
    requireSuperAdmin();
    const entries = loadCostEntries();
    // real cash: PAID invoices only, grouped by month (seed history included)
    const b = superBillingPayload();
    const revenueByMonth = new Map<string, number>();
    for (const inv of b.invoices) {
      if (inv.status !== "Paid") continue;
      const m = monthKeyOf(inv.date);
      revenueByMonth.set(m, (revenueByMonth.get(m) || 0) + inv.amount);
    }
    const months = Array.from(new Set<string>([
      ...Array.from({ length: 6 }, (_, i) => monthKeyOffset(5 - i)),
      ...entries.map((e2) => e2.month),
    ])).sort();
    const summary = months.map((m) => {
      const costs = entries.filter((e2) => e2.month === m).reduce((n, e2) => n + e2.amount, 0);
      const revenue = revenueByMonth.get(m) || 0;
      return { month: m, revenue, costs, profit: revenue - costs };
    });
    return {
      entries,
      months: summary,
      categories: COST_CATEGORIES,
      orgs: loadSuperOrgs().map((o) => ({ id: o.id, name: o.name })),
      invoices: b.invoices.map((i) => ({ org_id: i.org_id, date: i.date, amount: i.amount, status: i.status })),
    };
  },

  /** v169 — log a cost entry (audited; attribution optional) */
  costAdd: (body: { month?: string; category?: string; amount?: number; org_id?: string | null; note?: string }) => {
    requireSuperAdmin();
    const category = String(body.category || "") as PlatformCostCategory;
    if (!COST_CATEGORIES.includes(category)) throw { status: 400, detail: "Pick a cost category" };
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw { status: 400, detail: "Amount must be more than 0" };
    const month = /^\d{4}-\d{2}$/.test(String(body.month || "")) ? String(body.month) : monthKeyOffset(0);
    const orgId = body.org_id ? String(body.org_id) : null;
    if (orgId && !loadSuperOrgs().some((o) => o.id === orgId)) throw { status: 404, detail: "Organization not found" };
    const entry: PlatformCostEntry = {
      id: `cost-${uid()}`, month, category, amount: Math.round(amount * 100) / 100,
      org_id: orgId, note: String(body.note || "").trim() || undefined,
      at: new Date().toISOString(), by: "Super Admin",
    };
    const entries = loadCostEntries();
    entries.push(entry);
    window.localStorage.setItem(COSTS_LS_KEY, JSON.stringify(entries));
    const org = entry.org_id ? loadSuperOrgs().find((o) => o.id === entry.org_id) : null;
    pushAdminAudit("cost_entry_added", "system", `${category} cost ${fmtUsd(entry.amount)} — ${org?.name || "platform-wide"}${entry.note ? ` (${entry.note})` : ""} · ${entry.month}`, org?.name);
    return { ok: true, entry };
  },

  /** v169 — remove a wrongly-logged cost entry (audited) */
  costDelete: (body: { id?: string }) => {
    requireSuperAdmin();
    const id = String(body.id || "");
    const entries = loadCostEntries();
    const hit = entries.find((e2) => e2.id === id);
    if (!hit) throw { status: 404, detail: "Cost entry not found" };
    window.localStorage.setItem(COSTS_LS_KEY, JSON.stringify(entries.filter((e2) => e2.id !== id)));
    const org = hit.org_id ? loadSuperOrgs().find((o) => o.id === hit.org_id) : null;
    pushAdminAudit("cost_entry_deleted", "system", `${hit.category} cost ${fmtUsd(hit.amount)} removed · ${hit.month}`, org?.name);
    return { ok: true };
  },

  /** v170 — "integration hta, uske badle crashes dikha": every captured
   *  crash, organisation ke hisab se — and WHERE it happened (page + source). */
  crashesByOrg: () => {
    requireSuperAdmin();
    const ledger = loadCrashLedger();
    const orgs = loadSuperOrgs();
    const now = Date.now();
    const grouped = orgs.map((o) => {
      const rows = ledger
        .filter((c) => c.org_id === o.id)
        .map((c) => ({ ...c, ts: Date.parse(c.at) || 0 }))
        .sort((a, b) => b.ts - a.ts);
      const byPage = new Map<string, number>();
      const bySource = new Map<string, number>();
      for (const c of rows) {
        const page = c.page || "Unspecified";
        byPage.set(page, (byPage.get(page) || 0) + 1);
        bySource.set(c.source, (bySource.get(c.source) || 0) + 1);
      }
      const toRows = (m: Map<string, number>) =>
        Array.from(m.entries()).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
      const count30 = rows.filter((c) => now - c.ts <= 30 * 86400e3).length;
      return {
        org_id: o.id, org_name: o.name, plan: o.plan, status: o.status,
        count_30d: count30,
        count_all: rows.length,
        // v171 — "jab zada crash ho": 3+ crashes in 30 days = elevated
        spike: count30 >= 3,
        last_at: rows[0]?.at || null,
        crashes: rows.map(({ ts: _ts, ...c }) => c),
        by_page: toRows(byPage),
        by_source: toRows(bySource),
      };
    }).sort((a, b) => b.count_all - a.count_all);
    return {
      total_all: grouped.reduce((n, g) => n + g.count_all, 0),
      total_30d: grouped.reduce((n, g) => n + g.count_30d, 0),
      orgs: grouped,
      // v171 — the spike strip's maintenance toggle reads + flips this
      maintenance: maintenanceNow(),
    };
  },

  /** v171 — platform announcements for the Crashes page panel */
  announcementsAll: () => {
    requireSuperAdmin();
    const orgs = loadSuperOrgs();
    const now = Date.now();
    return {
      orgs: orgs.map((o) => ({ id: o.id, name: o.name })),
      rows: loadAnnouncements()
        .map((a) => ({
          ...a,
          org_name: a.org_id ? orgs.find((o) => o.id === a.org_id)?.name || null : null,
          status: a.scheduled_at && Date.parse(a.scheduled_at) > now ? "scheduled" : "sent",
        }))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    };
  },

  /** v171 — post an announcement: audience (all / admins / one org) + when */
  announcementAdd: (body: { message?: string; audience?: string; org_id?: string; scheduled_at?: string | null }) => {
    requireSuperAdmin();
    const message = String(body.message || "").trim();
    if (message.length < 3) throw { status: 400, detail: "Write at least a few words" };
    if (message.length > 600) throw { status: 400, detail: "Keep it under 600 characters" };
    const audience: AnnouncementAudience = body.audience === "admins" || body.audience === "org" ? body.audience : "all";
    let org_id: string | undefined;
    let orgName = "";
    if (audience === "org") {
      org_id = String(body.org_id || "");
      const org = loadSuperOrgs().find((o) => o.id === org_id);
      if (!org) throw { status: 400, detail: "Pick a valid organization" };
      orgName = org.name;
    }
    let scheduled_at: string | null = null;
    if (body.scheduled_at) {
      const t = Date.parse(String(body.scheduled_at));
      if (Number.isNaN(t)) throw { status: 400, detail: "Invalid schedule time" };
      scheduled_at = new Date(t).toISOString();
    }
    const rec: PlatformAnnouncement = { id: `pann-${uid()}`, message, audience, org_id, scheduled_at, created_by: sessionUserName(), created_at: new Date().toISOString() };
    const list = loadAnnouncements();
    list.unshift(rec);
    saveAnnouncements(list);
    const snippet = `"${message.slice(0, 80)}${message.length > 80 ? "…" : ""}"`;
    pushAdminAudit(
      "platform_announcement_posted",
      "system",
      `Announcement for ${audience === "org" ? orgName : audience === "admins" ? "all org admins" : "all organizations"} ${scheduled_at ? `scheduled for ${scheduled_at}` : "posted"} — ${snippet}`,
    );
    return { ok: true };
  },

  /** v169 — the maintenance banner switch (org consoles show it while ON) */
  maintenanceSet: (body: { on?: boolean; message?: string }) => {
    requireSuperAdmin();
    const on = !!body.on;
    const message = String(body.message || "").trim() || MAINTENANCE_DEFAULT_MSG;
    window.localStorage.setItem(MAINTENANCE_LS_KEY, JSON.stringify({ on, message, at: new Date().toISOString() }));
    pushAdminAudit(on ? "maintenance_enabled" : "maintenance_disabled", "system", on ? `Maintenance banner ON — "${message.slice(0, 80)}"` : "Maintenance banner OFF");
    return { on, message };
  },
});

// admin side — every org console polls this for the maintenance banner
Object.assign(adminApi, {
  platformStatus: () => maintenanceNow(),
});

/** v171 — the current maintenance banner state (super pages read it too);
 *  the org-side shape { maintenance, message } is kept intact — v169's
 *  console banner depends on it. */
function maintenanceNow(): { maintenance: boolean; message: string } {
  try {
    const raw = window.localStorage.getItem(MAINTENANCE_LS_KEY);
    if (raw) {
      const m = JSON.parse(raw);
      return { maintenance: !!m.on, message: m.message || MAINTENANCE_DEFAULT_MSG };
    }
  } catch { /* corrupt state — treat as off */ }
  return { maintenance: false, message: "" };
}

// ==================== v171 — PLATFORM ANNOUNCEMENTS (audience + schedule) ====================
// "crashes ke bagal me announcements — kisko dikhana aur kitne bje": the owner
// posts platform announcements RIGHT beside the crash ledger. Every one
// carries an AUDIENCE (all orgs / admins only / one specific org) and either
// goes out immediately or at a SCHEDULED time — org consoles only show it
// once its time has come. Append-only, like every platform trail.

type AnnouncementAudience = "all" | "admins" | "org";

interface PlatformAnnouncement {
  id: string;
  message: string;
  audience: AnnouncementAudience;
  org_id?: string; // audience === "org"
  scheduled_at: string | null; // null = posted immediately
  created_by: string;
  created_at: string;
}

const SUPER_ANNOUNCEMENTS_LS = "ats_super_announcements";
const ANNOUNCEMENT_SEED: PlatformAnnouncement[] = [
  { id: "pann-seed-1", message: "Platform update live — the Crashes page now carries announcements too. Nothing changes for your teams.", audience: "all", scheduled_at: null, created_by: "Super Admin", created_at: agoHrs(24 * 3) },
  { id: "pann-seed-2", message: "For admins: trial-ending organizations will be contacted this week about Growth pricing.", audience: "admins", scheduled_at: null, created_by: "Super Admin", created_at: agoHrs(24 * 1) },
];

function loadAnnouncements(): PlatformAnnouncement[] {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(SUPER_ANNOUNCEMENTS_LS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
      window.localStorage.setItem(SUPER_ANNOUNCEMENTS_LS, JSON.stringify(ANNOUNCEMENT_SEED));
      return JSON.parse(JSON.stringify(ANNOUNCEMENT_SEED));
    }
  } catch { /* corrupt state — fall through to the seed */ }
  return JSON.parse(JSON.stringify(ANNOUNCEMENT_SEED));
}

function saveAnnouncements(list: PlatformAnnouncement[]) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(SUPER_ANNOUNCEMENTS_LS, JSON.stringify(list));
  } catch { /* storage full — keep memory-only */ }
}
