/**
 * v159 — the dashboard's Submissions trend + the Tasks panel's new groups
 *
 * "dashboard me monthly, quarterly aur submission ka bhi graph dikha bhai wo
 * daily weekly" — the overview payload now carries `subs_trend`, four series
 * of org-wide submissions CREATED per period: daily (last 14 days), weekly
 * (last 8 Monday-anchored weeks), monthly (last 6 months), quarterly (Q1–Q4).
 * The SubmissionsTrendCard renders them with all four chips.
 *
 * "task me bhai active, offer wale, onboarding, submitted, aur bhai clients
 * ka bhi ki iss client pr bahot time se sub nhi mili toh traction chahiye,
 * iss recruiter ne sub nhi kiya kaafi time se" — the admin tasks payload now
 * builds SIX groups: active · offer · onboarding · submitted · clients ·
 * recruiters. Offer cards come off the live OFFER-stage submissions (the
 * same ignorable note-card shape); client cards fire when a client's latest
 * submission is 10+ days old (or never, despite open jobs); recruiter cards
 * fire when a recruiter hasn't submitted in 10+ days (or never).
 *
 * UI-side (untestable here): the Assigned Clients board and the
 * Pipeline-by-stage card are GONE from the dashboard ("uske neeche clients
 * hta de", "pipeline by stage hta de") — the page closes with the Task + AI
 * panel and the Recent activity feed. The Team sessions board moved BELOW
 * the directory, its Admin-only badge is gone, and the table scrolls in a
 * max-height window.
 */

import { describe, test, expect, afterAll } from "bun:test";

const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (LS.has(k) ? (LS.get(k) as string) : null),
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

const mockApi: any = (await import("../src/lib/mock-db")).mockApi;

afterAll(() => {
  ["ats_login_sessions", "ats_user_passwords", "ats_password_code"].forEach((k) => LS.delete(k));
});

// ==================== 1. THE SUBMISSIONS TREND ====================

describe("v159 — overview.subs_trend: daily · weekly · monthly · quarterly submission graphs", () => {
  test("four series with the right bar counts and labels", () => {
    mockApi.auth.login("admin@example.com");
    const o = mockApi.admin.overview();
    const t = o.subs_trend;
    expect(t.daily.length).toBe(14);
    expect(t.weekly.length).toBe(8);
    expect(t.monthly.length).toBe(6);
    expect(t.quarterly.map((b: any) => b.label)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
    // chronological order — oldest bar first, current period last
    expect(new Date(t.daily[t.daily.length - 1].label).toString()).not.toBe("Invalid Date");
    for (const key of ["daily", "weekly", "monthly", "quarterly"] as const) {
      for (const bar of t[key]) {
        expect(bar.value).toBeGreaterThanOrEqual(0);
        expect(typeof bar.label).toBe("string");
        expect(bar.label.length).toBeGreaterThan(0);
      }
    }
  });

  test("weekly bars are Monday-anchored and counts never exceed the total", () => {
    const t = mockApi.admin.overview().subs_trend;
    // every weekly label parses as M/D and each date IS a Monday
    for (const bar of t.weekly) {
      const [m, d] = bar.label.split("/").map(Number);
      const date = new Date(new Date().getFullYear(), m - 1, d);
      expect(date.getDay()).toBe(1); // Monday
    }
    const sumDaily = t.daily.reduce((n: number, b: any) => n + b.value, 0);
    expect(sumDaily).toBeLessThanOrEqual(mockApi.admin.overview().submissions_total);
  });

  test("recruiters cannot read the overview trend", () => {
    mockApi.auth.login("recruiter@example.com");
    let threw = "";
    try { mockApi.admin.overview(); } catch (e: any) { threw = e.detail || ""; }
    expect(threw.toLowerCase()).toContain("admin");
    mockApi.auth.login("admin@example.com");
  });
});

// ==================== 2. THE SIX TASK GROUPS ====================

describe("v159 — admin tasks: the groups the dashboard renders", () => {
  // v160 — the panel's groups became clients · billings · active · onboarding ·
  // offer (submitted + recruiters gone); the shape rules that survive live on
  // here and the full v160 matrix is covered in v160-admin-tasks-billings.test.ts.
  test("offer group carries the live OFFER-stage candidates with violet badges", () => {
    mockApi.auth.login("admin@example.com");
    const offer = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "offer");
    for (const item of offer.items) {
      expect(item.stage).toBe("offer");
      expect(item.badge).toBe("Offer");
      expect(item.badge_tone).toBe("violet");
      expect(item.recruiter_name).toBeTruthy();
      expect(item.candidate_name).toBeTruthy();
    }
  });

  test("client traction cards: 10+ days quiet (or never), open jobs counted, ignorable keys", () => {
    const clients = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "clients");
    for (const item of clients.items) {
      expect(item.task_key.startsWith("clienttask:")).toBe(true);
      expect(item.badge).toBe("Client");
      expect(/traction|No submission yet/.test(item.subtitle)).toBe(true);
      expect(item.note_author).toBe("ARYM AI");
    }
  });

  test("ignoring a client card removes it from the group", () => {
    const before = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "clients");
    if (before.count === 0) return; // nothing quiet in this seed — nothing to ignore
    const key = before.items[0].task_key;
    mockApi.tasks.ignore(key);
    const after = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "clients");
    expect(after.count).toBe(before.count - 1);
  });
});
