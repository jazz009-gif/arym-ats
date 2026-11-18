"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Clock,
  Mail,
  Phone,
  MessageSquare,
  CheckCircle2,
  ThumbsDown,
  PhoneOff,
  Ban,
  UserX,
  Loader2,
  ChevronUp,
  UserPlus,
  StickyNote,
  Undo2,
  Voicemail,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useContactTimer,
  commitTimer,
  markNegative,
  markVoicemail,
  undoFunnelAdd,
  saveStageNote,
  markStageVoicemail,
  markStageNegative,
  type ContactChannel,
} from "@/lib/contact-timer-store";

const CHANNEL_META: Record<ContactChannel, { label: string; icon: React.ElementType }> = {
  email: { label: "Email", icon: Mail },
  call: { label: "Call", icon: Phone },
  sms: { label: "SMS", icon: MessageSquare },
};

const NEGATIVE_OPTIONS: { value: string; label: string; icon: React.ElementType }[] = [
  { value: "not_interested", label: "Not interested", icon: ThumbsDown },
  { value: "wrong_contact_info", label: "Wrong contact / VM", icon: PhoneOff },
  { value: "retired", label: "Retired", icon: UserX },
  { value: "do_not_contact", label: "Do not contact", icon: Ban },
];

/**
 * Global floating card — the individual-contact session.
 * - "timer"      → 1-minute "Adding to your funnel" call timer (candidates list).
 * - "added"      → "Added to your funnel" + Undo (email / SMS direct add) —
 *                  short-lived, never sits on the screen.
 * - "stage_call" → the no-timer calling dialog for pipeline members:
 *                  "Called candidate {name}" + Left voicemail + note + outcomes.
 * Mounted once in AppShell so it survives navigation between views.
 */
export function ContactTimerCard() {
  const {
    mode, candidate, channel, secondsLeft, status, expanded, note,
    tick, setExpanded, setNote, clear,
  } = useContactTimer();

  // 1-second heartbeat while the timer runs
  useEffect(() => {
    if (!candidate || mode !== "timer" || status !== "running") return;
    const t = setInterval(() => useContactTimer.getState().tick(), 1000);
    return () => clearInterval(t);
  }, [candidate, mode, status]);

  // Timer expiry → log the call + add to funnel (notes = reply, no notes = tried, no note)
  useEffect(() => {
    if (!candidate || mode !== "timer" || status !== "running" || secondsLeft > 0) return;
    commitTimer();
     
  }, [secondsLeft, status, candidate, mode]);

  // "Added to your funnel" (email / SMS) — a SHORT undo window, then it's gone
  useEffect(() => {
    if (!candidate || mode !== "added") return;
    const t = setTimeout(() => useContactTimer.getState().clear(), 6000);
    return () => clearTimeout(t);
  }, [candidate, mode]);

  if (!candidate || !mode) return null;

  const meta = CHANNEL_META[channel];
  const ChannelIcon = meta.icon;
  const pct = Math.max(0, Math.min(100, (secondsLeft / 60) * 100));
  const mm = Math.floor(secondsLeft / 60);
  const ss = secondsLeft % 60;
  const busy = status === "busy";

  return (
    <div className="fixed bottom-4 right-4 z-[60] w-[92vw] max-w-sm animate-rise">
      <div className="overflow-hidden rounded-xl border-2 border-emerald-200 bg-white shadow-xl shadow-emerald-900/10">
        {/* ===== Header ===== */}
        <div className="flex items-start gap-3 bg-emerald-50/70 px-4 pt-3.5 pb-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
            {status === "added" || mode === "added" ? (
              <CheckCircle2 className="h-4.5 w-4.5" />
            ) : busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900 leading-tight">
              {mode === "stage_call"
                ? `Called candidate ${candidate.first_name} ${candidate.last_name}`
                : mode === "added" || status === "added"
                ? `${candidate.first_name} ${candidate.last_name} added to your funnel`
                : status === "busy"
                ? "Saving…"
                : `Adding ${candidate.first_name} ${candidate.last_name} to your funnel`}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
              <ChannelIcon className="h-3 w-3" />
              {mode === "stage_call"
                ? "Log what happened"
                : meta.label}
            </p>
          </div>
          {mode === "stage_call" ? (
            <button
              onClick={() => clear()}
              className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          ) : mode === "timer" ? (
            <button
              onClick={() => setExpanded(!expanded)}
              className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
              aria-label={expanded ? "Collapse options" : "Expand options"}
            >
              <ChevronUp className={cn("h-4 w-4 transition-transform", !expanded && "rotate-180")} />
            </button>
          ) : (
            <button
              onClick={() => clear()}
              className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
              aria-label="Dismiss"
            >
              <CheckCircle2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* ===== MODE: stage call — no timer, voicemail + note + outcomes ===== */}
        {mode === "stage_call" && (
          <div className="border-t border-slate-100 px-4 py-3">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => markStageVoicemail()}
              className="h-8 w-full justify-start border-slate-200 text-xs font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <Voicemail className="mr-1 h-3.5 w-3.5" /> Left voicemail
            </Button>

            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Notes
            </p>
            <Textarea
              rows={3}
              placeholder="Type what candidate say"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1.5 min-h-[70px] text-xs"
            />
            <Button
              size="sm"
              disabled={busy || !note.trim()}
              onClick={() => saveStageNote()}
              className="mt-1.5 h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            >
              <StickyNote className="mr-1 h-3 w-3" /> Save note
            </Button>

            <div className="mt-3 grid grid-cols-2 gap-1.5">
              {NEGATIVE_OPTIONS.map((o) => {
                const Icon = o.icon;
                return (
                  <Button
                    key={o.value}
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => markStageNegative(o.value, o.label)}
                    className="h-8 justify-start border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                  >
                    <Icon className="mr-1 h-3 w-3 shrink-0" />
                    <span className="truncate">{o.label}</span>
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {/* ===== MODE: email / SMS direct add — short Undo window ===== */}
        {mode === "added" && (
          <div className="border-t border-slate-100 px-4 py-3">
            <p className="text-xs text-slate-600">
              Candidate entered your funnel. Clicked by mistake?
            </p>
            <div className="mt-2 flex items-center gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => undoFunnelAdd(candidate)}
                className="h-8 flex-1 border-red-200 bg-white text-red-600 hover:bg-red-50 hover:text-red-700"
                variant="outline"
              >
                <Undo2 className="mr-1 h-3.5 w-3.5" /> Undo
              </Button>
              <Button size="sm" onClick={() => clear()} className="h-8 bg-emerald-600 hover:bg-emerald-700">
                Keep
              </Button>
            </div>
          </div>
        )}

        {/* ===== MODE: call timer — countdown + voicemail + notes + outcomes ===== */}
        {mode === "timer" && status === "running" && (
          <>
            <div className="px-4 pt-3">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-emerald-600" />
                  Funnel add in
                </span>
                <span className="font-mono text-sm font-bold text-emerald-700">
                  {mm}:{String(ss).padStart(2, "0")}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-1000 ease-linear"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => markVoicemail()}
                className="mt-2.5 h-8 w-full justify-start border-slate-200 text-xs font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <Voicemail className="mr-1 h-3.5 w-3.5" /> Left voicemail
              </Button>
            </div>

            {expanded && (
              <div className="border-t border-slate-100 px-4 py-3">
                <Textarea
                  rows={3}
                  placeholder="Type what the candidate say"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="min-h-[70px] text-xs"
                />
                <Button
                  size="sm"
                  disabled={busy || !note.trim()}
                  onClick={() => commitTimer()}
                  className="mt-1.5 h-8 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
                >
                  <StickyNote className="mr-1 h-3 w-3" /> Save note & add to funnel
                </Button>

                <div className="mt-3 grid grid-cols-2 gap-1.5">
                  {NEGATIVE_OPTIONS.map((o) => {
                    const Icon = o.icon;
                    return (
                      <Button
                        key={o.value}
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => markNegative(o.value, o.label)}
                        className="h-8 justify-start border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <Icon className="mr-1 h-3 w-3 shrink-0" />
                        <span className="truncate">{o.label}</span>
                      </Button>
                    );
                  })}
                </div>
                <button
                  onClick={() => { clear(); }}
                  className="mt-2 flex w-full items-center justify-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-600"
                >
                  Don&apos;t add — clicked by mistake
                </button>
              </div>
            )}

            {!expanded && (
              <button
                onClick={() => setExpanded(true)}
                className="w-full border-t border-slate-100 bg-slate-50/60 px-4 py-2 text-left text-[11px] font-medium text-slate-500 hover:text-slate-700"
              >
                Not interested / wrong info?{" "}
                <span className="text-emerald-700 underline">Choose an option</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
