/**
 * v167 — "super admin aur organisation ke sath kaam krenge": the working
 * relationship between the platform owner and each organization —
 *  - the owner's PRIVATE notes per org (append-only trail)
 *  - ANNOUNCEMENTS the owner posts that land in the ORG's own console
 *  - the audit trail files note/announcement actions under the RIGHT org
 */
import { describe, expect, test } from "bun:test";

const LS = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => LS.get(k) ?? null,
    setItem: (k: string, v: string) => void LS.set(k, String(v)),
    removeItem: (k: string) => void LS.delete(k),
  },
};

import { mockApi } from "../src/lib/mock-db";

const sup = () => (mockApi as any).superAdmin;
const adm = () => (mockApi as any).admin;

describe("v167 — owner notes + org announcements", () => {
  test("the trail seeds history and lists newest first", () => {
    mockApi.auth.login("superadmin@example.com");
    const d: any = sup().orgNotes("org-001");
    expect(d.org_name).toBe("Demo Healthcare Staffing");
    expect(d.notes.length).toBeGreaterThanOrEqual(2);
    // both kinds seeded
    expect(d.notes.some((n: any) => n.kind === "announcement")).toBe(true);
    expect(d.notes.some((n: any) => n.kind === "note")).toBe(true);
    // newest first
    for (let i = 1; i < d.notes.length; i++) {
      expect(String(d.notes[i - 1].at) >= String(d.notes[i].at)).toBe(true);
    }
  });

  test("private notes and announcements append (and never delete)", () => {
    mockApi.auth.login("superadmin@example.com");
    const before: any = sup().orgNotes("org-001");
    const nBefore = before.notes.length;

    sup().orgNoteAdd({ org_id: "org-001", kind: "note", text: "Called Priya — renewal paperwork moving this week." });
    const afterNote: any = sup().orgNotes("org-001");
    expect(afterNote.notes.length).toBe(nBefore + 1);
    expect(afterNote.notes[0].kind).toBe("note");
    expect(afterNote.notes[0].who).toBe("Super Admin");
    expect(afterNote.notes[0].org_id).toBe("org-001");

    sup().orgNoteAdd({ org_id: "org-001", kind: "announcement", text: "New: GSA rate sync is live for all connected clients." });
    const afterAnn: any = sup().orgNotes("org-001");
    expect(afterAnn.notes.length).toBe(nBefore + 2);
    expect(afterAnn.notes[0].kind).toBe("announcement");

    // append-only: there is no delete/edit endpoint on the trail
    expect((sup() as any).orgNoteDelete).toBeUndefined();

    // validation: too short is rejected, org must exist
    expect(() => sup().orgNoteAdd({ org_id: "org-001", kind: "note", text: "hi" })).toThrow();
    expect(() => sup().orgNoteAdd({ org_id: "nope", kind: "note", text: "valid text here" })).toThrow();
  });

  test("each note action is audited under the RIGHT organization", () => {
    mockApi.auth.login("superadmin@example.com");
    sup().orgNoteAdd({ org_id: "org-002", kind: "announcement", text: "Sunrise: onboarding session Thursday 10:00 UTC." });
    const rows: any[] = sup().audit();
    const hit = rows.find((r) => r.action === "org_announcement_sent");
    expect(hit).toBeTruthy();
    expect(hit.org).toBe("Sunrise Medical Group");
    expect(hit.text).toContain("Sunrise: onboarding session");
    // not filed under the demo org (the old static attribution bug)
    expect(hit.org).not.toBe("Demo Healthcare Staffing");
  });

  test("the org's console sees ONLY announcements for ITS own org", () => {
    // org admin session (the demo org)
    mockApi.auth.login("admin@example.com");
    const mine: any[] = adm().announcements();
    expect(mine.length).toBeGreaterThan(0);
    for (const n of mine) {
      expect(n.kind).toBe("announcement"); // private notes NEVER leak to the org
      expect(n.text).not.toContain("Follow up Friday");
    }
    // newest first, capped at 5
    for (let i = 1; i < mine.length; i++) {
      expect(String(mine[i - 1].at) >= String(mine[i].at)).toBe(true);
    }
    expect(mine.length).toBeLessThanOrEqual(5);
    // a private note posted moments ago must not appear
    expect(mine.some((n: any) => n.text.includes("Called Priya"))).toBe(false);
  });
});
