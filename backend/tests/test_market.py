"""v179 — the freelancer market: manager shares a job with SLOTS + a gross
weekly RANGE + a MANDATORY commission/payout/point-of-contact; freelancers
submit directly (the claim step is gone — a slot is consumed by the first
submission of each distinct freelancer); the agency reads engaged-freelancer
profiles (active candidates / packets / response rate) and marks PAID
freelancers verified. Additive on the bench v1/v2 flow — nothing existing
changes."""
from __future__ import annotations

from app.db import SessionLocal
from app.models import Client, Job, Organization, User
from app.security import hash_password
from tests.conftest import bearer, login


def _mk_world(db):
    """alpha org's manager + three freelancers + one open job (client wired)."""
    org = db.query(Organization).filter(Organization.slug == "alpha").first()
    manager = User(organization_id=org.id, email="mgr@alpha.com",
                   password_hash=hash_password("MgrPass12!"),
                   first_name="Meera", last_name="Manager", role="manager")
    fl = []
    for i in (1, 2, 3):
        fl.append(User(organization_id=org.id, email=f"f{i}@alpha.com",
                       password_hash=hash_password(f"FreePass{i}!"),
                       first_name=f"Freya{i}", last_name="Bench", role="freelancer"))
    db.add_all([manager, *fl])
    db.commit()
    client = db.query(Client).filter(Client.organization_id == org.id).first()
    job = Job(organization_id=org.id, client_id=client.id, title="ICU Night RN — Denver",
              discipline="RN", city="Denver", state="CO", status="open", pay_rate="$52/hr")
    db.add(job)
    db.commit()
    return org, manager, job, fl


def _job_payload():
    return {
        "network_visible": True,
        "slots": 2,
        "weekly_pay_min": "$1,800",
        "weekly_pay_max": "$2,400",
        "commission": "$300 per placement",
        "payout": "Weekly — every Friday",
        "poc_name": "Meera Manager",
        "poc_phone": "+1-720-555-0148",
        "poc_email": "meera@arym.com",
    }


def test_manager_shares_job_with_slots_range_payout_poc(client, db, seed):
    _, manager, job, _ = _mk_world(db)
    h = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    r = client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["network_visible"] is True
    assert body["slots_total"] == 2
    assert body["slots_taken"] == 0
    assert body["weekly_pay_min"] == "$1,800"
    assert body["weekly_pay_max"] == "$2,400"
    # the display value fills itself from the range
    assert body["weekly_pay"] == "$1,800–$2,400"
    # v179 — the payout promise + the point of contact round-trip
    assert body["market_payout"] == "Weekly — every Friday"
    assert body["market_poc_name"] == "Meera Manager"
    assert body["market_poc_phone"] == "+1-720-555-0148"
    assert body["market_poc_email"] == "meera@arym.com"


def test_manager_reads_market_state(client, db, seed):
    """GET /jobs/{id}/market — the share dialog's prefill + live slot state."""
    _, manager, job, _ = _mk_world(db)
    h = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=h)
    state = client.get(f"/api/v1/jobs/{job.id}/market", headers=h).json()
    assert state["network_visible"] is True
    assert state["slots_total"] == 2 and state["slots_left"] == 2
    assert state["market_payout"] == "Weekly — every Friday"
    assert state["market_poc_email"] == "meera@arym.com"


def test_share_requires_commission_payout_and_poc(client, db, seed):
    _, manager, job, _ = _mk_world(db)
    h = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    # no commission → 400
    body = {k: v for k, v in _job_payload().items() if k != "commission"}
    r = client.post(f"/api/v1/jobs/{job.id}/market-share", json=body, headers=h)
    assert r.status_code == 400 and "commission" in r.json()["detail"].lower()
    # no payout → 400
    body = {k: v for k, v in _job_payload().items() if k != "payout"}
    r = client.post(f"/api/v1/jobs/{job.id}/market-share", json=body, headers=h)
    assert r.status_code == 400 and "payout" in r.json()["detail"].lower()
    # no point of contact → 400
    body = {k: v for k, v in _job_payload().items() if k not in ("poc_name", "poc_phone", "poc_email")}
    r = client.post(f"/api/v1/jobs/{job.id}/market-share", json=body, headers=h)
    assert r.status_code == 400 and "point of contact" in r.json()["detail"].lower()
    # the job never went live on any failed share
    job_after = db.query(Job).filter(Job.id == job.id).first()
    db.refresh(job_after)
    assert job_after.network_visible is False


def test_recruiter_cannot_share_to_market(client, db, seed):
    _, _, job, _ = _mk_world(db)
    h = bearer(login(client, "rec@alpha.com", "RecruitPass7!"))
    r = client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=h)
    assert r.status_code == 403


def test_freelancer_feed_recruiter_columns_minus_client(client, db, seed):
    _, manager, job, _ = _mk_world(db)
    mh = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    assert client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=mh).status_code == 200
    fh = bearer(login(client, "f1@alpha.com", "FreePass1!"))
    r = client.get("/api/v1/network/market-jobs", headers=fh)
    assert r.status_code == 200
    item = next(i for i in r.json()["items"] if i["id"] == job.id)
    # the recruiter-style columns the owner asked for
    assert "internal_job_id" in item and "status" in item and "openings" in item
    assert item["facility"]  # the hospital/workplace shows
    assert item["slots_total"] == 2 and item["slots_left"] == 2
    assert item["my_submissions"] == 0
    # v179 — the expanded row: agency info + point of contact, NO claim flag
    assert item["market_payout"] == "Weekly — every Friday"
    assert item["poc_name"] == "Meera Manager"
    assert item["poc_phone"] == "+1-720-555-0148"
    assert item["poc_email"] == "meera@arym.com"
    assert item["commission"] == "$300 per placement"
    assert item["agency_name"]  # the org's name rides on every feed row
    # the CLIENT column and the claim flag never reach the freelancer feed
    assert "client" not in item
    assert "my_claim" not in item


def test_submit_consumes_slot_and_caps_freelancers(client, db, seed):
    _, manager, job, fl = _mk_world(db)
    mh = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=mh)
    h1 = bearer(login(client, "f1@alpha.com", "FreePass1!"))
    h2 = bearer(login(client, "f2@alpha.com", "FreePass2!"))
    h3 = bearer(login(client, "f3@alpha.com", "FreePass3!"))

    # freelancer 1 submits — no claim step, straight to submit → 201
    r1 = client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h1, json={
        "first_name": "Kiran", "last_name": "Patil", "email": "kiran@cand.com", "discipline": "RN",
    })
    assert r1.status_code == 201, r1.text
    feed1 = next(i for i in client.get("/api/v1/network/market-jobs", headers=h1).json()["items"] if i["id"] == job.id)
    assert feed1["slots_taken"] == 1 and feed1["slots_left"] == 1
    assert feed1["my_submissions"] == 1

    # the SAME freelancer adds a second candidate — no extra slot needed
    r1b = client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h1, json={
        "first_name": "Ravi", "last_name": "Menon", "email": "ravi@cand.com", "discipline": "RN",
    })
    assert r1b.status_code == 201, r1b.text
    feed1b = next(i for i in client.get("/api/v1/network/market-jobs", headers=h1).json()["items"] if i["id"] == job.id)
    assert feed1b["slots_taken"] == 1 and feed1b["my_submissions"] == 2

    # freelancer 2 takes the last slot
    r2 = client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h2, json={
        "first_name": "Sara", "last_name": "Khan", "email": "sara@cand.com", "discipline": "RN",
    })
    assert r2.status_code == 201, r2.text
    # full house — freelancer 3 is blocked with a clear message
    r3 = client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h3, json={
        "first_name": "Nina", "last_name": "Roy", "email": "nina@cand.com", "discipline": "RN",
    })
    assert r3.status_code == 409 and "slots" in r3.json()["detail"].lower()
    # freelancer 1 is still allowed (already engaged)
    r1c = client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h1, json={
        "first_name": "Dev", "last_name": "Rao", "email": "dev@cand.com", "discipline": "RN",
    })
    assert r1c.status_code == 201


def test_engaged_board_shows_freelancers_working(client, db, seed):
    _, manager, job, fl = _mk_world(db)
    mh = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=mh)
    # nobody engaged yet
    empty = client.get("/api/v1/network/market-engaged", headers=mh).json()
    assert empty["total"] == 0
    h1 = bearer(login(client, "f1@alpha.com", "FreePass1!"))
    h2 = bearer(login(client, "f2@alpha.com", "FreePass2!"))
    client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h1, json={
        "first_name": "Kiran", "last_name": "Patil", "email": "kiran@cand.com", "discipline": "RN"})
    client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h1, json={
        "first_name": "Ravi", "last_name": "Menon", "email": "ravi@cand.com", "discipline": "RN"})
    client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h2, json={
        "first_name": "Sara", "last_name": "Khan", "email": "sara@cand.com", "discipline": "RN"})
    board = client.get("/api/v1/network/market-engaged", headers=mh).json()["items"]
    assert {b["freelancer_name"] for b in board} == {"Freya1 Bench", "Freya2 Bench"}
    by_name = {b["freelancer_name"]: b for b in board}
    assert by_name["Freya1 Bench"]["submissions"] == 2
    assert by_name["Freya2 Bench"]["submissions"] == 1
    assert all(b["job_title"] == "ICU Night RN — Denver" for b in board)


def test_engaged_profile_stats_and_paid_verify(client, db, seed):
    _, manager, job, fl = _mk_world(db)
    mh = bearer(login(client, "mgr@alpha.com", "MgrPass12!"))
    client.post(f"/api/v1/jobs/{job.id}/market-share", json=_job_payload(), headers=mh)
    h1 = bearer(login(client, "f1@alpha.com", "FreePass1!"))
    sub = client.post(f"/api/v1/network/jobs/{job.id}/market-submit", headers=h1, json={
        "first_name": "Kiran", "last_name": "Patil", "email": "kiran@cand.com",
        "discipline": "RN", "resume_file_name": "kiran-resume.pdf",
    })
    assert sub.status_code == 201, sub.text

    stats = client.get(f"/api/v1/market/freelancers/{fl[0].id}/stats", headers=mh).json()
    assert stats["submissions"] == 1
    assert stats["active_candidates"] == 1
    assert stats["packets"] == 1  # resume attached = packet ready
    assert stats["response_rate"] == 0  # NEW stage — no agency response yet
    assert stats["verified"] is False and stats["claimed_jobs"] == 1  # jobs engaged

    # the agency marks the payment — badge on, agency name recorded
    paid = client.post(f"/api/v1/market/freelancers/{fl[0].id}/profile",
                       json={"verified": True, "agency_name": "Freya Staffing Co"}, headers=mh)
    assert paid.status_code == 200 and paid.json()["verified"] is True
    assert paid.json()["agency_name"] == "Freya Staffing Co"
    assert paid.json()["paid_at"] is not None

    # the freelancer's own board now carries the verified profile
    # (v179: /network/market-profile — the freelancer-surface verification card)
    mine = client.get("/api/v1/network/market-profile", headers=h1).json()
    assert mine["profile"]["verified"] is True
    assert mine["profile"]["agency_name"] == "Freya Staffing Co"


def test_freelancer_blocked_from_market_management(client, db, seed):
    _, manager, job, fl = _mk_world(db)
    h1 = bearer(login(client, "f1@alpha.com", "FreePass1!"))
    # the deps allowlist refuses /market/* for freelancer accounts outright
    assert client.get(f"/api/v1/market/freelancers/{fl[0].id}/stats", headers=h1).status_code == 403
    # the engaged board is /network/* (allowlist passes) but management-gated
    assert client.get("/api/v1/network/market-engaged", headers=h1).status_code == 403
