import { NextRequest } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";

/**
 * v95 — GENERIC WEBHOOK INGESTION ENDPOINT (§5)
 *
 *   POST /api/webhooks/{integration}
 *
 * ANY provider that can push job events delivers here — no provider-specific
 * routes. The endpoint is deliberately thin and provider-agnostic:
 *
 *   1. HMAC-SHA256 signature validation (header `x-arym-signature: sha256=<hex>`
 *      computed over the RAW body with the integration's webhook secret).
 *      Integrations without a registered secret are rejected (401).
 *   2. Raw payload storage (truncated) — the body is kept for audit/replay;
 *      authentication headers are NEVER stored (§24).
 *   3. Event normalization: the event type and external job id are detected
 *      from COMMON payload shapes (configurable event mapping lives in the
 *      engine; unknown event names degrade to job.updated, never a guess).
 *   4. Idempotency: a delivery id (payload id/eventId/deliveryId or a body
 *      hash) is remembered — the same delivery is acknowledged as a duplicate
 *      and never enqueued twice.
 *   5. Retry handling: verified deliveries are queued in a server-side inbox
 *      with attempt counts; the ARYM worker drains the inbox and applies each
 *      event through the same deterministic pipeline as every other source.
 *
 * `POST /api/webhooks/_register` (sandbox control plane) registers
 * {integration_id, secret} when the admin creates a webhook source.
 * `POST /api/webhooks/_drain` returns and clears pending deliveries for the
 * requested integrations (called by the worker pass).
 */

export const runtime = "nodejs";

/* ------------------------------------------------------------------ */
/* Server-side registry + inbox (module-global, survives HMR via      */
/* globalThis — the sandbox stand-in for the production queue table)   */
/* ------------------------------------------------------------------ */

interface WebhookDelivery {
  integration_id: string;
  event_id: string;
  event_type: string;
  external_job_id: string | null;
  raw_preview: string;
  received_at: string;
  attempts: number;
}

interface WebhookState {
  registry: Map<string, { secret: string; registered_at: string }>;
  inbox: WebhookDelivery[];
  seenEventIds: Map<string, string>; // event_id → integration_id (idempotency)
}

const g = globalThis as unknown as { __arymWebhookState?: WebhookState };
function state(): WebhookState {
  if (!g.__arymWebhookState) {
    g.__arymWebhookState = { registry: new Map(), inbox: [], seenEventIds: new Map() };
  }
  return g.__arymWebhookState;
}

/* ------------------------------------------------------------------ */
/* Event normalization — common payload shapes, never a provider name  */
/* ------------------------------------------------------------------ */

const EVENT_ALIASES: [RegExp, string][] = [
  [/^(created|create|new|added|job\.created|job_create[d]?|order\.created)$/i, "job.created"],
  [/^(updated|update|changed|job\.updated|job_update[d]?)$/i, "job.updated"],
  [/^(reopened|re_opened|reactivated|job\.reopened)$/i, "job.reopened"],
  [/^(on_hold|onhold|hold|paused|job\.on_hold|job\.hold)$/i, "job.on_hold"],
  [/^(filled|hired|placed|offer_accepted|job\.filled)$/i, "job.filled"],
  [/^(cancelled|canceled|withdrawn|job\.cancelled)$/i, "job.cancelled"],
  [/^(closed|completed|expired|removed|job\.closed)$/i, "job.closed"],
];

function normalizeEventType(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "job.updated";
  for (const [re, canonical] of EVENT_ALIASES) if (re.test(s)) return canonical;
  const l = s.toLowerCase();
  if (l.includes("cancel")) return "job.cancelled";
  if (l.includes("fill") || l.includes("hired")) return "job.filled";
  if (l.includes("hold")) return "job.on_hold";
  if (l.includes("reopen")) return "job.reopened";
  if (l.includes("clos") || l.includes("complet")) return "job.closed";
  if (l.includes("creat") || l.includes("new")) return "job.created";
  return "job.updated";
}

/** Read a dotted path ("job.id") from a parsed payload. */
function readPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (acc === null || acc === undefined ? undefined : (acc as Record<string, unknown>)[k]), obj);
}

const EXT_ID_PATHS = ["job.id", "job.positionId", "job.hw_id", "job.orderNumber", "job.requisitionId", "job.external_job_id", "job_number", "positionId", "position_id", "hw_id", "orderNumber", "order_number", "requisitionId", "external_job_id", "id"];
const EVENT_PATHS = ["event", "eventType", "event_type", "eventName", "type", "action", "job.status"];

function extractExternalJobId(payload: unknown): string | null {
  for (const p of EXT_ID_PATHS) {
    const v = readPath(payload, p);
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
  }
  return null;
}

function extractEventType(payload: unknown): string {
  for (const p of EVENT_PATHS) {
    const v = readPath(payload, p);
    if (v !== undefined && v !== null && String(v).trim()) return normalizeEventType(v);
  }
  return "job.updated";
}

function extractDeliveryId(payload: unknown, rawBody: string): string {
  for (const p of ["id", "eventId", "event_id", "deliveryId", "delivery_id", "notificationId"]) {
    const v = readPath(payload, p);
    if (v !== undefined && v !== null && String(v).trim()) return `${String(v).trim()}`;
  }
  // idempotency fallback: same bytes ⇒ same delivery
  return `hash-${createHmac("sha256", "arym-delivery").update(rawBody).digest("hex").slice(0, 24)}`;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

export async function POST(req: NextRequest, { params }: { params: Promise<{ integration: string }> }) {
  const { integration } = await params;
  const rawBody = await req.text();
  const s = state();

  // ---- sandbox control plane: register an integration's signing secret ----
  if (integration === "_register") {
    try {
      const body = JSON.parse(rawBody || "{}");
      if (!body.integration_id || !body.secret) return Response.json({ detail: "integration_id and secret are required" }, { status: 400 });
      s.registry.set(String(body.integration_id), { secret: String(body.secret), registered_at: new Date().toISOString() });
      return Response.json({ ok: true, registered: body.integration_id });
    } catch {
      return Response.json({ detail: "Invalid JSON" }, { status: 400 });
    }
  }

  // ---- worker control plane: drain verified deliveries ----
  if (integration === "_drain") {
    try {
      const body = JSON.parse(rawBody || "{}");
      const ids: string[] = Array.isArray(body.integration_ids) ? body.integration_ids.map(String) : [];
      const events = s.inbox.filter((d) => ids.includes(d.integration_id));
      s.inbox = s.inbox.filter((d) => !ids.includes(d.integration_id));
      return Response.json({ events });
    } catch {
      return Response.json({ detail: "Invalid JSON" }, { status: 400 });
    }
  }

  // ---- the GENERIC webhook receiver ----
  const registered = s.registry.get(integration);
  if (!registered) {
    return Response.json({ detail: "Unknown integration — register the webhook secret first" }, { status: 401 });
  }

  // 1) signature validation (HMAC-SHA256 over the raw body)
  const sigHeader = req.headers.get("x-arym-signature") || req.headers.get("x-webhook-signature") || "";
  const expected = `sha256=${createHmac("sha256", registered.secret).update(rawBody).digest("hex")}`;
  const sigOk = sigHeader ? safeEqual(sigHeader, expected) : false;
  if (!sigOk) {
    return Response.json({ detail: "Invalid signature — delivery rejected" }, { status: 401 });
  }

  // 2) parse + normalize (raw payload stored truncated; headers never stored)
  let payload: unknown = null;
  try {
    payload = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    payload = { raw: rawBody.slice(0, 2000) };
  }
  const eventId = extractDeliveryId(payload, rawBody);

  // 4) idempotency — a repeated delivery is acknowledged, never enqueued twice
  if (s.seenEventIds.has(eventId)) {
    return Response.json({ ok: true, duplicate: true, event_id: eventId, message: "Delivery already processed (idempotent)" });
  }

  const delivery: WebhookDelivery = {
    integration_id: integration,
    event_id: eventId,
    event_type: extractEventType(payload),
    external_job_id: extractExternalJobId(payload),
    raw_preview: rawBody.slice(0, 20000),
    received_at: new Date().toISOString(),
    attempts: (s.inbox.find((d) => d.event_id === eventId)?.attempts || 0) + 1,
  };
  s.inbox.push(delivery);
  s.seenEventIds.set(eventId, integration);
  if (s.seenEventIds.size > 500) {
    // cap the idempotency memory (oldest entries are the Map head)
    const it = s.seenEventIds.keys();
    for (let i = 0; i < 100; i++) {
      const k = it.next().value;
      if (k) s.seenEventIds.delete(k);
    }
  }

  return Response.json({
    ok: true,
    duplicate: false,
    event_id: delivery.event_id,
    event_type: delivery.event_type,
    external_job_id: delivery.external_job_id,
    queued: true,
    message: "Delivery verified and queued for processing",
  });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ integration: string }> }) {
  const { integration } = await params;
  if (integration.startsWith("_")) {
    return Response.json({ detail: "Not found" }, { status: 404 });
  }
  const registered = state().registry.get(integration);
  return Response.json({
    integration,
    webhook_url: `/api/webhooks/${integration}`,
    signature: "HMAC-SHA256 over the raw body — header `x-arym-signature: sha256=<hex>`",
    secret_configured: !!registered,
    events: ["job.created", "job.updated", "job.reopened", "job.on_hold", "job.filled", "job.cancelled", "job.closed"],
  });
}
