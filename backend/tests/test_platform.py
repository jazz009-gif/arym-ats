"""Phase 9/11 — platform-owner surface: explicit allow-list, org controls,
cost provenance, announcements (audience+schedule)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.models import PlatformCost
from tests.conftest import bearer, login


def p(client) -> dict:
    return bearer(login(client, "owner@arym.com", "OwnerSecret12!"))


def test_platform_sees_both_orgs(client, seed):
    r = client.get("/platform/orgs", headers=p(client))
    assert r.status_code == 200
    names = {o["slug"] for o in r.json()["items"]}
    assert names == {"alpha", "beta"}


def test_suspend_reactivate_flow(client, db, seed):
    r = client.post(f"/platform/orgs/{seed['org_b'].id}/suspend", json={"reason": "chargeback investigation"}, headers=p(client))
    assert r.json()["status"] == "suspended"
    assert db.get(type(seed["org_b"]), seed["org_b"].id).status == "suspended"
    r2 = client.post(f"/platform/orgs/{seed['org_b'].id}/reactivate", headers=p(client))
    assert r2.json()["status"] == "active"


def test_costs_require_data_source_and_sum_by_it(client, db, seed):
    h = p(client)
    r1 = client.post("/platform/costs", json={"category": "hosting", "provider": "vercel", "amount": 20.0,
                                              "period": "2026-11", "data_source": "provider_reported"}, headers=h)
    assert r1.status_code == 201
    r2 = client.post("/platform/costs", json={"category": "ai", "provider": "groq", "amount": 12.5,
                                              "period": "2026-11", "data_source": "estimated"}, headers=h)
    assert r2.status_code == 201
    bad = client.post("/platform/costs", json={"category": "x", "amount": 1, "period": "2026-11",
                                               "data_source": "made_up"}, headers=h)
    assert bad.status_code == 422  # provenance enum enforced
    summary = client.get("/platform/costs?period=2026-11", headers=h).json()
    assert summary["totals_by_data_source"]["provider_reported"] == 20.0
    assert summary["totals_by_data_source"]["estimated"] == 12.5


def test_announcements_audience_and_schedule(client, db, seed):
    h = p(client)
    r1 = client.post("/platform/announcements", json={"message": "All hands maintenance window", "audience": "all"}, headers=h)
    assert r1.status_code == 201 and r1.json()["scheduled_at"] is None
    r2 = client.post("/platform/announcements", json={"message": "Alpha only notice", "audience": "org",
                                                      "org_id": seed["org_a"].id,
                                                      "scheduled_at": (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")}, headers=h)
    assert r2.status_code == 201
    listed = client.get("/platform/announcements", headers=h).json()["items"]
    statuses = {i["message"]: i["status"] for i in listed}
    assert statuses["All hands maintenance window"] == "sent"
    assert statuses["Alpha only notice"] == "scheduled"
    bad = client.post("/platform/announcements", json={"message": "bad org", "audience": "org", "org_id": "nope"}, headers=h)
    assert bad.status_code == 400


def test_settings_roundtrip(client, seed):
    h = p(client)
    client.post("/platform/settings", json={"key": "maintenance_mode", "value": {"on": True, "message": "brb"}}, headers=h)
    data = client.get("/platform/settings", headers=h).json()
    assert data["maintenance_mode"] == {"on": True, "message": "brb"}


def test_crash_reports_reach_platform(client, db, seed):
    db.add(type(db.query(None).first()) if False else __import__("app.models", fromlist=["CrashReport"]).CrashReport(
        organization_id=seed["org_a"].id, page="/dashboard", message="boom", source="frontend", severity="error"))
    db.commit()
    items = client.get("/platform/crashes", headers=p(client)).json()["items"]
    assert any(c["message"] == "boom" for c in items)
