"""Freelancer unit — the external-recruiter bench pool, served under the
Next.js app's /api/v1 contract.

Additive sibling of compat_v1: same conventions — JWT org scope from
app/deps.py (never client input; cross-org ids 404 exactly like missing),
the Paginated envelope the frontend lists already parse, and org Activity
rows for the audit trail. The canonical routers are untouched.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth
from app.models import Activity, Freelancer

router = APIRouter(prefix="/api/v1", tags=["freelancers"])

_FREELANCER_STATUSES = ("active", "paused", "offboarded")


def _iso(dt) -> str | None:
    return str(dt) if dt else None


def _freelancer_dict(f: Freelancer) -> dict:
    return {
        "id": f.id,
        "first_name": f.first_name,
        "last_name": f.last_name,
        "name": f"{f.first_name} {f.last_name}".strip(),
        "email": f.email or None,
        "phone": f.phone or None,
        "discipline": f.discipline or None,
        "location": ", ".join(p for p in (f.city, f.state) if p) or None,
        "city": f.city or None,
        "state": f.state or None,
        "hourly_rate": f.hourly_rate or None,
        "status": f.status,
        "notes": f.notes or None,
        "created_by_id": f.created_by_id,
        "created_at": _iso(f.created_at),
        "updated_at": _iso(f.updated_at),
    }


def _get_org_freelancer(db: Session, org: str, freelancer_id: str) -> Freelancer:
    row = db.query(Freelancer).filter(
        Freelancer.id == freelancer_id, Freelancer.organization_id == org,
    ).first()
    if row is None:
        raise HTTPException(404, "Not found")
    return row


class FreelancerIn(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    discipline: str | None = None
    city: str | None = None
    state: str | None = None
    hourly_rate: str | None = None
    status: str | None = None
    notes: str | None = None


@router.get("/freelancers")
def list_freelancers(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=500),
    status: str | None = None,
    q: str | None = None,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    """The bench pool — org-scoped, status chips + search, Paginated shape."""
    org = org_scope(auth)
    query = db.query(Freelancer).filter(Freelancer.organization_id == org)
    if status:
        query = query.filter(Freelancer.status == status)
    rows = query.order_by(Freelancer.created_at.desc()).all()
    if q:
        needle = q.lower()
        rows = [
            f for f in rows
            if needle in f"{f.first_name} {f.last_name} {f.email} {f.discipline}".lower()
        ]
    counts = {"all": len(rows)}
    for s in _FREELANCER_STATUSES:
        counts[s] = sum(1 for f in rows if f.status == s)
    total = len(rows)
    items = rows[(page - 1) * page_size: page * page_size]
    return {
        "items": [_freelancer_dict(f) for f in items],
        "total": total,
        "page": page,
        "page_size": page_size,
        "counts": counts,
    }


@router.post("/freelancers", status_code=201)
def create_freelancer(
    body: FreelancerIn,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    org = org_scope(auth)
    first = (body.first_name or "").strip()
    last = (body.last_name or "").strip()
    if not first or not last:
        raise HTTPException(400, "First and last name are required")
    if body.status is not None and body.status not in _FREELANCER_STATUSES:
        raise HTTPException(400, "Unknown status")
    f = Freelancer(
        organization_id=org,
        first_name=first,
        last_name=last,
        email=(body.email or "").strip(),
        phone=(body.phone or "").strip(),
        discipline=(body.discipline or "").strip(),
        city=(body.city or "").strip(),
        state=(body.state or "").strip().upper()[:4],
        hourly_rate=(body.hourly_rate or "").strip(),
        status=body.status or "active",
        notes=body.notes or "",
        created_by_id=auth.user_id,
    )
    db.add(f)
    db.flush()
    db.add(Activity(
        organization_id=org, actor_id=auth.user_id, kind="freelancer.created",
        summary=f"Freelancer added: {f.first_name} {f.last_name}",
        meta={"freelancer_id": f.id},
    ))
    db.commit()
    db.refresh(f)
    return _freelancer_dict(f)


@router.get("/freelancers/{freelancer_id}")
def get_freelancer(
    freelancer_id: str,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    org = org_scope(auth)
    return _freelancer_dict(_get_org_freelancer(db, org, freelancer_id))


@router.patch("/freelancers/{freelancer_id}")
def update_freelancer(
    freelancer_id: str,
    body: FreelancerIn,
    db: Session = Depends(get_db),
    auth: AuthContext = Depends(require_auth),
) -> dict:
    """Edit profile fields and drive the lifecycle row actions (the status
    menu: Activate / Pause / Offboard) — every change is org-scoped."""
    org = org_scope(auth)
    f = _get_org_freelancer(db, org, freelancer_id)
    if body.status is not None and body.status not in _FREELANCER_STATUSES:
        raise HTTPException(400, "Unknown status")
    old_status = f.status
    if body.first_name is not None:
        first = body.first_name.strip()
        if not first:
            raise HTTPException(400, "First name cannot be empty")
        f.first_name = first
    if body.last_name is not None:
        last = body.last_name.strip()
        if not last:
            raise HTTPException(400, "Last name cannot be empty")
        f.last_name = last
    if body.email is not None:
        f.email = body.email.strip()
    if body.phone is not None:
        f.phone = body.phone.strip()
    if body.discipline is not None:
        f.discipline = body.discipline.strip()
    if body.city is not None:
        f.city = body.city.strip()
    if body.state is not None:
        f.state = body.state.strip().upper()[:4]
    if body.hourly_rate is not None:
        f.hourly_rate = body.hourly_rate.strip()
    if body.notes is not None:
        f.notes = body.notes
    if body.status is not None and body.status != old_status:
        f.status = body.status
        db.add(Activity(
            organization_id=org, actor_id=auth.user_id, kind="freelancer.status",
            summary=f"Freelancer {f.first_name} {f.last_name}: {old_status} → {body.status}",
            meta={"freelancer_id": f.id, "from": old_status, "to": body.status},
        ))
    db.commit()
    db.refresh(f)
    return _freelancer_dict(f)
