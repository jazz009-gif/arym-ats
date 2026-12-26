"use client";

import { create } from "zustand";

export type ViewType =
  | "dashboard"
  | "funnel"
  | "submitted"
  | // v71 — the manager's top-bar "Submission" page (SEPARATE from the dashboard's Submitted card)
  "submissions"
  | "onboarding"
  | "placement"
  | "candidates"
  | "candidate-detail"
  | "candidate-add"
  | "jobs"
  // v98 — "job-detail" removed: the standalone job page is gone for every
  // role; rows expand in the list and every edit/create exit returns to Jobs
  | "job-create"
  | "job-edit"
  | "settings"
  | "my-team"
  // v86 — the admin console (admin@example.com only)
  | "admin-dashboard"
  | "admin-users"
  | "admin-clients"
  // v87 — admin add-ons: reports, permissions, VMS vendors, deal sheets
  // (ADDITIVE — the three v86 views above stay exactly as they are)
  | "admin-reports"
  | "admin-permissions"
  | "admin-vms"
  | "admin-dealsheets"
  // v88 — the admin audit log ("who did what, and when") — ADDITIVE
  | "admin-audit"
  // v89 — the SUPER ADMIN platform console (superadmin@example.com only) — ADDITIVE
  | "super-orgs"
  // v168 — platform-wide integrations page (super console nav)
  // v170 — integrations page hat gaya; uski jagah platform-wide Crashes
  | "super-crashes"
  | "super-clients"
  | "super-admins"
  | "super-audit"
  | "super-settings"
  // v90 — billing (ADDITIVE): org subscription page (admin console) +
  // platform revenue page (super admin console)
  | "admin-billing"
  | "super-billing"

  // v91 — admin console nav restructure: the admin gets the SAME shell as the
  // recruiter/manager — Dashboard / Jobs / Pipeline / Clients / Team / Reports /
  // Deal Sheets / Billing / Settings. ADDITIVE: the older admin-* views stay
  // (Users / VMS / Permissions / Audit are reachable from Settings).
  | "admin-pipeline"
  | "admin-team"
  // v108 — SUPER ADMIN: one organisation management page reached DIRECTLY from
  // the Organisations list (Super Admin → Organizations → select → manage).
  // The four tabs (Overview / Clients & integrations / Admin users /
  // Import history & health) replace the old Open-console → Admin-Console →
  // screen hop; params.org_id carries the organisation. The full admin
  // console (org mode) stays reachable from the page's "Open full admin
  // console" button — ADDITIVE, every older view is untouched.
  | "super-org"
  // ARYM Bench — the freelance recruiter network (spec v1, 26-Nov): the
  // manager's network console AND the freelancer's restricted portal share
  // this view; the component picks the face from the logged-in role. ADDITIVE.
  | "network"
  // v172 — the freelancer directory (the external-recruiter bench pool, PR #2):
  // the recruiter/manager list page. ADDITIVE.
  | "freelancers"
  // v181 — the freelancer's own Settings (profile photo + payout details) —
  // the tab sits at the END of the freelancer's nav row. ADDITIVE.
  | "freelancer-settings";

/** v89 — which org the super admin has "switched into" (org mode).
 *  null = platform console; set = the super admin is viewing that org's
 *  admin console. In-memory on purpose — a page reload returns the super
 *  admin to their platform console. ADDITIVE — recruiters/managers/admins
 *  never read this state. */
interface SuperOrgRef {
  id: string;
  name: string;
}

interface AppState {
  view: ViewType;
  params: Record<string, string>;
  superOrg: SuperOrgRef | null;
  navigate: (view: ViewType, params?: Record<string, string>) => void;
  setSuperOrg: (org: SuperOrgRef | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  view: "dashboard",
  params: {},
  superOrg: null,
  navigate: (view, params = {}) => set({ view, params }),
  setSuperOrg: (superOrg) => set({ superOrg }),
}));
