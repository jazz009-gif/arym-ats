# ARYM-ATS — PROJECT HANDOVER DOCUMENT
**Purpose:** Any AI assistant (ChatGPT, Kimi Code, Claude, Codex) reading this file has FULL context. Do NOT ask the user technical questions — this file contains everything. The user is a non-coder: explain nothing, just execute and report results in plain language.

---

## 1. PROJECT OVERVIEW

**Name:** arym-ats (repo: private GitHub, local copy at `~/Downloads/arym-ats`)
**What it is:** A production-grade SaaS — an Applicant Tracking System (ATS) for healthcare staffing/recruiting agencies.
**Core flows:** Recruiter logs in → creates jobs → adds candidates → creates submissions (candidate → job) → tracks status. Includes candidate packet PDF generation, PII masking/reveal with audit trail, billing (subscriptions), and ingestion webhooks.
**Goal:** Get from "works in sandbox" to "deployed live production app with real domain, HTTPS, and payments."

### Tech Stack (FIXED — do not change)
| Layer | Technology |
|---|---|
| Frontend | Next.js (App Router) + TypeScript + Tailwind + shadcn — Node.js runtime |
| Backend | Python FastAPI + SQLAlchemy + Alembic |
| Database | PostgreSQL via **Supabase** (already provisioned) |
| Cache/Broker | Redis + Celery (worker.py) |
| File storage | Cloudflare R2 |
| Email | Resend |
| SMS | Twilio |
| AI | Groq API |
| Payments | Razorpay (India) — currently sandbox |
| Auth | JWT (access + refresh), argon2 passwords, TOTP MFA |

---

## 2. CURRENT STATUS (updated 2026-11-21)

### ✅ DONE — Backend Audit (Prompt 1)
- **55/55 backend tests passing** (`pytest`, SQLite in-memory via conftest.py).
- Added missing dependency `email-validator>=2.0` to `backend/requirements.txt` (app crashed at import without it).
- Created `backend/.venv` (Python 3.12). ⚠️ **The Mac system Python is 3.9 — ALWAYS run backend via `backend/.venv`, never `python3` directly.**
- `CLAUDE.md` created at repo root — read it first for live project state.
- NOTE: `sensitive.router` and `sensitive.files_router` in `main.py` are TWO DISTINCT routers (prefixes `/sensitive` and `/org/files`) — do NOT "deduplicate" them.
- OpenAPI: 41 paths, no duplicate path+method pairs.

### ⏳ PENDING — in order, one per work session:
1. **Prompt 2 — Missing recruiter UI pages** (below)
2. **Prompt 3 — Frontend ↔ Backend wiring + local setup doc**
3. **Prompt 4 — End-to-end smoke test**
4. **Then: Production deployment** (roadmap in §5)

### Known cosmetic issues
- FastAPI TestClient deprecation warning (starlette/httpx version) — harmless, ignore.
- Migrations only tested on SQLite locally; production uses PostgreSQL (settings validation enforces at boot).

---

## 3. THE PROMPTS (execute in order, one per session)

Before each prompt, commit a checkpoint:
```bash
cd ~/Downloads/arym-ats && git add . && git commit -m "checkpoint"
```

### PROMPT 2 — Build missing recruiter pages
```
The Next.js frontend is missing these recruiter pages: /login, /dashboard, /jobs, /candidates, /submissions. Build them. Requirements: (1) reuse existing components from src/components/ats and src/components/ui, do NOT create a new design system, (2) data must come from the existing API client in src/lib/api-client.ts which calls the backend FastAPI at the URL in NEXT_PUBLIC_API_URL, (3) /login must call POST /auth/login and store the JWT using the existing logic in src/lib/auth-jwt.ts, (4) dashboard shows: total jobs, total candidates, submissions this week, (5) all pages must be responsive. After each page, run `npm run build` and fix any errors before moving to the next page. When all 5 pages are done, update CLAUDE.md with what was built.
```

### PROMPT 3 — Wire frontend to backend end to end
```
Verify and fix the connection between the Next.js frontend and the FastAPI backend end to end. Steps: (1) create .env.local with NEXT_PUBLIC_API_URL=http://localhost:8000, (2) start the backend using backend/.venv (source backend/.venv/bin/activate && uvicorn backend.app.main:app --port 8000), (3) start the frontend with npm run dev, (4) walk through the full flow: login page → dashboard → jobs list → candidate detail, and fix any API mismatch, CORS error, or auth header issue you find. Do not proceed past a broken step until it works. At the end write a file LOCAL_SETUP.md with exact commands to start both servers. Update CLAUDE.md.
```

### PROMPT 4 — Full smoke test
```
Run a full end-to-end smoke test of the app locally: register/login as a recruiter, create a job, add a candidate, create a submission, view the candidate packet. Fix any bug that blocks the flow. Then run `npm run build` for the frontend and the backend test suite one final time. Give a final report: what works end to end, what is still broken, and what remains before production deploy. Update CLAUDE.md with the final state.
```

---

## 4. QUOTA RULES (user is on a limited AI plan — CRITICAL)

The user's AI coding quota works in **5-hour rolling windows**. To avoid wasting quota:
1. **One prompt per session.** Never combine prompts.
2. **Every prompt ends with "update CLAUDE.md"** — do it, so the next session starts with zero re-explaining.
3. If a session must end mid-task: stop cleanly and write in CLAUDE.md exactly where you stopped and what's next.
4. User runs tests/builds locally when asked — but prefer having the assistant do it; only ask the user for things requiring accounts/passwords/payment.
5. Never paste huge files into chat — read them from disk.

---

## 5. PRODUCTION DEPLOYMENT ROADMAP (after Prompt 4 passes)

User has: **Supabase (PostgreSQL) ✅**, **GitHub private repo ✅**, **Plus plan on Kimi (limited quota)**.

### Phase 1 — Accounts (user does, assistant guides)
- Domain: buy on Cloudflare/Namecheap (~₹800–1200/yr), e.g. `arymats.com`
- Cloudflare R2 (file storage, 10GB free)
- Resend (email, free tier) — verify domain
- Razorpay (payments) — complete KYC to move from sandbox to live
- Sentry (error monitoring, free tier)

### Phase 2 — Deploy
- **Frontend → Vercel** (free tier fine): connect GitHub repo, set `NEXT_PUBLIC_API_URL` to the backend URL.
- **Backend → Railway** (easiest) or Hetzner/DigitalOcean VPS (cheaper, more control): Docker or direct `uvicorn`; repo already has Caddyfile for HTTPS.
- Set all env vars from `.env.example` in the hosting dashboards (never commit real secrets — repo already has .gitignore, verify `.env` is ignored).
- Point domain: `app.arymats.com` → Vercel, `api.arymats.com` → Railway/VPS (Cloudflare DNS).
- Run Alembic migrations against production Postgres (Supabase) before first boot.

### Phase 3 — Go-live checklist
- `BILLING_SANDBOX=false` only after Razorpay webhook verified with a real ₹1 test payment
- CORS_ORIGINS set to real domain only
- SENTRY_DSN set
- DB backups enabled (Supabase PITR or scheduled dumps)
- docs/production/ has 6 ready docs (architecture, migration plan, deployment, runbook, account checklist, readiness report) — READ THEM before deploying.

---

## 6. KEY LOCATIONS

| What | Where |
|---|---|
| Backend entry | `backend/app/main.py` (41 API paths) |
| Backend routers | `backend/app/routers/` (auth, org, billing, ingestion, platform, sensitive, health) |
| Backend venv (ALWAYS use) | `backend/.venv` |
| Frontend pages | `src/app/` (only `/` and `/candidate/[id]` exist — 5 more needed) |
| Shared components | `src/components/ats`, `src/components/ui` |
| API client | `src/lib/api-client.ts` |
| Auth logic | `src/lib/auth-jwt.ts`, `auth-context.tsx` |
| Env template | `.env.example` |
| Live status doc | `CLAUDE.md` (repo root) |
| Production docs | `docs/production/` (6 docs) |
| Change history | `worklog.md` (~460KB) |

## 7. USER COMMUNICATION RULES
- User is a non-coder (Hindi/Hinglish speaker). Reply in Hinglish.
- After each prompt completes, give a plain-language report: what was done, what works now, what the next prompt is.
- Never ask the user to write or edit code manually.
- If you need secrets/keys, ask the user to paste them privately and tell them where to get each one.
