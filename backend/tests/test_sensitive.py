"""Phase 4 — sensitive-data vault: one-time tokens, encryption at rest,
masked-only surfaces, single use, expiry, audited break-glass."""
from __future__ import annotations

from app.models import SensitiveAccessLog, SensitiveRequest
from app.services import decrypt_field, mask_dob, mask_ssn
from tests.conftest import bearer, login


def _create_link(client, seed):
    a = bearer(login(client, "rec@alpha.com", "RecruitPass7!"))
    r = client.post("/sensitive/request-link", json={"candidate_id": seed["cand_a"].id}, headers=a)
    assert r.status_code == 200
    return r.json()


def test_mask_shapes(client, seed):
    assert mask_ssn("123456789") == "***-**-6789"
    assert mask_dob("1990-04-15") == "04-15-••••"
    # masked read BEFORE submission is empty
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    r = client.get(f"/sensitive/{seed['cand_a'].id}/masked", headers=a)
    assert r.json() == {"candidate_id": seed["cand_a"].id, "ssn_masked": "", "dob_masked": ""}


def test_full_vault_flow(client, db, seed):
    link = _create_link(client, seed)
    token = link["link"].split("token=")[1]
    # candidate submits on the PUBLIC route — no session
    r = client.post(f"/sensitive/submit/{token}", json={"ssn": "123456789", "dob": "1990-04-15"})
    assert r.status_code == 200
    assert r.json()["ssn_masked"] == "***-**-6789" and r.json()["dob_masked"] == "04-15-••••"

    from app.models import Candidate

    cand = db.get(Candidate, seed["cand_a"].id)
    # encrypted at rest — raw SSN/DOB never stored
    assert cand.ssn_encrypted and "123456789" not in cand.ssn_encrypted
    assert decrypt_field(cand.ssn_encrypted) == "123456789"
    # masked columns readable, full columns never exposed via org API
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    masked = client.get(f"/sensitive/{cand.id}/masked", headers=a).json()
    assert masked["ssn_masked"] == "***-**-6789"
    assert "123456789" not in str(masked)
    # audited
    assert db.query(SensitiveAccessLog).filter(SensitiveAccessLog.action == "submitted").count() == 2


def test_token_is_single_use(client, seed):
    token = _create_link(client, seed)["link"].split("token=")[1]
    assert client.post(f"/sensitive/submit/{token}", json={"ssn": "123456789"}).status_code == 200
    r2 = client.post(f"/sensitive/submit/{token}", json={"ssn": "987654321"})
    assert r2.status_code == 410  # already used — no overwrite path


def test_token_expiry(client, db, seed):
    link = _create_link(client, seed)
    token = link["link"].split("token=")[1]
    from datetime import datetime, timedelta, timezone

    row = db.query(SensitiveRequest).order_by(SensitiveRequest.created_at.desc()).first()
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    r = client.post(f"/sensitive/submit/{token}", json={"ssn": "123456789"})
    assert r.status_code == 410 and "expired" in r.json()["detail"]


def test_invalid_token_404(client):
    assert client.post("/sensitive/submit/not-a-real-token", json={"ssn": "123456789"}).status_code == 404


def test_break_glass_is_audited(client, db, seed):
    link = _create_link(client, seed)
    client.post(f"/sensitive/submit/{link['link'].split('token=')[1]}", json={"ssn": "123456789"})
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    r = client.get(f"/sensitive/{seed['cand_a'].id}/full", headers=a)
    assert r.status_code == 200 and r.json()["ssn"] == "123456789"
    from app.models import AuditLog

    row = db.query(AuditLog).filter(AuditLog.action == "sensitive.decrypted_admin").first()
    assert row is not None and row.actor == "admin@alpha.com"


def test_link_creation_requires_candidate_in_own_org(client, seed):
    b = bearer(login(client, "admin@beta.com", "BetaAdmin5!"))
    r = client.post("/sensitive/request-link", json={"candidate_id": seed["cand_a"].id}, headers=b)
    assert r.status_code == 404
