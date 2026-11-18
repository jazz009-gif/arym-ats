# Phase 13 — Deployment Architecture & Procedures

> Nothing in this delivery was deployed, charged, or sent to any live service. These are the prepared procedures; the owner executes them with their own accounts.

## Domains

| Host | Purpose | Serves |
|---|---|---|
| `yourats.com` | marketing site | static |
| `app.yourats.com` | agency application | Next.js (frontend calls `api.yourats.com`) |
| `admin.yourats.com` | Platform Owner console | same Next.js bundle; platform routes + platform auth |
| `api.yourats.com` | backend API | FastAPI + Celery workers behind LB |

## Environments

1. **Local** — Next.js with the sandbox mock (`NEXT_PUBLIC_API_BASE_URL` empty) and/or FastAPI with SQLite (`ENV=local`). Sandbox and production data planes are separate by construction.
2. **Staging** — full stack with test provider keys, `BILLING_SANDBOX=true`, synthetic data only.
3. **Production** — full stack, live keys, `ENV=production` (fail-fast boot), `BILLING_SANDBOX=false`, Sentry on.

## Services

| Component | Options (owner's choice) | Notes |
|---|---|---|
| Frontend | Vercel, or container on Fly/Railway/ECS | `bun run build` (standalone output) |
| FastAPI | 2+ containers behind LB (Fly/Railway/ECS/VM+gunicorn+uvicorn workers) | `uvicorn app.main:app --host 0.0.0.0 --port 8000` |
| Celery worker | separate container(s), same image | `celery -A app.worker.celery_app worker -Q arym -c 4` |
| PostgreSQL | managed (Neon/RDS/Cloud SQL) | private networking, PITR enabled |
| Redis | managed | Celery broker + shared rate-limit store |
| Object storage | Cloudflare R2 bucket, private | signed-URL only; no public reads |
| Email/SMS/AI/Payments/Errors | Resend / Twilio / Groq / Stripe / Sentry | see 05-ACCOUNT-SETUP-CHECKLIST.md |

## Staging deployment procedure

1. Provision PG + Redis; note the connection strings.
2. Create the private R2 bucket + API token (Object Read & Write on that bucket only).
3. Load `.env` values into the host's secret manager from `.env.example` names (never commit).
4. Deploy backend image → run `alembic upgrade head` → `GET /health/ready` must return `{"status":"ok","checks":{"database":true,...}}`.
5. Deploy worker container; verify it consumes the `arym` queue.
6. Deploy frontend with `NEXT_PUBLIC_API_BASE_URL=https://api.staging.yourats.com`.
7. Create the first Platform Owner (see below) and run the smoke checklist (login → candidates → sensitive link → webhook dry-run).

### First Platform Owner setup

`backend/app/bootstrap_platform_owner.py` (run once, server-side only):

```
python -m app.bootstrap_platform_owner --email owner@yourats.com
```

It creates the single `platform_staff` row from an interactive password prompt (Argon2id) and enforces MFA enrollment on first login. Agency users can never reach platform routes; platform privileges require this explicit row (deny by default — tested).

## Production checklist (gated on owner approval)

- [ ] Domain DNS: A/CNAME per host table above; HTTPS certificates (auto via host or CF)
- [ ] Secrets loaded from the secret manager (`ENV=production`, 32+ byte keys, provider keys)
- [ ] `alembic upgrade head` against prod PG (backup taken first)
- [ ] CORS allowlist = the four production hosts only
- [ ] Sentry DSN live; alert routing configured
- [ ] Stripe: live keys + webhook endpoint `POST /billing/webhook` with `PAYMENT_WEBHOOK_SECRET` rotated for prod
- [ ] Ingestion partners: webhook URL `POST /ingest/webhook` + per-partner secret in `INGESTION_WEBHOOK_SECRET`
- [ ] Verified sender domain (SPF/DKIM/DMARC) + Twilio toll-free verification
- [ ] Smoke: login, candidate create, file upload/download (signed URL), sensitive link submit, job webhook idempotency, invoice.paid webhook, platform suspend/reactivate
- [ ] Backups enabled + first restore drill scheduled
- [ ] `docs/production/04-RUNBOOK.md` handed to the on-call owner
