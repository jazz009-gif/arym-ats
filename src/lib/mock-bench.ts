/**
 * v179+180 — ARYM FREELANCER MARKET + BENCH (mock layer — sandbox/preview only)
 *
 * One self-contained store for every bench/market endpoint the freelancer
 * feature calls, so the feature works in mock mode (no FastAPI backend):
 *
 *   • POST /api/v1/jobs/{id}/market-share        — manager publishes (MANDATORY
 *     commission + payout + point of contact; slots + gross weekly RANGE)
 *   • GET  /api/v1/jobs/{id}/market              — manager-facing market state
 *   • GET  /api/v1/network/market-jobs           — the freelancer feed (recruiter
 *     columns MINUS client + bill rate; agency info + POC, never a deal sheet)
 *   • POST /api/v1/network/jobs/{id}/market-submit — slot-capped submit (the
 *     claim step is GONE — a slot is consumed by the freelancer's FIRST
 *     submission; the same freelancer keeps submitting free; full house 409)
 *   • GET  /api/v1/network/market-engaged        — manager's engaged board
 *   • GET  /api/v1/network/market-profile        — the freelancer's own card
 *   • POST /api/v1/network/jobs/{id}/questions    — Ask Question (bench inbox)
 *   • POST /api/v1/network/jobs/{id}/negotiate    — Negotiate Weekly Gross
 *   • GET  /api/v1/network/inbox                 — the poster's inbox
 *   • POST /api/v1/network/inbox/{id}/respond     — answer / accept / decline
 *   • GET  /api/v1/network/my-stats | my-submissions — the earnings board
 *   • GET/POST /api/v1/market/freelancers/{id}/stats|profile — the profile card
 *     (active candidates / packets / response rate) + mark PAID → verified
 *
 * ADDITIVE by design: the original recruiter/manager/admin mock stores are
 * untouched. benchRoute() answers ONLY bench paths (returns null otherwise)
 * and installBenchAuth() adds the freelancer demo login WITHOUT removing any
 * existing account — the full store's auth keeps working as before.
 *
 * Roles mirror backend/app/deps.py: the manager-only endpoints refuse a
 * freelancer (403 "Manager or admin only"); /network/* is the freelancer's
 * allowlisted surface.
 */

import { ApiError } from "@/lib/api-client";

// ==================== the demo freelancer account ====================

export const BENCH_FREELANCER = {
  id: "user-freelancer",
  email: "freelancer@example.com",
  first_name: "Farah",
  last_name: "Freelance",
  role: "freelancer",
  organization_id: "org-001",
  organization_name: "Demo Healthcare Staffing",
  is_active: true,
};

export const BENCH_USERS: Record<string, typeof BENCH_FREELANCER> = {
  "freelancer@example.com": BENCH_FREELANCER,
};
export const BENCH_PASSWORD = "Freelancer@123";

// ==================== localStorage-backed bench state ====================

const LS_MARKET = "ats_bench_market_v1"; // jobId → published market share
const LS_SUBS = "ats_bench_submissions_v1"; // the freelancer's own rows
const LS_INBOX = "ats_bench_inbox_v1"; // questions + negotiations
const LS_PROFILE = "ats_bench_profile_v1"; // agency name + verified badge
const LS_CURRENT = "ats_bench_current_user"; // the signed-in bench user

interface BenchMarket {
  network_visible: boolean;
  slots: number;
  weekly_pay_min: string;
  weekly_pay_max: string;
  commission: string;
  payout: string;
  poc_name: string;
  poc_phone: string;
  poc_email: string;
}

interface BenchSub {
  id: string;
  job_id: string;
  job_title: string;
  job_location: string | null;
  candidate_name: string;
  candidate_email: string | null;
  discipline: string | null;
  specialty: string | null;
  stage: string; // NEW | REVIEW | APPROVED | FEEDBACK | INTERVIEW | OFFER | PLACED | REJECTED
  status: "active" | "withdrawn";
  phase: "active" | "onboarding" | "offered" | "review" | "backed_out";
  split_pct: number | null;
  weekly_gross: number | null;
  resume_file_name: string | null;
  source: "freelancer";
  freelancer_user_id: string;
  created_at: string;
  updated_at: string;
  activity_notes: { id: string; note: string; user_name: string; user_role: string; created_at: string }[];
}

interface BenchInboxItem {
  id: string;
  kind: "question" | "negotiation";
  status: "open" | "answered" | "accepted" | "declined";
  job_id: string | null;
  job_title: string | null;
  freelancer_id: string;
  freelancer_name: string;
  question: string | null;
  current_weekly: string | null;
  proposed_weekly_gross: string | null;
  note: string | null;
  response: string | null;
  created_at: string;
}

function ls<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function lsSave(key: string, value: unknown) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch { /* quota — keep memory-only */ }
  }
}

const nowIso = () => new Date().toISOString();
const uid = () => `bn-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;

// ==================== the job universe (feeds + shares) ====================

export interface BenchJob {
  id: string;
  internal_job_id: number | null;
  title: string;
  description: string | null;
  profession: string | null;
  specialty: string | null;
  status: string;
  openings: number;
  facility: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  employment_type: string;
  shift: string | null;
  start_date: string | null;
  end_date: string | null;
  duration: string | null;
  guaranteed_hours: number | null;
  weekly_pay: string | null;
  posted_at: string | null;
  client_notes: string | null;
}

/** Fallback jobs — used only when no jobs store answers (so the freelancer
 *  Jobs tab always shows the market even in the leanest preview build). */
const BENCH_FALLBACK_JOBS: BenchJob[] = [
  {
    id: "bench-job-1", internal_job_id: 1001, title: "ICU Registered Nurse — Nights",
    description: "13-week travel contract. 36 guaranteed hours. Telemetry-capable ICU unit.",
    profession: "RN", specialty: "ICU", status: "open", openings: 1,
    facility: "Sacramento Regional Medical Center", location: "Sacramento, CA",
    city: "Sacramento", state: "CA", employment_type: "Travel", shift: "Night 3x12",
    start_date: null, end_date: null, duration: "13 weeks", guaranteed_hours: 36,
    weekly_pay: "$2,450", posted_at: nowIso(), client_notes: "Weekly pay every Friday. Night-shift differential on top of gross.",
  },
  {
    id: "bench-job-2", internal_job_id: 1002, title: "Med-Surg Nurse (Nights)",
    description: "Ongoing nights need — float within the Med-Surg tower.",
    profession: "RN", specialty: "Med-Surg", status: "open", openings: 1,
    facility: "Portland Care Network", location: "Portland, OR",
    city: "Portland", state: "OR", employment_type: "Travel", shift: "Night 3x12",
    start_date: null, end_date: null, duration: "13 weeks", guaranteed_hours: 36,
    weekly_pay: "$2,200", posted_at: nowIso(), client_notes: "Timecards due Monday 9am; late timecards roll to next week's pay.",
  },
];

/** Every open job the org can share — the real jobs store first (the lean
 *  preview store registers itself on globalThis.__arym_bench_jobs at module
 *  load; the full sandbox store on the older branch doesn't, so the fallback
 *  covers that case), the fallback only when neither answers. */
function allOpenJobs(): BenchJob[] {
  try {
    const source = (globalThis as any)?.__arym_bench_jobs;
    if (typeof source === "function") {
      const rows = source();
      if (Array.isArray(rows) && rows.length) return rows as BenchJob[];
    }
  } catch { /* fall through */ }
  return BENCH_FALLBACK_JOBS;
}

/** The shared (market-visible) jobs + their published terms. Seeds two demo
 *  shares on first touch so the feed and the manager dialog are alive. */
function marketMap(): Record<string, BenchMarket> {
  const map = ls<Record<string, BenchMarket>>(LS_MARKET, {});
  if (Object.keys(map).length === 0) {
    const jobs = allOpenJobs();
    const seeds: Record<string, BenchMarket> = {};
    const picks = jobs.filter((j) => (j.status || "open") === "open").slice(0, 2);
    const targets = picks.length ? picks : BENCH_FALLBACK_JOBS;
    targets.forEach((j, i) => {
      seeds[j.id] = {
        network_visible: true,
        slots: 3,
        weekly_pay_min: i === 0 ? "$2,200" : "$2,000",
        weekly_pay_max: i === 0 ? "$2,600" : "$2,400",
        commission: i === 0 ? "25% per placement" : "20% per placement",
        payout: "Weekly — every Friday",
        poc_name: "Vikram Singh",
        poc_phone: "+1 720 555 0148",
        poc_email: "manager@demohealthcare.com",
      };
    });
    lsSave(LS_MARKET, seeds);
    return seeds;
  }
  return map;
}
function saveMarket(map: Record<string, BenchMarket>) {
  lsSave(LS_MARKET, map);
}

/** Market state of one job — the same shape market_v2._market_state returns. */
function marketStateOf(job: BenchJob): Record<string, unknown> {
  const map = marketMap();
  const m = map[job.id];
  const taken = engagedCount(job.id);
  return {
    job_id: job.id,
    title: job.title,
    network_visible: !!m?.network_visible,
    commission: m?.commission || null,
    slots_total: m?.slots ?? 0,
    slots_taken: taken,
    slots_left: Math.max(0, (m?.slots ?? 0) - taken),
    weekly_pay: job.weekly_pay || (m?.weekly_pay_min && m?.weekly_pay_max ? `${m.weekly_pay_min}–${m.weekly_pay_max}` : (m?.weekly_pay_min || m?.weekly_pay_max || null)),
    weekly_pay_min: m?.weekly_pay_min || null,
    weekly_pay_max: m?.weekly_pay_max || null,
    market_payout: m?.payout || null,
    market_poc_name: m?.poc_name || null,
    market_poc_phone: m?.poc_phone || null,
    market_poc_email: m?.poc_email || null,
  };
}

// ==================== the freelancer's rows (slots + earnings) ====================

/** Seed five rows on first touch — mirrors backend/seed_dev.py's bench pipeline
 *  (earning now / onboarding / offered / backed out / in review). */
function benchSubs(): BenchSub[] {
  const rows = ls<BenchSub[]>(LS_SUBS, []);
  if (rows.length === 0) {
    const jobs = allOpenJobs();
    const j1 = (marketMap()[jobs[0]?.id ?? "bench-job-1"] ? jobs[0] : BENCH_FALLBACK_JOBS[0]);
    const j2 = (jobs.find((j) => j.id !== j1?.id) || BENCH_FALLBACK_JOBS[1]);
    const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
    const mk = (o: Partial<BenchSub> & { candidate_name: string; job: BenchJob; stage: string; phase: BenchSub["phase"] }): BenchSub => ({
      id: uid(), job_id: o.job.id, job_title: o.job.title, job_location: o.job.location,
      candidate_email: null, discipline: "RN", specialty: o.job.specialty || null,
      status: "active", source: "freelancer", freelancer_user_id: BENCH_FREELANCER.id,
      created_at: day(6), updated_at: day(1),
      activity_notes: [],
      candidate_name: o.candidate_name, stage: o.stage, phase: o.phase,
      split_pct: o.split_pct ?? null, weekly_gross: o.weekly_gross ?? null,
      resume_file_name: o.resume_file_name ?? null,
    });
    const seeded: BenchSub[] = [
      mk({ candidate_name: "Owen Diaz", job: j2, stage: "PLACED", phase: "active", split_pct: 55, weekly_gross: 2200, resume_file_name: "owen-diaz-resume.pdf" }),
      mk({ candidate_name: "Rita Menezes", job: j1, stage: "PLACED", phase: "onboarding", split_pct: 60, weekly_gross: 2450, resume_file_name: "rita-menezes-resume.pdf" }),
      mk({ candidate_name: "Maya Brooks", job: j1, stage: "OFFER", phase: "offered", split_pct: 60, weekly_gross: 2450, resume_file_name: "maya-brooks-resume.pdf" }),
      mk({ candidate_name: "Karl Boone", job: j2, stage: "REJECTED", phase: "backed_out", weekly_gross: 2200 }),
      mk({ candidate_name: "Nina Patel", job: j1, stage: "NEW", phase: "review", weekly_gross: 2450, resume_file_name: "nina-patel-resume.pdf" }),
    ];
    lsSave(LS_SUBS, seeded);
    return seeded;
  }
  return rows;
}
function saveBenchSubs(rows: BenchSub[]) {
  lsSave(LS_SUBS, rows);
}

/** DISTINCT freelancers with a live submission on the job — the slot math. */
function engagedCount(jobId: string): number {
  const seen = new Set<string>();
  for (const s of benchSubs()) {
    if (s.job_id !== jobId || s.status === "withdrawn") continue;
    seen.add(s.freelancer_user_id);
  }
  return seen.size;
}

function myRows(): BenchSub[] {
  const user = currentUser();
  return benchSubs()
    .filter((s) => s.freelancer_user_id === (user?.id || BENCH_FREELANCER.id))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

/** GET /network/my-stats — the earnings board (recruiter funnel excluded). */
function myStats(): Record<string, unknown> {
  const rows = myRows();
  const earn = (s: BenchSub) =>
    s.weekly_gross != null && s.split_pct != null
      ? Math.round(((s.weekly_gross * s.split_pct) / 100) * 100) / 100
      : null;
  const bucket = (phase: BenchSub["phase"]) => {
    const inBucket = rows.filter((s) => s.phase === phase && s.status !== "withdrawn");
    return {
      count: inBucket.length,
      weekly_earning: inBucket.reduce((n, s) => n + (earn(s) || 0), 0),
    };
  };
  const active = bucket("active");
  const profile = ls<{ agency_name: string | null; verified: boolean; paid_at: string | null }>(LS_PROFILE, {
    agency_name: null, verified: false, paid_at: null,
  });
  return {
    active,
    onboarding: bucket("onboarding"),
    offered: bucket("offered"),
    backed_out: {
      count: rows.filter((s) => s.phase === "backed_out" || s.status === "withdrawn").length,
      weekly_earning: 0,
    },
    in_review: bucket("review"),
    total_weekly_earning: active.weekly_earning,
    // always present — the dashboard renders the verified-badge card either way
    profile: {
      agency_name: profile.agency_name || null,
      verified: !!profile.verified,
      paid_at: profile.paid_at || null,
    },
  };
}

/** GET /network/my-submissions — the manager-style stage view of MY rows. */
function mySubmissions(): { items: Record<string, unknown>[] } {
  return {
    items: myRows().map((s) => ({
      id: s.id,
      candidate_name: s.candidate_name,
      job_title: s.job_title,
      job_location: s.job_location,
      stage: s.stage,
      status: s.status,
      split_pct: s.split_pct,
      weekly_gross: s.weekly_gross,
      weekly_earning:
        s.weekly_gross != null && s.split_pct != null
          ? Math.round(((s.weekly_gross * s.split_pct) / 100) * 100) / 100
          : null,
      activity_notes: s.activity_notes,
      created_at: s.created_at,
      updated_at: s.updated_at,
    })),
  };
}

/** GET /network/market-jobs — the freelancer feed. */
function marketJobs(): { items: Record<string, unknown>[]; total: number } {
  const map = marketMap();
  const mine: Record<string, number> = {};
  for (const s of benchSubs()) {
    if (s.freelancer_user_id !== (currentUser()?.id || BENCH_FREELANCER.id)) continue;
    if (s.status === "withdrawn") continue;
    mine[s.job_id] = (mine[s.job_id] || 0) + 1;
  }
  const jobs = allOpenJobs();
  const items = jobs
    .filter((j) => (j.status || "open") === "open" && map[j.id]?.network_visible)
    .map((j) => {
      const m = map[j.id];
      const taken = engagedCount(j.id);
      return {
        id: j.id,
        title: j.title,
        description: j.description,
        profession: j.profession,
        internal_job_id: j.internal_job_id,
        status: j.status,
        openings: j.openings,
        submission_count: benchSubs().filter((s) => s.job_id === j.id && s.status !== "withdrawn").length,
        facility: j.facility,
        location: j.location,
        city: j.city,
        state: j.state,
        employment_type: j.employment_type,
        shift: j.shift,
        start_date: j.start_date,
        end_date: j.end_date,
        duration: j.duration,
        guaranteed_hours: j.guaranteed_hours,
        weekly_pay: j.weekly_pay,
        weekly_pay_min: m?.weekly_pay_min || null,
        weekly_pay_max: m?.weekly_pay_max || null,
        slots_total: m?.slots ?? 0,
        slots_taken: taken,
        slots_left: Math.max(0, (m?.slots ?? 0) - taken),
        my_submissions: mine[j.id] || 0,
        client_notes: j.client_notes,
        commission: m?.commission || null,
        market_payout: m?.payout || null,
        poc_name: m?.poc_name || null,
        poc_phone: m?.poc_phone || null,
        poc_email: m?.poc_email || null,
        agency_name: (currentUser()?.organization_name as string) || "Demo Healthcare Staffing",
        posted_at: j.posted_at,
      };
    });
  return { items, total: items.length };
}

// ==================== the poster's bench inbox ====================

function inboxItems(): BenchInboxItem[] {
  const items = ls<BenchInboxItem[]>(LS_INBOX, []);
  if (items.length === 0) {
    const jobs = allOpenJobs().filter((j) => marketMap()[j.id]?.network_visible);
    const j1 = jobs[0] || BENCH_FALLBACK_JOBS[0];
    const j2 = jobs[1] || BENCH_FALLBACK_JOBS[1];
    const seeded: BenchInboxItem[] = [
      {
        id: uid(), kind: "question", status: "open",
        job_id: j1.id, job_title: j1.title,
        freelancer_id: BENCH_FREELANCER.id, freelancer_name: "Farah Freelance",
        question: "Is the housing stipend on top of the weekly gross, or included in it?",
        current_weekly: null, proposed_weekly_gross: null, note: null, response: null,
        created_at: new Date(Date.now() - 86400000).toISOString(),
      },
      {
        id: uid(), kind: "negotiation", status: "open",
        job_id: j2.id, job_title: j2.title,
        freelancer_id: BENCH_FREELANCER.id, freelancer_name: "Farah Freelance",
        question: null,
        current_weekly: j2.weekly_pay || "$2,200",
        proposed_weekly_gross: "$2,600/wk",
        note: "Candidate has 6 years of nights ICU experience — worth the bump.",
        response: null,
        created_at: new Date(Date.now() - 43200000).toISOString(),
      },
    ];
    lsSave(LS_INBOX, seeded);
    return seeded;
  }
  return items;
}
function saveInbox(items: BenchInboxItem[]) {
  lsSave(LS_INBOX, items);
}

// ==================== the profile card (paid → verified) ====================

function freelancerStats(userId: string): Record<string, unknown> {
  const u = BENCH_USERS["freelancer@example.com"];
  const rows = benchSubs().filter((s) => s.freelancer_user_id === userId);
  const profile = ls<{ agency_name: string | null; verified: boolean; paid_at: string | null }>(LS_PROFILE, {
    agency_name: null, verified: false, paid_at: null,
  });
  const active = rows.filter((s) => s.status !== "withdrawn" && s.stage !== "REJECTED").length;
  const packets = rows.filter((s) => !!s.resume_file_name && s.status !== "withdrawn").length;
  const decided = rows.filter((s) => s.status !== "withdrawn" && s.stage !== "NEW").length;
  return {
    freelancer_user_id: userId,
    name: u ? `${u.first_name} ${u.last_name}`.trim() : "Farah Freelance",
    email: u?.email || "freelancer@example.com",
    agency_name: profile.agency_name || null,
    verified: !!profile.verified,
    paid_at: profile.paid_at || null,
    submissions: rows.length,
    active_candidates: active,
    packets,
    response_rate: rows.length ? Math.round((100 * decided) / rows.length) : null,
    claimed_jobs: new Set(rows.filter((s) => s.status !== "withdrawn").map((s) => s.job_id)).size,
  };
}

// ==================== session helpers (bench-aware auth) ====================

function benchToken(userId: string, type: "access" | "refresh"): string {
  const exp = Date.now() + (type === "access" ? 1800000 : 604800000);
  try {
    return btoa(JSON.stringify({ sub: userId, type, exp }));
  } catch {
    return `bench.${userId}.${type}.${exp}`;
  }
}

export function benchLogin(email: string, password: string): Record<string, unknown> {
  const u = BENCH_USERS[String(email || "").toLowerCase()];
  if (!u) throw new ApiError(401, "Invalid email or password");
  if (u.is_active === false) throw new ApiError(401, "This account is deactivated — contact your admin");
  if (password !== BENCH_PASSWORD) throw new ApiError(401, "Incorrect password");
  lsSave(LS_CURRENT, u);
  return {
    access_token: benchToken(u.id, "access"),
    refresh_token: benchToken(u.id, "refresh"),
    token_type: "bearer",
    expires_in: 1800,
    user: { ...u, permissions: {} },
  };
}

/** The signed-in bench user — null when nobody bench-specific is signed in. */
export function benchCurrentUser(): Record<string, unknown> | null {
  const u = ls<Record<string, unknown> | null>(LS_CURRENT, null);
  if (!u) return null;
  const id = (u as { id?: string }).id;
  if (id !== BENCH_FREELANCER.id) return null;
  return { ...u };
}

function currentUser(): { id?: string; role?: string; organization_name?: string } | null {
  const bench = benchCurrentUser();
  if (bench) return bench as { id?: string; role?: string; organization_name?: string };
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("ats_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function requireManagement(): void {
  const role = currentUser()?.role;
  if (role === "freelancer") throw new ApiError(403, "Manager or admin only");
}

function requireFreelancer(): void {
  const role = currentUser()?.role;
  if (role && role !== "freelancer") throw new ApiError(403, "Freelancer account required");
}

// ==================== the auth injection (works beside ANY store) ====================

let installed = false;

/** Add the freelancer demo login to whatever mockApi the caller hands us —
 *  SYNCHRONOUS (the router passes its already-imported store, so the first
 *  /auth/login dispatch is covered too). WITHOUT touching any existing
 *  account: the full sandbox store keeps every other login working exactly
 *  as before; the lean preview store gains the same freelancer account
 *  through the same wrapper. */
export function installBenchAuth(mockApi: Record<string, any>): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  try {
    const auth = (mockApi as any).auth || ((mockApi as any).auth = {});
    const origLogin = typeof auth.login === "function" ? auth.login.bind(auth) : null;
    auth.login = (email: string, password: string) => {
      if (BENCH_USERS[String(email || "").toLowerCase()]) {
        return benchLogin(email, password);
      }
      // any other account: clear the bench session first, then delegate
      lsSave(LS_CURRENT, null);
      if (origLogin) return origLogin(email, password);
      throw new ApiError(401, "Invalid email or password");
    };
    const origMe = typeof auth.me === "function" ? auth.me.bind(auth) : null;
    auth.me = () => {
      const bench = benchCurrentUser();
      if (bench) return bench;
      if (origMe) return origMe();
      throw new ApiError(401, "Could not validate credentials");
    };
    const origRefresh = typeof auth.refresh === "function" ? auth.refresh.bind(auth) : null;
    auth.refresh = (refreshToken: string) => {
      try {
        const decoded = JSON.parse(atob(refreshToken));
        if (decoded?.type === "refresh" && decoded.sub === BENCH_FREELANCER.id) {
          lsSave(LS_CURRENT, BENCH_FREELANCER);
          return {
            access_token: benchToken(BENCH_FREELANCER.id, "access"),
            refresh_token: benchToken(BENCH_FREELANCER.id, "refresh"),
            token_type: "bearer",
            expires_in: 1800,
            user: { ...BENCH_FREELANCER, permissions: {} },
          };
        }
      } catch { /* not a bench token — fall through to the store */ }
      if (origRefresh) return origRefresh(refreshToken);
      throw new ApiError(401, "Invalid refresh token");
    };
  } catch { /* never let the injection break the app */ }
}

// ==================== THE ROUTER (bench paths only) ====================

/**
 * Handle every bench/market path; return null when the path is NOT a bench
 * path so the caller falls through to the untouched routes below.
 * `segments` = the path after /api/v1, split on "/".
 */
export function benchRoute(
  method: string,
  segments: string[],
  _params: Record<string, string>,
  body: any,
): unknown | null {
  const s0 = segments[0];

  // ---------- manager side: the market share on the JOB ----------
  if (s0 === "jobs" && segments[2] === "market" && !segments[3] && method === "GET") {
    requireManagement();
    const job = findJob(segments[1]);
    if (!job) throw new ApiError(404, "Job not found");
    return marketStateOf(job);
  }
  if (s0 === "jobs" && segments[2] === "market-share" && !segments[3] && method === "POST") {
    requireManagement();
    const job = findJob(segments[1]);
    if (!job) throw new ApiError(404, "Job not found");
    const map = marketMap();
    const prev = map[job.id];
    if (body.network_visible) {
      const commission = (body.commission ?? prev?.commission ?? "") as string;
      const payout = (body.payout ?? prev?.payout ?? "") as string;
      const pocName = (body.poc_name ?? prev?.poc_name ?? "") as string;
      const pocPhone = (body.poc_phone ?? prev?.poc_phone ?? "") as string;
      const pocEmail = (body.poc_email ?? prev?.poc_email ?? "") as string;
      const missing: string[] = [];
      if (!String(commission).trim()) missing.push("commission");
      if (!String(payout).trim()) missing.push("payout");
      if (!(String(pocName).trim() && String(pocPhone).trim() && String(pocEmail).trim())) {
        missing.push("point of contact (name, phone, email)");
      }
      if (missing.length) throw new ApiError(400, "Mandatory on the market share: " + missing.join(", "));
    }
    const slots = body.slots != null ? Math.max(1, Math.min(50, Number(body.slots) || 3)) : (prev?.slots ?? 3);
    map[job.id] = {
      network_visible: body.network_visible !== false,
      slots,
      weekly_pay_min: String(body.weekly_pay_min ?? prev?.weekly_pay_min ?? "").trim(),
      weekly_pay_max: String(body.weekly_pay_max ?? prev?.weekly_pay_max ?? "").trim(),
      commission: String(body.commission ?? prev?.commission ?? "").trim(),
      payout: String(body.payout ?? prev?.payout ?? "").trim(),
      poc_name: String(body.poc_name ?? prev?.poc_name ?? "").trim(),
      poc_phone: String(body.poc_phone ?? prev?.poc_phone ?? "").trim(),
      poc_email: String(body.poc_email ?? prev?.poc_email ?? "").trim(),
    };
    saveMarket(map);
    // v180 — mirror the terms onto the LIVE store job when the jobs store
    // registered a patch hook (the manager console's rows read
    // network_visible / network_commission straight off /jobs)
    try {
      (globalThis as any)?.__arym_bench_patch_job?.(job.id, {
        network_visible: body.network_visible !== false,
        network_commission: map[job.id].commission || null,
        network_slots: map[job.id].slots,
      });
    } catch { /* store not present — market state still saved */ }
    return marketStateOf(job);
  }

  // ---------- the manager's market board ----------
  if (s0 === "market" && segments[1] === "freelancers" && segments[3] === "stats" && method === "GET") {
    requireManagement();
    return freelancerStats(segments[2]);
  }
  if (s0 === "market" && segments[1] === "freelancers" && segments[3] === "profile" && method === "POST") {
    requireManagement();
    const profile = ls<{ agency_name: string | null; verified: boolean; paid_at: string | null }>(LS_PROFILE, {
      agency_name: null, verified: false, paid_at: null,
    });
    if (body.agency_name != null) profile.agency_name = String(body.agency_name).trim();
    if (body.verified != null) {
      profile.verified = !!body.verified;
      profile.paid_at = body.verified ? nowIso() : null;
    }
    lsSave(LS_PROFILE, profile);
    return freelancerStats(segments[2]);
  }

  // ---------- the /network/* surface (role-split — deps.py parity) ----------
  // deps.py allows a freelancer on /network/* and refuses nothing else here;
  // the POSTER surfaces (inbox) serve manager/admin, the PORTAL surfaces
  // (my-stats / my-submissions / market-profile / market-jobs) serve the
  // freelancer, the ENGAGED board is manager-only, and the job actions
  // (questions / negotiate / market-submit) are freelancer actions.
  if (s0 !== "network") return null;
  const role = currentUser()?.role;
  const isFreelancerRole = role === "freelancer";

  // freelancer-only portal reads
  if (["my-stats", "my-submissions", "market-profile", "market-jobs"].includes(segments[1]) && method === "GET") {
    if (!isFreelancerRole) throw new ApiError(403, "Freelancer account required");
    if (segments[1] === "my-stats") return myStats();
    if (segments[1] === "my-submissions") return mySubmissions();
    if (segments[1] === "market-jobs") return marketJobs();
    const profile = ls<{ agency_name: string | null; verified: boolean; paid_at: string | null }>(LS_PROFILE, {
      agency_name: null, verified: false, paid_at: null,
    });
    return {
      profile: profile.verified || profile.agency_name ? { ...profile } : null,
    };
  }
  if (segments[1] === "market-engaged" && method === "GET") {
    // the manager's board — same guard as market_v2
    if (isFreelancerRole) throw new ApiError(403, "Manager or admin only");
    const map = marketMap();
    const items: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (const s of benchSubs()) {
      if (s.status === "withdrawn" || !map[s.job_id]?.network_visible) continue;
      const key = `${s.job_id}:${s.freelancer_user_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        id: key,
        job_id: s.job_id,
        job_title: s.job_title,
        freelancer_user_id: s.freelancer_user_id,
        freelancer_name: "Farah Freelance",
        submissions: benchSubs().filter(
          (x) => x.job_id === s.job_id && x.freelancer_user_id === s.freelancer_user_id && x.status !== "withdrawn",
        ).length,
        engaged_at: s.created_at,
      });
    }
    return { items, total: items.length };
  }

  // the bench inbox — BOTH roles (deps.py allows a freelancer on /network/*):
  //   manager/admin → the POSTER inbox (questions + negotiations on their jobs)
  //   freelancer    → their own sent questions/negotiations + the responses
  if (segments[1] === "inbox" && !segments[2] && method === "GET") {
    const items = inboxItems();
    const visible = isFreelancerRole
      ? items.filter((i) => i.freelancer_id === (currentUser()?.id || BENCH_FREELANCER.id))
      : items;
    return { items: visible, total: visible.length };
  }
  if (segments[1] === "inbox" && segments[3] === "respond" && method === "POST") {
    if (isFreelancerRole) throw new ApiError(403, "Manager or admin only");
    const items = inboxItems();
    const item = items.find((i) => i.id === segments[2]);
    if (!item) throw new ApiError(404, "Inbox item not found");
    const action = String(body.action || "answered");
    if (!["answered", "accepted", "declined"].includes(action)) {
      throw new ApiError(400, "action must be answered, accepted or declined");
    }
    item.status = action as BenchInboxItem["status"];
    item.response = body.response ? String(body.response).trim() : null;
    saveInbox(items);
    return { ok: true, item };
  }

  // a job action from the freelancer's Jobs tab
  if (segments[1] === "jobs" && segments[2]) {
    if (!isFreelancerRole) throw new ApiError(403, "Freelancer account required");
    const jobId = segments[2];
    const job = findJob(jobId);
    if (!job) throw new ApiError(404, "Shared job not found");

    // v179 — the claim step is GONE: the slot is consumed by the FIRST submit
    if ((segments[3] === "market-submit" || segments[3] === "submit") && method === "POST") {
      const map = marketMap();
      const m = map[jobId];
      if (!m?.network_visible) throw new ApiError(404, "Shared job not found");
      const rows = benchSubs();
      const mineAlready = rows.some(
        (s) =>
          s.job_id === jobId &&
          s.freelancer_user_id === (currentUser()?.id || BENCH_FREELANCER.id) &&
          s.status !== "withdrawn",
      );
      if (!mineAlready && m.slots > 0 && engagedCount(jobId) >= m.slots) {
        throw new ApiError(409, `Slots full — all ${m.slots} slots are taken on this job`);
      }
      if (!String(body.first_name || "").trim()) {
        throw new ApiError(400, "Candidate first name is required");
      }
      const now = nowIso();
      const row: BenchSub = {
        id: uid(),
        job_id: jobId,
        job_title: job.title,
        job_location: job.location,
        candidate_name: `${String(body.first_name).trim()} ${String(body.last_name || "").trim()}`.trim(),
        candidate_email: body.email ? String(body.email).trim() : null,
        discipline: body.discipline ? String(body.discipline).trim() : null,
        specialty: body.specialty ? String(body.specialty).trim() : null,
        stage: "NEW",
        status: "active",
        phase: "review",
        split_pct: null,
        weekly_gross: null,
        resume_file_name: body.resume_file_name ? String(body.resume_file_name).trim() : null,
        source: "freelancer",
        freelancer_user_id: (currentUser()?.id as string) || BENCH_FREELANCER.id,
        created_at: now,
        updated_at: now,
        activity_notes: [
          {
            id: uid(),
            note: "Candidate submitted to the market — awaiting agency review.",
            user_name: "Farah Freelance",
            user_role: "freelancer",
            created_at: now,
          },
        ],
      };
      rows.unshift(row);
      saveBenchSubs(rows);
      return { id: row.id, job_id: jobId, stage: "NEW", status: "active", created_at: now };
    }

    // Ask Question → the poster's inbox
    if (segments[3] === "questions" && method === "POST") {
      const q = String(body.question || "").trim();
      if (!q) throw new ApiError(400, "Question is required");
      const items = inboxItems();
      items.unshift({
        id: uid(), kind: "question", status: "open",
        job_id: jobId, job_title: job.title,
        freelancer_id: (currentUser()?.id as string) || BENCH_FREELANCER.id,
        freelancer_name: "Farah Freelance",
        question: q, current_weekly: null, proposed_weekly_gross: null,
        note: null, response: null, created_at: nowIso(),
      });
      saveInbox(items);
      return { ok: true };
    }

    // Negotiate Weekly Gross → the poster's inbox
    if (segments[3] === "negotiate" && method === "POST") {
      const proposed = String(body.proposed_weekly_gross || "").trim();
      if (!proposed) throw new ApiError(400, "Your proposed weekly gross is required");
      const items = inboxItems();
      items.unshift({
        id: uid(), kind: "negotiation", status: "open",
        job_id: jobId, job_title: job.title,
        freelancer_id: (currentUser()?.id as string) || BENCH_FREELANCER.id,
        freelancer_name: "Farah Freelance",
        question: null,
        current_weekly: job.weekly_pay || (marketMap()[jobId]?.weekly_pay_min ?? null),
        proposed_weekly_gross: proposed,
        note: body.note ? String(body.note).trim() : null,
        response: null, created_at: nowIso(),
      });
      saveInbox(items);
      return { ok: true };
    }

    // bench v1 claim compatibility — the claim step is retired; acknowledge
    if (segments[3] === "claim" && method === "POST") {
      return { ok: true, retired: "The claim step is gone — a slot is consumed by your first submission." };
    }
  }

  return null;
}

/** Find one job by id across the jobs source. */
function findJob(jobId: string): BenchJob | null {
  return allOpenJobs().find((j) => j.id === jobId) || null;
}
