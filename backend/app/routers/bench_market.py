"""ARYM Bench market v2 — the owner's v2 spec, additive ONLY.

New endpoints on NEW paths (compat_v1.py, org, auth — everything else — is
untouched; nothing here replaces an existing route):

  GET  /api/v1/network/jobs-v2            — the freelancer job feed, v2 shape
  GET  /api/v1/manager/network/job-terms  — per-job share terms for the UI
  POST /api/v1/jobs/{job_id}/network-v2   — manager share / unshare + edit

Owner's v2 rules encoded here:
  • the freelancer's Jobs tab looks like the recruiter's — MINUS the client,
    MINUS the bill rate, MINUS the deal sheet. The WEEKLY GROSS is the pay
    figure freelancers see (never the internal hourly band).
  • the expanded panel is Agency Information + Point of Contact (name, role,
    phone, email of the manager/admin) — the client's identity never reaches
    the freelancer.
  • sharing a job REQUIRES the commission AND the payout timeline ("payout
    kab milega") — the manager cannot share without both. 400 otherwise.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth
from app.models import Activity, Job, Organization, User

router = APIRouter(prefix="/api/v1", tags=["bench-market"])

_MANAGEMENT_ROLES = {"admin", "manager", "owner"}


def _iso(dt) -> str | None:
    return str(dt) if dt else None


def _require_management(auth: AuthContext) -> None:
    if auth.role not in _MANAGEMENT_ROLES:
        raise HTTPException(403, "Manager or admin only")


def _require_freelancer(auth: AuthContext) -> None:
    if auth.role != "freelancer":
        raise HTTPException(403, "Freelancer account required")


def _bench_contact(db: Session, job: Job) -> dict:
    """The Point of Contact for a shared job — the manager/admin who POSTED
    it; falls back to the org's first active admin, then any active manager.
    Only name / role / phone / email — nothing else about the staff member."""
    poster = db.get(User, job.created_by_id) if job.created_by_id else None
    if poster is None or poster.role not in _MANAGEMENT_ROLES or not poster.is_active:
        poster = (
            db.query(User)
            .filter(
                User.organization_id == job.organization_id,
                User.role == "admin",
                User.is_active.is_(True),
            )
            .first()
            or db.query(User)
            .filter(
                User.organization_id == job.organization_id,
                User.role == "manager",
                User.is_active.is_(True),
            )
            .first()
        )
    if poster is None:
        return {"name": None, "role": None, "phone": None, "email": None}
    return {
        "name": f"{poster.first_name} {poster.last_name}".strip() or None,
        "role": poster.role or None,
        "phone": poster.phone or None,
        "email": poster.email or None,
    }


@router.get("/network/jobs-v2")
def network_jobs_v2(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """Freelancer job feed v2 — ONLY open + bench-shared jobs of their own
    org. Recruiter-style fields minus client minus bill rate minus the deal
    sheet; the expanded panel's Agency Information + Point of Contact ride
    along (agency_name, contact{name,role,phone,email})."""
    _require_freelancer(auth)
    org = org_scope(auth)
    org_row = db.get(Organization, org)
    rows = (
        db.query(Job)
        .filter(Job.organization_id == org, Job.network_visible.is_(True), Job.status == "open")
        .order_by(Job.created_at.desc())
        .all()
    )
    items = []
    for j in rows:
        contact = _bench_contact(db, j)
        items.append({
            "id": j.id,
            "title": j.title,
            "description": j.description or None,
            "profession": j.discipline or None,
            "specialty": None,
            "location": ", ".join(p for p in (j.city, j.state) if p) or None,
            "employment_type": "Travel",
            "status": "Open",
            "weekly_pay": j.weekly_pay or None,
            "commission": j.network_commission or None,
            "payout_timeline": j.network_payout or None,
            "posted_at": _iso(j.posted_date),
            "agency_name": org_row.name if org_row else None,
            "contact": contact,
        })
    return {"items": items, "total": len(items)}


@router.get("/manager/network/job-terms")
def manager_network_job_terms(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager view of the bench terms per job (visible + commission + payout)
    — lets the share UI pre-fill BOTH compulsory fields from the server for
    every job of the org, including ones shared before this field existed."""
    _require_management(auth)
    org = org_scope(auth)
    rows = db.query(Job).filter(Job.organization_id == org).order_by(Job.created_at.desc()).all()
    return {
        "items": [
            {
                "id": j.id,
                "network_visible": j.network_visible,
                "network_commission": j.network_commission or "",
                "network_payout": j.network_payout or "",
            }
            for j in rows
        ]
    }


class NetworkShareIn(BaseModel):
    network_visible: bool | None = None
    commission: str | None = None
    payout: str | None = None


@router.post("/jobs/{job_id}/network-v2")
def job_network_share_v2(job_id: str, body: NetworkShareIn, db: Session = Depends(get_db),
                         auth: AuthContext = Depends(require_auth)) -> dict:
    """Manager shares / unshares a job with the bench and edits the two
    COMPULSORY bench terms — commission + payout timeline. Sharing ON without
    either is refused with 400 (owner: 'comission btana compulsory rakh aur
    payout kab milega'). Unsharing keeps the recorded terms."""
    _require_management(auth)
    org = org_scope(auth)
    j = db.query(Job).filter(Job.id == job_id, Job.organization_id == org).first()
    if j is None:
        raise HTTPException(404, "Job not found")

    commission = (body.commission or "").strip() if body.commission is not None else (j.network_commission or "")
    payout = (body.payout or "").strip() if body.payout is not None else (j.network_payout or "")
    visible = j.network_visible if body.network_visible is None else bool(body.network_visible)

    if visible and (not commission or not payout):
        raise HTTPException(
            400,
            "Commission and payout timeline are compulsory — fill both to share this job with the bench",
        )

    was = j.network_visible
    j.network_visible = visible
    j.network_commission = commission
    j.network_payout = payout

    if visible and not was:
        db.add(Activity(
            organization_id=org,
            actor_id=auth.user_id,
            kind="network.job_toggled",
            summary=f"Job shared with ARYM Bench: {j.title} (commission: {commission} · payout: {payout})",
            meta={
                "job_id": j.id, "commission": commission, "payout": payout,
                "shared_at": datetime.now(timezone.utc).isoformat(),
            },
        ))
    elif not visible and was:
        db.add(Activity(organization_id=org, actor_id=auth.user_id, kind="network.job_toggled",
                        summary=f"Job unshared from ARYM Bench: {j.title}"))
    db.commit()
    db.refresh(j)
    return {
        "id": j.id,
        "title": j.title,
        "network_visible": j.network_visible,
        "network_commission": j.network_commission,
        "network_payout": j.network_payout,
        "status": j.status,
    }
