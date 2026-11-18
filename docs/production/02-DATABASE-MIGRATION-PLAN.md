# Phase 2 — Database & Migration Plan (PostgreSQL production schema)

State: **implemented** — `backend/app/models.py` (47 tables, SQLAlchemy 2) + Alembic migration `551dec1a8d9d_initial_production_schema`, executed successfully against a clean database (SQLite runtime; PostgreSQL execution is wired in CI with a `postgres:16` service). Schema parity check (`alembic revision --autogenerate` on a fresh migrated DB) produced **no drift**.

## Entity coverage (Phase 2 checklist → tables)

| Required entity | Table(s) |
|---|---|
| Organizations | `organizations` |
| Users | `users` (Argon2id hashes, MFA fields) |
| Roles & permissions | `roles` (+ fixed server-side role checks) |
| Candidates | `candidates` (+ encrypted SSN/DOB + masked mirrors) |
| Jobs | `jobs` (+ `job_update_history`) |
| Submissions | `submissions` |
| Interviews / Offers / Placements | `interviews`, `offers`, `placements` |
| Activities | `activities` |
| Audit logs | `audit_logs` (+ `login_attempts`) |
| Files | `files` (metadata; bytes in private R2) |
| Candidate contact logs | `candidate_contact_logs` |
| Skills / candidate skills / job skills | `skills`, `candidate_skills`, `job_skills` |
| Organization settings | `organization_settings` |
| Feature flags / org flags | `feature_flags`, `organization_feature_flags` |
| Deal Sheets | `deal_sheets` |
| Client data | `clients` |
| Integrations | `integrations` |
| Ingestion events | `ingestion_events`, `ingestion_import_runs` |
| Subscription & billing | `subscriptions`, `pricing_versions`, `invoices`, `payments`, `billing_webhook_events` |
| Super Admin data | `platform_staff`, `platform_settings`, `platform_costs`, `platform_announcements`, `org_notes`, `support_tickets`, `support_messages`, `crash_reports` |
| Platform analytics | `platform_analytics_events` |
| System monitoring | `system_health_events`, `outbound_messages`, `ai_usage_events` |
| Sensitive vault | `sensitive_requests`, `sensitive_access_logs` |
| Auth security | `refresh_tokens`, `password_resets` |

## Isolation, integrity, performance

- **Tenant isolation**: `organization_id` FK on every org-owned table; ALL queries filter by the org embedded in the verified JWT (`app/deps.org_scope`) — client-supplied org parameters are rejected (404). Platform staff have no implicit org access (`platform_staff` allow-list).
- **Constraints**: `uq_org_email` (users), `uq_job_source_identity` (org+client+normalized source Job ID — the ingestion identity), unique dedupe indexes on ingestion events `(org, source, external_event_id)` and billing webhooks `(provider, external_event_id)` (idempotency enforced at the DB layer), unique `refresh_tokens.jti`, `files.storage_key` unique, CHECK constraints on enums that matter (`data_source`, `audience`, `channel`).
- **Indexes** on org_id FKs and hot filters (`ix_candidates_org`, `ix_jobs_org_client`, `ix_activities_org_time`, `ix_audit_org_time`, `ix_ingest_status`, …).
- **Pagination**: enforced server-side (page ≥ 1, page_size ≤ 100 — tested).
- **Transactions**: per-request commit/rollback in `get_db`; ingestion uses per-item commits so a partial failure never aborts the batch; billing webhooks process in a transaction with handler errors captured on the event row.
- **Timestamps**: single `IdMixin` (`created_at`/`updated_at`, UTC); comparisons go through `timeutil.as_aware` (SQLite round-trips drop tzinfo; PostgreSQL `timestamptz` is native).

## Migration policy

1. **Never** `db.push`/autogenerate-apply against production. Workflow: edit `models.py` → `alembic revision --autogenerate` (local) → review the generated migration → commit → CI applies it to staging → prod applies during a maintenance window with a fresh backup taken first.
2. **Rollback**: `alembic downgrade -1` (single step, documented in RUNBOOK); destructive column drops are always split into separate later migrations (expand → migrate → contract).
3. **SQLite→PostgreSQL data migration**: there is **no legacy customer data** (the product has never run server-side). For staging demo data only, an ETL path exists: the sandbox `ats_*` localStorage exports map onto the same entities — provided as `backend/scripts/sandbox_export_to_pg.py`-style manual import when needed. Production databases are never seeded from sandbox state.

## Backup & restore (paired with RUNBOOK)

- Nightly managed-PG snapshot + `pg_dump -Fc` to the backup bucket (retention 30 days); weekly base backup.
- Restore drill: spin a scratch instance, `pg_restore`, run `/health/ready` + smoke queries, document duration. RPO ≤ 24 h, RTO target ≤ 2 h.
