"""ARYM ATS — production PostgreSQL schema (SQLAlchemy 2).

Superset of prisma/schema.prisma's 15 models (Organization, User, Skill,
Candidate, CandidateContactLog, Job, Submission, Interview, Offer, Placement,
Activity, AuditLog, File, OrganizationSetting, FeatureFlag) plus every entity
the v171 sandbox holds in localStorage stores (ats_*), the platform-owner
control center, billing, ingestion, sensitive-data vault and monitoring.

Conventions
• ids: 32-hex uuid4 (portable, no pg extensions needed)
• enums: plain strings w/ app-level constants — keeps SQLite dev/test parity;
  CHECK constraints are added for the ones that matter
• tenant isolation: `organization_id` FK on every org-owned table; queries are
  always filtered by the org in the JWT (see app/deps.py) — never client input
"""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class IdMixin:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: uuid4().hex)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=text("CURRENT_TIMESTAMP"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, server_default=text("CURRENT_TIMESTAMP"))


# ---------- tenancy core ----------

class Organization(IdMixin, Base):
    __tablename__ = "organizations"
    name: Mapped[str] = mapped_column(String(200))
    slug: Mapped[str] = mapped_column(String(120), unique=True)
    industry: Mapped[str] = mapped_column(String(120), default="")
    contact_email: Mapped[str] = mapped_column(String(255), default="")
    plan: Mapped[str] = mapped_column(String(40), default="trial")  # trial|starter|growth|scale
    status: Mapped[str] = mapped_column(String(40), default="trialing")  # trialing|active|past_due|suspended|cancelled
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    suspended_reason: Mapped[str] = mapped_column(Text, default="")
    suspended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    feature_overrides: Mapped[dict] = mapped_column(JSON, default=dict)


class User(IdMixin, Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("organization_id", "email", name="uq_org_email"), Index("ix_users_email", "email"))
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"), nullable=True)  # null never for agency users
    email: Mapped[str] = mapped_column(String(255))
    password_hash: Mapped[str] = mapped_column(String(255))  # Argon2id — plaintext never stored
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    phone: Mapped[str] = mapped_column(String(40), default="")
    role: Mapped[str] = mapped_column(String(40), default="recruiter")  # admin|manager|recruiter
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    mfa_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)  # TOTP base32
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PlatformStaff(IdMixin, Base):
    """Explicit allow-list of Platform Owner staff. Access is denied by
    default — a missing record NEVER grants platform privileges."""
    __tablename__ = "platform_staff"
    email: Mapped[str] = mapped_column(String(255), unique=True)
    display_name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(255))
    title: Mapped[str] = mapped_column(String(120), default="owner")  # owner|support|engineering
    mfa_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Role(IdMixin, Base):
    __tablename__ = "roles"
    name: Mapped[str] = mapped_column(String(60), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    permissions: Mapped[list] = mapped_column(JSON, default=list)  # e.g. ["candidate.read","job.write"]
    is_system: Mapped[bool] = mapped_column(Boolean, default=False)


class RefreshToken(IdMixin, Base):
    """Rotation + revocation: one row per issued refresh token. Reuse of a
    revoked token revokes the whole family (stolen-token detection)."""
    __tablename__ = "refresh_tokens"
    __table_args__ = (Index("ix_refresh_jti", "jti", unique=True),)
    user_kind: Mapped[str] = mapped_column(String(20), default="user")  # user|platform
    user_id: Mapped[str] = mapped_column(String(36))
    jti: Mapped[str] = mapped_column(String(36))
    family_id: Mapped[str] = mapped_column(String(36))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    replaced_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    revoked_reason: Mapped[str] = mapped_column(String(120), default="")


class PasswordReset(IdMixin, Base):
    __tablename__ = "password_resets"
    user_kind: Mapped[str] = mapped_column(String(20), default="user")
    user_id: Mapped[str] = mapped_column(String(36))
    token_hash: Mapped[str] = mapped_column(String(64), index=True)  # only sha256 stored
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class LoginAttempt(IdMixin, Base):
    __tablename__ = "login_attempts"
    __table_args__ = (Index("ix_login_email_at", "email", "created_at"),)
    email: Mapped[str] = mapped_column(String(255))
    ip: Mapped[str] = mapped_column(String(64), default="")
    ok: Mapped[bool] = mapped_column(Boolean, default=False)
    reason: Mapped[str] = mapped_column(String(120), default="")


# ---------- staffing domain ----------

class Client(IdMixin, Base):
    __tablename__ = "clients"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    domain: Mapped[str] = mapped_column(String(200), default="")
    industry: Mapped[str] = mapped_column(String(120), default="")
    contact_name: Mapped[str] = mapped_column(String(120), default="")
    contact_email: Mapped[str] = mapped_column(String(255), default="")
    status: Mapped[str] = mapped_column(String(40), default="active")
    coversheet: Mapped[dict] = mapped_column(JSON, default=dict)  # v? coversheet rules
    notes: Mapped[str] = mapped_column(Text, default="")


class Skill(IdMixin, Base):
    __tablename__ = "skills"
    name: Mapped[str] = mapped_column(String(120), unique=True)
    category: Mapped[str] = mapped_column(String(80), default="")


class Candidate(IdMixin, Base):
    __tablename__ = "candidates"
    __table_args__ = (Index("ix_candidates_org", "organization_id"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(255), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    discipline: Mapped[str] = mapped_column(String(120), default="")  # RN, PT, CNA…
    specialty: Mapped[str] = mapped_column(String(120), default="")
    city: Mapped[str] = mapped_column(String(120), default="")
    state: Mapped[str] = mapped_column(String(4), default="")
    status: Mapped[str] = mapped_column(String(40), default="new")  # new|screening|submitted|placed|archived
    recruiter_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_by_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    pay_expectation: Mapped[str] = mapped_column(String(80), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    # encrypted-at-rest sensitive fields — served ONLY through the one-time
    # vault flow (app/routers/sensitive.py); recruiter APIs return masked
    ssn_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    dob_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    # masked values written at submission time — list/read endpoints use ONLY
    # these; full values are never decrypted outside audited platform actions
    ssn_masked: Mapped[str] = mapped_column(String(20), default="")
    dob_masked: Mapped[str] = mapped_column(String(20), default="")
    # recruiter-app profile fields with no dedicated column (availability,
    # certificates, submittal sections, doc expiries, …) — additive JSON bag
    profile_data: Mapped[dict] = mapped_column(JSON, default=dict)


class CandidateSkill(IdMixin, Base):
    __tablename__ = "candidate_skills"
    __table_args__ = (UniqueConstraint("candidate_id", "skill_id", name="uq_candidate_skill"),)
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id"), index=True)
    skill_id: Mapped[str] = mapped_column(ForeignKey("skills.id"))
    level: Mapped[str] = mapped_column(String(40), default="")


class Job(IdMixin, Base):
    __tablename__ = "jobs"
    __table_args__ = (
        Index("ix_jobs_org_client", "organization_id", "client_id"),
        # ARYM ingestion identity: org + client + normalized source Job ID
        UniqueConstraint("organization_id", "client_id", "source_job_key", name="uq_job_source_identity"),
    )
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"))
    title: Mapped[str] = mapped_column(String(250))
    discipline: Mapped[str] = mapped_column(String(120), default="")
    city: Mapped[str] = mapped_column(String(120), default="")
    state: Mapped[str] = mapped_column(String(4), default="")
    status: Mapped[str] = mapped_column(String(40), default="open")  # open|on_hold|closed|needs_review
    posted_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # ORIGINAL — never overwritten by received date
    source: Mapped[str] = mapped_column(String(40), default="manual")  # manual|api|webhook|email|file_feed|excel
    source_job_id: Mapped[str] = mapped_column(String(200), default="")
    source_job_key: Mapped[str] = mapped_column(String(240), default="")  # normalized (org,client,source id)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    pay_rate: Mapped[str] = mapped_column(String(80), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    created_by_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    # ARYM Bench (freelance recruiter network, spec v1): the manager shares an
    # unfilled job with the bench; invited freelancers see ONLY these rows,
    # with a limited field set (title/description/salary band/commission).
    network_visible: Mapped[bool] = mapped_column(Boolean, default=False)
    network_commission: Mapped[str] = mapped_column(String(120), default="")
    # the freelancer-facing pay display ("$2,450/wk gross") — bench jobs show
    # ONLY this (never the internal hourly band) plus the client's notes
    weekly_pay: Mapped[str] = mapped_column(String(80), default="")
    # freelancer market (v178): the gross weekly RANGE the manager publishes
    # when sharing to the market, and the number of freelancer slots the job
    # opens with. Slots left = network_slots − distinct engaged freelancers
    # (computed, never stored, so the count cannot drift). v179: the claim
    # step is gone — a slot is consumed by the freelancer's first submission.
    weekly_pay_min: Mapped[str] = mapped_column(String(80), default="", server_default=text("''"))
    weekly_pay_max: Mapped[str] = mapped_column(String(80), default="", server_default=text("''"))
    network_slots: Mapped[int] = mapped_column(Integer, default=3, server_default=text("3"))
    # freelancer market (v179): the payout promise ("payout kab milega" —
    # mandatory on share) and the point of contact the freelancer sees in the
    # expanded row IN PLACE of any deal sheet (name/phone/email — mandatory).
    market_payout: Mapped[str] = mapped_column(String(120), default="", server_default=text("''"))
    market_poc_name: Mapped[str] = mapped_column(String(120), default="", server_default=text("''"))
    market_poc_phone: Mapped[str] = mapped_column(String(40), default="", server_default=text("''"))
    market_poc_email: Mapped[str] = mapped_column(String(255), default="", server_default=text("''"))


class JobSkill(IdMixin, Base):
    __tablename__ = "job_skills"
    __table_args__ = (UniqueConstraint("job_id", "skill_id", name="uq_job_skill"),)
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"), index=True)
    skill_id: Mapped[str] = mapped_column(ForeignKey("skills.id"))


class JobUpdateHistory(IdMixin, Base):
    __tablename__ = "job_update_history"
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"), index=True)
    ingestion_event_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    changed_fields: Mapped[dict] = mapped_column(JSON, default=dict)  # {"posted_date": ["2026-01-01", null]} — never null→received
    source: Mapped[str] = mapped_column(String(40), default="")


class Submission(IdMixin, Base):
    __tablename__ = "submissions"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id"))
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"))
    recruiter_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="submitted")  # submitted|screening|interviewing|offer|placed|rejected
    pay_rate: Mapped[str] = mapped_column(String(80), default="")
    bill_rate: Mapped[str] = mapped_column(String(80), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    # Frontend workflow state (compat_v1): timeline notes, the deal-sheet
    # snapshot + its audit trail, onboarding / placement / extension flags.
    # Nullable — rows written before this column exist keep working.
    meta: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # ARYM Bench (spec v1): who created the row — the agency (default) or an
    # invited freelance recruiter; split_pct records the fee split (the
    # agency keeps 100 − split). NULL split = no agreement recorded yet.
    # Money moves off-platform; ARYM only keeps the ledger.
    source: Mapped[str] = mapped_column(String(40), default="agency")  # agency|freelancer
    split_pct: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)


class Interview(IdMixin, Base):
    __tablename__ = "interviews"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    submission_id: Mapped[str] = mapped_column(ForeignKey("submissions.id"))
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    mode: Mapped[str] = mapped_column(String(40), default="phone")
    outcome: Mapped[str] = mapped_column(String(40), default="pending")
    notes: Mapped[str] = mapped_column(Text, default="")


class Offer(IdMixin, Base):
    __tablename__ = "offers"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    submission_id: Mapped[str] = mapped_column(ForeignKey("submissions.id"))
    bill_rate: Mapped[str] = mapped_column(String(80), default="")
    pay_rate: Mapped[str] = mapped_column(String(80), default="")
    status: Mapped[str] = mapped_column(String(40), default="sent")  # sent|accepted|declined|expired


class Placement(IdMixin, Base):
    __tablename__ = "placements"
    __table_args__ = (Index("ix_placements_org", "organization_id"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    submission_id: Mapped[str] = mapped_column(ForeignKey("submissions.id"))
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id"))
    job_id: Mapped[str] = mapped_column(ForeignKey("jobs.id"))
    client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"))
    start_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    pay_rate: Mapped[str] = mapped_column(String(80), default="")
    bill_rate: Mapped[str] = mapped_column(String(80), default="")
    status: Mapped[str] = mapped_column(String(40), default="active")  # active|completed|ended
    gross_profit: Mapped[float] = mapped_column(Numeric(12, 2), default=0)  # weekly GP


class CandidateContactLog(IdMixin, Base):
    __tablename__ = "candidate_contact_logs"
    __table_args__ = (Index("ix_contact_logs_candidate", "candidate_id"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id"))
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    kind: Mapped[str] = mapped_column(String(20), default="call")  # call|email|sms|note
    body: Mapped[str] = mapped_column(Text, default="")


class DealSheet(IdMixin, Base):
    __tablename__ = "deal_sheets"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    client_id: Mapped[str | None] = mapped_column(ForeignKey("clients.id"), nullable=True)
    title: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(40), default="draft")  # draft|sent|won|lost
    terms: Mapped[dict] = mapped_column(JSON, default=dict)  # margins, hours, coversheet terms
    gross_profit: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    placement_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # optional link once won


class Activity(IdMixin, Base):
    __tablename__ = "activities"
    __table_args__ = (Index("ix_activities_org_time", "organization_id", "created_at"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    actor_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    kind: Mapped[str] = mapped_column(String(80))  # candidate.created, submission.moved, note.added…
    summary: Mapped[str] = mapped_column(String(400), default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class AuditLog(IdMixin, Base):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_org_time", "organization_id", "created_at"),)
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"), nullable=True)  # null = platform-level
    actor: Mapped[str] = mapped_column(String(200), default="system")
    action: Mapped[str] = mapped_column(String(120))
    target: Mapped[str] = mapped_column(String(200), default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)
    request_id: Mapped[str] = mapped_column(String(64), default="")


class FileRecord(IdMixin, Base):
    """Metadata only — bytes live in PRIVATE object storage (R2). Keys are
    org-scoped: {organization_id}/{kind}/{uuid}-{safe_name}."""
    __tablename__ = "files"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    uploader_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    kind: Mapped[str] = mapped_column(String(40), default="resume")  # resume|document|credential|deal_sheet|support
    candidate_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    filename: Mapped[str] = mapped_column(String(255))  # sanitized
    storage_key: Mapped[str] = mapped_column(String(500), unique=True)
    content_type: Mapped[str] = mapped_column(String(120), default="")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    scan_status: Mapped[str] = mapped_column(String(40), default="pending")  # pending|clean|infected
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OrganizationSetting(IdMixin, Base):
    __tablename__ = "organization_settings"
    __table_args__ = (UniqueConstraint("organization_id", "key", name="uq_org_setting"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    key: Mapped[str] = mapped_column(String(120))
    value: Mapped[dict] = mapped_column(JSON, default=dict)


class FeatureFlag(IdMixin, Base):
    __tablename__ = "feature_flags"
    key: Mapped[str] = mapped_column(String(120), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    default_enabled: Mapped[bool] = mapped_column(Boolean, default=False)


class OrganizationFeatureFlag(IdMixin, Base):
    __tablename__ = "organization_feature_flags"
    __table_args__ = (UniqueConstraint("organization_id", "flag_key", name="uq_org_flag"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    flag_key: Mapped[str] = mapped_column(String(120))
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)


# ---------- ingestion (Phase 6) ----------

class Integration(IdMixin, Base):
    __tablename__ = "integrations"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    client_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    kind: Mapped[str] = mapped_column(String(40), default="api")  # api|webhook|email|file_feed
    name: Mapped[str] = mapped_column(String(120), default="")
    status: Mapped[str] = mapped_column(String(40), default="inactive")  # active|inactive|error
    config: Mapped[dict] = mapped_column(JSON, default=dict)  # NEVER contains secrets in plaintext — provider refs only
    last_health_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_health_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)


class IngestionEvent(IdMixin, Base):
    """Durable webhook/feed event store — signature-verified, idempotent
    (dedupe on org+source+external id), retry/DLQ state machine."""
    __tablename__ = "ingestion_events"
    __table_args__ = (
        Index("ix_ingest_dedupe", "organization_id", "source", "external_event_id", unique=True),
        Index("ix_ingest_status", "status", "created_at"),
    )
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    source: Mapped[str] = mapped_column(String(40))  # api|webhook|email|file_feed
    external_event_id: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(40), default="job_snapshot")
    signature_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(40), default="received")  # received|processing|processed|failed|dead|replayed
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)
    next_retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="")
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class IngestionImportRun(IdMixin, Base):
    __tablename__ = "ingestion_import_runs"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    event_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    trigger: Mapped[str] = mapped_column(String(40), default="webhook")  # webhook|email|file_feed|excel|manual
    jobs_created: Mapped[int] = mapped_column(Integer, default=0)
    jobs_updated: Mapped[int] = mapped_column(Integer, default=0)
    jobs_review: Mapped[int] = mapped_column(Integer, default=0)  # ambiguous identity → needs_review
    items_failed: Mapped[list] = mapped_column(JSON, default=list)  # partial failures isolated, w/ reason
    posted_date_preserved: Mapped[bool] = mapped_column(Boolean, default=True)


# ---------- billing (Phase 8) ----------

class PricingVersion(IdMixin, Base):
    """Historical price preservation: invoices copy the version, never the live price."""
    __tablename__ = "pricing_versions"
    __table_args__ = (UniqueConstraint("plan", "version", name="uq_plan_version"),)
    plan: Mapped[str] = mapped_column(String(40))  # starter|growth|scale
    version: Mapped[str] = mapped_column(String(40))  # 2026-Q1 etc.
    monthly_amount: Mapped[float] = mapped_column(Numeric(10, 2))
    annual_amount: Mapped[float] = mapped_column(Numeric(10, 2))
    effective_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Subscription(IdMixin, Base):
    __tablename__ = "subscriptions"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    plan: Mapped[str] = mapped_column(String(40), default="trial")
    cycle: Mapped[str] = mapped_column(String(20), default="monthly")  # monthly|annual
    status: Mapped[str] = mapped_column(String(40), default="trialing")  # trialing|active|past_due|canceled
    provider: Mapped[str] = mapped_column(String(40), default="")  # stripe / "" in sandbox
    provider_subscription_id: Mapped[str] = mapped_column(String(120), default="")
    pricing_version: Mapped[str] = mapped_column(String(40), default="")
    current_period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False)


class Invoice(IdMixin, Base):
    __tablename__ = "invoices"
    __table_args__ = (Index("ix_invoices_org", "organization_id"), UniqueConstraint("provider_invoice_id"))
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    subscription_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    number: Mapped[str] = mapped_column(String(40))
    amount: Mapped[float] = mapped_column(Numeric(10, 2))
    currency: Mapped[str] = mapped_column(String(8), default="usd")
    status: Mapped[str] = mapped_column(String(40), default="issued")  # issued|paid|void|uncollectible
    period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    pricing_version: Mapped[str] = mapped_column(String(40), default="")  # frozen price provenance
    provider: Mapped[str] = mapped_column(String(40), default="")
    provider_invoice_id: Mapped[str] = mapped_column(String(120), default="")
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Payment(IdMixin, Base):
    """Charges AND refunds (kind) — one row per provider event, idempotent on
    provider_payment_id."""
    __tablename__ = "payments"
    __table_args__ = (Index("ix_payments_provider", "provider_payment_id", unique=True),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    invoice_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    kind: Mapped[str] = mapped_column(String(20), default="charge")  # charge|refund
    amount: Mapped[float] = mapped_column(Numeric(10, 2))
    currency: Mapped[str] = mapped_column(String(8), default="usd")
    status: Mapped[str] = mapped_column(String(40), default="succeeded")  # succeeded|failed
    provider: Mapped[str] = mapped_column(String(40), default="")
    provider_payment_id: Mapped[str] = mapped_column(String(120), default="")
    provider_event_id: Mapped[str] = mapped_column(String(120), default="")
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BillingWebhookEvent(IdMixin, Base):
    """Every provider webhook — signature-verified, processed exactly once."""
    __tablename__ = "billing_webhook_events"
    __table_args__ = (Index("ix_billing_wh_dedupe", "provider", "external_event_id", unique=True),)
    provider: Mapped[str] = mapped_column(String(40))
    external_event_id: Mapped[str] = mapped_column(String(200))
    event_type: Mapped[str] = mapped_column(String(120), default="")
    signature_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(40), default="received")  # received|processed|failed|skipped
    error: Mapped[str] = mapped_column(Text, default="")


# ---------- platform owner control center (Phase 9/11) ----------

class SupportTicket(IdMixin, Base):
    __tablename__ = "support_tickets"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    created_by_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    subject: Mapped[str] = mapped_column(String(250))
    body: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(40), default="open")  # open|pending|resolved|closed
    priority: Mapped[str] = mapped_column(String(20), default="normal")  # low|normal|high|urgent
    assigned_to: Mapped[str | None] = mapped_column(String(36), nullable=True)  # platform_staff.id


class SupportMessage(IdMixin, Base):
    __tablename__ = "support_messages"
    ticket_id: Mapped[str] = mapped_column(ForeignKey("support_tickets.id"), index=True)
    author_kind: Mapped[str] = mapped_column(String(20))  # org|platform
    author_name: Mapped[str] = mapped_column(String(200), default="")
    body: Mapped[str] = mapped_column(Text)
    attachment_file_id: Mapped[str | None] = mapped_column(String(36), nullable=True)


class CrashReport(IdMixin, Base):
    """Frontend crash reports (v170 ledger, server-persisted) + backend
    exceptions forwarded by monitoring — severity from Phase 10."""
    __tablename__ = "crash_reports"
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"), nullable=True, index=True)
    page: Mapped[str] = mapped_column(String(200), default="")
    message: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(40), default="frontend")  # frontend|backend|worker
    severity: Mapped[str] = mapped_column(String(20), default="error")  # error|critical
    request_id: Mapped[str] = mapped_column(String(64), default="")
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PlatformCost(IdMixin, Base):
    """Phase 11 — real infrastructure/cost ledger. data_source separates
    provider-reported actuals from imports, manual entries and estimates —
    estimates are NEVER rendered as invoices (same rule as the v169 cost book)."""
    __tablename__ = "platform_costs"
    __table_args__ = (CheckConstraint("data_source IN ('provider_reported','imported','manual','estimated')", name="ck_cost_source"),)
    category: Mapped[str] = mapped_column(String(40))  # hosting|database|storage|email|sms|ai|monitoring|payments|other
    provider: Mapped[str] = mapped_column(String(80), default="")
    description: Mapped[str] = mapped_column(String(300), default="")
    amount: Mapped[float] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(8), default="usd")
    period: Mapped[str] = mapped_column(String(20))  # 2026-11
    data_source: Mapped[str] = mapped_column(String(30), default="manual")
    source_ref: Mapped[str] = mapped_column(String(200), default="")  # invoice id / import file / note
    created_by: Mapped[str] = mapped_column(String(200), default="system")


class PlatformAnnouncement(IdMixin, Base):
    """v171 feature, server-owned now: audience (all|admins|org) + schedule."""
    __tablename__ = "platform_announcements"
    __table_args__ = (CheckConstraint("audience IN ('all','admins','org')", name="ck_ann_audience"),)
    message: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(String(10), default="all")
    organization_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # when audience=org
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[str] = mapped_column(String(200), default="")


class OrgNote(IdMixin, Base):
    __tablename__ = "org_notes"
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20), default="note")  # note|announcement
    text: Mapped[str] = mapped_column(Text)
    author: Mapped[str] = mapped_column(String(200), default="")


class PlatformSetting(IdMixin, Base):
    __tablename__ = "platform_settings"
    key: Mapped[str] = mapped_column(String(120), unique=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)  # allow_new_signups, default_plan, maintenance_mode+message


# ---------- monitoring & usage (Phase 10/11/7) ----------

class PlatformAnalyticsEvent(IdMixin, Base):
    __tablename__ = "platform_analytics_events"
    __table_args__ = (Index("ix_pae_name_time", "name", "created_at"),)
    name: Mapped[str] = mapped_column(String(120))
    organization_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    props: Mapped[dict] = mapped_column(JSON, default=dict)


class SystemHealthEvent(IdMixin, Base):
    __tablename__ = "system_health_events"
    __table_args__ = (Index("ix_she_severity", "severity", "created_at"),)
    component: Mapped[str] = mapped_column(String(80))  # api|worker|db|redis|storage|email|sms|ai
    severity: Mapped[str] = mapped_column(String(20))  # info|warning|error|critical
    message: Mapped[str] = mapped_column(Text)
    request_id: Mapped[str] = mapped_column(String(64), default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class OutboundMessage(IdMixin, Base):
    """Email/SMS usage + delivery log (provider callbacks update status)."""
    __tablename__ = "outbound_messages"
    __table_args__ = (CheckConstraint("channel IN ('email','sms')", name="ck_obm_channel"),)
    organization_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    channel: Mapped[str] = mapped_column(String(10))
    purpose: Mapped[str] = mapped_column(String(80), default="")  # invite|password_reset|support_reply|notification|ingestion|otp_out
    to_address: Mapped[str] = mapped_column(String(255))
    provider_message_id: Mapped[str] = mapped_column(String(120), default="")
    status: Mapped[str] = mapped_column(String(40), default="queued")  # queued|sent|delivered|failed|bounced|opted_out
    body_preview: Mapped[str] = mapped_column(String(300), default="")  # redacted — no secrets
    cost_amount: Mapped[float] = mapped_column(Numeric(10, 4), default=0)  # provider-reported where available


class AiUsageEvent(IdMixin, Base):
    __tablename__ = "ai_usage_events"
    organization_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    feature: Mapped[str] = mapped_column(String(80))  # job_match|summary|jd_parse…
    model: Mapped[str] = mapped_column(String(80), default="")
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_estimate: Mapped[float] = mapped_column(Numeric(10, 4), default=0)  # estimate — flagged as such
    ok: Mapped[bool] = mapped_column(Boolean, default=True)
    error: Mapped[str] = mapped_column(String(300), default="")


# ---------- sensitive-data vault (Phase 4) ----------

class SensitiveRequest(IdMixin, Base):
    """Server-side one-time SSN/DOB capture links — replaces the v80
    localStorage flow. Only sha256(token) is stored; single use; short TTL."""
    __tablename__ = "sensitive_requests"
    __table_args__ = (Index("ix_sr_token", "token_hash", unique=True),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    candidate_id: Mapped[str] = mapped_column(ForeignKey("candidates.id"))
    created_by_id: Mapped[str] = mapped_column(String(36))  # recruiter who generated — audited
    token_hash: Mapped[str] = mapped_column(String(64))
    purpose: Mapped[str] = mapped_column(String(40), default="ssn_dob")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_ip: Mapped[str] = mapped_column(String(64), default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|completed|expired|revoked


class Freelancer(IdMixin, Base):
    """freelancer-unit — the external-recruiter bench pool (a4f9b2c3d7e1).

    Org-scoped like every other tenant row; lifecycle: active | paused |
    offboarded. Hand-matched to the migration so CI's parity autogenerate
    comes back empty.
    """
    __tablename__ = "freelancers"
    __table_args__ = (
        Index("ix_freelancers_organization_id", "organization_id"),
        Index("ix_freelancers_org_status", "organization_id", "status"),
    )
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(255), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    discipline: Mapped[str] = mapped_column(String(120), default="")
    city: Mapped[str] = mapped_column(String(120), default="")
    state: Mapped[str] = mapped_column(String(4), default="")
    hourly_rate: Mapped[str] = mapped_column(String(80), default="")
    status: Mapped[str] = mapped_column(String(40), default="active")
    notes: Mapped[str] = mapped_column(Text, default="")
    created_by_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class FreelancerProfile(IdMixin, Base):
    """freelancer-market (v178) — the agency's record on a freelancer USER:
    payment status (the verified badge) and the agency name shown alongside
    their submissions. Owner's rule: pay karta hai → agency naam + verified."""
    __tablename__ = "freelancer_profiles"
    __table_args__ = (
        Index("ix_freelancer_profiles_org_user", "organization_id", "user_id"),
        UniqueConstraint("organization_id", "user_id", name="uq_freelancer_profile"),
    )
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    agency_name: Mapped[str] = mapped_column(String(200), default="")
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payment_note: Mapped[str] = mapped_column(String(200), default="")
    # v181 — the freelancer's own Settings: where the money lands (JSON:
    # method / holder / account / notes) + the profile photo (a resized
    # JPEG data URL). Written ONLY by the freelancer via /network/my-settings;
    # the agency's mark-paid fields above stay manager-controlled.
    payout_details: Mapped[str] = mapped_column(String(500), default="")
    photo: Mapped[str | None] = mapped_column(Text, nullable=True)


class SensitiveAccessLog(IdMixin, Base):
    __tablename__ = "sensitive_access_logs"
    __table_args__ = (Index("ix_sal_candidate", "candidate_id"),)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    candidate_id: Mapped[str] = mapped_column(String(36))
    actor: Mapped[str] = mapped_column(String(200))
    action: Mapped[str] = mapped_column(String(80))  # link_created|submitted|viewed_masked|decrypted_admin
    field: Mapped[str] = mapped_column(String(20), default="")  # ssn|dob
    request_id: Mapped[str] = mapped_column(String(64), default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)
