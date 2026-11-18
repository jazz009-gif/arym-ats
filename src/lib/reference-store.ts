"use client";

/**
 * v85 — REFERENCE SHARE LINKS (the reference-check form the referee fills).
 *
 * The user's ask: "refernces me agr mai add krta hu toh edit, delete aur uske
 * neeche refernce check aur uske bdl me share link. aur jab refernce complete
 * ho jaye toh edit delete aur share ye sare button gyb ho jaye aur bs dikhe
 * refernce checked green me usse pahle grey. aur share link me ek naya page
 * khule for candidate jo refernce pura kre — naam aur employment designation
 * unit work aur baki ratings aur rehire aur comment and done."
 *
 * Model (mirrors src/lib/secure-store.ts):
 *   • The recruiter clicks "Share Link" on a reference → a token is created,
 *     stored ON the reference row (share_token) AND mirrored here so the
 *     referee's tab can find it.
 *   • The referee opens …/#/reference/{token} — a standalone no-login page —
 *     and completes: Name, Employment (designation + unit worked), Ratings,
 *     Rehire, Comment → Done.
 *   • After Done the reference is COMPLETE: the recruiter's References card
 *     swaps Edit/Delete/Share for the green "Reference Checked" badge (grey
 *     while pending). The completion state lives HERE (localStorage) so it
 *     survives reloads and is visible from any tab — same pattern as the
 *     secure SSN/DOB requests. In production this becomes a server table.
 */

const KEY = "ats_reference_forms_v1";
export const REFERENCE_STORE_EVENT = "ats-reference-store-changed";

/** The rating rows — the same categories the manual Reference Check dialog uses. */
export const REFERENCE_RATING_FIELDS = [
  "Professionalism",
  "Clinical Skills",
  "Reliability",
  "Communication",
  "Teamwork",
  "Overall Performance",
] as const;

export type RehireAnswer = "yes" | "no" | "maybe";

export interface ReferenceFormData {
  name: string;
  designation: string;
  unit: string;
  ratings: Record<string, number>;
  rehire: RehireAnswer;
  comment: string;
}

export interface ReferenceFormEntry {
  token: string;
  candidate_id: string;
  candidate_name: string;
  /** pre-filled from the reference row the recruiter shared */
  referee_name: string;
  hospital: string;
  designation: string;
  unit: string;
  created_at: string;
  status: "pending" | "complete";
  completed_at: string | null;
  /** the referee's answers — null until Done */
  form: ReferenceFormData | null;
}

function read(): ReferenceFormEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ReferenceFormEntry[]) : [];
  } catch {
    return [];
  }
}

function write(items: ReferenceFormEntry[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(REFERENCE_STORE_EVENT));
  // cross-tab listeners get the native storage event automatically
}

function makeToken(): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `ref_${Date.now().toString(36)}${rnd}`;
}

/** Recruiter side — create the share entry when "Share Link" is clicked. */
export function createReferenceForm(input: {
  candidate_id: string;
  candidate_name: string;
  referee_name: string;
  hospital: string;
  designation: string;
  unit: string;
}): ReferenceFormEntry {
  const entry: ReferenceFormEntry = {
    token: makeToken(),
    candidate_id: input.candidate_id,
    candidate_name: input.candidate_name,
    referee_name: input.referee_name,
    hospital: input.hospital,
    designation: input.designation,
    unit: input.unit,
    created_at: new Date().toISOString(),
    status: "pending",
    completed_at: null,
    form: null,
  };
  write([entry, ...read().filter((e) => e.token !== entry.token)]);
  return entry;
}

/** Referee side — load the form for a token (null = invalid link). */
export function getReferenceForm(token: string): ReferenceFormEntry | null {
  return read().find((e) => e.token === token) || null;
}

/** The full link the recruiter copies / sends to the referee. */
export function referenceFormLink(token: string): string {
  return `${window.location.origin}/#/reference/${token}`;
}

/** Referee side — submit the completed form (one-time; never overwritten). */
export function fillReferenceForm(
  token: string,
  form: ReferenceFormData
): ReferenceFormEntry | null {
  const items = read();
  const idx = items.findIndex((e) => e.token === token);
  if (idx === -1) return null;
  if (items[idx].status === "complete") return items[idx];
  items[idx] = {
    ...items[idx],
    status: "complete",
    completed_at: new Date().toISOString(),
    form,
  };
  write(items);
  return items[idx];
}

/**
 * Recruiter side — resolve the completion state of ONE reference row.
 * Matches by the share_token saved on the row first, then by
 * candidate + referee name + hospital (survives mock-db reloads).
 */
export function completedReferenceForm(
  candidateId: string,
  ref: { name?: string; hospital?: string; share_token?: string | null }
): ReferenceFormEntry | null {
  const items = read().filter((e) => e.status === "complete" && e.candidate_id === candidateId);
  if (ref.share_token) {
    const byToken = items.find((e) => e.token === ref.share_token);
    if (byToken) return byToken;
  }
  const name = (ref.name || "").trim().toLowerCase();
  const hospital = (ref.hospital || "").trim().toLowerCase();
  if (!name) return null;
  return (
    items.find(
      (e) =>
        e.referee_name.trim().toLowerCase() === name &&
        (!hospital || e.hospital.trim().toLowerCase() === hospital)
    ) || null
  );
}

/** Subscribe to store changes (same tab + cross tab). Returns an unsubscribe. */
export function listenReferenceStore(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === KEY) cb();
  };
  window.addEventListener(REFERENCE_STORE_EVENT, cb);
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", cb);
  return () => {
    window.removeEventListener(REFERENCE_STORE_EVENT, cb);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", cb);
  };
}
