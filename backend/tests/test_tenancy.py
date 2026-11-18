"""Phase 3 — tenant isolation + role enforcement + billing entitlements."""
from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.routers.billing import require_active_subscription
from tests.conftest import bearer, login


def test_cross_org_candidate_read_is_404(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    b = bearer(login(client, "admin@beta.com", "BetaAdmin5!"))
    assert client.get(f"/org/candidates/{seed['cand_a'].id}", headers=a).status_code == 200
    # Beta admin manipulates the ID → 404, never Beta data, never a leak
    assert client.get(f"/org/candidates/{seed['cand_a'].id}", headers=b).status_code == 404


def test_candidate_list_scoped_to_org(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    names = {i["last_name"] for i in client.get("/org/candidates", headers=a).json()["items"]}
    assert "Nurse" in names and "Tech" not in names


def test_candidates_created_stay_in_own_org(client, db, seed):
    a = bearer(login(client, "admin@beta.com", "BetaAdmin5!"))
    r = client.post("/org/candidates", json={"first_name": "New", "last_name": "BetaCand"}, headers=a)
    assert r.status_code == 201
    from app.models import Candidate

    assert db.query(Candidate).filter(Candidate.last_name == "BetaCand").first().organization_id == seed["org_b"].id


def test_recruiter_cannot_decrypt_full_sensitive(client, seed):
    rec = bearer(login(client, "rec@alpha.com", "RecruitPass7!"))
    assert client.get(f"/sensitive/{seed['cand_a'].id}/full", headers=rec).status_code == 403


def test_recruiter_cannot_manage_platform(client, seed):
    rec = bearer(login(client, "rec@alpha.com", "RecruitPass7!"))
    assert client.get("/platform/orgs", headers=rec).status_code == 403
    assert client.post("/platform/orgs/x/suspend", json={"reason": "nope"}, headers=rec).status_code == 403


def test_suspended_org_gets_402(client, db, seed):
    assert require_active_subscription(db, seed["org_a"].id).id == seed["org_a"].id
    seed["org_a"].status = "suspended"
    db.commit()
    with pytest.raises(HTTPException) as ei:
        require_active_subscription(db, seed["org_a"].id)
    assert ei.value.status_code == 402


def test_pagination_is_enforced(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    assert client.get("/org/candidates?page=0", headers=a).status_code == 422
    assert client.get("/org/candidates?page=1&page_size=1000", headers=a).status_code == 422


def test_files_are_org_scoped(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    b = bearer(login(client, "admin@beta.com", "BetaAdmin5!"))
    up = client.post("/org/files/request-upload", json={
        "filename": "resume.pdf", "content_type": "application/pdf", "size_bytes": 12345}, headers=a)
    assert up.status_code == 200
    file_id = up.json()["file_id"]
    assert client.post(f"/org/files/{file_id}/complete", headers=b).status_code == 404
    assert client.get(f"/org/files/{file_id}/download", headers=b).status_code == 404
