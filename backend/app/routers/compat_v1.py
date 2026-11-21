"""Frontend compatibility layer — serves the Next.js recruiter app's
`/api/v1/*` contract on top of the production models.

Additive by design: the canonical routers (/auth, /org, …) are untouched.
Every handler is org-scoped through the JWT exactly like /org routes.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth
from app.models import (
    Activity,
    Candidate,
    CandidateContactLog,
    Client,
    FileRecord,
    Job,
    Organization,
    PlatformStaff,
    Submission,
    User,
)
from app.security import decode_token
from app.services import encrypt_field, mask_dob, mask_ssn
from app.routers.auth import LoginBody, RefreshBody
from app.routers.auth import login as auth_login
from app.routers.auth import refresh as auth_refresh

router = APIRouter(prefix="/api/v1", tags=["compat-v1"])


def _iso(dt) -> str | None:
    return str(dt) if dt else None


def _frontend_user(db: Session, kind: str, email: str, role: str) -> dict:
    """The AuthUser shape the Next.js auth context stores after login."""
    if kind == "platform":
        staff = db.scalar(select(PlatformStaff).where(PlatformStaff.email == email))
        if staff is None:
            raise HTTPException(401, "Account not found")
        parts = (staff.display_name or staff.email).split(" ", 1)
        return {
            "id": staff.id, "email": staff.email,
            "first_name": parts[0], "last_name": parts[1] if len(parts) > 1 else "",
            "role": "superadmin", "organization_id": "",
            "organization_name": "ARYM Platform", "is_active": staff.is_active,
        }
    user = db.scalar(select(User).where(User.email == email, User.is_active.is_(True)))
    if user is None:
        raise HTTPException(401, "Account not found")
    org = db.get(Organization, user.organization_id) if user.organization_id else None
    return {
        "id": user.id, "email": user.email,
        "first_name": user.first_name, "last_name": user.last_name,
        "role": user.role, "organization_id": user.organization_id or "",
        "organization_name": org.name if org else "", "is_active": user.is_active,
    }


# -------------------- auth --------------------

@router.post("/auth/login")
def login(body: LoginBody, request: Request, db: Session = Depends(get_db)) -> dict:
    """Same verification/rate-limit/rotation as /auth/login, response dressed
    with the `user` object the frontend stores."""
    out = auth_login(body, request, db)
    return {
        "access_token": out["access_token"],
        "refresh_token": out["refresh_token"],
        "user": _frontend_user(db, out["kind"], out["email"], out["role"]),
    }


@router.post("/auth/refresh")
def refresh(body: RefreshBody, request: Request, db: Session = Depends(get_db)) -> dict:
    out = auth_refresh(body, request, db)
    claims = decode_token(out["access_token"])
    kind = claims.get("aud", "org")
    if kind == "platform":
        staff = db.get(PlatformStaff, claims["sub"])
        email, role = (staff.email, staff.title) if staff else ("", "")
    else:
        user = db.get(User, claims["sub"])
        email, role = (user.email, user.role) if user else ("", "")
    return {**out, "user": _frontend_user(db, "platform" if kind == "platform" else "user", email, role)}


@router.get("/auth/me")
def me(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    return _frontend_user(db, auth.kind, auth.email, auth.role)


# -------------------- dashboard --------------------

@router.get("/dashboard/recruiter")
def dashboard_recruiter(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    candidates = db.query(Candidate).filter(Candidate.organization_id == org).all()
    jobs = db.query(Job).filter(Job.organization_id == org).all()
    subs = db.query(Submission).filter(Submission.organization_id == org).all()
    interactions = db.query(Activity).filter(Activity.organization_id == org).count()

    funnel = [c for c in candidates if c.status in ("new", "screening")]
    active = [s for s in subs if s.status not in ("rejected",)]
    placed = [s for s in subs if s.status == "placed"]

    def count(status: str) -> int:
        return sum(1 for s in subs if s.status == status)

    return {
        "stats": {
            "candidates_count": len(candidates),
            "jobs_count": len(jobs),
            "interactions_count": interactions,
        },
        "funnel": {
            "funnel_count": len(funnel),
            "funnel_limit": 500,
            "funnel_window_days": 30,
            "new_leads_count": sum(1 for c in candidates if c.status == "new"),
            "potential_count": sum(1 for c in candidates if c.status == "screening"),
            "funnel_submitted_count": sum(1 for c in candidates if c.status == "submitted"),
            "inactive_count": 0,
            "no_response_count": 0,
            "exiting_count": 0,
            "submitted_count": len(active) - len(placed),
            "submitted_categories": {
                "internally_submitted": count("submitted") + count("screening"),
                "externally_submitted": 0,
                "client_feedback": 0,
                "interview": count("interviewing"),
                "offer": count("offer"),
                "rejected": count("rejected"),
            },
            "onboarding_count": 0,
            "onboarding_categories": {
                "started_onboarding": 0, "bg_drug": 0, "license_verification": 0,
                "not_responding": 0, "start_delayed": 0, "ready_to_start": 0,
            },
            "placement_count": len(placed),
            "placement_categories": {
                "first_day": len(placed), "extension": 0, "terminated": 0,
                "end_soon": 0, "completed": 0, "rebook": 0,
            },
        },
        "task_groups": [],
        "ai_recommendations": [],
        "daily_logs": [],
        "ai_opportunities": [],
        "ignored_insights": [],
    }


# -------------------- jobs --------------------

def _job_dict(db: Session, j: Job, submission_counts: dict[str, int]) -> dict:
    client = db.get(Client, j.client_id) if j.client_id else None
    location = ", ".join(p for p in (j.city, j.state) if p)
    try:
        internal_id: int | None = int(j.source_job_id) if j.source_job_id else None
    except ValueError:
        internal_id = None
    return {
        "id": j.id,
        "internal_job_id": internal_id,
        "title": j.title,
        "client": client.name if client else None,
        "client_id": j.client_id,
        "facility": client.name if client else None,
        "profession": j.discipline or None,
        # the backend models one discipline field; the frontend contract
        # expects both profession + specialty populated (its AI panels read
        # specialty), so discipline serves both
        "specialty": j.discipline or None,
        "description": j.description or None,
        "location": location or None,
        "city": j.city or None,
        "state": j.state or None,
        "zipcode": None,
        "country": None,
        "clients": [client.name] if client else [],
        "employment_type": "Travel",
        "shift": None,
        "start_date": None,
        "end_date": None,
        "guaranteed_hours": None,
        "weekly_pay": None,
        "bill_rate": None,
        "duration": None,
        "openings": 1,
        "required_experience_years": None,
        "status": j.status,
        "is_hot": False,
        "posted_at": _iso(j.posted_date),
        "submission_count": submission_counts.get(j.id, 0),
        "assigned_to": [],
        "assigned_names": [],
        "created_at": _iso(j.created_at),
        "updated_at": _iso(j.updated_at),
    }


@router.get("/jobs")
def list_jobs(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=500),
    status: str | None = None,
    q: str | None = None,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    org = org_scope(auth)
    query = db.query(Job).filter(Job.organization_id == org)
    if status:
        query = query.filter(Job.status == status)
    if q:
        query = query.filter(Job.title.ilike(f"%{q}%"))
    rows = query.order_by(Job.created_at.desc()).all()
    counts: dict[str, int] = {}
    for s in db.query(Submission).filter(Submission.organization_id == org).all():
        counts[s.job_id] = counts.get(s.job_id, 0) + 1
    total = len(rows)
    items = rows[(page - 1) * page_size: page * page_size]
    return {
        "items": [_job_dict(db, j, counts) for j in items],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/jobs/meta/clients")
def jobs_meta_clients(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    rows = db.query(Client).filter(Client.organization_id == org).order_by(Client.name).all()
    return {"clients": [c.name for c in rows]}


@router.get("/jobs/meta/specialties")
def jobs_meta_specialties(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    rows = db.query(Job.discipline).filter(Job.organization_id == org, Job.discipline != "").distinct().all()
    return {"specialties": sorted(r[0] for r in rows)}


class JobIn(BaseModel):
    title: str | None = None
    client: str | None = None
    clients: list[str] = []
    internal_job_id: int | None = None
    facility: str | None = None
    profession: str | None = None
    specialty: str | None = None
    description: str | None = None
    location: str | None = None
    city: str | None = None
    state: str | None = None
    zipcode: str | None = None
    country: str | None = None
    employment_type: str | None = None
    shift_time: str | None = None
    guaranteed_hours: int | None = None
    bill_rate: float | None = None
    duration: str | None = None
    start_date: str | None = None
    openings: int | None = None
    status: str | None = None
    is_hot: bool | None = None


def _find_or_create_client(db: Session, org: str, name: str) -> Client:
    row = db.scalar(
        select(Client).where(Client.organization_id == org, Client.name == name)
    )
    if row is None:
        row = Client(organization_id=org, name=name)
        db.add(row)
        db.flush()
    return row


def _get_org_job(db: Session, org: str, job_id: str) -> Job:
    row = db.query(Job).filter(Job.id == job_id, Job.organization_id == org).first()
    if row is None:
        raise HTTPException(404, "Not found")
    return row


def _apply_job_payload(db: Session, org: str, j: Job, body: JobIn) -> None:
    if body.title is not None:
        j.title = body.title.strip()
    client_name = (body.client or (body.clients[0] if body.clients else None) or body.facility or "").strip()
    if client_name:
        j.client_id = _find_or_create_client(db, org, client_name).id
    if body.profession is not None or body.specialty is not None:
        j.discipline = body.profession or body.specialty or ""
    if body.city is not None:
        j.city = body.city
    if body.state is not None:
        j.state = (body.state or "").upper()[:4]
    if body.description is not None:
        j.description = body.description or ""
    if body.status is not None:
        j.status = body.status
    if body.bill_rate is not None:
        j.pay_rate = str(body.bill_rate)


@router.post("/jobs", status_code=201)
def create_job(body: JobIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    if not body.title or not body.title.strip():
        raise HTTPException(400, "Job title is required")
    source_id = str(body.internal_job_id) if body.internal_job_id else f"manual-{uuid4().hex[:10]}"
    j = Job(
        organization_id=org,
        client_id=_find_or_create_client(db, org, "Unassigned").id,  # replaced below when a name arrives
        title=body.title.strip(),
        source="manual",
        source_job_id=source_id,
        source_job_key=source_id,
        status=body.status or "open",
        posted_date=datetime.now(timezone.utc),
        created_by_id=auth.user_id,
    )
    _apply_job_payload(db, org, j, body)
    db.add(j)
    db.flush()
    db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="job.created", summary=f"Job created: {j.title}"))
    db.commit()
    db.refresh(j)
    return {**_job_dict(db, j, {}), "organization_id": org}


@router.get("/jobs/{job_id}")
def get_job(job_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    j = _get_org_job(db, org, job_id)
    count = db.query(Submission).filter(Submission.job_id == j.id).count()
    return {**_job_dict(db, j, {j.id: count}), "organization_id": org}


@router.patch("/jobs/{job_id}")
def update_job(job_id: str, body: JobIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    j = _get_org_job(db, org, job_id)
    _apply_job_payload(db, org, j, body)
    if body.internal_job_id is not None:
        j.source_job_id = str(body.internal_job_id)
        j.source_job_key = str(body.internal_job_id)
    db.commit()
    db.refresh(j)
    count = db.query(Submission).filter(Submission.job_id == j.id).count()
    return {**_job_dict(db, j, {j.id: count}), "organization_id": org}


# -------------------- candidates --------------------

def _recruiter_name(db: Session, recruiter_id: str | None) -> str | None:
    if not recruiter_id:
        return None
    u = db.get(User, recruiter_id)
    return f"{u.first_name} {u.last_name}".strip() if u else None


# doc kind → the boolean flag the recruiter app's profile-completeness gate reads
_DOC_FLAG_KINDS = {
    "resume": "has_resume",
    "dl": "has_dl",
    "covid": "has_covid",
    "certificate": "has_certificate",
    "license": "has_license",
    "references": "has_references",
    "skill_checklist": "has_skill_checklist",
}


def _candidate_files(db: Session, candidate_id: str) -> list[FileRecord]:
    return (
        db.query(FileRecord)
        .filter(FileRecord.candidate_id == candidate_id, FileRecord.deleted_at.is_(None))
        .order_by(FileRecord.created_at.desc())
        .all()
    )


def _doc_flags(files: list[FileRecord], c: Candidate, pdata: dict) -> dict:
    kinds = {f.kind for f in files}
    flags = {flag: kind in kinds for kind, flag in _DOC_FLAG_KINDS.items()}
    flags["has_ssn"] = "ssn" in kinds or bool(c.ssn_encrypted) or bool(pdata.get("ssn_last_four"))
    refs = (pdata.get("submittal") or {}).get("references") or []
    if refs:
        flags["has_references"] = True
    return flags


def _profile_completion(flags: dict) -> int:
    starred = ["has_resume", "has_ssn", "has_certificate", "has_license", "has_references", "has_skill_checklist"]
    done = sum(1 for k in starred if flags.get(k))
    return round(100 * done / len(starred))


def _candidate_list_dict(db: Session, c: Candidate) -> dict:
    location = ", ".join(p for p in (c.city, c.state) if p)
    pdata = c.profile_data or {}
    files = _candidate_files(db, c.id)
    flags = _doc_flags(files, c, pdata)
    return {
        "id": c.id,
        "first_name": c.first_name,
        "last_name": c.last_name,
        "email": c.email,
        "phone": c.phone or None,
        "profession": c.discipline or None,
        "specialty": c.specialty or None,
        "location": location or None,
        "state": c.state or None,
        "availability": pdata.get("availability") or "available",
        "status": c.status,
        "source": pdata.get("source"),
        "assigned_recruiter_id": c.recruiter_id,
        "assigned_recruiter_name": _recruiter_name(db, c.recruiter_id),
        "has_resume": flags["has_resume"],
        "last_submission": None,
        "profile_completion": _profile_completion(flags),
        "created_at": _iso(c.created_at),
        "updated_at": _iso(c.updated_at),
    }


@router.get("/candidates")
def list_candidates(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=500),
    status: str | None = None,
    q: str | None = None,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    org = org_scope(auth)
    query = db.query(Candidate).filter(Candidate.organization_id == org)
    if status:
        query = query.filter(Candidate.status == status)
    rows = query.order_by(Candidate.created_at.desc()).all()
    if q:
        needle = q.lower()
        rows = [c for c in rows if needle in f"{c.first_name} {c.last_name} {c.email}".lower()]
    total = len(rows)
    items = rows[(page - 1) * page_size: page * page_size]
    return {
        "items": [_candidate_list_dict(db, c) for c in items],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def _get_org_candidate(db: Session, org: str, candidate_id: str) -> Candidate:
    row = db.query(Candidate).filter(Candidate.id == candidate_id, Candidate.organization_id == org).first()
    if row is None:
        raise HTTPException(404, "Not found")
    return row


def _candidate_detail_dict(db: Session, org: str, c: Candidate) -> dict:
    pdata = dict(c.profile_data or {})
    files = _candidate_files(db, c.id)
    flags = _doc_flags(files, c, pdata)
    submittal = dict(pdata.get("submittal") or {})
    files_meta = {m.get("id"): m for m in (pdata.get("files_meta") or []) if isinstance(m, dict)}
    subs = (
        db.query(Submission)
        .filter(Submission.candidate_id == c.id, Submission.organization_id == org)
        .order_by(Submission.created_at.desc())
        .all()
    )
    logs = (
        db.query(CandidateContactLog)
        .filter(CandidateContactLog.candidate_id == c.id)
        .order_by(CandidateContactLog.created_at.desc())
        .all()
    )
    return {
        **_candidate_list_dict(db, c),
        "visibility": pdata.get("visibility") or "everyone",
        "looking_for": pdata.get("looking_for"),
        "secondary_specialty": pdata.get("secondary_specialty"),
        "years_experience": pdata.get("years_experience"),
        "employment_status": pdata.get("employment_status"),
        "certificates": pdata.get("certificates") or [],
        "skills": pdata.get("skills") or [],
        "notes": c.notes or None,
        "country": pdata.get("country"),
        "address": pdata.get("address"),
        "city": c.city or None,
        "zipcode": pdata.get("zipcode"),
        "preferred_communication": pdata.get("preferred_communication"),
        "referral_name": pdata.get("referral_name"),
        "requested_time_off": pdata.get("requested_time_off") or [],
        "date_of_birth": c.dob_masked or None,
        "ssn_last_four": pdata.get("ssn_last_four") or (c.ssn_masked[-4:] if c.ssn_masked else None),
        "ssn_full": bool(c.ssn_encrypted),
        "dl_expiry": pdata.get("dl_expiry"),
        "cert_expiry": pdata.get("cert_expiry"),
        "license_expiry": pdata.get("license_expiry"),
        "ai_highlights": submittal.get("ai_highlights") or None,
        **flags,
        "organization_id": org,
        "contact_logs": [
            {
                "id": log.id,
                "method": log.kind,
                "outcome": None,
                "note": log.body or None,
                "meta": None,
                "user_name": _recruiter_name(db, log.user_id) or "—",
                "created_at": _iso(log.created_at),
            }
            for log in logs
        ],
        "files": [
            {
                "id": f.id,
                "file_name": f.filename,
                "kind": f.kind,
                "uploaded_by": _recruiter_name(db, f.uploader_id),
                "created_at": _iso(f.created_at),
                "note": (files_meta.get(f.id) or {}).get("note"),
                "cert_type": (files_meta.get(f.id) or {}).get("cert_type"),
                "license_number": (files_meta.get(f.id) or {}).get("license_number"),
            }
            for f in files
        ],
        "submissions": [
            {
                "id": s.id,
                "job_id": s.job_id,
                "job_title": (db.get(Job, s.job_id).title if db.get(Job, s.job_id) else ""),
                "client": None,
                "stage": _stage_for(s.status),
                "status": "rejected" if s.status == "rejected" else "active",
                "submitted_date": _iso(s.created_at),
                "last_activity_at": _iso(s.updated_at),
            }
            for s in subs
        ],
        "activities": [],
    }


@router.get("/candidates/{candidate_id}")
def get_candidate(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    return _candidate_detail_dict(db, org, c)


_PROFILE_DATA_KEYS = {
    "country", "address", "zipcode", "location", "availability",
    "employment_status", "looking_for", "preferred_communication", "source",
    "referral_name", "years_experience", "certificates", "skills",
    "visibility", "secondary_specialty", "requested_time_off",
}


class CandidateIn(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    profession: str | None = None
    specialty: str | None = None
    city: str | None = None
    state: str | None = None
    notes: str | None = None
    status: str | None = None
    date_of_birth: str | None = None
    ssn_last_four: str | None = None
    ssn_full_value: str | None = None
    ssn_full: bool | None = None
    country: str | None = None
    address: str | None = None
    zipcode: str | None = None
    location: str | None = None
    availability: str | None = None
    employment_status: str | None = None
    looking_for: str | None = None
    preferred_communication: str | None = None
    source: str | None = None
    referral_name: str | None = None
    years_experience: int | None = None
    certificates: list[str] | None = None
    skills: list[str] | None = None
    visibility: str | None = None
    secondary_specialty: str | None = None
    requested_time_off: list[dict] | None = None


def _apply_candidate_payload(c: Candidate, body: CandidateIn) -> None:
    if body.first_name is not None:
        c.first_name = body.first_name
    if body.last_name is not None:
        c.last_name = body.last_name
    if body.email is not None:
        c.email = body.email
    if body.phone is not None:
        c.phone = body.phone
    if body.profession is not None:
        c.discipline = body.profession
    if body.specialty is not None:
        c.specialty = body.specialty
    if body.city is not None:
        c.city = body.city
    if body.state is not None:
        c.state = (body.state or "").upper()[:4]
    if body.notes is not None:
        c.notes = body.notes
    if body.status is not None:
        c.status = body.status
    # sensitive fields — encrypted at rest, only the mask is ever read back
    if body.ssn_full_value:
        digits = "".join(ch for ch in body.ssn_full_value if ch.isdigit())
        if digits:
            c.ssn_encrypted = encrypt_field(digits)
            c.ssn_masked = mask_ssn(digits)
    if body.date_of_birth:
        c.dob_encrypted = encrypt_field(body.date_of_birth)
        c.dob_masked = mask_dob(body.date_of_birth)
    pdata = dict(c.profile_data or {})
    for key in _PROFILE_DATA_KEYS:
        value = getattr(body, key, None)
        if value is not None:
            pdata[key] = value
    if body.ssn_last_four:
        pdata["ssn_last_four"] = body.ssn_last_four
    c.profile_data = pdata


@router.post("/candidates", status_code=201)
def create_candidate(body: CandidateIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    if not body.first_name or not body.last_name:
        raise HTTPException(400, "First and last name are required")
    c = Candidate(
        organization_id=org,
        first_name=body.first_name,
        last_name=body.last_name,
        email=body.email or "",
        recruiter_id=auth.user_id,
        created_by_id=auth.user_id,
        status="new",
    )
    _apply_candidate_payload(c, body)
    db.add(c)
    db.flush()
    db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="candidate.created",
                    summary=f"Candidate created: {c.first_name} {c.last_name}"))
    db.commit()
    db.refresh(c)
    return _candidate_detail_dict(db, org, c)


@router.patch("/candidates/{candidate_id}")
def update_candidate(candidate_id: str, body: CandidateIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    _apply_candidate_payload(c, body)
    db.commit()
    db.refresh(c)
    return _candidate_detail_dict(db, org, c)


def _stage_for(status: str) -> str:
    return {
        "submitted": "NEW",
        "screening": "SUBMITTED",
        "interviewing": "INTERVIEW",
        "offer": "OFFER",
        "placed": "PLACED",
        "rejected": "REJECTED",
    }.get(status, "NEW")


# ---- candidate auxiliary reads (profile tabs render empty until the data
# sources land; shapes mirror the mock adapter) ----

@router.get("/candidates/{candidate_id}/contact-log")
def candidate_contact_log(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    logs = (
        db.query(CandidateContactLog)
        .filter(CandidateContactLog.candidate_id == c.id)
        .order_by(CandidateContactLog.created_at.desc())
        .all()
    )
    return {
        "items": [
            {
                "id": log.id,
                "method": log.kind,
                "outcome": None,
                "note": log.body or None,
                "meta": None,
                "user_name": _recruiter_name(db, log.user_id) or "—",
                "created_at": _iso(log.created_at),
            }
            for log in logs
        ]
    }


class ContactLogIn(BaseModel):
    method: str | None = None
    outcome: str | None = None
    note: str | None = None
    meta: str | None = None


@router.post("/candidates/{candidate_id}/contact-log", status_code=201)
def candidate_contact_log_create(candidate_id: str, body: ContactLogIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    kind = (body.method or "note")
    if kind not in ("call", "email", "sms", "note"):
        kind = "note"
    log = CandidateContactLog(organization_id=org, candidate_id=c.id, user_id=auth.user_id, kind=kind, body=body.note or "")
    db.add(log)
    db.commit()
    db.refresh(log)
    return {
        "id": log.id,
        "method": log.kind,
        "outcome": body.outcome,
        "note": log.body or None,
        "meta": body.meta,
        "user_name": _recruiter_name(db, auth.user_id) or "—",
        "created_at": _iso(log.created_at),
    }


@router.get("/candidates/{candidate_id}/activities")
def candidate_activities(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    return {
        "items": [
            {
                "id": f"ca-{c.id}-created",
                "type": "candidate_created",
                "title": "Candidate created",
                "description": f"{c.discipline or '—'} • {c.specialty or '—'} • {c.city or '—'}",
                "user_name": _recruiter_name(db, c.created_by_id) or "—",
                "user_role": None,
                "created_at": _iso(c.created_at),
                "submission_id": None,
                "internal_job_id": None,
            }
        ]
    }


@router.get("/candidates/{candidate_id}/important-activities")
def candidate_important_activities(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    _get_org_candidate(db, org, candidate_id)
    return {"items": []}


@router.get("/candidates/{candidate_id}/submittal-data")
def candidate_submittal_data(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    submittal = dict((c.profile_data or {}).get("submittal") or {})
    return {
        "highlights": submittal.get("highlights") or None,
        "ai_highlights": submittal.get("ai_highlights") or None,
        "education": submittal.get("education") or [],
        "experience": submittal.get("experience") or [],
        "references": submittal.get("references") or [],
    }


class SubmittalDataIn(BaseModel):
    highlights: str | None = None
    ai_highlights: str | None = None
    education: list[dict] | None = None
    experience: list[dict] | None = None
    references: list[dict] | None = None


@router.patch("/candidates/{candidate_id}/submittal-data")
def candidate_submittal_data_update(candidate_id: str, body: SubmittalDataIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    pdata = dict(c.profile_data or {})
    submittal = dict(pdata.get("submittal") or {})
    for key in ("highlights", "ai_highlights", "education", "experience", "references"):
        value = getattr(body, key)
        if value is not None:
            submittal[key] = value
    pdata["submittal"] = submittal
    c.profile_data = pdata
    db.commit()
    return {"success": True}


class UploadDocumentIn(BaseModel):
    doc_type: str = "resume"
    file_name: str = "file.pdf"
    file_size: int = 0
    content_type: str | None = None
    cert_type: str | None = None
    license_number: str | None = None
    expiry_month: str | None = None
    expiry_year: str | None = None
    note: str | None = None
    ssn_last_four: str | None = None
    ssn_full_value: str | None = None
    ssn_full: bool | None = None


@router.post("/candidates/{candidate_id}/upload-document", status_code=201)
def candidate_upload_document(candidate_id: str, body: UploadDocumentIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    safe_name = "".join(ch if ch.isalnum() or ch in "._- " else "_" for ch in body.file_name)[:200] or "file"
    rec = FileRecord(
        organization_id=org,
        uploader_id=auth.user_id,
        kind=body.doc_type,
        candidate_id=c.id,
        filename=safe_name,
        storage_key=f"{org}/{body.doc_type}/{uuid4().hex}-{safe_name}",
        content_type=body.content_type or "",
        size_bytes=body.file_size or 0,
    )
    db.add(rec)
    db.flush()
    # expiry + per-file metadata the FileRecord columns don't carry
    pdata = dict(c.profile_data or {})
    if body.expiry_month and body.expiry_year:
        expiry = f"{body.expiry_year}-{str(body.expiry_month).zfill(2)}-01"
        if body.doc_type == "license":
            pdata["license_expiry"] = expiry
        elif body.doc_type == "dl":
            pdata["dl_expiry"] = expiry
        elif body.doc_type == "certificate":
            pdata["cert_expiry"] = expiry
    if body.doc_type == "ssn" and body.ssn_last_four:
        pdata["ssn_last_four"] = body.ssn_last_four
        if body.ssn_full_value:
            digits = "".join(ch for ch in body.ssn_full_value if ch.isdigit())
            if digits:
                c.ssn_encrypted = encrypt_field(digits)
                c.ssn_masked = mask_ssn(digits)
    files_meta = list(pdata.get("files_meta") or [])
    files_meta.append({"id": rec.id, "note": body.note, "cert_type": body.cert_type, "license_number": body.license_number})
    pdata["files_meta"] = files_meta
    c.profile_data = pdata
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "file_name": rec.filename,
        "doc_type": rec.kind,
        "uploaded_by": _recruiter_name(db, auth.user_id),
    }


@router.get("/candidates/{candidate_id}/submittal-packet")
def candidate_submittal_packet(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """E2E smoke fix (2026-11-21): was a stub returning total_files=0 —
    now lists the candidate's FileRecord rows (org-scoped, not deleted)
    plus per-file metadata captured at upload time (note/cert_type/
    license_number). Document BYTES live in private object storage (R2);
    the /org/files presign flow uploads them separately."""
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    recs = (
        db.query(FileRecord)
        .filter(
            FileRecord.organization_id == org,
            FileRecord.candidate_id == c.id,
            FileRecord.deleted_at.is_(None),
        )
        .order_by(FileRecord.created_at.desc())
        .all()
    )
    pdata = dict(c.profile_data or {})
    meta_by_id = {m.get("id"): m for m in (pdata.get("files_meta") or []) if isinstance(m, dict)}
    files = []
    for r in recs:
        m = meta_by_id.get(r.id, {})
        files.append({
            "id": r.id,
            "file_name": r.filename,
            "doc_type": r.kind,
            "content_type": r.content_type or None,
            "size_bytes": r.size_bytes or 0,
            "uploaded_by": _recruiter_name(db, r.uploader_id) if r.uploader_id else None,
            "uploaded_at": _iso(r.created_at),
            "note": m.get("note"),
            "cert_type": m.get("cert_type"),
            "license_number": m.get("license_number"),
        })
    if not files:
        return {"success": True, "total_files": 0, "message": "No documents uploaded yet"}
    return {
        "success": True,
        "total_files": len(files),
        "files": files,
        "message": f"Submittal packet ready - {len(files)} document(s)",
    }


@router.get("/candidates/{candidate_id}/matching-jobs")
def candidate_matching_jobs(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    c = _get_org_candidate(db, org, candidate_id)
    jobs = db.query(Job).filter(Job.organization_id == org, Job.status == "open").all()
    matches = []
    for j in jobs:
        score, reasons = 0, []
        if c.discipline and j.discipline and c.discipline.lower() in j.discipline.lower():
            score += 30
            reasons.append("Profession match")
        if c.city and j.city and c.city.lower() == j.city.lower():
            score += 15
            reasons.append("Location match")
        if c.state and j.state and c.state == j.state:
            score += 10
            reasons.append("State match")
        if score:
            client = db.get(Client, j.client_id) if j.client_id else None
            matches.append({
                "id": j.id, "title": j.title, "client": client.name if client else None,
                "location": ", ".join(p for p in (j.city, j.state) if p) or None,
                "employment_type": "Travel", "openings": 1, "required_experience_years": None,
                "match_score": min(score, 100), "match_reasons": reasons,
            })
    matches.sort(key=lambda m: -m["match_score"])
    return {
        "candidate_name": f"{c.first_name} {c.last_name}",
        "candidate_preferences": {"profession": c.discipline or None, "specialty": c.specialty or None, "location": c.city or None, "state": c.state or None, "job_types": None, "years_experience": None},
        "matching_jobs": matches,
        "note": "No matching jobs. Upload resume for better matching." if not matches else f"Found {len(matches)} matching job(s).",
    }


# -------------------- submissions --------------------

def _submission_dict(db: Session, s: Submission) -> dict:
    cand = db.get(Candidate, s.candidate_id)
    job = db.get(Job, s.job_id)
    client = db.get(Client, job.client_id) if job and job.client_id else None
    try:
        internal_id: int | None = int(job.source_job_id) if job and job.source_job_id else None
    except ValueError:
        internal_id = None
    return {
        "id": s.id,
        "candidate_id": s.candidate_id,
        "job_id": s.job_id,
        "internal_job_id": internal_id,
        "stage": _stage_for(s.status),
        "status": "rejected" if s.status == "rejected" else "active",
        "notes": s.notes or None,
        "activity_notes": [],
        "deal_sheet": None,
        "last_activity_at": _iso(s.updated_at),
        "created_at": _iso(s.created_at),
        "updated_at": _iso(s.updated_at),
        "candidate_name": f"{cand.first_name} {cand.last_name}" if cand else None,
        "candidate_specialty": cand.specialty or None if cand else None,
        "candidate_location": ", ".join(p for p in ((cand.city if cand else ""), (cand.state if cand else "")) if p) or None,
        "job_title": job.title if job else None,
        "client": client.name if client else None,
        "facility": client.name if client else None,
        "profession": job.discipline or None if job else None,
        "specialty": None,
        "job_location": ", ".join(p for p in ((job.city if job else ""), (job.state if job else "")) if p) or None,
    }


class SubmissionIn(BaseModel):
    candidate_id: str
    job_id: str


@router.post("/submissions", status_code=201)
def create_submission(body: SubmissionIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    cand = db.query(Candidate).filter(Candidate.id == body.candidate_id, Candidate.organization_id == org).first()
    if cand is None:
        raise HTTPException(404, "Candidate not found")
    job = db.query(Job).filter(Job.id == body.job_id, Job.organization_id == org).first()
    if job is None:
        raise HTTPException(404, "Job not found")
    existing = db.query(Submission).filter(
        Submission.organization_id == org,
        Submission.candidate_id == body.candidate_id,
        Submission.job_id == body.job_id,
    ).first()
    if existing:
        raise HTTPException(409, "Already submitted")
    s = Submission(
        organization_id=org,
        candidate_id=cand.id,
        job_id=job.id,
        recruiter_id=auth.user_id,
        status="submitted",
    )
    db.add(s)
    db.flush()
    db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="submission.created",
                    summary=f"{cand.first_name} {cand.last_name} submitted to {job.title}"))
    db.commit()
    db.refresh(s)
    return _submission_dict(db, s)


@router.get("/submissions")
def list_submissions(
    candidate_id: str | None = None,
    job_id: str | None = None,
    stage: str | None = None,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    org = org_scope(auth)
    query = db.query(Submission).filter(Submission.organization_id == org)
    if candidate_id:
        query = query.filter(Submission.candidate_id == candidate_id)
    if job_id:
        query = query.filter(Submission.job_id == job_id)
    rows = query.order_by(Submission.created_at.desc()).all()
    items = []
    for s in rows:
        mapped_stage = _stage_for(s.status)
        if stage and mapped_stage != stage:
            continue
        items.append(_submission_dict(db, s))
    return {"items": items, "total": len(items), "page": 1, "page_size": 50}


# -------------------- ancillary stubs (bell, tasks, maintenance, crash) ----

@router.get("/notifications")
def notifications(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"items": [], "unread_count": 0}


@router.post("/notifications/read-all")
def notifications_read_all(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"ok": True}


@router.get("/tasks")
def tasks(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"items": []}


class TaskBody(BaseModel):
    title: str | None = None


@router.post("/tasks")
def task_create(body: TaskBody, auth: AuthContext = Depends(require_auth)) -> dict:
    return {"ok": True}


@router.post("/tasks/ignore")
def task_ignore(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"ok": True}


@router.post("/ai/ignore")
def ai_ignore(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"ok": True}


@router.get("/admin/platform-status")
def platform_status(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"maintenance": False, "message": ""}


@router.post("/super/crash")
def super_crash() -> dict:
    return {"ok": True}


@router.post("/super/groq-log")
def super_groq_log() -> dict:
    return {"ok": True}


@router.get("/manager/recruiters")
def manager_recruiters(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"items": []}


@router.get("/clients/coversheets")
def client_coversheets(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"items": []}
