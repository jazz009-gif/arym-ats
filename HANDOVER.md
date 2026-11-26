# ARYM-ATS — MASTER HANDOVER (updated 2026-11-21, by AutoClaw sync session)

**Purpose:** Any AI assistant (ChatGPT, Kimi Code, Claude, Codex, AutoClaw) reading this file has FULL context. Do NOT ask the user technical questions — this file contains everything. The user is a non-coder: explain nothing, just execute and report results in plain language (Hinglish).

---

## 1. PROJECT OVERVIEW

- **Name:** arym-ats — multi-tenant healthcare-staffing ATS SaaS (US small agencies: 1–20 recruiters, travel nurse/allied/locum/perm)
- **Repo:** https://github.com/jazz009-gif/arym-ats (PRIVATE)
- **Source of truth:** `~/Downloads/arym-ats` (GitHub main = `b429a25`, 2026-11-21; the 2026-11-26 submission-workflow commit is LOCAL ONLY — push after the owner's OK)
- **Goal:** sandbox → live production (domain, HTTPS, payments) for pilot with 3–5 design partners

### Tech stack (FIXED — do not change)
| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router) + TypeScript + Tailwind + shadcn — Node.js |
| Backend | Python 3.12 FastAPI + SQLAlchemy 2 + Alembic |
| Database | PostgreSQL via **Supabase** (⚠️ user's project is in Tokyo — create East-US project before deploy) |
| Cache/Broker | Redis + Celery (`app/worker.py`, queue `arym`, DLQ + replay) |
| Files | Cloudflare R2 (private bucket, signed URLs) |
| Email | Resend · SMS: Twilio (deferred) · AI: Groq · Payments: Razorpay adapter pending (webhooks are Stripe-shaped today) |
| Auth | JWT access+refresh (rotation, JTI), argon2id, TOTP MFA (platform owner) |

---

## 2. CURRENT TRUTH — what is DONE (verified)

**Backend (canonical routers + `compat_v1` 55 routes, 47 tables, 71/71 pytest green — verified 26-Nov on Python 3.12):**
- Auth (argon2id, refresh rotation, MFA), org-scoped RBAC, tenant isolation (tested)
- Sensitive-data vault: one-time tokens, AES-GCM at rest, masked SSN/DOB, audit
- Private storage service (R2 presign), durable ingestion worker (retry/backoff/DLQ/replay, ARYM rules)
- Billing webhooks (signature-verified, idempotent) + entitlements + sandbox gate
- Platform routes (orgs/billing/support/crashes/settings), request-ID + Sentry hooks, health live/ready
- `email-validator` dependency present (>=2.2)

**Phase-1 infrastructure (merged 21-Nov, commit 972c339):**
- `backend/Dockerfile` + root `Dockerfile` (Bun build → Node standalone)
- `docker-compose.yml` + `docker-compose.prod.yml` (api, worker, redis, web, caddy)
- `caddy/Caddyfile` (staging :80) + `caddy/Caddyfile.prod` (auto-TLS for app/admin/api.yourats.com)
- `backend/scripts/backup_db_to_r2.py` + `restore_db_from_r2.py` (nightly pg_dump → R2, 7-day retention)
- `docs/production/07-HOSTINGER-DEPLOY.md` (step-by-step) + `08-SECURITY-CHECKLIST.md`
- `.github/workflows/ci.yml` (auto on push: alembic-on-Postgres parity + pytest + tsc + build + bun tests) and `deploy.yml` (INERT until repo var `VPS_DEPLOY_ENABLED=true` + secrets `VPS_HOST/VPS_USER/VPS_SSH_KEY`)

**Phase-2 START (21-Nov):**
- `backend/app/routers/compat_v1.py` — serves the Next.js recruiter app's `/api/v1/*` contract on real models (org-scoped via JWT; additive, canonical routers untouched)
- Frontend routed pages: `/login`, `/dashboard`, `/jobs`, `/candidates`, `/submissions` (+ `route-pages.tsx`)
- `backend/seed_dev.py` (idempotent demo seed), `LOCAL_SETUP.md` (exact local run commands)

**Phase-2 PROGRESS (26-Nov) — submission workflow on real models:**
- `submissions.meta` JSON column (migration `b7e2c9d41a60`): timeline notes, frozen deal-sheet snapshot + audit trail, onboarding / placement / extension flags
- compat_v1: `/submissions/submitted-list | onboarding-list | placement-list | pipeline` + every row action (stage, notes, followup, withdraw, accept-offer, request-extension, ghost, update-packet, deal-sheet, packet-sections), real `/manager/recruiters`, candidate timeline notes
- Pre-existing drift fixed in its own migration (`c3f8a1d62e90`): `candidates.profile_data` had no migration since 71dd86d
- Verified: pytest **71/71** (16 new), tsc 0, build PASS, UI walkthrough on the production build. Details + what is still mock-only: CLAUDE.md "SUBMISSION WORKFLOW ON REAL BACKEND"

**PENDING (in order, one prompt per session):**
1. Manager surfaces — `/manager/dashboard`, `/manager/stage-lists`, job / candidate assign, recruiter deactivate / remove / activity (the recruiter workflow is DONE)
2. Admin console + super-admin — `/admin/*` (incl. the Pipeline nav page), `/super/*`, settings, client coversheets, job ingestion, AI panels (`/api/ai/*`)
3. Document BYTES — upload + `/files/{id}/download` via R2 presign (today bytes live only in the browser blob store)
4. Owner values (Supabase East-US pooler string, R2 token, openssl keys) → VPS deploy per 07 guide → 08 checklist → production (gated on approval)
5. Razorpay adapter (live payments; keep BILLING_SANDBOX=true until then)
6. ARYM Bench (freelance recruiter network) v1 — spec is FINAL at `docs/ARYM_Freelancer_Network_Spec_v1.md`; build AFTER the core is pilot-ready

---

## 3. VERSION MAP (which folder is what — do NOT work in stale folders)

| Location | What | Status |
|---|---|---|
| `~/Downloads/arym-ats` | **THE repo** (GitHub-synced, everything) | ✅ USE THIS |
| `~/Downloads/ATS/arym-ats-v172` | 20-Nov snapshot (pre-Phase-2) | reference only |
| `~/Downloads/ATS/arym-ats-v171` | oldest scaffold | archive |
| `~/Downloads/arym-ats.zip` etc. | old zips | archive |

If you find `~/Downloads/arym-ats` behind GitHub: `git fetch origin && git merge origin/main` — never start a fresh copy.

---

## 4. DEPLOYMENT (owner actions — files already prepared)

- Fill values from `ARYM_Values_Worksheet.md` (in AutoClaw workspace `~/Downloads/ATS/`; copy into repo if needed): Supabase **East-US** Session-pooler `DATABASE_URL`, R2 endpoint+bucket+token, `SECRET_KEY`/`SENSITIVE_DATA_KEY` via `openssl rand -hex 32`
- Buy Hostinger **KVM 2** (Ubuntu 24.04, **US East** location) → follow `docs/production/07-HOSTINGER-DEPLOY.md` exactly
- Domain later: 3 A-records `app/admin/api` → VPS IP (staging runs on bare IP without domain)
- **SECRETS NEVER in git/chat.** `BILLING_SANDBOX=true` until payment provider live. Never claim HIPAA compliance. `ENV=production` refuses to boot with weak/missing keys (by design).

## 5. RULES (non-negotiable)
1. Run backend ONLY via `backend/.venv` (Mac system Python is 3.9 — code needs 3.10+; CI uses 3.12)
2. Do NOT recreate/overwrite the backend; extend it. Do NOT delete `db/` archive or SQLite tests.
3. `sensitive.router` and `sensitive.files_router` are TWO distinct routers (prefixes `/sensitive`, `/org/files`) — do not "deduplicate".
4. Never silently fall back to mock data when `NEXT_PUBLIC_API_BASE_URL` is set; sandbox mock = local dev only.
5. Existing tests must stay green (55 backend + frontend suite); don't weaken tests to pass.
6. Quota rule: ONE prompt per session, end every session with "update CLAUDE.md" stating exactly where you stopped.

## 6. HOW TO VERIFY HEALTH
- CI: GitHub repo → Actions tab → `CI` green on every push
- Local: `LOCAL_SETUP.md` commands; backend `pytest` (55) + frontend `npx tsc --noEmit`
- Deployed: `GET /health/ready` → `{"checks":{"database":true,...}}`
