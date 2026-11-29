"use client";

import { useAppStore, type ViewType } from "@/lib/app-store";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Users,
  Briefcase,
  Filter,
  UsersRound,
  UserPlus,
  Building2,
  ShieldCheck,
  BarChart3,
  FileSpreadsheet,
  CreditCard,
  Settings,
} from "lucide-react";

interface NavItem {
  view: ViewType;
  label: string;
  icon: React.ElementType;
}

// v48 — role-aware sidebar: the manager sees Dashboard → Jobs → Candidates → My Team
const NAV_ITEMS_RECRUITER: NavItem[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { view: "funnel", label: "Funnel", icon: Filter },
  { view: "candidates", label: "Candidates", icon: Users },
  { view: "jobs", label: "Jobs", icon: Briefcase },
  // v172 — the freelancer unit: the external-recruiter bench pool (ADDITIVE)
  { view: "freelancers", label: "Freelancers", icon: UserPlus },
];

const NAV_ITEMS_MANAGER: NavItem[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { view: "jobs", label: "Jobs", icon: Briefcase },
  { view: "candidates", label: "Candidates", icon: Users },
  // v172 — the manager manages the bench pool too (ADDITIVE)
  { view: "freelancers", label: "Freelancers", icon: UserPlus },
  { view: "my-team", label: "My Team", icon: UsersRound },
];

// v91 — the admin sidebar mirrors the top-bar nav EXACTLY (the same 9 sections
// the admin console is built around, in the same order) — the SAME shell the
// recruiter and the manager get.
const NAV_ITEMS_ADMIN: NavItem[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { view: "jobs", label: "Jobs", icon: Briefcase },
  { view: "admin-pipeline", label: "Pipeline", icon: Filter },
  { view: "admin-clients", label: "Clients", icon: Building2 },
  { view: "admin-team", label: "Team", icon: UsersRound },
  // v145 — Deal Sheets sits right after Team, Reports last ("team ke baad dealsheet, reports baadme")
  { view: "admin-dealsheets", label: "Deal Sheets", icon: FileSpreadsheet },
  { view: "admin-reports", label: "Reports", icon: BarChart3 },
  // v157 — Billing back as a top-level tab (mirrors the top-bar row)
  { view: "admin-billing", label: "Billing", icon: CreditCard },
  { view: "settings", label: "Settings", icon: Settings },
  // v163 — no Audit tab here: the trail is a dashboard child (see the top
  // bar comment) — Dashboard highlights while the audit page is open.
];

export function Sidebar() {
  const { view, navigate } = useAppStore();
  const { user } = useAuth();

  if (!user) return null;

  const isManager = user.role === "manager";
  const isAdmin = user.role === "admin"; // v86
  const NAV_ITEMS = isAdmin ? NAV_ITEMS_ADMIN : isManager ? NAV_ITEMS_MANAGER : NAV_ITEMS_RECRUITER;

  // Map sub-views to their parent for highlighting
  const activeView: ViewType =
    view === "candidate-detail" || view === "candidate-add"
      ? "candidates"
      : view === "job-create" || view === "job-edit"
      ? "jobs"
      // v163 — the audit page is a dashboard child: Dashboard stays lit
      : view === "admin-audit"
      ? "dashboard"
      : view;

  const initials = `${user.first_name[0] || ""}${user.last_name[0] || ""}`.toUpperCase();

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
      {/* Centered recruiter avatar + org name */}
      <div className="flex flex-col items-center border-b border-slate-200 px-6 py-6">
        <div className={cn(
          "flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg text-lg font-bold",
          isAdmin ? "bg-slate-900 shadow-slate-900/20" : isManager ? "bg-violet-600 shadow-violet-600/20" : "bg-emerald-600 shadow-emerald-600/20"
        )}>
          {initials}
        </div>
        <p className="mt-3 text-sm font-bold text-slate-900 text-center">
          {user.organization_name}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {user.first_name} {user.last_name}
        </p>
        <span className={cn(
          "mt-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
          isAdmin ? "bg-slate-900 text-white" : isManager ? "bg-violet-100 text-violet-700" : "bg-emerald-100 text-emerald-700"
        )}>
          <ShieldCheck className="mr-0.5 inline h-3 w-3" />
          {user.role}
        </span>
      </div>

      {/* Primary nav: Dashboard, Candidates, Jobs */}
      <nav className="flex-1 space-y-1 p-3">
        <p className="px-3 pb-1 text-xs font-medium text-muted-foreground uppercase tracking-wider">
          Menu
        </p>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.view;
          return (
            <button
              key={item.view}
              onClick={() => navigate(item.view)}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "bg-emerald-50 text-emerald-700"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              )}
            >
              <Icon className={cn("h-4 w-4", isActive ? "text-emerald-600" : "text-slate-400")} />
              {item.label}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
