"""Phase 9/11 — Platform Owner routes: orgs, billing controls, support,
crashes, costs (with data-source provenance), settings, announcements."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, require_platform
from app.timeutil import as_aware
from app.models import (
    CrashReport, IngestionEvent, Invoice, OrgNote, Organization, PlatformAnnouncement,
    PlatformCost, PlatformSetting, Subscription, SupportTicket, SystemHealthEvent,
)

router = APIRouter(prefix="/platform", tags=["platform"])


@router.get("/orgs")
def list_orgs(page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=100), db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    q = db.query(Organization)
    total = q.count()
    rows = q.order_by(Organization.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {"items": [{"id": o.id, "name": o.name, "slug": o.slug, "plan": o.plan, "status": o.status,
                       "created_at": str(o.created_at)} for o in rows], "total": total}


class SuspendBody(BaseModel):
    reason: str = Field(min_length=3)


@router.post("/orgs/{org_id}/suspend")
def suspend_org(org_id: str, body: SuspendBody, db: Session = Depends(get_db), auth: AuthContext = Depends(require_platform)) -> dict:
    org = db.get(Organization, org_id)
    if org is None:
        raise HTTPException(404, "Not found")
    org.status = "suspended"
    org.suspended_reason = body.reason
    org.suspended_at = datetime.now(timezone.utc)
    db.add(SystemHealthEvent(component="api", severity="warning", message=f"org {org.slug} suspended: {body.reason}"))
    db.commit()
    return {"ok": True, "status": org.status}


@router.post("/orgs/{org_id}/reactivate")
def reactivate_org(org_id: str, db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    org = db.get(Organization, org_id)
    if org is None:
        raise HTTPException(404, "Not found")
    org.status = "active"
    org.suspended_reason = ""
    db.commit()
    return {"ok": True, "status": org.status}


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    rows = db.query(PlatformSetting).all()
    return {r.key: r.value for r in rows}


class SettingBody(BaseModel):
    key: str
    value: dict


@router.post("/settings")
def put_setting(body: SettingBody, db: Session = Depends(get_db), auth: AuthContext = Depends(require_platform)) -> dict:
    row = db.query(PlatformSetting).filter(PlatformSetting.key == body.key).first()
    if row is None:
        row = PlatformSetting(key=body.key, value=body.value)
        db.add(row)
    else:
        row.value = body.value
    db.add(SystemHealthEvent(component="api", severity="info", message=f"platform setting {body.key} updated by {auth.email}"))
    db.commit()
    return {"ok": True, "key": body.key}


@router.get("/costs")
def list_costs(period: str | None = None, db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    q = db.query(PlatformCost)
    if period:
        q = q.filter(PlatformCost.period == period)
    rows = q.order_by(PlatformCost.created_at.desc()).limit(200).all()
    by_source: dict[str, float] = {}
    for r in rows:
        by_source[r.data_source] = round(by_source.get(r.data_source, 0) + float(r.amount), 2)
    return {"items": [{"id": c.id, "category": c.category, "provider": c.provider, "amount": float(c.amount),
                       "currency": c.currency, "period": c.period, "data_source": c.data_source,
                       "description": c.description} for c in rows],
            "totals_by_data_source": by_source}


class CostBody(BaseModel):
    category: str
    provider: str = ""
    description: str = ""
    amount: float = Field(gt=0)
    currency: str = "usd"
    period: str
    data_source: str = Field(default="manual", pattern="^(provider_reported|imported|manual|estimated)$")


@router.post("/costs", status_code=201)
def add_cost(body: CostBody, db: Session = Depends(get_db), auth: AuthContext = Depends(require_platform)) -> dict:
    row = PlatformCost(**body.model_dump(), created_by=auth.email)
    db.add(row)
    db.commit()
    return {"id": row.id, "data_source": row.data_source}


@router.get("/crashes")
def list_crashes(db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    rows = db.query(CrashReport).order_by(CrashReport.occurred_at.desc()).limit(100).all()
    return {"items": [{"id": c.id, "org": c.organization_id, "page": c.page, "message": c.message[:300],
                       "source": c.source, "severity": c.severity, "at": str(c.occurred_at)} for c in rows]}


@router.get("/support")
def list_tickets(db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    rows = db.query(SupportTicket).order_by(SupportTicket.created_at.desc()).limit(100).all()
    return {"items": [{"id": t.id, "org": t.organization_id, "subject": t.subject, "status": t.status,
                       "priority": t.priority} for t in rows]}


class ReplyBody(BaseModel):
    body: str = Field(min_length=1)


@router.post("/support/{ticket_id}/reply")
def reply_ticket(ticket_id: str, body: ReplyBody, db: Session = Depends(get_db), auth: AuthContext = Depends(require_platform)) -> dict:
    from app.models import SupportMessage

    ticket = db.get(SupportTicket, ticket_id)
    if ticket is None:
        raise HTTPException(404, "Not found")
    msg = SupportMessage(ticket_id=ticket.id, author_kind="platform", author_name=auth.email, body=body.body)
    db.add(msg)
    ticket.status = "pending"
    db.commit()
    return {"ok": True, "message_id": msg.id}


@router.get("/ingestion/summary")
def ingestion_summary(db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    counts: dict[str, int] = {}
    for e in db.query(IngestionEvent).all():
        counts[e.status] = counts.get(e.status, 0) + 1
    return {"events_by_status": counts}


class AnnouncementBody(BaseModel):
    message: str = Field(min_length=3, max_length=600)
    audience: str = Field(default="all", pattern="^(all|admins|org)$")
    org_id: str | None = None
    scheduled_at: datetime | None = None


@router.post("/announcements", status_code=201)
def post_announcement(body: AnnouncementBody, db: Session = Depends(get_db), auth: AuthContext = Depends(require_platform)) -> dict:
    if body.audience == "org":
        if not body.org_id or db.get(Organization, body.org_id) is None:
            raise HTTPException(400, "A valid org_id is required for org-audience announcements")
    row = PlatformAnnouncement(message=body.message, audience=body.audience, organization_id=body.org_id,
                               scheduled_at=body.scheduled_at, created_by=auth.email)
    db.add(row)
    db.commit()
    return {"id": row.id, "audience": row.audience, "scheduled_at": str(row.scheduled_at) if row.scheduled_at else None}


@router.get("/announcements")
def list_announcements(db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    rows = db.query(PlatformAnnouncement).order_by(PlatformAnnouncement.created_at.desc()).limit(100).all()
    now = datetime.now(timezone.utc)
    return {"items": [{"id": a.id, "message": a.message, "audience": a.audience, "org": a.organization_id,
                       "status": "scheduled" if (a.scheduled_at and as_aware(a.scheduled_at) > now) else "sent"} for a in rows]}


@router.get("/health-events")
def health_events(db: Session = Depends(get_db), _=Depends(require_platform)) -> dict:
    rows = db.query(SystemHealthEvent).order_by(SystemHealthEvent.created_at.desc()).limit(100).all()
    return {"items": [{"id": e.id, "component": e.component, "severity": e.severity, "message": e.message[:200]} for e in rows]}


_ = Invoice, OrgNote, Subscription  # surfaced via related endpoints
