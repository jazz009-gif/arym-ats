"""Authentication primitives — Argon2id hashing, signed JWTs, TOTP/MFA.

Replaces the v171 sandbox primitives:
  • btoa(JSON) unsigned tokens  → HS256 JWTs signed with SECRET_KEY
  • plaintext password store    → Argon2id (argon2-cffi, defaults: argon2id)
  • no MFA                      → TOTP enrollment + login challenge for
                                  privileged roles
"""
from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pyotp
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.settings import settings

_hasher = PasswordHasher()  # argon2id by default


def hash_password(plain: str) -> str:
    return _hasher.hash(plain)


def verify_password(plain: str, hashed: str | None) -> bool:
    if not hashed:
        return False
    try:
        return _hasher.verify(hashed, plain)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def new_jti() -> str:
    return uuid.uuid4().hex


def _encode(payload: dict, ttl: timedelta) -> str:
    now = datetime.now(timezone.utc)
    body = {**payload, "iat": int(now.timestamp()), "exp": int((now + ttl).timestamp()), "iss": "arym-ats"}
    return jwt.encode(body, settings.secret_key, algorithm="HS256")


def create_access_token(sub: str, org_id: str | None, role: str, *, audience: str = "org", scope: str = "org") -> str:
    return _encode({"sub": sub, "org": org_id, "role": role, "aud": audience, "scope": scope}, timedelta(minutes=settings.access_token_minutes))


def create_refresh_token(sub: str, jti: str) -> str:
    return _encode({"sub": sub, "jti": jti, "typ": "refresh"}, timedelta(days=settings.refresh_token_days))


def decode_token(token: str) -> dict:
    """Raises jwt.InvalidTokenError / ExpiredSignatureError on any problem.
    `aud` here is a KIND tag (user|platform), not a verified audience — the
    allow-list check happens against the DB in deps.current_auth."""
    return jwt.decode(token, settings.secret_key, algorithms=["HS256"], issuer="arym-ats", options={"verify_aud": False})


def new_mfa_secret() -> str:
    return pyotp.random_base32()


def mfa_uri(secret: str, email: str) -> str:
    return pyotp.totp.TOTP(secret).provisioning_uri(name=email, issuer_name="ARYM ATS")


def verify_mfa(secret: str | None, code: str) -> bool:
    if not secret:
        return False
    return pyotp.TOTP(secret).verify(code, valid_window=1)


def new_one_time_token() -> tuple[str, str]:
    """Returns (raw_token, sha256_hex) — only the hash is ever stored."""
    raw = secrets.token_urlsafe(32)
    import hashlib

    return raw, hashlib.sha256(raw.encode()).hexdigest()
