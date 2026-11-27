"""Seed a local dev database for the frontend↔backend walkthrough.

Usage (from backend/):
    ENV=local DATABASE_URL=sqlite:///./dev_local.db \
    SECRET_KEY=dev-secret-key-0123456789abcdef0123456789abcdef \
    SENSITIVE_DATA_KEY=dev-sensitive-key-0123456789abcdef0123 \
    .venv/bin/python seed_dev.py

Idempotent — exits without changes when the organizations table is populated.
Demo credentials mirror the login page's prefill buttons.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.db import Base, engine, SessionLocal
from app.models import Candidate, Client, Job, Organization, Submission, User
from app.security import hash_password


def main() -> None:
    Base.metadata.create_all(engine)
    db = SessionLocal()
    try:
        if db.query(Organization).count() > 0:
            print("Database already seeded — nothing to do.")
            return

        org = Organization(name="Demo Healthcare Staffing", slug="demo", status="active", plan="growth")
        db.add(org)
        db.flush()

        recruiter = User(organization_id=org.id, email="recruiter@example.com",
                         password_hash=hash_password("Recruiter@123"),
                         first_name="Rita", last_name="Recruiter", role="recruiter")
        manager = User(organization_id=org.id, email="manager@example.com",
                       password_hash=hash_password("Manager@123"),
                       first_name="Mike", last_name="Manager", role="manager")
        admin = User(organization_id=org.id, email="admin@example.com",
                     password_hash=hash_password("Admin@12345"),
                     first_name="Ada", last_name="Admin", role="admin")
        # ARYM Bench — the restricted freelance-recruiter portal login
        freelancer = User(organization_id=org.id, email="freelancer@example.com",
                          password_hash=hash_password("Freelancer@123"),
                          first_name="Farah", last_name="Freelance", role="freelancer")
        db.add_all([recruiter, manager, admin, freelancer])
        db.flush()

        clients = [
            Client(organization_id=org.id, name="Alpha General Hospital"),
            Client(organization_id=org.id, name="Beta Medical Group"),
            Client(organization_id=org.id, name="Cascade Health Partners"),
        ]
        db.add_all(clients)
        db.flush()

        now = datetime.now(timezone.utc)

        def job(client: Client, **kw) -> Job:
            # source_job_key is part of a UNIQUE(org, client, key) constraint
            kw.setdefault("source_job_key", kw.get("source_job_id", ""))
            return Job(organization_id=org.id, client_id=client.id, **kw)

        jobs = [
            # ICU + Med-Surg are shared to the ARYM Bench (network_visible) so the
            # freelancer login has something to work with on a fresh database
            job(clients[0], title="ICU Registered Nurse",
                discipline="RN", city="Sacramento", state="CA", status="open",
                source_job_id="1001", posted_date=now - timedelta(days=2),
                network_visible=True, network_commission_pct=25.0),
            job(clients[0], title="Emergency Room Nurse",
                discipline="RN", city="Sacramento", state="CA", status="open",
                source_job_id="1002", posted_date=now - timedelta(days=5)),
            job(clients[1], title="Physical Therapist — Outpatient",
                discipline="PT", city="Austin", state="TX", status="open",
                source_job_id="1003", posted_date=now - timedelta(days=1)),
            job(clients[1], title="Certified Nursing Assistant",
                discipline="CNA", city="Austin", state="TX", status="open",
                source_job_id="1004", posted_date=now - timedelta(days=8)),
            job(clients[2], title="Med-Surg Nurse (Nights)",
                discipline="RN", city="Portland", state="OR", status="open",
                source_job_id="1005", posted_date=now - timedelta(days=3),
                network_visible=True, network_commission_pct=20.0),
            job(clients[2], title="Radiology Technologist",
                discipline="Rad Tech", city="Portland", state="OR", status="on_hold",
                source_job_id="1006", posted_date=now - timedelta(days=12)),
        ]
        db.add_all(jobs)
        db.flush()

        candidates = [
            Candidate(organization_id=org.id, first_name="Dana", last_name="Nurse",
                      email="dana.nurse@example.com", phone="555-0101", discipline="RN",
                      specialty="ICU", city="Sacramento", state="CA", status="new",
                      recruiter_id=recruiter.id, created_by_id=recruiter.id),
            Candidate(organization_id=org.id, first_name="Boris", last_name="Tech",
                      email="boris.tech@example.com", phone="555-0102", discipline="PT",
                      specialty="Outpatient", city="Austin", state="TX", status="screening",
                      recruiter_id=recruiter.id, created_by_id=recruiter.id),
            Candidate(organization_id=org.id, first_name="Carla", last_name="Reyes",
                      email="carla.reyes@example.com", phone="555-0103", discipline="RN",
                      specialty="ER", city="Sacramento", state="CA", status="submitted",
                      recruiter_id=recruiter.id, created_by_id=recruiter.id),
            Candidate(organization_id=org.id, first_name="Sam", last_name="Whitfield",
                      email="sam.whitfield@example.com", phone="555-0104", discipline="CNA",
                      specialty="Long-term care", city="Austin", state="TX", status="new",
                      recruiter_id=manager.id, created_by_id=manager.id),
            Candidate(organization_id=org.id, first_name="Priya", last_name="Sharma",
                      email="priya.sharma@example.com", phone="555-0105", discipline="RN",
                      specialty="Med-Surg", city="Portland", state="OR", status="screening",
                      recruiter_id=recruiter.id, created_by_id=recruiter.id),
            Candidate(organization_id=org.id, first_name="Leo", last_name="Garcia",
                      email="leo.garcia@example.com", phone="555-0106", discipline="Rad Tech",
                      specialty="Radiology", city="Portland", state="OR", status="new",
                      recruiter_id=recruiter.id, created_by_id=recruiter.id),
        ]
        db.add_all(candidates)
        db.flush()

        submissions = [
            Submission(organization_id=org.id, candidate_id=candidates[2].id, job_id=jobs[0].id,
                       recruiter_id=recruiter.id, status="submitted"),
            Submission(organization_id=org.id, candidate_id=candidates[2].id, job_id=jobs[1].id,
                       recruiter_id=recruiter.id, status="interviewing"),
            Submission(organization_id=org.id, candidate_id=candidates[4].id, job_id=jobs[4].id,
                       recruiter_id=recruiter.id, status="offer"),
            Submission(organization_id=org.id, candidate_id=candidates[1].id, job_id=jobs[2].id,
                       recruiter_id=manager.id, status="placed"),
        ]
        db.add_all(submissions)
        db.commit()
        print(f"Seeded org '{org.name}' with {len(jobs)} jobs, {len(candidates)} candidates, {len(submissions)} submissions.")
        print("Demo login: recruiter@example.com / Recruiter@123")
        print("Bench login: freelancer@example.com / Freelancer@123 (ARYM Bench portal — 2 jobs are network-shared)")
    finally:
        db.close()


if __name__ == "__main__":
    main()