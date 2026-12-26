"""freelancer market (v178+v179, owner spec) — ADDITIVE router.

Lives beside the bench (compat_v1) with its OWN paths so the bench contract
stays byte-identical:
  • POST /api/v1/jobs/{id}/market-share      — manager publishes a job to the
    market: SLOTS + gross weekly RANGE + MANDATORY commission / payout
    ("payout kab milega") / point of contact (name, phone, email).
  • GET  /api/v1/jobs/{id}/market            — manager-facing market state
    (drives the share dialog prefill + the live slot count).
  • GET  /api/v1/network/market-jobs         — the freelancer's feed: the
    recruiter's columns MINUS client and bill rate, plus the agency info +
    point of contact for the expanded row (never any deal sheet), the slot
    state and the freelancer's own submission count.
  • POST /api/v1/network/jobs/{id}/market-submit — freelancer submits a
    candidate; the claim step is GONE — a slot is consumed by each distinct
    freelancer's first submission (full house → 409). The row itself is
    created by the bench submit flow, so the agency pipeline (stages, split,
    notifications) is unchanged.
  • GET  /api/v1/network/market-engaged      — manager's board: freelancers
    ENGAGED on shared jobs (name, job, submission count).
  • GET/POST /api/v1/market/freelancers/{id}/stats|profile — the profile
    card (active candidates / packets / response rate) + mark PAID → the
    verified badge with the agency name.

Freelancer surface stays inside the /network/* allowlist (app/deps.py);
manager endpoints sit under /jobs/* and /market/* which the guard refuses
for freelancer accounts. Slot math is DERIVED from submissions — nothing
stored, nothing to drift.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth
from app.models import Activity, Candidate, Client, FreelancerProfile, Job, Organization, Submission, User
from app.routers.compat_v1 import NetworkSubmitIn, _stage_for, network_job_submit

router = APIRouter(prefix="/api/v1", tags=["freelancer-market"])


# ---------- tiny local helpers (kept beside the module that owns them) ----------

def _iso(dt) -> str | None:
    return str(dt) if dt else None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _require_management(auth: AuthContext) -> None:
    if auth.role not in ("manager", "admin"):
        raise HTTPException(403, "Manager or admin only")


def _require_freelancer(auth: AuthContext) -> None:
    if auth.role != "freelancer":
        raise HTTPException(403, "Freelancer account required")


def _get_org_job(db: Session, org: str, job_id: str) -> Job:
    job = db.query(Job).filter(Job.id == job_id, Job.organization_id == org).first()
    if job is None:
        raise HTTPException(404, "Job not found")
    return job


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


def _job_bench_target(db: Session, job: Job) -> str | None:
    """Who receives market activity for a job — whoever POSTED it, falling
    back to the org's first active admin."""
    if job.created_by_id:
        return job.created_by_id
    admin = (
        db.query(User)
        .filter(User.organization_id == job.organization_id, User.role == "admin", User.is_active.is_(True))
        .first()
    )
    return admin.id if admin else None


def _actor(db: Session, auth: AuthContext) -> tuple[str, str]:
    u = db.get(User, auth.user_id)
    name = f"{u.first_name} {u.last_name}".strip() if u else (auth.email or "user")
    return name, (u.email if u else "")


def _engaged_count(db: Session, org: str, job_id: str) -> int:
    """Distinct freelancers with a live (non-withdrawn) market submission on
    the job — a slot is consumed by each freelancer's FIRST submission."""
    return (
        db.query(func.count(func.distinct(Submission.recruiter_id)))
        .filter(
            Submission.organization_id == org,
            Submission.job_id == job_id,
            Submission.source == "freelancer",
            Submission.recruiter_id.isnot(None),
            Submission.status != "withdrawn",
        )
        .scalar() or 0
    )


def _market_state(db: Session, org: str, j: Job) -> dict:
    taken = _engaged_count(db, org, j.id)
    return {
        "job_id": j.id,
        "title": j.title,
        "network_visible": bool(j.network_visible),
        "commission": j.network_commission or None,
        "slots_total": j.network_slots,
        "slots_taken": taken,
        "slots_left": max(0, j.network_slots - taken),
        "weekly_pay": j.weekly_pay or None,
        "weekly_pay_min": j.weekly_pay_min or None,
        "weekly_pay_max": j.weekly_pay_max or None,
        "market_payout": j.market_payout or None,
        "market_poc_name": j.market_poc_name or None,
        "market_poc_phone": j.market_poc_phone or None,
        "market_poc_email": j.market_poc_email or None,
    }


# =====================================================================================
# Manager side — publish / inspect the market share
# =====================================================================================

class MarketShareIn(BaseModel):
    network_visible: bool = True
    slots: int | None = None
    weekly_pay_min: str | None = None
    weekly_pay_max: str | None = None
    commission: str | None = None
    # v179 — mandatory deal terms on share (owner's rule)
    payout: str | None = None
    poc_name: str | None = None
    poc_phone: str | None = None
    poc_email: str | None = None


@router.get("/jobs/{job_id}/market")
def job_market_state(job_id: str, db: Session = Depends(get_db),
                     auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager-facing market state of one job — the share dialog prefills
    from here and the live slot count comes from real submissions."""
    _require_management(auth)
    org = org_scope(auth)
    return _market_state(db, org, _get_org_job(db, org, job_id))


@router.post("/jobs/{job_id}/market-share")
def job_market_share(job_id: str, body: MarketShareIn, db: Session = Depends(get_db),
                     auth: AuthContext = Depends(require_auth)) -> dict:
    """Owner spec v179: publishing to the market is incomplete without the
    money terms and a human to call — commission + payout + a full point of
    contact are MANDATORY. Slots cap how many DISTINCT freelancers can work
    the job; the gross weekly RANGE is all the freelancer ever sees."""
    _require_management(auth)
    org = org_scope(auth)
    j = _get_org_job(db, org, job_id)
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
    if body.slots is not None:
        if not (1 <= body.slots <= 50):
            raise HTTPException(400, "slots must be between 1 and 50")
        j.network_slots = body.slots
    if body.commission is not None:
        j.network_commission = body.commission.strip()
    if body.weekly_pay_min is not None:
        j.weekly_pay_min = body.weekly_pay_min.strip()
    if body.weekly_pay_max is not None:
        j.weekly_pay_max = body.weekly_pay_max.strip()
    if body.payout is not None:
        j.market_payout = body.payout.strip()
    if body.poc_name is not None:
        j.market_poc_name = body.poc_name.strip()
    if body.poc_phone is not None:
        j.market_poc_phone = body.poc_phone.strip()
    if body.poc_email is not None:
        j.market_poc_email = body.poc_email.strip()
    j.network_visible = body.network_visible
    # a range with no single weekly pay fills the display value too
    if (j.weekly_pay_min or j.weekly_pay_max) and not j.weekly_pay:
        lo, hi = j.weekly_pay_min, j.weekly_pay_max
        j.weekly_pay = f"{lo}–{hi}" if lo and hi else (lo or hi)
    name, _ = _actor(db, auth)
    db.add(Activity(
        organization_id=org, actor_id=auth.user_id, kind="network.job_toggled",
        summary=("Job shared to the Freelancer Market: " if body.network_visible else "Job pulled from the Freelancer Market: ") + j.title,
        meta={"job_id": j.id, "job_title": j.title, "notify_user_id": _job_bench_target(db, j)},
    ))
    db.commit()
    db.refresh(j)
    return _market_state(db, org, j)


# =====================================================================================
# Freelancer side — the market feed + submit (slot-capped, no claim step)
# =====================================================================================

@router.get("/network/market-jobs")
def market_jobs(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The freelancer's feed (v179 — owner spec): ONLY open + market-shared
    jobs of their own org, shown with the SAME columns the recruiter's Jobs
    tab has — minus the Client and the Bill Rate, which stay internal. The
    expanded row carries the Agency Information + Point of Contact INSTEAD
    of any deal sheet, plus the client's notes."""
    _require_freelancer(auth)
    org = org_scope(auth)
    rows = (
        db.query(Job)
        .filter(Job.organization_id == org, Job.network_visible.is_(True), Job.status == "open")
        .order_by(Job.created_at.desc())
        .all()
    )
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
    total_subs: dict[str, int] = {}
    for s in db.query(Submission).filter(Submission.organization_id == org).all():
        total_subs[s.job_id] = total_subs.get(s.job_id, 0) + 1
    org_row = db.get(Organization, org)
    items = []
    for j in rows:
        client = db.get(Client, j.client_id) if j.client_id else None
        taken = _engaged_count(db, org, j.id)
        try:
            internal_id: int | None = int(j.source_job_id) if j.source_job_id else None
        except ValueError:
            internal_id = None
        items.append({
            "id": j.id,
            "title": j.title,
            "description": j.description or None,
            "profession": j.discipline or None,
            # recruiter-parity columns (client + bill rate deliberately absent)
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
            "weekly_pay_min": j.weekly_pay_min or None,
            "weekly_pay_max": j.weekly_pay_max or None,
            "slots_total": j.network_slots,
            "slots_taken": taken,
            "slots_left": max(0, j.network_slots - taken),
            # the claim step is gone — the freelancer sees their own count
            "my_submissions": my_subs.get(j.id, 0),
            "client_notes": (client.notes or None) if client else None,
            "commission": j.network_commission or None,
            # the expanded row: Agency Information + Point of Contact
            "market_payout": j.market_payout or None,
            "poc_name": j.market_poc_name or None,
            "poc_phone": j.market_poc_phone or None,
            "poc_email": j.market_poc_email or None,
            "agency_name": (org_row.name if org_row else None),
            "posted_at": _iso(j.posted_date),
        })
    return {"items": items, "total": len(items)}


@router.post("/network/jobs/{job_id}/market-submit", status_code=201)
def market_job_submit(job_id: str, body: NetworkSubmitIn, db: Session = Depends(get_db),
                      auth: AuthContext = Depends(require_auth)) -> dict:
    """v179 — the claim step is gone: slots cap DISTINCT freelancers engaged
    on the job. A first submission consumes a slot; the same freelancer keeps
    adding candidates without needing another one. Full house → 409. The row
    itself is created by the bench submit flow (candidate inside the agency
    org, deal-sheet snapshot frozen, stage workflow unchanged)."""
    _require_freelancer(auth)
    org = org_scope(auth)
    job = _get_shared_job(db, org, job_id)
    engaged = _engaged_count(db, org, job.id)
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
    # delegate the row creation to the bench flow — the agency pipeline
    # (stages, split, notifications) stays byte-identical
    return network_job_submit(job_id, body, db=db, auth=auth)


@router.get("/network/market-engaged")
def market_engaged(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The manager's market board — freelancers ENGAGED on market-shared
    jobs (the claim step is gone: a freelancer appears here with their first
    submission, with the count of candidates they've put in)."""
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
            "engaged_at": _iso(s.created_at),
        })
    return {"items": items, "total": len(items)}


# =====================================================================================
# Profile cards — active candidates / packets / response rate + paid→verified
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
    engaged_jobs = (
        db.query(func.count(func.distinct(Submission.job_id)))
        .filter(
            Submission.organization_id == org,
            Submission.recruiter_id == user_id,
            Submission.source == "freelancer",
            Submission.status != "withdrawn",
        )
        .scalar() or 0
    )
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
        "claimed_jobs": engaged_jobs,  # jobs ENGAGED (field name kept for UI compat)
    }


@router.get("/network/market-profile")
def market_profile(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """The freelancer's OWN verification card — agency name + the verified
    badge (paid_at) for the dashboard, straight from the freelancer surface
    (inside the /network/* allowlist)."""
    _require_freelancer(auth)
    org = org_scope(auth)
    prof = (
        db.query(FreelancerProfile)
        .filter(FreelancerProfile.organization_id == org, FreelancerProfile.user_id == auth.user_id)
        .first()
    )
    return {
        "profile": (
            {
                "agency_name": prof.agency_name or None,
                "verified": bool(prof.verified),
                "paid_at": _iso(prof.paid_at),
                # v181 — the freelancer's own Settings surface
                "payout_details": prof.payout_details or None,
                "photo": prof.photo,
            }
            if prof else None
        ),
    }


class MySettingsIn(BaseModel):
    """v181 — the freelancer's own Settings: payout details (a JSON blob:
    method / holder / account / notes) and the profile photo (a resized
    JPEG data URL). The agency-controlled fields (agency_name, verified,
    payment_note) are deliberately NOT writable here."""
    payout_details: str | None = None
    photo: str | None = None  # null clears the photo


@router.post("/network/my-settings")
def network_my_settings(body: MySettingsIn, db: Session = Depends(get_db),
                        auth: AuthContext = Depends(require_auth)) -> dict:
    """The freelancer saves their payout details and profile photo — where the
    agency sends the money and the face that shows with their submissions."""
    _require_freelancer(auth)
    org = org_scope(auth)
    prof = (
        db.query(FreelancerProfile)
        .filter(FreelancerProfile.organization_id == org, FreelancerProfile.user_id == auth.user_id)
        .first()
    )
    if prof is None:
        prof = FreelancerProfile(organization_id=org, user_id=auth.user_id)
        db.add(prof)
    if body.payout_details is not None:
        text = body.payout_details.strip()
        if len(text) > 500:
            raise HTTPException(400, "Payout details are too long (500 character limit)")
        prof.payout_details = text
    if body.photo is not None:
        photo = body.photo.strip()
        # a 256px JPEG data URL lands around 15-40KB — refuse anything runaway
        if photo and (not photo.startswith("data:image/") or len(photo) > 250_000):
            raise HTTPException(400, "Photo must be an image data URL up to ~250KB")
        prof.photo = photo or None
    db.commit()
    db.refresh(prof)
    return {
        "profile": {
            "agency_name": prof.agency_name or None,
            "verified": bool(prof.verified),
            "paid_at": _iso(prof.paid_at),
            "payout_details": prof.payout_details or None,
            "photo": prof.photo,
        },
    }


@router.get("/market/freelancers/{freelancer_user_id}/stats")
def market_freelancer_stats(freelancer_user_id: str, db: Session = Depends(get_db),
                            auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager/admin view — the profile card shown when a freelancer submits:
    profile, active candidates, packets, response rate."""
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
