"use client";

import { useEffect } from "react";
import { Phone, MessageSquare, Mail, X } from "lucide-react";
import { useCommsReminders, type CommsChannel } from "@/lib/comms-reminder-store";

const CHANNEL_META: Record<CommsChannel, { icon: React.ElementType; label: string; chip: string }> = {
  call: { icon: Phone, label: "Call", chip: "bg-emerald-100 text-emerald-700" },
  sms: { icon: MessageSquare, label: "SMS", chip: "bg-blue-100 text-blue-700" },
  email: { icon: Mail, label: "Email", chip: "bg-violet-100 text-violet-700" },
};

/** How long one reminder stays before it disappears on its own. */
const AUTO_DISMISS_MS = 6000;

/**
 * v46 — transient bottom-left block: "Add note for {name} once she responds".
 *
 * Every EMAIL / SMS clicked on a stage page (funnel / submitted / onboarding /
 * placement) lands here as one row and DISAPPEARS ON ITS OWN after a few
 * seconds ("gyab ho jaye") — the recruiter can still dismiss it early.
 * (Calls open the no-timer calling dialog instead.) Mounted once in AppShell.
 */
export function CommsReminderBlock() {
  const { items, dismiss, clearAll } = useCommsReminders();

  // Each reminder auto-dismisses — refreshed duplicates get a fresh id + fresh timer
  useEffect(() => {
    if (items.length === 0) return;
    const timers = items.map((r) =>
      setTimeout(() => useCommsReminders.getState().dismiss(r.id), AUTO_DISMISS_MS)
    );
    return () => timers.forEach(clearTimeout);
  }, [items]);

  if (items.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[60] w-[92vw] max-w-xs animate-rise">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
        {/* Header — count + clear all */}
        <div className="flex items-center justify-between bg-slate-50/80 px-3.5 py-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Follow up ({items.length})
          </p>
          {items.length > 1 && (
            <button
              onClick={clearAll}
              className="text-[11px] font-semibold text-slate-400 hover:text-slate-700"
            >
              Clear all
            </button>
          )}
        </div>

        {/* Stacked reminders — each one auto-dismisses */}
        <div className="max-h-72 overflow-y-auto scrollbar-premium">
          {items.map((r) => {
            const meta = CHANNEL_META[r.channel];
            const Icon = meta.icon;
            return (
              <div
                key={r.id}
                className="flex items-center gap-2.5 border-t border-slate-100 px-3.5 py-2.5 first:border-t-0"
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${meta.chip}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 leading-tight truncate">
                    Add note for {r.candidate_name} once she responds
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-tight">
                    {meta.label} sent
                  </p>
                </div>
                <button
                  onClick={() => dismiss(r.id)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Dismiss reminder"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
