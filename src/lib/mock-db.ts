/**
 * SANDBOX/PREVIEW MOCK ADAPTER — DEVELOPMENT ONLY
 *
 * v180 — PREVIEW STORE (rebuilt). The old preview build shipped an empty stub
 * (`mockApi = {}`), which made EVERY login and every page 500/404 in preview
 * mode ("Mock route not found", "freelancer login nhi hira h"). This store
 * restores a working mock layer for the preview without touching any of the
 * original ATS views, the production FastAPI contract, or the freelancer
 * market feature:
 *
 *   • Production: set NEXT_PUBLIC_API_BASE_URL — this mock is bypassed
 *     completely (IS_MOCK = false, requests go to FastAPI → PostgreSQL → R2).
 *   • Preview / sandbox (API_BASE empty): the pages read from this store.
 *   • The ARYM Bench / Freelancer Market endpoints (/network/*, /jobs/{id}/
 *     market*, /market/freelancers/*) live in ./mock-bench and are dispatched
 *     by api-client — this file only registers the job universe they share.
 *
 * DO NOT add business logic here beyond fixture shaping — the contracts
 * mirror FastAPI exactly.
 */

import { JOB_FIXTURES } from "./jobs-fixture";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "";
export const IS_MOCK = API_BASE === "";

// ==================== shared types (imported by the UI) ====================

export interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  organization_id: string;
  organization_name: string;
  is_active: boolean;
  permissions?: Record<string, boolean>;
  is_secondary_admin?: boolean;
  last_password_changed_at?: string;
}

export interface CommsTemplates {
  email_template: string;
  offer_email_template: string;
  termination_email_template: string;
  message_template: string;
  facebook_template: string;
  followup_template: string;
  interview_template: string;
  stage_days: Record<string, number>;
  custom_templates: { key: string; label: string; body: string }[];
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
  lead_fee: number;
  ats_cost: number;
  ats_basis: "one_time" | "per_week";
  orientation_hours_default: number;
  orientation_pay_mode: "w2" | "custom";
  orientation_pay_rate: number | null;
  orientation_client_rates: Record<string, number>;
  overtime_rule: "weekly_40" | "ca_daily_8";
  state_min_wages: Record<string, number>;
  minimum_w2: number;
  default_ot_multiplier: number;
  default_ot_hours: number;
  minimum_wage_override: number | null;
  take_home_tax_pct: number;
  types: { contract: DealTypeConfig; permanent: DealTypeConfig; per_diem: DealTypeConfig };
  client_msp: Record<string, { contract: number; permanent: number; per_diem: number }>;
  company_cost_items: { id: string; label: string; amount: number; frequency: string }[];
}

export interface DealSheetRecord {
  id: string;
  org_id: string;
  status: "draft" | "pending_approval" | "approved" | "rejected";
  deal_type: "contract" | "permanent" | "per_diem";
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
  msp_fee_pct: number;
  msp_source: string;
  inputs: Record<string, unknown>;
  costs: { id: string; label: string; amount: number; frequency: string }[];
  results: Record<string, unknown>;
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
  changes: { id: string; user_name: string; user_role: string; summary: string; created_at: string }[];
}

export interface AiInsight {
  id: string;
  stage: string;
  priority: number;
  title: string;
  why: string;
  candidate_id: string | null;
  candidate_name: string | null;
  task_title: string | null;
  task_key: string | null;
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

/** The AI panel's fallback — the preview store carries no signal engine, so
 *  the panel simply renders an empty recommendations list. */
export function buildInsightsFromLogs(_logs: DailyLog[], opportunities: AiInsight[] = []): AiInsight[] {
  return [...opportunities];
}

// ==================== GSA + weekly-gross math (parity with the backend) ====================

const GSA_BY_STATE: Record<string, { lodging: number; meals: number }> = {
  CA: { lodging: 160, meals: 87 }, TX: { lodging: 116, meals: 79 }, WA: { lodging: 130, meals: 80 },
  NY: { lodging: 155, meals: 84 }, IL: { lodging: 140, meals: 80 }, FL: { lodging: 130, meals: 76 },
  CO: { lodging: 110, meals: 68 }, GA: { lodging: 120, meals: 74 }, MA: { lodging: 165, meals: 84 },
};
const TARGET_GM_DEFAULT = 20;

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

/** v101 — the weekly gross a freshly imported job shows (same math as create). */
export function importedWeeklyGrossOf(
  state: string | null | undefined,
  billRate: number | null | undefined,
  hours: number | null | undefined,
): number {
  const gsa = GSA_BY_STATE[(state || "").toUpperCase()] || { lodging: 110, meals: 76 };
  return calcRecommendedGross(billRate, hours, gsa.lodging, gsa.meals);
}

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
    errors: [] as string[],
    warnings: [] as string[],
    take_home: takeHome,
  };
}

// ==================== org settings defaults (same shapes as before) ====================

const COMMS_TEMPLATES_DEFAULT: CommsTemplates = {
  email_template: "", offer_email_template: "", termination_email_template: "",
  message_template: "", facebook_template: "", followup_template: "", interview_template: "",
  stage_days: {}, custom_templates: [],
};
function loadCommsTemplates(): CommsTemplates {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("ats_comms_templates");
      if (saved) return { ...COMMS_TEMPLATES_DEFAULT, ...JSON.parse(saved), stage_days: { ...(JSON.parse(saved).stage_days || {}) } };
    } catch { /* corrupt save — defaults */ }
  }
  return { ...COMMS_TEMPLATES_DEFAULT, stage_days: {}, custom_templates: [] };
}
function saveCommsTemplates(next: Partial<CommsTemplates>): CommsTemplates {
  const merged = { ...loadCommsTemplates(), ...next, stage_days: { ...loadCommsTemplates().stage_days, ...(next.stage_days || {}) } };
  if (typeof window !== "undefined") window.localStorage.setItem("ats_comms_templates", JSON.stringify(merged));
  return merged;
}

const DEAL_SHEET_SETTINGS_DEFAULT: OrgDealSheetSettings = {
  target_gm_pct: 20, msp_fee_pct: 1, overhead_weekly: 0, payroll_load_pct: 18, workers_comp_pct: 5,
  benefits_weekly: 0, background_check_cost: 0, credentialing_cost: 0, drug_screen_cost: 0,
  lead_fee: 0, ats_cost: 0, ats_basis: "one_time", orientation_hours_default: 0,
  orientation_pay_mode: "w2", orientation_pay_rate: null, orientation_client_rates: {},
  overtime_rule: "weekly_40", state_min_wages: {}, minimum_w2: 0, default_ot_multiplier: 1.5,
  default_ot_hours: 0, minimum_wage_override: null, take_home_tax_pct: 22,
  types: {
    contract: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 26, training_hours: 16, housing_day: 110, meals_day: 68, min_gm_pct: 15 },
    permanent: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 52, training_hours: 0, housing_day: 0, meals_day: 0, min_gm_pct: 20 },
    per_diem: { msp_pct: 1, ot_multiplier: 1.5, guaranteed_hours: 40, weeks: 13, training_hours: 0, housing_day: 110, meals_day: 68, min_gm_pct: 15 },
  },
  client_msp: {},
  company_cost_items: [],
};
function loadDealSheetSettings(): OrgDealSheetSettings {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem("ats_deal_sheet_settings");
      if (saved) return { ...DEAL_SHEET_SETTINGS_DEFAULT, ...JSON.parse(saved) };
    } catch { /* corrupt save — defaults */ }
  }
  return { ...DEAL_SHEET_SETTINGS_DEFAULT };
}
function updateDealSheetSettings(next: Partial<OrgDealSheetSettings>): OrgDealSheetSettings {
  const merged = { ...loadDealSheetSettings(), ...next };
  if (typeof window !== "undefined") window.localStorage.setItem("ats_deal_sheet_settings", JSON.stringify(merged));
  return merged;
}

// ==================== users + permissions ====================

const ORG_ID = "org-001";
const RECRUITER_ID = "user-recruiter";
const MANAGER_ID = "user-manager";

const ROLE_PERMS: Record<string, Record<string, boolean>> = {
  recruiter: {
    view_funnel: true, view_submissions_tab: false, add_to_funnel: true, create_submission: true,
    move_stage: true, withdraw_submission: true, request_extension: true, add_candidate: true,
    edit_candidate: true, create_job: false, edit_job: false, view_jobs: true, view_team: false,
    manage_users: false, view_pipeline: false, view_clients: false, view_team_directory: false,
    view_reports: false, view_deal_sheets: false, view_billing: false, settings_access: false,
    admin_console: false,
  },
  manager: {
    view_funnel: true, view_submissions_tab: true, add_to_funnel: true, create_submission: true,
    move_stage: true, withdraw_submission: true, request_extension: true, add_candidate: true,
    edit_candidate: true, create_job: true, edit_job: true, view_jobs: true, view_team: true,
    manage_users: false, view_pipeline: false, view_clients: false, view_team_directory: false,
    view_reports: false, view_deal_sheets: false, view_billing: false, settings_access: false,
    admin_console: false,
  },
  admin: {
    view_funnel: true, view_submissions_tab: true, add_to_funnel: true, create_submission: true,
    move_stage: true, withdraw_submission: true, request_extension: true, add_candidate: true,
    edit_candidate: true, create_job: true, edit_job: true, view_jobs: true, view_team: true,
    manage_users: true, view_pipeline: true, view_clients: true, view_team_directory: true,
    view_reports: true, view_deal_sheets: true, view_billing: true, settings_access: true,
    admin_console: true,
  },
  employee: {
    view_funnel: true, view_submissions_tab: true, add_to_funnel: true, create_submission: true,
    move_stage: true, withdraw_submission: true, request_extension: true, add_candidate: true,
    edit_candidate: true, create_job: true, edit_job: true, view_jobs: true, view_team: true,
    manage_users: true, view_pipeline: false, view_clients: false, view_team_directory: false,
    view_reports: true, view_deal_sheets: true, view_billing: false, settings_access: false,
    admin_console: false,
  },
};

const DEMO_PASSWORDS: Record<string, string> = {
  "recruiter@example.com": "Recruiter@123",
  "manager@example.com": "Manager@123",
  "admin@example.com": "Admin@12345",
  "superadmin@example.com": "Super@12345",
  "employee@example.com": "Employee@123",
  "secondary@example.com": "Secondary@123",
  // ARYM Bench — the restricted freelance-recruiter portal login
  "freelancer@example.com": "Freelancer@123",
};

const mockUsers: Record<string, AuthUser> = {
  "admin@example.com": {
    id: "user-admin", email: "admin@example.com", first_name: "Admin", last_name: "User",
    role: "admin", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
  },
  "recruiter@example.com": {
    id: RECRUITER_ID, email: "recruiter@example.com", first_name: "Riya", last_name: "Recruiter",
    role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
  },
  "superadmin@example.com": {
    id: "user-superadmin", email: "superadmin@example.com", first_name: "Super", last_name: "Admin",
    role: "superadmin", organization_id: "platform", organization_name: "ATS Platform HQ", is_active: true,
  },
  "manager@example.com": {
    id: MANAGER_ID, email: "manager@example.com", first_name: "Vikram", last_name: "Singh",
    role: "manager", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
  },
  "employee@example.com": {
    id: "user-employee", email: "employee@example.com", first_name: "Kiran", last_name: "Patil",
    role: "employee", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
  },
  "secondary@example.com": {
    id: "user-secondary", email: "secondary@example.com", first_name: "Anita", last_name: "Desai",
    role: "recruiter", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
  },
  // ARYM Bench — the freelancer portal account (role "freelancer" routes the
  // shell to the restricted three-tab portal)
  "freelancer@example.com": {
    id: "user-freelancer", email: "freelancer@example.com", first_name: "Farah", last_name: "Freelance",
    role: "freelancer", organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
  },
};

const SECONDARY_ADMIN_IDS = new Set<string>(["user-secondary"]);

function effectivePerms(u: AuthUser): Record<string, boolean> {
  if (u.role === "superadmin" || u.role === "freelancer") return {};
  const key = SECONDARY_ADMIN_IDS.has(u.id) ? "admin" : u.role;
  return { ...(ROLE_PERMS[key] || {}) };
}

let _currentUserId: string | null = null;

function mockToken(userId: string, type: "access" | "refresh"): string {
  const exp = Date.now() + (type === "access" ? 1800000 : 604800000);
  try {
    return btoa(JSON.stringify({ sub: userId, type, exp }));
  } catch {
    return `mock.${userId}.${type}.${exp}`;
  }
}
function decodeMockToken(token: string): any {
  try { return JSON.parse(atob(token)); } catch { return null; }
}
function findUser(id: string | null | undefined): AuthUser | null {
  if (!id) return null;
  return Object.values(mockUsers).find((u) => u.id === id) || null;
}

// ==================== jobs store (the market's job universe) ====================

interface MockJob extends Record<string, any> {
  id: string;
  internal_job_id: number | null;
  title: string;
  client: string | null;
  client_id: string | null;
  facility: string | null;
  profession: string | null;
  specialty: string | null;
  description: string | null;
  location: string | null;
  state: string | null;
  zipcode: string | null;
  employment_type: string;
  shift: string | null;
  shift_time: string | null;
  start_date: string | null;
  end_date: string | null;
  duration_weeks: number | null;
  duration: string | null;
  gsa_lodging_daily: number;
  gsa_meals_daily: number;
  guaranteed_hours: number | null;
  weekly_pay: number | null;
  bill_rate: number | null;
  openings: number;
  required_experience_years: number | null;
  status: string;
  is_hot: boolean;
  posted_at: string | null;
  skills: string[];
  organization_id: string;
  assigned_to: string[];
  assigned_names: string[] | null;
  created_at: string;
  updated_at: string;
}

const NOW_MS = Date.now();
const DAY_MS = 86400000;

const mockJobs: MockJob[] = JOB_FIXTURES.map((j: any, i: number) => {
  const gsa = GSA_BY_STATE[(j.state || "").toUpperCase()] || { lodging: 110, meals: 76 };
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
    zipcode: j.zipcode || null,
    employment_type: j.employment_type || "travel",
    shift: j.shift || null,
    shift_time: j.shift_time || null,
    start_date: j.start_date || null,
    end_date,
    duration_weeks: j.duration_weeks ?? null,
    duration: j.duration || null,
    gsa_lodging_daily: gsa.lodging,
    gsa_meals_daily: gsa.meals,
    guaranteed_hours: j.guaranteed_hours ?? null,
    weekly_pay: j.weekly_pay ?? calcRecommendedGross(j.bill_rate, j.guaranteed_hours, gsa.lodging, gsa.meals),
    bill_rate: j.bill_rate ?? null,
    openings: j.openings || 1,
    required_experience_years: j.required_experience_years ?? null,
    status: j.status || "open",
    is_hot: i % 8 === 3,
    posted_at: j.posted_at || null,
    skills: j.skills || [],
    organization_id: ORG_ID,
    assigned_to: [],
    assigned_names: null,
    created_at: new Date(NOW_MS - i * 3600000).toISOString(),
    updated_at: new Date(NOW_MS - i * 3600000).toISOString(),
  } as MockJob;
});

// seed a couple of assignments so the assigned-first ordering is visible
(mockJobs.find((j) => j.id === "job-2") || mockJobs[1] || mockJobs[0]).assigned_to = [RECRUITER_ID];

const VMS_CLIENTS = ["Aya", "HWL", "Medefis", "OSM", "Medical Solutions"];
function allClientNames(): string[] {
  const set = new Set<string>(VMS_CLIENTS);
  mockJobs.forEach((j) => { const c = (j.client || "").trim(); if (c) set.add(c); });
  return [...set].sort((a, b) => a.localeCompare(b));
}

function decorateJob(j: MockJob) {
  return {
    ...j,
    submission_count: mockSubmissions.filter((s: any) => s.job_id === j.id && s.status === "active").length,
    assigned_to: j.assigned_to || [],
    assigned_names: (j.assigned_to || []).length ? (j.assigned_to as string[]).map((id) => userNameOf(id)) : (j.assigned_names || []),
  };
}

/** Register the job universe for the bench/market layer (./mock-bench) — the
 *  freelancer feed and the market-share dialog read the SAME jobs. */
if (typeof globalThis !== "undefined") {
  (globalThis as any).__arym_bench_jobs = () =>
    mockJobs.map((j) => ({
      id: j.id,
      internal_job_id: j.internal_job_id,
      title: j.title,
      description: j.description,
      profession: j.profession,
      specialty: j.specialty,
      status: j.status,
      openings: j.openings,
      facility: j.facility,
      location: [j.location, j.zipcode].filter(Boolean).join(" ").trim() || j.location || null,
      city: j.location ? String(j.location).split(",")[0].trim() : null,
      state: j.state,
      employment_type: "Travel",
      shift: j.shift_time || j.shift,
      start_date: j.start_date,
      end_date: j.end_date,
      duration: j.duration || (j.duration_weeks ? `${j.duration_weeks} weeks` : null),
      guaranteed_hours: j.guaranteed_hours,
      weekly_pay: j.weekly_pay ? `$${Number(j.weekly_pay).toLocaleString("en-US")}` : null,
      posted_at: j.posted_at || j.created_at,
      client_notes: j.description || null,
    }));
  // v180 — the market-share dialog publishes terms onto the LIVE store job
  // (the manager console's jobs rows read network_visible / network_commission
  // straight off /jobs). mock-bench calls this after a successful share.
  (globalThis as any).__arym_bench_patch_job = (jobId: string, patch: Record<string, unknown>) => {
    const j = mockJobs.find((x) => x.id === jobId);
    if (!j) return false;
    Object.assign(j as any, patch);
    (j as any).updated_at = new Date().toISOString();
    return true;
  };
}

function userNameOf(userId: string): string {
  const u = findUser(userId);
  return u ? `${u.first_name} ${u.last_name}` : "Team";
}

// ==================== candidates + submissions seeds ====================

const candidateNames = [
  { fn: "Aisha", ln: "Khan", prof: "RN", sp: "ICU", yrs: 6, loc: "Los Angeles", state: "CA", src: "LinkedIn", av: "Morning", lf: "Travel" },
  { fn: "Rohit", ln: "Sharma", prof: "RN", sp: "ER", yrs: 4, loc: "Austin", state: "TX", src: "Referral", av: "Evening", lf: "Travel" },
  { fn: "Priya", ln: "Nair", prof: "Allied", sp: "Surgical Tech", yrs: 8, loc: "Seattle", state: "WA", src: "Job Board", av: "Morning", lf: "Permanent" },
  { fn: "Mohit", ln: "Verma", prof: "Allied", sp: "X-Ray Tech", yrs: 5, loc: "New York", state: "NY", src: "Indeed", av: "Afternoon", lf: "Travel" },
  { fn: "Sneha", ln: "Patel", prof: "Allied", sp: "Physical Therapist", yrs: 3, loc: "Miami", state: "FL", src: "LinkedIn", av: "Morning", lf: "Per Diem" },
  { fn: "Arjun", ln: "Reddy", prof: "RN", sp: "ICU", yrs: 10, loc: "Chicago", state: "IL", src: "TNS", av: "Evening", lf: "Travel" },
  { fn: "Karan", ln: "Mehta", prof: "Allied", sp: "Occupational Therapist", yrs: 2, loc: "Denver", state: "CO", src: "CareerBuilder", av: "Afternoon", lf: "Permanent" },
  { fn: "Maria", ln: "Garcia", prof: "LPN/LVN", sp: "MedSurg", yrs: 5, loc: "Houston", state: "TX", src: "Referral", av: "Morning", lf: "Travel" },
  { fn: "David", ln: "Wilson", prof: "RN", sp: "OR", yrs: 9, loc: "Atlanta", state: "GA", src: "Indeed", av: "Afternoon", lf: "Travel" },
  { fn: "Anjali", ln: "Desai", prof: "Non-IT", sp: "Medical Coder", yrs: 4, loc: "Boston", state: "MA", src: "Direct", av: "Morning", lf: "Permanent" },
];

const FUNNEL_IDS = ["cand-1", "cand-2", "cand-3", "cand-5"];

let mockCandidates: any[] = candidateNames.map((c, i) => {
  const cid = `cand-${i + 1}`;
  const created = new Date(NOW_MS - (30 - i * 2) * DAY_MS).toISOString();
  return {
    id: cid,
    first_name: c.fn, last_name: c.ln,
    email: `${c.fn.toLowerCase()}.${c.ln.toLowerCase()}@example.com`,
    phone: `+1-555-000-${String(1000 + i).slice(-4)}`,
    profession: c.prof, specialty: c.sp,
    looking_for: c.lf, secondary_specialty: null,
    years_experience: c.yrs, location: c.loc, address: null,
    state: c.state, zipcode: null, country: "US", city: null,
    employment_status: null, certificates: [], referral_name: null,
    available_in: "2 weeks", availability: c.av, preferred_communication: "Call",
    requested_time_off: null, status: FUNNEL_IDS.includes(cid) ? "assigned" : "available",
    source: c.src, job_types: "permanent,travel", notes: null,
    skills: [c.sp, "BLS", "ACLS"],
    has_resume: i < 3, has_ssn: false, ssn_last_four: null, ssn_full: false, ssn_full_value: null,
    has_dl: false, dl_expiry: null, has_covid: false, has_certificate: false, cert_expiry: null,
    has_license: false, license_expiry: null, has_references: false, has_skill_checklist: false,
    ai_highlights: null, highlights_data: null, experience_data: null, references_data: null,
    education_data: null,
    assigned_recruiter_id: FUNNEL_IDS.includes(cid) ? RECRUITER_ID : null,
    funnel_added_at: FUNNEL_IDS.includes(cid) ? created : null,
    last_contacted_at: FUNNEL_IDS.includes(cid) ? created : null,
    last_contact_method: FUNNEL_IDS.includes(cid) ? "call" : null,
    last_responded_at: FUNNEL_IDS.includes(cid) ? created : null,
    profile_completion: FUNNEL_IDS.includes(cid) ? 55 + i * 8 : 40,
    profile_updated_at: FUNNEL_IDS.includes(cid) ? created : null,
    visibility: "everyone",
    created_by: "Riya Recruiter",
    organization_id: ORG_ID,
    created_at: created, updated_at: created,
    contact_logs: [], files: [], submissions: [],
  };
});

const STAGE_LABELS: Record<string, string> = {
  NEW: "Internally Submitted", REVIEW: "Internally Submitted", APPROVED: "Externally Submitted",
  FEEDBACK: "Client Feedback", INTERVIEW: "Interview", OFFER: "Offer", PLACED: "Placed", REJECTED: "Rejected",
};
const STAGE_CATEGORY: Record<string, string> = {
  NEW: "internally_submitted", REVIEW: "internally_submitted", APPROVED: "externally_submitted",
  FEEDBACK: "client_feedback", INTERVIEW: "interview", OFFER: "offer", REJECTED: "rejected",
};

function buildDealSnapshot(j: MockJob, w2Override?: number) {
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
  return {
    bill_rate: br, guaranteed_hours: hours,
    w2_hourly: w2, ot_rate: otRate, ot_hours: 0,
    lodging_day: lodgingMax, meals_day: mealsMax,
    on_call_rate: 0, additional_bonus: 0, bonus_note: null,
    orientation_hours: 0, orientation_pay_rate: null, orientation_pay_mode: "w2",
    weekly_w2: r.weekly_w2, weekly_travel: r.weekly_travel,
    weekly_gross_pay: r.weekly_gross_pay, gross_profit: r.gross_profit,
    actual_gm: r.actual_gm, target_gm: r.target_gm, take_home: r.take_home,
  };
}

function mkSeedSubmission(id: string, candIdx: number, jobIdx: number, stage: string, daysAgo: number, extra: Partial<any> = {}) {
  const c = mockCandidates[candIdx];
  const j = mockJobs[jobIdx];
  const created = new Date(NOW_MS - daysAgo * DAY_MS).toISOString();
  return {
    id, candidate_id: c.id, job_id: j.id, stage, status: "active", notes: null,
    internal_job_id: j.internal_job_id ?? null,
    activity_notes: [
      { id: `${id}-n0`, note: "Submitted candidate to job — profile shared for submittal review.", user_name: "Riya Recruiter", user_role: "recruiter", created_at: created },
    ],
    deal_sheet: buildDealSnapshot(j),
    deal_sheet_saved_by: "Riya Recruiter",
    deal_sheet_saved_at: created,
    deal_sheet_changes: [],
    last_activity_at: created, created_at: created, updated_at: created,
    candidate_name: `${c.first_name} ${c.last_name}`,
    candidate_specialty: c.specialty, candidate_location: c.location,
    job_title: j.title, client: j.client || j.facility || null, job_location: j.location,
    facility: j.facility || null, profession: j.profession || null, specialty: j.specialty || null,
    start_date: j.start_date || null, end_date: j.end_date || null,
    ...extra,
  };
}

const mockSubmissions: any[] = [
  mkSeedSubmission("sub-1", 0, 8, "PLACED", 30, {
    start_date: new Date(NOW_MS - 21 * DAY_MS).toISOString().split("T")[0],
    end_date: new Date(NOW_MS + 70 * DAY_MS).toISOString().split("T")[0],
    placement_stage: "first_day",
  }),
  mkSeedSubmission("sub-2", 1, 19, "PLACED", 12, {
    start_date: new Date(NOW_MS + 5 * DAY_MS).toISOString().split("T")[0],
    onboarding_stage: "not_responding", compliance_pct: 60, fdi_status: "waiting",
  }),
  mkSeedSubmission("sub-3", 2, 2, "PLACED", 10, {
    start_date: new Date(NOW_MS + 9 * DAY_MS).toISOString().split("T")[0],
    onboarding_stage: "license_verification", compliance_pct: 55, fdi_status: "waiting",
  }),
  mkSeedSubmission("sub-4", 4, 0, "OFFER", 5),
];

// ==================== THE MOCK API ====================

/** Every store section is PROTECTED: a UI call to an endpoint this lean store
 *  does not model answers with a safe empty success instead of a 500
 *  TypeError. Modeled endpoints keep their real implementations. */
function guarded<T extends Record<string, any>>(obj: T): T {
  return new Proxy(obj, {
    get(target, prop) {
      if (prop in target) return target[prop as keyof T];
      return () => ({ success: true, ok: true, items: [], total: 0 });
    },
  });
}

export const mockApi: Record<string, any> = {
  auth: guarded({
    login: (email: string, password: string) => {
      const user = mockUsers[String(email || "").toLowerCase()];
      if (!user) throw { status: 401, detail: "Invalid email or password" };
      if (user.is_active === false) throw { status: 401, detail: "This account is deactivated — contact your admin" };
      const expected = DEMO_PASSWORDS[user.email];
      if (expected && password !== expected) throw { status: 401, detail: "Incorrect password" };
      _currentUserId = user.id;
      return {
        access_token: mockToken(user.id, "access"),
        refresh_token: mockToken(user.id, "refresh"),
        token_type: "bearer",
        expires_in: 1800,
        user: { ...user, is_secondary_admin: SECONDARY_ADMIN_IDS.has(user.id), permissions: effectivePerms(user) },
      };
    },
    me: (): AuthUser => {
      const user = findUser(_currentUserId);
      if (!user) throw { status: 401, detail: "Could not validate credentials" };
      return { ...user, is_secondary_admin: SECONDARY_ADMIN_IDS.has(user.id), permissions: effectivePerms(user) };
    },
    refresh: (refreshToken: string) => {
      const decoded = decodeMockToken(refreshToken);
      if (!decoded || decoded.type !== "refresh") throw { status: 401, detail: "Invalid refresh token" };
      const user = findUser(decoded.sub);
      if (!user) throw { status: 401, detail: "Invalid refresh token" };
      _currentUserId = user.id;
      return {
        access_token: mockToken(user.id, "access"),
        refresh_token: mockToken(user.id, "refresh"),
        token_type: "bearer",
        expires_in: 1800,
        user: { ...user, is_secondary_admin: SECONDARY_ADMIN_IDS.has(user.id), permissions: effectivePerms(user) },
      };
    },
  }),

  jobs: guarded({
    list: (params: any) => {
      const csv = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
      let items = [...mockJobs];
      if (params.q) {
        const q = String(params.q).toLowerCase();
        items = items.filter((j) =>
          j.title.toLowerCase().includes(q) ||
          (j.client || "").toLowerCase().includes(q) ||
          (j.facility || "").toLowerCase().includes(q) ||
          (j.client_id || "").toLowerCase().includes(q));
      }
      if (params.status) items = items.filter((j) => j.status === params.status);
      const profs = csv(params.profession);
      if (profs.length) items = items.filter((j) => profs.includes(j.profession || ""));
      const specs = csv(params.specialty).map((s) => s.toLowerCase());
      if (specs.length) items = items.filter((j) => specs.some((s) => (j.specialty || "").toLowerCase().includes(s)));
      const sts = csv(params.state).map((s) => s.toUpperCase());
      if (sts.length) items = items.filter((j) => sts.includes((j.state || "").toUpperCase()));
      // assigned jobs ride on top, then Open, then Hold, then Closed
      const viewer = _currentUserId;
      const rank = (j: MockJob) => {
        const assigned = j.assigned_to || [];
        if (viewer && assigned.includes(viewer)) return 0;
        if (j.status === "open") return 1;
        if (j.status === "on_hold") return 2;
        return 3;
      };
      items.sort((a, b) => rank(a) - rank(b));
      const page = Number(params.page) || 1;
      const pageSize = Number(params.page_size) || 20;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize).map(decorateJob),
        total: items.length, page, page_size: pageSize,
      };
    },
    get: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      return decorateJob(j);
    },
    create: (data: any) => {
      const gsa = GSA_BY_STATE[(data.state || "").toUpperCase()] || { lodging: 110, meals: 76 };
      const taken = new Set(mockJobs.map((j) => j.internal_job_id));
      let nextInternal = Math.max(1000, ...mockJobs.map((j) => j.internal_job_id || 1000)) + 1;
      while (taken.has(nextInternal)) nextInternal += 1;
      const now = new Date().toISOString();
      const job: MockJob = {
        id: `job-${Date.now().toString(36)}`,
        internal_job_id: Number(data.internal_job_id) > 0 && !taken.has(Number(data.internal_job_id)) ? Number(data.internal_job_id) : nextInternal,
        title: data.title || "Untitled",
        client: data.client || null, client_id: data.client_id || null,
        facility: data.facility || null, profession: data.profession || null, specialty: data.specialty || null,
        description: data.description || null, location: data.location || null, state: data.state || null,
        zipcode: data.zipcode || null, employment_type: data.employment_type || "permanent",
        shift: data.shift || null, shift_time: data.shift_time || null,
        start_date: data.start_date || null,
        end_date: data.end_date || (data.start_date && (data.duration_weeks || 0) > 0
          ? (() => { const s = new Date(data.start_date); s.setDate(s.getDate() + data.duration_weeks * 7); return s.toISOString().split("T")[0]; })()
          : null),
        duration_weeks: data.duration_weeks ?? null, duration: data.duration || null,
        gsa_lodging_daily: gsa.lodging, gsa_meals_daily: gsa.meals,
        guaranteed_hours: data.guaranteed_hours ?? null,
        weekly_pay: data.weekly_pay ?? calcRecommendedGross(data.bill_rate, data.guaranteed_hours, gsa.lodging, gsa.meals),
        bill_rate: data.bill_rate ?? null, openings: data.openings || 1,
        required_experience_years: data.required_experience_years ?? null,
        status: data.status || "open", is_hot: !!data.is_hot, posted_at: data.posted_at || null,
        skills: data.skills || [], organization_id: ORG_ID,
        assigned_to: [], assigned_names: null,
        created_at: now, updated_at: now,
      };
      mockJobs.unshift(job);
      return decorateJob(job);
    },
    update: (id: string, data: any) => {
      const idx = mockJobs.findIndex((j) => j.id === id);
      if (idx === -1) throw { status: 404, detail: "Job not found" };
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined) (mockJobs[idx] as any)[k] = v;
      }
      const j = mockJobs[idx];
      j.weekly_pay = calcRecommendedGross(j.bill_rate, j.guaranteed_hours, j.gsa_lodging_daily ?? 110, j.gsa_meals_daily ?? 76);
      j.updated_at = new Date().toISOString();
      return decorateJob(j);
    },
    metaClients: () => ({ clients: [...VMS_CLIENTS] }),
    metaSpecialties: () => ({
      specialties: Array.from(new Set(mockJobs.map((j) => j.specialty).filter(Boolean) as string[])).sort(),
    }),
    dealSheet: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      const hours = j.guaranteed_hours || 36;
      const br = j.bill_rate || 80;
      const lodgingMax = j.gsa_lodging_daily ?? 110;
      const mealsMax = j.gsa_meals_daily ?? 76;
      const weeklyBill = br * hours;
      const stipendWeekly = (lodgingMax + mealsMax) * 7;
      const recW2 = Math.max(8, Math.round(((weeklyBill * (1 - TARGET_GM_DEFAULT / 100) - stipendWeekly) / Math.max(hours, 1)) * 100) / 100);
      const recommended = computeDealResult(br, hours, recW2, Math.round(recW2 * 1.5 * 100) / 100, 0, lodgingMax, mealsMax);
      return {
        job_id: j.id, title: j.title, client: j.client, location: j.location, state: j.state || "CA",
        profession: j.profession, specialty: j.specialty, employment_type: j.employment_type,
        shift: j.shift, shift_time: j.shift_time, guaranteed_hours: hours, bill_rate: br,
        weekly_pay: recommended.weekly_gross_pay, min_wage: 8, minimum_w2: 0,
        orientation_hours_default: 0, initial_orientation_hours: 0, orientation_pay_mode: "w2",
        orientation_pay_rate: null, overtime_rule: "weekly_40",
        gsa_lodging_max: lodgingMax, gsa_meals_max: mealsMax, gsa_area: "GSA Standard CONUS",
        ot_multiplier: 1.5, target_gm: TARGET_GM_DEFAULT, recommended_w2: recW2,
        recommended_result: recommended, initial_w2: recW2, initial_ot_hours: 0,
        initial_ot_rate: Math.round(recW2 * 1.5 * 100) / 100, initial_lodging: lodgingMax, initial_meals: mealsMax,
      };
    },
    dealSheetCalculate: (id: string, input: any) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      return computeDealResult(
        j.bill_rate || 80, j.guaranteed_hours || 36,
        Number(input.w2_hourly) || 0, Number(input.ot_rate) || 0, Number(input.ot_hours) || 0,
        Number(input.lodging_day) || 0, Number(input.meals_day) || 0,
        Number(input.on_call) || 0, Number(input.call_back) || 0, Number(input.additional_bonus) || 0,
      );
    },
    notesSummary: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      const raw = (j.description || "").trim();
      const sentences = raw.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 3);
      return { summary: sentences.length > 1 ? sentences.slice(0, 3).join(" ") : raw || "No notes available.", mode: "smart" };
    },
    jobCopy: (id: string) => {
      const j = mockJobs.find((x) => x.id === id);
      if (!j) throw { status: 404, detail: "Job not found" };
      return {
        text: [
          "Job Details:",
          `Job type: ${j.employment_type === "travel" || j.employment_type === "contract" ? "Travel" : j.employment_type === "permanent" ? "Permanent" : "Per Diem"}`,
          `Job Title: ${j.title}`,
          `Facility: ${j.facility || j.client || "—"}`,
          `Location: ${j.location || "—"}`,
          `Shift: ${j.shift_time || j.shift || "—"}`,
          `Gross weekly Pay: ${j.weekly_pay ? `$${Number(j.weekly_pay).toLocaleString("en-US")}` : "—"}`,
          `Duration: ${j.duration || "—"}`,
          `Guranteed Hours: ${j.guaranteed_hours || "—"}hrs/week`,
        ].join("\n"),
      };
    },
    selfAssign: (jobId: string, remove: boolean) => {
      const j = mockJobs.find((x) => x.id === jobId);
      if (!j) throw { status: 404, detail: "Job not found" };
      const viewer = _currentUserId || "";
      const cur: string[] = j.assigned_to || [];
      if (remove) {
        j.assigned_to = cur.filter((x) => x !== viewer);
      } else {
        if (j.status !== "open") throw { status: 409, detail: "Only active (open) jobs can be picked up" };
        if (!cur.includes(viewer) && viewer) j.assigned_to = [...cur, viewer];
      }
      j.updated_at = new Date().toISOString();
      return decorateJob(j);
    },
  }),

  candidates: guarded({
    list: (params: any) => {
      let items = mockCandidates.filter(
        (c) => (c.status === "available" && !c.assigned_recruiter_id) || FUNNEL_IDS.includes(c.id),
      );
      if (params.q) {
        const q = String(params.q).toLowerCase();
        items = items.filter((c) =>
          `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.specialty || "").toLowerCase().includes(q));
      }
      items.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      const page = Number(params.page) || 1;
      const pageSize = Number(params.page_size) || 20;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize).map((c) => ({
          ...c,
          last_submission: mockSubmissions.find((s) => s.candidate_id === c.id)
            ? {
                submission_id: mockSubmissions.find((s) => s.candidate_id === c.id)!.id,
                job_id: mockSubmissions.find((s) => s.candidate_id === c.id)!.job_id,
                internal_job_id: mockSubmissions.find((s) => s.candidate_id === c.id)!.internal_job_id ?? null,
                job_title: mockSubmissions.find((s) => s.candidate_id === c.id)!.job_title,
                facility: mockSubmissions.find((s) => s.candidate_id === c.id)!.facility,
                stage: mockSubmissions.find((s) => s.candidate_id === c.id)!.stage,
                stage_label: STAGE_LABELS[mockSubmissions.find((s) => s.candidate_id === c.id)!.stage],
                created_at: mockSubmissions.find((s) => s.candidate_id === c.id)!.created_at,
              }
            : null,
        })),
        total: items.length, page, page_size: pageSize,
      };
    },
    funnelList: (params: any) => {
      let items = mockCandidates.filter((c) => c.status === "assigned" && c.assigned_recruiter_id === RECRUITER_ID);
      if (params.q) {
        const q = String(params.q).toLowerCase();
        items = items.filter((c) => `${c.first_name} ${c.last_name}`.toLowerCase().includes(q));
      }
      items.sort((a, b) => String(a.funnel_added_at || a.created_at).localeCompare(String(b.funnel_added_at || b.created_at)));
      const page = Number(params.page) || 1;
      const pageSize = Number(params.page_size) || 20;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize).map((c, i) => ({
          ...c,
          assigned_recruiter_name: userNameOf(c.assigned_recruiter_id),
          funnel_no: start + i + 1,
          last_submission: null,
          funnel_submitted: false, funnel_submitted_age: null, funnel_submitted_days_left: null,
          funnel_grace_days_left: null, funnel_inactive: false, funnel_inactive_end: null,
          funnel_inactive_job: null, funnel_inactive_reason: null, funnel_inactive_days_left: null,
          funnel_return_days_left: null, funnel_return_reason: null,
        })),
        total: items.length, page, page_size: pageSize,
        funnel_limit: 500, funnel_window_days: 10, funnel_submitted_days: 10,
      };
    },
    get: (id: string) => {
      const c = mockCandidates.find((x) => x.id === id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      c.in_pipeline = c.status === "assigned" || mockSubmissions.some((s) => s.candidate_id === id && s.status === "active");
      c.submissions = mockSubmissions.filter((s) => s.candidate_id === id);
      return c;
    },
    create: (data: any) => {
      const now = new Date().toISOString();
      const creator = userNameOf(_currentUserId);
      const cand: any = {
        id: `cand-${Date.now().toString(36)}`,
        first_name: data.first_name, last_name: data.last_name,
        email: String(data.email || "").toLowerCase(),
        phone: data.phone || null, profession: data.profession || null, specialty: data.specialty || null,
        looking_for: data.looking_for || null, secondary_specialty: null,
        years_experience: data.years_experience ?? null, location: data.location || null,
        address: null, state: data.state || null, zipcode: data.zipcode || null,
        country: data.country || null, city: data.city || null,
        employment_status: null, certificates: data.certificates || [], referral_name: null,
        available_in: data.available_in || null, availability: data.availability || "morning",
        preferred_communication: data.preferred_communication || null, requested_time_off: null,
        status: _currentUserId === MANAGER_ID ? "available" : "assigned",
        source: data.source || null, job_types: data.job_types || null,
        notes: data.notes || null, skills: data.skills || [],
        has_resume: !!data.has_resume, has_ssn: false, ssn_last_four: null, ssn_full: false, ssn_full_value: null,
        has_dl: false, dl_expiry: null, has_covid: false, has_certificate: false, cert_expiry: null,
        has_license: false, license_expiry: null, has_references: false, has_skill_checklist: false,
        ai_highlights: null, highlights_data: null, experience_data: null, references_data: null,
        education_data: null,
        assigned_recruiter_id: _currentUserId === MANAGER_ID ? (data.assigned_recruiter_id || null) : _currentUserId,
        funnel_added_at: _currentUserId === MANAGER_ID ? null : now,
        last_contacted_at: now, last_contact_method: "created", last_responded_at: now,
        profile_completion: 50, profile_updated_at: now, visibility: data.visibility || "everyone",
        created_by: creator, organization_id: ORG_ID, created_at: now, updated_at: now,
        contact_logs: [], files: [], submissions: [],
      };
      mockCandidates.unshift(cand);
      return cand;
    },
    update: (id: string, data: any) => {
      const idx = mockCandidates.findIndex((c) => c.id === id);
      if (idx === -1) throw { status: 404, detail: "Candidate not found" };
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined) (mockCandidates[idx] as any)[k] = v;
      }
      mockCandidates[idx].updated_at = new Date().toISOString();
      return mockCandidates[idx];
    },
    contactLog: (id: string, method: string, outcome: string | null, note: string | null) => {
      const c = mockCandidates.find((x) => x.id === id);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      const now = new Date().toISOString();
      const log = { id: `cl-${Date.now().toString(36)}`, method, outcome, note, user_name: userNameOf(_currentUserId), created_at: now, important: false };
      c.contact_logs.unshift(log);
      c.last_contacted_at = now;
      c.last_contact_method = method;
      if (outcome === "connected" || outcome === "replied") c.last_responded_at = now;
      if (outcome === "in_funnel" && c.status !== "assigned") {
        c.status = "assigned";
        c.assigned_recruiter_id = _currentUserId;
        if (!c.funnel_added_at) c.funnel_added_at = now;
      }
      if (outcome === "remove_from_funnel") {
        c.status = "available";
        c.assigned_recruiter_id = null;
        c.funnel_added_at = null;
      }
      return { ...log, funnel_full: false, cleaned_up: false, funnel_count: 0, funnel_limit: 500 };
    },
  }),

  submissions: guarded({
    list: (params: any) => {
      let items = [...mockSubmissions];
      if (params.candidate_id) items = items.filter((s) => s.candidate_id === params.candidate_id);
      if (params.job_id) items = items.filter((s) => s.job_id === params.job_id);
      return { items, total: items.length, page: 1, page_size: 50 };
    },
    create: (candidateId: string, jobId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      const j = mockJobs.find((x) => x.id === jobId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      if (!j) throw { status: 404, detail: "Job not found" };
      if (mockSubmissions.find((s) => s.candidate_id === candidateId && s.job_id === jobId && s.status === "active")) {
        throw { status: 409, detail: "Already submitted" };
      }
      const now = new Date().toISOString();
      const sub: any = {
        id: `sub-${Date.now().toString(36)}`, candidate_id: candidateId, job_id: jobId,
        stage: "NEW", status: "active", notes: null,
        internal_job_id: j.internal_job_id ?? null,
        activity_notes: [
          { id: `n-${Date.now().toString(36)}`, note: "Submitted candidate to job — profile shared for submittal review.", user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now },
        ],
        deal_sheet: buildDealSnapshot(j),
        deal_sheet_saved_by: userNameOf(_currentUserId),
        deal_sheet_saved_at: now,
        deal_sheet_changes: [],
        last_activity_at: now, created_at: now, updated_at: now,
        candidate_name: `${c.first_name} ${c.last_name}`,
        candidate_specialty: c.specialty, candidate_location: c.location,
        job_title: j.title, client: j.client || j.facility || null, job_location: j.location,
        facility: j.facility || null, profession: j.profession || null, specialty: j.specialty || null,
        start_date: j.start_date || null, end_date: j.end_date || null,
      };
      mockSubmissions.unshift(sub);
      return sub;
    },
    submittedList: (params: any) => {
      const pool = mockSubmissions.filter((s) => s.status === "active" && s.stage !== "PLACED");
      const enriched = pool.map((s) => {
        const c = mockCandidates.find((x) => x.id === s.candidate_id);
        const j = mockJobs.find((x) => x.id === s.job_id);
        const age = Math.floor((Date.now() - new Date(s.created_at).getTime()) / DAY_MS);
        return {
          ...s,
          facility: j?.facility ?? null,
          job_zipcode: j?.zipcode || null,
          category: STAGE_CATEGORY[s.stage] || "internally_submitted",
          status: age < 1 ? "new" : "follow_up",
          client_responded: false,
          age_days: age,
          email: c?.email ?? null,
          phone: c?.phone ?? null,
          profession: c?.profession ?? null,
          state: c?.state ?? null,
          client_id: j?.client_id || null,
          source: c?.source ?? null,
          availability: c?.availability ?? null,
          assigned_recruiter_id: c?.assigned_recruiter_id ?? null,
          assigned_recruiter_name: c?.assigned_recruiter_id ? userNameOf(c.assigned_recruiter_id) : null,
          packet_url: null, change_requested: false, packet_file_name: null,
          in_funnel: !!(c?.status === "assigned"),
        };
      });
      const counts = {
        all: enriched.filter((x) => x.category !== "rejected").length,
        internally_submitted: enriched.filter((x) => x.category === "internally_submitted").length,
        externally_submitted: enriched.filter((x) => x.category === "externally_submitted").length,
        client_feedback: enriched.filter((x) => x.category === "client_feedback").length,
        interview: enriched.filter((x) => x.category === "interview").length,
        offer: enriched.filter((x) => x.category === "offer").length,
        rejected: enriched.filter((x) => x.category === "rejected").length,
      };
      let items = params.category && params.category !== "all"
        ? enriched.filter((x) => x.category === params.category)
        : enriched.filter((x) => x.category !== "rejected");
      if (params.q) {
        const q = String(params.q).toLowerCase();
        items = items.filter((x) =>
          x.candidate_name.toLowerCase().includes(q) ||
          (x.job_title || "").toLowerCase().includes(q));
      }
      const page = Number(params.page) || 1;
      const pageSize = Number(params.page_size) || 20;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize),
        total: items.length, page, page_size: pageSize,
        counts,
        filter_options: {
          professions: [...new Set(enriched.map((x) => x.profession).filter(Boolean))],
          specialties: [...new Set(enriched.map((x) => x.candidate_specialty).filter(Boolean))],
          states: [...new Set(enriched.map((x) => x.state).filter(Boolean))],
          clients: allClientNames(),
        },
      };
    },
    onboardingList: (params: any) => {
      const pool = mockSubmissions.filter(
        (s) => s.status === "active" && s.stage === "PLACED" && s.start_date && new Date(s.start_date).getTime() > Date.now(),
      );
      const enriched = pool.map((s) => {
        const c = mockCandidates.find((x) => x.id === s.candidate_id);
        const j = mockJobs.find((x) => x.id === s.job_id);
        return {
          ...s,
          onboarding_category: s.onboarding_stage || "started_onboarding",
          days_to_start: Math.ceil((new Date(s.start_date).getTime() - Date.now()) / DAY_MS),
          compliance_pct: s.compliance_pct ?? 0,
          due_date: null, fdi_status: s.fdi_status || "not_received",
          email: c?.email ?? null, phone: c?.phone ?? null,
          profession: c?.profession ?? null, state: c?.state ?? null,
          client_id: j?.client_id || null, source: c?.source ?? null, availability: c?.availability ?? null,
          assigned_recruiter_id: c?.assigned_recruiter_id ?? null,
          assigned_recruiter_name: c?.assigned_recruiter_id ? userNameOf(c.assigned_recruiter_id) : null,
          in_funnel: !!(c?.status === "assigned"),
        };
      });
      return {
        items: enriched, total: enriched.length, page: 1, page_size: 20,
        counts: { all: enriched.length, started_onboarding: enriched.length, bg_drug: 0, license_verification: 0, not_responding: 0, start_delayed: 0, ready_to_start: 0 },
        filter_options: { professions: [], specialties: [], states: [], clients: allClientNames() },
      };
    },
    placementList: (params: any) => {
      const pool = mockSubmissions.filter(
        (s) => s.status === "active" && s.stage === "PLACED" && (!s.start_date || new Date(s.start_date).getTime() <= Date.now()),
      );
      const enriched = pool.map((s) => {
        const c = mockCandidates.find((x) => x.id === s.candidate_id);
        const j = mockJobs.find((x) => x.id === s.job_id);
        const ds = s.deal_sheet;
        return {
          ...s,
          placement_category: s.placement_stage || "first_day",
          days_to_end: s.end_date ? Math.ceil((new Date(s.end_date).getTime() - Date.now()) / DAY_MS) : null,
          days_since_start: s.start_date ? Math.ceil((Date.now() - new Date(s.start_date).getTime()) / DAY_MS) : null,
          gm_hr: ds && ds.guaranteed_hours > 0 ? Math.round((ds.gross_profit / ds.guaranteed_hours) * 100) / 100 : null,
          extension_status: "none", extension_requested: false, funnel_inactive_days_left: null,
          email: c?.email ?? null, phone: c?.phone ?? null,
          profession: c?.profession ?? null, state: c?.state ?? null,
          client_id: j?.client_id || null, source: c?.source ?? null, availability: c?.availability ?? null,
          assigned_recruiter_id: c?.assigned_recruiter_id ?? null,
          assigned_recruiter_name: c?.assigned_recruiter_id ? userNameOf(c.assigned_recruiter_id) : null,
          in_funnel: !!(c?.status === "assigned"),
        };
      });
      const withGm = enriched.filter((x) => x.gm_hr != null);
      return {
        items: enriched, total: enriched.length, page: 1, page_size: 20,
        counts: { all: enriched.length, first_day: enriched.length, extension: 0, terminated: 0, end_soon: 0, completed: 0, rebook: 0 },
        total_gm_hr: withGm.length ? Math.round(withGm.reduce((n, x) => n + x.gm_hr, 0) * 100) / 100 : null,
        total_weekly_gm: withGm.length ? Math.round(withGm.reduce((n, x) => n + x.gm_hr * (x.deal_sheet?.guaranteed_hours || 0), 0)) : null,
        filter_options: { professions: [], specialties: [], states: [], clients: allClientNames() },
      };
    },
    updateStage: (id: string, stage: string) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Not found" };
      const old = sub.stage;
      sub.stage = stage;
      const now = new Date().toISOString();
      sub.activity_notes.push({
        id: `n-${Date.now().toString(36)}`,
        note: `Stage moved: ${STAGE_LABELS[old] || old} → ${STAGE_LABELS[stage] || stage}`,
        user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },
    // v180 — the manager's SPLIT agreement on a bench submission (network
    // console): "split 60% / 40% agency" — the split % lands on the row and
    // the timeline note keeps the audit trail.
    updateSplit: (id: string, splitPct: number) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Not found" };
      if (!Number.isFinite(splitPct) || splitPct < 0 || splitPct > 100) {
        throw { status: 400, detail: "Split must be between 0 and 100" };
      }
      const now = new Date().toISOString();
      (sub as any).split_pct = Math.round(splitPct * 10) / 10;
      sub.activity_notes.push({
        id: `n-${Date.now().toString(36)}`,
        note: `Split agreed — ${(sub as any).split_pct}% freelancer / ${Math.round((100 - (sub as any).split_pct) * 10) / 10}% agency.`,
        user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },
    addNote: (id: string, note: string, noteType?: string | null) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (!note || !note.trim()) throw { status: 400, detail: "Note is required" };
      const now = new Date().toISOString();
      sub.activity_notes.push({
        id: `n-${Date.now().toString(36)}`, note: note.trim(),
        user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now,
        note_type: noteType || null,
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },
    followUp: (id: string) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      const now = new Date().toISOString();
      sub.activity_notes.push({ id: `n-${Date.now().toString(36)}`, note: "Any update from the client?", user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now });
      sub.last_activity_at = now;
      return sub;
    },
    withdraw: (id: string, note?: string) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (!note || !note.trim()) throw { status: 400, detail: "Withdrawal note is required — tell us why you are pulling this back" };
      const now = new Date().toISOString();
      sub.status = "withdrawn";
      sub.activity_notes.push({ id: `n-${Date.now().toString(36)}`, note: `Withdrawal reason: ${note.trim()}`, user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },
    requestExtension: (id: string, note?: string) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      if (sub.stage !== "PLACED") throw { status: 400, detail: "Only placements can request an extension" };
      if (!note || !note.trim()) throw { status: 400, detail: "Note required." };
      const now = new Date().toISOString();
      sub.extension_status = "requested";
      sub.extension_requested = true;
      sub.placement_stage = "extension";
      sub.activity_notes.push({ id: `n-${Date.now().toString(36)}`, note: `Extension requested — ${note.trim()}`, user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now });
      sub.last_activity_at = now;
      return sub;
    },
    acceptOffer: (id: string) => {
      const sub = mockSubmissions.find((s) => s.id === id);
      if (!sub) throw { status: 404, detail: "Submission not found" };
      const start = new Date(Date.now() + 14 * DAY_MS).toISOString();
      sub.stage = "PLACED";
      sub.start_date = start;
      sub.onboarding_stage = "started_onboarding";
      const now = new Date().toISOString();
      sub.activity_notes.push({
        id: `n-${Date.now().toString(36)}`,
        note: `Offer accepted — candidate moves to Onboarding (start ${new Date(start).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}).`,
        user_name: userNameOf(_currentUserId), user_role: "recruiter", created_at: now,
        note_type: "offer_accepted",
      });
      sub.last_activity_at = now;
      sub.updated_at = now;
      return sub;
    },
  }),

  dashboard: guarded({
    recruiter: () => ({
      stats: {
        candidates_count: mockCandidates.length,
        jobs_count: mockJobs.length,
        interactions_count: mockCandidates.reduce((n, c) => n + (c.contact_logs || []).length, 0),
      },
      funnel: {
        funnel_count: FUNNEL_IDS.length, funnel_limit: 500, funnel_window_days: 10, funnel_submitted_days: 10,
        new_leads_count: 0, potential_count: 1, funnel_submitted_count: 0, no_response_count: 0,
        exiting_count: 0, inactive_count: 0,
        submitted_count: mockSubmissions.filter((s) => s.status === "active" && s.stage !== "PLACED").length,
        submitted_categories: {
          internally_submitted: mockSubmissions.filter((s) => ["NEW", "REVIEW"].includes(s.stage)).length,
          externally_submitted: mockSubmissions.filter((s) => s.stage === "APPROVED").length,
          client_feedback: mockSubmissions.filter((s) => s.stage === "FEEDBACK").length,
          interview: mockSubmissions.filter((s) => s.stage === "INTERVIEW").length,
          offer: mockSubmissions.filter((s) => s.stage === "OFFER").length,
          rejected: mockSubmissions.filter((s) => s.stage === "REJECTED").length,
        },
        onboarding_count: mockSubmissions.filter((s) => s.stage === "PLACED" && s.start_date && new Date(s.start_date).getTime() > Date.now()).length,
        onboarding_categories: { started_onboarding: 1, bg_drug: 0, license_verification: 1, not_responding: 1, start_delayed: 0, ready_to_start: 0 },
        placement_count: mockSubmissions.filter((s) => s.stage === "PLACED" && (!s.start_date || new Date(s.start_date).getTime() <= Date.now())).length,
        placement_categories: { first_day: 1, extension: 0, terminated: 0, end_soon: 0, completed: 0, rebook: 0 },
      },
      task_groups: [
        { key: "active", label: "Active", count: 0, items: [] },
        { key: "onboarding", label: "Onboarding", count: 0, items: [] },
        { key: "submitted", label: "Submitted", count: 0, items: [] },
        { key: "funnel", label: "Funnel", count: 0, items: [] },
      ],
      ai_recommendations: [],
      daily_logs: [],
      ai_opportunities: [],
      ignored_insights: [],
    }),
  }),

  manager: guarded({
    dashboard: () => {
      const teamIds = [RECRUITER_ID, "user-rec-2", "user-rec-3", "user-rec-4"];
      const team = teamIds.map((id) => ({
        id, name: id === RECRUITER_ID ? "Riya Recruiter" : "Team Recruiter",
        email: id === RECRUITER_ID ? "recruiter@example.com" : `${id}@example.com`,
        initials: id === RECRUITER_ID ? "RR" : "TR",
        funnel: FUNNEL_IDS.length, submitted: mockSubmissions.filter((s) => s.stage !== "PLACED" && s.status === "active").length,
        onboarding: mockSubmissions.filter((s) => s.stage === "PLACED" && s.start_date && new Date(s.start_date).getTime() > Date.now()).length,
        placement: mockSubmissions.filter((s) => s.stage === "PLACED" && (!s.start_date || new Date(s.start_date).getTime() <= Date.now())).length,
        total_pipeline: 0, gm_hr: 0, weekly_gm: 0, status: "active",
        targets: {},
      }));
      const totals = team.reduce(
        (acc, r) => ({
          funnel: acc.funnel + r.funnel, submitted: acc.submitted + r.submitted,
          onboarding: acc.onboarding + r.onboarding, placement: acc.placement + r.placement,
          gm_hr: 0, weekly_gm: 0,
        }),
        { funnel: 0, submitted: 0, onboarding: 0, placement: 0, gm_hr: 0, weekly_gm: 0 },
      );
      return {
        recruiters: team,
        totals: { ...totals, team_size: teamIds.length, pool_count: mockCandidates.filter((c) => c.status === "available" && !c.assigned_recruiter_id).length, open_jobs: mockJobs.filter((j) => j.status === "open").length },
        breakdown: {
          submitted_categories: { internally_submitted: 1, externally_submitted: 0, client_feedback: 0, interview: 0, offer: 1, rejected: 0 },
          onboarding_categories: { started_onboarding: 1, bg_drug: 0, license_verification: 1, not_responding: 1, start_delayed: 0, ready_to_start: 0 },
          placement_categories: { first_day: 1, extension: 0, terminated: 0, end_soon: 0, completed: 0, rebook: 0 },
        },
        funnel_categories: { new_leads: 0, potential: 1, funnel_submitted: 0, inactive: 0, no_response: 0, exiting: 0 },
        assigned_clients: [],
      };
    },
    tasks: () => ({
      task_groups: [
        { key: "active", label: "Active", count: 0, items: [] },
        { key: "onboarding", label: "Onboarding", count: 0, items: [] },
        { key: "submitted", label: "Submitted", count: 0, items: [] },
      ],
      ai_recommendations: [], ai_opportunities: [], daily_logs: [], ignored_insights: [],
    }),
    recruiters: () => ({
      items: [RECRUITER_ID, "user-rec-2", "user-rec-3", "user-rec-4"].map((id) => ({
        id, name: id === RECRUITER_ID ? "Riya Recruiter" : "Team Recruiter",
        email: `${id}@example.com`,
        initials: id === RECRUITER_ID ? "RR" : "TR", status: "active",
      })),
    }),
    stageLists: () => ({ funnel: [], submitted: [], onboarding: [], placement: [] }),
    candidates: (params: any) => {
      let items = mockCandidates.map((c) => ({
        id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone,
        profession: c.profession, specialty: c.specialty, state: c.state, location: c.location,
        status: c.status, stage: c.status === "assigned" ? "funnel" : "pool",
        stage_label: c.status === "assigned" ? "In Funnel" : "Pool",
        owner_id: c.status === "assigned" ? c.assigned_recruiter_id : null,
        owner_name: c.status === "assigned" ? userNameOf(c.assigned_recruiter_id) : "Pool",
        visibility: c.visibility || "everyone",
        job_title: null, client: null, internal_job_id: null,
        updated_at: c.updated_at, last_contacted_at: c.last_contacted_at,
        created_by: c.created_by, created_at: c.created_at,
      }));
      if (params.q) {
        const q = String(params.q).toLowerCase();
        items = items.filter((c) => `${c.first_name} ${c.last_name}`.toLowerCase().includes(q));
      }
      const page = Number(params.page) || 1;
      const pageSize = Number(params.page_size) || 25;
      const start = (page - 1) * pageSize;
      return { items: items.slice(start, start + pageSize), total: items.length, page, page_size: pageSize };
    },
    jobs: () => ({ items: mockJobs.slice(0, 40).map(decorateJob) }),
    assignJob: (jobId: string, recruiterIds: string[]) => {
      const j = mockJobs.find((x) => x.id === jobId);
      if (!j) throw { status: 404, detail: "Job not found" };
      j.assigned_to = recruiterIds.filter((id) => id.startsWith("user-"));
      j.updated_at = new Date().toISOString();
      return decorateJob(j);
    },
    submitCandidate: (candidateId: string, jobId: string) => {
      return mockApi.submissions.create(candidateId, jobId);
    },
    assignCandidate: (candidateId: string, recruiterId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      c.assigned_recruiter_id = recruiterId;
      c.status = "assigned";
      if (!c.funnel_added_at) c.funnel_added_at = new Date().toISOString();
      return c;
    },
    removeFromFunnel: (candidateId: string) => {
      const c = mockCandidates.find((x) => x.id === candidateId);
      if (!c) throw { status: 404, detail: "Candidate not found" };
      c.assigned_recruiter_id = null;
      c.status = "available";
      c.funnel_added_at = null;
      return c;
    },
  }),

  tasks: guarded({
    list: () => ({ items: [] }),
    ignore: () => ({ ok: true, ignored: [] }),
    create: (body: any) => ({
      id: `mtask-${Date.now().toString(36)}`,
      candidate_id: body.candidate_id || "", candidate_name: body.candidate_name || "",
      title: body.title || "Follow up", note: body.note || null,
      task_key: body.task_key || null, stage: "funnel", created_at: new Date().toISOString(),
    }),
  }),

  aiPrefs: guarded({
    ignore: () => ({ ok: true, ignored: [] }),
    list: () => ({ ignored: [] }),
  }),

  clients: guarded({
    coversheets: () => ({ items: allClientNames().map((name) => ({ client: name, client_id: null, file_name: null, url: null, data_url: null, uploaded_at: null, uploaded_by: null })) }),
    setCoverSheet: () => ({ ok: true }),
    removeCoverSheet: () => ({ ok: true }),
  }),

  settings: guarded({
    get: () => ({
      organization: { id: ORG_ID, name: "Demo Healthcare Staffing", slug: "demo-org", is_active: true, website: "", linkedin: "", logo: "" },
      feature_flags: [{ key: "ai_matching", description: "AI job matching", enabled: false }],
      pipeline_stages: [
        { key: "NEW", label: "New" }, { key: "SUBMITTED", label: "Submitted" },
        { key: "INTERVIEW", label: "Interview" }, { key: "OFFER", label: "Offer" }, { key: "PLACED", label: "Placed" },
      ],
    }),
    smsStatus: () => ({ sms_configured: false, provider: null, daily_limit: 100 }),
    getFunnelWindow: () => ({ funnel_window_days: 10 }),
    setFunnelWindow: (days: number) => ({ funnel_window_days: Math.max(2, Math.min(60, days)) }),
    getFunnelLimit: () => ({ funnel_limit: 500 }),
    setFunnelLimit: (n: number) => ({ funnel_limit: Math.max(1, Math.min(5000, n)) }),
    getCommsTemplates: () => loadCommsTemplates(),
    setCommsTemplates: (body: Partial<CommsTemplates>) => saveCommsTemplates(body),
    getDealSheetSettings: () => loadDealSheetSettings(),
    updateDealSheetSettings: (body: Partial<OrgDealSheetSettings>) => updateDealSheetSettings(body),
    getOrgProfile: () => ({ name: "Demo Healthcare Staffing", website: "", linkedin: "", logo: "" }),
    setOrgProfile: (body: any) => body,
    getMyProfile: () => {
      const u = findUser(_currentUserId);
      return u ? { email: u.email, role: u.role, first_name: u.first_name, last_name: u.last_name, phone: "" } : { email: "", role: "", first_name: "", last_name: "", phone: "" };
    },
    setMyProfile: (body: any) => body,
    getIntegrations: () => ({
      vms: allClientNames().map((name) => ({ name, mode: "manual", client_fee_pct: 0, api_key: "", inbox_email: "", sender_emails: "", status: "Not connected", last_imported_at: null })),
      email: { provider: "smtp", from_email: "", api_key: "", smtp_host: "", smtp_port: 587 },
      ai: { provider: "groq", model: "", api_key: "", base_url: "" },
    }),
    setIntegrations: (body: any) => body,
  }),

  notifications: guarded({
    list: () => ({ items: [], unread_count: 0 }),
    markAllRead: () => ({ success: true }),
  }),

  admin: guarded({
    platformStatus: () => ({ maintenance: false, message: "" }),
    overview: () => {
      const active = mockSubmissions.filter((s) => s.status === "active");
      return {
        users_total: Object.keys(mockUsers).length,
        users_active: Object.values(mockUsers).filter((u) => u.is_active).length,
        recruiters: Object.values(mockUsers).filter((u) => u.role === "recruiter").length,
        managers: Object.values(mockUsers).filter((u) => u.role === "manager").length,
        admins: 1,
        candidates_total: mockCandidates.length,
        jobs_total: mockJobs.length,
        jobs_open: mockJobs.filter((j) => j.status === "open").length,
        submissions_total: active.length,
        offers: active.filter((s) => s.stage === "OFFER").length,
        placements: active.filter((s) => s.stage === "PLACED").length,
        clients_total: allClientNames().length,
        by_stage: ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"].map((stage) => ({
          stage,
          label: STAGE_LABELS[stage] || stage,
          count: active.filter((s) => s.stage === stage).length,
        })).filter((b) => b.count > 0),
        recent: [],
        revenue: {
          running_deals: active.filter((s) => s.stage === "PLACED").length,
          weekly_gross_profit: active.filter((s) => s.stage === "PLACED").reduce((n, s) => n + (s.deal_sheet?.gross_profit || 0), 0),
          weekly_gross_pay: active.filter((s) => s.stage === "PLACED").reduce((n, s) => n + (s.deal_sheet?.weekly_gross_pay || 0), 0),
          avg_gm: 0, pipeline_profit: 0, offer_sheets: active.filter((s) => s.stage === "OFFER").length,
          chart: { monthly: [], quarterly: [] },
          period: {
            weekly: { submissions: { count: 0, prev: 0, pct: 0 }, offers: { count: 0, prev: 0, pct: 0 }, onboarding: { count: 0, prev: 0, pct: 0 }, placements: { count: 0, prev: 0, pct: 0 } },
            monthly: { submissions: { count: 0, prev: 0, pct: 0 }, offers: { count: 0, prev: 0, pct: 0 }, onboarding: { count: 0, prev: 0, pct: 0 }, placements: { count: 0, prev: 0, pct: 0 } },
          },
        },
        funnel: {
          submissions: { count: active.filter((s) => !["PLACED"].includes(s.stage)).length, categories: { new: active.filter((s) => s.stage === "NEW").length, review: active.filter((s) => s.stage === "REVIEW").length, approved: active.filter((s) => s.stage === "APPROVED").length, feedback: active.filter((s) => s.stage === "FEEDBACK").length, interview: active.filter((s) => s.stage === "INTERVIEW").length, rejected: active.filter((s) => s.stage === "REJECTED").length } },
          offers: { count: active.filter((s) => s.stage === "OFFER").length, clients: new Set(active.filter((s) => s.stage === "OFFER").map((s) => s.client).filter(Boolean)).size },
          onboarding: { count: active.filter((s) => s.stage === "PLACED" && s.start_date && new Date(s.start_date).getTime() > Date.now()).length, categories: { started_onboarding: 1, bg_drug: 0, license_verification: 1, not_responding: 1, start_delayed: 0, ready_to_start: 0 } },
          placement: { count: active.filter((s) => s.stage === "PLACED" && (!s.start_date || new Date(s.start_date).getTime() <= Date.now())).length, categories: { first_day: 1, extension: 0, terminated: 0, end_soon: 0, completed: 0, rebook: 0 } },
        },
        subs_trend: { daily: [], weekly: [], monthly: [], quarterly: [] },
      };
    },
    tasks: () => ({
      task_groups: [
        { key: "clients", label: "Clients", count: 0, items: [] },
        { key: "billings", label: "Billings", count: 0, items: [] },
        { key: "active", label: "Active", count: 0, items: [] },
        { key: "onboarding", label: "Onboarding", count: 0, items: [] },
        { key: "offer", label: "Offer", count: 0, items: [] },
      ],
      ai_recommendations: [], ai_opportunities: [], daily_logs: [], ignored_insights: [],
    }),
    clientSnapshot: () => ({ clients: [] }),
    listUsers: () =>
      Object.values(mockUsers)
        .filter((u) => u.role !== "superadmin")
        .map((u) => ({
          id: u.id, email: u.email, first_name: u.first_name, last_name: u.last_name,
          name: `${u.first_name} ${u.last_name}`, role: u.role, is_active: u.is_active,
          organization_name: u.organization_name,
          candidates_owned: mockCandidates.filter((c) => c.assigned_recruiter_id === u.id).length,
          submissions: 0,
          is_secondary_admin: SECONDARY_ADMIN_IDS.has(u.id),
          auth_revoked_at: null,
        })),
    setUserActive: () => ({ success: true }),
    createUser: (body: any) => {
      const email = String(body.email || "").toLowerCase();
      if (mockUsers[email]) throw { status: 409, detail: "A user with this email already exists" };
      const id = `user-${Date.now().toString(36)}`;
      mockUsers[email] = {
        id, email, first_name: body.first_name || "New", last_name: body.last_name || "User",
        role: body.role === "secondary_admin" ? "recruiter" : (body.role || "recruiter"),
        organization_id: ORG_ID, organization_name: "Demo Healthcare Staffing", is_active: true,
      };
      if (body.role === "secondary_admin") SECONDARY_ADMIN_IDS.add(id);
      return { ...mockUsers[email] };
    },
    billing: () => ({
      org_id: ORG_ID, org_name: "Demo Healthcare Staffing", plan: "growth", plan_name: "Growth",
      cycle: "monthly", price_monthly: 499, price_yearly: 4990, seats: 50,
      renewal: new Date(Date.now() + 12 * DAY_MS).toISOString(), days_to_renewal: 12,
      is_trial: false, trial_days_left: null, payment_method: null, amount_due: 0,
      usage: { active_users: Object.values(mockUsers).filter((u) => u.is_active).length, clients: allClientNames().length },
      plans: [{ id: "growth", name: "Growth", monthly: 499, yearly: 4990, seats: 50, blurb: "One plan — everything in ARYM, AI included.", features: [] }],
      invoices: [],
    }),
    setBillingPlan: () => mockApi.admin.billing(),
    setPaymentMethod: () => mockApi.admin.billing(),
    permissions: () => ({ matrix: {}, groups: [] }),
    setPermission: () => ({ ok: true }),
    resetPermissions: () => ({ matrix: {}, groups: [] }),
    audit: () => [],
    announcements: () => [],
    reports: () => ({ totals: { submissions: 0 }, weeks: [], per_recruiter: [], per_client: [], monthly: { rows: [], total: null, notes: [] }, weekly: { rows: [], total: null, notes: [] }, quarterly: { rows: [], total: null, notes: [] }, not_tracked: [] }),
    pipeline: () => ({ columns: ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"].map((stage) => ({ stage, label: STAGE_LABELS[stage] || stage, items: [] })), totals: { total: 0, placed: 0, offers: 0 }, cards: {} }),
    ingestionHistory: () => [],
    clients: () =>
      allClientNames().map((name) => ({
        client: name, display_name: name, job_list_name: name, client_id: null,
        jobs: mockJobs.filter((j) => (j.client || "").trim() === name).length,
        open_jobs: mockJobs.filter((j) => (j.client || "").trim() === name && j.status === "open").length,
        submissions: 0, placements: 0, status: "active", msp_fee_pct: null,
        notes: "", contacts: [], industry: "", location: "", website: "",
        job_details: [], coversheet: null, feeds: {},
        integrations: { api: false, webhook: false, gsa_sync: false, job_board: false, email_thread: false, email_threads_configured: 0, last_sync_at: null, sync_error: null, faults: [] },
      })),
  }),

  superAdmin: guarded({
    crash: () => ({ ok: true }),
    groqLog: () => ({ ok: true }),
    overview: () => ({ orgs_total: 1, orgs_active: 1, orgs_suspended: 0, orgs_trial: 0, orgs_growth: 1, orgs_enterprise: 0, admins_total: 1, users_total: Object.keys(mockUsers).length, members_active_total: Object.values(mockUsers).filter((u) => u.is_active).length, clients_total: allClientNames().length, sources_total: 0, crashes_30d_total: 0, groq_calls_30d_total: 0, last_password_change: null, candidates_total: mockCandidates.length, jobs_total: mockJobs.length, submissions_total: mockSubmissions.length, placements_total: mockSubmissions.filter((s) => s.stage === "PLACED").length, gm_profit_total: 0, per_org: [], revenue: { mrr: 499, arr: 5988, outstanding: 0, history: [], subs_paid: 1, collected_this_month: 0, trials_ending_soon: 0 }, recent: [] }),
    orgs: () => [],
    orgNotes: () => ({ org_id: ORG_ID, org_name: "Demo Healthcare Staffing", notes: [] }),
    orgNoteAdd: () => ({ ok: true }),
    orgCrashes: () => ({ org_id: ORG_ID, org_name: "Demo Healthcare Staffing", crashes_30d: 0, rows: [] }),
    crashesByOrg: () => ({ total_all: 0, total_30d: 0, orgs: [], maintenance: { maintenance: false, message: "" } }),
    announcementsAll: () => ({ orgs: [], rows: [] }),
    announcementAdd: () => ({ ok: true }),
    maintenanceSet: (body: any) => ({ on: !!body?.on, message: body?.message || "" }),
    settings: () => ({ allow_new_signups: true, default_plan: "trial", maintenance_mode: false }),
    saveSettings: (body: any) => body,
    billing: () => ({ mrr_total: 499, arr_total: 5988, orgs_total: 1, active_subs: 1, trials: 0, outstanding_total: 0, revenue_history: [], subs: [], invoices: [], plans: [] }),
    setOrgPlan: () => mockApi.superAdmin.billing(),
    admins: () => [],
    addOrgAdmin: () => ({}),
    setOrgAdminActive: () => ({}),
    secondaryAdmins: () => [],
    audit: () => [],
    clients: () => [],
    saveClient: () => ({ success: true }),
    clientCreateSuper: () => ({}),
    clientUpdateSuper: () => ({}),
    invoiceMarkPaid: () => ({ ok: true }),
    switchOrg: () => ({ id: ORG_ID, name: "Demo Healthcare Staffing", plan: "growth", status: "active" }),
    createOrg: () => ({}),
    updateOrg: () => ({}),
    setOrgStatus: () => ({ ok: true }),
    deleteOrg: () => ({ ok: true }),
    costs: () => ({ entries: [], months: [], categories: [], orgs: [], invoices: [] }),
    costAdd: () => ({ ok: true }),
    costDelete: () => ({ ok: true }),
    ingestionNotifications: () => ({ items: [], unread: 0, delivery_mode: "mock" }),
    ingestionNotificationResolve: () => ({ success: true, resolved: 0 }),
    ingestionMappings: () => [],
    ingestionHistory: () => [],
    emailSources: () => ({ items: [], sandbox: true }),
    emailSourceGet: () => ({ source: null, schedule_view: null, messages: [], sandbox: true }),
    emailSourceSave: () => ({ success: true }),
    emailSourceConnect: () => ({ success: true }),
    emailSourceDisconnect: () => ({ success: true }),
    emailSyncNow: () => ({ success: true, polled: 0, results: [], message: "No pending emails." }),
    emailHistory: () => [],
    emailRunTests: () => ({ rows: [], summary: "", sandbox: true, simulated: true }),
  }),
};

// v180 — install the bench auth injection EAGERLY: the auth context calls
// mockApi.auth.me() directly on session restore (before any router call runs
// installBenchAuth), so the freelancer's bench session wrapper must be
// installed the moment this store loads. Idempotent.
import { installBenchAuth as installBenchAuthEager } from "./mock-bench";
try {
  installBenchAuthEager(mockApi as any);
} catch { /* never let the injection break the store */ }
