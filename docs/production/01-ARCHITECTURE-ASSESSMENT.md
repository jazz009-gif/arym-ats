# ARYM ATS — Phase 0: Production Readiness Assessment (v171)

Date: 2026-11-17 · Auditor scope: full v171 source (`work/arym-ats`)
Verdict up front: **the shipped product is a sandbox application**. It is feature-rich and well-tested (437/874 bun tests green) but it has **no production backend**. Everything below is grounded in the actual source, not assumptions.

---

## 1. Architecture assessment (as found)

| Layer | Reality in v171 | Evidence |
|---|---|---|
| Frontend | Next.js 15 + React 18 + TypeScript + Tailwind + shadcn/ui, 165 TS files, 36 API route files | `src/`, `src/app/api/**/route.ts` |
| Backend | **A 15,014-line TypeScript "mock DB"** (`src/lib/mock-db.ts`) — the real business logic: ~450 API operations across admin/super/recruiter surfaces, dispatched by a 1,505-line client-side mock router (`src/lib/api-client.ts`) that intercepts `apiFetch` when `NEXT_PUBLIC_API_BASE_URL` is empty | `mockRoute()`, `Object.assign(adminApi/superApi/…)` |
| Persistence | ~36 `localStorage` stores (`ats_*`) — per-browser, per-tab, cleared on logout/profile reset; no server owns any data | grep `ats_` keys |
| Auth | Tokens are **unsigned base64 JSON** (`btoa(JSON.stringify({sub,type,exp}))`) — no signature, no verification; passwords stored **in plaintext** in LS (`ats_user_passwords`); login rate-limiting and MFA do not exist server-side | `mock-db.ts:2492-2496`, password change handler |
| Prisma | `prisma/schema.prisma` (364 lines, 15 models, SQLite) exists and is documented as *"mirrors FastAPI SQLAlchemy models … Production uses FastAPI + PostgreSQL"* — it is the dev schema for the Next.js sandbox routes only | `prisma/schema.prisma:1-4` |
| FastAPI | **Referenced everywhere, present nowhere.** No `backend/` directory, no Python. The intended production architecture (FastAPI/PostgreSQL/Redis) exists as comments and contracts only | repo tree |
| Sensitive data | The v80 SSN/DOB secure-request flow already implements the right *product* design (one-time link, single use, recruiter sees masked only, full values never returned) but persists to **localStorage** (`ats_secure_requests_v1`) — no server, no encryption at rest | `src/lib/secure-store.ts:1-29` |
| Ingestion | Email/webhook/file-feed ingestion with the full ARYM business rules (match by org+client+normalized source Job ID, preserve Posted Date, never close on incomplete snapshots, ambiguous → review, partial failures isolated) — but events live in LS; no signature verification, no durable queue, no retries/DLQ | `ats_ingestion_*` stores |
| Billing | Org subscriptions, invoices, dunning, auto-suspend modeled in LS; no payment provider, no webhook verification, no idempotency | `ats_org_billing` |
| Background work | None durable — everything happens in the request cycle in the browser | — |
| Tests | 437 work-suite + 874 ROOT bun tests, all green at v171 | `bun test` output |

**Bottom line:** the frontend is reusable nearly as-is; the backend must be built; the product *logic* (workflows, rules, masking, dunning, spike handling) is excellent and was deliberately designed to be lifted server-side.

## 2. Production blockers (ordered by severity)

1. **No server-owned data.** All business data in browser LS → data loss per device, no multi-device, no backups, no tenant isolation possible. *Everything else follows from this.*
2. **Unsigned tokens + plaintext passwords.** Anyone can forge identity; credential compromise is trivial. Fail-fast secret management does not exist.
3. **No tenant isolation enforcement point.** Since there is no server, there is no place to enforce org-scoping server-side.
4. **SSN/DOB in localStorage.** Even with masking, full values rest in browser storage indefinitely; no encryption at rest, no retention policy, no access audit server-side.
5. **No durable ingestion.** Webhook/email events are unverifiable (no signatures), non-idempotent, lossy (no retry/DLQ).
6. **No payment provider integration.** Marking invoices paid is a mock action; no signed webhooks → no trustworthy money state.
7. **No background workers, monitoring, or health endpoints.** Crashes are captured (v170) but never leave the browser.
8. **No deployment target.** Nothing is containerized/configured for Postgres/Redis/storage/DNS.
9. **No CI.** Type-check + tests run only locally.

## 3. Existing functionality reusable as-is

- **Entire Next.js UI** (all 165 files) — contracts already server-shaped via `apiFetch`.
- **Prisma 15-model schema** — seeds the production schema (orgs/users/candidates/jobs/submissions/interviews/offers/placements/activities/audit/files/settings/flags/skills/contact-logs).
- **The mock API surface as the endpoint contract** — the mock router is a literal spec: paths, payloads, status codes, audit events. The FastAPI build ports it operation-by-operation.
- **Business rules**: ingestion matching (6 preserved rules), billing dunning + auto-suspend, SSN/DOB masking model, crash ledger shape, cost-book categories, announcements (audience+schedule), permissions matrix, funnel analytics, AI usage tracking (`ats_groq_usage`).
- **Test philosophy** — 874 bun tests describe expected server behavior; they become the backend's acceptance criteria.

## 4. Missing backend capabilities (must be built)

FastAPI app (auth, RBAC, tenancy) · PostgreSQL schema + Alembic · Redis + Celery workers · object storage (R2/S3 signed URLs) · webhook receiver w/ HMAC + idempotency + DLQ/replay · billing provider integration + signed webhooks + entitlements · server-side sensitive-data vault (one-time tokens, AES-GCM at rest, access audit) · email/SMS/AI provider abstractions · health/live/ready · request-ID + structured logs + Sentry hook · platform-cost ledger with data-source provenance · CI.

## 5. Database migration plan (summary; detail in `02-DATABASE-MIGRATION-PLAN.md`)

Production schema = **SQLAlchemy 2 models in `backend/app/models.py`** (superset of the 15 Prisma models + all missing entities), Alembic-managed. **No destructive push commands**; forward-only migrations with `alembic downgrade -1` as the rollback step. Existing *customer* data: none exists in production (the product has never run server-side), so there is **no legacy data migration** — only a documented sandbox→Postgres demo-data ETL script for staging demos, which never touches production. Backups: nightly `pg_dump` + weekly basebackups, restore drills documented.

## 6. Environment variable inventory

Complete list with descriptions in `/.env.example` (names only, no secrets). Groups: core (DATABASE_URL, SECRET_KEY, REDIS_URL, CORS_ORIGINS, ENV), storage (R2_*), email (RESEND_*, EMAIL_FROM), SMS (TWILIO_*), AI (GROQ_API_KEY), monitoring (SENTRY_DSN), payments (PAYMENT_PROVIDER_SECRET, PAYMENT_WEBHOOK_SECRET). Startup validation **fails closed**: production boots only with ENV=production, a ≥32-byte SECRET_KEY, and DATABASE_URL; optional integrations degrade to explicit "not configured" states (never fake success).

## 7. Third-party provider requirements

| Purpose | Provider (proposed) | Needs from owner |
|---|---|---|
| Postgres | Managed PG (Neon/RDS) | account, connection string |
| Redis | Managed Redis | URL |
| Object storage | Cloudflare R2 | account id, keys, private bucket |
| Email | Resend | API key, verified domain (SPF/DKIM/DMARC) |
| SMS | Twilio | SID, token, number, compliance registration |
| AI | Groq | API key |
| Payments | Stripe | account + business eligibility, webhook secret |
| Errors | Sentry | DSN |

No credentials are invented anywhere in this delivery; every integration ships with a labeled "not configured" state and a documented test-connection step.

## 8. Security & compliance risks

Plaintext passwords; unsigned JWTs; LS-held SSN/DOB (HIPAA-relevant: candidates at healthcare client facilities make PHI-adjacent data plausible — **assess BAAs with every vendor before live PHI flows**; encryption alone ≠ HIPAA compliance); no rate limiting/login protection; no security headers/CORS allowlist; no audit of privileged actions server-side; secrets-in-bundle risk if API keys ever reach the client. All addressed in Phases 3-5 of the build (Argon2id, signed+rotating JWTs, AES-GCM vault, per-access audit, headers, allowlist, server-only secrets) — but **live PHI handling remains gated on legal/vendor review**.

## 9. Deployment architecture

`yourats.com` (marketing) · `app.yourats.com` (agency app) · `admin.yourats.com` (Platform Owner; same Next.js app, separate route group + platform auth) · `api.yourats.com` (FastAPI). Frontend: static/standalone Next build on Vercel or containers. Backend: FastAPI in containers (2+ replicas) behind a load balancer; **workers: Celery containers**; services: managed Postgres (private network), managed Redis, R2 bucket (private, org-scoped keys). One data plane — the sandbox/mock stays dev-only, gated by `NEXT_PUBLIC_API_BASE_URL` being empty.

## 10. Ordered implementation plan

1. Backend foundation: settings fail-fast, SQLAlchemy schema, Alembic. 2. Auth & security (Argon2id, rotation, MFA hook, rate limit, tenancy). 3. Core resource APIs (candidates/jobs/submissions/files) with server-side org scoping. 4. Sensitive-data vault. 5. Storage service. 6. Ingestion pipeline (webhooks, idempotency, DLQ, replay, ARYM rules). 7. Billing webhooks + entitlements. 8. Platform-owner APIs + costs provenance. 9. Health/monitoring/logging. 10. Tests (pytest) + CI. 11. Docs: deploy/runbook/setup checklist. 12. Owner onboarding checklist. — **Executed in this delivery**, with honest classification in `06-PRODUCTION-READINESS-REPORT.md`. No deployment, no live charges, no real communications performed.
