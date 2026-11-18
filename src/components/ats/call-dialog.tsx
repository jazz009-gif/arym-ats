"use client";

import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Phone, PhoneCall, PhoneOff, Loader2, CheckCircle2, X, UserX, Ban, Clock, AlertTriangle, Zap, MessageSquare } from "lucide-react";
import { apiFetch, type ContactLog } from "@/lib/api-client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

export interface CallCandidate {
  id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string;
  contact_logs?: ContactLog[];
}

interface CallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: CallCandidate[];
  onComplete?: () => void;
}

const CALL_OUTCOMES = [
  { value: "connected", label: "Connected", desc: "Spoke with candidate", icon: CheckCircle2, color: "emerald", requireNote: true },
  { value: "no_answer", label: "No answer", desc: "Call went unanswered", icon: PhoneOff, color: "slate", requireNote: false },
  { value: "left_voicemail", label: "Left voicemail", desc: "Left a message", icon: PhoneCall, color: "blue", requireNote: false },
  { value: "wrong_number", label: "Wrong number", desc: "Number is invalid", icon: X, color: "red", requireNote: false },
  { value: "not_available", label: "Not available", desc: "Candidate not available now", icon: Clock, color: "amber", requireNote: false, askWhenAvailable: true },
  { value: "retired", label: "Retired", desc: "Candidate has retired", icon: UserX, color: "slate", requireNote: false },
  { value: "deceased", label: "Deceased", desc: "Candidate is deceased", icon: AlertTriangle, color: "red", requireNote: false },
  { value: "do_not_contact", label: "Do not contact", desc: " DNC list", icon: Ban, color: "red", requireNote: false },
];

export function CallDialog({ open, onOpenChange, candidates, onComplete }: CallDialogProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [whenAvailable, setWhenAvailable] = useState("");
  const [cooldownDays, setCooldownDays] = useState("");
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState<string[]>([]);
  const [autoCall, setAutoCall] = useState(false);
  const [autoCountdown, setAutoCountdown] = useState(0);
  const historyRef = useRef<HTMLDivElement>(null);
  const autoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentIndex(0);
      setOutcome("");
      setNote("");
      setWhenAvailable("");
      setCooldownDays("");
      // Mass calling is ON by default — auto-advance 5 seconds after the notes are typed
      setAutoCall(candidates.length > 1);
      setAutoCountdown(0);
    }
     
  }, [open, candidates.length]);

  // AUTO-CALL: 5 seconds after the recruiter types the notes (what the candidate said),
  // the call is saved automatically and the next candidate is dialed. Typing more or
  // picking an outcome restarts the countdown; the banner has a Stop button.
  useEffect(() => {
    if (autoCall && note.trim() && !saving) {
      setAutoCountdown(5);
      autoTimerRef.current = setInterval(() => {
        setAutoCountdown((prev) => {
          if (prev <= 1) {
            if (autoTimerRef.current) clearInterval(autoTimerRef.current);
            // Auto-save and dial the next candidate
            handleSaveAndNext(true);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (autoTimerRef.current) clearInterval(autoTimerRef.current);
      if (!note.trim()) setAutoCountdown(0);
    }
    return () => {
      if (autoTimerRef.current) clearInterval(autoTimerRef.current);
    };
     
  }, [autoCall, note, outcome]);

  const currentCandidate = candidates[currentIndex];
  const isLast = currentIndex >= candidates.length - 1;
  const selectedOutcome = CALL_OUTCOMES.find((o) => o.value === outcome);

  async function handleSaveAndNext(auto = false) {
    if (!currentCandidate) return;
    // Auto-advance with notes typed but no outcome picked → they talked: connected
    let effOutcome = outcome;
    if (auto && !outcome && note.trim()) {
      effOutcome = "connected";
      setOutcome("connected");
    }
    if (!effOutcome) {
      toast.error("Please select a call outcome");
      return;
    }
    if (effOutcome === "connected" && !note) {
      toast.error("Note is required for this outcome");
      return;
    }

    setSaving(true);
    try {
      // Mass calling (>1 candidate) logs as mass_call — every dialed candidate goes into the funnel
      const callMethod = candidates.length > 1 ? "mass_call" : "call";
      const payload: Record<string, unknown> = {
        method: callMethod,
        outcome: effOutcome,
        note: note || undefined,
      };
      if (outcome === "not_available" && whenAvailable) {
        payload.meta = { when_available: whenAvailable };
      }
      if (outcome === "not_available" && cooldownDays) {
        payload.meta = { ...(payload.meta || {}), cooldown_days: parseInt(cooldownDays) };
      }

      await apiFetch(`/api/v1/candidates/${currentCandidate.id}/contact-log`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      setCompleted((prev) => [...prev, currentCandidate.id]);
      toast.success(`Call logged for ${currentCandidate.first_name} ${currentCandidate.last_name}`);

      // Reset for next candidate
      if (isLast) {
        toast.success(`All ${candidates.length} calls completed!`);
        onComplete?.();
        onOpenChange(false);
      } else {
        setCurrentIndex((i) => i + 1);
        setOutcome("");
        setNote("");
        setWhenAvailable("");
        setCooldownDays("");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to log call");
    } finally {
      setSaving(false);
    }
  }

  function handleSkip() {
    if (isLast) {
      onComplete?.();
      onOpenChange(false);
    } else {
      setCurrentIndex((i) => i + 1);
      setOutcome("");
      setNote("");
      setWhenAvailable("");
      setCooldownDays("");
    }
  }

  if (!currentCandidate) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>No candidates to call</DialogTitle>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }

  const colorMap: Record<string, string> = {
    emerald: "border-emerald-500 bg-emerald-50 text-emerald-700",
    blue: "border-blue-500 bg-blue-50 text-blue-700",
    amber: "border-amber-500 bg-amber-50 text-amber-700",
    red: "border-red-500 bg-red-50 text-red-700",
    slate: "border-slate-500 bg-slate-50 text-slate-700",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[70vw] sm:max-w-3xl max-h-[90vh] flex flex-col"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg pr-8">
            <Phone className="h-5 w-5 text-emerald-600" />
            <span>Calling Candidates</span>
            <Badge variant="outline" className="text-xs ml-2">
              {currentIndex + 1} of {candidates.length}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        {/* Progress bar */}
        <div className="shrink-0 flex items-center gap-1 mb-2">
          {candidates.map((c, i) => (
            <div
              key={c.id}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors",
                completed.includes(c.id) ? "bg-emerald-500" : i === currentIndex ? "bg-emerald-300" : "bg-slate-200"
              )}
            />
          ))}
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          {/* Current candidate */}
          <div className="rounded-lg border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xl font-semibold text-slate-900">
                {currentCandidate.first_name} {currentCandidate.last_name}
              </h3>
              <p className="text-sm text-muted-foreground">{currentCandidate.email}</p>
            </div>
            <div className="text-right">
              <a
                href={`tel:${currentCandidate.phone}`}
                className="flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700"
              >
                <PhoneCall className="h-4 w-4" />
                {currentCandidate.phone || "No phone"}
              </a>
              <p className="mt-1 text-xs text-muted-foreground">Click to call via device</p>
            </div>
          </div>

          {/* Auto-call toggle — only for bulk calling (more than 1 candidate) */}
          {candidates.length > 1 && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3">
              <Checkbox
                id="autoCall"
                checked={autoCall}
                onCheckedChange={(v) => {
                  setAutoCall(v === true);
                  if (!v && autoTimerRef.current) {
                    clearInterval(autoTimerRef.current);
                    setAutoCountdown(0);
                  }
                }}
              />
              <div>
                <Label htmlFor="autoCall" className="text-sm cursor-pointer font-medium flex items-center gap-1">
                  <Zap className="h-3 w-3 text-amber-500" />
                  Auto-call mode (on by default)
                </Label>
                <p className="text-xs text-muted-foreground">
                  5 seconds after you type the notes, the call is saved and the next candidate is dialed automatically.
                </p>
              </div>
            </div>
          )}

          {/* Auto-call countdown banner — with a Stop button */}
          {autoCall && autoCountdown > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 px-4 py-2 text-sm text-amber-700">
              <span className="flex items-center gap-2">
                <Clock className="h-4 w-4 animate-pulse" />
                Calling next candidate in {autoCountdown}s — add your note now
              </span>
              <button
                onClick={() => {
                  if (autoTimerRef.current) clearInterval(autoTimerRef.current);
                  setAutoCountdown(0);
                  setAutoCall(false);
                }}
                className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-xs font-medium text-amber-700 hover:bg-amber-100"
              >
                Stop auto-call
              </button>
            </div>
          )}

          {/* Previous contact history — scrollable */}
          {currentCandidate.contact_logs && currentCandidate.contact_logs.length > 0 && (
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-600 mb-2">Previous contact history ({currentCandidate.contact_logs.length})</p>
              <div ref={historyRef} className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {currentCandidate.contact_logs.map((log) => (
                  <div key={log.id} className="text-xs bg-white rounded border border-slate-100 p-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        {log.method}
                      </Badge>
                      {log.outcome && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                          {log.outcome.replace(/_/g, " ")}
                        </Badge>
                      )}
                      <span className="text-muted-foreground">{log.user_name}</span>
                      <span className="text-muted-foreground">•</span>
                      <span className="text-muted-foreground">
                        {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}
                      </span>
                    </div>
                    {log.note && <p className="mt-1 text-slate-700">{log.note}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Outcome selection */}
        <div className="space-y-2">
          <Label>Call outcome *</Label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {CALL_OUTCOMES.map((o) => {
              const Icon = o.icon;
              const isSelected = outcome === o.value;
              return (
                <button
                  key={o.value}
                  onClick={() => setOutcome(o.value)}
                  className={cn(
                    "flex items-start gap-3 rounded-lg border-2 p-3 text-left transition-colors",
                    isSelected
                      ? colorMap[o.color]
                      : "border-slate-200 text-slate-700 hover:border-slate-300"
                  )}
                >
                  <Icon className="h-5 w-5 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-sm font-medium">{o.label}</p>
                    <p className="text-xs opacity-80">{o.desc}</p>
                    {o.requireNote && <p className="text-[10px] mt-0.5 font-medium">Note required</p>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* When available (for not_available outcome) */}
        {selectedOutcome?.askWhenAvailable && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="whenAvailable">When will they be available?</Label>
              <Input
                id="whenAvailable"
                placeholder="e.g., Next Monday, 2 weeks"
                value={whenAvailable}
                onChange={(e) => setWhenAvailable(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cooldownDays">Cooldown (days)</Label>
              <Input
                id="cooldownDays"
                type="number"
                min="1"
                placeholder="e.g., 30"
                value={cooldownDays}
                onChange={(e) => setCooldownDays(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* Note */}
        <div className="space-y-2">
          <Label>
            Note — what the candidate say {selectedOutcome?.requireNote ? "*" : "(optional)"}
          </Label>
          <Textarea
            rows={3}
            placeholder="Type what the candidate say"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {candidates.length > 1 && autoCall && (
            <p className="text-[11px] text-amber-600 flex items-center gap-1">
              <Zap className="h-3 w-3" />
              Auto-call: 5s after you type this, the next candidate is dialed
            </p>
          )}
        </div>
        </div>

        <DialogFooter className="flex items-center justify-between shrink-0 border-t border-slate-100 pt-4">
          <div className="flex gap-2">
            <Button variant="ghost" onClick={handleSkip}>
              Skip
            </Button>
            {/* SMS option — switch to SMS for this candidate */}
            {currentCandidate.phone && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  // Log SMS contact and open messenger
                  apiFetch(`/api/v1/candidates/${currentCandidate.id}/contact-log`, {
                    method: "POST",
                    body: JSON.stringify({ method: "sms", outcome: "sent", note: "SMS sent during call session" }),
                  }).then(() => {
                    toast.success(`SMS sent to ${currentCandidate.first_name}`);
                    window.location.href = `sms:${currentCandidate.phone}`;
                  }).catch(() => toast.error("Failed to log SMS"));
                }}
              >
                <MessageSquare className="mr-1 h-3 w-3" />
                Send SMS instead
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Stop calling
            </Button>
            <Button
              onClick={() => handleSaveAndNext()}
              disabled={saving || !outcome}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {saving ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</>
              ) : isLast ? (
                "Save & Finish"
              ) : (
                "Save & Next"
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
