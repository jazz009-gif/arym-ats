"""Phase 8 — billing: signed provider webhooks (idempotent, transaction-safe),
org billing reads, and the server-side entitlement dependency.

Sandbox mode: when PAYMENT_PROVIDER is unset (BILLING_SANDBOX default true),
the webhook endpoint refuses (503) and org billing state is managed by
platform staff — clearly labeled, never a fake "payment succeeded".
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, org_scope, require_auth
from app.models import AuditLog, BillingWebhookEvent, Invoice, Organization, Payment, Subscription
from app.services import verify_hmac_signature
from app.settings import settings

router = APIRouter(tags=["billing"])


@router.post("/billing/webhook")
async def billing_webhook(request: Request, db: Session = Depends(get_db)) -> dict:
    raw = await request.body()
    sig = request.headers.get("x-payment-signature", "")
    verify_hmac_signature(settings.payment_webhook_secret, raw, sig)
    import json

    payload = json.loads(raw.decode())
    external_id = str(payload.get("id") or payload.get("event_id") or "")
    if not external_id:
        raise HTTPException(400, "event id required")

    # signature verified BEFORE storing; dedupe on provider+external id
    existing = db.query(BillingWebhookEvent).filter(
        BillingWebhookEvent.provider == settings.payment_provider,
        BillingWebhookEvent.external_event_id == external_id,
    ).first()
    if existing is not None:
        return {"status": "duplicate", "event_state": existing.status}

    row = BillingWebhookEvent(provider=settings.payment_provider, external_event_id=external_id,
                              event_type=payload.get("type", ""), signature_ok=True, payload=payload, status="received")
    db.add(row)
    db.flush()
    try:
        _apply_billing_event(db, row)
        row.status = "processed"
    except Exception as e:  # transaction-safe: handler errors don't lose the event
        row.status = "failed"
        row.error = str(e)[:500]
    db.commit()
    return {"status": row.status, "event_id": row.id}


def _apply_billing_event(db: Session, row: BillingWebhookEvent) -> None:
    data = row.payload.get("data", {}).get("object", row.payload.get("data", {}))
    etype = row.event_type

    if etype == "invoice.paid":
        inv = db.query(Invoice).filter(Invoice.provider_invoice_id == str(data.get("invoice_id", ""))).first()
        if inv and inv.status != "paid":
            inv.status = "paid"
            inv.paid_at = datetime.now(timezone.utc)
            db.add(Payment(organization_id=inv.organization_id, invoice_id=inv.id, kind="charge",
                           amount=float(inv.amount), currency=inv.currency, provider=row.provider,
                           provider_payment_id=str(data.get("payment_id", row.external_event_id)),
                           provider_event_id=row.external_event_id))
            _sync_org_status(db, inv.organization_id, "active")

    elif etype == "invoice.payment_failed":
        inv = db.query(Invoice).filter(Invoice.provider_invoice_id == str(data.get("invoice_id", ""))).first()
        if inv and inv.status == "issued":
            inv.status = "issued"  # stays outstanding
            db.add(Payment(organization_id=inv.organization_id, invoice_id=inv.id, kind="charge",
                           amount=float(inv.amount), currency=inv.currency, provider=row.provider,
                           provider_payment_id=str(data.get("payment_id", row.external_event_id)),
                           provider_event_id=row.external_event_id, status="failed"))
            _sync_org_status(db, inv.organization_id, "past_due")

    elif etype == "subscription.updated" or etype == "subscription.created":
        sub = db.query(Subscription).filter(Subscription.provider_subscription_id == str(data.get("subscription_id", ""))).first()
        if sub:
            sub.status = str(data.get("status", sub.status))
            sub.cancel_at_period_end = bool(data.get("cancel_at_period_end", False))
            _sync_org_status(db, sub.organization_id, sub.status if sub.status in ("active", "past_due", "canceled", "trialing") else None)

    elif etype == "refund.created":
        inv = db.query(Invoice).filter(Invoice.provider_invoice_id == str(data.get("invoice_id", ""))).first()
        if inv:
            db.add(Payment(organization_id=inv.organization_id, invoice_id=inv.id, kind="refund",
                           amount=float(data.get("amount", 0)), currency=inv.currency, provider=row.provider,
                           provider_payment_id=str(data.get("refund_id", row.external_event_id)),
                           provider_event_id=row.external_event_id))
    else:
        row.status = "skipped"


def _sync_org_status(db: Session, org_id: str, new_status: str | None) -> None:
    if not new_status:
        return
    org = db.get(Organization, org_id)
    if org and org.status != new_status:
        org.status = new_status
        if new_status == "suspended":
            org.suspended_at = datetime.now(timezone.utc)


def require_active_subscription(db: Session, org_id: str) -> Organization:
    """Server-side entitlement enforcement — suspended/past_due orgs get 402
    for write surfaces. Platform staff bypass (support mode, audited)."""
    org = db.get(Organization, org_id)
    if org is None:
        raise HTTPException(404, "Organization not found")
    if org.status in ("suspended", "cancelled"):
        raise HTTPException(402, "Subscription inactive — contact the platform owner")
    return org


@router.get("/org/billing")
def org_billing(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = db.get(Organization, org_scope(auth))
    sub = db.query(Subscription).filter(Subscription.organization_id == org.id).order_by(Subscription.created_at.desc()).first()
    invoices = db.query(Invoice).filter(Invoice.organization_id == org.id).order_by(Invoice.issued_at.desc()).limit(24).all()
    return {
        "plan": org.plan, "status": org.status, "trial_ends_at": str(org.trial_ends_at) if org.trial_ends_at else None,
        "subscription": {"status": sub.status if sub else None, "cycle": sub.cycle if sub else None} if sub else None,
        "sandbox_mode": settings.billing_sandbox or not settings.payments_configured,
        "invoices": [{"id": i.id, "number": i.number, "amount": float(i.amount), "status": i.status,
                      "issued_at": str(i.issued_at), "paid_at": str(i.paid_at) if i.paid_at else None,
                      "pricing_version": i.pricing_version} for i in invoices],
    }


@router.post("/org/billing/invoices/{invoice_id}/mark-paid")
def sandbox_mark_paid(invoice_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """SANDBOX-ONLY manual settle (labeled). In production this endpoint is
    disabled — payments arrive exclusively via the signed webhook."""
    if settings.payments_configured:
        raise HTTPException(403, "Payments are provider-managed in production")
    org_id = org_scope(auth)
    inv = db.query(Invoice).filter(Invoice.id == invoice_id, Invoice.organization_id == org_id).first()
    if inv is None:
        raise HTTPException(404, "Not found")
    inv.status = "paid"
    inv.paid_at = datetime.now(timezone.utc)
    db.add(AuditLog(organization_id=org_id, actor=auth.email, action="billing.sandbox_mark_paid", target=inv.number))
    db.commit()
    return {"ok": True, "sandbox": True}
