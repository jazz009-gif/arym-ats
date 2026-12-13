"""Shared pytest fixtures — in-memory SQLite (StaticPool), test env BEFORE
app import, FastAPI TestClient, seeded org/users/platform-staff."""
from __future__ import annotations

import os

# test environment MUST be set before app modules import (settings/engine bind)
os.environ.update({
    "ENV": "local",
    "SECRET_KEY": "test-secret-key-0123456789abcdef0123456789abcdef",
    "SENSITIVE_DATA_KEY": "test-sensitive-key-0123456789abcdef012345",
    "CORS_ORIGINS": "http://localhost:3000",
    "INGESTION_WEBHOOK_SECRET": "ingest-webhook-test-secret",
    "PAYMENT_PROVIDER": "stripe",
    "PAYMENT_WEBHOOK_SECRET": "payment-webhook-test-secret",
    "BILLING_SANDBOX": "false",
    "R2_ENDPOINT": "https://test-account.r2.cloudflarestorage.com",
    "R2_BUCKET_NAME": "arym-test-bucket",
    "R2_ACCESS_KEY_ID": "test-access-key",
    "R2_SECRET_ACCESS_KEY": "test-secret-key",
    "R2_ACCOUNT_ID": "test-account",
})

# CI points DATABASE_URL at a real PostgreSQL service (postgresql://...); any
# other/garbage value falls back to in-memory SQLite (StaticPool).
if not os.environ.get("DATABASE_URL", "").startswith(("postgresql://", "postgres://")):
    os.environ["DATABASE_URL"] = "sqlite://"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.db import Base, engine, get_db  # noqa: E402
from app.deps import _attempts  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (  # noqa: E402
    Client, Invoice, Organization, PlatformStaff, Subscription, User,
)
from app.security import hash_password  # noqa: E402

# celery eager — dispatch executes inline in tests
from app.worker import celery_app  # noqa: E402

celery_app.conf.update(task_always_eager=True, task_eager_propagates=False)

TestSession = sessionmaker(bind=engine, expire_on_commit=False)


@pytest.fixture()
def db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    s = TestSession()
    _attempts.clear()
    try:
        yield s
    finally:
        s.close()


@pytest.fixture()
def client(db):
    def override():
        yield db

    app.dependency_overrides[get_db] = override
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture()
def seed(db):
    """Two orgs + users at different roles + one platform owner."""
    org_a = Organization(name="Alpha Health Staffing", slug="alpha", status="active", plan="growth")
    org_b = Organization(name="Beta Medical Group", slug="beta", status="active", plan="starter")
    db.add_all([org_a, org_b])
    db.flush()

    admin_a = User(organization_id=org_a.id, email="admin@alpha.com", password_hash=hash_password("CorrectHorse9!"),
                   first_name="Al", last_name="Admin", role="admin")
    rec_a = User(organization_id=org_a.id, email="rec@alpha.com", password_hash=hash_password("RecruitPass7!"),
                 first_name="Rita", last_name="Recruiter", role="recruiter")
    admin_b = User(organization_id=org_b.id, email="admin@beta.com", password_hash=hash_password("BetaAdmin5!"),
                   first_name="Bea", last_name="Beta", role="admin")
    owner = PlatformStaff(email="owner@arym.com", display_name="Platform Owner",
                          password_hash=hash_password("OwnerSecret12!"), title="owner")
    from app.models import Candidate

    cand_a = Candidate(organization_id=org_a.id, first_name="Dana", last_name="Nurse", discipline="RN", status="new")
    cand_b = Candidate(organization_id=org_b.id, first_name="Boris", last_name="Tech", discipline="PT", status="new")
    client_a = Client(organization_id=org_a.id, name="Alpha General Hospital")
    db.add_all([admin_a, rec_a, admin_b, owner, cand_a, cand_b, client_a])
    db.flush()

    inv = Invoice(organization_id=org_a.id, number="INV-0001", amount=499.0, status="issued",
                  provider_invoice_id="ch_test_invoice_1", pricing_version="2026-Q1")
    db.add(inv)
    sub = Subscription(organization_id=org_b.id, plan="starter", cycle="monthly", status="active", provider_subscription_id="sub_beta_1")
    db.add(sub)
    db.commit()

    return {
        "org_a": org_a, "org_b": org_b,
        "admin_a": admin_a, "rec_a": rec_a, "admin_b": admin_b, "owner": owner,
        "cand_a": cand_a, "cand_b": cand_b, "client_a": client_a,
        "invoice": inv, "sub_beta": sub,
    }


def login(client, email: str, password: str, totp: str | None = None) -> dict:
    body = {"email": email, "password": password}
    if totp:
        body["totp"] = totp
    r = client.post("/auth/login", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def bearer(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}
