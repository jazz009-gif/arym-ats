"""Phase 6 — durable background processing (Celery + Redis).

Retry policy: exponential backoff (30s * 2^n), DLQ after 5 attempts
(event.status = "dead") — replayable from /ingest/events/{id}/replay.
Partial failures inside a batch never abort the whole event (per-item commit).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from celery import Celery

from app.settings import ConfigurationError, settings

MAX_ATTEMPTS = 5
BACKOFF_BASE_S = 30

# Fail closed: in production the memory:// broker would silently drop every
# task on restart (no durability, no cross-process delivery). REDIS_URL is
# mandatory there — the same rule the API already enforces for DATABASE_URL.
if settings.is_production and not settings.redis_url:
    raise ConfigurationError(
        "REDIS_URL is required in production — the Celery memory:// broker is "
        "single-process and not durable. Set REDIS_URL (see .env.production.example)."
    )

celery_app = Celery("arym", broker=settings.redis_url or "memory://")
celery_app.conf.update(
    task_default_queue="arym",
    task_acks_late=True,          # re-deliver if the worker dies mid-task
    task_reject_on_worker_lost=True,
    broker_connection_retry_on_startup=True,
)


@celery_app.task(bind=True, name="arym.process_ingestion_event", max_retries=MAX_ATTEMPTS - 1)
def process_ingestion_event(self, event_id: str) -> dict:  # noqa: ANN001
    from app.db import SessionLocal
    from app.models import IngestionEvent

    db = SessionLocal()
    try:
        event = db.get(IngestionEvent, event_id)
        if event is None:
            return {"skipped": "unknown event"}
        result = run_event(db, event)
        db.commit()
        return result
    except Exception as exc:
        db.rollback()
        db2 = SessionLocal()
        try:
            event = db2.get(IngestionEvent, event_id)
            if event is not None:
                event.attempt_count = (event.attempt_count or 0) + 1
                if self.request.retries + 1 >= MAX_ATTEMPTS:
                    mark_dead(db2, event, exc)
                else:
                    event.status = "failed"
                    event.last_error = str(exc)[:500]
                    event.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=BACKOFF_BASE_S * (2 ** self.request.retries))
                db2.commit()
        finally:
            db2.close()
        raise self.retry(exc=exc, countdown=BACKOFF_BASE_S * (2 ** self.request.retries))
    finally:
        db.close()


def run_event(db, event) -> dict:  # noqa: ANN001
    """The actual pipeline — also called synchronously in tests."""
    from app.ingestion import apply_snapshot, normalize_snapshot
    from app.models import IngestionImportRun

    event.status = "processing"
    created = updated = review = 0
    failures: list[dict] = []
    for item in event.payload.get("items", []):
        snap = normalize_snapshot(item)
        try:
            res = apply_snapshot(db, event.organization_id, snap.get("client_name", ""), snap, event_id=event.id)
            if res["action"] == "created":
                created += 1
            elif res["action"] == "updated":
                updated += 1
            elif res["action"] == "needs_review":
                review += 1
            else:
                failures.append({"source_job_id": snap.get("source_job_id"), "reason": res.get("reason")})
        except Exception as e:
            failures.append({"source_job_id": snap.get("source_job_id"), "reason": str(e)[:200]})
        db.commit()  # per-item commit → partial failure isolation

    db.add(IngestionImportRun(
        organization_id=event.organization_id, event_id=event.id, trigger=event.source,
        jobs_created=created, jobs_updated=updated, jobs_review=review,
        items_failed=failures, posted_date_preserved=True,
    ))
    event.status = "processed" if (created or updated or review) or not failures else "failed"
    event.processed_at = datetime.now(timezone.utc)
    if failures:
        event.last_error = f"{len(failures)} item(s) failed: " + "; ".join(f["reason"] for f in failures[:3])
    return {"created": created, "updated": updated, "review": review, "failed": len(failures)}


def mark_dead(db, event, exc: Exception) -> None:  # noqa: ANN001
    event.status = "dead"
    event.last_error = str(exc)[:500]
    event.next_retry_at = None
