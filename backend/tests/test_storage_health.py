"""Phase 5/10 — file upload validation + signed URLs; health endpoints;
settings fail-fast; request-ID middleware."""
from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.services import sanitize_filename, validate_upload
from app.settings import ConfigurationError, Settings
from tests.conftest import bearer, login


def test_upload_validation(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    ok = client.post("/org/files/request-upload", json={"filename": "resume.pdf", "content_type": "application/pdf", "size_bytes": 5000}, headers=a)
    assert ok.status_code == 200
    body = ok.json()
    assert "upload_url" in body and "X-Amz-Signature" in body["upload_url"]  # real presigned PUT
    assert body["storage_key"].startswith(f"{seed['org_a'].id}/resume/")

    bad_type = client.post("/org/files/request-upload", json={"filename": "virus.exe", "content_type": "application/x-msdownload", "size_bytes": 10}, headers=a)
    assert bad_type.status_code == 400
    too_big = client.post("/org/files/request-upload", json={"filename": "big.pdf", "content_type": "application/pdf", "size_bytes": 26 * 1024 * 1024}, headers=a)
    assert too_big.status_code == 400
    pathy = client.post("/org/files/request-upload", json={"filename": "../evil.pdf", "content_type": "application/pdf", "size_bytes": 10}, headers=a)
    assert pathy.status_code == 400


def test_storage_not_configured_is_503_not_fake(monkeypatch):
    s = Settings(env="local", database_url="sqlite://", secret_key="x" * 32, sensitive_data_key="y" * 32,
                 r2_endpoint="", r2_bucket="", r2_access_key="", r2_secret="")
    assert s.storage_configured is False
    # calling the real signer without config raises 503 — never a fake URL
    from app import services

    monkeypatch.setattr(services, "settings", s)
    with pytest.raises(HTTPException) as ei:
        services.presign_download("some/key")
    assert ei.value.status_code == 503


def test_sanitize_filename():
    assert sanitize_filename("../../etc/passwd") == "_etc_passwd" or ".." not in sanitize_filename("../../etc/passwd")
    assert "/" not in sanitize_filename("a/b/c.pdf")
    assert sanitize_filename("") == "file"


def test_health_endpoints(client):
    assert client.get("/health/live").json()["status"] == "ok"
    ready = client.get("/health/ready").json()
    assert ready["checks"]["database"] is True
    assert ready["status"] == "ok"


def test_production_settings_fail_fast():
    # production WITHOUT secrets refuses to boot
    with pytest.raises(ConfigurationError):
        Settings(env="production", database_url="sqlite:///./x.db", secret_key="short", sensitive_data_key="y" * 32).validate()
    with pytest.raises(ConfigurationError):
        Settings(env="production", database_url="postgres://x", secret_key="s" * 40, sensitive_data_key="y" * 32, cors_origins=[]).validate()
    # production WITH required config validates; optional integrations stay None → labeled "not configured"
    s = Settings(env="production", database_url="postgres://x", secret_key="s" * 40, sensitive_data_key="y" * 32,
                 cors_origins=["https://app.yourats.com"], r2_endpoint="", r2_bucket="", r2_access_key="", r2_secret="",
                 resend_api_key="", groq_api_key="")
    s.validate()
    assert s.email_configured is False and s.ai_configured is False and s.storage_configured is False


def test_request_id_middleware_roundtrip(client):
    r = client.get("/health/live", headers={"X-Request-ID": "rid-123"})
    assert r.headers.get("X-Request-ID") == "rid-123"
    r2 = client.get("/health/live")
    assert len(r2.headers.get("X-Request-ID", "")) >= 8  # generated when absent


def test_security_headers_present(client):
    r = client.get("/health/live")
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert r.headers.get("X-Frame-Options").lower() == "deny"
    _ = bearer, login  # keep imports referenced
