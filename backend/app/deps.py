"""FastAPI dependencies — the server-side enforcement point the sandbox never
had: signed-token identity, role checks, tenant scoping, platform-staff
allow-list, and a login rate limiter.

Rule: organization scope ALWAYS comes from the verified JWT, never from client
input. Cross-org ID manipulation yields 404 (indistinguishable from missing).
"""
from __future__ import annotations

import time
from collections import defaultdict, deque

import jwt as pyjwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import PlatformStaff, User
from app.security import decode_token
from app.settings import settings


class AuthContext:
    def __init__(self, kind: str, user_id: str, org_id: str | None, role: str, email: str) -> None:
        self.kind = kind  # user | platform
        self.user_id = user_id
        self.org_id = org_id
        self.role = role
        self.email = email

    @property
    def is_platform(self) -> bool:
        return self.kind == "platform"


def _bearer(request: Request) -> str:
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    return header[7:].strip()


def current_auth(request: Request, db: Session = Depends(get_db)) -> AuthContext:
    token = _bearer(request)
    try:
        claims = decode_token(token)
    except pyjwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired")
    except pyjwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")

    sub, kind = claims.get("sub", ""), claims.get("aud", "org")
    if kind == "platform":
        staff = db.scalar(select(PlatformStaff).where(PlatformStaff.id == sub, PlatformStaff.is_active.is_(True)))
        if not staff:  # explicit allow-list — deny by default
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Platform access revoked")
        return AuthContext("platform", staff.id, None, staff.title, staff.email)

    user = db.scalar(select(User).where(User.id == sub, User.is_active.is_(True)))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account disabled or removed")
    if claims.get("org") != user.organization_id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token does not match the account's organization")
    return AuthContext("user", user.id, user.organization_id, user.role, user.email)


def require_auth(request: Request, auth: AuthContext = Depends(current_auth)) -> AuthContext:
    # ARYM Bench (spec v1) — freelancer accounts may use ONLY the /network/*
    # bench surface (shared-job feed, submit, own submissions), /auth/me for
    # session bootstrap, and the split PATCH (the router's management guard
    # still refuses them there with 403). Every other authenticated endpoint
    # refuses them, so the internal pipeline, the sensitive vault, billing and
    # org settings stay invisible.
    if not auth.is_platform and auth.role == "freelancer":
        path = request.url.path
        allowed = (
            path.startswith("/api/v1/network")
            or path.rstrip("/") == "/api/v1/auth/me"
            or path.rstrip("/") in ("/api/v1/notifications", "/api/v1/notifications/read-all")
            or (path.endswith("/split") and "/submissions/" in path)
        )
        if not allowed:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Freelancer accounts are restricted to the ARYM Bench")
    return auth


def require_platform(auth: AuthContext = Depends(current_auth)) -> AuthContext:
    if not auth.is_platform:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Platform Owner access required")
    return auth


# ARYM Bench — the freelancer sits BELOW recruiter (level 0): every
# require_org_role endpoint refuses it even if a future endpoint forgets the
# bench guard. Levels: freelancer < employee/recruiter < manager < admin.
# employee rides the recruiter level (owner's zip: plain staff with the staff
# matrix — reads/works the pipeline, no admin surfaces).
_ROLES = {"freelancer": 0, "employee": 1, "admin": 3, "manager": 2, "recruiter": 1}


def require_org_role(minimum: str):
    def checker(auth: AuthContext = Depends(require_auth)) -> AuthContext:
        if auth.is_platform:
            return auth  # support mode: platform staff act with org context, still audited
        if _ROLES.get(auth.role, 0) < _ROLES.get(minimum, 99):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Requires {minimum} role")
        return auth

    return checker


def org_scope(auth: AuthContext, requested_org: str | None = None) -> str:
    """Resolve the org for a request. Agency users: always THEIR org. Platform
    staff may pass ?org_id= explicitly (audited by callers)."""
    if auth.is_platform:
        if not requested_org:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "org_id required for platform requests")
        return requested_org
    if requested_org and requested_org != auth.org_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return auth.org_id or ""


# ---- simple in-process login rate limiter (per email+ip) ----
# Production: swap the store for Redis (REDIS_URL) — same interface, documented
# in docs/production/03-DEPLOYMENT.md. For multi-replica prod the Redis store
# is REQUIRED (the dict is per-process); flagged in the readiness report.
_attempts: dict[str, deque[float]] = defaultdict(deque)
_MAX_ATTEMPTS = 10
_WINDOW_S = 300.0


def login_rate_limited(key: str) -> bool:
    now = time.monotonic()
    bucket = _attempts[key]
    while bucket and now - bucket[0] > _WINDOW_S:
        bucket.popleft()
    return len(bucket) >= _MAX_ATTEMPTS


def record_login_attempt(key: str) -> None:
    _attempts[key].append(time.monotonic())
    if len(_attempts[key]) > 200:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many login attempts — try later")


def clear_login_attempts(key: str) -> None:
    _attempts.pop(key, None)


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else request.client.host if request.client else "")
