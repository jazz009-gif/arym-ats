"""Core org-scoped resources — candidates, jobs, submissions, clients.

Every query filters by the org in the JWT; ID-manipulation across orgs
returns 404. These routes establish the isolation pattern the remaining
resource endpoints follow (contract parity with the mock API comes from the
same mocks that drive the bun tests).
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth, require_org_role
from app.models import Activity, AuditLog, Candidate, Client, Job, Submission

router = APIRouter(prefix="/org", tags=["org"])


def _audit(db: Session, org_id: str | None, actor: str, action: str, target: str = "", meta: dict | None = None) -> None:
    db.add(AuditLog(organization_id=org_id, actor=actor, action=action, target=target, meta=meta or {}))


class CandidateCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str = ""
    phone: str = ""
    discipline: str = ""
    specialty: str = ""
    city: str = ""
    state: str = ""
    pay_expectation: str = ""
    notes: str = ""


def candidate_dict(c: Candidate) -> dict:
    # MASKED ONLY — full SSN/DOB never exist on this surface
    return {
        "id": c.id, "first_name": c.first_name, "last_name": c.last_name, "email": c.email,
        "phone": c.phone, "discipline": c.discipline, "specialty": c.specialty,
        "city": c.city, "state": c.state, "status": c.status,
        "pay_expectation": c.pay_expectation,
        "ssn_masked": c.ssn_masked, "dob_masked": c.dob_masked,
        "created_at": str(c.created_at),
    }


@router.get("/candidates")
def list_candidates(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    status: str | None = None,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    org = org_scope(auth)
    q = db.query(Candidate).filter(Candidate.organization_id == org)
    if status:
        q = q.filter(Candidate.status == status)
    total = q.count()
    rows = q.order_by(Candidate.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {"items": [candidate_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}


@router.get("/candidates/{candidate_id}")
def get_candidate(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    row = db.query(Candidate).filter(Candidate.id == candidate_id, Candidate.organization_id == org).first()
    if row is None:
        raise HTTPException(404, "Not found")
    return candidate_dict(row)


@router.post("/candidates", status_code=201)
def create_candidate(body: CandidateCreate, db: Session = Depends(get_db), auth: AuthContext = Depends(require_org_role("recruiter"))) -> dict:
    org = org_scope(auth)
    row = Candidate(organization_id=org, created_by_id=auth.user_id, recruiter_id=auth.user_id, **body.model_dump())
    db.add(row)
    db.flush()
    db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="candidate.created", summary=f"{body.first_name} {body.last_name} added"))
    _audit(db, org, auth.email, "candidate.created", row.id)
    return candidate_dict(row)


@router.get("/jobs")
def list_jobs(page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100), db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    q = db.query(Job).filter(Job.organization_id == org)
    total = q.count()
    rows = q.order_by(Job.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {
        "items": [
            {"id": j.id, "title": j.title, "client_id": j.client_id, "discipline": j.discipline,
             "city": j.city, "state": j.state, "status": j.status, "source": j.source,
             "source_job_id": j.source_job_id, "posted_date": str(j.posted_date) if j.posted_date else None}
            for j in rows
        ],
        "total": total, "page": page, "page_size": page_size,
    }


class SubmissionCreate(BaseModel):
    candidate_id: str
    job_id: str
    pay_rate: str = ""
    bill_rate: str = ""
    notes: str = ""


@router.post("/submissions", status_code=201)
def create_submission(body: SubmissionCreate, db: Session = Depends(get_db), auth: AuthContext = Depends(require_org_role("recruiter"))) -> dict:
    org = org_scope(auth)
    cand = db.query(Candidate).filter(Candidate.id == body.candidate_id, Candidate.organization_id == org).first()
    job = db.query(Job).filter(Job.id == body.job_id, Job.organization_id == org).first()
    if cand is None or job is None:
        raise HTTPException(404, "Candidate or job not found in your organization")
    row = Submission(organization_id=org, candidate_id=cand.id, job_id=job.id, recruiter_id=auth.user_id,
                     pay_rate=body.pay_rate, bill_rate=body.bill_rate, notes=body.notes)
    db.add(row)
    db.flush()
    db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="submission.created", summary=f"{cand.first_name} → {job.title}"))
    _audit(db, org, auth.email, "submission.created", row.id)
    return {"id": row.id, "status": row.status, "candidate_id": cand.id, "job_id": job.id}


@router.get("/clients")
def list_clients(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    rows = db.query(Client).filter(Client.organization_id == org).order_by(Client.name).all()
    return {"items": [{"id": c.id, "name": c.name, "domain": c.domain, "status": c.status} for c in rows]}
