/**
 * v154 — orientation hours everywhere + the recruiter's Submission tab
 *
 * "sab jagah see profile me add kro orientation hours, pipeline me add kro,
 * submission me add kro" — the orientation setup rides EVERY saved deal
 * sheet: the submission snapshot freezes it, the see-profile edit form edits
 * the hours (audit-trailed), and the submissions / onboarding / placement /
 * pipeline cards all show the row.
 *
 * "recruiter ke pass submission tab q dikhri h wo nhi dikhni h" — the top-bar
 * Submission tab gets its OWN permission key (view_submissions_tab): the
 * recruiter's default matrix ships it OFF (their funnel/stage pages stay on
 * view_funnel), the manager / employee keep it ON, and the per-person dialog
 * grants it back.
 *
 * Environment note: the tests shim a minimal window.localStorage BEFORE the
 * imports (same pattern as v142–v153).
 */

import { describe, test, expect, beforeAll } from "bun:test";

// ---- localStorage shim (must run before the imports) ----------------------
const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (LS.has(k) ? (LS.get(k) as string) : null),
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

import { canSeeView, GRANTABLE_TABS } from "../src/lib/view-perms";

let db: any;
let mockApi: any;
beforeAll(async () => {
  db = await import("../src/lib/mock-db");
  mockApi = db.mockApi;
});

const loginAdmin = () => mockApi.auth.login("admin@example.com", "x");

/** Submissions THIS file creates — the seed-hygiene test must skip them. */
const createdHere: string[] = [];

/** A candidate × job pair with no active submission → a fresh submission. */
function createFreshSubmission(): any {
  const subs = mockApi.submissions.list({}).items || [];
  const taken = new Set(subs.map((s: any) => `${s.candidate_id}|${s.job_id}`));
  const candidates = mockApi.candidates.list({}).items || [];
  const jobs = mockApi.jobs.list({}).items || [];
  for (const c of candidates.slice(0, 30)) {
    for (const j of jobs.slice(0, 30)) {
      if (taken.has(`${c.id}|${j.id}`)) continue;
      try {
        const created = mockApi.submissions.create(c.id, j.id);
        createdHere.push(created.id);
        return created;
      } catch { /* already submitted — try the next pair */ }
    }
  }
  return null;
}

// ==================== 1. THE RECRUITER'S SUBMISSION TAB ====================

describe("v154 — the Submission tab has its own key (recruiter default OFF)", () => {
  test("the role matrices: recruiter OFF, manager / employee / secondary ON", () => {
    const m = (db as any).ADMIN_PERMISSION_DEFAULTS;
    expect(m.recruiter.view_submissions_tab).toBe(false);
    expect(m.manager.view_submissions_tab).toBe(true);
    expect(m.employee.view_submissions_tab).toBe(true);
    expect(m.secondary_admin.view_submissions_tab).toBe(true);
    // the recruiter's funnel pages stay alive — only the TAB goes
    expect(m.recruiter.view_funnel).toBe(true);
  });

  test("canSeeView: the tab hides for the recruiter, the funnel pages do not", () => {
    const m = (db as any).ADMIN_PERMISSION_DEFAULTS;
    expect(canSeeView("submissions", m.recruiter)).toBe(false);
    expect(canSeeView("funnel", m.recruiter)).toBe(true);
    expect(canSeeView("submitted", m.recruiter)).toBe(true);
    expect(canSeeView("submissions", m.manager)).toBe(true);
    expect(canSeeView("submissions", m.employee)).toBe(true);
  });

  test("the per-person dialog's Submission row grants exactly this key", () => {
    const row = GRANTABLE_TABS.find((t) => t.label === "Submission");
    expect(row).toBeTruthy();
    expect(row!.keys).toEqual(["view_submissions_tab"]);
  });
});

// ==================== 2. ORIENTATION HOURS ON EVERY SHEET ====================

describe("v154 — the orientation setup rides every saved deal sheet", () => {
  test("new submission snapshots freeze the org's orientation setup", () => {
    loginAdmin();
    db.updateDealSheetSettings({ orientation_hours_default: 16, orientation_pay_mode: "custom", orientation_pay_rate: 14 } as any);
    try {
      const created = createFreshSubmission();
      expect(created).toBeTruthy();
      expect(created.deal_sheet.orientation_hours).toBe(16);
      expect(created.deal_sheet.orientation_pay_mode).toBe("custom");
      expect(created.deal_sheet.orientation_pay_rate).toBe(14);
    } finally {
      db.updateDealSheetSettings({ orientation_hours_default: 0, orientation_pay_mode: "w2", orientation_pay_rate: null } as any);
    }
  });

  test("the see-profile edit saves the hours (audit-trailed)", () => {
    loginAdmin();
    db.updateDealSheetSettings({ orientation_hours_default: 16, orientation_pay_mode: "custom", orientation_pay_rate: 14 } as any);
    try {
      const created = createFreshSubmission();
      expect(created).toBeTruthy();
      const updated = mockApi.submissions.updateDealSheet(created.id, { orientation_hours: 12 });
      expect(updated.deal_sheet.orientation_hours).toBe(12);
      const trail = (updated.deal_sheet_changes || []) as { summary: string }[];
      expect(trail.length).toBeGreaterThan(0);
      expect(trail[trail.length - 1].summary).toContain("Orientation hours");
      // unchanged hours alone → "no changes" still guards
      let threw = false;
      try { mockApi.submissions.updateDealSheet(created.id, { orientation_hours: 12 }); } catch { threw = true; }
      expect(threw).toBe(true);
    } finally {
      db.updateDealSheetSettings({ orientation_hours_default: 0, orientation_pay_mode: "w2", orientation_pay_rate: null } as any);
    }
  });

  test("seeded sheets default to 0 hours (the row stays hidden until set)", () => {
    loginAdmin();
    // skip the submissions THIS file created — the fresh ones carry 12/16 hrs
    const withSheet = (mockApi.submissions.list({}).items || [])
      .find((s: any) => s.deal_sheet && !createdHere.includes(s.id));
    expect(withSheet).toBeTruthy();
    // seeds were built under the default settings — the row renders only when > 0
    expect(Number(withSheet.deal_sheet.orientation_hours) || 0).toBe(0);
  });
});
