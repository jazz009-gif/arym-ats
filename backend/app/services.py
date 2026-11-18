"""Shared services: webhook signature verification, sensitive-data vault,
object storage, provider abstractions, audit helpers."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import SensitiveAccessLog, SensitiveRequest
from app.security import new_one_time_token
from app.timeutil import as_aware
from app.settings import settings

# ---------- webhook signature verification (Phase 6/8) ----------


def verify_hmac_signature(secret: str, payload: bytes, header: str, *, tolerance_s: int = 300) -> None:
    """Stripe-style: header = 't=<unix_ts>,v1=<hex hmac of \"<ts>.<body>">'."""
    if not secret:
        raise HTTPException(503, "Webhook secret not configured")
    try:
        parts = dict(p.split("=", 1) for p in header.split(","))
        ts, given = parts["t"], parts["v1"]
    except Exception:
        raise HTTPException(400, "Malformed signature header")
    if abs(int(time.time()) - int(ts)) > tolerance_s:
        raise HTTPException(400, "Signature timestamp outside tolerance")
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, given):
        raise HTTPException(400, "Signature mismatch")


# ---------- sensitive-data vault (Phase 4) ----------

_MASK_SSN = re.compile(r"^\d{9}$")
_MASK_DOB = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def _key_bytes() -> bytes:
    key = settings.sensitive_data_key
    return hashlib.sha256(key.encode()).digest()[:32]  # 256-bit AES-GCM key


def encrypt_field(plain: str) -> str:
    aes = AESGCM(_key_bytes())
    nonce = uuid4().bytes[:12]
    blob = aes.encrypt(nonce, plain.encode(), None)
    return (nonce + blob).hex()


def decrypt_field(blob_hex: str | None) -> str | None:
    if not blob_hex:
        return None
    raw = bytes.fromhex(blob_hex)
    return AESGCM(_key_bytes()).decrypt(raw[:12], raw[12:], None).decode()


def mask_ssn(full: str) -> str:
    """Recruiter-facing: last 4 only — matches the v80 product promise."""
    digits = re.sub(r"\D", "", full)
    if _MASK_SSN.match(digits) or len(digits) == 9:
        return f"***-**-{digits[-4:]}"
    return "•••-••-" + (digits[-4:] if digits else "????")


def mask_dob(full: str) -> str:
    """Year hidden: MM-DD-•••• — matches v80."""
    m = _MASK_DOB.match(full)
    return f"{m.group(2)}-{m.group(3)}-••••" if m else "••-••-••••"


def create_sensitive_request(db: Session, org_id: str, candidate_id: str, actor: str, request_id: str = "") -> dict:
    raw, token_hash = new_one_time_token()
    rec = SensitiveRequest(
        organization_id=org_id,
        candidate_id=candidate_id,
        created_by_id=actor,
        token_hash=token_hash,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=settings.sensitive_token_minutes),
    )
    db.add(rec)
    db.add(SensitiveAccessLog(organization_id=org_id, candidate_id=candidate_id, actor=actor, action="link_created", request_id=request_id))
    return {"id": rec.id, "token": raw, "expires_at": rec.expires_at}


def redeem_sensitive_token(db: Session, raw_token: str) -> SensitiveRequest:
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    rec = db.query(SensitiveRequest).filter(SensitiveRequest.token_hash == token_hash).first()
    if rec is None:
        raise HTTPException(404, "Invalid or unknown secure link")
    if rec.status != "pending":
        raise HTTPException(410, "This secure link was already used")
    if as_aware(rec.expires_at) < datetime.now(timezone.utc):
        rec.status = "expired"
        raise HTTPException(410, "This secure link has expired")
    return rec


def complete_sensitive_request(db: Session, rec: SensitiveRequest, ssn: str | None, dob: str | None, ip: str, request_id: str = "") -> dict:
    """Single-use submission — encrypts at rest, stores ONLY masked values in
    any recruiter-readable surface, writes the access audit row."""
    from app.models import Candidate

    rec.status = "completed"
    rec.used_at = datetime.now(timezone.utc)
    rec.used_ip = ip
    cand = db.get(Candidate, rec.candidate_id)
    out: dict[str, str] = {}
    if ssn:
        cand.ssn_encrypted = encrypt_field(ssn)
        cand.ssn_masked = mask_ssn(ssn)
        out["ssn_masked"] = cand.ssn_masked
        db.add(SensitiveAccessLog(organization_id=rec.organization_id, candidate_id=rec.candidate_id, actor="candidate", action="submitted", field="ssn", request_id=request_id))
    if dob:
        cand.dob_encrypted = encrypt_field(dob)
        cand.dob_masked = mask_dob(dob)
        out["dob_masked"] = cand.dob_masked
        db.add(SensitiveAccessLog(organization_id=rec.organization_id, candidate_id=rec.candidate_id, actor="candidate", action="submitted", field="dob", request_id=request_id))
    return out


# ---------- object storage (Phase 5) ----------

ALLOWED_TYPES = {
    "application/pdf": ".pdf",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "text/plain": ".txt",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "text/csv": ".csv",
}
MAX_BYTES = settings.storage_max_mb * 1024 * 1024


def sanitize_filename(name: str) -> str:
    keep = re.sub(r"[^A-Za-z0-9._-]", "_", name or "file").strip("._") or "file"
    return keep[:120]


def validate_upload(content_type: str, size: int, filename: str) -> str:
    """Returns the safe filename; raises 400 on anything suspicious."""
    if content_type not in ALLOWED_TYPES:
        raise HTTPException(400, "File type not allowed")
    if size <= 0 or size > MAX_BYTES:
        raise HTTPException(400, f"File must be between 1 byte and {settings.storage_max_mb} MB")
    if filename.startswith(".") or ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(400, "Unsafe filename")
    return sanitize_filename(filename)


def storage_key_for(org_id: str, kind: str, filename: str) -> str:
    return f"{org_id}/{kind}/{uuid4().hex}-{filename}"


def _s3():
    if not settings.storage_configured:
        raise HTTPException(503, "Object storage not configured (R2_* env)")
    import boto3

    return boto3.client(
        "s3",
        endpoint_url=settings.r2_endpoint,
        aws_access_key_id=settings.r2_access_key,
        aws_secret_access_key=settings.r2_secret,
        region_name="auto",
    )


def presign_upload(storage_key: str, content_type: str, expires_s: int = 600) -> str:
    return _s3().generate_presigned_url(
        "put_object",
        Params={"Bucket": settings.r2_bucket, "Key": storage_key, "ContentType": content_type},
        ExpiresIn=expires_s,
    )


def presign_download(storage_key: str, expires_s: int = 300) -> str:
    return _s3().generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.r2_bucket, "Key": storage_key},
        ExpiresIn=expires_s,
    )


def delete_object(storage_key: str) -> None:
    _s3().delete_object(Bucket=settings.r2_bucket, Key=storage_key)


# ---------- provider abstractions (Phase 7) ----------


class EmailProvider:
    def send(self, to: str, subject: str, body: str, purpose: str = "notification") -> dict:  # pragma: no cover - interface
        raise NotImplementedError


class ResendEmail(EmailProvider):
    def send(self, to: str, subject: str, body: str, purpose: str = "notification") -> dict:
        import httpx

        resp = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            json={"from": settings.email_from, "to": [to], "subject": subject, "text": body},
            timeout=10,
        )
        resp.raise_for_status()
        return {"provider_id": resp.json().get("id", ""), "ok": True}


class LoggingEmail(EmailProvider):
    """Explicit not-configured fallback — logs the intent, never fakes delivery."""

    def send(self, to: str, subject: str, body: str, purpose: str = "notification") -> dict:
        return {"provider_id": "", "ok": False, "reason": "email provider not configured"}


class SmsProvider:
    def send(self, to: str, body: str, purpose: str = "notification") -> dict:  # pragma: no cover - interface
        raise NotImplementedError


class TwilioSms(SmsProvider):
    def send(self, to: str, body: str, purpose: str = "notification") -> dict:
        import httpx

        resp = httpx.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_sid}/Messages.json",
            auth=(settings.twilio_sid, settings.twilio_token),
            data={"From": settings.twilio_from, "To": to, "Body": body},
            timeout=10,
        )
        resp.raise_for_status()
        return {"provider_id": resp.json().get("sid", ""), "ok": True}


class LoggingSms(SmsProvider):
    def send(self, to: str, body: str, purpose: str = "notification") -> dict:
        return {"provider_id": "", "ok": False, "reason": "sms provider not configured"}


class AiProvider:
    def complete(self, system: str, prompt: str, *, feature: str, org_id: str | None = None) -> dict:
        raise NotImplementedError


class GroqAi(AiProvider):
    def complete(self, system: str, prompt: str, *, feature: str, org_id: str | None = None) -> dict:
        import httpx

        resp = httpx.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.groq_api_key}"},
            json={
                "model": "llama-3.1-8b-instant",
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
                "timeout": 15,
            },
            timeout=20,
        )
        resp.raise_for_status()
        data = resp.json()
        usage = data.get("usage", {})
        return {
            "ok": True,
            "text": data["choices"][0]["message"]["content"],
            "prompt_tokens": usage.get("prompt_tokens", 0),
            "completion_tokens": usage.get("completion_tokens", 0),
        }


class UnconfiguredAi(AiProvider):
    def complete(self, system: str, prompt: str, *, feature: str, org_id: str | None = None) -> dict:
        return {"ok": False, "text": "", "reason": "ai provider not configured"}


def email_provider() -> EmailProvider:
    return ResendEmail() if settings.email_configured else LoggingEmail()


def sms_provider() -> SmsProvider:
    return TwilioSms() if settings.sms_configured else LoggingSms()


def ai_provider() -> AiProvider:
    return GroqAi() if settings.ai_configured else UnconfiguredAi()


def json_dumps(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), default=str)
