"""Phase 6 — ingestion: signatures, idempotency, ARYM business rules, DLQ."""
from __future__ import annotations

import hashlib
import hmac
import json
import time

from app.models import Client, IngestionEvent, IngestionImportRun, Job, JobUpdateHistory
from app.settings import settings
from app.worker import mark_dead
from tests.conftest import bearer, login

SECRET = settings.ingestion_webhook_secret


def signed(payload: bytes) -> dict:
    ts = str(int(time.time()))
    sig = hmac.new(SECRET.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    return {"X-Arym-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"}


def _post(client, payload: dict, headers: dict | None = None):
    raw = json.dumps(payload).encode()
    h = headers if headers is not None else signed(raw)
    return client.post("/ingest/webhook", content=raw, headers=h)


def test_missing_signature_fails_closed(client):
    raw = json.dumps({"org_id": "x", "event_id": "e1", "jobs": []}).encode()
    r = client.post("/ingest/webhook", content=raw, headers={"Content-Type": "application/json"})
    assert r.status_code == 400  # malformed (no signature header)


def test_tampered_payload_rejected(client, seed):
    raw = json.dumps({"org_id": seed["org_a"].id, "event_id": "e-tamper", "jobs": []}).encode()
    good = signed(raw)
    tampered = json.dumps({"org_id": seed["org_a"].id, "event_id": "e-tamper", "jobs": [{"evil": 1}]}).encode()
    r = client.post("/ingest/webhook", content=tampered, headers=good)
    assert r.status_code == 400  # signature over different bytes


def test_stale_timestamp_rejected(client, seed):
    raw = json.dumps({"org_id": seed["org_a"].id, "event_id": "e-old", "jobs": []}).encode()
    ts = str(int(time.time()) - 3600)
    sig = hmac.new(SECRET.encode(), f"{ts}.".encode() + raw, hashlib.sha256).hexdigest()
    r = client.post("/ingest/webhook", content=raw, headers={"X-Arym-Signature": f"t={ts},v1={sig}"})
    assert r.status_code == 400 and "tolerance" in r.json()["detail"]


def test_idempotency_same_event_id_once(client, db, seed):
    payload = {"org_id": seed["org_a"].id, "event_id": "evt-100", "source": "webhook",
               "jobs": [{"source_job_id": "J-1", "title": "RN MedSurg", "client_name": "Alpha General Hospital",
                         "posted_date": "2026-01-10"}]}
    r1 = _post(client, payload)
    assert r1.status_code == 200 and r1.json()["status"] == "accepted"
    r2 = _post(client, payload)  # exact replay
    assert r2.status_code == 200 and r2.json()["status"] == "duplicate"
    assert db.query(IngestionEvent).filter(IngestionEvent.external_event_id == "evt-100").count() == 1


def test_arym_rules_create_update_preserve_review(client, db, seed):
    org = seed["org_a"].id
    # 1) create
    _post(client, {"org_id": org, "event_id": "evt-c1", "jobs": [
        {"source_job_id": "J-9", "title": "PT Home Health", "client_name": "Alpha General Hospital", "posted_date": "2026-02-01"}]})
    job = db.query(Job).filter(Job.source_job_id == "J-9").one()
    assert job.status == "open" and job.posted_date is not None
    original_posted = job.posted_date
    job_id = job.id

    # 2) update — same normalized identity, posted date NOT overwritten
    _post(client, {"org_id": org, "event_id": "evt-c2", "jobs": [
        {"source_job_id": "j-9", "title": "PT Home Health (Nights)", "client_name": "alpha general hospital",
         "posted_date": "2026-11-17"}]})
    db.expire_all()
    job = db.get(Job, job_id)
    assert job.title == "PT Home Health (Nights)"
    assert job.posted_date == original_posted  # ARYM rule: original preserved
    hist = db.query(JobUpdateHistory).filter(JobUpdateHistory.job_id == job_id).all()
    assert any("posted_date" not in h.changed_fields for h in hist)

    # 3) incomplete snapshot — identity missing → rejected, never closes anything
    _post(client, {"org_id": org, "event_id": "evt-c3", "jobs": [
        {"title": "No id snapshot", "status": "closed", "client_name": "Alpha General Hospital"}]})
    db.expire_all()
    assert db.get(Job, job_id).status != "closed"

    # 4) explicit close WITH complete identity → closes
    _post(client, {"org_id": org, "event_id": "evt-c4", "jobs": [
        {"source_job_id": "J-9", "title": "PT Home Health (Nights)", "client_name": "Alpha General Hospital", "status": "closed"}]})
    db.expire_all()
    assert db.get(Job, job_id).status == "closed"


def test_client_created_lazily(client, db, seed):
    _post(client, {"org_id": seed["org_a"].id, "event_id": "evt-cl", "jobs": [
        {"source_job_id": "J-77", "title": "CNA Nights", "client_name": "Brand New Facility"}]})
    assert db.query(Client).filter(Client.name == "Brand New Facility").count() == 1


def test_partial_failure_isolated(client, db, seed):
    payload = {"org_id": seed["org_a"].id, "event_id": "evt-mix", "jobs": [
        {"source_job_id": "J-50", "title": "RN ED", "client_name": "Alpha General Hospital"},
        {"title": "missing id", "client_name": "Alpha General Hospital"},  # bad item
    ]}
    r = _post(client, payload)
    assert r.status_code == 200
    run = db.query(IngestionImportRun).order_by(IngestionImportRun.created_at.desc()).first()
    assert run.jobs_created == 1 and len(run.items_failed) == 1  # good item survived


def test_dead_letter_and_replay(client, db, seed):
    payload = {"org_id": seed["org_a"].id, "event_id": "evt-dead", "jobs": [
        {"source_job_id": "J-88", "title": "OT School", "client_name": "Alpha General Hospital"}]}
    _post(client, payload)
    event = db.query(IngestionEvent).filter(IngestionEvent.external_event_id == "evt-dead").one()
    mark_dead(db, event, RuntimeError("simulated worker crash"))
    db.commit()
    assert event.status == "dead"
    # platform staff replay → requeued
    p = bearer(login(client, "owner@arym.com", "OwnerSecret12!"))
    r = client.post(f"/ingest/events/{event.id}/replay", headers=p)
    assert r.status_code == 200 and r.json()["status"] == "requeued"


def test_agency_user_cannot_replay(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    assert client.get("/ingest/events", headers=a).status_code == 403
