"""Phase 10 — health endpoints.

/health/live — process alive; never touches dependencies; no internal detail.
/health/ready — DB (+ Redis/storage when configured) with booleans; safe to
expose publicly; secrets and stack traces are never included.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db import get_db
from app.settings import settings

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
def live() -> dict:
    return {"status": "ok"}


@router.get("/ready")
def ready(db: Session = Depends(get_db)) -> dict:
    checks: dict[str, bool] = {}
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = True
    except Exception:
        checks["database"] = False

    if settings.redis_url:
        try:
            import redis as redis_lib

            client = redis_lib.Redis.from_url(settings.redis_url, socket_connect_timeout=2, socket_timeout=2)
            checks["redis"] = bool(client.ping())
        except Exception:
            checks["redis"] = False

    checks["storage"] = settings.storage_configured  # configured ≠ live-checked; no bucket probe from a public endpoint
    ok = all([checks["database"]])
    return {"status": "ok" if ok else "degraded", "checks": checks, "env": settings.env}
