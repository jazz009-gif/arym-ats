/** v135 — REAL permission gating ("permission ka kya real effect hor h ki
 *  nhi"): the answer is the TAB DISAPPEARS (hidden — not visible-but-dead)
 *  and the shell refuses to render a gated page if the state somehow lands
 *  on it. One shared map so the top bar (nav filter) and the app shell
 *  (enforcement) always agree.
 *
 *  Semantics — ANY-of: a view lists the permission keys that may open it;
 *  if at least one is `true` the tab shows. A MISSING key reads as allowed
 *  so older saved matrices and the main admin (whose map is all-true) see
 *  exactly what they saw before. Only NON-admin roles are ever gated.
 */
type ViewPerms = Record<string, boolean> | undefined | null;

const VIEW_PERM_KEYS: Record<string, string[]> = {
  // Jobs family — view_jobs is the tab key; create/edit also keep it alive
  jobs: ["view_jobs", "create_job", "edit_job"],
  "job-create": ["view_jobs", "create_job", "edit_job"],
  "job-edit": ["view_jobs", "create_job", "edit_job"],
  // Candidates family
  candidates: ["add_candidate", "edit_candidate"],
  "candidate-detail": ["add_candidate", "edit_candidate"],
  "candidate-add": ["add_candidate", "edit_candidate"],
  // Funnel / submissions family
  // v154 — the top-bar Submission TAB keys off view_submissions_tab alone
  // (recruiter default OFF); the funnel/stage PAGES keep view_funnel —
  // "recruiter ke pass submission tab q dikhri h wo nhi dikhni h".
  submissions: ["view_submissions_tab"],
  funnel: ["view_funnel"],
  submitted: ["view_funnel"],
  onboarding: ["view_funnel"],
  placement: ["view_funnel"],
  // Team
  "my-team": ["view_team"],
  // v138 — the ADMIN-CONSOLE tabs a non-admin (the employee) can be GRANTED:
  // the tab appears only when its key reads true — every role matrix ships
  // them false, so an explicit grant (the per-person Permissions dialog) is
  // always required. The granted tab opens the SAME admin page the admin sees.
  "admin-pipeline": ["view_pipeline"],
  "admin-clients": ["view_clients"],
  "admin-team": ["view_team_directory"],
  "admin-reports": ["view_reports"],
  "admin-dealsheets": ["view_deal_sheets"],
  "admin-billing": ["view_billing"],
  // the shared Settings view — the admin nav's Settings and the granted
  // employee's Settings tab are the same page, so one key gates both
  settings: ["settings_access"],
  // v162 — the legacy console pages are GONE (Overview/Users/Permissions/VMS
  // deleted; Audit survives as the admin nav's last tab): no non-admin matrix
  // ever carries `admin_console`, so a stale store view can never render the
  // audit trail for a recruiter/manager/employee.
  "admin-audit": ["admin_console"],
};

// v138 — THE PERMISSION DIALOG AS A TAB LIST ("permission me bs tab ka naam
// aur neeche discription likhi h… baki jitne bhi admin me h saare tab dikhe"):
// every tab the dialog offers — the five staff tabs plus ALL the admin
// console tabs — with its one-line description and the permission keys the
// tab rides on. Grant a tab → every key under it turns ON and the tab shows
// in that person's next login; revoke → the tab is gone. Dashboard is the
// home tab and never leaves (locked row, no keys).
//
// v139 — ONE TAB LIST FOR EVERY ROLE ("sab me secondary admin ho manager ho
// recruiter ho — har ek ko permission tab ki h"): the dialog renders this
// registry for secondary admins, managers, recruiters AND employees alike —
// whoever is granted a tab sees it at their next login, no matter the role.
// Two rows are SENSITIVE and stay secondary-admin-only: an employee's dialog
// never offers Settings or Billing ("employee me setting aur billing nhi
// dikhega"), and neither does a manager's or a recruiter's. A secondary
// admin's dialog shows them as plain optional switches ("billing optional,
// setting bhi optional").
export const GRANTABLE_TABS: {
  label: string;
  description: string;
  keys: string[];
  locked?: boolean;
  adminConsole?: boolean;
  /** v139 — Settings / Billing: offered ONLY in the secondary-admin dialog. */
  sensitive?: boolean;
}[] = [
  {
    label: "Dashboard",
    description: "Their home feed — activity, updates and quick stats.",
    keys: [],
    locked: true,
  },
  {
    // v154 — the TAB gets its own key: view_funnel keeps the recruiter's
    // funnel/stage pages alive, but "recruiter ke pass submission tab q
    // dikhri h wo nhi dikhni h" — the top-bar tab defaults OFF for recruiters
    // and is granted per person from here.
    label: "Submission",
    description: "The top-bar Submissions page — every recruiter's submissions.",
    keys: ["view_submissions_tab"],
  },
  {
    label: "Jobs",
    description: "The job board — open, create and edit job orders.",
    keys: ["view_jobs", "create_job", "edit_job"],
  },
  {
    label: "Candidates",
    description: "Their candidate pool — add and manage candidates.",
    keys: ["add_candidate", "edit_candidate"],
  },
  {
    label: "My Team",
    description: "Their team page — teammates, targets and activity.",
    keys: ["view_team"],
  },
  {
    label: "Pipeline",
    description: "The org-wide pipeline board, stage by stage.",
    keys: ["view_pipeline"],
    adminConsole: true,
  },
  {
    label: "Clients",
    description: "Client accounts, their jobs and documents.",
    keys: ["view_clients"],
    adminConsole: true,
  },
  {
    label: "Team",
    description: "The full people directory — everyone, targets and access.",
    keys: ["view_team_directory"],
    adminConsole: true,
  },
  {
    label: "Reports",
    description: "The org's reports and analytics.",
    keys: ["view_reports"],
    adminConsole: true,
  },
  {
    label: "Deal Sheets",
    description: "Deal sheets and commission records.",
    keys: ["view_deal_sheets"],
    adminConsole: true,
  },
  {
    // v157 — Billing is a TOP-LEVEL TAB again ("billing ko upar tab me leke
    // jao"): the grant controls whether the secondary admin sees the tab
    // ("billing optional"). The main admin always sees it.
    label: "Billing",
    description: "The Billing tab — subscription, invoices and receipts.",
    keys: ["view_billing"],
    adminConsole: true,
    // v139 — sensitive: only the secondary-admin dialog offers this row
    sensitive: true,
  },
  {
    label: "Settings",
    description: "Workspace settings and preferences.",
    keys: ["settings_access"],
    adminConsole: true,
    // v139 — sensitive: only the secondary-admin dialog offers this row
    sensitive: true,
  },
];

/** v139 — the dialog rows for ONE role: sensitive rows (Billing / Settings)
 *  exist only in the secondary admin's list — an employee, manager or
 *  recruiter is never offered them, so they can never be granted either. */
export function grantableTabsFor(isSecondaryAdmin: boolean) {
  return isSecondaryAdmin ? GRANTABLE_TABS : GRANTABLE_TABS.filter((t) => !t.sensitive);
}

/** May THIS user's shell show THIS view? Dashboard and every unmapped view
 *  stays open — the map only ever narrows the nav for the roles it gates
 *  (v138: the admin-console tabs and Settings are mapped now, so a granted
 *  tab renders and everything else still bounces). */
export function canSeeView(view: string, perms?: ViewPerms): boolean {
  const keys = VIEW_PERM_KEYS[view];
  if (!keys) return true;
  if (!perms) return true;
  return keys.some((k) => perms[k] !== false);
}
