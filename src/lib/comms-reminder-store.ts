"use client";

import { create } from "zustand";

/**
 * v46 — the transient "Add note for {name} once she responds" reminder block.
 *
 * On the stage pages (funnel / submitted / onboarding / placement) an EMAIL /
 * SMS click is just an attempt — the recruiter gets one short reminder to log
 * what happened once she responds. Reminders AUTO-DISMISS after a few seconds
 * ("gyab ho jaye") — they never sit on the screen. (Calls open the calling
 * dialog instead — see contact-timer-store.)
 */

export type CommsChannel = "call" | "sms" | "email";

export interface CommsReminder {
  id: string;
  candidate_name: string;
  channel: CommsChannel;
}

interface CommsReminderState {
  items: CommsReminder[];
  push: (candidate_name: string, channel: CommsChannel) => void;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

/** Cap the stack so a burst of outreach can't flood the screen. */
const MAX_REMINDERS = 8;

const newId = () => `rem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const useCommsReminders = create<CommsReminderState>((set, get) => ({
  items: [],
  push: (candidate_name, channel) => {
    const items = get().items;
    // Same candidate + channel twice in a row → refresh it (fresh timer) instead of stacking duplicates
    const dupe = items.find((r) => r.candidate_name === candidate_name && r.channel === channel);
    if (dupe) {
      set({ items: [{ ...dupe, id: newId() }, ...items.filter((r) => r.id !== dupe.id)] });
      return;
    }
    const next: CommsReminder = { id: newId(), candidate_name, channel };
    set({ items: [next, ...items].slice(0, MAX_REMINDERS) });
  },
  dismiss: (id) => set({ items: get().items.filter((r) => r.id !== id) }),
  clearAll: () => set({ items: [] }),
}));
