"""Phase-2 compat layer (/api/v1) — the submission workflow on real models:
stage lists (Submitted / Onboarding / Placement / Pipeline), stage moves,
timeline notes, offer → onboarding, extension, deal-sheet audit trail —
plus recruiter scoping and tenant isolation.

Fixtures use the frontend's own endpoints: /api/v1/auth/login → Bearer token.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.models import Activity, Candidate, Job, Submission

V1 = "/api/v1"
NOW = datetime.now(timezone.utc)


def _ui(client, email: str, password: str) -> dict:
    r = client.post(f"{V1}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def wf(db, seed):
    """Org A: three jobs, Dana (seed), Erin (recruiter-owned), Fay (admin-only).
    Rows are staggered so "newest first" is observable."""
    org = seed["org_a"]
    jobs = [
        Job(organization_id=org.id, client_id=seed["client_a"].id, title="ICU RN", discipline="RN",
            city="Sacramento", state="CA", pay_rate="80", source_job_id="1001", source_job_key="1001"),
        Job(organization_id=org.id, client_id=seed["client_a"].id, title="ER RN", discipline="RN",
            city="Sacramento", state="CA", pay_rate="80", source_job_id="1002", source_job_key="1002"),
        Job(organization_id=org.id, client_id=seed["client_a"].id, title="PT Outpatient", discipline="PT",
            city="Austin", state="TX", source_job_id="1003", source_job_key="1003"),
    ]
    db.add_all(jobs)
    db.flush()
    dana = seed["cand_a"]
    dana.recruiter_id = seed["rec_a"].id
    erin = Candidate(organization_id=org.id, first_name="Erin", last_name="Own", discipline="PT",
                     specialty="Outpatient", state="TX", recruiter_id=seed["rec_a"].id)
    fay = Candidate(organization_id=org.id, first_name="Fay", last_name="Other", discipline="RN",
                    specialty="ER", state="CA")
    db.add_all([erin, fay])
    db.flush()
    subs = [
        Submission(organization_id=org.id, candidate_id=dana.id, job_id=jobs[0].id,
                   recruiter_id=seed["rec_a"].id, status="NEW", created_at=NOW - timedelta(days=4)),
        Submission(organization_id=org.id, candidate_id=dana.id, job_id=jobs[1].id,
                   recruiter_id=seed["rec_a"].id, status="INTERVIEW", created_at=NOW - timedelta(days=3)),
        Submission(organization_id=org.id, candidate_id=erin.id, job_id=jobs[2].id,
                   recruiter_id=seed["rec_a"].id, status="OFFER", created_at=NOW - timedelta(days=2)),
        Submission(organization_id=org.id, candidate_id=fay.id, job_id=jobs[1].id,
                   recruiter_id=seed["admin_a"].id, status="APPROVED", created_at=NOW - timedelta(days=1)),
        # legacy lowercase status, the way the canonical /org router writes it
        Submission(organization_id=org.id, candidate_id=erin.id, job_id=jobs[1].id,
                   recruiter_id=seed["rec_a"].id, status="submitted", created_at=NOW - timedelta(days=5)),
    ]
    db.add_all(subs)
    db.commit()
    return {"jobs": jobs, "dana": dana, "erin": erin, "fay": fay, "subs": subs}


def test_submitted_list_contract_counts_and_filters(client, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    r = client.get(f"{V1}/submissions/submitted-list", headers=rec)
    assert r.status_code == 200, r.text
    body = r.json()
    # recruiter scope: Dana ×2 + Erin ×2 — NOT Fay (admin-owned candidate + submission)
    assert body["total"] == 4 and body["page_size"] == 20
    assert body["counts"] == {
        "all": 4, "internally_submitted": 2, "externally_submitted": 0,
        "client_feedback": 0, "interview": 1, "offer": 1, "rejected": 0,
    }
    assert "Alpha General Hospital" in body["filter_options"]["clients"]
    # newest first by default
    assert [x["job_id"] for x in body["items"]][0] == wf["jobs"][2].id
    by_job = {x["job_id"]: x for x in body["items"]}
    row = by_job[wf["jobs"][0].id]
    assert row["category"] == "internally_submitted" and row["status"] in ("new", "follow_up")
    assert row["candidate_name"] == "Dana Nurse" and row["profession"] == "RN"
    assert row["internal_job_id"] == 1001 and row["activity_notes"] == []
    assert row["client_id"] and row["assigned_recruiter_name"] == "Rita Recruiter"
    # legacy "submitted" (the canonical router's vocabulary) reads as the NEW stage
    legacy = next(x for x in body["items"] if x["candidate_id"] == wf["erin"].id and x["job_id"] == wf["jobs"][1].id)
    assert legacy["stage"] == "NEW" and legacy["status"] in ("new", "follow_up", "client_responded")
    # the deal sheet rides every row (frozen snapshot or the job's defaults)
    ds = row["deal_sheet"]
    assert ds["bill_rate"] == 80 and ds["guaranteed_hours"] == 36 and ds["target_gm"] == 20
    assert ds["gross_profit"] > 0 and ds["w2_hourly"] > 0
    # filters
    assert client.get(f"{V1}/submissions/submitted-list?q=erin", headers=rec).json()["total"] == 2
    assert client.get(f"{V1}/submissions/submitted-list?category=interview", headers=rec).json()["total"] == 1
    assert client.get(f"{V1}/submissions/submitted-list?profession=PT", headers=rec).json()["total"] == 2
    assert client.get(f"{V1}/submissions/submitted-list?client=alpha", headers=rec).json()["total"] == 4
    assert client.get(f"{V1}/submissions/submitted-list?page_size=2&page=2", headers=rec).json()["total"] == 4


def test_recruiter_team_param_does_not_escalate(client, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    total = client.get(f"{V1}/submissions/submitted-list?team=1", headers=rec).json()["total"]
    assert total == 4


def test_management_sees_whole_org_and_can_filter_by_recruiter(client, wf):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    assert client.get(f"{V1}/submissions/submitted-list", headers=admin).json()["total"] == 5
    rec_id = client.get(f"{V1}/manager/recruiters", headers=admin).json()["items"]
    names = {u["name"] for u in rec_id}
    assert "Rita Recruiter" in names and "Al Admin" in names
    rita = next(u["id"] for u in rec_id if u["name"] == "Rita Recruiter")
    assert client.get(f"{V1}/submissions/submitted-list?recruiter_id={rita}", headers=admin).json()["total"] == 4


def test_stage_move_writes_timeline_and_candidate_activity(client, db, wf):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    s = wf["subs"][0]
    r = client.patch(f"{V1}/submissions/{s.id}/stage", json={"stage": "approved"}, headers=admin)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["stage"] == "APPROVED" and body["status"] == "active"
    note = body["activity_notes"][-1]
    assert note["note"] == "Stage moved: Internally Submitted → Externally Submitted"
    assert note["user_name"] == "Al Admin" and note["user_role"] == "admin"
    assert body["last_activity_at"] == note["created_at"]
    assert db.query(Activity).filter(Activity.kind == "submission.moved").count() == 1
    # the same note shows on the candidate profile timeline
    acts = client.get(f"{V1}/candidates/{wf['dana'].id}/activities", headers=admin).json()["items"]
    types = [a["type"] for a in acts]
    assert "candidate_created" in types and "candidate_submitted" in types and "submission_note" in types
    assert any(a["type"] == "submission_note" and "Externally Submitted" in a["description"] for a in acts)
    # unknown stage is refused
    assert client.patch(f"{V1}/submissions/{s.id}/stage", json={"stage": "WAT"}, headers=admin).status_code == 400


def test_placed_closes_candidates_other_rows_and_protects_the_placement(client, db, wf):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    moved, sibling = wf["subs"][1], wf["subs"][0]
    body = client.patch(f"{V1}/submissions/{moved.id}/stage", json={"stage": "PLACED"}, headers=admin).json()
    assert body["stage"] == "PLACED"
    other = client.get(f"{V1}/submissions/{sibling.id}", headers=admin).json()
    assert other["status"] == "withdrawn" and other["stage"] == "NEW"
    assert "accepted another offer" in other["activity_notes"][-1]["note"]
    assert db.get(Candidate, wf["dana"].id).status == "placed"
    # Dana left the Submitted page and is on the Placement page
    rows = client.get(f"{V1}/submissions/submitted-list", headers=admin).json()["items"]
    assert all(x["candidate_id"] != wf["dana"].id for x in rows)
    plc = client.get(f"{V1}/submissions/placement-list", headers=admin).json()
    assert plc["total"] == 1 and plc["counts"]["all"] == 1
    # a started placement cannot be withdrawn — the guard fires before the note check
    started = client.post(f"{V1}/submissions/{moved.id}/withdraw", json={"note": "backs out"}, headers=admin)
    assert started.status_code == 400 and "already started" in started.json()["detail"]
    no_note = client.post(f"{V1}/submissions/{moved.id}/withdraw", json={}, headers=admin)
    assert no_note.status_code == 400 and "already started" in no_note.json()["detail"]
    # ghosting closes it and the candidate is back on the market
    assert client.post(f"{V1}/submissions/{moved.id}/ghost", headers=admin).status_code == 200
    assert db.get(Candidate, wf["dana"].id).status == "submitted"
    assert client.post(f"{V1}/submissions/{moved.id}/ghost", headers=admin).status_code == 400


def test_rejected_row_leaves_the_default_list(client, wf):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    s = wf["subs"][3]
    assert client.post(f"{V1}/submissions/{s.id}/notes",
                       json={"note": "Client passed", "note_type": "rejection"}, headers=admin).status_code == 200
    assert client.patch(f"{V1}/submissions/{s.id}/stage", json={"stage": "REJECTED"}, headers=admin).status_code == 200
    default = client.get(f"{V1}/submissions/submitted-list", headers=admin).json()
    assert all(x["id"] != s.id for x in default["items"]) and default["counts"]["rejected"] == 1
    rejected = client.get(f"{V1}/submissions/submitted-list?category=rejected", headers=admin).json()
    assert rejected["total"] == 1 and rejected["items"][0]["category"] == "rejected"


def test_accept_offer_moves_the_candidate_to_onboarding(client, db, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    offer, legacy = wf["subs"][2], wf["subs"][4]
    r = client.post(f"{V1}/submissions/{offer.id}/accept-offer", headers=rec)
    assert r.status_code == 200, r.text
    body = r.json()
    start = (datetime.now(timezone.utc) + timedelta(days=14)).date().isoformat()
    assert body["stage"] == "PLACED" and body["start_date"] == start
    assert body["onboarding_stage"] == "started_onboarding"
    assert body["activity_notes"][-1]["note_type"] == "offer_accepted"
    assert client.get(f"{V1}/submissions/{legacy.id}", headers=rec).json()["status"] == "withdrawn"
    assert db.get(Candidate, wf["erin"].id).status == "placed"
    onb = client.get(f"{V1}/submissions/onboarding-list", headers=rec).json()
    assert onb["total"] == 1 and onb["counts"]["started_onboarding"] == 1
    row = onb["items"][0]
    assert row["onboarding_category"] == "started_onboarding" and 13 <= row["days_to_start"] <= 14
    assert row["due_date"] == (datetime.fromisoformat(start) - timedelta(days=3)).date().isoformat()
    # the dashboard cards agree with the pages they open
    dash = client.get(f"{V1}/dashboard/recruiter", headers=rec).json()["funnel"]
    assert dash["onboarding_count"] == 1 and dash["onboarding_categories"]["started_onboarding"] == 1
    assert dash["placement_count"] == 0 and dash["placement_categories"]["first_day"] == 0
    assert dash["submitted_categories"]["offer"] == 0
    assert dash["submitted_count"] == sum(v for k, v in dash["submitted_categories"].items() if k != "all")
    assert dash["submitted_count"] == client.get(f"{V1}/submissions/submitted-list", headers=rec).json()["total"]
    # not on the Placement page yet, and the offer cannot be accepted twice
    assert client.get(f"{V1}/submissions/placement-list", headers=rec).json()["total"] == 0
    assert client.post(f"{V1}/submissions/{offer.id}/accept-offer", headers=rec).status_code == 400
    assert client.post(f"{V1}/submissions/{wf['subs'][0].id}/accept-offer", headers=rec).status_code == 400


def test_withdraw_rules_onboarding_may_back_out_with_a_note(client, db, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    offer = wf["subs"][2]
    client.post(f"{V1}/submissions/{offer.id}/accept-offer", headers=rec)
    no_note = client.post(f"{V1}/submissions/{offer.id}/withdraw", json={"note": "  "}, headers=rec)
    assert no_note.status_code == 400 and "note is required" in no_note.json()["detail"]
    body = client.post(f"{V1}/submissions/{offer.id}/withdraw", json={"note": "Took another job"}, headers=rec).json()
    assert body["status"] == "withdrawn" and body["stage"] == "PLACED"
    assert [n["note"] for n in body["activity_notes"]][-2:] == [
        "Withdrawal reason: Took another job", "Submission withdrawn — pulled back from the client.",
    ]
    assert db.get(Candidate, wf["erin"].id).status == "submitted"
    assert client.get(f"{V1}/submissions/onboarding-list", headers=rec).json()["total"] == 0


def test_placement_list_totals_and_extension_request(client, db, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    offer = wf["subs"][2]
    client.post(f"{V1}/submissions/{offer.id}/accept-offer", headers=rec)
    # the assignment started three days ago
    row = db.get(Submission, offer.id)
    row.meta = {**row.meta, "start_date": (datetime.now(timezone.utc) - timedelta(days=3)).date().isoformat()}
    db.commit()
    plc = client.get(f"{V1}/submissions/placement-list", headers=rec).json()
    assert plc["total"] == 1
    item = plc["items"][0]
    assert item["placement_category"] == "first_day" and item["extension_status"] == "none"
    # start dates are whole days: 3 days ago at 00:00 UTC is 3–4 days back depending on the clock
    assert item["days_since_start"] in (3, 4)
    assert item["gm_hr"] == round(item["deal_sheet"]["gross_profit"] / 36, 2)
    assert plc["total_gm_hr"] == item["gm_hr"]
    assert plc["total_weekly_gm"] == round(item["gm_hr"] * 36)
    assert client.get(f"{V1}/submissions/onboarding-list", headers=rec).json()["total"] == 0
    # extension: note compulsory, one open request at a time
    no_note = client.post(f"{V1}/submissions/{offer.id}/request-extension", json={}, headers=rec)
    assert no_note.status_code == 400
    ok = client.post(f"{V1}/submissions/{offer.id}/request-extension", json={"note": "13 more weeks"}, headers=rec)
    assert ok.status_code == 200 and ok.json()["extension_status"] == "requested"
    again = client.post(f"{V1}/submissions/{offer.id}/request-extension", json={"note": "again"}, headers=rec)
    assert again.status_code == 409
    item = client.get(f"{V1}/submissions/placement-list", headers=rec).json()["items"][0]
    assert item["placement_category"] == "extension" and item["extension_requested"] is True


def test_deal_sheet_edit_keeps_an_audit_trail(client, db, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    s = wf["subs"][0]
    before = client.get(f"{V1}/submissions/{s.id}", headers=rec).json()["deal_sheet"]
    r = client.patch(f"{V1}/submissions/{s.id}/deal-sheet", json={"w2_hourly": 25}, headers=rec)
    assert r.status_code == 200, r.text
    body = r.json()
    change = body["deal_sheet_changes"][-1]
    assert change["summary"] == f"W-2 ${before['w2_hourly']:.2f} → $25.00/hr"
    assert change["user_name"] == "Rita Recruiter" and change["user_role"] == "recruiter"
    assert body["deal_sheet"]["w2_hourly"] == 25
    assert body["deal_sheet"]["gross_profit"] == before["gross_profit"] + round((before["w2_hourly"] - 25) * 36)
    assert body["activity_notes"][-1]["note"].startswith("Deal sheet updated — W-2")
    # the row predates the meta column: the edit adopts the displayed snapshot and persists it
    assert db.get(Submission, s.id).meta["deal_sheet"]["w2_hourly"] == 25
    assert len(db.get(Submission, s.id).meta["deal_sheet_changes"]) == 1
    # nothing changed → refused; a bonus needs its note
    same = client.patch(f"{V1}/submissions/{s.id}/deal-sheet", json={"w2_hourly": 25}, headers=rec)
    assert same.status_code == 400 and same.json()["detail"] == "No changes to save"
    bonus = client.patch(f"{V1}/submissions/{s.id}/deal-sheet", json={"additional_bonus": 500}, headers=rec)
    assert bonus.status_code == 400 and "Bonus note required" in bonus.json()["detail"]


def test_notes_change_request_packet_and_sections(client, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    s = wf["subs"][0]
    assert client.post(f"{V1}/submissions/{s.id}/notes", json={"note": "   "}, headers=rec).status_code == 400
    assert client.post(f"{V1}/submissions/{s.id}/notes",
                       json={"note": "Fix the references", "note_type": "change_request"}, headers=rec).status_code == 200
    rows = {x["id"]: x for x in client.get(f"{V1}/submissions/submitted-list", headers=rec).json()["items"]}
    assert rows[s.id]["change_requested"] is True
    assert client.post(f"{V1}/submissions/{s.id}/update-packet", json={"url": "blob:x"}, headers=rec).status_code == 400
    body = client.post(f"{V1}/submissions/{s.id}/update-packet",
                       json={"file_name": "Dana_Packet_v2.pdf", "url": "blob:x"}, headers=rec).json()
    assert body["change_requested"] is False and body["packet_file_name"] == "Dana_Packet_v2.pdf"
    assert body["packet_url"] is None  # a browser blob URL is never handed back out
    assert client.post(f"{V1}/submissions/{s.id}/followup", headers=rec).json()["activity_notes"][-1]["note"] == "Any update from the client?"
    sections = client.get(f"{V1}/submissions/{s.id}/packet-sections", headers=rec).json()["sections"]
    assert "Cover sheet" in sections and "Resume" in sections
    assert client.put(f"{V1}/submissions/{s.id}/packet-sections", json={"sections": []}, headers=rec).status_code == 400
    saved = client.put(f"{V1}/submissions/{s.id}/packet-sections", json={"sections": ["Resume", " Cover sheet "]}, headers=rec)
    assert saved.json()["sections"] == ["Resume", "Cover sheet"]
    assert client.get(f"{V1}/submissions/{s.id}/packet-sections", headers=rec).json()["sections"] == ["Resume", "Cover sheet"]


def test_starred_note_lists_under_important_activities(client, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    s = wf["subs"][0]
    note_id = client.post(f"{V1}/submissions/{s.id}/notes", json={"note": "Client loves Dana"}, headers=rec).json()["activity_notes"][-1]["id"]
    url = f"{V1}/candidates/{wf['dana'].id}/activities/{note_id}/important"
    assert client.patch(url, json={"important": True}, headers=rec).status_code == 200
    starred = client.get(f"{V1}/candidates/{wf['dana'].id}/important-activities", headers=rec).json()["items"]
    assert [x["id"] for x in starred] == [note_id] and starred[0]["important"] is True
    assert client.patch(f"{V1}/candidates/{wf['dana'].id}/activities/nope/important",
                        json={"important": True}, headers=rec).status_code == 404


def test_new_submission_freezes_the_deal_sheet(client, db, wf):
    rec = _ui(client, "rec@alpha.com", "RecruitPass7!")
    erin, job = wf["erin"], wf["jobs"][0]
    r = client.post(f"{V1}/submissions", json={"candidate_id": erin.id, "job_id": job.id}, headers=rec)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["stage"] == "NEW" and body["status"] == "active"
    assert body["deal_sheet"]["bill_rate"] == 80 and body["deal_sheet_saved_by"] == "Rita Recruiter"
    assert body["activity_notes"][0]["note"].startswith("Submitted candidate to job")
    row = db.get(Submission, body["id"])
    assert row.meta["deal_sheet"]["w2_hourly"] == body["deal_sheet"]["w2_hourly"]
    dup = client.post(f"{V1}/submissions", json={"candidate_id": erin.id, "job_id": job.id}, headers=rec)
    assert dup.status_code == 409


def test_pipeline_columns_cover_the_six_stages(client, wf):
    admin = _ui(client, "admin@alpha.com", "CorrectHorse9!")
    cols = client.get(f"{V1}/submissions/pipeline", headers=admin).json()["columns"]
    assert [c["stage"] for c in cols] == ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"]
    assert sum(len(c["items"]) for c in cols) == 5
    assert len(cols[2]["items"]) == 1 and cols[2]["items"][0]["candidate_name"] == "Fay Other"


def test_other_org_never_sees_or_touches_these_rows(client, wf):
    beta = _ui(client, "admin@beta.com", "BetaAdmin5!")
    s = wf["subs"][0]
    assert client.get(f"{V1}/submissions/{s.id}", headers=beta).status_code == 404
    assert client.patch(f"{V1}/submissions/{s.id}/stage", json={"stage": "OFFER"}, headers=beta).status_code == 404
    assert client.post(f"{V1}/submissions/{s.id}/notes", json={"note": "hi"}, headers=beta).status_code == 404
    assert client.get(f"{V1}/submissions/submitted-list", headers=beta).json()["total"] == 0
    assert client.get(f"{V1}/submissions/placement-list", headers=beta).json()["total"] == 0


def test_endpoints_require_a_session(client, wf):
    assert client.get(f"{V1}/submissions/submitted-list").status_code == 401
