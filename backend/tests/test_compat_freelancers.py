"""ARYM Bench v1 (freelance recruiter network) — spec:
docs/ARYM_Freelancer_Network_Spec_v1.md.

Covers: manager invites + network toggle, the freelancer's restricted job
view, freelancer submissions (candidate stays in the agency org), the
own-submissions view, split recording, role guards + tenant isolation.
Fixtures use the frontend's own endpoints: /api/v1/auth/login → Bearer.
"""
from __future__ import annotations

from uuid import uuid4

import pytest
from argon2 import PasswordHasher

from app.models import Job, Organization, User

V1 = "/api/v1"
_PH = PasswordHasher()


def _ui(client, email: str, password: str) -> dict:
    r = client.post(f"{V1}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def bench(client, db, seed):
    """Org A: one network-shared job, one internal-only job, and one invited
    freelancer — everything via the REAL endpoints, so invite + toggle are
    exercised on every run."""
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    job = Job(organization_id=seed["org_a"].id, client_id=seed["client_a"].id,
              title="ICU RN — BENCH", discipline="RN", city="Sacramento", state="CA",
              pay_rate="80", source_job_id="2001", source_job_key="2001")
    hidden = Job(organization_id=seed["org_a"].id, client_id=seed["client_a"].id,
                 title="ER RN internal", discipline="RN", city="Sacramento", state="CA",
                 pay_rate="80", source_job_id="2002", source_job_key="2002")
    db.add_all([job, hidden])
    db.commit()
    inv = client.post(f"{V1}/manager/network/freelancers", headers=admin,
                      json={"email": "freelancer@alpha.com", "first_name": "Rhea", "last_name": "Freelance"})
    assert inv.status_code == 201, inv.text
    temp = inv.json()["temp_password"]
    tog = client.post(f"{V1}/jobs/{job.id}/network", headers=admin,
                      json={"network_visible": True, "commission": "25% of fee"})
    assert tog.status_code == 200, tog.text
    fl = _ui(client, "freelancer@alpha.com", temp)
    return {"admin": admin, "freelancer": fl, "job": job, "hidden": hidden,
            "freelancer_email": "freelancer@alpha.com"}


def test_invite_creates_loginable_freelancer(client, bench):
    me = client.get(f"{V1}/auth/me", headers=bench["freelancer"]).json()
    assert me["role"] == "freelancer" and me["email"] == "freelancer@alpha.com"


def test_invite_duplicate_email_conflicts(client, bench):
    r = client.post(f"{V1}/manager/network/freelancers", headers=bench["admin"],
                    json={"email": bench["freelancer_email"]})
    assert r.status_code == 409


def test_invite_requires_management(client, bench):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    r = client.post(f"{V1}/manager/network/freelancers", headers=rec,
                    json={"email": "nope@alpha.com"})
    assert r.status_code == 403


def test_network_toggle_requires_management(client, bench):
    r = client.post(f"{V1}/jobs/{bench['job'].id}/network", headers=bench["freelancer"],
                    json={"network_visible": False})
    assert r.status_code == 403


def test_job_dict_exposes_network_fields(client, bench):
    rows = client.get(f"{V1}/jobs", headers=bench["admin"]).json()["items"]
    row = next(x for x in rows if x["id"] == bench["job"].id)
    assert row["network_visible"] is True and row["network_commission"] == "25% of fee"


def test_network_jobs_lists_only_shared_open_jobs_v2(client, bench):
    r = client.get(f"{V1}/network/jobs", headers=bench["freelancer"])
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert [x["id"] for x in items] == [bench["job"].id]
    assert bench["hidden"].title not in r.text  # unshared job invisible
    # v2 (owner request): the WEEKLY PAY and the CLIENT'S NOTES show; the
    # internal hourly band + facility key still never cross the boundary
    row = items[0]
    assert row["commission"] == "25% of fee"
    assert "weekly_pay" in row and "client_name" in row and "client_notes" in row
    assert "pay_rate" not in row and "facility" not in row


def test_network_jobs_requires_freelancer_role(client, bench):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    assert client.get(f"{V1}/network/jobs", headers=rec).status_code == 403


def test_network_submit_requires_freelancer_role(client, bench):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    r = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=rec,
                    json={"first_name": "Nope"})
    assert r.status_code == 403


def test_freelancer_submit_creates_candidate_in_agency_org(client, bench):
    payload = {"first_name": "Kiran", "last_name": "Bench", "email": "kiran@bench.dev",
               "phone": "9876543210", "discipline": "RN", "specialty": "ICU",
               "city": "Austin", "state": "tx", "resume_file_name": "kiran-resume.pdf"}
    r = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=bench["freelancer"], json=payload)
    assert r.status_code == 201, r.text
    cand = client.get(f"{V1}/candidates/{r.json()['candidate_id']}", headers=bench["admin"]).json()
    # the candidate lives in the AGENCY org — the freelancer is only the source
    assert cand["email"] == "kiran@bench.dev" and cand["state"] == "TX"
    # the agency sees the row on the NEW stage of the normal pipeline
    sub = client.get(f"{V1}/submissions/{r.json()['submission_id']}", headers=bench["admin"]).json()
    assert sub["stage"] == "NEW" and sub["source"] == "freelancer"
    assert sub["split_pct"] is None


def test_freelancer_cannot_submit_unshared_job(client, bench):
    r = client.post(f"{V1}/network/jobs/{bench['hidden'].id}/submit", headers=bench["freelancer"],
                    json={"first_name": "Sneak"})
    assert r.status_code == 404


def test_freelancer_duplicate_submission_conflicts(client, bench):
    payload = {"first_name": "Kiran", "last_name": "Bench", "email": "kiran@bench.dev"}
    assert client.post(f"{V1}/network/jobs/{bench['job'].id}/submit",
                       headers=bench["freelancer"], json=payload).status_code == 201
    r = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit",
                    headers=bench["freelancer"], json=payload)
    assert r.status_code == 409


def test_my_submissions_own_rows_only_and_restricted_shape(client, bench):
    sub = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=bench["freelancer"],
                      json={"first_name": "Kiran", "last_name": "Bench", "email": "kiran@bench.dev"}).json()
    # a second freelancer in the same org sees none of the first one's rows
    inv = client.post(f"{V1}/manager/network/freelancers", headers=bench["admin"],
                      json={"email": "second@alpha.com", "first_name": "Sam"})
    assert inv.status_code == 201, inv.text
    fl2 = _ui(client, "second@alpha.com", inv.json()["temp_password"])
    assert client.get(f"{V1}/network/my-submissions", headers=fl2).json()["total"] == 0
    rows = client.get(f"{V1}/network/my-submissions", headers=bench["freelancer"]).json()
    assert rows["total"] == 1 and rows["items"][0]["id"] == sub["submission_id"]
    assert rows["items"][0]["stage"] == "NEW"
    # restricted shape — v2 (owner request): the manager-wala view adds the
    # freelancer's OWN split + timeline + weekly earning; the raw deal-sheet
    # snapshot and the client identity still never cross the boundary
    keys = set(rows["items"][0].keys())
    assert not {"deal_sheet", "client", "facility"} & keys
    assert {"split_pct", "activity_notes", "weekly_earning"} <= keys


def test_agency_moves_stage_and_records_split(client, bench):
    sub = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=bench["freelancer"],
                      json={"first_name": "Kiran", "last_name": "Bench", "email": "kiran@bench.dev"}).json()
    moved = client.patch(f"{V1}/submissions/{sub['submission_id']}/stage", headers=bench["admin"],
                         json={"stage": "APPROVED"})
    assert moved.status_code == 200, moved.text
    assert moved.json()["stage"] == "APPROVED"
    r = client.patch(f"{V1}/submissions/{sub['submission_id']}/split", headers=bench["admin"],
                     json={"split_pct": 25})
    assert r.status_code == 200, r.text
    row = r.json()
    assert row["split_pct"] == 25.0 and row["stage"] == "APPROVED"
    assert any("Split agreement" in (n.get("note") or "") for n in row["activity_notes"])


def test_split_requires_management(client, bench):
    sub = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=bench["freelancer"],
                      json={"first_name": "Kiran", "last_name": "Bench", "email": "kiran@bench.dev"}).json()
    r = client.patch(f"{V1}/submissions/{sub['submission_id']}/split", headers=bench["freelancer"],
                     json={"split_pct": 90})
    assert r.status_code == 403


def test_split_validation_bounds(client, bench):
    sub = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=bench["freelancer"],
                      json={"first_name": "Kiran", "last_name": "Bench", "email": "kiran@bench.dev"}).json()
    r = client.patch(f"{V1}/submissions/{sub['submission_id']}/split", headers=bench["admin"],
                     json={"split_pct": 150})
    assert r.status_code == 400


def test_tenant_isolation_freelancer_scoped_to_own_org(client, bench, db, seed):
    """An org-B freelancer can neither see nor submit org-A's shared job."""
    org_b = Organization(name="Beta Staffing", slug=f"beta-{uuid4().hex[:8]}")
    db.add(org_b)
    db.flush()
    b_email = f"admin-{uuid4().hex[:6]}@beta.com"
    db.add(User(organization_id=org_b.id, email=b_email,
                password_hash=_PH.hash("CorrectHorse9!"),
                first_name="Bela", last_name="Beta", role="admin"))
    db.commit()
    b_admin = _ui(client, b_email, "CorrectHorse9!")
    b_inv = client.post(f"{V1}/manager/network/freelancers", headers=b_admin,
                        json={"email": "freelancer@beta.com"})
    assert b_inv.status_code == 201, b_inv.text
    b_fl = _ui(client, "freelancer@beta.com", b_inv.json()["temp_password"])
    # org A's shared job does not exist in org B's world
    r = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=b_fl,
                    json={"first_name": "Cross"})
    assert r.status_code == 404
    assert client.get(f"{V1}/network/jobs", headers=b_fl).json()["total"] == 0


# -------------------- bench v2 (owner request) --------------------
# questions + weekly-gross negotiations land on the POSTER'S dashboard inbox
# and bell; responses land on the freelancer's bell; the earnings board
# (my-stats) tracks active / onboarding / offered / backed out / in review.


def test_v2_question_lands_on_poster_inbox_and_respond_notifies(client, bench):
    fl = bench["freelancer"]
    assert client.get(f"{V1}/notifications", headers=fl).json()["unread_count"] == 0
    q = client.post(f"{V1}/network/jobs/{bench['job'].id}/questions", headers=fl,
                    json={"question": "Is housing on top of the gross?"})
    assert q.status_code == 201, q.text
    # the poster's inbox (fallback receiver: the org's admin) holds it OPEN
    inbox = client.get(f"{V1}/network/inbox", headers=bench["admin"]).json()
    item = next(x for x in inbox["items"] if x["id"] == q.json()["id"])
    assert item["kind"] == "question" and item["status"] == "open"
    assert item["freelancer_name"] == "Rhea Freelance"
    # the admin's bell counts it; read-all clears the badge
    assert client.get(f"{V1}/notifications", headers=bench["admin"]).json()["unread_count"] == 1
    assert client.post(f"{V1}/notifications/read-all", headers=bench["admin"]).status_code == 200
    assert client.get(f"{V1}/notifications", headers=bench["admin"]).json()["unread_count"] == 0
    # the freelancer cannot open the poster's inbox
    assert client.get(f"{V1}/network/inbox", headers=fl).status_code == 403
    # the answer lands on the freelancer's bell
    r = client.post(f"{V1}/network/inbox/{q.json()['id']}/respond", headers=bench["admin"],
                    json={"action": "answered", "response": "Yes — housing is on top."})
    assert r.status_code == 200 and r.json()["status"] == "answered"
    fl_feed = client.get(f"{V1}/notifications", headers=fl).json()
    assert fl_feed["unread_count"] == 1
    assert any("housing is on top" in (x.get("description") or "") for x in fl_feed["items"])


def test_v2_negotiation_accept_flow_and_action_guards(client, bench):
    fl = bench["freelancer"]
    n = client.post(f"{V1}/network/jobs/{bench['job'].id}/negotiate", headers=fl,
                    json={"proposed_weekly_gross": "$3,000/wk", "note": "Sr. ICU profile"})
    assert n.status_code == 201, n.text
    inbox = client.get(f"{V1}/network/inbox", headers=bench["admin"]).json()
    item = next(x for x in inbox["items"] if x["id"] == n.json()["id"])
    assert item["kind"] == "negotiation" and item["proposed_weekly_gross"] == "$3,000/wk"
    # a negotiation cannot be "answered" — only accepted or declined
    bad = client.post(f"{V1}/network/inbox/{n.json()['id']}/respond", headers=bench["admin"],
                      json={"action": "answered"})
    assert bad.status_code == 400
    ok = client.post(f"{V1}/network/inbox/{n.json()['id']}/respond", headers=bench["admin"],
                     json={"action": "accepted", "response": "Approved — starts Monday."})
    assert ok.status_code == 200 and ok.json()["status"] == "accepted"
    fl_feed = client.get(f"{V1}/notifications", headers=fl).json()
    assert any("Negotiation accepted" in (x.get("title") or "") for x in fl_feed["items"])


def test_v2_my_stats_buckets_and_bell(client, bench):
    fl = bench["freelancer"]
    sub = client.post(f"{V1}/network/jobs/{bench['job'].id}/submit", headers=fl,
                      json={"first_name": "Nia", "last_name": "V2", "email": "nia@bench.dev"}).json()
    # fresh submit — still in review
    stats = client.get(f"{V1}/network/my-stats", headers=fl).json()
    assert stats["in_review"]["count"] == 1
    # stage move → the freelancer's bell; OFFER → the offered bucket
    moved = client.patch(f"{V1}/submissions/{sub['submission_id']}/stage", headers=bench["admin"],
                         json={"stage": "OFFER"})
    assert moved.status_code == 200, moved.text
    feed = client.get(f"{V1}/notifications", headers=fl).json()
    assert any("OFFER" in (x.get("title") or "") for x in feed["items"])
    # split recorded → bell + the earnings math (weekly gross × split)
    sp = client.patch(f"{V1}/submissions/{sub['submission_id']}/split", headers=bench["admin"],
                      json={"split_pct": 60})
    assert sp.status_code == 200
    feed = client.get(f"{V1}/notifications", headers=fl).json()
    assert any("Split recorded" in (x.get("title") or "") for x in feed["items"])
    stats = client.get(f"{V1}/network/my-stats", headers=fl).json()
    assert stats["offered"]["count"] == 1 and stats["offered"]["weekly_earning"] > 0
    # PLACED with no active placement → onboarding, never "active"
    client.patch(f"{V1}/submissions/{sub['submission_id']}/stage", headers=bench["admin"],
                 json={"stage": "PLACED"})
    stats = client.get(f"{V1}/network/my-stats", headers=fl).json()
    assert stats["onboarding"]["count"] == 1 and stats["active"]["count"] == 0
