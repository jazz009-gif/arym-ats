"""ARYM Bench (freelance recruiter network) — /api/v1/bench/* on real models.

Covers the spec's v1 flow (docs/ARYM_Freelancer_Network_Spec_v1.md, FINAL
26-Nov): the manager shares unfilled jobs + invites freelancers, the
freelancer sees ONLY network-shared jobs and submits candidates with basic
fields, the manager accepts (split recorded) or rejects, the candidate
enters the agency pipeline, and the freelancer stays fenced out of every
internal surface (require_auth refuses role=freelancer everywhere else).

Fixtures use the frontend's own endpoints: /api/v1/auth/login → Bearer token.
"""
from __future__ import annotations

import pytest

from app.models import Candidate, Job, Submission

V1 = "/api/v1"


def _ui(client, email: str, password: str) -> dict:
    r = client.post(f"{V1}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def bench(db, seed):
    """Org A: one network-shared job (commission 25), one internal job, one
    more open job the manager can share later."""
    org = seed["org_a"]
    jobs = [
        Job(organization_id=org.id, client_id=seed["client_a"].id, title="ICU RN",
            discipline="RN", city="Sacramento", state="CA", pay_rate="80",
            source_job_id="2001", source_job_key="2001", network_visible=True,
            network_commission_pct=25.0),
        Job(organization_id=org.id, client_id=seed["client_a"].id, title="Med-Surg Nights",
            discipline="RN", city="Portland", state="OR", pay_rate="72",
            source_job_id="2002", source_job_key="2002"),
        Job(organization_id=org.id, client_id=seed["client_a"].id, title="ER RN",
            discipline="RN", city="Sacramento", state="CA", pay_rate="80",
            source_job_id="2003", source_job_key="2003"),
    ]
    db.add_all(jobs)
    db.commit()
    return {"org": org, "jobs": jobs}


def _invite(client, headers, email="fl@alpha.com", first="Farah", last="Freelance") -> dict:
    r = client.post(f"{V1}/bench/freelancers",
                    json={"email": email, "first_name": first, "last_name": last}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def _submit(client, fl_headers, job_id, email="nina@example.com", **overrides) -> dict:
    body = {"job_id": job_id, "first_name": "Nina", "last_name": "Bench", "email": email,
            "phone": "555-0200", "discipline": "RN", "resume_text": "6 yrs ICU", "notes": "available Jan"}
    body.update(overrides)
    r = client.post(f"{V1}/bench/submit", json=body, headers=fl_headers)
    assert r.status_code == 201, r.text
    return r.json()


def test_invite_creates_a_restricted_freelancer_account(client, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    out = _invite(client, admin)
    assert out["role"] == "freelancer" and out["temp_password"]
    assert "not shown again" in out["note"]
    # the freelancer logs in with the one-time password and is a member of the agency org
    fl = _ui(client, "fl@alpha.com", out["temp_password"])
    me = client.get(f"{V1}/auth/me", headers=fl).json()
    assert me["role"] == "freelancer" and me["organization_name"] == "Alpha Health Staffing"
    # duplicate email in the same org is refused
    assert client.post(f"{V1}/bench/freelancers", json={"email": "fl@alpha.com", "first_name": "X"},
                       headers=admin).status_code == 409


def test_freelancer_is_fenced_out_of_the_internal_app(client, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl = _ui(client, "fl@alpha.com", _invite(client, admin)["temp_password"])
    # the whole internal surface refuses role=freelancer
    for path in ("/jobs", "/candidates", "/submissions/submitted-list", "/dashboard/recruiter",
                 "/manager/recruiters", "/clients/coversheets"):
        assert client.get(f"{V1}{path}", headers=fl).status_code == 403, path
    assert client.post(f"{V1}/candidates", json={"first_name": "X", "last_name": "Y"}, headers=fl).status_code == 403
    assert client.post(f"{V1}/jobs", json={"title": "Sneaky"}, headers=fl).status_code == 403
    # the bench's MANAGER surfaces are closed to freelancers too
    assert client.get(f"{V1}/bench/freelancers", headers=fl).status_code == 403
    assert client.get(f"{V1}/bench/submissions", headers=fl).status_code == 403
    assert client.get(f"{V1}/bench/jobs", headers=fl).status_code == 403
    # internal staff cannot ride the freelancer surfaces either
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    assert client.get(f"{V1}/bench/feed", headers=rec).status_code == 403
    # a fully-formed body still hits the role guard (422 would be validation,
    # 403 proves the endpoint itself refuses non-freelancers)
    full = {"job_id": "x", "first_name": "N", "last_name": "B", "email": "n@x.com"}
    assert client.post(f"{V1}/bench/submit", json=full, headers=rec).status_code == 403
    # but the harmless stubs (bell, tasks, maintenance banner) still answer
    assert client.get(f"{V1}/notifications", headers=fl).status_code == 200
    assert client.get(f"{V1}/admin/platform-status", headers=fl).status_code == 200


def test_feed_shows_only_network_shared_open_jobs_without_client_names(client, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl = _ui(client, "fl@alpha.com", _invite(client, admin)["temp_password"])
    feed = client.get(f"{V1}/bench/feed", headers=fl).json()["items"]
    assert [x["title"] for x in feed] == ["ICU RN"]  # Med-Surg + ER are not shared
    row = feed[0]
    assert row["commission_pct"] == 25.0 and row["pay_band"] == "80"
    assert "client" not in row and "client_id" not in row and "facility" not in row
    # sharing adds a job to the feed; closing it removes it again
    assert client.patch(f"{V1}/bench/jobs/{bench['jobs'][1].id}/network",
                        json={"network_visible": True, "network_commission_pct": 20}, headers=admin).status_code == 200
    assert {x["title"] for x in client.get(f"{V1}/bench/feed", headers=fl).json()["items"]} == {"ICU RN", "Med-Surg Nights"}
    assert client.patch(f"{V1}/jobs/{bench['jobs'][1].id}", json={"status": "closed"}, headers=admin).status_code == 200
    assert [x["title"] for x in client.get(f"{V1}/bench/feed", headers=fl).json()["items"]] == ["ICU RN"]


def test_network_toggle_enforces_plan_caps_and_commission_rules(client, bench):
    # org_b rides the starter plan: 3 network posts, 2 seats
    beta = _ui(client, "admin@beta.com", "BetaAdmin5!")
    ids = [client.post(f"{V1}/jobs", json={"title": f"Beta Job {i}"}, headers=beta).json()["id"] for i in range(3)]
    for jid in ids:
        assert client.patch(f"{V1}/bench/jobs/{jid}/network", json={"network_visible": True}, headers=beta).status_code == 200
    fourth = client.post(f"{V1}/jobs", json={"title": "Beta Job 4"}, headers=beta).json()["id"]
    r = client.patch(f"{V1}/bench/jobs/{fourth}/network", json={"network_visible": True}, headers=beta)
    assert r.status_code == 409 and "starter plan allows 3" in r.json()["detail"]
    # commission rules
    bad = client.patch(f"{V1}/bench/jobs/{ids[0]}/network",
                       json={"network_visible": True, "network_commission_pct": 150}, headers=beta)
    assert bad.status_code == 400
    # unsharing frees the slot
    assert client.patch(f"{V1}/bench/jobs/{ids[0]}/network", json={"network_visible": False}, headers=beta).status_code == 200
    assert client.patch(f"{V1}/bench/jobs/{fourth}/network", json={"network_visible": True}, headers=beta).status_code == 200


def test_freelancer_submits_and_the_candidate_lands_in_the_agency_org(client, db, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl = _ui(client, "fl@alpha.com", _invite(client, admin)["temp_password"])
    job = bench["jobs"][0]
    row = _submit(client, fl, job.id)
    assert row["stage"] == "NEW" and row["candidate_name"] == "Nina Bench" and row["job_title"] == "ICU RN"
    # candidate provenance: the AGENCY owns it, the freelancer is the source
    cand = db.query(Candidate).filter(Candidate.email == "nina@example.com").one()
    assert cand.organization_id == bench["org"].id
    assert cand.profile_data["source"] == "freelancer" and cand.profile_data["freelancer_name"] == "Farah Freelance"
    sub = db.get(Submission, row["id"])
    assert sub.source == "freelancer" and sub.freelancer_id and sub.recruiter_id is None
    assert sub.meta["deal_sheet"]["bill_rate"] == 80  # deal sheet frozen at submit
    assert sub.meta["bench"]["split_pct"] is None
    # duplicates refused; non-network and closed jobs are invisible
    assert client.post(f"{V1}/bench/submit", json={"job_id": job.id, "first_name": "N", "last_name": "B",
                                                  "email": "nina@example.com"}, headers=fl).status_code == 409
    assert client.post(f"{V1}/bench/submit", json={"job_id": bench["jobs"][2].id, "first_name": "N",
                                                  "last_name": "B", "email": "other@example.com"}, headers=fl).status_code == 404


def test_accept_records_the_split_and_moves_the_candidate_into_the_pipeline(client, db, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl = _ui(client, "fl@alpha.com", _invite(client, admin)["temp_password"])
    row = _submit(client, fl, bench["jobs"][0].id)
    inbox = client.get(f"{V1}/bench/submissions", headers=admin).json()
    assert inbox["total"] == 1
    item = inbox["items"][0]
    assert item["source_kind"] == "freelancer" and item["freelancer_name"] == "Farah Freelance"
    assert item["split_pct"] is None and item["stage"] == "NEW"
    r = client.post(f"{V1}/bench/submissions/{row['id']}/accept", json={"split_pct": 30}, headers=admin)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["stage"] == "APPROVED" and body["split_pct"] == 30
    assert body["split_agreed_by"] == "Al Admin" and body["split_agreed_at"]
    assert body["activity_notes"][-1]["note_type"] == "bench_accepted"
    assert "split 30%" in body["activity_notes"][-1]["note"]
    # the candidate is in the agency pipeline now
    cand = db.get(Candidate, body["candidate_id"])
    assert cand.status == "submitted"
    sub = db.get(Submission, body["id"])
    assert float(sub.split_pct) == 30.0 and sub.meta["bench"]["split_pct"] == 30
    # double review is refused
    assert client.post(f"{V1}/bench/submissions/{row['id']}/accept", json={"split_pct": 40}, headers=admin).status_code == 409
    # the freelancer sees the split, the agency share and the new stage
    mine = client.get(f"{V1}/bench/my-submissions", headers=fl).json()["items"]
    assert mine[0]["stage"] == "APPROVED" and mine[0]["split_pct"] == 30 and mine[0]["agency_pct"] == 70
    # accepted rows ride the manager's normal stage lists (externally submitted)
    rows = client.get(f"{V1}/submissions/submitted-list", headers=admin).json()["items"]
    hit = next(x for x in rows if x["id"] == body["id"])
    assert hit["category"] == "externally_submitted" and hit["source"] == "freelancer"


def test_accept_without_a_split_falls_back_to_the_job_commission(client, db, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl = _ui(client, "fl@alpha.com", _invite(client, admin)["temp_password"])
    # share Med-Surg (no commission) and submit there
    assert client.patch(f"{V1}/bench/jobs/{bench['jobs'][1].id}/network",
                        json={"network_visible": True}, headers=admin).status_code == 200
    row = _submit(client, fl, bench["jobs"][1].id, email="omar@example.com")
    r = client.post(f"{V1}/bench/submissions/{row['id']}/accept", json={}, headers=admin)
    assert r.status_code == 400 and "Split percentage required" in r.json()["detail"]
    # with a job commission in place, the body can omit the split
    client.patch(f"{V1}/bench/jobs/{bench['jobs'][1].id}/network",
                 json={"network_visible": True, "network_commission_pct": 22.5}, headers=admin)
    sub = db.query(Submission).filter(Submission.freelancer_id.isnot(None)).one()
    ok = client.post(f"{V1}/bench/submissions/{sub.id}/accept", json={}, headers=admin)
    assert ok.status_code == 200 and ok.json()["split_pct"] == 22.5


def test_reject_records_a_reason_and_the_freelancer_sees_it(client, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl = _ui(client, "fl@alpha.com", _invite(client, admin)["temp_password"])
    row = _submit(client, fl, bench["jobs"][0].id, email="reject-me@example.com")
    r = client.post(f"{V1}/bench/submissions/{row['id']}/reject",
                    json={"note": "Not enough ICU experience"}, headers=admin)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["stage"] == "REJECTED"
    assert body["activity_notes"][-1]["note"] == "Bench submission rejected — Not enough ICU experience"
    # re-review refused; the freelancer sees REJECTED
    assert client.post(f"{V1}/bench/submissions/{row['id']}/accept", json={"split_pct": 10}, headers=admin).status_code == 409
    mine = client.get(f"{V1}/bench/my-submissions", headers=fl).json()["items"]
    assert mine[0]["stage"] == "REJECTED"
    # overview counts agree
    ov = client.get(f"{V1}/bench/overview", headers=admin).json()["submissions"]
    assert ov["rejected"] == 1 and ov["pending"] == 0 and ov["total"] == 1


def test_freelancers_see_only_their_own_submissions(client, bench):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl1 = _ui(client, "fl1@alpha.com", _invite(client, admin, email="fl1@alpha.com", first="Fara")["temp_password"])
    fl2 = _ui(client, "fl2@alpha.com", _invite(client, admin, email="fl2@alpha.com", first="Zara")["temp_password"])
    _submit(client, fl1, bench["jobs"][0].id, email="cand-one@example.com")
    _submit(client, fl2, bench["jobs"][0].id, email="cand-two@example.com")
    mine1 = client.get(f"{V1}/bench/my-submissions", headers=fl1).json()
    assert mine1["total"] == 1 and mine1["items"][0]["candidate_name"] == "Nina Bench"
    mine2 = client.get(f"{V1}/bench/my-submissions", headers=fl2).json()
    assert mine2["total"] == 1 and mine2["items"][0]["candidate_name"] == "Nina Bench"
    # the manager's inbox holds both, each stamped with its freelancer
    inbox = client.get(f"{V1}/bench/submissions", headers=admin).json()
    assert inbox["total"] == 2
    assert {x["freelancer_name"] for x in inbox["items"]} == {"Fara Freelance", "Zara Freelance"}


def test_seat_cap_on_the_starter_plan_and_deactivation(client, db, bench):
    beta = _ui(client, "admin@beta.com", "BetaAdmin5!")
    first = _invite(client, beta, email="one@beta.com")
    assert _invite(client, beta, email="two@beta.com")["role"] == "freelancer"
    third = client.post(f"{V1}/bench/freelancers", json={"email": "three@beta.com", "first_name": "T"}, headers=beta)
    assert third.status_code == 409 and "2 freelancer seats" in third.json()["detail"]
    # deactivating frees the seat and burns the live session
    fl = _ui(client, "one@beta.com", first["temp_password"])
    assert client.get(f"{V1}/bench/feed", headers=fl).status_code == 200
    assert client.delete(f"{V1}/bench/freelancers/{first['id']}", headers=beta).status_code == 200
    assert client.get(f"{V1}/bench/feed", headers=fl).status_code == 401  # session burned
    r = client.post(f"{V1}/auth/login", json={"email": "one@beta.com", "password": first["temp_password"]})
    assert r.status_code == 401
    freed = client.post(f"{V1}/bench/freelancers", json={"email": "three@beta.com", "first_name": "T"}, headers=beta)
    assert freed.status_code == 201
    # the stats panel reflects seats + freelancer submissions
    ov = client.get(f"{V1}/bench/overview", headers=beta).json()
    assert ov["seats"] == {"used": 2, "cap": 2}


def test_cross_org_isolation_on_the_bench(client, bench):
    admin_a = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    fl_a = _ui(client, "fl@alpha.com", _invite(client, admin_a)["temp_password"])
    beta = _ui(client, "admin@beta.com", "BetaAdmin5!")
    beta_job = client.post(f"{V1}/jobs", json={"title": "Beta ICU"}, headers=beta).json()["id"]
    client.patch(f"{V1}/bench/jobs/{beta_job}/network", json={"network_visible": True}, headers=beta)
    # alpha's freelancer never sees beta's shared job and cannot submit to it
    assert {x["title"] for x in client.get(f"{V1}/bench/feed", headers=fl_a).json()["items"]} == {"ICU RN"}
    r = client.post(f"{V1}/bench/submit", json={"job_id": beta_job, "first_name": "N", "last_name": "B",
                                                "email": "x@example.com"}, headers=fl_a)
    assert r.status_code == 404
    # beta's manager cannot review alpha's bench submissions
    row = _submit(client, fl_a, bench["jobs"][0].id)
    assert client.get(f"{V1}/bench/submissions", headers=beta).json()["total"] == 0
    assert client.post(f"{V1}/bench/submissions/{row['id']}/accept", json={"split_pct": 20}, headers=beta).status_code == 404
    # beta cannot deactivate alpha's freelancer
    fl_id = client.get(f"{V1}/bench/freelancers", headers=admin_a).json()["items"][0]["id"]
    assert client.delete(f"{V1}/bench/freelancers/{fl_id}", headers=beta).status_code == 404


def test_bench_endpoints_require_a_session(client, bench):
    assert client.get(f"{V1}/bench/feed").status_code == 401
    assert client.get(f"{V1}/bench/submissions").status_code == 401
    assert client.get(f"{V1}/bench/overview").status_code == 401
    assert client.post(f"{V1}/bench/freelancers", json={"email": "x@y.com", "first_name": "X"}).status_code == 401