"""Frontend compatibility layer — serves the Next.js recruiter app's
`/api/v1/*` contract on top of the production models.

Additive by design: the canonical routers (/auth, /org, …) are untouched.
Every handler is org-scoped through the JWT exactly like /org routes.
"""
from __future__ import annotations

import math
import re
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from argon2 import PasswordHasher
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth
from app.models import (
    Activity,
    Candidate,
    CandidateContactLog,
    Client,
    FileRecord,
    FreelancerProfile,
    Job,
    Organization,
    Placement,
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
    # v139 — SECONDARY ADMIN badge: the owner's zip stores the secondary-admin
    # list on the org (feature_overrides.secondary_admin_emails); the stored
    # role stays recruiter. Resolved at login/me so the shell routes them to
    # the permission-gated admin row, same as the mock did.
    overrides = (org.feature_overrides or {}) if org is not None else {}
    is_secondary = user.email in (overrides.get("secondary_admin_emails") or [])
    return {
        "id": user.id, "email": user.email,
        "first_name": user.first_name, "last_name": user.last_name,
        "role": user.role, "organization_id": user.organization_id or "",
        "organization_name": org.name if org else "", "is_active": user.is_active,
        "is_secondary_admin": is_secondary,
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
    interactions = db.query(Activity).filter(Activity.organization_id == org).count()

    funnel = [c for c in candidates if c.status in ("new", "screening")]
    # Same classification as the stage lists (stage vocabulary, recruiter scope,
    # onboarding vs placement split) — the dashboard cards must agree with the
    # pages they open.
    lists = ListParams()
    submitted = submissions_submitted_list(lists, db, auth)
    onboarding = submissions_onboarding_list(lists, db, auth)
    placement = submissions_placement_list(lists, db, auth)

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
            "submitted_count": sum(submitted["counts"][k] for k in (
                "internally_submitted", "externally_submitted", "client_feedback",
                "interview", "offer", "rejected",
            )),
            "submitted_categories": submitted["counts"],
            "onboarding_count": onboarding["counts"]["all"],
            "onboarding_categories": onboarding["counts"],
            "placement_count": placement["counts"]["all"],
            "placement_categories": placement["counts"],
        },
        "task_groups": [],
        "ai_recommendations": [],
        "daily_logs": [],
        "ai_opportunities": [],
        "ignored_insights": [],
    }


# -------------------- jobs --------------------

def _claim_counts(db: Session, org: str) -> dict[str, int]:
    """Distinct freelancers ENGAGED per job id (v179: the claim step is gone —
    a slot is consumed by the freelancer's first market submission, so slots
    left = network_slots − distinct submitters). Derived, never stored."""
    rows = (
        db.query(Submission.job_id, func.count(func.distinct(Submission.recruiter_id)))
        .filter(
            Submission.organization_id == org,
            Submission.source == "freelancer",
            Submission.recruiter_id.isnot(None),
            Submission.status != "withdrawn",
        )
        .group_by(Submission.job_id)
        .all()
    )
    return {job_id: n for job_id, n in rows}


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
        "weekly_pay": j.weekly_pay or None,
        "bill_rate": None,
        "duration": None,
        "openings": 1,
        "required_experience_years": None,
        "status": j.status,
        "is_hot": False,
        "posted_at": _iso(j.posted_date),
        "submission_count": submission_counts.get(j.id, 0),
        "network_visible": bool(j.network_visible),
        "network_commission": j.network_commission or "",
        # freelancer market (v178) — slots + published gross-weekly range
        "network_slots": j.network_slots,
        "slots_taken": _claim_counts(db, j.organization_id).get(j.id, 0),
        "weekly_pay_min": j.weekly_pay_min or None,
        "weekly_pay_max": j.weekly_pay_max or None,
        # v179 — payout promise + point of contact (dialog prefill on update)
        "market_payout": j.market_payout or None,
        "market_poc_name": j.market_poc_name or None,
        "market_poc_phone": j.market_poc_phone or None,
        "market_poc_email": j.market_poc_email or None,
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
    weekly_pay: str | None = None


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
    if body.weekly_pay is not None:
        j.weekly_pay = body.weekly_pay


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


# ---- deal sheet (the expanded job card + Matching Jobs submit panel) ----

_TARGET_GM_DEFAULT = 20.0


def _job_bill_rate(j: Job) -> float:
    try:
        return float(j.pay_rate) if j.pay_rate else 80.0
    except ValueError:
        return 80.0


def _deal_math(br: float, hours: float, w2: float, ot_rate: float, ot_hours: float,
               lodging: float, meals: float, on_call: float = 0.0,
               call_back: float = 0.0, add_bonus: float = 0.0) -> dict:
    """Weekly deal math — mirrors the frontend mock's computeDealResult so the
    jobs list and the expanded deal sheet always show the same numbers."""
    weekly_bill = br * hours
    weekly_w2 = w2 * hours
    weekly_ot = ot_rate * ot_hours
    weekly_lodging = lodging * 7
    weekly_meals = meals * 7
    gross_pay = weekly_w2 + weekly_ot + weekly_lodging + weekly_meals + on_call + call_back + add_bonus
    gross_profit = weekly_bill - gross_pay
    gm = (gross_profit / weekly_bill * 100) if weekly_bill > 0 else 0.0
    take_home = round(weekly_w2 * 0.78 + weekly_lodging + weekly_meals)
    return {
        "weekly_bill": round(weekly_bill),
        "weekly_w2": round(weekly_w2),
        "weekly_ot": round(weekly_ot),
        "weekly_lodging": round(weekly_lodging),
        "weekly_meals": round(weekly_meals),
        "weekly_travel": round(weekly_lodging + weekly_meals),
        "weekly_on_call": round(on_call),
        "weekly_call_back": round(call_back),
        "additional_bonus": round(add_bonus),
        "weekly_gross_pay": round(gross_pay),
        "gross_profit": round(gross_profit),
        "actual_gm": round(gm, 1),
        "target_gm": _TARGET_GM_DEFAULT,
        "achieved": gm >= _TARGET_GM_DEFAULT,
        "errors": [],
        "warnings": [],
        "take_home": take_home,
    }


@router.get("/jobs/{job_id}/deal-sheet")
def job_deal_sheet(job_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    j = _get_org_job(db, org, job_id)
    t = _job_deal_terms(db, j)
    client, hours, br = t["client"], t["hours"], t["br"]
    lodging_max, meals_max = t["lodging"], t["meals"]
    rec_w2, ot_rate = t["w2"], t["ot_rate"]
    recommended = _deal_math(br, hours, rec_w2, ot_rate, 0, lodging_max, meals_max)
    location = ", ".join(p for p in (j.city, j.state) if p)
    return {
        "job_id": j.id,
        "title": j.title,
        "client": client.name if client else None,
        "location": location or None,
        "state": j.state or "CA",
        "profession": j.discipline or None,
        "specialty": j.discipline or None,
        "employment_type": "travel",
        "shift": None,
        "shift_time": None,
        "guaranteed_hours": hours,
        "bill_rate": br,
        "weekly_pay": recommended["weekly_gross_pay"],
        "min_wage": 8,
        "minimum_w2": 0,
        "orientation_hours_default": 0,
        "initial_orientation_hours": 0,
        "orientation_pay_mode": "w2",
        "orientation_pay_rate": None,
        "overtime_rule": "weekly_40",
        "gsa_lodging_max": lodging_max,
        "gsa_meals_max": meals_max,
        "gsa_area": "GSA Standard CONUS",
        "ot_multiplier": 1.5,
        "target_gm": _TARGET_GM_DEFAULT,
        "recommended_w2": rec_w2,
        "recommended_result": recommended,
        "initial_w2": rec_w2,
        "initial_ot_hours": 0,
        "initial_ot_rate": ot_rate,
        "initial_lodging": lodging_max,
        "initial_meals": meals_max,
    }


class DealCalcIn(BaseModel):
    w2_hourly: float | None = None
    ot_rate: float | None = None
    ot_hours: float | None = None
    lodging_day: float | None = None
    meals_day: float | None = None
    on_call: float | None = None
    call_back: float | None = None
    additional_bonus: float | None = None
    bonus_note: str | None = None


@router.post("/jobs/{job_id}/deal-sheet/calculate")
def job_deal_sheet_calculate(job_id: str, body: DealCalcIn, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    j = _get_org_job(db, org, job_id)
    return _deal_math(
        _job_bill_rate(j), 36.0,
        body.w2_hourly or 0, body.ot_rate or 0, body.ot_hours or 0,
        body.lodging_day or 0, body.meals_day or 0,
        body.on_call or 0, body.call_back or 0, body.additional_bonus or 0,
    )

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
    """Backend status → the frontend's pipeline stage.

    Compat-written rows store the frontend stage code itself (NEW / REVIEW /
    APPROVED / FEEDBACK / INTERVIEW / OFFER / PLACED / REJECTED); rows written
    by the canonical /org router or the seed carry the legacy lowercase
    vocabulary and are mapped here."""
    if status in _FRONT_STAGES:
        return status
    return _LEGACY_STAGE.get(status, "NEW")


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
    items = [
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
    # Chronological tail: every submission of this candidate and the notes on
    # its timeline (the profile renders the `submission_note` type itself).
    subs = (
        db.query(Submission)
        .filter(Submission.organization_id == org, Submission.candidate_id == c.id)
        .order_by(Submission.created_at.asc())
        .all()
    )
    pending: list[tuple[float, dict]] = []
    for s in subs:
        job = db.get(Job, s.job_id)
        client = db.get(Client, job.client_id) if job and job.client_id else None
        internal_id = None
        if job and job.source_job_id and job.source_job_id.isdigit():
            internal_id = int(job.source_job_id)
        if s.status != "withdrawn":
            pending.append((_ts(s.created_at), {
                "id": f"ca-{c.id}-sub-{s.id}",
                "type": "candidate_submitted",
                "title": "Candidate submitted",
                "description": f"{job.title if job else '—'} — {client.name if client else '—'}",
                "user_name": _recruiter_name(db, s.recruiter_id),
                "user_role": None,
                "created_at": _iso(s.created_at),
                "submission_id": s.id,
                "internal_job_id": internal_id,
                "latest_stage": _stage_for(s.status),
            }))
        for n in _notes_of(s):
            pending.append((_ts(n.get("created_at")) or _ts(s.created_at), {
                "id": n.get("id"),
                "type": "submission_note",
                "title": "Submission activity",
                "description": n.get("note"),
                "user_name": n.get("user_name"),
                "user_role": n.get("user_role"),
                "created_at": n.get("created_at"),
                "submission_id": s.id,
                "internal_job_id": internal_id,
                "latest_stage": _stage_for(s.status),
                "note_type": n.get("note_type"),
                "important": bool(n.get("important")),
            }))
    pending.sort(key=lambda pair: pair[0])
    items.extend(entry for _, entry in pending)
    return {"items": items}


@router.patch("/candidates/{candidate_id}/activities/{activity_id}/important")
def candidate_activity_important(candidate_id: str, activity_id: str, body: ImportantIn,
                                db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """Star / unstar a timeline note (the profile header lists the starred ones)."""
    org = org_scope(auth)
    _get_org_candidate(db, org, candidate_id)
    subs = db.query(Submission).filter(Submission.organization_id == org, Submission.candidate_id == candidate_id).all()
    for s in subs:
        notes = _notes_of(s)
        hit = next((n for n in notes if n.get("id") == activity_id), None)
        if hit is None:
            continue
        hit["important"] = bool(body.important)
        m = _meta_of(s)
        m["activity_notes"] = notes
        s.meta = m
        db.commit()
        return {"id": activity_id, "important": bool(body.important)}
    raise HTTPException(404, "Activity not found")


@router.get("/candidates/{candidate_id}/important-activities")
def candidate_important_activities(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    _get_org_candidate(db, org, candidate_id)
    items = []
    subs = db.query(Submission).filter(Submission.organization_id == org, Submission.candidate_id == candidate_id).all()
    for s in subs:
        for n in _notes_of(s):
            if n.get("important"):
                items.append({
                    "id": n.get("id"), "type": "submission_note", "title": "Submission activity",
                    "description": n.get("note"), "user_name": n.get("user_name"),
                    "user_role": n.get("user_role"), "created_at": n.get("created_at"),
                    "submission_id": s.id, "important": True, "note_type": n.get("note_type"),
                })
    return {"items": items}


class ImportantIn(BaseModel):
    important: bool = True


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

# ---- submission workflow state ----
# The stage lives in Submission.status using the frontend's pipeline vocabulary
# (NEW → REVIEW → APPROVED → FEEDBACK → INTERVIEW → OFFER → PLACED / REJECTED).
# Everything the workflow needs beyond that column — timeline notes, the
# deal-sheet snapshot + its audit trail, onboarding / placement / extension
# flags — lives in Submission.meta (JSON, nullable: older rows read lazily).

_FRONT_STAGES = ("NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED", "REJECTED")
_LEGACY_STAGE = {
    "submitted": "NEW",
    "screening": "REVIEW",
    "interviewing": "INTERVIEW",
    "offer": "OFFER",
    "placed": "PLACED",
    "rejected": "REJECTED",
}
_STAGE_LABELS = {
    "NEW": "Internally Submitted",
    "REVIEW": "Internally Submitted",
    "APPROVED": "Externally Submitted",
    "FEEDBACK": "Client Feedback",
    "INTERVIEW": "Interview",
    "OFFER": "Offer",
    "PLACED": "Placed",
    "REJECTED": "Rejected",
}
# Who sees the WHOLE org's submissions on the stage lists; a recruiter sees
# only rows they own (candidate owner or submitting recruiter).
_MANAGEMENT_ROLES = {"admin", "manager", "owner"}
_CLIENT_TRACK = ("REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER")
_OFFER_MOVE = re.compile(r"→\s*Offer\s*$")
_ONBOARDING_STAGES = ("started_onboarding", "bg_drug", "license_verification", "not_responding", "start_delayed", "ready_to_start")
_PLACEMENT_STAGES = ("first_day", "extension", "terminated", "end_soon", "completed", "rebook")
_DEFAULT_PACKET_SECTIONS = [
    "Cover sheet", "Highlight", "Resume", "Skill checklist", "References",
    "License", "Certificate", "Covid card", "Driving license",
]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_dt(value) -> datetime | None:
    """datetime | ISO-ish string → aware datetime (naive values read as UTC)."""
    if not value:
        return None
    try:
        dt = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _ts(value) -> float:
    dt = _parse_dt(value)
    return dt.timestamp() if dt else 0.0


def _days_since(value) -> float | None:
    dt = _parse_dt(value)
    return (_now() - dt).total_seconds() / 86400 if dt else None


def _csv(v: str | None) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


def _jn(n: float) -> str:
    """Number the way JS prints it (5, not 5.0)."""
    return str(int(n)) if float(n).is_integer() else str(n)


def _client_ref_id(name: str | None) -> str | None:
    """Deterministic 7-digit VMS id under the client name (mirrors the mock)."""
    if not (name or "").strip():
        return None
    h = 0
    for ch in name.strip():
        h = (h * 31 + ord(ch)) % 9000000
    return str(1000000 + h)


def _job_deal_terms(db: Session, j: Job) -> dict:
    """The numbers a job's deal sheet opens with — ONE source for the expanded
    job card and for the snapshot frozen on a submission."""
    client = db.get(Client, j.client_id) if j.client_id else None
    hours, br = 36.0, _job_bill_rate(j)
    lodging_max, meals_max = 110.0, 76.0
    weekly_bill = br * hours
    stipend_weekly = (lodging_max + meals_max) * 7
    rec_w2 = max(8.0, round(((weekly_bill * (1 - _TARGET_GM_DEFAULT / 100) - stipend_weekly) / max(hours, 1)) * 100) / 100)
    ot_rate = round(rec_w2 * 1.5 * 100) / 100
    return {"client": client, "hours": hours, "br": br, "lodging": lodging_max,
            "meals": meals_max, "w2": rec_w2, "ot_rate": ot_rate}


def _deal_snapshot(db: Session, job: Job | None) -> dict | None:
    """DealSheetSnapshot shape (see mock-db.ts) built from the job's defaults."""
    if job is None:
        return None
    t = _job_deal_terms(db, job)
    r = _deal_math(t["br"], t["hours"], t["w2"], t["ot_rate"], 0, t["lodging"], t["meals"])
    return {
        "bill_rate": t["br"],
        "guaranteed_hours": t["hours"],
        "w2_hourly": t["w2"],
        "ot_rate": t["ot_rate"],
        "ot_hours": 0,
        "lodging_day": t["lodging"],
        "meals_day": t["meals"],
        "on_call_rate": 0,
        "additional_bonus": 0,
        "bonus_note": None,
        "orientation_hours": 0,
        "orientation_pay_rate": None,
        "orientation_pay_mode": "w2",
        "weekly_w2": r["weekly_w2"],
        "weekly_travel": r["weekly_travel"],
        "weekly_gross_pay": r["weekly_gross_pay"],
        "gross_profit": r["gross_profit"],
        "actual_gm": r["actual_gm"],
        "target_gm": r["target_gm"],
        "take_home": r["take_home"],
    }


def _get_org_submission(db: Session, org: str, submission_id: str) -> Submission:
    s = db.query(Submission).filter(
        Submission.id == submission_id, Submission.organization_id == org,
    ).first()
    if s is None:
        raise HTTPException(404, "Submission not found")
    return s


def _meta_of(s: Submission) -> dict:
    return dict(s.meta or {})


def _notes_of(s: Submission) -> list[dict]:
    return list(_meta_of(s).get("activity_notes") or [])


def _actor(db: Session, auth: AuthContext) -> tuple[str, str]:
    name = _recruiter_name(db, auth.user_id) or auth.email
    role = auth.role if auth.role in ("recruiter", "manager", "admin", "freelancer") else "admin"
    return name, role


def _log(db: Session, auth: AuthContext, s: Submission, note: str, note_type: str | None = None,
         kind: str = "submission.note", important: bool | None = None) -> None:
    """Append a timeline note to the submission (meta JSON — note text can exceed
    Activity.summary's 400 chars) + an org Activity row for the audit trail."""
    name, role = _actor(db, auth)
    entry = {"id": uuid4().hex, "note": note, "user_name": name, "user_role": role,
             "created_at": _now().isoformat()}
    if note_type:
        entry["note_type"] = note_type
    if important is not None:
        entry["important"] = bool(important)
    m = _meta_of(s)
    m["activity_notes"] = [*(m.get("activity_notes") or []), entry]
    s.meta = m
    activity_meta = {"submission_id": s.id, "candidate_id": s.candidate_id, "job_id": s.job_id}
    if note_type:
        activity_meta["note_type"] = note_type
    db.add(Activity(organization_id=s.organization_id, actor_id=auth.user_id, kind=kind,
                    summary=note[:400], meta=activity_meta))


def _sync_candidate_status(db: Session, cand: Candidate | None) -> None:
    """placed ⇄ not placed follows the submissions; other statuses are untouched."""
    if cand is None:
        return
    subs = db.query(Submission).filter(
        Submission.organization_id == cand.organization_id, Submission.candidate_id == cand.id,
    ).all()
    placed = any(s.status != "withdrawn" and _stage_for(s.status) == "PLACED" for s in subs)
    if placed:
        cand.status = "placed"
    elif cand.status == "placed":
        cand.status = "submitted"


def _close_other_submissions(db: Session, auth: AuthContext, s: Submission) -> None:
    """The candidate is off the market — their other active rows auto-close."""
    others = db.query(Submission).filter(
        Submission.organization_id == s.organization_id,
        Submission.candidate_id == s.candidate_id,
        Submission.id != s.id,
    ).all()
    for o in others:
        if o.status == "withdrawn" or _stage_for(o.status) == "PLACED":
            continue
        m = _meta_of(o)
        m["withdrawn_from_stage"] = _stage_for(o.status)
        o.meta = m
        o.status = "withdrawn"
        _log(db, auth, o, "Candidate accepted another offer — Account Manager will update the client.",
             kind="submission.withdrawn")


def _submission_dict(db: Session, s: Submission) -> dict:
    cand = db.get(Candidate, s.candidate_id)
    job = db.get(Job, s.job_id)
    client = db.get(Client, job.client_id) if job and job.client_id else None
    try:
        internal_id: int | None = int(job.source_job_id) if job and job.source_job_id else None
    except ValueError:
        internal_id = None
    m = _meta_of(s)
    notes = list(m.get("activity_notes") or [])
    stage = _stage_for(s.status)
    if s.status == "withdrawn":
        stage = m.get("withdrawn_from_stage") or stage
    extension_status = m.get("extension_status") or "none"
    return {
        "id": s.id,
        "candidate_id": s.candidate_id,
        "job_id": s.job_id,
        "internal_job_id": internal_id,
        "stage": stage,
        "status": "withdrawn" if s.status == "withdrawn" else "active",
        "source": s.source or "agency",
        "split_pct": float(s.split_pct) if s.split_pct is not None else None,
        "notes": s.notes or None,
        "activity_notes": notes,
        # snapshot frozen at submit time; rows older than the column read the
        # job's current defaults instead
        "deal_sheet": m.get("deal_sheet") or _deal_snapshot(db, job),
        "deal_sheet_saved_by": m.get("deal_sheet_saved_by"),
        "deal_sheet_saved_at": m.get("deal_sheet_saved_at"),
        "deal_sheet_changes": list(m.get("deal_sheet_changes") or []),
        "last_activity_at": notes[-1]["created_at"] if notes else _iso(s.updated_at),
        "created_at": _iso(s.created_at),
        "updated_at": _iso(s.updated_at),
        "candidate_name": f"{cand.first_name} {cand.last_name}" if cand else None,
        "candidate_specialty": (cand.specialty or None) if cand else None,
        "candidate_location": ", ".join(p for p in ((cand.city if cand else ""), (cand.state if cand else "")) if p) or None,
        "job_title": job.title if job else None,
        "client": client.name if client else None,
        "facility": client.name if client else None,
        "profession": (job.discipline or None) if job else None,
        "specialty": None,
        "job_location": ", ".join(p for p in ((job.city if job else ""), (job.state if job else "")) if p) or None,
        "start_date": m.get("start_date"),
        "end_date": m.get("end_date"),
        "onboarding_stage": m.get("onboarding_stage"),
        "compliance_pct": m.get("compliance_pct", 0),
        "fdi_status": m.get("fdi_status", "not_received"),
        "placement_stage": m.get("placement_stage"),
        "placement_ended_at": m.get("placement_ended_at"),
        "extension_status": extension_status,
        "extension_requested": extension_status != "none",
        "change_requested": bool(m.get("change_requested")),
        "packet_file_name": m.get("packet_file_name"),
        # a recruiter-updated packet is a browser object URL — it dies with the
        # tab, so the server never hands one out
        "packet_url": None,
    }


def _category(stage: str) -> str:
    return {
        "NEW": "internally_submitted",
        "REVIEW": "internally_submitted",
        "APPROVED": "externally_submitted",
        "FEEDBACK": "client_feedback",
        "INTERVIEW": "interview",
        "OFFER": "offer",
        "REJECTED": "rejected",
    }.get(stage, "internally_submitted")


def _client_responded(stage: str, notes: list[dict]) -> bool:
    """Newest note mentions the client and is ≤ 2 days old (inferred — no API)."""
    last = notes[-1] if notes else None
    if not last or stage not in _CLIENT_TRACK:
        return False
    age = _days_since(last.get("created_at"))
    return age is not None and age <= 2 and "client" in (last.get("note") or "").lower()


def _submission_row(db: Session, s: Submission) -> dict:
    """SubmissionListItem shape — the stage-list row with its joined fields."""
    d = _submission_dict(db, s)
    cand = db.get(Candidate, s.candidate_id)
    pdata = dict(cand.profile_data or {}) if cand else {}
    notes = d["activity_notes"]
    age = _days_since(s.created_at)
    responded = _client_responded(d["stage"], notes)
    offer_moves = [n["created_at"] for n in notes if _OFFER_MOVE.search(str(n.get("note") or ""))]
    d.update({
        "category": _category(d["stage"]),
        "status": "client_responded" if responded else ("new" if age is not None and age < 1 else "follow_up"),
        "client_responded": responded,
        "age_days": int(age or 0),
        "profession": (cand.discipline or None) if cand else d["profession"],
        "email": (cand.email or None) if cand else None,
        "phone": (cand.phone or None) if cand else None,
        "state": (cand.state or None) if cand else None,
        # the SUBMISSION's own source is the bench marker (agency|freelancer);
        # the candidate's profile_data source is only a fallback for rows
        # written before the submissions.source column existed — overwriting
        # it unconditionally hid the seeded bench rows from the manager console
        "source": (s.source or "") or pdata.get("source"),
        # v178 — the submitting freelancer's user id (the market profile card
        # in the manager console fetches their live stats with it)
        "recruiter_id": s.recruiter_id,
        "availability": pdata.get("availability"),
        "assigned_recruiter_id": cand.recruiter_id if cand else None,
        "assigned_recruiter_name": _recruiter_name(db, cand.recruiter_id) if cand and cand.recruiter_id else None,
        "in_funnel": bool(cand) and cand.status not in ("placed", "archived"),
        "client_id": _client_ref_id(d["client"]),
        "job_zipcode": None,
        "offer_entered_at": offer_moves[-1] if offer_moves else (d["last_activity_at"] or d["created_at"]),
    })
    return d


class ListParams:
    """Query params shared by the stage-list pages (Submitted / Onboarding /
    Placement) — the set submitted-list.tsx and its siblings send."""

    def __init__(
        self,
        category: str | None = None,
        q: str | None = None,
        profession: str | None = None,
        specialty: str | None = None,
        state: str | None = None,
        client: str | None = None,
        source: str | None = None,
        availability: str | None = None,
        sort_by: str | None = None,
        sort_order: str | None = None,
        page: int = 1,
        page_size: int = 20,
        team: str | None = None,
        recruiter_id: str | None = None,
        day: str | None = None,
        offer_age: str | None = None,
    ) -> None:
        self.category = category
        self.q = q
        self.profession = profession
        self.specialty = specialty
        self.state = state
        self.client = client
        self.source = source
        self.availability = availability
        self.sort_by = sort_by
        self.sort_order = sort_order
        self.page = page
        self.page_size = page_size
        # `team` is accepted but NOT trusted: scope comes from the JWT role
        self.team = team
        self.recruiter_id = recruiter_id
        self.day = day
        self.offer_age = offer_age


def _submission_pool(db: Session, auth: AuthContext, p: ListParams) -> list[Submission]:
    org = org_scope(auth)
    query = (
        db.query(Submission)
        .join(Candidate, Candidate.id == Submission.candidate_id)
        .filter(Submission.organization_id == org)
    )
    if auth.role in _MANAGEMENT_ROLES:
        if p.recruiter_id:
            query = query.filter(
                or_(Candidate.recruiter_id == p.recruiter_id, Submission.recruiter_id == p.recruiter_id)
            )
    else:
        query = query.filter(
            or_(Candidate.recruiter_id == auth.user_id, Submission.recruiter_id == auth.user_id)
        )
    return query.order_by(Submission.created_at.desc()).all()


def _apply_filters(items: list[dict], p: ListParams) -> list[dict]:
    clients = [c.lower() for c in _csv(p.client)]
    if clients:
        items = [x for x in items if any(c in (x.get("client") or "").lower() for c in clients)]
    if p.q:
        q = p.q.lower()
        items = [
            x for x in items
            if q in (x.get("candidate_name") or "").lower()
            or q in (x.get("job_title") or "").lower()
            or q in (x.get("client") or "").lower()
            or q in (x.get("candidate_specialty") or "").lower()
        ]
    professions = _csv(p.profession)
    if professions:
        items = [x for x in items if (x.get("profession") or "") in professions]
    specialties = [v.lower() for v in _csv(p.specialty)]
    if specialties:
        items = [x for x in items if any(v in (x.get("candidate_specialty") or "").lower() for v in specialties)]
    states = [v.upper() for v in _csv(p.state)]
    if states:
        items = [x for x in items if (x.get("state") or "").upper() in states]
    sources = [v.lower() for v in _csv(p.source)]
    if sources:
        items = [x for x in items if (x.get("source") or "").lower() in sources]
    availabilities = [v.lower() for v in _csv(p.availability)]
    if availabilities:
        items = [x for x in items if (x.get("availability") or "").lower() in availabilities]
    return items


def _sort_key(field: str):
    keys = {
        "name": lambda x: (x.get("candidate_name") or "").lower(),
        "submitted": lambda x: _ts(x.get("created_at")),
        "last_activity": lambda x: _ts(x.get("last_activity_at") or x.get("created_at")),
        "gm": lambda x: x.get("gm_hr") or 0,
        "start": lambda x: _ts(x.get("start_date")),
        "end": lambda x: _ts(x.get("end_date")) or _ts("9999-12-31"),
        "due": lambda x: _ts(x.get("due_date")),
        "compliance": lambda x: x.get("compliance_pct") or 0,
    }
    return keys.get(field)


def _sort_page(items: list[dict], p: ListParams, default: str) -> list[dict]:
    """desc (the pages' default) = newest / largest first."""
    key = _sort_key(p.sort_by) if p.sort_by else None
    field = p.sort_by if key else default
    return sorted(items, key=_sort_key(field), reverse=p.sort_order != "asc")


def _page(items: list[dict], p: ListParams) -> dict:
    page_size = max(1, min(int(p.page_size or 20), 100))
    page = max(1, int(p.page or 1))
    start = (page - 1) * page_size
    return {"items": items[start:start + page_size], "total": len(items), "page": page, "page_size": page_size}


def _filter_options(db: Session, org: str, rows: list[dict]) -> dict:
    def uniq(values) -> list[str]:
        return sorted({v for v in values if v})

    clients = sorted({name for (name,) in db.query(Client.name).filter(Client.organization_id == org)})
    return {
        "professions": uniq(x.get("profession") for x in rows),
        "specialties": uniq(x.get("candidate_specialty") for x in rows),
        "states": uniq(x.get("state") for x in rows),
        "clients": clients,
    }


def _count_by(rows: list[dict], field: str, categories) -> dict:
    counts = {"all": len(rows)}
    for cat in categories:
        counts[cat] = sum(1 for x in rows if x.get(field) == cat)
    return counts


def _day_target(day: str) -> str:
    offset = timedelta(days=1) if day == "yesterday" else timedelta()
    return (_now() - offset).date().isoformat()


def _utc_day(value) -> str | None:
    dt = _parse_dt(value)
    return dt.astimezone(timezone.utc).date().isoformat() if dt else None


@router.get("/submissions/submitted-list")
def submissions_submitted_list(p: ListParams = Depends(), db: Session = Depends(get_db),
                               auth: AuthContext = Depends(require_auth)) -> dict:
    """The Submitted page — active, not-yet-placed submissions, staged + counted."""
    org = org_scope(auth)
    rows = [
        _submission_row(db, s)
        for s in _submission_pool(db, auth, p)
        if s.status != "withdrawn" and _stage_for(s.status) != "PLACED"
    ]
    if p.day in ("today", "yesterday"):
        target = _day_target(p.day)
        rows = [
            x for x in rows
            if _utc_day(x["offer_entered_at"] if x["category"] == "offer" else x["created_at"]) == target
        ]
    counts = _count_by(rows, "category", (
        "internally_submitted", "externally_submitted", "client_feedback", "interview", "offer", "rejected",
    ))
    counts["all"] -= counts["rejected"]
    options = _filter_options(db, org, rows)

    items = rows
    if p.category and p.category != "all":
        items = [x for x in items if x["category"] == p.category]
    else:
        # "all" excludes rejected — it only shows under its own chip
        items = [x for x in items if x["category"] != "rejected"]
    if p.offer_age in ("fresh", "stale"):
        def fresh(x: dict) -> bool:
            at = _parse_dt(x["offer_entered_at"])
            return bool(at) and (_now() - at).total_seconds() / 3600 < 24
        items = [x for x in items if fresh(x) == (p.offer_age == "fresh")]
    items = _sort_page(_apply_filters(items, p), p, "submitted")
    return {**_page(items, p), "counts": counts, "filter_options": options}


@router.get("/submissions/onboarding-list")
def submissions_onboarding_list(p: ListParams = Depends(), db: Session = Depends(get_db),
                                auth: AuthContext = Depends(require_auth)) -> dict:
    """The Onboarding page — PLACED with the start date still ahead."""
    org = org_scope(auth)
    rows = []
    for s in _submission_pool(db, auth, p):
        start = _parse_dt(_meta_of(s).get("start_date"))
        if s.status == "withdrawn" or _stage_for(s.status) != "PLACED" or start is None or start <= _now():
            continue
        x = _submission_row(db, s)
        m = _meta_of(s)
        x.update({
            "onboarding_category": m.get("onboarding_stage") or "started_onboarding",
            "days_to_start": math.ceil((start - _now()).total_seconds() / 86400),
            "compliance_pct": m.get("compliance_pct", 0),
            # compliance docs are due 3 days before the start date
            "due_date": (start - timedelta(days=3)).date().isoformat(),
            "fdi_status": m.get("fdi_status") or "not_received",
        })
        rows.append(x)
    if p.day in ("today", "yesterday"):
        target = _day_target(p.day)
        rows = [x for x in rows if _utc_day(x["last_activity_at"] or x["created_at"]) == target]
    counts = _count_by(rows, "onboarding_category", _ONBOARDING_STAGES)
    options = _filter_options(db, org, rows)
    items = rows
    if p.category and p.category != "all":
        items = [x for x in items if x["onboarding_category"] == p.category]
    items = _sort_page(_apply_filters(items, p), p, "start")
    return {**_page(items, p), "counts": counts, "filter_options": options}


@router.get("/submissions/placement-list")
def submissions_placement_list(p: ListParams = Depends(), db: Session = Depends(get_db),
                               auth: AuthContext = Depends(require_auth)) -> dict:
    """The Placement page — PLACED and already on assignment."""
    org = org_scope(auth)
    rows = []
    now = _now()
    for s in _submission_pool(db, auth, p):
        m = _meta_of(s)
        start = _parse_dt(m.get("start_date"))
        if s.status == "withdrawn" or _stage_for(s.status) != "PLACED" or (start and start > now):
            continue
        x = _submission_row(db, s)
        end = _parse_dt(m.get("end_date"))
        days_to_end = math.ceil((end - now).total_seconds() / 86400) if end else None
        days_since_start = math.ceil((now - start).total_seconds() / 86400) if start else None
        # explicit stage when set, otherwise derived from the dates
        fallback = (
            "completed" if days_to_end is not None and days_to_end < 0
            else "end_soon" if days_to_end is not None and days_to_end <= 14
            else "first_day" if days_since_start is not None and days_since_start <= 7
            else "rebook"
        )
        ds = x["deal_sheet"] or {}
        hours = float(ds.get("guaranteed_hours") or 0)
        gm_hr = round(float(ds.get("gross_profit") or 0) / hours, 2) if hours > 0 else None
        since = _parse_dt(m.get("placement_ended_at") or m.get("end_date"))
        x.update({
            "placement_category": m.get("placement_stage") or fallback,
            "days_to_end": days_to_end,
            "days_since_start": days_since_start,
            "gm_hr": gm_hr,
            "funnel_inactive_days_left": 30 - _days_since(since) if since else None,
        })
        rows.append(x)
    if p.day in ("today", "yesterday"):
        target = _day_target(p.day)
        rows = [x for x in rows if _utc_day(x["start_date"]) == target]
    counts = _count_by(rows, "placement_category", _PLACEMENT_STAGES)
    options = _filter_options(db, org, rows)
    items = rows
    if p.category and p.category != "all":
        items = [x for x in items if x["placement_category"] == p.category]
    items = _sort_page(_apply_filters(items, p), p, "gm")
    with_gm = [x for x in items if x["gm_hr"] is not None]
    total_gm_hr = round(sum(x["gm_hr"] for x in with_gm), 2) if with_gm else None
    total_weekly_gm = (
        round(sum(x["gm_hr"] * float((x["deal_sheet"] or {}).get("guaranteed_hours") or 0) for x in with_gm))
        if with_gm else None
    )
    return {**_page(items, p), "counts": counts, "filter_options": options,
            "total_gm_hr": total_gm_hr, "total_weekly_gm": total_weekly_gm}


@router.get("/submissions/pipeline")
def submissions_pipeline(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    stages = ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER", "PLACED"]
    rows = [
        _submission_dict(db, s)
        for s in _submission_pool(db, auth, ListParams())
        if s.status != "withdrawn"
    ]
    return {"columns": [{"stage": stage, "items": [r for r in rows if r["stage"] == stage]} for stage in stages]}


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
    name, _ = _actor(db, auth)
    s = Submission(
        organization_id=org,
        candidate_id=cand.id,
        job_id=job.id,
        recruiter_id=auth.user_id,
        status="NEW",
        # the deal sheet is FROZEN as it stands at submit time (audit trail starts empty)
        meta={
            "deal_sheet": _deal_snapshot(db, job),
            "deal_sheet_saved_by": name,
            "deal_sheet_saved_at": _now().isoformat(),
            "deal_sheet_changes": [],
        },
    )
    db.add(s)
    db.flush()
    _log(db, auth, s, "Submitted candidate to job — profile shared for submittal review.", kind="submission.created")
    _sync_candidate_status(db, cand)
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


# ---- submission actions (the row menu + expanded panel in submitted-list.tsx) ----


def _finish(db: Session, s: Submission) -> dict:
    _sync_candidate_status(db, db.get(Candidate, s.candidate_id))
    db.commit()
    db.refresh(s)
    return _submission_dict(db, s)


@router.get("/submissions/{submission_id}")
def get_submission(submission_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    return _submission_dict(db, _get_org_submission(db, org_scope(auth), submission_id))


class StageIn(BaseModel):
    stage: str


@router.patch("/submissions/{submission_id}/stage")
def submission_update_stage(submission_id: str, body: StageIn, db: Session = Depends(get_db),
                            auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    stage = (body.stage or "").strip().upper()
    if stage not in _FRONT_STAGES:
        raise HTTPException(400, "Unknown stage")
    if s.status == "withdrawn":
        raise HTTPException(400, "Submission withdrawn")
    old = _stage_for(s.status)
    if stage != old:
        s.status = stage
        _log(db, auth, s, f"Stage moved: {_STAGE_LABELS[old]} → {_STAGE_LABELS[stage]}", kind="submission.moved")
        # the source freelancer's bell follows THEIR submissions' stage moves
        if (s.source or "") == "freelancer":
            cand = db.get(Candidate, s.candidate_id)
            job = db.get(Job, s.job_id)
            cname = f"{cand.first_name} {cand.last_name}" if cand else "Your candidate"
            db.add(Activity(
                organization_id=s.organization_id, actor_id=auth.user_id, kind="bench.stage_moved",
                summary=f"{cname} moved to {stage} on {job.title if job else 'the shared job'}.",
                meta={
                    "notify_user_id": s.recruiter_id,
                    "title": f"{cname} → {stage}",
                    "description": f"{job.title if job else 'Your submission'} — stage is now {_STAGE_LABELS[stage]}.",
                    "job_id": s.job_id, "submission_id": s.id,
                },
            ))
        if stage == "PLACED":
            _close_other_submissions(db, auth, s)
        return _finish(db, s)
    return _submission_dict(db, s)


class NoteIn(BaseModel):
    note: str | None = None
    note_type: str | None = None
    important: bool | None = None


@router.post("/submissions/{submission_id}/notes")
def submission_add_note(submission_id: str, body: NoteIn, db: Session = Depends(get_db),
                        auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    if not (body.note or "").strip():
        raise HTTPException(400, "Note is required")
    _log(db, auth, s, body.note.strip(), note_type=body.note_type, important=body.important)
    if body.note_type == "change_request":
        m = _meta_of(s)
        m["change_requested"] = True
        s.meta = m
    return _finish(db, s)


@router.post("/submissions/{submission_id}/followup")
def submission_followup(submission_id: str, db: Session = Depends(get_db),
                        auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    _log(db, auth, s, "Any update from the client?")
    return _finish(db, s)


class NoteBody(BaseModel):
    note: str | None = None


@router.post("/submissions/{submission_id}/withdraw")
def submission_withdraw(submission_id: str, body: NoteBody, db: Session = Depends(get_db),
                        auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    stage = _stage_for(s.status)
    start = _parse_dt(_meta_of(s).get("start_date"))
    onboarding = stage == "PLACED" and start is not None and start > _now()
    if s.status == "withdrawn":
        raise HTTPException(400, "Submission already withdrawn")
    # only started placements are protected — onboarding can back out
    if stage == "PLACED" and not onboarding:
        raise HTTPException(400, "Cannot withdraw — candidate already started (placement)")
    note = (body.note or "").strip()
    if not note:
        raise HTTPException(400, "Withdrawal note is required — tell us why you are pulling this back")
    m = _meta_of(s)
    m["withdrawn_from_stage"] = stage
    s.meta = m
    s.status = "withdrawn"
    _log(db, auth, s, f"Withdrawal reason: {note}", kind="submission.withdrawn")
    _log(db, auth, s, "Submission withdrawn — pulled back from the client.", kind="submission.withdrawn")
    return _finish(db, s)


@router.post("/submissions/{submission_id}/accept-offer")
def submission_accept_offer(submission_id: str, db: Session = Depends(get_db),
                            auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    if _stage_for(s.status) != "OFFER" or s.status == "withdrawn":
        raise HTTPException(400, "Only an OFFER-stage submission can be accepted")
    start = _now() + timedelta(days=14)
    m = _meta_of(s)
    m["start_date"] = start.date().isoformat()
    m["onboarding_stage"] = "started_onboarding"
    m.setdefault("placement_stage", "first_day")
    s.meta = m
    s.status = "PLACED"
    _log(db, auth, s, f"Offer accepted — candidate moves to Onboarding (start {start:%b %d, %Y})",
         note_type="offer_accepted", kind="submission.placed")
    _close_other_submissions(db, auth, s)
    return _finish(db, s)


@router.post("/submissions/{submission_id}/request-extension")
def submission_request_extension(submission_id: str, body: NoteBody, db: Session = Depends(get_db),
                                 auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    m = _meta_of(s)
    if s.status == "withdrawn" or _stage_for(s.status) != "PLACED":
        raise HTTPException(400, "Only placements can request an extension")
    current = m.get("extension_status") or "none"
    if current == "requested":
        raise HTTPException(409, "Extension already requested — waiting for the client to approve")
    if current == "approved":
        raise HTTPException(409, "Extension already approved by the client")
    note = (body.note or "").strip()
    if not note:
        raise HTTPException(400, "Note required.")
    m["extension_status"] = "requested"
    # the request IS the Extension stage
    m["placement_stage"] = "extension"
    s.meta = m
    _log(db, auth, s, f"Extension requested — {note}", kind="submission.extension_requested")
    return _finish(db, s)


@router.post("/submissions/{submission_id}/ghost")
def submission_ghost(submission_id: str, db: Session = Depends(get_db),
                     auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    if s.status == "withdrawn" or _stage_for(s.status) != "PLACED":
        raise HTTPException(400, "Only onboarding candidates can be marked ghosted")
    m = _meta_of(s)
    m["withdrawn_from_stage"] = "PLACED"
    s.meta = m
    s.status = "withdrawn"
    _log(db, auth, s, "Candidate ghosted — stopped responding during onboarding. Moved to the funnel as Inactive.",
         kind="submission.withdrawn")
    return _finish(db, s)


class DealSheetIn(BaseModel):
    w2_hourly: float | None = None
    ot_rate: float | None = None
    ot_hours: float | None = None
    lodging_day: float | None = None
    meals_day: float | None = None
    on_call_rate: float | None = None
    additional_bonus: float | None = None
    bonus_note: str | None = None
    orientation_hours: float | None = None


def _num(value, fallback) -> float:
    """JS `Number(x) || fallback` — a missing or 0 input keeps the old value."""
    try:
        n = float(value) if value is not None else 0.0
    except (TypeError, ValueError):
        n = 0.0
    return n if n else float(fallback)


@router.patch("/submissions/{submission_id}/deal-sheet")
def submission_update_deal_sheet(submission_id: str, body: DealSheetIn, db: Session = Depends(get_db),
                                 auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    m = _meta_of(s)
    # a row older than the meta column shows the job's current defaults —
    # edit exactly what the user is looking at, then it becomes the saved sheet
    job = db.get(Job, s.job_id)
    old = m.get("deal_sheet") or _deal_snapshot(db, job)
    if not old:
        raise HTTPException(400, "No saved deal sheet on this submission")
    w2 = _num(body.w2_hourly, old["w2_hourly"])
    ot_rate = _num(body.ot_rate, old["ot_rate"])
    ot_hours = _num(body.ot_hours, 0)
    lodging = _num(body.lodging_day, old["lodging_day"])
    meals = _num(body.meals_day, old["meals_day"])
    on_call = _num(body.on_call_rate, 0)
    add_bonus = _num(body.additional_bonus, 0)
    bonus_note = (body.bonus_note if body.bonus_note is not None else (old.get("bonus_note") or "")).strip()
    old_orient = max(0.0, float(old.get("orientation_hours") or 0))
    orient = max(0.0, _num(body.orientation_hours, 0)) if body.orientation_hours is not None else old_orient
    if add_bonus > 0 and not bonus_note:
        raise HTTPException(400, "Bonus note required when additional bonus > 0")

    def money(n: float, digits: int = 2) -> str:
        return f"${n:.{digits}f}"

    diffs: list[str] = []
    if abs(w2 - old["w2_hourly"]) > 0.001:
        diffs.append(f"W-2 {money(old['w2_hourly'])} → {money(w2)}/hr")
    if abs(ot_rate - old["ot_rate"]) > 0.001:
        diffs.append(f"OT rate {money(old['ot_rate'])} → {money(ot_rate)}/hr")
    if ot_hours != old["ot_hours"]:
        diffs.append(f"OT hours {_jn(old['ot_hours'])} → {_jn(ot_hours)}")
    if abs(lodging - old["lodging_day"]) > 0.001:
        diffs.append(f"Lodging {money(old['lodging_day'], 0)} → {money(lodging, 0)}/day")
    if abs(meals - old["meals_day"]) > 0.001:
        diffs.append(f"M&IE {money(old['meals_day'], 0)} → {money(meals, 0)}/day")
    if abs(on_call - old.get("on_call_rate", 0)) > 0.001:
        diffs.append(f"On-call {money(old.get('on_call_rate', 0), 0)} → {money(on_call, 0)}/wk")
    if abs(add_bonus - old.get("additional_bonus", 0)) > 0.001:
        diffs.append(f"Bonus {money(old.get('additional_bonus', 0), 0)} → {money(add_bonus, 0)}")
    if bonus_note != (old.get("bonus_note") or ""):
        diffs.append("Bonus note updated")
    if orient != old_orient:
        diffs.append(f"Orientation hours {_jn(old_orient)} → {_jn(orient)}")
    if not diffs:
        raise HTTPException(400, "No changes to save")

    r = _deal_math(old["bill_rate"], old["guaranteed_hours"], w2, ot_rate, ot_hours, lodging, meals,
                   on_call, 0, add_bonus)
    name, role = _actor(db, auth)
    now = _now().isoformat()
    summary = ", ".join(diffs)
    m["deal_sheet"] = {
        **old,
        "w2_hourly": w2, "ot_rate": ot_rate, "ot_hours": ot_hours, "lodging_day": lodging,
        "meals_day": meals, "on_call_rate": on_call, "additional_bonus": add_bonus,
        "bonus_note": bonus_note or None, "orientation_hours": orient,
        "weekly_w2": r["weekly_w2"], "weekly_travel": r["weekly_travel"],
        "weekly_gross_pay": r["weekly_gross_pay"], "gross_profit": r["gross_profit"],
        "actual_gm": r["actual_gm"], "take_home": r["take_home"],
    }
    m["deal_sheet_changes"] = [
        *(m.get("deal_sheet_changes") or []),
        {"id": uuid4().hex, "user_name": name, "user_role": role, "summary": summary, "created_at": now},
    ]
    s.meta = m
    _log(db, auth, s, f"Deal sheet updated — {summary}", kind="submission.deal_sheet_updated")
    return _finish(db, s)


class PacketIn(BaseModel):
    file_name: str | None = None
    url: str | None = None


@router.post("/submissions/{submission_id}/update-packet")
def submission_update_packet(submission_id: str, body: PacketIn, db: Session = Depends(get_db),
                             auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    file_name = (body.file_name or "").strip()
    if not file_name:
        raise HTTPException(400, "Packet file is required")
    m = _meta_of(s)
    m["change_requested"] = False
    m["packet_file_name"] = file_name
    # body.url is a browser blob: URL — never persisted
    s.meta = m
    _log(db, auth, s, f"Submittal packet updated ({file_name}) — awaiting manager re-review.",
         note_type="packet_updated", kind="submission.packet_updated")
    return _finish(db, s)


class PacketSectionsIn(BaseModel):
    sections: list | None = None


@router.get("/submissions/{submission_id}/packet-sections")
def submission_packet_sections(submission_id: str, db: Session = Depends(get_db),
                               auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    return {"sections": _meta_of(s).get("packet_sections") or list(_DEFAULT_PACKET_SECTIONS)}


@router.put("/submissions/{submission_id}/packet-sections")
def submission_set_packet_sections(submission_id: str, body: PacketSectionsIn, db: Session = Depends(get_db),
                                   auth: AuthContext = Depends(require_auth)) -> dict:
    s = _get_org_submission(db, org_scope(auth), submission_id)
    sections = body.sections or []
    if (not sections
            or any(not isinstance(x, str) or not x.strip() for x in sections)):
        raise HTTPException(400, "A non-empty sections array is required")
    m = _meta_of(s)
    m["packet_sections"] = [x.strip() for x in sections]
    s.meta = m
    db.commit()
    return {"sections": m["packet_sections"]}


# -------------------- ancillary stubs (bell, tasks, maintenance, crash) ----

@router.get("/notifications")
def notifications(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The bell feed — Activity rows explicitly addressed to ME
    (meta.notify_user_id). Bench events (questions, weekly-gross negotiations,
    responses, stage moves, split agreements) write these rows; read state
    lives in meta.read so no extra table is needed."""
    org = org_scope(auth)
    rows = (
        db.query(Activity)
        .filter(Activity.organization_id == org)
        .order_by(Activity.created_at.desc())
        .limit(400)
        .all()
    )
    items: list[dict] = []
    unread = 0
    for a in rows:
        m = dict(a.meta or {})
        if m.get("notify_user_id") != auth.user_id:
            continue
        if not m.get("read"):
            unread += 1
        items.append({
            "id": a.id,
            "type": a.kind,
            "title": m.get("title") or a.summary[:120],
            "description": m.get("description"),
            "job_id": m.get("job_id"),
            "submission_id": m.get("submission_id"),
            "created_at": _iso(a.created_at),
        })
        if len(items) >= 50:
            break
    return {"items": items, "unread_count": unread}


@router.post("/notifications/read-all")
def notifications_read_all(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """Mark every notification addressed to me as read (meta.read = true)."""
    org = org_scope(auth)
    rows = (
        db.query(Activity)
        .filter(Activity.organization_id == org)
        .order_by(Activity.created_at.desc())
        .limit(400)
        .all()
    )
    changed = 0
    for a in rows:
        m = dict(a.meta or {})
        if m.get("notify_user_id") == auth.user_id and not m.get("read"):
            m["read"] = True
            a.meta = m
            changed += 1
    if changed:
        db.commit()
    return {"ok": True, "marked": changed}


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
def manager_recruiters(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The team dropdown — every active user of the org (id + display name)."""
    org = org_scope(auth)
    users = db.query(User).filter(User.organization_id == org, User.is_active.is_(True)).order_by(User.first_name).all()
    return {"items": [{"id": u.id, "name": f"{u.first_name} {u.last_name}"} for u in users]}


@router.get("/clients/coversheets")
def client_coversheets(auth: AuthContext = Depends(require_auth)) -> dict:
    return {"items": []}


# -------------------- ARYM Bench (freelance recruiter network, spec v1) --------------------
# docs/ARYM_Freelancer_Network_Spec_v1.md — an invited freelancer (role=
# "freelancer", an org-scoped User like everyone else) sees ONLY the jobs the
# agency flagged network_visible (limited field set: no client names, no
# internal counts), submits candidates (basic fields only — the sensitive
# vault is never touched), and tracks their own submissions. The candidate
# always lives in the agency org; the freelancer is just the source, so
# tenant isolation is unchanged. The agency reviews via the EXISTING stage
# workflow and records the fee split on the row; money moves off-platform.


def _require_management(auth: AuthContext) -> None:
    if auth.role not in _MANAGEMENT_ROLES:
        raise HTTPException(403, "Manager or admin only")


def _require_freelancer(auth: AuthContext) -> None:
    if auth.role != "freelancer":
        raise HTTPException(403, "Freelancer account required")


_PASSWORD_HASHER = PasswordHasher()


class FreelancerInviteIn(BaseModel):
    email: str
    first_name: str | None = None
    last_name: str | None = None


@router.get("/manager/network/freelancers")
def manager_network_freelancers(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The agency's invited freelance recruiters + how much they've submitted."""
    _require_management(auth)
    org = org_scope(auth)
    users = (
        db.query(User)
        .filter(User.organization_id == org, User.role == "freelancer", User.is_active.is_(True))
        .order_by(User.created_at.desc())
        .all()
    )
    items = []
    for u in users:
        submitted = (
            db.query(Submission)
            .filter(
                Submission.organization_id == org,
                Submission.recruiter_id == u.id,
                Submission.source == "freelancer",
            )
            .count()
        )
        items.append({
            "id": u.id,
            "name": f"{u.first_name} {u.last_name}".strip(),
            "email": u.email,
            "submissions_count": submitted,
            "invited_at": _iso(u.created_at),
        })
    return {"items": items, "total": len(items)}


@router.post("/manager/network/freelancers", status_code=201)
def manager_network_freelancers_invite(body: FreelancerInviteIn, db: Session = Depends(get_db),
                                       auth: AuthContext = Depends(require_auth)) -> dict:
    """Invite a freelance recruiter: creates the org-scoped user (role=
    "freelancer") and returns the ONE-TIME temp password — no email plumbing
    in v1, the manager hands it over (spec flow step 2)."""
    _require_management(auth)
    org = org_scope(auth)
    email = (body.email or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(400, "Valid email is required")
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise HTTPException(409, "Email already in use")
    temp_password = "Bench" + uuid4().hex[:8] + "!7"
    u = User(
        organization_id=org,
        email=email,
        password_hash=_PASSWORD_HASHER.hash(temp_password),
        first_name=(body.first_name or "").strip() or email.split("@")[0].title(),
        last_name=(body.last_name or "").strip(),
        role="freelancer",
    )
    db.add(u)
    db.flush()
    db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="network.freelancer_invited",
                    summary=f"Freelance recruiter invited: {email}"))
    db.commit()
    db.refresh(u)
    return {
        "id": u.id,
        "email": u.email,
        "role": u.role,
        "name": f"{u.first_name} {u.last_name}".strip(),
        "temp_password": temp_password,
    }


class NetworkToggleIn(BaseModel):
    network_visible: bool | None = None
    commission: str | None = None
    # freelancer market (v178): the manager publishes the gross weekly RANGE
    # and the number of slots the market share opens
    slots: int | None = None
    weekly_pay_min: str | None = None
    weekly_pay_max: str | None = None
    # freelancer market (v179): the payout promise ("payout kab milega") and
    # the point of contact the freelancer sees in the expanded row — all
    # MANDATORY when the job goes to the market (owner's rule)
    payout: str | None = None
    poc_name: str | None = None
    poc_phone: str | None = None
    poc_email: str | None = None


@router.post("/jobs/{job_id}/network")
def job_network_toggle(job_id: str, body: NetworkToggleIn, db: Session = Depends(get_db),
                       auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager shares an unfilled job with the freelance bench (or unshares
    it) and records the commission note freelancers will see (flow step 1)."""
    _require_management(auth)
    org = org_scope(auth)
    j = _get_org_job(db, org, job_id)
    # v179 — owner's rule: the market share is incomplete without the money
    # terms and a human to call. Commission + payout + a full point of contact
    # are MANDATORY when the job goes (or stays) live on the market. Update
    # calls may touch one field — the check reads body first, stored second.
    if body.network_visible:
        missing: list[str] = []
        commission = (body.commission if body.commission is not None else j.network_commission) or ""
        payout = (body.payout if body.payout is not None else j.market_payout) or ""
        poc_name = (body.poc_name if body.poc_name is not None else j.market_poc_name) or ""
        poc_phone = (body.poc_phone if body.poc_phone is not None else j.market_poc_phone) or ""
        poc_email = (body.poc_email if body.poc_email is not None else j.market_poc_email) or ""
        if not commission.strip():
            missing.append("commission")
        if not payout.strip():
            missing.append("payout")
        if not (poc_name.strip() and poc_phone.strip() and poc_email.strip()):
            missing.append("point of contact (name, phone, email)")
        if missing:
            raise HTTPException(400, "Mandatory on the market share: " + ", ".join(missing))
    if body.network_visible is not None:
        j.network_visible = body.network_visible
        db.add(Activity(
            organization_id=org, actor_id=auth.user_id, kind="network.job_toggled",
            summary=("Job shared with ARYM Bench: " if body.network_visible else "Job unshared from ARYM Bench: ") + j.title,
        ))
    if body.commission is not None:
        j.network_commission = body.commission
    if body.slots is not None:
        if not (1 <= body.slots <= 50):
            raise HTTPException(400, "slots must be between 1 and 50")
        j.network_slots = body.slots
    if body.weekly_pay_min is not None:
        j.weekly_pay_min = body.weekly_pay_min.strip()
    if body.weekly_pay_max is not None:
        j.weekly_pay_max = body.weekly_pay_max.strip()
    # v179 — payout promise + point of contact (the freelancer's expanded row
    # shows these INSTEAD of any deal sheet)
    if body.payout is not None:
        j.market_payout = body.payout.strip()
    if body.poc_name is not None:
        j.market_poc_name = body.poc_name.strip()
    if body.poc_phone is not None:
        j.market_poc_phone = body.poc_phone.strip()
    if body.poc_email is not None:
        j.market_poc_email = body.poc_email.strip()
    # a range with no single weekly pay fills the display value too, so the
    # freelancer feed always has something to show
    if (j.weekly_pay_min or j.weekly_pay_max) and not j.weekly_pay:
        lo, hi = j.weekly_pay_min, j.weekly_pay_max
        j.weekly_pay = f"{lo}–{hi}" if lo and hi else (lo or hi)
    db.commit()
    db.refresh(j)
    counts: dict[str, int] = {}
    for s in db.query(Submission).filter(Submission.organization_id == org).all():
        counts[s.job_id] = counts.get(s.job_id, 0) + 1
    return _job_dict(db, j, counts)


@router.get("/network/jobs")
def network_jobs(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """Freelancer view of the market (v179 — owner spec): ONLY open +
    market-shared jobs of their own org, but now the SAME columns the
    recruiter's Jobs tab shows — minus the Client and the Bill Rate, which
    stay internal. The expanded row carries the Agency Information + Point
    of Contact INSTEAD of any deal sheet, plus the client's notes."""
    _require_freelancer(auth)
    org = org_scope(auth)
    rows = (
        db.query(Job)
        .filter(Job.organization_id == org, Job.network_visible.is_(True), Job.status == "open")
        .order_by(Job.created_at.desc())
        .all()
    )
    counts = _claim_counts(db, org)
    # total submissions + this freelancer's own submissions, per job
    total_subs: dict[str, int] = {}
    my_subs: dict[str, int] = {}
    for s in (
        db.query(Submission)
        .filter(
            Submission.organization_id == org,
            Submission.source == "freelancer",
            Submission.recruiter_id == auth.user_id,
            Submission.status != "withdrawn",
        )
        .all()
    ):
        my_subs[s.job_id] = my_subs.get(s.job_id, 0) + 1
    for s in db.query(Submission).filter(Submission.organization_id == org).all():
        total_subs[s.job_id] = total_subs.get(s.job_id, 0) + 1
    org_row = db.get(Organization, org)
    items = []
    for j in rows:
        client = db.get(Client, j.client_id) if j.client_id else None
        taken = counts.get(j.id, 0)
        try:
            internal_id: int | None = int(j.source_job_id) if j.source_job_id else None
        except ValueError:
            internal_id = None
        items.append({
            "id": j.id,
            "title": j.title,
            "description": j.description or None,
            "profession": j.discipline or None,
            # v179 — recruiter-parity columns (client + bill rate stay hidden)
            "internal_job_id": internal_id,
            "status": j.status,
            "openings": 1,
            "submission_count": total_subs.get(j.id, 0),
            "facility": client.name if client else None,
            "location": ", ".join(p for p in (j.city, j.state) if p) or None,
            "city": j.city or None,
            "state": j.state or None,
            "employment_type": "Travel",
            "shift": None,
            "start_date": None,
            "end_date": None,
            "duration": None,
            "guaranteed_hours": None,
            "weekly_pay": j.weekly_pay or None,
            # the published gross weekly RANGE + slot state
            "weekly_pay_min": j.weekly_pay_min or None,
            "weekly_pay_max": j.weekly_pay_max or None,
            "slots_total": j.network_slots,
            "slots_taken": taken,
            "slots_left": max(0, j.network_slots - taken),
            # v179 — the claim step is gone: the freelancer sees their own
            # submission count instead of a booked-slot flag
            "my_submissions": my_subs.get(j.id, 0),
            "client_notes": (client.notes or None) if client else None,
            "commission": j.network_commission or None,
            # v179 — the expanded row: Agency Information + Point of Contact
            "market_payout": j.market_payout or None,
            "poc_name": j.market_poc_name or None,
            "poc_phone": j.market_poc_phone or None,
            "poc_email": j.market_poc_email or None,
            "agency_name": (org_row.name if org_row else None),
            "posted_at": _iso(j.posted_date),
        })
    return {"items": items, "total": len(items)}


class NetworkSubmitIn(BaseModel):
    first_name: str
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    discipline: str | None = None
    specialty: str | None = None
    city: str | None = None
    state: str | None = None
    notes: str | None = None
    resume_file_name: str | None = None


@router.post("/network/jobs/{job_id}/submit", status_code=201)
def network_job_submit(job_id: str, body: NetworkSubmitIn, db: Session = Depends(get_db),
                       auth: AuthContext = Depends(require_auth)) -> dict:
    """Freelancer submits a candidate (flow step 3). The candidate is created
    INSIDE the agency org (source = the freelancer); vault fields are never
    collected, so tenant isolation and the sensitive-data rules are intact."""
    _require_freelancer(auth)
    org = org_scope(auth)
    if not (body.first_name or "").strip():
        raise HTTPException(400, "First name is required")
    job = db.query(Job).filter(
        Job.id == job_id,
        Job.organization_id == org,
        Job.network_visible.is_(True),
        Job.status == "open",
    ).first()
    if job is None:
        raise HTTPException(404, "Shared job not found")
    # v179 — the claim step is gone: slots cap DISTINCT freelancers engaged on
    # the job. A first submission consumes a slot; the same freelancer can
    # keep adding candidates without needing another one. Full house → 409.
    engaged = (
        db.query(func.count(func.distinct(Submission.recruiter_id)))
        .filter(
            Submission.organization_id == org,
            Submission.job_id == job.id,
            Submission.source == "freelancer",
            Submission.recruiter_id.isnot(None),
            Submission.status != "withdrawn",
        )
        .scalar() or 0
    )
    mine_already = (
        db.query(Submission.id)
        .filter(
            Submission.organization_id == org,
            Submission.job_id == job.id,
            Submission.source == "freelancer",
            Submission.recruiter_id == auth.user_id,
            Submission.status != "withdrawn",
        )
        .first()
        is not None
    )
    if not mine_already and job.network_slots and engaged >= job.network_slots:
        raise HTTPException(409, f"Slots full — all {job.network_slots} slots are taken on this job")
    email = (body.email or "").strip().lower()
    if email:
        dup_ids = [
            c.id for c in db.query(Candidate.id)
            .filter(Candidate.organization_id == org, Candidate.email == email)
            .all()
        ]
        if dup_ids:
            clash = db.query(Submission).filter(
                Submission.organization_id == org,
                Submission.job_id == job.id,
                # dup_ids are already the id strings (c.id above) — indexing
                # them again would match single characters, never a row
                Submission.candidate_id.in_(dup_ids),
            ).first()
            if clash:
                raise HTTPException(409, "This candidate is already submitted to this job")
    name, _ = _actor(db, auth)
    c = Candidate(
        organization_id=org,
        first_name=body.first_name.strip(),
        last_name=(body.last_name or "").strip(),
        email=email,
        phone=(body.phone or "").strip(),
        discipline=(body.discipline or "").strip(),
        specialty=(body.specialty or "").strip(),
        city=(body.city or "").strip(),
        state=(body.state or "").strip().upper()[:4],
        status="new",
        recruiter_id=auth.user_id,
        created_by_id=auth.user_id,
        notes=(body.notes or "").strip(),
        profile_data={
            "source": "freelancer",
            "freelancer_id": auth.user_id,
            "freelancer_name": name,
            "resume_file_name": (body.resume_file_name or "").strip() or None,
        },
    )
    db.add(c)
    db.flush()
    s = Submission(
        organization_id=org,
        candidate_id=c.id,
        job_id=job.id,
        recruiter_id=auth.user_id,
        status="NEW",
        source="freelancer",
        # deal sheet frozen at submit time, same as the agency flow
        meta={
            "deal_sheet": _deal_snapshot(db, job),
            "deal_sheet_saved_by": name,
            "deal_sheet_saved_at": _now().isoformat(),
            "deal_sheet_changes": [],
        },
    )
    db.add(s)
    db.flush()
    _log(db, auth, s, f"Freelancer submission received from {name} — awaiting agency review.",
         kind="submission.created")
    _sync_candidate_status(db, c)
    db.commit()
    db.refresh(s)
    return {"submission_id": s.id, "candidate_id": c.id, "job_id": job.id,
            "stage": "NEW", "status": "active"}


@router.get("/network/my-submissions")
def network_my_submissions(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The freelancer's OWN submissions — status view only (flow steps 3-5).
    Agency internals (deal-sheet math, client names, internal notes) are
    deliberately NOT exposed."""
    _require_freelancer(auth)
    org = org_scope(auth)
    rows = (
        db.query(Submission)
        .filter(
            Submission.organization_id == org,
            Submission.recruiter_id == auth.user_id,
            Submission.source == "freelancer",
        )
        .order_by(Submission.created_at.desc())
        .all()
    )
    items = []
    for s in rows:
        job = db.get(Job, s.job_id)
        cand = db.get(Candidate, s.candidate_id)
        stage = _stage_for(s.status)
        if s.status == "withdrawn":
            stage = _meta_of(s).get("withdrawn_from_stage") or stage
        m = _meta_of(s)
        ds = m.get("deal_sheet") or {}
        try:
            gross = float(ds.get("weekly_gross_pay") or 0)
        except (TypeError, ValueError):
            gross = 0.0
        split = float(s.split_pct) if s.split_pct is not None else None
        items.append({
            "id": s.id,
            "candidate_name": f"{cand.first_name} {cand.last_name}" if cand else None,
            "job_title": job.title if job else None,
            "job_location": (", ".join(p for p in (job.city, job.state) if p) or None) if job else None,
            "stage": stage,
            "status": "withdrawn" if s.status == "withdrawn" else "active",
            # the manager-wala view: split + timeline + the money math
            "split_pct": split,
            "weekly_gross": gross or None,
            "weekly_earning": (round(gross * split / 100.0, 2) if split and gross else None),
            "activity_notes": list(m.get("activity_notes") or [])[-3:],
            "created_at": _iso(s.created_at),
            "updated_at": _iso(s.updated_at),
        })
    return {"items": items, "total": len(items)}


class SplitIn(BaseModel):
    split_pct: float


@router.patch("/submissions/{submission_id}/split")
def submission_set_split(submission_id: str, body: SplitIn, db: Session = Depends(get_db),
                         auth: AuthContext = Depends(require_auth)) -> dict:
    """Record the split-fee agreement on a network submission (flow steps
    4-5): the freelancer gets split_pct, the agency keeps 100 − split_pct.
    Accept/Reject itself is the existing stage workflow."""
    _require_management(auth)
    org = org_scope(auth)
    s = _get_org_submission(db, org, submission_id)
    if not (0 < body.split_pct < 100):
        raise HTTPException(400, "split_pct must be between 0 and 100")
    s.split_pct = body.split_pct
    agency_pct = round(100.0 - body.split_pct, 2)
    _log(db, auth, s,
         f"Split agreement recorded — freelancer {body.split_pct:g}% / agency {agency_pct:g}%.",
         kind="submission.split")
    # the freelancer's bell learns their share the moment it is recorded
    if (s.source or "") == "freelancer":
        job = db.get(Job, s.job_id)
        db.add(Activity(
            organization_id=s.organization_id, actor_id=auth.user_id, kind="bench.split_recorded",
            summary=f"Split agreement recorded — {body.split_pct:g}% of the weekly gross is yours.",
            meta={
                "notify_user_id": s.recruiter_id,
                "title": f"Split recorded — {body.split_pct:g}% your share",
                "description": f"{job.title if job else 'Your submission'} — {body.split_pct:g}% freelancer / {agency_pct:g}% agency.",
                "job_id": s.job_id, "submission_id": s.id,
            },
        ))
    return _finish(db, s)


# ---- bench v2 (owner request): questions, weekly-gross negotiation, the ----
# ---- poster's inbox and the freelancer's earnings board               ----


def _job_bench_target(db: Session, job: Job) -> str | None:
    """Who receives bench questions / negotiations for a job — whoever POSTED
    it, falling back to the org's first active admin."""
    if job.created_by_id:
        return job.created_by_id
    admin = (
        db.query(User)
        .filter(User.organization_id == job.organization_id, User.role == "admin", User.is_active.is_(True))
        .first()
    )
    return admin.id if admin else None


def _get_shared_job(db: Session, org: str, job_id: str) -> Job:
    job = db.query(Job).filter(
        Job.id == job_id,
        Job.organization_id == org,
        Job.network_visible.is_(True),
        Job.status == "open",
    ).first()
    if job is None:
        raise HTTPException(404, "Shared job not found")
    return job


class BenchQuestionIn(BaseModel):
    question: str


@router.post("/network/jobs/{job_id}/questions", status_code=201)
def network_job_question(job_id: str, body: BenchQuestionIn, db: Session = Depends(get_db),
                         auth: AuthContext = Depends(require_auth)) -> dict:
    """The Ask Question button: the freelancer's question lands on the
    dashboard + bell of the admin who posted the job."""
    _require_freelancer(auth)
    org = org_scope(auth)
    question = (body.question or "").strip()
    if not question:
        raise HTTPException(400, "Question is required")
    job = _get_shared_job(db, org, job_id)
    target = _job_bench_target(db, job)
    if target is None:
        raise HTTPException(409, "No agency receiver configured for this job")
    name, _ = _actor(db, auth)
    a = Activity(
        organization_id=org, actor_id=auth.user_id, kind="bench.question",
        summary=f"Question on {job.title}: {question}",
        meta={
            "title": f"Question from {name}",
            "description": f"{job.title} — {question}",
            "posted_by": target, "notify_user_id": target,
            "job_id": job.id, "job_title": job.title,
            "freelancer_id": auth.user_id, "freelancer_name": name,
            "question": question, "status": "open",
        },
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return {"id": a.id, "status": "open"}


class BenchNegotiateIn(BaseModel):
    # v181 — either field alone is a valid proposal: the commission is
    # negotiable too, the weekly gross is no longer mandatory on its own.
    proposed_weekly_gross: str | None = None
    proposed_commission: str | None = None
    note: str | None = None


@router.post("/network/jobs/{job_id}/negotiate", status_code=201)
def network_job_negotiate(job_id: str, body: BenchNegotiateIn, db: Session = Depends(get_db),
                          auth: AuthContext = Depends(require_auth)) -> dict:
    """The Negotiate button: the freelancer proposes a weekly gross, a
    commission, or both; it lands on the job poster's dashboard + bell to
    accept or decline."""
    _require_freelancer(auth)
    org = org_scope(auth)
    proposed = (body.proposed_weekly_gross or "").strip()
    if not proposed and not (body.proposed_commission or "").strip():
        raise HTTPException(400, "Propose a weekly gross, a commission, or both")
    job = _get_shared_job(db, org, job_id)
    target = _job_bench_target(db, job)
    if target is None:
        raise HTTPException(409, "No agency receiver configured for this job")
    name, _ = _actor(db, auth)
    commission = (body.proposed_commission or "").strip() or None
    what = " + ".join(x for x in (f"gross {proposed}" if proposed else "", f"commission {commission}" if commission else "") if x) or "terms"
    a = Activity(
        organization_id=org, actor_id=auth.user_id, kind="bench.negotiation",
        summary=f"Negotiation on {job.title}: {what}",
        meta={
            "title": f"Negotiation from {name}",
            "description": f"{job.title} — proposed {what} (posted gross: {job.weekly_pay or 'n/a'}"
                           + (f", posted commission: {job.network_commission}" if job.network_commission else "") + ")",
            "posted_by": target, "notify_user_id": target,
            "job_id": job.id, "job_title": job.title,
            "freelancer_id": auth.user_id, "freelancer_name": name,
            "current_weekly": job.weekly_pay or None,
            "proposed_weekly_gross": proposed,
            "proposed_commission": commission,
            "note": (body.note or "").strip() or None,
            "status": "open",
        },
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return {"id": a.id, "status": "open"}


@router.get("/network/inbox")
def network_inbox(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The poster's bench inbox — questions + weekly-gross negotiations on the
    jobs I posted. Drives the dashboard card and the bell badge."""
    _require_management(auth)
    org = org_scope(auth)
    rows = (
        db.query(Activity)
        .filter(Activity.organization_id == org, Activity.kind.in_(("bench.question", "bench.negotiation")))
        .order_by(Activity.created_at.desc())
        .limit(300)
        .all()
    )
    items = []
    for a in rows:
        m = dict(a.meta or {})
        if m.get("posted_by") != auth.user_id:
            continue
        items.append({
            "id": a.id,
            "kind": "question" if a.kind == "bench.question" else "negotiation",
            "status": m.get("status") or "open",
            "job_id": m.get("job_id"),
            "job_title": m.get("job_title"),
            "freelancer_name": m.get("freelancer_name"),
            "freelancer_id": m.get("freelancer_id"),
            "question": m.get("question"),
            "current_weekly": m.get("current_weekly"),
            "proposed_weekly_gross": m.get("proposed_weekly_gross"),
            "proposed_commission": m.get("proposed_commission"),
            "note": m.get("note"),
            "response": m.get("response"),
            "created_at": _iso(a.created_at),
        })
    return {"items": items, "total": len(items)}


class BenchRespondIn(BaseModel):
    action: str  # answered | accepted | declined
    response: str | None = None


@router.post("/network/inbox/{activity_id}/respond")
def network_inbox_respond(activity_id: str, body: BenchRespondIn, db: Session = Depends(get_db),
                          auth: AuthContext = Depends(require_auth)) -> dict:
    """Answer a freelancer question / accept-decline a weekly-gross
    negotiation — the decision lands on the freelancer's bell."""
    _require_management(auth)
    org = org_scope(auth)
    a = db.get(Activity, activity_id)
    if a is None or a.organization_id != org or a.kind not in ("bench.question", "bench.negotiation"):
        raise HTTPException(404, "Inbox item not found")
    m = dict(a.meta or {})
    if m.get("posted_by") != auth.user_id:
        raise HTTPException(404, "Inbox item not found")
    action = (body.action or "").strip().lower()
    valid = ("answered",) if a.kind == "bench.question" else ("accepted", "declined")
    if action not in valid:
        raise HTTPException(400, f"Action must be one of: {', '.join(valid)}")
    name, _ = _actor(db, auth)
    is_question = a.kind == "bench.question"
    m["status"] = "answered" if is_question else action
    m["action"] = action
    m["response"] = (body.response or "").strip() or None
    m["responded_by"] = name
    m["responded_at"] = _now().isoformat()
    a.meta = m
    label = "question" if is_question else f"negotiation ({m.get('proposed_weekly_gross') or m.get('proposed_commission') or '—'})"
    db.add(Activity(
        organization_id=org, actor_id=auth.user_id, kind="bench.response",
        summary=f"{name} {action} your {label} on {m.get('job_title')}.",
        meta={
            "notify_user_id": m.get("freelancer_id"),
            "title": "Answer to your question" if is_question else f"Negotiation {action}",
            "description": f"{m.get('job_title')} — {m.get('response') or action}",
            "job_id": m.get("job_id"),
        },
    ))
    db.commit()
    return {"id": a.id, "status": m["status"], "action": action}


@router.get("/network/my-stats")
def network_my_stats(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The freelancer's earnings board — everything EXCEPT the recruiter
    funnel: active placements earning now, onboarding, offered, backed out,
    plus the rest still in review. Weekly earning = the deal sheet frozen at
    submit time (weekly gross) × the recorded split."""
    _require_freelancer(auth)
    org = org_scope(auth)
    rows = (
        db.query(Submission)
        .filter(
            Submission.organization_id == org,
            Submission.recruiter_id == auth.user_id,
            Submission.source == "freelancer",
        )
        .all()
    )
    buckets = {name: {"count": 0, "weekly_earning": 0.0}
               for name in ("active", "onboarding", "offered", "backed_out", "in_review")}
    for s in rows:
        ds = _meta_of(s).get("deal_sheet") or {}
        try:
            gross = float(ds.get("weekly_gross_pay") or 0)
        except (TypeError, ValueError):
            gross = 0.0
        split = float(s.split_pct) if s.split_pct is not None else None
        earn = round(gross * split / 100.0, 2) if split else 0.0
        stage = _stage_for(s.status)
        if s.status == "withdrawn" or stage == "REJECTED":
            b = "backed_out"
        elif stage == "OFFER":
            b = "offered"
        elif stage == "PLACED":
            has_active = db.query(Placement).filter(
                Placement.submission_id == s.id, Placement.status == "active",
            ).first() is not None
            b = "active" if has_active else "onboarding"
        else:
            b = "in_review"
        buckets[b]["count"] += 1
        buckets[b]["weekly_earning"] = round(buckets[b]["weekly_earning"] + earn, 2)
    total = round(sum(v["weekly_earning"] for v in buckets.values()), 2)
    # v178 — the freelancer's own verification card (agency name + badge)
    prof = (
        db.query(FreelancerProfile)
        .filter(FreelancerProfile.organization_id == org, FreelancerProfile.user_id == auth.user_id)
        .first()
    )
    return {
        **buckets,
        "total_weekly_earning": total,
        "profile": (
            {"agency_name": prof.agency_name or None, "verified": bool(prof.verified), "paid_at": _iso(prof.paid_at)}
            if prof else None
        ),
    }


# =====================================================================================
# freelancer market (v178 — owner spec): manager shares a job with SLOTS +
# a gross weekly RANGE; freelancers CLAIM a slot; the agency sees every
# claimer's live profile (active candidates / packets / response rate) and
# marks PAID freelancers verified (agency name + badge).
# =====================================================================================


def _freelancer_stats(db: Session, org: str, user_id: str) -> dict:
    """The manager-wala profile card for a freelancer USER: what their profile
    is, kitne active candidates, kitne packets (submissions with a resume
    attached), aur response rate (kitne submissions pe agency ne jawab diya).
    Pure derived state — nothing stored, so it can never go stale."""
    u = db.query(User).filter(User.id == user_id, User.organization_id == org).first()
    if u is None:
        raise HTTPException(404, "Freelancer not found")
    rows = (
        db.query(Submission)
        .filter(
            Submission.organization_id == org,
            Submission.recruiter_id == user_id,
            Submission.source == "freelancer",
        )
        .all()
    )
    active = packets = decided = 0
    for s in rows:
        stage = _stage_for(s.status)
        withdrawn = s.status == "withdrawn"
        if not withdrawn and stage != "REJECTED":
            active += 1
        if not withdrawn and stage != "NEW":
            decided += 1  # agency moved the row past the inbox — that's a response
        cand = db.get(Candidate, s.candidate_id)
        if cand and (cand.profile_data or {}).get("resume_file_name"):
            packets += 1
    prof = (
        db.query(FreelancerProfile)
        .filter(FreelancerProfile.organization_id == org, FreelancerProfile.user_id == user_id)
        .first()
    )
    claimed = (
        db.query(func.count(func.distinct(Submission.job_id)))
        .filter(
            Submission.organization_id == org,
            Submission.recruiter_id == user_id,
            Submission.source == "freelancer",
            Submission.status != "withdrawn",
        )
        .scalar() or 0
    )  # v179 — jobs ENGAGED (the claim step is gone; the field name stays for UI compat)
    return {
        "freelancer_user_id": user_id,
        "name": f"{u.first_name} {u.last_name}".strip(),
        "email": u.email,
        "agency_name": (prof.agency_name or None) if prof else None,
        "verified": bool(prof.verified) if prof else False,
        "paid_at": _iso(prof.paid_at) if prof else None,
        "submissions": len(rows),
        "active_candidates": active,
        "packets": packets,
        "response_rate": (round(100.0 * decided / len(rows)) if rows else None),
        "claimed_jobs": claimed,
    }


@router.get("/network/claims")
def network_claims(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The manager's market board (v179) — freelancers ENGAGED on market-shared
    jobs. The claim step is gone: a freelancer appears here with their first
    submission, with the count of candidates they've put in. Same row shape as
    the old claims board so the console keeps rendering."""
    _require_management(auth)
    org = org_scope(auth)
    shared = {
        j.id: j
        for j in db.query(Job)
        .filter(Job.organization_id == org, Job.network_visible.is_(True))
        .all()
    }
    rows = (
        db.query(Submission)
        .filter(
            Submission.organization_id == org,
            Submission.source == "freelancer",
            Submission.recruiter_id.isnot(None),
            Submission.status != "withdrawn",
            Submission.job_id.in_(list(shared.keys())),
        )
        .order_by(Submission.created_at.asc())
        .all()
    )
    seen: set[tuple[str, str]] = set()
    items = []
    for s in rows:
        key = (s.job_id, s.recruiter_id)
        if key in seen:
            continue
        seen.add(key)
        u = db.get(User, s.recruiter_id)
        j = shared.get(s.job_id)
        count = (
            db.query(func.count(Submission.id))
            .filter(
                Submission.organization_id == org,
                Submission.job_id == s.job_id,
                Submission.source == "freelancer",
                Submission.recruiter_id == s.recruiter_id,
                Submission.status != "withdrawn",
            )
            .scalar() or 0
        )
        items.append({
            "id": f"{s.job_id}:{s.recruiter_id}",
            "job_id": s.job_id,
            "job_title": j.title if j else None,
            "freelancer_user_id": s.recruiter_id,
            "freelancer_name": f"{u.first_name} {u.last_name}".strip() if u else None,
            "submissions": count,
            "claimed_at": _iso(s.created_at),
        })
    return {"items": items, "total": len(items)}


@router.get("/market/freelancers/{freelancer_user_id}/stats")
def market_freelancer_stats(freelancer_user_id: str, db: Session = Depends(get_db),
                            auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager/admin view — the profile card shown when a freelancer submits
    or claims: profile, active candidates, packets, response rate."""
    _require_management(auth)
    org = org_scope(auth)
    return _freelancer_stats(db, org, freelancer_user_id)


class FreelancerProfileIn(BaseModel):
    agency_name: str | None = None
    verified: bool | None = None
    payment_note: str | None = None


@router.post("/market/freelancers/{freelancer_user_id}/profile")
def market_freelancer_profile(freelancer_user_id: str, body: FreelancerProfileIn, db: Session = Depends(get_db),
                              auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager/admin records the freelancer's payment: verified=True sets the
    paid stamp (and the agency name shows everywhere their work appears)."""
    _require_management(auth)
    org = org_scope(auth)
    u = db.query(User).filter(User.id == freelancer_user_id, User.organization_id == org).first()
    if u is None:
        raise HTTPException(404, "Freelancer not found")
    prof = (
        db.query(FreelancerProfile)
        .filter(FreelancerProfile.organization_id == org, FreelancerProfile.user_id == freelancer_user_id)
        .first()
    )
    if prof is None:
        prof = FreelancerProfile(organization_id=org, user_id=freelancer_user_id)
        db.add(prof)
    if body.agency_name is not None:
        prof.agency_name = body.agency_name.strip()
    if body.payment_note is not None:
        prof.payment_note = body.payment_note.strip()
    if body.verified is not None:
        prof.verified = body.verified
        prof.paid_at = _now() if body.verified else None
        db.add(Activity(
            organization_id=org, actor_id=auth.user_id, kind="market.verified" if body.verified else "market.unverified",
            summary=(f"{u.first_name} {u.last_name}".strip() + " marked PAID — verified badge on."
                     if body.verified else f"Verification removed for {(u.first_name + ' ' + u.last_name).strip()}."),
            meta={
                "title": "You're verified on the ARYM Market" if body.verified else "Verification removed",
                "description": (f"{prof.agency_name or 'The agency'} marked your payment received — the verified "
                                "badge now shows with your submissions." if body.verified else
                                "Your verified badge was removed by the agency."),
                "notify_user_id": freelancer_user_id,
            },
        ))
    db.commit()
    return _freelancer_stats(db, org, freelancer_user_id)
