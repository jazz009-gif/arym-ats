"""Phase 3 — authentication routes: login (agency + platform staff), refresh
rotation w/ stolen-token family revocation, logout, MFA, password reset."""
from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone

import jwt as pyjwt
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.deps import clear_login_attempts, client_ip, current_auth, login_rate_limited, record_login_attempt
from app.db import get_db
from app.models import LoginAttempt, PasswordReset, PlatformStaff, RefreshToken, User
from app.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    mfa_uri,
    new_jti,
    new_one_time_token,
    verify_mfa,
    verify_password,
)
from app.services import email_provider
from app.timeutil import as_aware
from app.settings import settings

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginBody(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)
    totp: str | None = None
    org_slug: str | None = None  # disambiguator if the same email exists in 2 orgs


class RefreshBody(BaseModel):
    refresh_token: str


class ResetRequestBody(BaseModel):
    email: EmailStr


class ResetConfirmBody(BaseModel):
    token: str
    new_password: str = Field(min_length=10)


def _issue_tokens(db: Session, kind: str, user_id: str, org_id: str | None, role: str, family_id: str | None = None) -> dict:
    jti, family = new_jti(), (family_id or new_jti())  # rotation keeps the family; fresh login starts one
    db.add(RefreshToken(user_kind=kind, user_id=user_id, jti=jti, family_id=family, expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_days)))
    return {
        "access_token": create_access_token(user_id, org_id, role, audience=kind, scope=role),
        "refresh_token": create_refresh_token(user_id, jti),
        "token_type": "bearer",
    }


@router.post("/login")
def login(body: LoginBody, request: Request, db: Session = Depends(get_db)) -> dict:
    ip = client_ip(request)
    key = f"{body.email.lower()}:{ip}"
    if login_rate_limited(key):
        raise HTTPException(429, "Too many login attempts — wait a few minutes")

    users = list(db.scalars(select(User).where(User.email == body.email.lower(), User.is_active.is_(True))))
    staff_row: PlatformStaff | None = db.scalar(select(PlatformStaff).where(PlatformStaff.email == body.email.lower(), PlatformStaff.is_active.is_(True)))

    ok, subject_kind, subject_id, org_id, role, mfa_secret, why = False, "user", "", None, "", None, "invalid_credentials"
    if staff_row and verify_password(body.password, staff_row.password_hash):
        if staff_row.mfa_enabled:
            if not body.totp or not verify_mfa(staff_row.mfa_secret, body.totp):
                raise HTTPException(401, "MFA code required")
        ok, subject_kind, subject_id, role, mfa_secret = True, "platform", staff_row.id, staff_row.title, staff_row.mfa_secret
    elif users:
        if body.org_slug:
            from app.models import Organization

            org_row = db.scalar(select(Organization).where(Organization.slug == body.org_slug.lower()))
            users = [u for u in users if u.organization_id == (org_row.id if org_row else None)]
        if not users:
            ok, why = False, "invalid_credentials"
        elif len(users) > 1:
            db.add(LoginAttempt(email=body.email, ip=ip, ok=False, reason="org_disambiguation_needed"))
            db.commit()
            raise HTTPException(400, "This email exists in multiple organizations — sign in with your organization link")
        else:
            user = users[0]
            if user.mfa_enabled:
                if not body.totp or not verify_mfa(user.mfa_secret, body.totp):
                    db.add(LoginAttempt(email=body.email, ip=ip, ok=False, reason="mfa_required"))
                    db.commit()
                    raise HTTPException(401, "MFA code required")
            if verify_password(body.password, user.password_hash):
                ok, subject_kind, subject_id, org_id, role = True, "user", user.id, user.organization_id, user.role
                user.last_login_at = datetime.now(timezone.utc)
            else:
                why = "invalid_credentials"

    if not ok:
        record_login_attempt(key)  # only failures count toward the limit
    else:
        clear_login_attempts(key)
    db.add(LoginAttempt(email=body.email, ip=ip, ok=ok, reason="" if ok else why))
    db.commit()
    if not ok:
        raise HTTPException(401, "Invalid credentials")

    tokens = _issue_tokens(db, subject_kind, subject_id, org_id, role)
    db.commit()
    return {"email": body.email, "kind": subject_kind, "role": role, **tokens}


@router.post("/refresh")
def refresh(body: RefreshBody, request: Request, db: Session = Depends(get_db)) -> dict:
    try:
        claims = decode_token(body.refresh_token)
    except pyjwt.InvalidTokenError:
        raise HTTPException(401, "Invalid refresh token")
    jti = claims.get("jti", "")
    row = db.scalar(select(RefreshToken).where(RefreshToken.jti == jti))
    if row is None:
        raise HTTPException(401, "Unknown refresh token")
    if row.revoked_at is not None:
        # reuse detection — burn the whole family
        db.query(RefreshToken).filter(RefreshToken.family_id == row.family_id, RefreshToken.revoked_at.is_(None)).update({RefreshToken.revoked_at: datetime.now(timezone.utc), RefreshToken.revoked_reason: "family_burned_reuse"})
        db.commit()
        raise HTTPException(401, "Refresh token reuse detected — session revoked")
    if as_aware(row.expires_at) < datetime.now(timezone.utc):
        raise HTTPException(401, "Refresh token expired")

    rotated_jti = new_jti()
    row.revoked_at = datetime.now(timezone.utc)
    row.revoked_reason = "rotated"
    row.replaced_by = rotated_jti
    if row.user_kind == "platform":
        staff = db.get(PlatformStaff, row.user_id)
        if not staff or not staff.is_active:
            raise HTTPException(401, "Account disabled")
        tokens = _issue_tokens(db, "platform", staff.id, None, staff.title, family_id=row.family_id)
        db.commit()
        return tokens
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        raise HTTPException(401, "Account disabled")
    tokens = _issue_tokens(db, "user", user.id, user.organization_id, user.role, family_id=row.family_id)
    db.commit()
    return tokens


@router.post("/logout")
def logout(body: RefreshBody, db: Session = Depends(get_db), auth=Depends(current_auth)) -> dict:
    try:
        claims = decode_token(body.refresh_token)
        row = db.scalar(select(RefreshToken).where(RefreshToken.jti == claims.get("jti", "")))
        if row and row.revoked_at is None:
            row.revoked_at = datetime.now(timezone.utc)
            row.revoked_reason = "logout"
            db.commit()
    except pyjwt.InvalidTokenError:
        pass  # logout is best-effort for unknown tokens
    return {"ok": True}


@router.get("/me")
def me(auth=Depends(current_auth)) -> dict:
    return {"kind": auth.kind, "user_id": auth.user_id, "org_id": auth.org_id, "role": auth.role, "email": auth.email}


class MfaStartBody(BaseModel):
    pass


@router.post("/mfa/start")
def mfa_start(db: Session = Depends(get_db), auth=Depends(current_auth)) -> dict:
    if auth.is_platform:
        row = db.get(PlatformStaff, auth.user_id)
    else:
        row = db.get(User, auth.user_id)
    if row is None:
        raise HTTPException(401, "Not found")
    from app.security import new_mfa_secret

    row.mfa_secret = new_mfa_secret()
    db.commit()
    return {"provisioning_uri": mfa_uri(row.mfa_secret, row.email), "note": "Confirm with /auth/mfa/verify + a code from the app"}


class MfaVerifyBody(BaseModel):
    code: str = Field(min_length=6, max_length=8)


@router.post("/mfa/verify")
def mfa_verify(body: MfaVerifyBody, db: Session = Depends(get_db), auth=Depends(current_auth)) -> dict:
    row = db.get(PlatformStaff, auth.user_id) if auth.is_platform else db.get(User, auth.user_id)
    if row is None or not row.mfa_secret:
        raise HTTPException(400, "Start MFA enrollment first")
    if not verify_mfa(row.mfa_secret, body.code):
        raise HTTPException(400, "Invalid code")
    row.mfa_enabled = True
    db.commit()
    return {"mfa_enabled": True}


@router.post("/password-reset/request")
def password_reset_request(body: ResetRequestBody, request: Request, db: Session = Depends(get_db)) -> dict:
    users = list(db.scalars(select(User).where(User.email == body.email.lower())))
    if users:
        raw, token_hash = new_one_time_token()
        db.add(PasswordReset(user_kind="user", user_id=users[0].id, token_hash=token_hash, expires_at=datetime.now(timezone.utc) + timedelta(minutes=30)))
        db.commit()
        email_provider().send(body.email, "Reset your ARYM password", f"Use this one-time link within 30 minutes: /reset?token={raw}", purpose="password_reset")
    # same response whether or not the account exists — no enumeration
    return {"ok": True, "message": "If the account exists, a reset link has been sent"}


@router.post("/password-reset/confirm")
def password_reset_confirm(body: ResetConfirmBody, db: Session = Depends(get_db)) -> dict:
    token_hash = hashlib.sha256(body.token.encode()).hexdigest()
    row = db.scalar(select(PasswordReset).where(PasswordReset.token_hash == token_hash))
    if row is None or row.used_at is not None or as_aware(row.expires_at) < datetime.now(timezone.utc):
        raise HTTPException(400, "Invalid or expired reset token")
    row.used_at = datetime.now(timezone.utc)
    if row.user_kind == "user":
        user = db.get(User, row.user_id)
        if user:
            user.password_hash = hash_password(body.new_password)
    else:
        staff = db.get(PlatformStaff, row.user_id)
        if staff:
            staff.password_hash = hash_password(body.new_password)
    # all sessions die after a reset
    db.query(RefreshToken).filter(RefreshToken.user_id == row.user_id, RefreshToken.revoked_at.is_(None)).update({RefreshToken.revoked_at: datetime.now(timezone.utc), RefreshToken.revoked_reason: "password_reset"})
    db.commit()
    return {"ok": True}
