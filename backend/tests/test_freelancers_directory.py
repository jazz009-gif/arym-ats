"""Freelancer unit — /api/v1/freelancers contract tests.

Mirrors test_compat_submissions.py's approach: the shared conftest seed
(two orgs, roles) + login/bearer helpers, the whole DB in in-memory SQLite.
Coverage: auth, org isolation (cross-org 404), create validation, PATCH
profile fields, the status lifecycle (active → paused → offboarded),
status-chip counts, search + status filters, pagination, audit rows.

Integration note (release-candidate): this file originally began with
`from conftest import bearer, login`, which only resolves when pytest is
invoked with backend/ itself on sys.path and silently breaks under the
tests package (tests/__init__.py) — the collection error PR #2 shipped
with. The package import below is the same pattern test_platform.py uses;
no working-directory dependence remains.
"""
from __future__ import annotations

from tests.conftest import bearer, login

from app.models import Activity, Freelancer


def _rec(client) -> dict:
    return bearer(login(client, "rec@alpha.com", "RecruitPass7!"))


def _admin_alpha(client) -> dict:
    return bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))


def _admin_beta(client) -> dict:
    return bearer(login(client, "admin@beta.com", "BetaAdmin5!"))


def _payload(**overrides) -> dict:
    body = {
        "first_name": "Freya",
        "last_name": "Fontenot",
        "email": "freya@example.com",
        "phone": "555-0101",
        "discipline": "RN",
        "city": "Austin",
        "state": "tx",
        "hourly_rate": "45",
        "notes": "ICU background",
    }
    body.update(overrides)
    return body


def test_freelancers_require_auth(client):
    assert client.get("/api/v1/freelancers").status_code == 401
    assert client.post("/api/v1/freelancers", json=_payload()).status_code == 401


def test_create_returns_201(client, seed):
    r = client.post("/api/v1/freelancers", json=_payload(), headers=_rec(client))
    assert r.status_code == 201, r.text
    row = r.json()
    assert row["first_name"] == "Freya"
    assert row["name"] == "Freya Fontenot"
    assert row["status"] == "active"
    assert row["state"] == "TX"  # normalized upper
    assert row["created_at"]


def test_create_requires_full_name(client, seed):
    headers = _rec(client)
    r = client.post("/api/v1/freelancers", json={"first_name": "Solo"}, headers=headers)
    assert r.status_code == 400
    r = client.post("/api/v1/freelancers", json={"first_name": " ", "last_name": "X"}, headers=headers)
    assert r.status_code == 400


def test_create_rejects_unknown_status(client, seed):
    r = client.post("/api/v1/freelancers", json=_payload(status="bogus"), headers=_rec(client))
    assert r.status_code == 400


def test_list_is_org_scoped(client, seed):
    for name in (("Ada", "One"), ("Ben", "Two")):
        client.post(
            "/api/v1/freelancers",
            json=_payload(first_name=name[0], last_name=name[1]),
            headers=_rec(client),
        )
    # org A sees both
    r = client.get("/api/v1/freelancers", headers=_rec(client))
    assert r.status_code == 200
    data = r.json()
    assert data["total"] == 2
    assert data["counts"] == {"all": 2, "active": 2, "paused": 0, "offboarded": 0}
    # org B sees none
    r = client.get("/api/v1/freelancers", headers=_admin_beta(client))
    assert r.json()["total"] == 0


def test_get_by_id_and_cross_org_404(client, seed):
    created = client.post("/api/v1/freelancers", json=_payload(), headers=_rec(client)).json()
    r = client.get(f"/api/v1/freelancers/{created['id']}", headers=_rec(client))
    assert r.status_code == 200
    assert r.json()["id"] == created["id"]
    # org B's admin gets the same 404 a missing id gives
    r = client.get(f"/api/v1/freelancers/{created['id']}", headers=_admin_beta(client))
    assert r.status_code == 404
    assert client.get("/api/v1/freelancers/missing-id", headers=_rec(client)).status_code == 404


def test_patch_updates_profile_fields(client, seed):
    created = client.post("/api/v1/freelancers", json=_payload(), headers=_rec(client)).json()
    r = client.patch(
        f"/api/v1/freelancers/{created['id']}",
        json={"email": "new@example.com", "discipline": "PT", "hourly_rate": "52", "notes": "updated"},
        headers=_admin_alpha(client),
    )
    assert r.status_code == 200
    row = r.json()
    assert row["email"] == "new@example.com"
    assert row["discipline"] == "PT"
    assert row["hourly_rate"] == "52"
    assert row["notes"] == "updated"
    # untouched fields stay
    assert row["first_name"] == "Freya"


def test_patch_validates_status_and_names(client, seed):
    created = client.post("/api/v1/freelancers", json=_payload(), headers=_rec(client)).json()
    url = f"/api/v1/freelancers/{created['id']}"
    assert client.patch(url, json={"status": "bogus"}, headers=_rec(client)).status_code == 400
    assert client.patch(url, json={"first_name": " "}, headers=_rec(client)).status_code == 400


def test_status_lifecycle_updates_counts(client, seed):
    a = client.post("/api/v1/freelancers", json=_payload(first_name="Ada", last_name="One"), headers=_rec(client)).json()
    b = client.post("/api/v1/freelancers", json=_payload(first_name="Ben", last_name="Two"), headers=_rec(client)).json()
    for fid, target in ((a["id"], "paused"), (b["id"], "offboarded")):
        r = client.patch(f"/api/v1/freelancers/{fid}", json={"status": target}, headers=_rec(client))
        assert r.status_code == 200
        assert r.json()["status"] == target
    data = client.get("/api/v1/freelancers", headers=_rec(client)).json()
    assert data["counts"] == {"all": 2, "active": 0, "paused": 1, "offboarded": 1}
    # offboarded → back to active works too (re-hire)
    r = client.patch(f"/api/v1/freelancers/{b['id']}", json={"status": "active"}, headers=_rec(client))
    assert r.json()["status"] == "active"


def test_search_and_status_filter(client, seed):
    client.post("/api/v1/freelancers", json=_payload(first_name="Ada", last_name="Nurse", discipline="RN"), headers=_rec(client))
    client.post("/api/v1/freelancers", json=_payload(first_name="Ben", last_name="Tech", discipline="PT", email="ben@x.com"), headers=_rec(client))
    rows = client.get("/api/v1/freelancers", headers=_rec(client)).json()["items"]
    ben_id = next(r["id"] for r in rows if r["first_name"] == "Ben")
    r = client.patch(f"/api/v1/freelancers/{ben_id}", json={"status": "paused"}, headers=_rec(client))
    assert r.status_code == 200

    data = client.get("/api/v1/freelancers?q=nurse", headers=_rec(client)).json()
    assert data["total"] == 1 and data["items"][0]["first_name"] == "Ada"
    data = client.get("/api/v1/freelancers?q=ben@x", headers=_rec(client)).json()
    assert data["total"] == 1 and data["items"][0]["first_name"] == "Ben"
    data = client.get("/api/v1/freelancers?status=paused", headers=_rec(client)).json()
    assert data["total"] == 1 and data["items"][0]["first_name"] == "Ben"
    data = client.get("/api/v1/freelancers?status=active", headers=_rec(client)).json()
    assert data["total"] == 1 and data["items"][0]["first_name"] == "Ada"


def test_pagination(client, seed):
    for i in range(4):
        client.post("/api/v1/freelancers", json=_payload(first_name=f"F{i}", last_name="Last"), headers=_rec(client))
    data = client.get("/api/v1/freelancers?page=2&page_size=3", headers=_rec(client)).json()
    assert data["total"] == 4
    assert data["page"] == 2 and data["page_size"] == 3
    assert len(data["items"]) == 1


def test_audit_rows_written(client, seed, db):
    """create + status change each leave an org Activity row (audit trail)."""
    created = client.post("/api/v1/freelancers", json=_payload(), headers=_rec(client)).json()
    r = client.patch(f"/api/v1/freelancers/{created['id']}", json={"status": "offboarded"}, headers=_rec(client))
    assert r.status_code == 200
    kinds = [a.kind for a in db.query(Activity).filter(Activity.organization_id == seed["org_a"].id).all()]
    assert "freelancer.created" in kinds
    assert "freelancer.status" in kinds
    f = db.get(Freelancer, created["id"])
    assert f.status == "offboarded"
    assert f.organization_id == seed["org_a"].id
