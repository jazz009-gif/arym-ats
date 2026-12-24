"""Phase 10 — health endpoints.

/health/live — process alive; never touches dependencies; no internal detail.
/health/ready — DB (+ Redis when configured, storage as a configured flag)
with booleans; safe to expose publicly; secrets and stack traces are never
included. A configured-but-down dependency makes ready answer 503 so load
balancers and uptime monitors can react to more than the database alone.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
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
    ok = checks["database"] and checks.get("redis", True)
    if ok:
        return {"status": "ok", "checks": checks, "env": settings.env}
    return JSONResponse(
        status_code=503,
        content={"status": "degraded", "checks": checks, "env": settings.env},
    )
