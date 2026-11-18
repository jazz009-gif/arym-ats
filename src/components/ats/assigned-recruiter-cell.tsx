"use client";

/**
 * v52 — TEAM stage pages: the "Assigned to" COLUMN cell.
 * Shows the owning recruiter as a violet chip; clicking it opens a dropdown of
 * the other team recruiters — picking one REASSIGNS the candidate
 * (POST /manager/candidates/:id/assign — keeps the stage, swaps the owner,
 * logs the change + notifies the new recruiter). Used by the manager's
 * Team Funnel / Submissions / Onboarding / Placements tables.
 */

import { useState } from "react";
import { apiFetch } from "@/lib/api-client";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown, Loader2, UserPlus, UsersRound } from "lucide-react";
import { toast } from "sonner";

export function AssignedRecruiterCell({
  candidateId,
  candidateName,
  currentId,
  currentName,
  options,
  onChanged,
}: {
  candidateId: string;
  candidateName: string;
  currentId?: string | null;
  currentName?: string | null;
  options: Array<{ id: string; name: string }>;
  onChanged?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function reassign(rec: { id: string; name: string }) {
    if (busy || rec.id === currentId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/manager/candidates/${candidateId}/assign`, {
        method: "POST",
        body: JSON.stringify({ recruiter_id: rec.id }),
      });
      toast.success(`${candidateName} reassigned to ${rec.name}`);
      onChanged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to reassign candidate");
    } finally {
      setBusy(false);
    }
  }

  const others = options.filter((o) => o.id !== currentId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={busy}>
        <button
          title={currentName ? `${currentName} — click to change assignment` : "Unassigned — click to assign"}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex max-w-[132px] items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 transition-colors hover:bg-violet-100"
        >
          {busy ? (
            <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin" />
          ) : (
            <UserPlus className="h-2.5 w-2.5 shrink-0" />
          )}
          <span className="truncate">{currentName || "Unassigned"}</span>
          <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel className="text-xs font-semibold text-slate-700">
          Change assignment
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {others.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-slate-400">No other team recruiters</p>
        ) : (
          others.map((o) => (
            <DropdownMenuItem key={o.id} onClick={() => reassign(o)} className="gap-2 text-sm">
              <UsersRound className="h-3.5 w-3.5 text-violet-600" />
              <span className="truncate">Assign to {o.name}</span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
