# 11 — Deployment Blockers (release-candidate, 14-Dec-2026)

What stands between this RC and a running production deployment. Ordered; nothing here is code —
it is all owner-side accounts/decisions, plus the two verification gates this sandbox cannot run.

## A. Hard blockers (must exist before first deploy)

| # | Blocker | Why | Action |
|---|---------|-----|--------|
| D1 | **PostgreSQL decision: Supabase-managed vs VPS-local Postgres** | `docker-compose.yml` ships a `postgres:16` container (fine for a single VPS); a managed PG (Supabase) removes backup/restore burden but adds connection-URL + pooling config | If Supabase: set `DATABASE_URL` to the Supabase pooler URL, skip the compose `db` service, keep `alembic upgrade head` as a deploy step. If VPS-local: keep compose as-is + the pg_dump cron from `docs/DEPLOY_HOSTINGER_VPS.md` |
| D2 | **CI green run on the RC** | The RC's backend tests now run on real PostgreSQL in CI; until one run is green, "tested" is a local claim only | Merge order in report 09 §3 → push corrections → watch the Checks tab |
| D3 | **Docker image build** | This sandbox has no docker daemon — `docker compose build` (frontend standalone + backend image) is UNVERIFIED | First run on the VPS; expected clean because the Dockerfile paths (`npm ci`, `npm run build`, uvicorn) match what was verified locally, but treat the first build as the proof |
| D4 | **Secrets** | `SECRET_KEY`, `SENSITIVE_DATA_KEY`, `POSTGRES_PASSWORD`, `INGESTION_WEBHOOK_SECRET` must be 32+ random chars, never committed | `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` per secret; store in a password manager; `.env.production` chmod 600 (template: `.env.production.example`) |
| D5 | **TLS + domain** | CORS allowlist needs the exact origin; the app refuses boot without it in production | Domain → Cloudflare → origin cert or Caddy/nginx TLS (both configs exist; pick ONE, do not run both) |

## B. Soft blockers (needed within days of go-live)

| # | Item | Notes |
|---|------|-------|
| D6 | **Resend** (transactional email) | `RESEND_API_KEY` + `EMAIL_FROM`; app degrades gracefully without it, but freelancer invites currently hand over a one-time password OUT of band (v1 design) |
| D7 | **Sentry** | `SENTRY_DSN` — the unhandled-exception hook + frontend crash ledger already wire it up |
| D8 | **Cloudflare R2** (candidate documents) | `R2_*` vars; `/health/ready` reports configured state; storage stays optional |
| D9 | **Backups + restore drill** | pg_dump cron (day-1 requirement) + one staging restore before real data |
| D10 | **Uptime monitor on `/health/ready`** | Must expect HTTP 503-on-degraded semantics now (report 10 S3) — configure the monitor to alert on non-200 |

## C. Cost snapshot (first month, rupee-denominated decisions only)

- Hostinger VPS KVM 2 class: entry tier (~Rs 500-700/mo range) — check current pricing at
  purchase time; do not buy before CI is green (docs/08's money rule stands).
- Domain .com: ~Rs 900-1,000 first year. Cloudflare: free tier. Supabase: free tier covers a
  pilot DB (500 MB). Resend: free tier (3k emails/mo). Sentry: free tier. R2: free tier (10 GB).
- Total cash commitment before first deploy: **~Rs 1,400-1,700** (VPS + domain). Everything else
  starts on free tiers.

## D. Deploy sequence (condensed — full runbook: `docs/DEPLOY_HOSTINGER_VPS.md`)

1. VPS init (user, ufw, apt upgrade) → Docker or bare-metal path.
2. `cp .env.production.example .env.production` → fill D4 secrets + CORS origin.
3. `docker compose build` (gate D3) → `docker compose run --rm backend alembic upgrade head`.
4. `docker compose up -d` → `curl 127.0.0.1:8000/health/ready` shows `"database":true`.
5. TLS via Caddy or nginx+certbot → browser smoke: login (seed accounts are DEV-only — create
   the first real org via registration; never run `seed_dev.py` in production).
6. Enable backup cron + monitoring (D9, D10).
