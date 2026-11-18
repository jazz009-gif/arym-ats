"use client";

import { create } from "zustand";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";
import { useCommsReminders } from "@/lib/comms-reminder-store";
import { emitCommsChanged } from "@/lib/comms-events";

/**
 * The individual-contact session (the default-provider jugaad — no APIs).
 *
 * v46 — final production flow:
 *
 * - CALL to someone NOT in the funnel (candidates list) → the 1-minute
 *   "Adding to your funnel" TIMER. Notes ("Type what the candidate say") +
 *   "Save note & add to funnel" + "Left voicemail" + the negative outcomes.
 *   - Timer runs out + notes typed  → the note is logged as a REPLY and the
 *                                     candidate enters the funnel.
 *   - Timer runs out, no notes      → the attempt is logged with NO note and
 *                                     the candidate still enters the funnel.
 *   - Left voicemail                → the attempt is logged and the candidate
 *                                     enters the funnel (a voicemail keeps them).
 *   - Negative option               → cancels the funnel add and logs the outcome.
 *
 * - EMAIL / SMS to someone NOT in the funnel → NO timer: the contact is logged and
 *   the candidate is added to the funnel DIRECTLY. A floating card shows
 *   "Added to your funnel" with an UNDO button — it auto-dismisses in seconds,
 *   it never sits on the screen.
 *
 * - CALL to someone ALREADY in the pipeline (funnel / submitted / onboarding /
 *   placement) → the calling dialog WITHOUT the timer: "Called candidate {name}",
 *   a "Left voicemail" option, a note box ("Type what candidate say") with
 *   "Save note", and the negative outcomes below. Cross just closes it.
 *
 * - EMAIL / SMS to someone ALREADY in the pipeline → ONE transient bottom
 *   reminder: "Add note for {name} once she responds" — it disappears on its own.
 *
 * Mass actions (>1 recipient) never use this session — they go through the dialogs.
 */
export type ContactChannel = "email" | "call" | "sms";

/** timer = 60s call timer (not in funnel) · added = direct funnel add + Undo (email / SMS)
 *  · stage_call = the no-timer calling dialog (pipeline members) */
export type SessionMode = "timer" | "added" | "stage_call";

export interface ContactTimerCandidate {
  id: string;
  first_name: string;
  last_name: string;
  email?: string | null;
  phone?: string | null;
  alreadyInFunnel?: boolean;
}

interface ContactLogResult {
  funnel_full?: boolean;
  cleaned_up?: boolean;
  funnel_count?: number;
  funnel_limit?: number;
}

interface ContactTimerState {
  mode: SessionMode | null;
  candidate: ContactTimerCandidate | null;
  channel: ContactChannel;
  secondsLeft: number;
  status: "running" | "busy" | "added";
  expanded: boolean;
  note: string;
  start: (candidate: ContactTimerCandidate, channel: ContactChannel) => void;
  showAdded: (candidate: ContactTimerCandidate, channel: ContactChannel) => void;
  startStageCall: (candidate: ContactTimerCandidate) => void;
  setNote: (v: string) => void;
  tick: () => void;
  setStatus: (s: ContactTimerState["status"]) => void;
  setExpanded: (v: boolean) => void;
  clear: () => void;
}

export const CONTACT_TIMER_SECONDS = 60;

export const useContactTimer = create<ContactTimerState>((set, get) => ({
  mode: null,
  candidate: null,
  channel: "call",
  secondsLeft: 0,
  status: "running",
  expanded: true,
  note: "",
  start: (candidate, channel) =>
    set({ candidate, channel, mode: "timer", secondsLeft: CONTACT_TIMER_SECONDS, status: "running", expanded: true, note: "" }),
  showAdded: (candidate, channel) =>
    set({ candidate, channel, mode: "added", secondsLeft: 0, status: "added", expanded: true, note: "" }),
  startStageCall: (candidate) =>
    set({ candidate, channel: "call", mode: "stage_call", secondsLeft: 0, status: "running", expanded: true, note: "" }),
  setNote: (v) => set({ note: v }),
  tick: () => {
    const { secondsLeft, status } = get();
    if (status !== "running") return;
    if (secondsLeft <= 1) set({ secondsLeft: 0 });
    else set({ secondsLeft: secondsLeft - 1 });
  },
  setStatus: (s) => set({ status: s }),
  setExpanded: (v) => set({ expanded: v }),
  clear: () => set({ mode: null, candidate: null, secondsLeft: 0, status: "running", expanded: true, note: "" }),
}));

const openDefaultApp = (candidate: ContactTimerCandidate, channel: ContactChannel) => {
  const href =
    channel === "email"
      ? `mailto:${candidate.email || ""}`
      : channel === "sms"
      ? `sms:${candidate.phone || ""}`
      : `tel:${candidate.phone || ""}`;
  if (channel === "email" ? candidate.email : candidate.phone) {
    try { window.location.href = href; } catch { /* ignore — some browsers block tel: */ }
  }
};

/** Log a contact + read the funnel flags. Errors surface their real detail —
 *  e.g. the 24-hour cleanup rule — instead of a generic failure. */
async function logContact(
  candidate: ContactTimerCandidate,
  payload: Record<string, unknown>
): Promise<ContactLogResult | null> {
  try {
    return await apiFetch<ContactLogResult>(`/api/v1/candidates/${candidate.id}/contact-log`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (e) {
    toast.error((e as Error)?.message || "Failed to log the contact");
    return null;
  }
}

const nameOf = (c: ContactTimerCandidate) => `${c.first_name} ${c.last_name}`;

/** v46 — a pipeline member reached by EMAIL / SMS gets ONE transient reminder:
 *  "Add note for {name} once she responds" — it auto-dismisses ("gyab ho jaye"). */
function pushNoteReminder(candidate: ContactTimerCandidate, channel: ContactChannel) {
  useCommsReminders.getState().push(nameOf(candidate), channel);
}

/** Ask the store whether this candidate is already in the recruiter's pipeline
 *  (funnel, submitted, onboarding or placement). Guards the funnel-add flows so a
 *  pipeline member NEVER sees "Adding to your funnel" again — even from a call
 *  site that forgot the alreadyInFunnel flag. */
async function resolveInPipeline(candidate: ContactTimerCandidate): Promise<boolean> {
  if (candidate.alreadyInFunnel) return true;
  try {
    const c = await apiFetch<{ status?: string; in_pipeline?: boolean }>(
      `/api/v1/candidates/${candidate.id}`
    );
    return !!(c?.in_pipeline || c?.status === "assigned");
  } catch {
    return false;
  }
}

/**
 * Start an INDIVIDUAL email / call / SMS with the default app.
 * - call, NOT in the pipeline → the 1-minute "adding to funnel" timer.
 * - email / SMS, NOT in the pipeline → direct add + the short "Added to your funnel" Undo card.
 * - call, ALREADY in the pipeline → the no-timer calling dialog ("Called candidate {name}").
 * - email / SMS, ALREADY in the pipeline → the transient "Add note for {name}" reminder.
 *
 * Switching to a new candidate mid-session never loses the funnel: a running timer
 * for the previous candidate is committed first (logged + funneled).
 */
export async function startIndividualContact(
  candidate: ContactTimerCandidate,
  channel: ContactChannel
) {
  const st = useContactTimer.getState();

  // Don't lose the previous candidate — commit a running timer before switching.
  if (st.mode === "timer" && st.status === "running" && st.candidate && st.candidate.id !== candidate.id) {
    const prev = st.candidate;
    const prevNote = st.note.trim();
    await logContact(prev, {
      method: "call",
      outcome: prevNote ? "replied" : "tried",
      note: prevNote || null,
      meta: { auto_funnel: true },
    });
  }

  openDefaultApp(candidate, channel);

  if (channel === "call") {
    const inPipeline = await resolveInPipeline(candidate);
    if (inPipeline) {
      // Pipeline member — log the attempt, then open the no-timer calling dialog
      await logContact(candidate, { method: "call", outcome: "tried", note: null });
      useContactTimer.getState().startStageCall(candidate);
      return;
    }
    // The 1-minute "Adding to your funnel" timer
    useContactTimer.getState().start(candidate, channel);
    return;
  }

  // Email / SMS — resolve the pipeline state BEFORE logging: the log itself
  // auto-funnels a fresh lead, so checking afterwards would ALWAYS see "assigned"
  // and the "Added to your funnel — Undo" card would never show.
  const wasInPipeline = await resolveInPipeline(candidate);
  const res = await logContact(candidate, {
    method: channel,
    outcome: "tried",
    note: null,
    // Fresh lead → the DIRECT funnel add. Pipeline member → last contacted only.
    meta: wasInPipeline ? undefined : { auto_funnel: true },
  });
  if (!res) return;
  if (res.cleaned_up) {
    toast.warning(`Fake-activity pattern detected — ${nameOf(candidate)} was cleaned up from your funnel`);
    useContactTimer.getState().clear();
    return;
  }
  if (wasInPipeline) {
    // Pipeline member — the transient "Add note for {name} once she responds" reminder
    pushNoteReminder(candidate, channel);
    return;
  }
  if (res.funnel_full) {
    toast.error(
      `Your funnel is full (${res.funnel_count ?? ""}/${res.funnel_limit ?? ""}) — reduce it or clean up before adding more`
    );
    return;
  }
  useContactTimer.getState().showAdded(candidate, channel);
}

/** Undo a direct funnel add (email / SMS clicked by mistake) — puts the candidate back.
 *  The undo is NOT a cleanup: it bypasses the 24-hour rule via meta.undo. */
export async function undoFunnelAdd(candidate: ContactTimerCandidate) {
  await logContact(candidate, {
    method: "status_change",
    outcome: "remove_from_funnel",
    note: "Added by mistake — undone",
    meta: { undo: true },
  });
  toast.success(`${nameOf(candidate)} removed from your funnel`);
  useContactTimer.getState().clear();
  emitCommsChanged();
}

/** "Left voicemail" during the timer — the attempt is logged and the candidate
 *  still enters the funnel (a voicemail keeps them). */
export async function markVoicemail() {
  const { candidate } = useContactTimer.getState();
  if (!candidate) return;
  useContactTimer.getState().setStatus("busy");
  const res = await logContact(candidate, {
    method: "call",
    outcome: "left_voicemail",
    note: null,
    meta: { auto_funnel: true },
  });
  if (!res) { useContactTimer.getState().clear(); return; }
  if (res.funnel_full) {
    toast.error(
      `Your funnel is full (${res.funnel_count ?? ""}/${res.funnel_limit ?? ""}) — reduce it or clean up before adding more`
    );
    useContactTimer.getState().clear();
    return;
  }
  toast.success(`Voicemail left for ${nameOf(candidate)} — added to your funnel`);
  useContactTimer.getState().setStatus("added");
  emitCommsChanged();
  setTimeout(() => useContactTimer.getState().clear(), 2600);
}

/** Timer expiry (or "Save note & add") — log the call and put the candidate in the funnel. */
export async function commitTimer() {
  const { candidate, note, status } = useContactTimer.getState();
  if (!candidate || status !== "running") return;
  useContactTimer.getState().setStatus("busy");
  const text = note.trim();
  const res = await logContact(candidate, {
    method: "call",
    // Notes typed = what the candidate said → a REPLY. No notes = didn't pick up →
    // "tried", and NO note is recorded.
    outcome: text ? "replied" : "tried",
    note: text || null,
    meta: { auto_funnel: true },
  });
  if (!res) { useContactTimer.getState().clear(); return; }
  if (res.funnel_full) {
    toast.error(
      `Your funnel is full (${res.funnel_count ?? ""}/${res.funnel_limit ?? ""}) — reduce it or clean up before adding more`
    );
    useContactTimer.getState().setStatus("added");
  } else {
    useContactTimer.getState().setStatus("added");
    toast.success(`${nameOf(candidate)} added to your funnel`);
  }
  emitCommsChanged();
  setTimeout(() => useContactTimer.getState().clear(), 2600);
}

/** Negative outcome during the timer — cancels the funnel add. */
export async function markNegative(outcome: string, label: string) {
  const { candidate, channel } = useContactTimer.getState();
  if (!candidate) return;
  useContactTimer.getState().setStatus("busy");
  await logContact(candidate, {
    method: channel,
    outcome,
    note: `Marked "${label}" during the 1-minute window — NOT added to the funnel.`,
  });
  toast.success(`${candidate.first_name} marked as ${label} — not added to your funnel`);
  useContactTimer.getState().clear();
  emitCommsChanged();
}

// ===== v46 — the no-timer calling dialog (pipeline members) =====

/** Save the note typed in the calling dialog — the note IS the record of the call. */
export async function saveStageNote() {
  const { candidate, note } = useContactTimer.getState();
  if (!candidate) return;
  const text = note.trim();
  if (!text) return;
  useContactTimer.getState().setStatus("busy");
  await logContact(candidate, { method: "note", outcome: "logged", note: text });
  useContactTimer.getState().clear();
  emitCommsChanged();
  toast.success(`Note added for ${nameOf(candidate)}`);
}

/** "Left voicemail" in the calling dialog — the attempt was already logged when
 *  the dialog opened; voicemail is just a flavour of the attempt. */
export async function markStageVoicemail() {
  const { candidate } = useContactTimer.getState();
  if (!candidate) return;
  useContactTimer.getState().setStatus("busy");
  await logContact(candidate, { method: "call", outcome: "left_voicemail", note: null });
  useContactTimer.getState().clear();
  emitCommsChanged();
  toast.success(`Voicemail left for ${nameOf(candidate)}`);
}

/** Negative outcome in the calling dialog — Not interested / Wrong contact / Retired / DNC. */
export async function markStageNegative(outcome: string, label: string) {
  const { candidate } = useContactTimer.getState();
  if (!candidate) return;
  useContactTimer.getState().setStatus("busy");
  await logContact(candidate, {
    method: "status_change",
    outcome,
    note: `Marked "${label}" after the call.`,
  });
  useContactTimer.getState().clear();
  emitCommsChanged();
  toast.success(`${nameOf(candidate)} marked as ${label}`);
}
