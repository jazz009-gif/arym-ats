"use client";

/**
 * Tiny comms event bus — fired whenever a contact session records something
 * (a note saved from the calling dialog, a voicemail, a negative outcome, a
 * funnel add/undo). The stage lists listen and refetch so "Last activity"
 * and the funnel numbers stay honest without a manual reload.
 */

type Listener = () => void;

const EVENT = "ats:comms-changed";

export function emitCommsChanged() {
  if (typeof window === "undefined") return;
  try { window.dispatchEvent(new CustomEvent(EVENT)); } catch { /* ignore */ }
}

export function onCommsChanged(cb: Listener): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => cb();
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
