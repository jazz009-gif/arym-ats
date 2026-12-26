/**
 * Frontend API client — talks to Next.js API routes.
 * Automatically attaches JWT access token from localStorage.
 */

const TOKEN_KEY = "ats_access_token";
const REFRESH_KEY = "ats_refresh_token";
const USER_KEY = "ats_user";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setAuth(accessToken: string, refreshToken: string, user: AuthUser) {
  localStorage.setItem(TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

export interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  organization_id: string;
  organization_name: string;
  is_active: boolean;
  /** v135 — the user's EFFECTIVE permission map (role matrix + personal
   *  overrides, resolved at login by the mock backend). The top bar and the
   *  shell gate the nav with it for non-admin roles. Optional: older stored
   *  sessions simply carry none (everything stays visible — old behaviour). */
  permissions?: Record<string, boolean>;
  /** v139 — the SECONDARY ADMIN flag (resolved at login/me/refresh): routes
   *  the user to the ADMIN nav row + the admin overview dashboard while every
   *  tab stays permission-gated. Optional — older sessions carry none. */
  is_secondary_admin?: boolean;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;

  // Sandbox: use mock adapter
  const { IS_MOCK, mockApi } = await import("@/lib/mock-db");
  if (IS_MOCK) {
    try {
      const data = mockApi.auth.refresh(refreshToken);
      localStorage.setItem(TOKEN_KEY, data.access_token);
      if (data.refresh_token) localStorage.setItem(REFRESH_KEY, data.refresh_token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      return data.access_token;
    } catch {
      return null;
    }
  }

  // Production: call FastAPI
  try {
    const { API_BASE } = await import("@/lib/mock-db");
    const resp = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    localStorage.setItem(TOKEN_KEY, data.access_token);
    if (data.refresh_token) localStorage.setItem(REFRESH_KEY, data.refresh_token);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    return data.access_token;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public message: string
  ) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  // Sandbox: use mock adapter only when NEXT_PUBLIC_API_BASE_URL is empty
  const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "";
  if (!API_BASE) {
    const { mockApi } = await import("@/lib/mock-db");
    return mockRoute<T>(path, options);
  }

  // Production: call FastAPI
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let resp = await fetch(`${API_BASE}${path}`, { ...options, headers });

  // Try refresh on 401
  if (resp.status === 401) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      headers["Authorization"] = `Bearer ${newToken}`;
      resp = await fetch(`${API_BASE}${path}`, { ...options, headers });
    } else {
      clearAuth();
      if (typeof window !== "undefined") {
        window.location.reload();
      }
      throw new ApiError(401, "Session expired");
    }
  }

  if (!resp.ok) {
    let detail = "Request failed";
    try {
      const body = await resp.json();
      detail = body.detail || detail;
    } catch {
      // A 5xx answer without a JSON body does not come from the API itself: the
      // web server could not reach it (the backend is not running). Say that,
      // otherwise every login only shows "Request failed".
      if (resp.status >= 500) {
        detail = `The API server did not answer (HTTP ${resp.status}).`;
        if (process.env.NODE_ENV === "development") detail += " Start the app with: npm run dev";
      }
    }
    throw new ApiError(resp.status, detail);
  }

  if (resp.status === 204) return null as T;
  return resp.json();
}

// ==================== MOCK ROUTER (sandbox only) ====================
// Maps URL paths to mock adapter calls — same response contracts as FastAPI

// ==================== v172 — FREELANCERS (sandbox mock) ====================
// The freelancer bench pool for mock mode — localStorage-backed, the same
// contract as backend/app/routers/freelancers.py (Paginated envelope + status
// counts). v180 — registered in the router below; the bench/market endpoints
// (/network/*, /jobs/{id}/market*, /market/freelancers/*) live in mock-bench.ts.

interface FreelancerMockRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  discipline: string;
  city: string;
  state: string;
  hourly_rate: string;
  status: string;
  notes: string;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
}

const FREELANCER_STATUSES = ["active", "paused", "offboarded"];

function readFreelancerRows(): FreelancerMockRow[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem("ats_freelancers_mock") || "[]") as FreelancerMockRow[];
  } catch {
    return [];
  }
}

function saveFreelancerRows(rows: FreelancerMockRow[]) {
  if (typeof window !== "undefined") {
    localStorage.setItem("ats_freelancers_mock", JSON.stringify(rows));
  }
}

function freelancerDict(r: FreelancerMockRow) {
  return {
    id: r.id,
    first_name: r.first_name,
    last_name: r.last_name,
    name: `${r.first_name} ${r.last_name}`.trim(),
    email: r.email || null,
    phone: r.phone || null,
    discipline: r.discipline || null,
    location: [r.city, r.state].filter(Boolean).join(", ") || null,
    city: r.city || null,
    state: r.state || null,
    hourly_rate: r.hourly_rate || null,
    status: r.status,
    notes: r.notes || null,
    created_by_id: r.created_by_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function freelancerMock(
  method: string,
  segments: string[],
  params: Record<string, string>,
  body: any
): unknown {
  const rows = readFreelancerRows();
  const now = new Date().toISOString();
  const uid = () => `fl-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;

  // GET /freelancers — list with status chips + search + pagination
  if (!segments[1] && method === "GET") {
    let filtered = [...rows];
    if (params.status) filtered = filtered.filter((r) => r.status === params.status);
    if (params.q) {
      const needle = params.q.toLowerCase();
      filtered = filtered.filter((r) =>
        `${r.first_name} ${r.last_name} ${r.email} ${r.discipline}`.toLowerCase().includes(needle)
      );
    }
    const counts: Record<string, number> = { all: rows.length };
    for (const s of FREELANCER_STATUSES) counts[s] = rows.filter((r) => r.status === s).length;
    const page = Math.max(1, Number(params.page) || 1);
    const page_size = Math.max(1, Math.min(Number(params.page_size) || 25, 500));
    const items = filtered.slice((page - 1) * page_size, page * page_size);
    return { items: items.map(freelancerDict), total: filtered.length, page, page_size, counts };
  }

  // POST /freelancers — create
  if (!segments[1] && method === "POST") {
    const first = (body.first_name || "").trim();
    const last = (body.last_name || "").trim();
    if (!first || !last) throw new ApiError(400, "First and last name are required");
    if (body.status !== undefined && body.status !== null && !FREELANCER_STATUSES.includes(body.status)) {
      throw new ApiError(400, "Unknown status");
    }
    const row: FreelancerMockRow = {
      id: uid(),
      first_name: first,
      last_name: last,
      email: (body.email || "").trim(),
      phone: (body.phone || "").trim(),
      discipline: (body.discipline || "").trim(),
      city: (body.city || "").trim(),
      state: (body.state || "").trim().toUpperCase().slice(0, 4),
      hourly_rate: (body.hourly_rate || "").trim(),
      status: body.status || "active",
      notes: body.notes || "",
      created_by_id: null,
      created_at: now,
      updated_at: now,
    };
    rows.unshift(row);
    saveFreelancerRows(rows);
    return freelancerDict(row);
  }

  // /freelancers/:id — get + PATCH (profile fields + the status lifecycle)
  const row = rows.find((r) => r.id === segments[1]);
  if (!row) throw new ApiError(404, "Not found");
  if (method === "GET") return freelancerDict(row);
  if (method === "PATCH") {
    if (body.status !== undefined && body.status !== null && !FREELANCER_STATUSES.includes(body.status)) {
      throw new ApiError(400, "Unknown status");
    }
    if (body.first_name !== undefined && body.first_name.trim()) row.first_name = body.first_name.trim();
    if (body.last_name !== undefined && body.last_name.trim()) row.last_name = body.last_name.trim();
    if (body.email !== undefined) row.email = body.email.trim();
    if (body.phone !== undefined) row.phone = body.phone.trim();
    if (body.discipline !== undefined) row.discipline = body.discipline.trim();
    if (body.city !== undefined) row.city = body.city.trim();
    if (body.state !== undefined) row.state = body.state.trim().toUpperCase().slice(0, 4);
    if (body.hourly_rate !== undefined) row.hourly_rate = body.hourly_rate.trim();
    if (body.notes !== undefined) row.notes = body.notes;
    if (body.status !== undefined && body.status !== null) row.status = body.status;
    row.updated_at = now;
    saveFreelancerRows(rows);
    return freelancerDict(row);
  }
  throw new ApiError(404, `Mock route not found: ${method} /freelancers`);
}

// ==================== v180 — MANAGER'S BENCH DIRECTORY (sandbox mock) =====
// The freelancers the MANAGER invited by email (network console → Invite).
// localStorage-backed, seeded with the demo freelancer account so the
// console is never empty on a fresh browser.

interface ManagerFreelancerRow {
  id: string;
  name: string;
  email: string;
  submissions_count: number;
  invited_at: string | null;
}

function readManagerFreelancerRows(): ManagerFreelancerRow[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem("ats_manager_freelancers_mock") || "null") as ManagerFreelancerRow[] | null;
    if (Array.isArray(raw)) return raw;
  } catch { /* corrupted store — reseed */ }
  const seed: ManagerFreelancerRow[] = [
    {
      id: "mf-farah",
      name: "Farah Freelance",
      email: "freelancer@example.com",
      submissions_count: 0,
      invited_at: new Date(Date.now() - 7 * 86400000).toISOString(),
    },
  ];
  saveManagerFreelancerRows(seed);
  return seed;
}

function saveManagerFreelancerRows(rows: ManagerFreelancerRow[]) {
  if (typeof window !== "undefined") {
    localStorage.setItem("ats_manager_freelancers_mock", JSON.stringify(rows));
  }
}

async function mockRoute<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { mockApi } = await import("@/lib/mock-db");
  const method = options.method || "GET";
  const url = new URL(path, "http://localhost");
  const params = Object.fromEntries(url.searchParams);
  const body = options.body ? JSON.parse(options.body as string) : {};

  // Parse path segments
  const segments = url.pathname.replace(/^\/api\/v1\/?/, "").split("/").filter(Boolean);

  try {
    // v180 — ARYM Freelancer Market + Bench (mock layer — mock-bench.ts).
    // FIRST so the bench auth injection is installed before /auth/login is
    // dispatched: the freelancer demo account answers here, every other
    // account falls through to the store below untouched. benchRoute returns
    // null for non-bench paths (falls through to the routes below).
    {
      const { benchRoute, installBenchAuth } = await import("@/lib/mock-bench");
      installBenchAuth(mockApi);
      const bench = benchRoute(method, segments, params, body);
      if (bench !== null) return bench as T;
    }
    // /auth/login
    if (segments[0] === "auth" && segments[1] === "login" && method === "POST") {
      return mockApi.auth.login(body.email, body.password) as T;
    }
    // /auth/me
    if (segments[0] === "auth" && segments[1] === "me") {
      return mockApi.auth.me() as T;
    }
    // /auth/refresh
    if (segments[0] === "auth" && segments[1] === "refresh" && method === "POST") {
      return mockApi.auth.refresh(body.refresh_token) as T;
    }
    // v156 — /auth/sessions — the ACTIVE LOGINS list (org-wide, the secondary
    // admin's login included) + DELETE /auth/sessions/:id to log a device out
    if (segments[0] === "auth" && segments[1] === "sessions" && !segments[2]) {
      return (mockApi as any).auth.sessions() as T;
    }
    if (segments[0] === "auth" && segments[1] === "sessions" && segments[2] && method === "DELETE") {
      return (mockApi as any).auth.revokeSession(segments[2]) as T;
    }
    // v158 — /auth/team-sessions — EVERY org user's active session + last
    // activity + IP for the admin's Team page ("sab users ka dikhe mujhe")
    if (segments[0] === "auth" && segments[1] === "team-sessions" && method === "GET") {
      return (mockApi as any).auth.teamSessions() as T;
    }
    // v157 — /auth/send-password-code — emails the 6-digit verification code
    // that gates the password change ("verify chahiye uske email se")
    if (segments[0] === "auth" && segments[1] === "send-password-code" && method === "POST") {
      return (mockApi as any).auth.sendPasswordCode() as T;
    }
    // v157 — /auth/change-password — email code + current password + rotation
    if (segments[0] === "auth" && segments[1] === "change-password" && method === "POST") {
      return (mockApi as any).auth.changePassword(body) as T;
    }
    // v172/v180 — /freelancers — the freelancer bench pool (localStorage-backed
    // in the sandbox; the production router is backend/app/routers/freelancers.py)
    if (segments[0] === "freelancers") {
      return freelancerMock(method, segments, params, body) as T;
    }
    // /candidates (list)
    if (segments[0] === "candidates" && !segments[1]) {
      if (method === "GET") return mockApi.candidates.list(params) as T;
      if (method === "POST") return mockApi.candidates.create(body) as T;
    }
    // /candidates/funnel — the recruiter's own funnel list (must match before :id)
    if (segments[0] === "candidates" && segments[1] === "funnel" && method === "GET") {
      return mockApi.candidates.funnelList(params) as T;
    }
    // /candidates/:id
    if (segments[0] === "candidates" && segments[1] && !segments[2]) {
      if (method === "GET") return mockApi.candidates.get(segments[1]) as T;
      if (method === "PATCH") return mockApi.candidates.update(segments[1], body) as T;
    }
    // /candidates/:id/contact-log
    if (segments[0] === "candidates" && segments[2] === "contact-log") {
      if (method === "POST") return mockApi.candidates.contactLog(segments[1], body.method, body.outcome, body.note, body.meta) as T;
      // v43 — silent logs (bare call / email / SMS attempts) are bookkeeping only:
      // they bump "last contacted" and feed the channel chips, but the visible
      // notes/history views never show them.
      if (method === "GET") return { items: ((mockApi.candidates.get(segments[1]).contact_logs as any[]) || []).filter((l) => !l.silent) } as T;
    }
    // /candidates/:id/submittal-data
    if (segments[0] === "candidates" && segments[2] === "submittal-data") {
      if (method === "GET") return mockApi.candidates.submittalData.get(segments[1]) as T;
      if (method === "PATCH") { mockApi.candidates.submittalData.update(segments[1], body); return { success: true } as T; }
    }
    // /candidates/:id/activities — merged per-candidate timeline
    if (segments[0] === "candidates" && segments[2] === "activities" && method === "GET") {
      return mockApi.candidates.activities(segments[1]) as T;
    }
    // /candidates/:id/important-activities — surfaced on profile header below "Added by"
    if (segments[0] === "candidates" && segments[2] === "important-activities" && method === "GET") {
      return mockApi.candidates.importantActivities(segments[1]) as T;
    }
    // /candidates/:id/activities/:activityId/important — toggle important flag
    if (segments[0] === "candidates" && segments[2] === "activities" && segments[4] === "important" && method === "PATCH") {
      return mockApi.candidates.toggleImportant(segments[1], segments[3], !!body.important) as T;
    }
    // /candidates/:id/matching-jobs
    if (segments[0] === "candidates" && segments[2] === "matching-jobs") {
      return mockApi.candidates.matchingJobs(segments[1]) as T;
    }
    // /candidates/:id/parse-resume
    if (segments[0] === "candidates" && segments[2] === "parse-resume" && method === "POST") {
      return mockApi.candidates.parseResume(segments[1]) as T;
    }
    // /candidates/:id/upload-document
    if (segments[0] === "candidates" && segments[2] === "upload-document" && method === "POST") {
      return mockApi.candidates.uploadDocument(
        segments[1],
        body.doc_type || "resume",
        body.file_name || "file.pdf",
        body.file_size || 0,
        body
      ) as T;
    }
    // /candidates/:id/submittal-packet
    if (segments[0] === "candidates" && segments[2] === "submittal-packet" && method === "GET") {
      return mockApi.candidates.submittalPacket(segments[1]) as T;
    }
    // /jobs/import-sheets — v104: the SHARED ingestion pipeline entry point
    // (manual Excel upload, File/Feed, email attachments all land here)
    if (segments[0] === "jobs" && segments[1] === "import-sheets" && method === "POST") {
      return (mockApi as any).admin.jobImportSheets(body) as T;
    }
    // /jobs/meta/clients
    if (segments[0] === "jobs" && segments[1] === "meta" && segments[2] === "clients") {
      return mockApi.jobs.metaClients() as T;
    }
    // /jobs/meta/specialties
    if (segments[0] === "jobs" && segments[1] === "meta" && segments[2] === "specialties") {
      return mockApi.jobs.metaSpecialties() as T;
    }
    // /jobs/:id/deal-sheet
    if (segments[0] === "jobs" && segments[2] === "deal-sheet" && segments[3] === "calculate" && method === "POST") {
      return mockApi.jobs.dealSheetCalculate(segments[1], body) as T;
    }
    if (segments[0] === "jobs" && segments[2] === "deal-sheet" && method === "GET") {
      return mockApi.jobs.dealSheet(segments[1]) as T;
    }
    // /jobs/:id/self-assign — v97: a recruiter picks up an active job themselves
    if (segments[0] === "jobs" && segments[2] === "self-assign" && method === "POST") {
      return (mockApi.jobs as any).selfAssign(segments[1], !!body.remove) as T;
    }
    // /jobs/:id/notes-summary
    if (segments[0] === "jobs" && segments[2] === "notes-summary" && method === "POST") {
      return mockApi.jobs.notesSummary(segments[1]) as T;
    }
    // /jobs/:id/job-copy
    if (segments[0] === "jobs" && segments[2] === "job-copy" && method === "POST") {
      return mockApi.jobs.jobCopy(segments[1]) as T;
    }
    // /jobs
    if (segments[0] === "jobs" && !segments[1]) {
      if (method === "GET") return mockApi.jobs.list(params) as T;
      if (method === "POST") return mockApi.jobs.create(body) as T;
    }
    // /jobs/:id
    if (segments[0] === "jobs" && segments[1] && !segments[2]) {
      if (method === "GET") return mockApi.jobs.get(segments[1]) as T;
      if (method === "PATCH") return mockApi.jobs.update(segments[1], body) as T;
    }
    // /submissions
    if (segments[0] === "submissions" && !segments[1]) {
      if (method === "GET") return mockApi.submissions.list(params) as T;
      if (method === "POST") return mockApi.submissions.create(body.candidate_id, body.job_id) as T;
    }
    // /submissions/:id/stage
    if (segments[0] === "submissions" && segments[2] === "stage" && method === "PATCH") {
      return mockApi.submissions.updateStage(segments[1], body.stage) as T;
    }
    // v180 — /submissions/:id/split — the manager's SPLIT agreement on a bench
    // submission (the network console's 60/40 split dialog)
    if (segments[0] === "submissions" && segments[2] === "split" && method === "PATCH") {
      return (mockApi.submissions as any).updateSplit(segments[1], Number(body.split_pct)) as T;
    }
    // /submissions/:id/notes — add a note to the submission timeline (with v42 note type)
    if (segments[0] === "submissions" && segments[2] === "notes" && method === "POST") {
      return mockApi.submissions.addNote(segments[1], body.note, body.note_type) as T;
    }
    // /submissions/:id/deal-sheet — edit the saved deal sheet (audit-trailed)
    if (segments[0] === "submissions" && segments[2] === "deal-sheet" && method === "PATCH") {
      return mockApi.submissions.updateDealSheet(segments[1], body) as T;
    }
    // /submissions/submitted-list — the Submitted page (categorized + searchable)
    if (segments[0] === "submissions" && segments[1] === "submitted-list" && method === "GET") {
      return mockApi.submissions.submittedList(params) as T;
    }
    // /submissions/onboarding-list — the Onboarding page (offer-accepted queue, staged)
    if (segments[0] === "submissions" && segments[1] === "onboarding-list" && method === "GET") {
      return mockApi.submissions.onboardingList(params) as T;
    }
    // /submissions/placement-list — the Placement page (on-assignment queue, staged)
    if (segments[0] === "submissions" && segments[1] === "placement-list" && method === "GET") {
      return mockApi.submissions.placementList(params) as T;
    }
    // /submissions/:id/request-extension — extension request (NOTE IS COMPULSORY)
    if (segments[0] === "submissions" && segments[2] === "request-extension" && method === "POST") {
      return mockApi.submissions.requestExtension(segments[1], body.note) as T;
    }
    // /submissions/:id/accept-offer — v75 OFFER stage: the manager accepts the
    // offer → PLACED with a future start date → the candidate lands on the
    // ONBOARDING page ("offer-accepted queue").
    if (segments[0] === "submissions" && segments[2] === "accept-offer" && method === "POST") {
      return mockApi.submissions.acceptOffer(segments[1]) as T;
    }
    // /submissions/:id/update-packet — v77: after the manager's "Request changes",
    // the recruiter uploads the fixed merged submittal packet (object URL + name).
    if (segments[0] === "submissions" && segments[2] === "update-packet" && method === "POST") {
      return mockApi.submissions.updatePacket(segments[1], body.file_name, body.url) as T;
    }
    // /submissions/:id/packet-sections — v79: the View Packet rail's editable
    // section structure (GET the saved order, PUT a reordered/trimmed one).
    if (segments[0] === "submissions" && segments[2] === "packet-sections") {
      if (method === "GET") return mockApi.submissions.packetSections(segments[1]) as T;
      if (method === "PUT") return mockApi.submissions.setPacketSections(segments[1], body.sections) as T;
    }
    // /clients/coversheets — v77: per-client coversheets the MANAGER uploads
    // (Aya / Medefis / OSM…). Not every client needs one — optional by design.
    if (segments[0] === "clients" && segments[1] === "coversheets") {
      if (method === "GET") return mockApi.clients.coversheets() as T;
      if (method === "POST") return mockApi.clients.setCoverSheet(body.client, body.file_name, body.url, body.data_url) as T;
      if (method === "DELETE") return mockApi.clients.removeCoverSheet(params.client) as T;
    }
    // /submissions/:id/followup — the automatic "Any update?" note
    if (segments[0] === "submissions" && segments[2] === "followup" && method === "POST") {
      return mockApi.submissions.followUp(segments[1]) as T;
    }
    // /submissions/:id/withdraw — pull the submission back from the client (NOTE IS COMPULSORY)
    if (segments[0] === "submissions" && segments[2] === "withdraw" && method === "POST") {
      return mockApi.submissions.withdraw(segments[1], body.note) as T;
    }
    // /submissions/:id/ghost — candidate stopped responding during onboarding →
    // the funnel's Inactive bucket (same "Inactive • Xd left" treatment)
    if (segments[0] === "submissions" && segments[2] === "ghost" && method === "POST") {
      return mockApi.submissions.ghost(segments[1]) as T;
    }
    // /dashboard/recruiter
    if (segments[0] === "dashboard" && segments[1] === "recruiter") {
      return mockApi.dashboard.recruiter() as T;
    }
    // /dashboard
    if (segments[0] === "dashboard") {
      return mockApi.dashboard.recruiter() as T;
    }
    // /tasks — recruiter-made tasks (AI suggestion → Make Task)
    if (segments[0] === "tasks" && segments[1] === "ignore" && method === "POST") {
      return mockApi.tasks.ignore(body.key) as T;
    }
    if (segments[0] === "tasks" && !segments[1]) {
      if (method === "POST") return mockApi.tasks.create(body) as T;
      return mockApi.tasks.list() as T;
    }
    // /ai/ignore — hide an AI suggestion (recruiter's Ignore button)
    if (segments[0] === "ai" && segments[1] === "ignore" && method === "POST") {
      return mockApi.aiPrefs.ignore(body.key) as T;
    }
    // /settings
    if (segments[0] === "settings" && !segments[1]) {
      return mockApi.settings.get() as T;
    }
    // /settings/funnel-window — admin-configurable funnel timeline (days)
    if (segments[0] === "settings" && segments[1] === "funnel-window") {
      if (method === "PUT" || method === "POST") return mockApi.settings.setFunnelWindow(body.days) as T;
      return mockApi.settings.getFunnelWindow() as T;
    }
    // /settings/funnel-limit — admin-configurable funnel size cap (default 500)
    if (segments[0] === "settings" && segments[1] === "funnel-limit") {
      if (method === "PUT" || method === "POST") return mockApi.settings.setFunnelLimit(body.limit) as T;
      return mockApi.settings.getFunnelLimit() as T;
    }
    // /settings/comms-templates — v145 admin outreach templates + pipeline stage days
    if (segments[0] === "settings" && segments[1] === "comms-templates") {
      if (method === "PATCH" || method === "PUT" || method === "POST") return mockApi.settings.setCommsTemplates(body) as T;
      return mockApi.settings.getCommsTemplates() as T;
    }
    // /deal-sheet-settings — v145 org deal-sheet financial defaults (GET / PATCH)
    if (segments[0] === "deal-sheet-settings" && !segments[1]) {
      if (method === "PATCH" || method === "PUT" || method === "POST") return mockApi.settings.updateDealSheetSettings(body) as T;
      return mockApi.settings.getDealSheetSettings() as T;
    }
    // v156 — /settings/org-profile — Organization card: name / logo picture /
    // website / LinkedIn (the logo rides a data URL from the file picker)
    if (segments[0] === "settings" && segments[1] === "org-profile") {
      if (method === "PATCH" || method === "PUT" || method === "POST") return (mockApi as any).settings.setOrgProfile(body) as T;
      return (mockApi as any).settings.getOrgProfile() as T;
    }
    // v156 — /settings/my-profile — the signed-in user's phone + names
    if (segments[0] === "settings" && segments[1] === "my-profile") {
      if (method === "PATCH" || method === "PUT" || method === "POST") return (mockApi as any).settings.setMyProfile(body) as T;
      return (mockApi as any).settings.getMyProfile() as T;
    }
    // v156 (fix) — /integrations — the Clients / Email Sending / AI Parsing
    // cards' bundle (the endpoint the cards always called but that never
    // existed — they sat on skeletons)
    if (segments[0] === "integrations" && !segments[1]) {
      if (method === "PUT" || method === "PATCH" || method === "POST") return (mockApi as any).settings.setIntegrations(body) as T;
      return (mockApi as any).settings.getIntegrations() as T;
    }
    // /settings/sms-status
    if (segments[0] === "settings" && segments[1] === "sms-status") {
      return mockApi.settings.smsStatus() as T;
    }
    // /notifications — GET the feed; POST read-all = the bell opening (marks all read)
    if (segments[0] === "notifications" && segments[1] === "read-all" && method === "POST") {
      return mockApi.notifications.markAllRead() as T;
    }
    if (segments[0] === "notifications") {
      return mockApi.notifications.list() as T;
    }
    // /health/live
    if (segments[0] === "health" && segments[1] === "live") {
      return { status: "ok", env: "development" } as T;
    }
    // /health/ready
    if (segments[0] === "health" && segments[1] === "ready") {
      return { status: "ready", database: "ok" } as T;
    }

    // ==================== v48 MANAGER / TEAM ====================
    // /manager/dashboard?recruiter_id=
    if (segments[0] === "manager" && segments[1] === "dashboard") {
      return (mockApi as any).manager.dashboard(params.recruiter_id) as T;
    }
    // /manager/tasks?recruiter_id= — team task groups + AI recommendations (v49)
    if (segments[0] === "manager" && segments[1] === "tasks") {
      return (mockApi as any).manager.tasks(params.recruiter_id) as T;
    }
    // /manager/note-tasks/assign | unassign (v55) — the manager's "Add task to
    // recruiter" toggle on note cards: creates / removes a REAL task on the
    // owning recruiter's board and notifies them
    if (segments[0] === "manager" && segments[1] === "note-tasks" && segments[2] === "assign" && method === "POST") {
      return (mockApi as any).manager.assignNoteTask(body.candidate_id) as T;
    }
    if (segments[0] === "manager" && segments[1] === "note-tasks" && segments[2] === "unassign" && method === "POST") {
      return (mockApi as any).manager.unassignNoteTask(body.candidate_id) as T;
    }
    // /admin/manager-tasks/assign | unassign (v160) — the admin's "Add to
    // reporting manager" toggle: a REAL task on that manager's board
    if (segments[0] === "admin" && segments[1] === "manager-tasks" && segments[2] === "assign" && method === "POST") {
      return (mockApi as any).admin.assignManagerTask(body.candidate_id) as T;
    }
    if (segments[0] === "admin" && segments[1] === "manager-tasks" && segments[2] === "unassign" && method === "POST") {
      return (mockApi as any).admin.unassignManagerTask(body.candidate_id) as T;
    }
    // /manager/stage-lists?recruiter_id= — funnel/submitted/onboarding/placement candidate lists (v49)
    if (segments[0] === "manager" && segments[1] === "stage-lists") {
      return (mockApi as any).manager.stageLists(params.recruiter_id) as T;
    }
    // /manager/recruiters/:id/deactivate (v69 — My Team; name reads "Ex Employee")
    if (segments[0] === "manager" && segments[1] === "recruiters" && segments[2] && segments[3] === "deactivate" && method === "POST") {
      return (mockApi as any).manager.deactivateRecruiter(segments[2]) as T;
    }
    // /manager/recruiters/:id/remove (v69 — funnel candidates → global pool)
    if (segments[0] === "manager" && segments[1] === "recruiters" && segments[2] && segments[3] === "remove" && method === "POST") {
      return (mockApi as any).manager.removeRecruiter(segments[2]) as T;
    }
    // /manager/recruiters/:id/activity?period=daily|weekly|monthly (v49)
    if (segments[0] === "manager" && segments[1] === "recruiters" && segments[2] && segments[3] === "activity") {
      return (mockApi as any).manager.recruiterActivity(segments[2], params.period || "weekly") as T;
    }
    // /manager/recruiters
    if (segments[0] === "manager" && segments[1] === "recruiters") {
      return (mockApi as any).manager.recruiters() as T;
    }
    // /manager/team/:id
    if (segments[0] === "manager" && segments[1] === "team" && segments[2]) {
      return (mockApi as any).manager.recruiterDetail(segments[2]) as T;
    }
    // /manager/candidates/:id/assign | remove-funnel | submit (before the list route)
    if (segments[0] === "manager" && segments[1] === "candidates" && segments[3] === "assign" && method === "POST") {
      return (mockApi as any).manager.assignCandidate(segments[2], body.recruiter_id) as T;
    }
    if (segments[0] === "manager" && segments[1] === "candidates" && segments[3] === "remove-funnel" && method === "POST") {
      return (mockApi as any).manager.removeFromFunnel(segments[2]) as T;
    }
    if (segments[0] === "manager" && segments[1] === "candidates" && segments[3] === "submit" && method === "POST") {
      return (mockApi as any).manager.submitCandidate(segments[2], body.job_id, body.recruiter_id || null) as T;
    }
    // /manager/candidates (list)
    if (segments[0] === "manager" && segments[1] === "candidates") {
      return (mockApi as any).manager.candidates(params) as T;
    }
    // /manager/jobs/:id/assign (before the list route)
    if (segments[0] === "manager" && segments[1] === "jobs" && segments[3] === "assign" && method === "POST") {
      return (mockApi as any).manager.assignJob(segments[2], body.recruiter_ids || []) as T;
    }
    // /manager/jobs
    if (segments[0] === "manager" && segments[1] === "jobs") {
      return (mockApi as any).manager.jobs() as T;
    }
    // v180 — /manager/network/freelancers — the manager's bench directory
    // (GET the invited freelancers + POST the email invite that creates the
    // freelancer login). localStorage-backed; the real router is
    // backend/app/routers/compat_v1.py's bench directory.
    if (segments[0] === "manager" && segments[1] === "network" && segments[2] === "freelancers" && !segments[3]) {
      if (method === "GET") {
        const rows = readManagerFreelancerRows();
        return { items: rows, total: rows.length } as T;
      }
      if (method === "POST") {
        const email = String(body.email || "").trim().toLowerCase();
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError(400, "A valid email is required");
        const rows = readManagerFreelancerRows();
        if (rows.some((r) => r.email.toLowerCase() === email)) {
          throw new ApiError(409, "This freelancer is already on your bench");
        }
        const first = String(body.first_name || "").trim();
        const last = String(body.last_name || "").trim();
        const name = [first, last].filter(Boolean).join(" ") || email.split("@")[0];
        const row = {
          id: `mf-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
          name,
          email,
          submissions_count: 0,
          invited_at: new Date().toISOString(),
        };
        rows.unshift(row);
        saveManagerFreelancerRows(rows);
        return { email, temp_password: "Welcome@123" } as T;
      }
    }

    // ==================== v86 — ADMIN CONSOLE ====================
    // ==================== v89 — SUPER ADMIN (platform level) ====================
    // /super/overview — cross-org totals + per-org table + recent trail
    if (segments[0] === "super" && segments[1] === "overview" && method === "GET") {
      return (mockApi as any).superAdmin.overview() as T;
    }
    // /super/groq-log — v165 AI (Groq) usage capture (append-only)
    if (segments[0] === "super" && segments[1] === "groq-log" && method === "POST") {
      return (mockApi as any).superAdmin.groqLog(body) as T;
    }
    // /super/admins/secondary — v165 an org's secondary admins
    if (segments[0] === "super" && segments[1] === "admins" && segments[2] === "secondary" && method === "GET") {
      return (mockApi as any).superAdmin.secondaryAdmins(params.org_id) as T;
    }
    // /super/crash — v164 crash capture ("kitne baar crash hua"): any logged-in
    // client reports fire-and-forget; the ledger is append-only
    if (segments[0] === "super" && segments[1] === "crash" && method === "POST") {
      return (mockApi as any).superAdmin.crash(body) as T;
    }
    // /super/orgs — list + create + suspend/reactivate (PATCH) + delete (DELETE)
    if (segments[0] === "super" && segments[1] === "orgs" && segments[2] === "switch" && method === "POST") {
      return (mockApi as any).superAdmin.switchOrg(body.id) as T;
    }
    if (segments[0] === "super" && segments[1] === "orgs" && !segments[2]) {
      if (method === "GET") return (mockApi as any).superAdmin.orgs() as T;
      if (method === "POST") return (mockApi as any).superAdmin.createOrg(body) as T;
      // v108 — PATCH: status-only bodies suspend/reactivate; bodies carrying
      // name/domain/plan EDIT the organization (both are super-admin only)
      if (method === "PATCH") {
        if (body.name !== undefined || body.domain !== undefined || body.plan !== undefined) {
          return (mockApi as any).superAdmin.updateOrg(body) as T;
        }
        return (mockApi as any).superAdmin.setOrgStatus(body.id, body.status) as T;
      }
      if (method === "DELETE") return (mockApi as any).superAdmin.deleteOrg(body.id) as T;
    }
    // /super/orgs/notes — v167: the owner's notes + announcements per organization
    if (segments[0] === "super" && segments[1] === "orgs" && segments[2] === "notes") {
      if (method === "GET") return (mockApi as any).superAdmin.orgNotes(params.org_id) as T;
      if (method === "POST") return (mockApi as any).superAdmin.orgNoteAdd(body) as T;
    }
    // /super/orgs/crashes — v168: the org page's Crashes tab (append-only ledger)
    if (segments[0] === "super" && segments[1] === "orgs" && segments[2] === "crashes" && method === "GET") {
      return (mockApi as any).superAdmin.orgCrashes(params.org_id) as T;
    }
    // /super/announcements — v171: platform announcements (audience + schedule)
    if (segments[0] === "super" && segments[1] === "announcements" && !segments[2]) {
      if (method === "POST") return (mockApi as any).superAdmin.announcementAdd(JSON.parse((options.body as string) || "{}")) as T;
      return (mockApi as any).superAdmin.announcementsAll() as T;
    }
    // /super/crashes — v170: every captured crash, organisation ke hisab se
    if (segments[0] === "super" && segments[1] === "crashes" && !segments[2]) {
      return (mockApi as any).superAdmin.crashesByOrg() as T;
    }
    // /super/costs — v169: the owner's cost book (GET list+summary, POST add, DELETE ?id=)
    if (segments[0] === "super" && segments[1] === "costs" && !segments[2]) {
      if (method === "GET") return (mockApi as any).superAdmin.costs() as T;
      if (method === "POST") return (mockApi as any).superAdmin.costAdd(body) as T;
      if (method === "DELETE") return (mockApi as any).superAdmin.costDelete({ id: params.id }) as T;
    }
    // /super/maintenance — v169: the maintenance banner toggle
    if (segments[0] === "super" && segments[1] === "maintenance" && method === "POST") {
      return (mockApi as any).superAdmin.maintenanceSet(body) as T;
    }
    // /admin/platform-status — v169: the org console's maintenance banner
    if (segments[0] === "admin" && segments[1] === "platform-status" && method === "GET") {
      return (mockApi as any).admin.platformStatus() as T;
    }
    // /super/invoice/mark-paid — v168: settle a failed invoice (auto-reactivates)
    if (segments[0] === "super" && segments[1] === "invoice" && segments[2] === "mark-paid" && method === "POST") {
      return (mockApi as any).superAdmin.invoiceMarkPaid(body) as T;
    }
    // /super/admins — org admins (GET list ?org_id=, POST add, PATCH activate/deactivate)
    if (segments[0] === "super" && segments[1] === "admins" && !segments[2]) {
      if (method === "GET") return (mockApi as any).superAdmin.admins(params.org_id) as T;
      if (method === "POST") return (mockApi as any).superAdmin.addOrgAdmin(body.org_id, body) as T;
      if (method === "PATCH") return (mockApi as any).superAdmin.setOrgAdminActive(body.org_id, body.email, !!body.is_active) as T;
    }
    // /super/audit — cross-org "who did what, and when"
    if (segments[0] === "super" && segments[1] === "audit" && method === "GET") {
      return (mockApi as any).superAdmin.audit() as T;
    }
    // /super/settings — platform knobs (GET + PUT)
    if (segments[0] === "super" && segments[1] === "settings" && !segments[2]) {
      if (method === "GET") return (mockApi as any).superAdmin.settings() as T;
      if (method === "PUT" || method === "POST") return (mockApi as any).superAdmin.saveSettings(body) as T;
    }
    // ==================== v90 — BILLING ====================
    // /super/billing — platform revenue, per-org subscriptions & invoices (GET)
    // + move an organization to another plan/cycle (POST)
    if (segments[0] === "super" && segments[1] === "billing" && !segments[2]) {
      if (method === "GET") return (mockApi as any).superAdmin.billing() as T;
      if (method === "POST") return (mockApi as any).superAdmin.setOrgPlan(body) as T;
    }
    // ==================== v94/95 — CLIENT INTEGRATIONS + PLATFORM CRUD =======
    // /super/clients — every client across orgs with its API / webhook / sync
    // configs. GET lists them, PATCH saves one client's config, POST adds a
    // client under an org, PUT updates its details (super admin only — the
    // org admin sees a read-only summary via /admin/clients).
    if (segments[0] === "super" && segments[1] === "clients" && !segments[2]) {
      if (method === "GET") return (mockApi as any).superAdmin.clients() as T;
      if (method === "PATCH") return (mockApi as any).superAdmin.saveClient(body) as T;
      if (method === "POST") return (mockApi as any).superAdmin.clientCreateSuper(body) as T;
      if (method === "PUT") return (mockApi as any).superAdmin.clientUpdateSuper(body) as T;
    }

    // /admin/overview — org-wide stats + recent activity feed
    if (segments[0] === "admin" && segments[1] === "overview" && method === "GET") {
      return (mockApi as any).admin.overview() as T;
    }
    // /admin/users (list + create)
    if (segments[0] === "admin" && segments[1] === "users" && !segments[2]) {
      if (method === "GET") return (mockApi as any).admin.listUsers() as T;
      if (method === "POST") return (mockApi as any).admin.createUser(body) as T;
    }
    // /admin/users/:email/active (PATCH — activate / deactivate)
    if (segments[0] === "admin" && segments[1] === "users" && segments[3] === "active" && method === "PATCH") {
      return (mockApi as any).admin.setUserActive(decodeURIComponent(segments[2]), !!body.is_active) as T;
    }
    // v127 — TEAM DIRECTORY POWERS: password reset / revoke authorization /
    // secondary admin (all under /admin/users/:email/...) + the manager ←→
    // recruiter assignment board (/admin/team/assign).
    if (segments[0] === "admin" && segments[1] === "users" && segments[3] === "reset-password" && method === "POST") {
      return (mockApi as any).admin.userResetPassword(decodeURIComponent(segments[2])) as T;
    }
    if (segments[0] === "admin" && segments[1] === "users" && segments[3] === "revoke-auth" && method === "POST") {
      return (mockApi as any).admin.userRevokeAuth(decodeURIComponent(segments[2]), !!body.restore) as T;
    }
    if (segments[0] === "admin" && segments[1] === "users" && segments[3] === "secondary-admin" && method === "PATCH") {
      return (mockApi as any).admin.userSetSecondaryAdmin(decodeURIComponent(segments[2]), !!body.enabled) as T;
    }
    if (segments[0] === "admin" && segments[1] === "team" && segments[2] === "assign" && method === "PATCH") {
      return (mockApi as any).admin.teamAssignRecruiter(body.manager_id, body.recruiter_id, !!body.assign) as T;
    }
    // v133 — /admin/team/clients (PATCH — the manager's ASSIGNED CLIENTS: the
    // dialog saves the whole ticked set in one call; the row's GM-in-clients
    // tile reads the same weekly_gm the Assigned Clients board computes)
    if (segments[0] === "admin" && segments[1] === "team" && segments[2] === "clients" && method === "PATCH") {
      return (mockApi as any).admin.teamAssignClients(body.manager_id, body.client_ids || []) as T;
    }
    // v128 — /admin/users/targets (PATCH — the Team page's per-user settings:
    // recruiters GM/subs/placements/calls, managers their own GM/placements)
    // v133 — the BASIS rides along (weekly | monthly — "gm per month krna h")
    if (segments[0] === "admin" && segments[1] === "users" && segments[2] === "targets" && method === "PATCH") {
      return (mockApi as any).admin.userSetTargets(body.user_id, body.targets || {}, body.period) as T;
    }
    // v129 — /admin/users/permissions (PATCH — the Team page's per-person
    // permission override: what THIS manager / secondary admin can do)
    // v138 — `keys` (array) rides the tab-level grant: one save flips every
    // key the tab rides on (Jobs → view_jobs + create_job + edit_job)
    if (segments[0] === "admin" && segments[1] === "users" && segments[2] === "permissions" && method === "PATCH") {
      return (mockApi as any).admin.userSetPermission(body.user_id, body.keys || body.key, !!body.enabled) as T;
    }
    // v134 — /admin/targets/basis (PATCH — the page-level Weekly/Monthly
    // switch beside Add member: flips EVERY target-carrying user's basis)
    if (segments[0] === "admin" && segments[1] === "targets" && segments[2] === "basis" && method === "PATCH") {
      return (mockApi as any).admin.targetsSetBasis(body.period) as T;
    }
    // ==================== v95 — CLIENTS: PRODUCTION CRUD ====================
    // /admin/clients — GET: per-client rollup + coversheet + record fields.
    // POST / PATCH / DELETE: add / edit (rename cascades) / delete a client.
    if (segments[0] === "admin" && segments[1] === "clients" && segments[2] === "coversheet") {
      if (method === "POST") return (mockApi as any).admin.clientSetCoversheet(body) as T;
      if (method === "DELETE") return (mockApi as any).admin.clientRemoveCoversheet(body) as T;
    }
    // /admin/clients/coversheet-files — v97: multi-page coversheet rewrite
    if (segments[0] === "admin" && segments[1] === "clients" && segments[2] === "coversheet-files" && method === "POST") {
      return (mockApi as any).admin.clientSetCoversheetFiles(body) as T;
    }
    // /admin/clients/feeds — v99: job-feed config (attach/edit/detach) + the
    // sync flow (preview → import). Manual add/excel uses the v98 dialog.
    if (segments[0] === "admin" && segments[1] === "clients" && segments[2] === "feeds") {
      if (!segments[3] && method === "POST") return (mockApi as any).admin.clientSaveFeeds(body) as T;
      if (segments[3] === "preview" && method === "POST") return (mockApi as any).admin.clientFeedPreview(body) as T;
      if (segments[3] === "import" && method === "POST") return (mockApi as any).admin.clientFeedImport(body) as T;
    }
    // /admin/clients/sources — v104: the sandbox ingestion source endpoints
    // (source test / test import / file plan / mapping save / file import /
    // email simulate) — every route goes through the SHARED pipeline
    if (segments[0] === "admin" && segments[1] === "clients" && segments[2] === "sources") {
      if (segments[3] === "test" && method === "POST") return (mockApi as any).admin.clientSourceTest(body) as T;
      if (segments[3] === "test-import" && method === "POST") return (mockApi as any).admin.clientSourceTestImport(body) as T;
      if (segments[3] === "file-plan" && method === "POST") return (mockApi as any).admin.clientFilePlan(body) as T;
      if (segments[3] === "file-mapping" && method === "POST") return (mockApi as any).admin.clientFileMappingSave(body) as T;
      if (segments[3] === "file-import" && method === "POST") return (mockApi as any).admin.clientFileImport(body) as T;
      if (segments[3] === "email-simulate" && method === "POST") return (mockApi as any).admin.clientEmailSimulate(body) as T;
    }
    // /super/ingestion/notifications — v104: the Super Admin sandbox notification center
    if (segments[0] === "super" && segments[1] === "ingestion" && segments[2] === "notifications") {
      if (!segments[3] && method === "GET") return (mockApi as any).superAdmin.ingestionNotifications() as T;
      if (segments[3] === "resolve" && method === "POST") return (mockApi as any).superAdmin.ingestionNotificationResolve(body) as T;
    }
    if (segments[0] === "super" && segments[1] === "ingestion" && segments[2] === "mappings" && method === "POST") {
      return (mockApi as any).superAdmin.ingestionMappings(body) as T;
    }
    // /super/ingestion/import-history — v108: the org's import-run history
    // (org management page → Import history & health tab)
    if (segments[0] === "super" && segments[1] === "ingestion" && segments[2] === "import-history" && method === "GET") {
      return (mockApi as any).superAdmin.ingestionHistory({ org_id: params.org_id, client: params.client, limit: params.limit ? Number(params.limit) : undefined }) as T;
    }
    // /admin/ingestion/import-history — v108: the Agency Admin's recent
    // imports (own org only — the org filter is enforced in the mock API)
    if (segments[0] === "admin" && segments[1] === "ingestion" && segments[2] === "import-history" && method === "GET") {
      return (mockApi as any).admin.ingestionHistory({ client: params.client, limit: params.limit ? Number(params.limit) : undefined }) as T;
    }
    // /admin/email/* — v110 PHASE 1: EMAIL INTEGRATION AUTOMATION (the
    // Agency Admin's own org only — the org pin is enforced in the mock API)
    if (segments[0] === "admin" && segments[1] === "email") {
      const em = (mockApi as any).admin;
      if (segments[2] === "sources" && !segments[3] && method === "GET") return em.emailSources({}) as T;
      if (segments[2] === "source" && !segments[3] && method === "GET") return em.emailSourceGet({ client: params.client }) as T;
      if (segments[2] === "source" && !segments[3] && method === "POST") return em.emailSourceSave(body) as T;
      if (segments[2] === "source" && segments[3] === "connect" && method === "POST") return em.emailSourceConnect(body) as T;
      if (segments[2] === "source" && segments[3] === "disconnect" && method === "POST") return em.emailSourceDisconnect(body) as T;
      if (segments[2] === "source" && segments[3] === "expire-token" && method === "POST") return em.emailSourceExpireToken(body) as T;
      if (segments[2] === "source" && segments[3] === "push-state" && method === "POST") return em.emailSourcePushState(body) as T;
      if (segments[2] === "source" && segments[3] === "schedule" && method === "POST") return em.emailSourceSchedule(body) as T;
      if (segments[2] === "forwarding" && segments[3] === "init" && method === "POST") return em.emailForwardingInit(body) as T;
      if (segments[2] === "forwarding" && segments[3] === "verify" && method === "POST") return em.emailForwardingVerify(body) as T;
      if (segments[2] === "approve-sender" && method === "POST") return em.emailApproveSender(body) as T;
      if (segments[2] === "simulate" && method === "POST") return em.emailSimulateIncoming(body) as T;
      if (segments[2] === "messages" && segments[3] === "process" && method === "POST") return em.emailProcessMessage(body) as T;
      if (segments[2] === "messages" && segments[3] === "approve-mapping" && method === "POST") return em.emailApproveMapping(body) as T;
      if (segments[2] === "sync" && method === "POST") return em.emailSyncNow(body) as T;
      if (segments[2] === "history" && method === "GET") return em.emailHistory({ client: params.client, limit: params.limit ? Number(params.limit) : undefined }) as T;
      if (segments[2] === "tests" && method === "POST") return em.emailRunTests(body) as T;
    }
    // /super/email/* — v110: the SAME email endpoints for the platform console
    // (org_id is passed explicitly and enforced server-side)
    if (segments[0] === "super" && segments[1] === "email") {
      const em = (mockApi as any).superAdmin;
      if (segments[2] === "sources" && !segments[3] && method === "GET") return em.emailSources({ org_id: params.org_id }) as T;
      if (segments[2] === "source" && !segments[3] && method === "GET") return em.emailSourceGet({ client: params.client, org_id: params.org_id }) as T;
      if (segments[2] === "source" && !segments[3] && method === "POST") return em.emailSourceSave(body) as T;
      if (segments[2] === "source" && segments[3] === "connect" && method === "POST") return em.emailSourceConnect(body) as T;
      if (segments[2] === "source" && segments[3] === "disconnect" && method === "POST") return em.emailSourceDisconnect(body) as T;
      if (segments[2] === "source" && segments[3] === "expire-token" && method === "POST") return em.emailSourceExpireToken(body) as T;
      if (segments[2] === "source" && segments[3] === "push-state" && method === "POST") return em.emailSourcePushState(body) as T;
      if (segments[2] === "source" && segments[3] === "schedule" && method === "POST") return em.emailSourceSchedule(body) as T;
      if (segments[2] === "forwarding" && segments[3] === "init" && method === "POST") return em.emailForwardingInit(body) as T;
      if (segments[2] === "forwarding" && segments[3] === "verify" && method === "POST") return em.emailForwardingVerify(body) as T;
      if (segments[2] === "approve-sender" && method === "POST") return em.emailApproveSender(body) as T;
      if (segments[2] === "simulate" && method === "POST") return em.emailSimulateIncoming(body) as T;
      if (segments[2] === "messages" && segments[3] === "process" && method === "POST") return em.emailProcessMessage(body) as T;
      if (segments[2] === "messages" && segments[3] === "approve-mapping" && method === "POST") return em.emailApproveMapping(body) as T;
      if (segments[2] === "sync" && method === "POST") return em.emailSyncNow(body) as T;
      if (segments[2] === "history" && method === "GET") return em.emailHistory({ client: params.client, limit: params.limit ? Number(params.limit) : undefined }) as T;
      if (segments[2] === "tests" && method === "POST") return em.emailRunTests(body) as T;
    }
    if (segments[0] === "admin" && segments[1] === "clients" && !segments[2]) {
      if (method === "GET") return (mockApi as any).admin.clients() as T;
      if (method === "POST") return (mockApi as any).admin.clientCreate(body) as T;
      if (method === "PATCH") return (mockApi as any).admin.clientUpdate(body) as T;
      if (method === "DELETE") return (mockApi as any).admin.clientDelete(body) as T;
    }
    // ==================== v87 — ADMIN: REPORTS / PERMISSIONS / VMS / DEAL SHEETS ====================
    // /admin/reports — org-wide performance report (read-only)
    // v142 — the period + filter params flow through to the endpoint
    // (server-side enforcement — the UI cannot widen its own lens)
    if (segments[0] === "admin" && segments[1] === "reports" && method === "GET") {
      return (mockApi as any).admin.reports(params) as T;
    }
    // /admin/permissions — role permission matrix (GET + PATCH toggle + POST reset)
    if (segments[0] === "admin" && segments[1] === "permissions" && !segments[2]) {
      if (method === "GET") return (mockApi as any).admin.permissions() as T;
      if (method === "PATCH") return (mockApi as any).admin.setPermission(body.role, body.key, !!body.enabled) as T;
      if (method === "POST") return (mockApi as any).admin.resetPermissions() as T;
    }
    // /deal-sheets — v148 standalone deal-sheet records: the profitability
    // builder saves FULL Sections A–F snapshots (create → edit → submit →
    // approve/reject → delete). The MSP + the results are resolved and
    // computed server-side; the body never carries them.
    if (segments[0] === "deal-sheets" && !segments[1] && method === "POST") {
      return (mockApi as any).admin.dealSheetCreate(body) as T;
    }
    if (segments[0] === "deal-sheets" && segments[1] && !segments[2]) {
      if (method === "PATCH") return (mockApi as any).admin.dealSheetUpdate(segments[1], body) as T;
      if (method === "DELETE") return (mockApi as any).admin.dealSheetDelete(segments[1]) as T;
    }
    if (segments[0] === "deal-sheets" && segments[1] && segments[2] === "submit" && method === "POST") {
      return (mockApi as any).admin.dealSheetSubmit(segments[1]) as T;
    }
    if (segments[0] === "deal-sheets" && segments[1] && segments[2] === "decision" && method === "POST") {
      return (mockApi as any).admin.dealSheetDecide(segments[1], body) as T;
    }
    // /admin/deal-sheets — every deal sheet on active submissions + totals
    if (segments[0] === "admin" && segments[1] === "deal-sheets" && method === "GET") {
      return (mockApi as any).admin.dealSheets() as T;
    }
    // /admin/audit — v88: who did what & when (admin console Audit Log page)
    if (segments[0] === "admin" && segments[1] === "audit" && method === "GET") {
      return (mockApi as any).admin.audit() as T;
    }
    // /admin/announcements — v167: the platform owner's notices for this org
    if (segments[0] === "admin" && segments[1] === "announcements" && method === "GET") {
      return (mockApi as any).admin.announcements() as T;
    }
    // /admin/billing — v90: org subscription, payment method, usage & invoices (GET)
    // + plan/cycle switch (POST /admin/billing/plan) + card update (POST /admin/billing/payment-method)
    if (segments[0] === "admin" && segments[1] === "billing" && segments[2] === "plan" && method === "POST") {
      return (mockApi as any).admin.setBillingPlan(body) as T;
    }
    if (segments[0] === "admin" && segments[1] === "billing" && segments[2] === "payment-method" && method === "POST") {
      return (mockApi as any).admin.setPaymentMethod(body) as T;
    }
    if (segments[0] === "admin" && segments[1] === "billing" && !segments[2] && method === "GET") {
      return (mockApi as any).admin.billing() as T;
    }

    // v91 — /admin/pipeline — ORG-WIDE pipeline for the admin console Pipeline
    // page (every active submission grouped by the 7 stages). ADDITIVE — the
    // recruiter's scoped /submissions/pipeline route above is untouched.
    if (segments[0] === "admin" && segments[1] === "pipeline" && method === "GET") {
      return (mockApi as any).admin.pipeline() as T;
    }

    // v115 — /admin/tasks — ORG-WIDE task groups + AI recommendations for the
    // admin dashboard's Task + AI panel (the manager's /manager/tasks, scoped
    // to EVERY org recruiter). ADDITIVE.
    if (segments[0] === "admin" && segments[1] === "tasks" && method === "GET") {
      return (mockApi as any).admin.tasks() as T;
    }
    // v115 — /admin/client-snapshot — the org-wide Assigned Clients board data
    // (the manager's dashboard.assigned_clients, whole book of business). ADDITIVE.
    if (segments[0] === "admin" && segments[1] === "client-snapshot" && method === "GET") {
      return (mockApi as any).admin.clientSnapshot() as T;
    }

    throw new ApiError(404, `Mock route not found: ${method} ${path}`);
  } catch (e: any) {
    if (e instanceof ApiError) throw e;
    if (e.status) throw new ApiError(e.status, e.detail || "Mock error");
    throw new ApiError(500, e.message || "Mock error");
  }
}

// Type definitions for API responses
export interface CandidateFile {
  id: string;
  file_name: string;
  kind: string;
  uploaded_by?: string | null;
  created_at: string;
  note?: string | null;
  cert_type?: string | null;
  license_number?: string | null;
}

export interface CandidateContactLog {
  id: string;
  method: string;
  outcome: string | null;
  note: string | null;
  meta?: string | null;
  user_name: string;
  created_at: string;
}

export interface Candidate {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string | null;
  /** v48 — "everyone" | "team_only" (manager-created candidates can be team-only) */
  visibility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  /** What the candidate is looking for — Permanent / Travel / Per Diem */
  looking_for?: string | null;
  /** Second specialty (optional) — shown on profile + applied in Matching */
  secondary_specialty?: string | null;
  years_experience?: number | null;
  location?: string | null;
  address?: string | null;
  state?: string | null;
  zipcode?: string | null;
  country?: string | null;
  city?: string | null;
  employment_status?: string | null;
  certificates?: string[];
  referral_name?: string | null;
  available_in?: string | null;
  availability: string;
  preferred_communication?: string | null;
  requested_time_off?: { from: string; to: string; note?: string | null }[] | null;
  status: string;
  source?: string | null;
  job_types?: string | null;
  notes?: string | null;
  skills?: string[];
  date_of_birth?: string | null;
  // Document flags
  has_resume?: boolean;
  has_ssn?: boolean;
  ssn_last_four?: string | null;
  ssn_full?: boolean;
  ssn_full_value?: string | null;
  has_dl?: boolean;
  dl_expiry?: string | null;
  has_covid?: boolean;
  has_certificate?: boolean;
  cert_expiry?: string | null;
  has_license?: boolean;
  license_expiry?: string | null;
  has_references?: boolean;
  has_skill_checklist: boolean;
  ai_highlights?: string | null;
  highlights_data?: string | null;
  experience_data?: string | null;
  references_data?: string | null;
  education_data?: string | null;
  // Ownership
  assigned_recruiter_id?: string | null;
  assigned_recruiter_name?: string | null;
  last_contacted_at?: string | null;
  last_contact_method?: string | null;
  last_responded_at?: string | null;
  profile_updated_at?: string | null;
  preferred_contact?: string | null;
  preferred_location?: string | null;
  profile_completion?: number;
  created_by?: string | null;
  organization_id: string;
  created_at?: string;
  updated_at?: string;
  // Related
  contact_logs?: CandidateContactLog[];
  files?: CandidateFile[];
  submissions?: CandidateSubmission[];
  activities?: CandidateActivity[];
}

export interface ContactLog {
  id: string;
  method: string;
  outcome: string | null;
  note: string | null;
  meta?: string | null;
  user_name: string;
  created_at: string;
  important?: boolean;
}

export interface LastSubmission {
  submission_id: string;
  job_id: string;
  internal_job_id?: number | null;
  job_title: string;
  facility?: string | null;
  stage: string;
  stage_label?: string;
  created_at: string;
}

export interface CandidateListItem {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string | null;
  profession?: string | null;
  specialty?: string | null;
  looking_for?: string | null;
  secondary_specialty?: string | null;
  years_experience?: number | null;
  location?: string | null;
  state?: string | null;
  available_in?: string | null;
  availability: string;
  preferred_communication?: string | null;
  status: string;
  source?: string | null;
  job_types?: string | null;
  assigned_recruiter_id?: string | null;
  assigned_recruiter_name?: string | null;
  /** Position in the recruiter's funnel (#1 = first entered) — funnel list only. */
  funnel_no?: number | null;
  funnel_added_at?: string | null;
  has_resume?: boolean;
  last_submission?: LastSubmission | null;
  last_contacted_at?: string | null;
  last_contact_method?: string | null;
  last_responded_at?: string | null;
  profile_updated_at?: string | null;
  preferred_contact?: string | null;
  preferred_location?: string | null;
  profile_completion: number;
  updated_at: string;
  contact_logs?: ContactLog[];
  created_by?: string | null;
  created_at: string;
}

export interface Job {
  id: string;
  /** v100 — the JOB ID shown in the jobs list (the client's own ID when provided) */
  internal_job_id?: number | null;
  title: string;
  client?: string | null;
  client_id?: string | null;
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  description?: string | null;
  location?: string | null;
  state?: string | null;
  // v49 — typed location detail + multi-client (manager Add Job)
  city?: string | null;
  zipcode?: string | null;
  country?: string | null;
  clients?: string[] | null;
  employment_type: string;
  shift?: string | null;
  shift_time?: string | null;
  shift_pattern?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  guaranteed_hours?: number | null;
  weekly_pay?: number | null;
  bill_rate?: number | null;
  duration?: string | null;
  openings: number;
  required_experience_years?: number | null;
  status: string;
  /** v94 — hot job flag (form toggle + "Hot Job" chip in the jobs table) */
  is_hot?: boolean | null;
  skills?: string[];
  organization_id: string;
  // v48 — job assignment (manager → recruiters)
  assigned_to?: string[];
  assigned_names?: string[];
  // v178 — freelancer market share (manager-only publish; slots + range)
  network_visible?: boolean;
  network_commission?: string;
  network_slots?: number;
  slots_taken?: number;
  weekly_pay_min?: string | null;
  weekly_pay_max?: string | null;
  // v179 — payout promise + point of contact (dialog prefill on update)
  market_payout?: string | null;
  market_poc_name?: string | null;
  market_poc_phone?: string | null;
  market_poc_email?: string | null;
  calculation_inputs?: Record<string, unknown> | null;
  calculation_results?: Record<string, unknown> | null;
  submissions?: JobSubmission[];
  activities?: CandidateActivity[];
  submission_count?: number;
  created_at?: string;
}

export interface JobListItem {
  id: string;
  title: string;
  client?: string | null;
  client_id?: string | null;
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  location?: string | null;
  state?: string | null;
  // v49 — typed location detail + multi-client (manager Add Job)
  city?: string | null;
  zipcode?: string | null;
  country?: string | null;
  clients?: string[] | null;
  employment_type: string;
  shift?: string | null;
  shift_time?: string | null;
  shift_pattern?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  guaranteed_hours?: number | null;
  weekly_pay?: number | null;
  bill_rate?: number | null;
  duration?: string | null;
  openings: number;
  required_experience_years?: number | null;
  status: string;
  /** v94 — hot job flag: renders a "Hot Job" chip + assigned recruiter under the status badge */
  is_hot?: boolean | null;
  /** v109 — Posted Date from the client's sheet/feed (shown under the Job ID) */
  posted_at?: string | null;
  internal_job_id?: number | null;
  description?: string | null;
  submission_count?: number;
  // v48 — job assignment (manager → recruiters)
  assigned_to?: string[];
  assigned_names?: string[];
  // v178 — freelancer market share (manager-only publish; slots + range)
  network_visible?: boolean;
  network_commission?: string;
  network_slots?: number;
  slots_taken?: number;
  weekly_pay_min?: string | null;
  weekly_pay_max?: string | null;
  // v179 — payout promise + point of contact (dialog prefill on update)
  market_payout?: string | null;
  market_poc_name?: string | null;
  market_poc_phone?: string | null;
  market_poc_email?: string | null;
  created_at: string;
  updated_at: string;
}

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
  /** v154 — the orientation setup rides every saved sheet (all surfaces show
   *  it; the see-profile edit form edits the hours). */
  orientation_hours?: number;
  orientation_pay_rate?: number | null;
  orientation_pay_mode?: "w2" | "custom";
  weekly_w2: number;
  weekly_travel: number;
  weekly_gross_pay: number;
  gross_profit: number;
  actual_gm: number;
  target_gm: number;
  take_home: number;
}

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
  notes?: string | null;
  internal_job_id?: number | null;
  activity_notes?: {
    id: string;
    note: string;
    user_name: string;
    user_role: string;
    created_at: string;
    /** v75 — typed notes render a label on the timeline: change_request →
     *  "Requested change in submittal packet", client_feedback → "Client feedback",
     *  offer_accepted → "Offer accepted", rejection → the rejection reason note. */
    note_type?: string | null;
  }[];
  // Deal sheet frozen at submission + audit trail of later edits
  deal_sheet?: DealSheetSnapshot | null;
  deal_sheet_saved_by?: string | null;
  deal_sheet_saved_at?: string | null;
  deal_sheet_changes?: DealSheetChange[];
  last_activity_at: string | null;
  created_at: string;
  updated_at: string;
  candidate_name?: string;
  candidate_specialty?: string | null;
  candidate_location?: string | null;
  job_title?: string;
  client?: string | null;
  // v82 — the job's FACILITY (hospital name — the tile shows this, NOT the
  // client) + the job's profession / specialty for the tile's job-info line
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  // v69 — the client's VMS id (rendered stacked under the client name) + the
  // candidate's source / availability (the stage-list filter rows mirror the funnel)
  client_id?: string | null;
  source?: string | null;
  availability?: string | null;
  job_location?: string | null;
  // Job's start / end date — shown in expanded view
  start_date?: string | null;
  end_date?: string | null;
  // Placement lifecycle once PLACED — first_day / extension / terminated / end_soon /
  // completed / rebook (drives the submission tile's journey tracker on the profile)
  placement_stage?: string | null;
}

/** The Submitted page row — a submission + its stage category + candidate contact info.
 *  category = the 6-stage pipeline; status = the Status column (follow up — NO timing). */
export interface SubmissionListItem extends Submission {
  category: "internally_submitted" | "externally_submitted" | "client_feedback" | "interview" | "offer" | "rejected";
  status: "client_responded" | "follow_up" | "new";
  client_responded: boolean;
  age_days: number;
  email: string | null;
  phone: string | null;
  profession: string | null;
  state: string | null;
  in_funnel: boolean;
  /** v72 — facility name + zip so the Job cell shows facility / location+zip */
  facility?: string | null;
  job_zipcode?: string | null;
  /** v51 — team mode (manager): whose candidate this is */
  assigned_recruiter_id?: string | null;
  assigned_recruiter_name?: string | null;
  /** v76 — the candidate's MERGED submittal packet PDF (Travel Candidate Profile
   *  + resume + references + skills checklist) served from /packets — the
   *  View Packet button opens it in-app. v77 — overridden by the recruiter's
   *  uploaded file after a Request changes → Update Packet cycle. */
  packet_url?: string | null;
  /** v77 — the manager "Requested changes" on this submittal packet: the
   *  recruiter's Submitted page shows the Update Packet button on this row. */
  change_requested?: boolean;
  /** v77 — file name of the recruiter-updated packet (after Update Packet). */
  packet_file_name?: string | null;
}

/** Response of /submissions/submitted-list — rows + per-stage counts + filter options. */
export interface SubmittedListResponse extends Paginated<SubmissionListItem> {
  counts: {
    all: number;
    internally_submitted: number;
    externally_submitted: number;
    client_feedback: number;
    interview: number;
    offer: number;
    rejected: number;
  };
  filter_options?: {
    professions: string[];
    specialties: string[];
    states: string[];
    clients?: string[];
  };
}

/** Row of /submissions/onboarding-list — a placed submission whose start date is ahead. */
export interface OnboardingListItem extends Submission {
  onboarding_category: "started_onboarding" | "bg_drug" | "license_verification" | "not_responding" | "start_delayed" | "ready_to_start";
  days_to_start: number;
  compliance_pct: number;
  due_date: string | null;
  fdi_status: string;
  email: string | null;
  phone: string | null;
  profession: string | null;
  state: string | null;
  in_funnel: boolean;
  /** v72 — facility name + zip so the Job cell shows facility / location+zip */
  facility?: string | null;
  job_zipcode?: string | null;
  /** v51 — team mode (manager): whose candidate this is */
  assigned_recruiter_id?: string | null;
  assigned_recruiter_name?: string | null;
}

/** Response of /submissions/onboarding-list — rows + per-stage counts + filter options. */
export interface OnboardingListResponse extends Paginated<OnboardingListItem> {
  counts: {
    all: number;
    started_onboarding: number;
    bg_drug: number;
    license_verification: number;
    not_responding: number;
    start_delayed: number;
    ready_to_start: number;
  };
  filter_options?: {
    professions: string[];
    specialties: string[];
    states: string[];
    clients?: string[];
  };
}

/** Row of /submissions/placement-list — a placed submission already ON ASSIGNMENT.
 *  6 stages: first_day → extension → terminated / end_soon → completed → rebook. */
export interface PlacementListItem extends Submission {
  placement_category: "first_day" | "extension" | "terminated" | "end_soon" | "completed" | "rebook";
  days_to_end: number | null;
  days_since_start: number | null;
  gm_hr: number | null;
  /** Extension column: none → requested (recruiter sent, button disabled) → approved (client OK) */
  extension_status: "none" | "requested" | "approved";
  extension_requested: boolean;
  /** Terminated / Completed rows — days left on the candidate's 30-day Inactive
   *  timeline in the funnel (the placement record vanishes when it hits 0). */
  funnel_inactive_days_left: number | null;
  email: string | null;
  phone: string | null;
  profession: string | null;
  state: string | null;
  in_funnel: boolean;
  /** v72 — facility name + zip so the Job cell shows facility / location+zip */
  facility?: string | null;
  job_zipcode?: string | null;
  /** v51 — team mode (manager): whose candidate this is */
  assigned_recruiter_id?: string | null;
  assigned_recruiter_name?: string | null;
}

/** Response of /submissions/placement-list — rows + per-stage counts + filter options
 *  + the Total GM rollup (sum of GM $/hr and the estimated weekly GM across the
 *  currently filtered placements — the recruiter's money number at the top of the page). */
export interface PlacementListResponse extends Paginated<PlacementListItem> {
  counts: {
    all: number;
    first_day: number;
    extension: number;
    terminated: number;
    end_soon: number;
    completed: number;
    rebook: number;
  };
  total_gm_hr: number | null;
  total_weekly_gm: number | null;
  filter_options?: {
    professions: string[];
    specialties: string[];
    states: string[];
    clients?: string[];
  };
}

/** Merged per-candidate timeline entry — created, outreach, submissions. */
export interface CandidateTimelineActivity {
  id: string;
  type: string;
  title: string;
  description?: string | null;
  user_name: string | null;
  user_role?: string | null;
  created_at: string;
  submission_id?: string | null;
  internal_job_id?: number | null;
  latest_stage?: string | null;
  important?: boolean;
  /** v42 — note category (internally_submitted | feedback | offer | rejected | …) */
  note_type?: string | null;
}

export interface PipelineColumn {
  stage: string;
  items: Submission[];
}

export interface PipelineOut {
  columns: PipelineColumn[];
}

export interface Activity {
  id: string;
  type: string;
  title: string;
  description?: string | null;
  candidate_id?: string | null;
  job_id?: string | null;
  submission_id?: string | null;
  user_id?: string | null;
  user_name?: string | null;
  created_at: string;
}

export interface CandidateSubmission {
  id: string;
  job_id: string;
  job_title: string;
  client: string | null;
  stage: string;
  status: string;
  submitted_date: string;
  last_activity_at: string | null;
}

export interface JobSubmission {
  id: string;
  candidate_id: string;
  candidate_name: string;
  candidate_specialty: string | null;
  stage: string;
  status: string;
  submitted_date: string;
  last_activity_at: string | null;
}

export interface CandidateActivity {
  id: string;
  type: string;
  title: string;
  description?: string | null;
  user_name?: string | null;
  created_at: string;
}

export interface DashboardData {
  kpis: {
    total_candidates: number;
    open_jobs: number;
    active_submissions: number;
    interviews: number;
    offers: number;
    placements: number;
  };
  recent_candidates: Array<{
    id: string;
    first_name: string;
    last_name: string;
    specialty: string | null;
    status: string;
    created_at: string;
  }>;
  recent_jobs: Array<{
    id: string;
    title: string;
    client: string | null;
    status: string;
    created_at: string;
  }>;
  recent_activities: Activity[];
}

export interface RecruiterDashboardData {
  tiles: {
    funnel: number;
    placement: number;
    onboarding: number;
  };
  urgent_tasks: Array<{
    id: string;
    type: string;
    title: string;
    description: string | null;
    candidate_id: string | null;
    candidate_name: string | null;
    created_at: string;
  }>;
  submitted_candidates: Array<{
    id: string;
    first_name: string;
    last_name: string;
    specialty: string | null;
    status: string;
    last_contacted_at: string | null;
    last_contact_method: string | null;
    submissions: Array<{
      id: string;
      job_title: string;
      client: string | null;
      stage: string;
      updated_at: string;
    }>;
  }>;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  description: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  job_id: string | null;
  created_at: string;
}

export interface SettingsData {
  organization: {
    id: string;
    name: string;
    slug: string;
    is_active: boolean;
    /** v156 — the Organization card extras (logo picture, website, LinkedIn) */
    website?: string;
    linkedin?: string;
    logo?: string;
  };
  feature_flags: Array<{
    key: string;
    description: string | null;
    enabled: boolean;
  }>;
  pipeline_stages: Array<{
    key: string;
    label: string;
  }>;
}