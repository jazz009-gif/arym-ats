# Phase 13b — Pre-Go-Live Security Checklist

Run this before pointing real agencies at the production deployment.
Every line must be checked on the LIVE deployment, not read from code.

## Boot & config
- [ ] `.env` on VPS: `ENV=production`; `SECRET_KEY` + `SENSITIVE_DATA_KEY` are unique 32+ byte `openssl rand -hex 32` values
- [ ] App refuses to boot without them (test: remove SECRET_KEY → `docker compose up api` must fail with ConfigurationError)
- [ ] `DATABASE_URL` = Supabase PostgreSQL over SSL (pooler host), **not** sqlite
- [ ] `CORS_ORIGINS` = exact production hosts only (no localhost, no wildcards)
- [ ] All `.env` values rotated from any that ever appeared in chat/screenshots

## Network
- [ ] `ufw`: only 22/80/443 open; SSH key-only login (PasswordAuthentication no)
- [ ] `https://api.yourats.com/health/ready` returns database:true over HTTPS with a valid cert
- [ ] App + admin served over HTTPS with HTTP→HTTPS redirect (Caddy automatic)
- [ ] Cloudflare proxy state decided deliberately (DNS-only at launch is fine)

## Data protection
- [ ] Create a test sensitive-request → verify DB row is ciphertext (AES-GCM), not plaintext SSN/DOB
- [ ] Recruiter-facing API returns masked values only (last-4 / month-day)
- [ ] No SSN/DOB/candidate documents in logs (check `docker compose logs api` during a test flow)
- [ ] R2 bucket is private: unsigned public URL must 403; presigned GET works and expires
- [ ] Nightly backup ran + one restore tested into staging
- [ ] `SENSITIVE_DATA_KEY` is included in the offline recovery note (encrypted store) — without it backups are unreadable

## Auth & access
- [ ] First Platform Owner created via bootstrap script; MFA enrolled (TOTP)
- [ ] Platform routes deny agency users (spot-check with a recruiter token)
- [ ] Cross-org isolation spot-check: org B user cannot fetch org A candidate/job/submission by ID
- [ ] Login rate limiting active (hammer /auth/login with bad creds → 429/lockout)
- [ ] Refresh-token reuse of an old token is rejected (rotation works)

## Billing & ingestion
- [ ] `BILLING_SANDBOX=false` ONLY after Stripe live keys + webhook endpoint registered + signing secret set
- [ ] Payment webhook forgery test: unsigned/modified POST → 4xx, no state change
- [ ] `INGESTION_WEBHOOK_SECRET` set; unsigned webhook POST rejected; replay of the same delivery is a no-op

## Monitoring & honesty rules
- [ ] Sentry DSN live; a test exception appears in the dashboard
- [ ] No "HIPAA compliant" claim anywhere public (compliance assessment is a separate paid workstream)
- [ ] Sandbox/mock surfaces not reachable on production build (`NEXT_PUBLIC_API_BASE_URL` baked at build time)
- [ ] Support/inbox monitoring is set up — error alerts actually reach the owner
