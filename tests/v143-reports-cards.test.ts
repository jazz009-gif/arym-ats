/**
 * v143 — REPORTS TOP CARDS ACCEPTANCE TESTS (mock-db level)
 *
 * The user's card row on Reports: Submissions (AM-approved & sent to client) ·
 * Interviews · Offers · Placements · Fallouts (the renamed "back out") ·
 * GM / hr · Revenue / wk · Clients · Active recruiters — every card carrying
 * an ABSOLUTE delta against the immediately preceding equivalent window.
 *
 * Covered here:
 *   1. Shape — all nine cards exist, fallouts carry their breakdown, snapshot
 *      cards count the live book, and the card-math note ships with the payload.
 *   2. Event dating — a fresh NEW submission is NOT "externally approved";
 *      moving it through the REAL stage flow (updateStage writes the dated
 *      "Stage moved" timeline notes) moves the Today cards one step at a time.
 *   3. Fallouts — a withdrawal (dated "Submission withdrawn" note) and an
 *      onboarding ghost (dated "Candidate ghosted" note) both land in the
 *      window's fallout count with the right breakdown buckets.
 *   4. Financial gating — without the Deal Sheets permission the money cards
 *      are null SERVER-side; with it they are numbers (or honest nulls when
 *      no sheets were saved in the window).
 *   5. Filters — the client lens narrows the event cards server-side.
 *   6. Windows — every bounded period carries a previous-window twin for the
 *      deltas (never a fake percentage, an absolute ±N instead).
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * mock-db import (same pattern as v142-reports.test.ts), and bun runs each
 * test file in its own process — the seed-state mutations here (stage moves,
 * a withdrawal, a ghost) never leak into the other suites.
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
const loginSecondary = () => mockApi.auth.login("secondary@example.com", "x");

// ==================== 1. SHAPE ====================

describe("v143 cards — shape", () => {
  test("all nine cards exist with the card-math note", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "today" });
    for (const k of ["submissions_ext", "interviews", "offers", "placements", "fallouts", "gm_hr", "revenue_wk", "clients", "recruiters"]) {
      expect(r.cards[k]).toBeDefined();
    }
    expect(r.cards_note).toContain("Card math");
    expect(r.cards_note).toContain("not net profit");
    // fallouts carry the breakdown the sub-line renders
    expect(typeof r.cards.fallouts.cur.count).toBe("number");
    expect(r.cards.fallouts.cur.parts).toBeDefined();
    // snapshot cards count the live book
    expect(r.cards.recruiters.total).toBeGreaterThan(0);
    expect(r.cards.clients.total).toBeGreaterThan(0);
  });

  test("every bounded period carries a previous-window twin (deltas never fake)", () => {
    loginAdmin();
    for (const period of ["today", "weekly", "monthly", "quarterly"]) {
      const r = mockApi.admin.reports({ period });
      expect(r.cards.submissions_ext.prev).not.toBeNull();
      expect(r.cards.placements.prev).not.toBeNull();
      expect(r.cards.fallouts.prev).not.toBeNull();
      expect(r.cards.clients.new_prev).not.toBeNull();
      expect(r.cards.recruiters.added_prev).not.toBeNull();
    }
  });
});

// ==================== 2. EVENT DATING ====================

describe("v143 cards — event dating through the real stage flow", () => {
  test("a NEW-stage submission is not 'externally approved'; approving it moves the Today card +1", () => {
    loginAdmin();
    // Grace Kim — seeded NEW submission created hours ago (review pending)
    const news = mockApi.submissions.list({ stage: "NEW" }).items;
    const grace = news.find((s: any) => s.candidate_name === "Grace Kim");
    expect(grace).toBeTruthy();
    const before = mockApi.admin.reports({ period: "today" });
    // v144 — bun runs every file in ONE process, and file order is not
    // guaranteed: another suite may have already approved its own subs today.
    // The spec here is the DELTA (Grace is NEW — approving HER moves the card
    // exactly +1), never an absolute zero that depends on file order.
    mockApi.submissions.updateStage(grace.id, "APPROVED");
    const after = mockApi.admin.reports({ period: "today" });
    expect(after.cards.submissions_ext.cur).toBe(before.cards.submissions_ext.cur + 1);
    // the same approval also feeds the funnel lens when Grace was CREATED
    // inside the today window — but the suite can run past local midnight
    // (bun runs every file in one process, any time of day): a submission
    // seeded "hours ago" then belongs to YESTERDAY's created-window while
    // the card is EVENT-dated (her approval happens now). Both behaviors
    // are honest — assert the one that matches the clock.
    const createdToday = new Date(grace.created_at).getTime() >= new Date().setHours(0, 0, 0, 0);
    if (createdToday) {
      expect(after.totals.submissions).toBeGreaterThanOrEqual(after.cards.submissions_ext.cur);
    } else {
      // seeded before midnight: the approval never invents a submission —
      // the created-window lens must not move
      expect(after.totals.submissions).toBe(before.totals.submissions);
    }
  });

  test("moving the submission to Interview / Offer steps those Today cards +1 each", () => {
    loginAdmin();
    const approvedList = mockApi.submissions.list({ stage: "APPROVED" }).items;
    const grace = approvedList.find((s: any) => s.candidate_name === "Grace Kim");
    expect(grace).toBeTruthy();
    const r1 = mockApi.admin.reports({ period: "today" });
    const ivBefore = r1.cards.interviews.cur;
    const ofBefore = r1.cards.offers.cur;
    mockApi.submissions.updateStage(grace.id, "INTERVIEW");
    const r2 = mockApi.admin.reports({ period: "today" });
    expect(r2.cards.interviews.cur).toBe(ivBefore + 1);
    expect(r2.cards.offers.cur).toBe(ofBefore);
    mockApi.submissions.updateStage(grace.id, "OFFER");
    const r3 = mockApi.admin.reports({ period: "today" });
    expect(r3.cards.offers.cur).toBe(ofBefore + 1);
    // a candidate that reached Offer still counts as "reached interview" historically
    expect(r3.cards.interviews.cur).toBe(ivBefore + 1);
  });
});

// ==================== 3. FALLOUTS ====================

describe("v143 cards — fallouts (the renamed back-out bucket)", () => {
  test("a withdrawal dated today lands in the fallout count with the withdrawn bucket", () => {
    loginAdmin();
    // v144 — pick an ACTIVELY-approved row: in a shared runner an earlier suite
    // may have already withdrawn an APPROVED-stage submission, and re-withdrawing
    // it cannot move the distinct-submission count.
    const target = mockApi.submissions.list({ stage: "APPROVED" }).items.find((s: any) => s.status === "active");
    expect(target).toBeTruthy();
    const before = mockApi.admin.reports({ period: "today" });
    mockApi.submissions.withdraw(target.id, "Candidate pulled back — test withdrawal");
    const after = mockApi.admin.reports({ period: "today" });
    expect(after.cards.fallouts.cur.count).toBe(before.cards.fallouts.cur.count + 1);
    expect(after.cards.fallouts.cur.parts.withdrawn).toBe(before.cards.fallouts.cur.parts.withdrawn + 1);
  });

  test("an onboarding ghost lands in the ghosted bucket and the candidate counts once", () => {
    loginAdmin();
    // v144 — same shared-runner rule: ghost a placement that is still active
    const placed = mockApi.submissions.list({ stage: "PLACED" }).items;
    const onboarding = placed.find((s: any) => s.onboarding_stage && s.status === "active");
    expect(onboarding).toBeTruthy();
    const before = mockApi.admin.reports({ period: "today" });
    mockApi.submissions.ghost(onboarding.id);
    const after = mockApi.admin.reports({ period: "today" });
    expect(after.cards.fallouts.cur.count).toBe(before.cards.fallouts.cur.count + 1);
    expect(after.cards.fallouts.cur.parts.ghosted).toBe(before.cards.fallouts.cur.parts.ghosted + 1);
  });
});

// ==================== 4. FINANCIAL GATING ====================

describe("v143 cards — financial gating", () => {
  test("money cards are null SERVER-side without the Deal Sheets permission", () => {
    loginAdmin();
    mockApi.admin.setPermission("secondary_admin", "view_deal_sheets", false);
    loginSecondary();
    const r = mockApi.admin.reports({ period: "weekly" });
    expect(r.cards.gm_hr.cur).toBeNull();
    expect(r.cards.gm_hr.prev).toBeNull();
    expect(r.cards.revenue_wk.cur).toBeNull();
    expect(r.cards.revenue_wk.prev).toBeNull();
    loginAdmin();
    mockApi.admin.resetPermissions();
    loginAdmin();
  });

  test("with the permission the money cards are numbers (or honest nulls when no sheets saved)", () => {
    loginAdmin();
    const r = mockApi.admin.reports({ period: "monthly" });
    expect(r.financials_allowed).toBe(true);
    expect(r.cards.gm_hr.cur === null || typeof r.cards.gm_hr.cur === "number").toBe(true);
    expect(r.cards.revenue_wk.cur === null || typeof r.cards.revenue_wk.cur === "number").toBe(true);
    if (r.cards.gm_hr.cur != null) {
      // GM / hr = saved spread ÷ saved guaranteed hours, on the period's sheets
      expect(r.cards.gm_hr.cur).toBeGreaterThan(0);
    }
  });
});

// ==================== 5. FILTERS ====================

describe("v143 cards — the three filter dropdowns narrow the lens server-side", () => {
  test("client filter narrows the event cards and the snapshot stays live", () => {
    loginAdmin();
    const all = mockApi.admin.reports({ period: "monthly" });
    const client = all.options.clients.find((c: string) => c !== "Unassigned");
    expect(client).toBeTruthy();
    const filtered = mockApi.admin.reports({ period: "monthly", client });
    expect(filtered.cards.interviews.cur).toBeLessThanOrEqual(all.cards.interviews.cur);
    expect(filtered.cards.submissions_ext.cur).toBeLessThanOrEqual(all.cards.submissions_ext.cur);
    expect(filtered.cards.clients.total).toBeGreaterThan(0);
  });

  test("recruiter filter narrows to that recruiter's rows only", () => {
    loginAdmin();
    const all = mockApi.admin.reports({ period: "quarterly" });
    const rec = all.options.recruiters.find((r: any) => r.name === "Riya Recruiter");
    expect(rec).toBeTruthy();
    const filtered = mockApi.admin.reports({ period: "quarterly", recruiter_id: rec.id });
    expect(filtered.cards.interviews.cur).toBeLessThanOrEqual(all.cards.interviews.cur);
    expect(filtered.scope_note).toBe("Org-wide");
  });
});
