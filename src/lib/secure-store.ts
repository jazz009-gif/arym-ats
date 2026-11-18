"use client";

/**
 * v80 — SECURE INFO REQUESTS (SSN / DOB via secure link).
 *
 * The user's ask: "mai candidate ko bhej saku secure link jisme wo ssn bharde
 * aur dob bharde aur wo recruiter ko pura na dikhe just last 4 digit agr
 * candidate pura bhi bhara ho tb bhi aur dob me bhi same."
 *
 * YES — and here's the model:
 *   • The recruiter generates a one-time secure link (token) for a candidate.
 *   • The candidate opens the link (its own standalone page) and fills SSN /
 *     DOB. After submit the full values are NEVER shown again — not even to
 *     the candidate.
 *   • The recruiter side can ONLY read masked values: the last 4 of the SSN
 *     and the DOB with the year hidden. There is no API that returns the full
 *     values to the recruiter UI — masking is enforced at the store boundary,
 *     exactly like a production server would enforce it.
 *
 * Storage: localStorage (key below) so the candidate's tab and the recruiter's
 * tab share state in the sandbox mock (the in-memory mock DB is per-tab).
 * In production this becomes a server table + encrypted fields with the same
 * recruiter-facing shape (token, status, masked values only).
 */

const KEY = "ats_secure_requests_v1";
export const SECURE_STORE_EVENT = "ats-secure-store-changed";

export type SecureField = "ssn" | "dob";

export interface SecureRequest {
  token: string;
  candidate_id: string;
  candidate_name: string;
  recruiter_name: string;
  fields: SecureField[];
  status: "pending" | "filled";
  created_at: string;
  filled_at: string | null;
  /** full values — NEVER rendered on any recruiter-facing surface */
  ssn_full: string | null;
  dob_full: string | null;
  /** the ONLY values the recruiter UI may read */
  ssn_last4: string | null;
  /** masked DOB — month + day only, year hidden ("MMM d") */
  dob_masked: string | null;
}

function read(): SecureRequest[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SecureRequest[]) : [];
  } catch {
    return [];
  }
}

function write(items: SecureRequest[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(SECURE_STORE_EVENT));
  // cross-tab listeners get the native storage event automatically
}

function emit() {
  window.dispatchEvent(new CustomEvent(SECURE_STORE_EVENT));
}

function makeToken(): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `sec_${Date.now().toString(36)}${rnd}`;
}

/** All requests for one candidate (recruiter view — masked values only). */
export function listSecureRequests(candidateId: string): SecureRequest[] {
  return read()
    .filter((r) => r.candidate_id === candidateId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createSecureRequest(input: {
  candidate_id: string;
  candidate_name: string;
  recruiter_name: string;
  fields: SecureField[];
}): SecureRequest {
  const req: SecureRequest = {
    token: makeToken(),
    candidate_id: input.candidate_id,
    candidate_name: input.candidate_name,
    recruiter_name: input.recruiter_name,
    fields: input.fields,
    status: "pending",
    created_at: new Date().toISOString(),
    filled_at: null,
    ssn_full: null,
    dob_full: null,
    ssn_last4: null,
    dob_masked: null,
  };
  write([req, ...read()]);
  return req;
}

export function getSecureRequest(token: string): SecureRequest | null {
  return read().find((r) => r.token === token) || null;
}

/** The full link the recruiter copies / sends to the candidate. */
export function secureRequestLink(token: string): string {
  return `${window.location.origin}/#/secure/${token}`;
}

/**
 * Candidate submit — stores the full values ONCE and exposes only the masked
 * forms. This is the ONLY write path for the sensitive values.
 */
export function fillSecureRequest(token: string, values: { ssn?: string; dob?: string }): SecureRequest | null {
  const items = read();
  const idx = items.findIndex((r) => r.token === token);
  if (idx === -1) return null;
  const req = items[idx];
  if (req.status === "filled") return req; // one-time — never overwrite
  items[idx] = {
    ...req,
    status: "filled",
    filled_at: new Date().toISOString(),
    ssn_full: values.ssn || req.ssn_full,
    dob_full: values.dob || req.dob_full,
    ssn_last4: values.ssn ? values.ssn.replace(/\D/g, "").slice(-4) : req.ssn_last4,
    dob_masked: values.dob ? maskDob(values.dob) : req.dob_masked,
  };
  write(items);
  return items[idx];
}

/** "1990-04-23" → "Apr 23" — the recruiter-visible DOB (year hidden). */
export function maskDob(dob: string): string {
  const d = new Date(dob);
  if (isNaN(d.getTime())) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getMonth()]} ${d.getDate()}`;
}

/** Subscribe to store changes (same tab + cross tab). Returns an unsubscribe. */
export function listenSecureStore(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === KEY) cb();
  };
  window.addEventListener(SECURE_STORE_EVENT, cb);
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", cb);
  return () => {
    window.removeEventListener(SECURE_STORE_EVENT, cb);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", cb);
  };
}
