"""Phase 6 — webhook receiver: signature verification, durable idempotent
event store, worker dispatch, replay controls."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import require_platform
from app.models import IngestionEvent, SystemHealthEvent
from app.services import verify_hmac_signature
from app.settings import settings
from app.worker import process_ingestion_event

router = APIRouter(prefix="/ingest", tags=["ingestion"])


@router.post("/webhook")
async def receive_webhook(request: Request, db: Session = Depends(get_db)) -> dict:
    """Production ingestion entrypoint. Signature REQUIRED when the ingestion
    secret is configured; explicitly 503 when it is not (fail closed)."""
    raw = await request.body()
    sig = request.headers.get("x-arym-signature", "")
    verify_hmac_signature(settings.ingestion_webhook_secret, raw, sig)  # raises 400/503

    try:
        payload = parse_json(raw)
        org_id = str(payload.get("org_id") or payload.get("organization_id") or "")
        source = str(payload.get("source") or "webhook")
        external_id = str(payload.get("event_id") or payload.get("id") or "")
        items = payload.get("jobs") or payload.get("snapshots") or []
        if not org_id or not external_id:
            raise ValueError("org_id and event_id are required")
    except Exception as e:
        raise HTTPException(400, f"Malformed payload: {e}")

    # IDEMPOTENCY: unique (org, source, external_event_id) — a replay of the
    # same delivery returns 200 + duplicate flag, never double-processes
    existing = db.query(IngestionEvent).filter(
        IngestionEvent.organization_id == org_id,
        IngestionEvent.source == source,
        IngestionEvent.external_event_id == external_id,
    ).first()
    if existing is not None:
        return {"status": "duplicate", "event_id": existing.id, "event_state": existing.status}

    event = IngestionEvent(organization_id=org_id, source=source, external_event_id=external_id,
                           signature_ok=True, payload={"items": items, "raw_keys": sorted(payload.keys())},
                           status="received")
    db.add(event)
    db.flush()
    db.add(SystemHealthEvent(component="api", severity="info", message=f"ingestion event {external_id} accepted", request_id=request.headers.get("x-request-id", "")))
    db.commit()

    dispatch(event.id)
    return {"status": "accepted", "event_id": event.id}


def parse_json(raw: bytes) -> dict:
    import json

    return json.loads(raw.decode())


def dispatch(event_id: str) -> None:
    """Celery in production (REDIS_URL); eager/synchronous when the broker is
    absent so local dev + tests still exercise the same code path."""
    try:
        process_ingestion_event.delay(event_id)
    except Exception:
        process_ingestion_event(event_id)  # eager fallback


@router.post("/events/{event_id}/replay")
def replay(event_id: str, db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    """Dead-letter replay — platform staff only, audited by middleware."""
    event = db.get(IngestionEvent, event_id)
    if event is None:
        raise HTTPException(404, "Not found")
    event.status = "replayed"
    event.next_retry_at = None
    event.last_error = ""
    db.commit()
    dispatch(event.id)
    return {"status": "requeued", "event_id": event.id}


@router.get("/events")
def list_events(status_filter: str | None = None, db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    q = db.query(IngestionEvent)
    if status_filter:
        q = q.filter(IngestionEvent.status == status_filter)
    rows = q.order_by(IngestionEvent.created_at.desc()).limit(100).all()
    return {"items": [{"id": e.id, "org": e.organization_id, "source": e.source, "external_id": e.external_event_id,
                       "status": e.status, "attempts": e.attempt_count, "error": e.last_error[:200]} for e in rows]}


_ = datetime.now(timezone.utc)  # import kept for worker parity
_ = Response
