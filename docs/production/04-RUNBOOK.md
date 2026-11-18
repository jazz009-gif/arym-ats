# Phase 13 — Production Runbook (backup · restore · rollback · incidents)

## Daily operations

- **Health**: `GET /api/health/live` (process) and `GET /api/health/ready` (DB/Redis/storage booleans). Alert when `ready` is `degraded` for 2+ minutes.
- **Queues**: dead-letter review — `GET /api/ingest/events?status_filter=dead` (platform staff). Replay per event: `POST /api/ingest/events/{id}/replay`.
- **Billing exceptions**: failed payments land org in `past_due` automatically; dunning uses the sandbox-era rule set (auto-suspend after the grace period — platform suspends manually in this phase, automation is server-side state only).

## Backup

- Managed PG: nightly snapshot + PITR (provider console).
- Explicit dump: `pg_dump -Fc "$DATABASE_URL" > arym_$(date +%F).dump` → upload to the backup bucket.
- Verify weekly: restore the latest dump into a scratch database, run `/health/ready` against it, record the duration in the incident log.

## Restore procedure

1. Freeze writes (maintenance banner ON via Platform Settings — org consoles show it; that's the v169 feature, server-owned now).
2. Provision scratch PG → `pg_restore -d "$SCRATCH_URL" arym_YYYY-MM-DD.dump`.
3. Validate: row counts on `organizations/users/candidates/invoices`, `/health/ready`, one login per org.
4. Cut over: point `DATABASE_URL` (or DNS) at the restored instance; unfreeze; postmortem entry.

## Rollback procedure

- **App (backend)**: redeploy the previous container image tag. Migrations are forward-only; if the release shipped a migration, run `alembic downgrade -1` BEFORE redeploying (only for additive migrations; data-migrating releases deploy with expand/contract so no downgrade is needed).
- **Frontend**: redeploy previous build; the API contract is versioned by the mock-derived contracts, so front/back deploys are independent.
- **Schema drift guard**: CI fails when `models.py` drifts from migrations (parity step in `.github/workflows/ci.yml`).

## Incident response guide

1. **Detect** — Sentry alert / health check / crash report (`crash_reports`, severity critical = unhandled backend exception with request_id).
2. **Triage** — pull the `request_id` from the client report → structured logs (`rid=…`) → the failing span.
3. **Contain** — suspend an org (platform route) for abusive/compromised tenants; flip maintenance banner for platform-wide incidents; rotate `INGESTION_WEBHOOK_SECRET`/`PAYMENT_WEBHOOK_SECRET` if signatures leak.
4. **Communicate** — platform announcement (audience=all or org) from the owner console; support ticket replies for the affected org.
5. **Eradicate/Recover** — fix, redeploy, replay DLQ events, verify with smoke tests.
6. **Learn** — postmortem entry appended to this runbook with timeline + request_ids (never customer PII).

## Suspected data breach (SSN/DOB scope)

1. Rotate `SENSITIVE_DATA_KEY` — encrypted fields become unreadable until re-keyed (re-key script re-encrypts from an admin-only audited read; **beware**: this is the break-glass path, every read is logged in `sensitive_access_logs`).
2. Pull `sensitive_access_logs` + `audit_logs` for the window; identify scope by `request_id`.
3. Notify counsel — assess breach-notification obligations (US state laws; HIPAA only if a covered-entity/BAA relationship exists — see assessment doc §8).
