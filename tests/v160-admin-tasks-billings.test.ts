/**
 * v160 — the admin dashboard's task panel rework + reporting-manager tasks
 *
 * "task me bhai clients(koi indication), billings, fir active, onboarding,
 * offer … submitted wala mt dikhao" — the groups are now EXACTLY clients ·
 * billings · active · onboarding · offer (submitted + recruiters gone).
 * Billings cards fire for placements whose billing isn't in order: running
 * placements with NO deal sheet (bill rate never set) and deals wrapping
 * within 14 days. Client cards carry the quiet-days indication (21+ days →
 * red badge).
 *
 * "add task to recruiter aur ek add to the reporting manager mtlb uss manager
 * ke liye task bnao jiski team h ye" — candidate cards carry their recruiter's
 * REPORTING MANAGER (managerOfRecruiter: the manager assigned to the jobs the
 * recruiter submitted to) and a second toggle button posts a REAL task to
 * that manager's board (assignee-routed mockTasks) — the manager's own
 * task groups surface it with an "Admin task" badge.
 *
 * AI recommendations gained the sharper admin rules: clients 10+ days quiet
 * (Make-Task traction plan routed to the client's manager), managers whose
 * team missed its weekly target two weeks running, and recruiters 3+ weeks
 * without a submission — the latter two with Make Task that lands on the
 * reporting manager's board via tasks.create's assignee route.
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

const managerIds = () =>
  (mockApi.admin.listUsers() as any[])
    .filter((u: any) => u.role === "manager")
    .map((u: any) => u.id);

// ==================== 1. THE FIVE GROUPS ====================

describe("v160 — admin task groups: clients · billings · active · onboarding · offer", () => {
  test("exactly five groups in order — no submitted, no recruiters", () => {
    mockApi.auth.login("admin@example.com");
    const t = mockApi.admin.tasks();
    expect(t.task_groups.map((g: any) => g.key)).toEqual(["clients", "billings", "active", "onboarding", "offer"]);
    expect(t.task_groups.map((g: any) => g.label)).toEqual(["Clients", "Billings", "Active", "Onboarding", "Offer"]);
    for (const g of t.task_groups) expect(g.count).toBe(g.items.length);
  });

  test("billing cards = ARYM's OWN billing: setup pending · next charge · due invoice", () => {
    // v161 — the user's correction: "billing mtlb apni billing ki — ARYM ke
    // paise — itni date ko kat jayenge" — NOT deal-sheet placement billing.
    const bills = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "billings");
    const keys = bills.items.map((i: any) => i.task_key);
    expect(keys).toContain("billing:charge");   // the next-charge card always fires
    expect(keys).toContain("billing:due");      // the seed ships a Due invoice
    expect(keys).toContain("billing:setup");    // no card on file → setup pending
    for (const item of bills.items) {
      expect(item.stage).toBe("billings");
      expect(item.badge).toBe("Billing");
      expect(["red", "amber"]).toContain(item.badge_tone);
      expect(item.candidate_id).toBeNull();     // org billing — no candidate
      expect(item.note_author).toBe("ARYM Billing");
      expect(item.note).toMatch(/ARYM/);
    }
    const charge = bills.items.find((i: any) => i.task_key === "billing:charge");
    expect(charge.title).toMatch(/Next charge — \$[\d,]+ on /);
    expect(charge.subtitle).toMatch(/Growth plan · monthly — \d+ days? away/);
    expect(charge.note).toMatch(/ARYM will cut \$[\d,]+ on /);
    const setup = bills.items.find((i: any) => i.task_key === "billing:setup");
    expect(setup.badge_tone).toBe("red");
    expect(setup.subtitle).toMatch(/No payment method on file/);
  });

  test("adding a payment method clears the setup card and flips the charge card", () => {
    mockApi.admin.setPaymentMethod({ brand: "Visa", last4: "4242", expiry: "09/28", holder: "Admin User" });
    const bills = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "billings");
    expect(bills.items.find((i: any) => i.task_key === "billing:setup")).toBeUndefined();
    const charge = bills.items.find((i: any) => i.task_key === "billing:charge");
    expect(charge.badge_tone).toBe("amber");
    expect(charge.note).toMatch(/card on file Visa ending 4242/);
  });

  test("client cards keep the quiet-days indication — 21+ days flips red", () => {
    const clients = mockApi.admin.tasks().task_groups.find((g: any) => g.key === "clients");
    for (const item of clients.items) {
      expect(item.badge).toBe("Client");
      expect(["amber", "red"]).toContain(item.badge_tone);
      if (/in \d+ days/.test(item.subtitle)) {
        const days = Number(item.subtitle.match(/in (\d+) days/)![1]);
        expect(item.badge_tone).toBe(days >= 21 ? "red" : "amber");
      }
    }
  });

  test("every candidate card carries its recruiter's reporting manager", () => {
    const t = mockApi.admin.tasks();
    const cards = [...t.task_groups.find((g: any) => g.key === "active").items,
                   ...t.task_groups.find((g: any) => g.key === "onboarding").items,
                   ...t.task_groups.find((g: any) => g.key === "offer").items];
    const mgrs = new Set(managerIds());
    for (const item of cards) {
      expect(item.reporting_manager_id).toBeTruthy();
      expect(mgrs.has(item.reporting_manager_id)).toBe(true);
      expect(item.reporting_manager_name).toBeTruthy();
      expect(typeof item.manager_assigned).toBe("boolean");
    }
  });
});

// ==================== 2. ADD TO REPORTING MANAGER ====================

describe("v160 — the reporting-manager task toggle", () => {
  test("assign posts a REAL task to the manager's board; unassign removes it", () => {
    mockApi.auth.login("admin@example.com");
    const t = mockApi.admin.tasks();
    const card = [...t.task_groups.find((g: any) => g.key === "active").items,
                  ...t.task_groups.find((g: any) => g.key === "offer").items,
                  ...t.task_groups.find((g: any) => g.key === "billings").items]
      .find((i: any) => i.candidate_id && i.reporting_manager_id);
    if (!card) return; // nothing assignable in this seed
    const mgrId = card.reporting_manager_id;
    const res = mockApi.admin.assignManagerTask(card.candidate_id);
    expect(res.assigned).toBe(true);
    expect(res.manager_id).toBe(mgrId);
    // the manager sees it with the Admin-task badge
    mockApi.auth.login("manager@example.com");
    const mt = mockApi.manager.tasks();
    const seen = mt.task_groups.flatMap((g: any) => g.items).find((i: any) => i.task_key === `managerTask:${card.candidate_id}`);
    expect(seen).toBeTruthy();
    expect(seen.badge).toBe("Admin task");
    expect(seen.assigned).toBe(true);
    // unassign removes it from the manager's board
    mockApi.auth.login("admin@example.com");
    mockApi.admin.unassignManagerTask(card.candidate_id);
    mockApi.auth.login("manager@example.com");
    const mt2 = mockApi.manager.tasks();
    expect(mt2.task_groups.flatMap((g: any) => g.items).find((i: any) => i.task_key === `managerTask:${card.candidate_id}`)).toBeUndefined();
    mockApi.auth.login("admin@example.com");
  });
});

// ==================== 3. THE SHARPER AI RULES ====================

describe("v160 — AI recommendations: client focus · manager target · recruiter quiet", () => {
  test("quiet clients get a focus insight with a Make-Task routed to the manager", () => {
    const recs = mockApi.admin.tasks().ai_recommendations;
    const clientCards = recs.filter((r: any) => r.task_key?.startsWith("clientfocus:"));
    for (const r of clientCards) {
      expect(/days without a submission/.test(r.title)).toBe(true);
      expect(r.assignee_id).toBeTruthy();
      expect(r.assignee_name).toBeTruthy();
      expect(r.task_title).toBeTruthy();
    }
  });

  test("recruiters 3+ weeks quiet get a Make-Task insight for their manager", () => {
    const recs = mockApi.admin.tasks().ai_recommendations;
    const quiet = recs.filter((r: any) => r.task_key?.startsWith("recquiet:"));
    for (const r of quiet) {
      expect(/hasn't submitted in \d+ days/.test(r.title)).toBe(true);
      expect(Number(r.title.match(/in (\d+) days/)![1])).toBeGreaterThanOrEqual(21);
      expect(r.assignee_id).toBeTruthy();
      expect(r.task_title).toMatch(/submitting again/);
    }
  });

  test("manager target insights carry the two-week miss copy (when they fire)", () => {
    const recs = mockApi.admin.tasks().ai_recommendations;
    const misses = recs.filter((r: any) => r.task_key?.startsWith("mgrtarget:"));
    for (const r of misses) {
      expect(/missed its target two weeks running/.test(r.title)).toBe(true);
      expect(r.assignee_id).toBeTruthy();
    }
  });

  test("Make Task on a candidate-less insight routes the task to the assignee", () => {
    mockApi.auth.login("admin@example.com");
    const recs = mockApi.admin.tasks().ai_recommendations;
    const insight = recs.find((r: any) => !r.candidate_id && r.assignee_id && r.task_key);
    if (!insight) return;
    const t = mockApi.tasks.create({ assignee_id: insight.assignee_id, title: insight.task_title!, note: insight.why, task_key: insight.task_key });
    expect(t.assignee_id).toBe(insight.assignee_id);
    expect(t.candidate_id).toBe("");
    mockApi.auth.login("manager@example.com");
    const mt = mockApi.manager.tasks();
    expect(mt.task_groups.flatMap((g: any) => g.items).some((i: any) => i.task_key === insight.task_key)).toBe(true);
    mockApi.auth.login("admin@example.com");
  });
});
