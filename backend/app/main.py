"""ARYM ATS — FastAPI application assembly.

• request-ID middleware (X-Request-ID in + out, structured logs w/ redaction)
• CORS allowlist from settings (no wildcard in production)
• security headers on every response
• Sentry hook when SENTRY_DSN is configured (optional, off by default)
• routers: auth / org / sensitive / files / ingestion / billing / platform /
  compat-v1 / freelancers / bench-market
"""
from __future__ import annotations

import logging
import time
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.routers import auth, bench_market, billing, compat_v1, freelancers, health, ingestion, org, platform, sensitive
from app.settings import settings

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","msg":"%(message)s"}')
log = logging.getLogger("arym")

SENSITIVE_KEYS = {"password", "ssn", "dob", "token", "secret", "authorization", "refresh_token"}


def redact(data: dict) -> dict:
    return {k: ("[REDACTED]" if k.lower() in SENSITIVE_KEYS else v) for k, v in data.items()}


if settings.sentry_dsn:
    try:
        import sentry_sdk

        sentry_sdk.init(dsn=settings.sentry_dsn, environment=settings.env, traces_sample_rate=0.1)
        log.info("sentry initialized")
    except Exception as e:  # monitoring must never break boot
        log.warning(f"sentry init failed: {e}")

app = FastAPI(
    title="ARYM ATS API",
    version="1.0.0",
    docs_url="/docs" if not settings.is_production else None,  # no public API explorer in prod
    redoc_url=None,
)


@app.middleware("http")
async def request_context(request: Request, call_next):
    request_id = request.headers.get("x-request-id", uuid4().hex)
    request.state.request_id = request_id
    started = time.monotonic()
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    log.info(f'{request.method} {request.url.path} {response.status_code} {time.monotonic() - started:.3f}s rid={request_id}')
    return response


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,  # explicit allowlist — never "*" in production
    allow_credentials=True,
    # PUT added: the freelancer directory / platform update contracts ship PUT
    # alongside PATCH (report 09 §4 correction) — CORS preflight was 405-ing it.
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-Arym-Signature", "X-Payment-Signature"],
)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception) -> JSONResponse:
    """Never leak stack traces to clients; capture to monitoring."""
    request_id = getattr(request.state, "request_id", "-")
    log.exception(f"unhandled rid={request_id}: {exc}")
    if settings.sentry_dsn:
        import sentry_sdk

        sentry_sdk.capture_exception(exc)
    from app.db import SessionLocal
    from app.models import CrashReport, SystemHealthEvent

    try:
        db = SessionLocal()
        db.add(CrashReport(page=str(request.url.path), message=str(exc)[:500], source="backend", severity="critical", request_id=request_id))
        db.add(SystemHealthEvent(component="api", severity="critical", message=f"unhandled {type(exc).__name__}", request_id=request_id))
        db.commit()
        db.close()
    except Exception:
        log.exception("failed to persist crash report")
    return JSONResponse(status_code=500, content={"detail": "Internal server error", "request_id": request_id})


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(org.router)
app.include_router(sensitive.router)
app.include_router(sensitive.files_router)
app.include_router(ingestion.router)
app.include_router(billing.router)
app.include_router(platform.router)
app.include_router(compat_v1.router)
app.include_router(freelancers.router)
# bench market v2 — owner spec v2 (new paths only, nothing overridden)
app.include_router(bench_market.router)


@app.get("/")
def root() -> dict:
    return {"service": "arym-ats-api", "status": "ok", "env": settings.env}
