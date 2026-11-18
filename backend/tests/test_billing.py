"""Phase 8 — billing webhooks: signature, idempotency, entitlements, sandbox."""
from __future__ import annotations

import hashlib
import hmac
import json
import time

from app.models import BillingWebhookEvent, Invoice, Organization, Payment
from app.settings import settings
from tests.conftest import bearer, login

SECRET = settings.payment_webhook_secret


def signed(payload: dict) -> tuple[bytes, dict]:
    raw = json.dumps(payload).encode()
    ts = str(int(time.time()))
    sig = hmac.new(SECRET.encode(), f"{ts}.".encode() + raw, hashlib.sha256).hexdigest()
    return raw, {"X-Payment-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"}


def _post(client, payload: dict):
    raw, headers = signed(payload)
    return client.post("/billing/webhook", content=raw, headers=headers)


def test_invoice_paid_marks_invoice_and_org_active(client, db, seed):
    inv = seed["invoice"]
    seed["org_a"].status = "past_due"
    db.commit()
    r = _post(client, {"id": "evt-pay-1", "type": "invoice.paid",
                       "data": {"object": {"invoice_id": inv.provider_invoice_id, "payment_id": "pay_1"}}})
    assert r.status_code == 200 and r.json()["status"] == "processed"
    db.expire_all()
    assert db.get(Invoice, inv.id).status == "paid" and db.get(Invoice, inv.id).paid_at is not None
    assert db.get(Organization, seed["org_a"].id).status == "active"
    assert db.query(Payment).filter(Payment.provider_event_id == "evt-pay-1").count() == 1


def test_webhook_idempotency(client, db, seed):
    payload = {"id": "evt-pay-2", "type": "invoice.paid", "data": {"object": {"invoice_id": seed["invoice"].provider_invoice_id}}}
    assert _post(client, payload).json()["status"] == "processed"
    r2 = _post(client, payload)
    assert r2.json()["status"] == "duplicate"
    assert db.query(Payment).filter(Payment.provider_event_id == "evt-pay-2").count() == 1  # no double payment


def test_payment_failed_sets_past_due(client, db, seed):
    inv = seed["invoice"]
    seed["org_a"].status = "active"
    db.commit()
    r = _post(client, {"id": "evt-fail-1", "type": "invoice.payment_failed",
                       "data": {"object": {"invoice_id": inv.provider_invoice_id, "payment_id": "pay_f1"}}})
    assert r.json()["status"] == "processed"
    db.expire_all()
    assert db.get(Organization, seed["org_a"].id).status == "past_due"
    failed = db.query(Payment).filter(Payment.provider_event_id == "evt-fail-1").one()
    assert failed.status == "failed"


def test_refund_recorded(client, db, seed):
    r = _post(client, {"id": "evt-ref-1", "type": "refund.created",
                       "data": {"object": {"invoice_id": seed["invoice"].provider_invoice_id, "amount": 100, "refund_id": "re_1"}}})
    assert r.json()["status"] == "processed"
    refund = db.query(Payment).filter(Payment.kind == "refund").one()
    assert float(refund.amount) == 100.0


def test_bad_signature_rejected(client):
    raw = json.dumps({"id": "x", "type": "invoice.paid"}).encode()
    r = client.post("/billing/webhook", content=raw, headers={"X-Payment-Signature": "t=1,v1=bad", "Content-Type": "application/json"})
    assert r.status_code == 400


def test_subscription_update_syncs_org(client, db, seed):
    r = _post(client, {"id": "evt-sub-1", "type": "subscription.updated",
                       "data": {"object": {"subscription_id": seed["sub_beta"].provider_subscription_id, "status": "canceled"}}})
    assert r.json()["status"] == "processed"
    db.expire_all()
    assert db.get(Organization, seed["org_b"].id).status == "canceled"


def test_sandbox_mark_paid_disabled_when_provider_configured(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    r = client.post(f"/org/billing/invoices/{seed['invoice'].id}/mark-paid", headers=a)
    assert r.status_code == 403  # provider-managed — no frontend can mark money


def test_org_billing_read_shows_provenance(client, seed):
    a = bearer(login(client, "admin@alpha.com", "CorrectHorse9!"))
    data = client.get("/org/billing", headers=a).json()
    assert data["sandbox_mode"] is False  # provider configured in tests
    assert data["invoices"][0]["pricing_version"] == "2026-Q1"  # historical price preserved
    _ = BillingWebhookEvent
