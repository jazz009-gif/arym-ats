/**
 * v142 — REPORTS MODULE ACCEPTANCE TESTS (mock-db level)
 *
 * Covers the Reports upgrade the browser sandbox relies on:
 *   1. Access control — the tab gate (view_reports) and the server-side
 *      viewer scope (manager = assigned team).
 *   2. Period windows — Today / Weekly (Mon–Sun) / Monthly / Quarterly with
 *      an immediately preceding equivalent window, on LOCAL calendar math.
 *   3. No duplicate counting — recruiter rows, stage rows and the funnel all
 *      reconcile to the same submission base; placements stay parity-true
 *      against the independent /admin/pipeline endpoint.
 *   4. Financial gating — when the EXISTING view_deal_sheets permission is
 *      off, money never leaves the API (rows stripped, totals zeroed, AI
 *      insights free of GM topics).
 *   5. Filters — client / stage narrowing is enforced server-side and the
 *      filtered lens still reconciles.
 *   6. Honesty — job source explicitly "not tracked", not_tracked list present.
 *
 * NOTE on environment: the tests shim a minimal `window.localStorage` BEFORE
 * importing mock-db so the permission matrix mirrors behave exactly like the
 * browser realm (same pattern as clients-module.test.ts).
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

let mockApi: any;

beforeAll(async () => {
  const db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
  mockApi.auth.login("admin@example.com", "x");
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");
const loginRecruiter = () => mockApi.auth.login("recruiter@example.com", "x");
const loginManager = () => mockApi.auth.login("manager@example.com", "x");
const loginSecondary = () => mockApi.auth.login("secondary@example.com", "x");

/** capture the thrown { status, detail } guard objects */
function statusOf(fn: () => unknown): { status?: number } {
  try {
    fn();
    return {};
  } catch (e: any) {
    return { status: e?.status };
  }
}

// ==================== 1. ACCESS CONTROL ====================

describe("v142 reports — access control & scope", () => {
  test("recruiter without the grant is refused (403)", () => {
    loginRecruiter();
    expect(statusOf(() => mockApi.admin.reports()).status).toBe(403);
  });

  test("manager with the default matrix is refused (403)", () => {
    loginManager();
    expect(statusOf(() => mockApi.admin.reports()).status).toBe(403);
  });

  test("manager granted view_reports gets TEAM scope, server-side", () => {
    loginAdmin();
    mockApi.admin.setPermission("manager", "view_reports", true);
    loginManager();
    const r = mockApi.admin.reports();
    expect(r.scope_note).toContain("Team scope");
    const names = r.per_recruiter.map((x: any) => x.name);
    expect(names).toContain("Riya Recruiter");
    expect(names).toContain("Aarav Sharma");
    expect(names).toContain("Neha Kapoor");
    expect(names).not.toContain("Anita Desai"); // outside the team
    // back to a clean slate for the rest of the suite
    loginAdmin();
    mockApi.admin.resetPermissions();
    loginAdmin();
  });

  test("secondary admin passes the tab gate (delegated admin)", () => {
    loginSecondary();
    const r = mockApi.admin.reports();
    expect(r.scope_note).toBe("Org-wide");
    loginAdmin();
  });
});

// ==================== 2. PERIOD WINDOWS ====================

describe("v142 reports — period windows & comparisons", () => {
  test("all-time lens reproduces the v87 snapshot against /admin/pipeline", () => {
    loginAdmin();
    const r = mockApi.admin.reports();
    const p = mockApi.admin.pipeline();
    expect(r.funnel.submissions).toBe(p.totals.total);
    expect(r.funnel.placed).toBe(p.totals.placed);
    expect(r.period.key).toBe("all");
    expect(r.period.prev_label).toBeNull();
  });

  test("no duplicate counting: recruiter rows + stage rows reconcile to the funnel", () => {
    // v148 — bun runs every file in ONE process and other suites create
    // ADMIN-owned funnel probes: an admin-owned candidate rides the funnel
    // lens but NO per-recruiter row (the admin is not a directory recruiter).
    // The no-double-counting spec is therefore the DELTA through the real
    // flow: one fresh Riya-owned submission moves the funnel exactly +1 and
    // exactly ONE recruiter row +1 — never two rows, never zero. Stage rows
    // stay absolute: every active submission sits in exactly one stage (or
    // the rejection snapshot), whoever owns it.
    const before = mockApi.admin.reports();
    const sumBefore = before.per_recruiter.reduce((n: number, x: any) => n + x.submissions, 0);
    const jobs = mockApi.jobs.list({ status: "open", page_size: 5 }).items;
    expect(jobs.length).toBeGreaterThan(0);
    mockApi.auth.login("recruiter@example.com", "x");
    const c = mockApi.candidates.create({ first_name: "Recon", last_name: `Probe ${Date.now() % 100000}`, email: `recon.probe.${Date.now()}@test.local`, phone: "5550199", profession: "RN", specialty: "ICU" } as any);
    mockApi.submissions.create(c.id, jobs[0].id);
    loginAdmin();
    const after = mockApi.admin.reports();
    const sumAfter = after.per_recruiter.reduce((n: number, x: any) => n + x.submissions, 0);
    expect(sumAfter).toBe(sumBefore + 1);
    expect(after.funnel.submissions).toBe(before.funnel.submissions + 1);
    const stageSum = after.by_stage.reduce((n: number, x: any) => n + x.count, 0);
    expect(stageSum + after.pipeline.rejections.snapshot_count).toBe(after.funnel.submissions);
  });

  test("weekly window: Monday start + 7-day previous twin + cross-endpoint reconciliation", () => {
    const r = mockApi.admin.reports({ period: "weekly" });
    const start = new Date(r.period.start);
    expect(start.getDay()).toBe(1); // Monday
    const prevStart = new Date(r.period.prev_start);
    expect(Math.round((start.getTime() - prevStart.getTime()) / 86400000)).toBe(7);
    expect(r.period.prev_label).toBeTruthy();
    // every counted submission sits inside the window — cross-checked against
    // the INDEPENDENT pipeline endpoint (7 stage columns, submitted_at)
    const p = mockApi.admin.pipeline();
    const endMs = new Date(r.period.end).getTime();
    const inWin = (iso: string | null) => !!iso && new Date(iso).getTime() >= start.getTime() && new Date(iso).getTime() <= endMs;
    const pipeCount = p.columns.reduce((n: number, c: any) => n + c.items.filter((i: any) => inWin(i.submitted_at)).length, 0);
    expect(r.funnel.submissions).toBe(pipeCount + r.pipeline.rejections.period_count);
    // previous-period numbers exist for the comparison rows
    expect(r.totals.prev).not.toBeNull();
  });

  test("monthly window starts on the 1st; previous = last month", () => {
    const r = mockApi.admin.reports({ period: "monthly" });
    const start = new Date(r.period.start);
    expect(start.getDate()).toBe(1);
    const prevStart = new Date(r.period.prev_start);
    expect(prevStart.getMonth()).toBe((start.getMonth() + 11) % 12);
  });

  test("quarterly window starts on a quarter month (Jan/Apr/Jul/Oct)", () => {
    const r = mockApi.admin.reports({ period: "quarterly" });
    const start = new Date(r.period.start);
    expect(start.getMonth() % 3).toBe(0);
    const prevStart = new Date(r.period.prev_start);
    // the previous window is the full previous quarter (>= 89 days)
    expect(start.getTime() - prevStart.getTime()).toBeGreaterThanOrEqual(89 * 86400000);
  });

  test("today window = local midnight; bounded submissions only", () => {
    const r = mockApi.admin.reports({ period: "today" });
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    expect(new Date(r.period.start).getTime()).toBe(midnight.getTime());
    // today's base is a subset of the all-time base (never mixed lenses)
    const all = mockApi.admin.reports();
    expect(r.funnel.submissions).toBeLessThanOrEqual(all.funnel.submissions);
  });
});

// ==================== 3. FINANCIAL GATING ====================

describe("v142 reports — financial permission gating", () => {
  test("admin sees financials with the honest disclaimer", () => {
    loginAdmin();
    const r = mockApi.admin.reports();
    expect(r.financials_allowed).toBe(true);
    expect(r.financial.allowed).toBe(true);
    expect(r.financial.disclaimer).toContain("NOT net profit");
    expect(Array.isArray(r.financial.by_client)).toBe(true);
    expect(Array.isArray(r.financial.by_recruiter)).toBe(true);
    expect(Array.isArray(r.financial.by_manager)).toBe(true);
  });

  test("secondary admin with Deal Sheets OFF gets money stripped SERVER-side", () => {
    loginAdmin();
    mockApi.admin.setPermission("secondary_admin", "view_deal_sheets", false);
    loginSecondary();
    const r = mockApi.admin.reports();
    expect(r.financials_allowed).toBe(false);
    expect(r.financial.allowed).toBe(false);
    expect(r.financial.note).toContain("restricted");
    // rows carry no money keys at all
    expect(r.per_recruiter.every((x: any) => x.gm_profit === undefined)).toBe(true);
    expect(r.per_client.every((x: any) => x.weekly_gm === undefined)).toBe(true);
    // shared totals zeroed (shape preserved for older consumers)
    expect(r.totals.gm_profit).toBe(0);
    expect(r.totals.gross_spread_saved).toBe(0);
    // AI insights never leak GM topics either
    r.ai_insights.forEach((i: any) => {
      expect(String(`${i.title} ${i.detail}`)).not.toMatch(/GM|margin|financial/i);
    });
    loginAdmin();
    mockApi.admin.resetPermissions();
    loginAdmin();
  });
});

// ==================== 4. FILTERS & SECTIONS ====================

describe("v142 reports — filters & honest sections", () => {
  test("client filter narrows the lens server-side and still reconciles", () => {
    loginAdmin();
    // pick the client FROM a real open job so the probe below lands on it
    const job = mockApi.jobs.list({ status: "open", page_size: 200 }).items.find((j: any) => j.client);
    expect(job).toBeTruthy();
    const client = job.client;
    const all = mockApi.admin.reports();
    const filtered = mockApi.admin.reports({ period: "all", client });
    expect(filtered.filters_used.client).toBe(client);
    expect(filtered.funnel.submissions).toBeLessThanOrEqual(all.funnel.submissions);
    // v148 — the reconciliation is the DELTA through the real flow (same
    // reasoning as the funnel reconcile above): a fresh Riya submission on a
    // job of THIS client moves the filtered funnel +1 and exactly one
    // recruiter row +1 — admin-owned probes from other suites sit outside
    // the recruiter directory by design, so absolute equality would depend
    // on file order.
    const sumBefore = filtered.per_recruiter.reduce((n: number, x: any) => n + x.submissions, 0);
    const funnelBefore = filtered.funnel.submissions;
    mockApi.auth.login("recruiter@example.com", "x");
    const c = mockApi.candidates.create({ first_name: "Client Lens", last_name: `Probe ${Date.now() % 100000}`, email: `client.lens.${Date.now()}@test.local`, phone: "5550188", profession: "RN", specialty: "ICU" } as any);
    mockApi.submissions.create(c.id, job.id);
    loginAdmin();
    const after = mockApi.admin.reports({ period: "all", client });
    const sumAfter = after.per_recruiter.reduce((n: number, x: any) => n + x.submissions, 0);
    expect(after.funnel.submissions).toBe(funnelBefore + 1);
    expect(sumAfter).toBe(sumBefore + 1);
  });

  test("stage filter narrows submissions to that stage", () => {
    const all = mockApi.admin.reports();
    const filtered = mockApi.admin.reports({ period: "all", stage: "PLACED" });
    expect(filtered.filters_used.stage).toBe("PLACED");
    expect(filtered.funnel.submissions).toBe(all.funnel.placed);
  });

  test("new sections exist: jobs / pipeline / activity / managers / AI", () => {
    const r = mockApi.admin.reports();
    expect(r.jobs.source_breakdown.tracked).toBe(false); // honest — no per-job source yet
    expect(r.pipeline.stages.length).toBe(7);
    expect(r.pipeline.pending_approvals).toBeGreaterThanOrEqual(0);
    expect(r.managers.length).toBeGreaterThan(0);
    expect(r.managers[0].members.length).toBeGreaterThan(0);
    expect(r.activity.per_user.length).toBeGreaterThan(0);
    // v146 — per_user now covers the WHOLE bench ("sabki activities dikhani h":
    // admin / secondary / employee rows included); activity_vs_outcome stays
    // the working-recruiter lens, so every outcome row must still appear there
    expect(r.activity.activity_vs_outcome.length).toBeLessThanOrEqual(r.activity.per_user.length);
    const v146PerUserIds = new Set(r.activity.per_user.map((u: any) => u.id));
    r.activity.activity_vs_outcome.forEach((o: any) => expect(v146PerUserIds.has(o.id)).toBe(true));
    expect(Array.isArray(r.ai_insights)).toBe(true);
    r.ai_insights.forEach((i: any) => {
      expect(i.severity).toBeGreaterThanOrEqual(1);
      expect(i.severity).toBeLessThanOrEqual(3);
      expect(String(i.title).length).toBeGreaterThan(0);
      expect(String(i.metric).length).toBeGreaterThan(0);
    });
  });

  test("not-tracked list is present and explicit (never invent metrics)", () => {
    const r = mockApi.admin.reports();
    expect(r.not_tracked.length).toBeGreaterThanOrEqual(5);
    const joined = r.not_tracked.join(" ");
    expect(joined).toContain("Job source");
    expect(joined).toContain("Qualified");
    expect(joined).toContain("Stage-entry timestamps");
  });

  test("recruiter targets ride the existing target records (scaled to the window)", () => {
    const weekly = mockApi.admin.reports({ period: "weekly" });
    const riya = weekly.per_recruiter.find((x: any) => x.name === "Riya Recruiter");
    expect(riya).toBeTruthy();
    expect(riya.targets).toBeTruthy();
    expect(riya.targets.basis).toBe("weekly");
    // Riya's weekly GM target is 12 ($K) — prorated over the elapsed window days
    // (a mid-week report shows a partial target, never the full week's number)
    const expectedGm = Math.round(12 * (riya.targets.period_days / 7) * 10) / 10;
    expect(riya.targets.gm_k).toBe(expectedGm);
    expect(riya.targets.period_days).toBeGreaterThanOrEqual(1);
    // today carries a prorated slice of the weekly target too (1 day ≈ 12/7 K)
    const today = mockApi.admin.reports({ period: "today" });
    const riyaToday = today.per_recruiter.find((x: any) => x.name === "Riya Recruiter");
    expect(riyaToday.targets.gm_k).toBeCloseTo(12 / 7, 1);
  });
});
