"""Phase 3 — auth: signed tokens, rotation, reuse detection, reset, MFA, rate limit."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.models import LoginAttempt, PasswordReset, User
from app.security import new_one_time_token
from tests.conftest import bearer, login


def test_login_issues_signed_tokens(client, seed):
    tokens = login(client, "admin@alpha.com", "CorrectHorse9!")
    r = client.get("/auth/me", headers=bearer(tokens))
    assert r.status_code == 200
    me = r.json()
    assert me["org_id"] == seed["org_a"].id and me["role"] == "admin" and me["kind"] == "user"


def test_bad_password_rejected_and_audited(client, db, seed):
    r = client.post("/auth/login", json={"email": "admin@alpha.com", "password": "wrong"})
    assert r.status_code == 401
    assert db.query(LoginAttempt).filter(LoginAttempt.ok.is_(False)).count() >= 1


def test_refresh_rotates_and_burns_family_on_reuse(client, db, seed):
    tokens = login(client, "admin@alpha.com", "CorrectHorse9!")
    rt1 = tokens["refresh_token"]
    r1 = client.post("/auth/refresh", json={"refresh_token": rt1})
    assert r1.status_code == 200
    rt2 = r1.json()["refresh_token"]
    # REUSE of the rotated rt1 → whole family dies (stolen-token detection)
    assert client.post("/auth/refresh", json={"refresh_token": rt1}).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": rt2}).status_code == 401
    # access token is short-lived and not retroactively killed
    assert client.get("/auth/me", headers=bearer(tokens)).status_code == 200


def test_tampered_token_rejected(client):
    r = client.get("/auth/me", headers={"Authorization": "Bearer eyJhbGciOiJIUzI1NiJ9.forge.sig"})
    assert r.status_code == 401


def test_password_reset_kills_sessions(client, db, seed):
    tokens = login(client, "admin@alpha.com", "CorrectHorse9!")
    raw, token_hash = new_one_time_token()
    db.add(PasswordReset(user_kind="user", user_id=seed["admin_a"].id, token_hash=token_hash,
                         expires_at=datetime.now(timezone.utc) + timedelta(minutes=30)))
    db.commit()
    r = client.post("/auth/password-reset/confirm", json={"token": raw, "new_password": "NewPassword99!"})
    assert r.status_code == 200
    # every refresh token died with the reset
    assert client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).status_code == 401
    # the new password works
    assert client.post("/auth/login", json={"email": "admin@alpha.com", "password": "NewPassword99!"}).status_code == 200


def test_reset_confirm_rejects_bogus_token(client):
    r = client.post("/auth/password-reset/confirm", json={"token": "bogus", "new_password": "NewPassword99!"})
    assert r.status_code == 400


def test_no_account_enumeration(client):
    r1 = client.post("/auth/password-reset/request", json={"email": "ghost@nowhere.com"})
    r2 = client.post("/auth/password-reset/request", json={"email": "admin@alpha.com"})
    assert r1.json() == r2.json()


def test_mfa_enrollment_and_login_challenge(client, db, seed):
    tokens = login(client, "admin@alpha.com", "CorrectHorse9!")
    r = client.post("/auth/mfa/start", headers=bearer(tokens))
    assert r.status_code == 200 and "provisioning_uri" in r.json()
    import pyotp

    user = db.query(User).filter(User.email == "admin@alpha.com").first()
    code = pyotp.TOTP(user.mfa_secret).now()
    rv = client.post("/auth/mfa/verify", json={"code": code}, headers=bearer(tokens))
    assert rv.status_code == 200 and rv.json()["mfa_enabled"] is True
    # login now REQUIRES a valid TOTP
    r_nocode = client.post("/auth/login", json={"email": "admin@alpha.com", "password": "CorrectHorse9!"})
    assert r_nocode.status_code == 401 and "MFA" in r_nocode.json()["detail"]
    assert client.post("/auth/login", json={"email": "admin@alpha.com", "password": "CorrectHorse9!", "totp": "000000"}).status_code == 401
    r_ok = client.post("/auth/login", json={"email": "admin@alpha.com", "password": "CorrectHorse9!", "totp": pyotp.TOTP(user.mfa_secret).now()})
    assert r_ok.status_code == 200


def test_login_rate_limit_blocks_after_10_failures(client):
    for _ in range(10):
        client.post("/auth/login", json={"email": "rec@alpha.com", "password": "nope"})
    r = client.post("/auth/login", json={"email": "rec@alpha.com", "password": "RecruitPass7!"})
    assert r.status_code == 429  # even the CORRECT password is blocked now


def test_platform_login_and_separation(client, seed):
    tokens = login(client, "owner@arym.com", "OwnerSecret12!")
    me = client.get("/auth/me", headers=bearer(tokens)).json()
    assert me["kind"] == "platform" and me["org_id"] is None
