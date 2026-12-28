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
from app.models import (
    Activity,
    Candidate,
    Client,
    Job,
    Organization,
    OrganizationSetting,
    Placement,
    PlatformStaff,
    Submission,
    User,
)
from app.security import hash_password


def main() -> None:
    Base.metadata.create_all(engine)
    db = SessionLocal()
    try:
        if db.query(Organization).count() > 0:
            print("Database already seeded — nothing to do.")
            return

        # Names mirror the owner's original mock config (arym-ats.zip) exactly:
        # recruiter Riya Recruiter, manager Vikram Singh, admin Admin User,
        # superadmin Super Admin (platform staff), employee Kiran Patil,
        # secondary admin Anita Desai (stored role stays recruiter, badge rides
        # the org's feature_overrides), team recruiters Aarav/Neha/Farhan.
        # Passwords on the login page (Super@12345 / Employee@123 /
        # Secondary@123) are the zip's own demo values. The zip's mock ignored
        # passwords for the three team recruiters, so they follow the app's
        # demo pattern (Aarav@123 / Neha@123 / Farhan@123).
        org = Organization(
            name="Demo Healthcare Staffing", slug="demo", status="active", plan="growth",
            feature_overrides={"secondary_admin_emails": ["secondary@example.com"]},
        )
        db.add(org)
        db.flush()

        recruiter = User(organization_id=org.id, email="recruiter@example.com",
                         password_hash=hash_password("Recruiter@123"),
                         first_name="Riya", last_name="Recruiter", role="recruiter")
        manager = User(organization_id=org.id, email="manager@example.com",
                       password_hash=hash_password("Manager@123"),
                       first_name="Vikram", last_name="Singh", role="manager")
        admin = User(organization_id=org.id, email="admin@example.com",
                     password_hash=hash_password("Admin@12345"),
                     first_name="Admin", last_name="User", role="admin")
        # ARYM Bench — the restricted freelance-recruiter portal login
        freelancer = User(organization_id=org.id, email="freelancer@example.com",
                          password_hash=hash_password("Freelancer@123"),
                          first_name="Farah", last_name="Freelance", role="freelancer")
        employee = User(organization_id=org.id, email="employee@example.com",
                        password_hash=hash_password("Employee@123"),
                        first_name="Kiran", last_name="Patil", role="employee")
        # v139 — SECONDARY ADMIN: stored role stays recruiter (per the zip),
        # the badge resolves from the org's feature_overrides at /auth/me.
        secondary = User(organization_id=org.id, email="secondary@example.com",
                         password_hash=hash_password("Secondary@123"),
                         first_name="Anita", last_name="Desai", role="recruiter")
        aarav = User(organization_id=org.id, email="aarav@example.com",
                     password_hash=hash_password("Aarav@123"),
                     first_name="Aarav", last_name="Sharma", role="recruiter")
        neha = User(organization_id=org.id, email="neha@example.com",
                    password_hash=hash_password("Neha@123"),
                    first_name="Neha", last_name="Kapoor", role="recruiter")
        farhan = User(organization_id=org.id, email="farhan@example.com",
                      password_hash=hash_password("Farhan@123"),
                      first_name="Farhan", last_name="Qureshi", role="recruiter")
        db.add_all([recruiter, manager, admin, freelancer, employee, secondary,
                    aarav, neha, farhan])
        db.flush()

        # v89 — SUPER ADMIN (platform level, above the org admin): platform
        # staff allow-list row. The login page demo password is Super@12345.
        db.add(PlatformStaff(email="superadmin@example.com", display_name="Super Admin",
                             password_hash=hash_password("Super@12345"), title="superadmin"))
        db.flush()

        clients = [
            Client(organization_id=org.id, name="Alpha General Hospital",
                   notes="Weekly pay every Friday. Night-shift differential on top of gross. PTO accrues after 90 days."),
            Client(organization_id=org.id, name="Beta Medical Group"),
            Client(organization_id=org.id, name="Cascade Health Partners",
                   notes="Strict infection-control checklist on site. Timecards due Monday 9am; late timecards roll to next week's pay."),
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
            # freelancer login has something to work with on a fresh database.
            # Bench jobs carry the freelancer-facing WEEKLY PAY; the poster
            # (created_by) receives bench questions / negotiations on their
            # dashboard + bell — ICU = admin's post, Med-Surg = manager's post.
            # v183 — the market deal terms the manager writes themselves: the
            # pay promise ("kab dega pay") + the POC (name only on the UI).
            # v184 — the payout is ONE-TIME (not weekly): the POC decides the
            # timing and tells the freelancer beforehand.
            job(clients[0], title="ICU Registered Nurse",
                discipline="RN", city="Sacramento", state="CA", status="open",
                source_job_id="1001", posted_date=now - timedelta(days=2),
                network_visible=True, network_commission="25% of the whole contract",
                weekly_pay="$2,450/wk gross",
                market_payout="One-time payout — the POC confirms the date beforehand",
                market_poc_name="Vikram Singh", market_poc_phone="+1 720 555 0148",
                market_poc_email="vikram@demohealthcare.example", created_by_id=admin.id),
            job(clients[0], title="Emergency Room Nurse",
                discipline="RN", city="Sacramento", state="CA", status="open",
                source_job_id="1002", posted_date=now - timedelta(days=5),
                created_by_id=manager.id),
            job(clients[1], title="Physical Therapist — Outpatient",
                discipline="PT", city="Austin", state="TX", status="open",
                source_job_id="1003", posted_date=now - timedelta(days=1),
                created_by_id=admin.id),
            job(clients[1], title="Certified Nursing Assistant",
                discipline="CNA", city="Austin", state="TX", status="open",
                source_job_id="1004", posted_date=now - timedelta(days=8),
                created_by_id=recruiter.id),
            job(clients[2], title="Med-Surg Nurse (Nights)",
                discipline="RN", city="Portland", state="OR", status="open",
                source_job_id="1005", posted_date=now - timedelta(days=3),
                network_visible=True, network_commission="20% of the whole contract",
                weekly_pay="$2,200/wk gross",
                market_payout="One lump payout after the contract ends",
                market_poc_name="Vikram Singh", market_poc_phone="+1 720 555 0148",
                market_poc_email="vikram@demohealthcare.example", created_by_id=manager.id),
            job(clients[2], title="Radiology Technologist",
                discipline="Rad Tech", city="Portland", state="OR", status="on_hold",
                source_job_id="1006", posted_date=now - timedelta(days=12),
                created_by_id=admin.id),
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

        # ---- freelancer (bench) pipeline — populates the earnings board, the
        # manager-wala submissions view and the poster's bench inbox ----
        bench_candidates = [
            Candidate(organization_id=org.id, first_name="Maya", last_name="Brooks",
                      email="maya.brooks@example.com", phone="555-0201", discipline="RN",
                      specialty="ICU", city="Sacramento", state="CA", status="submitted",
                      recruiter_id=freelancer.id, created_by_id=freelancer.id),
            Candidate(organization_id=org.id, first_name="Owen", last_name="Diaz",
                      email="owen.diaz@example.com", phone="555-0202", discipline="RN",
                      specialty="Med-Surg", city="Portland", state="OR", status="placed",
                      recruiter_id=freelancer.id, created_by_id=freelancer.id),
            Candidate(organization_id=org.id, first_name="Rita", last_name="Menezes",
                      email="rita.menezes@example.com", phone="555-0203", discipline="RN",
                      specialty="ICU", city="Sacramento", state="CA", status="placed",
                      recruiter_id=freelancer.id, created_by_id=freelancer.id),
            Candidate(organization_id=org.id, first_name="Karl", last_name="Boone",
                      email="karl.boone@example.com", phone="555-0204", discipline="CNA",
                      specialty="Long-term care", city="Portland", state="OR", status="new",
                      recruiter_id=freelancer.id, created_by_id=freelancer.id),
            # v183 — the resume-only submit files no name; the resume (redacted)
            # is the payload. Nina's row demos the APPROVED resume + documents.
            Candidate(organization_id=org.id, first_name="Candidate", last_name="(name hidden)",
                      email="", phone="", discipline="RN",
                      specialty="ICU", city="Sacramento", state="CA", status="new",
                      recruiter_id=freelancer.id, created_by_id=freelancer.id,
                      profile_data={"resume_file_name": "nina_resume_redacted.pdf"}),
        ]
        db.add_all(bench_candidates)
        db.flush()

        def bench_meta(gross: float, note: str) -> dict:
            return {
                "deal_sheet": {"weekly_gross_pay": gross},
                "activity_notes": [{
                    "id": f"seed-{gross}-{abs(hash(note)) % 99999}", "note": note,
                    "user_name": "Vikram Singh", "user_role": "manager",
                    "created_at": (now - timedelta(days=1)).isoformat(),
                }],
            }

        bench_submissions = [
            # OFFER — offered, split already agreed (60% freelancer)
            Submission(organization_id=org.id, candidate_id=bench_candidates[0].id, job_id=jobs[0].id,
                       recruiter_id=freelancer.id, status="OFFER", source="freelancer",
                       split_pct=60, meta=bench_meta(2450, "Client loved Maya — offer out, start next Monday.")),
            # PLACED + active placement — earning NOW
            Submission(organization_id=org.id, candidate_id=bench_candidates[1].id, job_id=jobs[4].id,
                       recruiter_id=freelancer.id, status="PLACED", source="freelancer",
                       split_pct=55, meta=bench_meta(2200, "Owen started — on the floor, timecards weekly.")),
            # PLACED, no placement yet — onboarding
            Submission(organization_id=org.id, candidate_id=bench_candidates[2].id, job_id=jobs[0].id,
                       recruiter_id=freelancer.id, status="PLACED", source="freelancer",
                       split_pct=60, meta=bench_meta(2450, "Rita signed — background check + drug screen in progress.")),
            # REJECTED — backed out
            Submission(organization_id=org.id, candidate_id=bench_candidates[3].id, job_id=jobs[4].id,
                       recruiter_id=freelancer.id, status="REJECTED", source="freelancer",
                       meta=bench_meta(2200, "Backed out — accepted a local contract closer to home.")),
            # NEW — resume APPROVED (v183): the rest-of-documents stage is open
            Submission(organization_id=org.id, candidate_id=bench_candidates[4].id, job_id=jobs[0].id,
                       recruiter_id=freelancer.id, status="NEW", source="freelancer",
                       meta={**bench_meta(2450, "Resume approved — waiting on the rest of the documents."),
                             "resume_approved": True}),
        ]
        db.add_all(bench_submissions)
        db.flush()

        db.add(Placement(
            organization_id=org.id, submission_id=bench_submissions[1].id,
            candidate_id=bench_candidates[1].id, job_id=jobs[4].id, client_id=clients[2].id,
            start_date=now - timedelta(days=10), pay_rate="$1,100/wk", bill_rate="$2,200/wk",
            status="active", gross_profit=450,
        ))

        # v183 — the agency profile the freelancer's expanded row reads: the
        # website + the agency's own typical-onboarding statement. Placements
        # are derived from real placement rows, never stored here.
        db.add(OrganizationSetting(
            organization_id=org.id, key="profile",
            value={"website": "https://www.demohealthcarestaffing.example", "onboarding_days": 7},
        ))

        # one open question + one open negotiation so the poster dashboards and
        # bells are alive on a fresh database (ICU = admin's post, Med-Surg =
        # manager's post)
        db.add(Activity(
            organization_id=org.id, actor_id=freelancer.id, kind="bench.question",
            summary=f"Question on {jobs[0].title}: Is the housing stipend on top of the weekly gross?",
            meta={
                "title": "Question from Farah Freelance",
                "description": f"{jobs[0].title} — Is the housing stipend on top of the weekly gross?",
                "posted_by": admin.id, "notify_user_id": admin.id,
                "job_id": jobs[0].id, "job_title": jobs[0].title,
                "freelancer_id": freelancer.id, "freelancer_name": "Farah Freelance",
                "question": "Is the housing stipend on top of the weekly gross, or included in it?",
                "status": "open",
            },
        ))
        db.add(Activity(
            organization_id=org.id, actor_id=freelancer.id, kind="bench.negotiation",
            summary=f"Weekly-gross negotiation on {jobs[4].title}: $2,600/wk",
            meta={
                "title": "Weekly-gross negotiation from Farah Freelance",
                "description": f"{jobs[4].title} — proposed $2,600/wk (posted: $2,200/wk gross)",
                "posted_by": manager.id, "notify_user_id": manager.id,
                "job_id": jobs[4].id, "job_title": jobs[4].title,
                "freelancer_id": freelancer.id, "freelancer_name": "Farah Freelance",
                "current_weekly": "$2,200/wk gross", "proposed_weekly_gross": "$2,600/wk",
                "note": "Candidate has 6 years of nights ICU experience — worth the bump.",
                "status": "open",
            },
        ))

        db.commit()
        print(f"Seeded org '{org.name}' with {len(jobs)} jobs, {len(candidates) + len(bench_candidates)} candidates, "
              f"{len(submissions) + len(bench_submissions)} submissions (5 via the bench).")
        print("Demo login: recruiter@example.com / Recruiter@123")
        print("Bench login: freelancer@example.com / Freelancer@123 — Dashboard (earnings) / Jobs / Submissions")
    finally:
        db.close()


if __name__ == "__main__":
    main()
