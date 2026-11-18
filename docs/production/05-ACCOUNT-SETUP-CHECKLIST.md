# Phase 15 — Provider Account Setup Checklist (owner-run; no credentials invented)

> Every item below is created/owned by the Platform Owner. Secrets go ONLY into the hosting secret manager (never into git, never into chat). "Test" steps use the documented endpoints — an integration is only claimed live after its authenticated health check succeeds.

## 1. PostgreSQL (required)
- Account: any managed provider (Neon, AWS RDS, Cloud SQL)
- Feature: all business data (47 tables)
- Configure: `DATABASE_URL` in secret manager; create DB `arym`
- Verify: `alembic upgrade head` then `GET /health/ready` → `database: true`
- Rotate: provider rotation + redeploy (password change is zero-downtime on most providers)

## 2. Redis (required in production)
- Account: managed Redis (Upstash, ElastiCache, Railway)
- Feature: Celery broker, shared login rate-limiting
- Configure: `REDIS_URL`
- Verify: worker container starts; `/health/ready` → `redis: true`

## 3. Cloudflare R2 (required)
- Signup: https://dash.cloudflare.com → R2
- Feature: private file storage (resumes, credentials, deal-sheet attachments)
- Setup: create bucket `arym-prod-files` → **keep private** → API token with Object Read & Write scoped to this bucket only
- Configure: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`
- Verify: request-upload → presigned PUT → request-download → signed GET opens; unsigned public URL must 403
- Rotate: new token → update secret → revoke old
- Paid plan may be required beyond the free tier (10 GB)

## 4. Resend — transactional email
- Signup: https://resend.com
- Feature: invitations, password resets, support replies, notifications
- Setup: add + verify sending domain → add DNS records (SPF, DKIM, DMARC) at the DNS provider → create API key
- Configure: `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `no-reply@yourats.com`)
- Verify: password-reset request delivers to your inbox; headers show `spf=pass dkim=pass dmarc=pass`
- Rotate: new key → secret manager → revoke old

## 5. Twilio — SMS
- Signup: https://www.twilio.com (business verification + toll-free/number registration may be required in the US — start early)
- Feature: recruiter SMS touches, delivery tracking, opt-out (STOP)
- Configure: `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
- Verify: send one message to your own phone; check `outbound_messages.status` updates via callback
- Rotate: console rotation → secret manager

## 6. Groq — AI
- Signup: https://console.groq.com
- Feature: AI features (summaries/matching) through the provider-agnostic interface
- Configure: `GROQ_API_KEY` (server-only)
- Verify: an AI feature call returns content and an `ai_usage_events` row; usage dashboard matches counts
- Cost: per-token pricing — usage is logged as **estimates** until a provider billing API supplies actuals

## 7. Stripe — payments (business eligibility first)
- Signup: https://stripe.com (business verification; confirm the staffing-marketplace use case is approved for the account)
- Feature: subscriptions, invoices, refunds, dunning
- Setup: products/prices for plans (starter/growth/scale, monthly+annual) → webhook endpoint `https://api.yourats.com/billing/webhook` → copy the signing secret → events: `invoice.paid`, `invoice.payment_failed`, `subscription.updated`, `subscription.created`, `refund.created`
- Configure: `PAYMENT_PROVIDER=stripe`, `PAYMENT_PROVIDER_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `BILLING_SANDBOX=false`
- Verify: test-mode card payment → invoice paid via signed webhook (idempotent: replaying the event is a no-op) → then live mode
- Fees: standard Stripe pricing applies (not estimated here — see provider pricing page)

## 8. Sentry — error monitoring
- Signup: https://sentry.io
- Feature: frontend + backend + worker exception capture, grouping, alerts
- Configure: `SENTRY_DSN` (backend) + DSN in the frontend env (public DSN is safe to expose)
- Verify: trigger a test exception → group appears → alert notification fires

## Standing rules
- No real charges, emails, or SMS during verification except to accounts you own.
- Rotate all secrets quarterly + on any suspicion (RUNBOOK §incident).
- If a provider is deliberately not configured, its feature stays labeled "not configured" — the system never fakes success.
