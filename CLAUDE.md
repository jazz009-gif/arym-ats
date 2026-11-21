# CLAUDE.md

## Frontend status (Next.js, `src/`) — as of 2026-11-21

### Recruiter pages (routes)

Five routed pages now exist alongside the original hash/SPA entry (`/`):

| Route | View rendered | Source |
|---|---|---|
| `/login` | `LoginPage` (redirects to `/dashboard` once authed) | `src/app/login/page.tsx` |
| `/dashboard` | AppShell view `dashboard` (recruiter/manager/admin aware) | `src/app/dashboard/page.tsx` |
| `/jobs` | AppShell view `jobs` (`JobsList`) | `src/app/jobs/page.tsx` |
| `/candidates` | AppShell view `candidates` (`CandidatesList`) | `src/app/candidates/page.tsx` |
| `/submissions` | AppShell view `submissions` (`SubmittedList`) | `src/app/submissions/page.tsx` |

- All five share `src/components/ats/route-pages.tsx`: `LoginRoutePage` and
  `AuthedRoutePage({ view })`. The authed wrapper guards the session
  (redirects to `/login` when logged out), pins the zustand
  `useAppStore` view to the route, renders the existing `AppShell`
  (topbar/nav included, fully responsive), and keeps the URL in sync when
  in-app navigation moves between the routed views.
- `/login` uses the existing `useAuth().login` flow → `POST /api/v1/auth/login`
  → JWT stored by the existing `setAuth` logic in `src/lib/api-client.ts`
  (localStorage access/refresh/user keys). Note: `src/lib/auth-jwt.ts` is the
  SERVER-side sign/verify module (used by the Next API routes); client-side
  token storage lives in `api-client.ts`.
- The dashboard (`src/components/ats/dashboard.tsx`) now shows a headline KPI
  strip — **Total Jobs**, **Total Candidates** (from
  `/api/v1/dashboard/recruiter` `stats`), **Submissions This Week** (counted
  from `/api/v1/submissions`, created within 7 days) — responsive
  `grid-cols-1 sm:grid-cols-3`, built from the existing `Card` components.
- All data flows through `apiFetch` in `src/lib/api-client.ts`. Production
  mode now prefixes requests with the API base URL: `NEXT_PUBLIC_API_BASE_URL`
  (with `NEXT_PUBLIC_API_URL` accepted as an alias, mirrored in
  `mock-db.ts`'s `IS_MOCK`). When neither is set, the in-sandbox mock adapter
  serves the data.
- `npm run build` passes; all five routes prerender static (`○`).

## Frontend ↔ backend integration — as of 2026-11-21

- End-to-end walkthrough verified against the live stack (login → dashboard →
  jobs → candidates → candidate profile): `.env.local` sets
  `NEXT_PUBLIC_API_URL=http://localhost:8000`, which turns mock mode OFF and
  points `apiFetch` at FastAPI. Exact startup commands: **LOCAL_SETUP.md**.
- The frontend's `/api/v1/*` contract is served by a compatibility router,
  `backend/app/routers/compat_v1.py` (registered in `backend/app/main.py`).
  It maps the frontend's expected shapes onto the production models:
  auth (login/refresh/me with the `user` payload the auth context stores),
  `/dashboard/recruiter`, jobs (+meta), candidates (+auxiliary profile reads,
  matching jobs), submissions, and small stubs (notifications, tasks,
  platform-status, crash, coversheets). Canonical routes are untouched.
- Fixed during the walkthrough:
  - `src/lib/auth-context.tsx` production login fetched a RELATIVE
    `/api/v1/auth/login` (404 on the Next origin) — now prefixed with
    `API_BASE`.
  - `src/components/ats/candidate-detail.tsx` file download/preview fetches
    had the same relative-path bug — now prefixed.
  - Compat jobs return `specialty` populated from the backend `discipline`
    field (the AI panels read it — "float to null" artifact) and submissions
    carry `internal_job_id` (profile showed "Job ID: 0000").
- Local demo data comes from `backend/seed_dev.py` (idempotent; demo creds
  match the login page's prefill buttons).
- Backend tests still 55 passed / 0 failed; `npm run build` passes.

## Backend status (FastAPI, `backend/`) — as of 2026-11-21

### Test suite

- **55 passed, 0 failed** (`cd backend && .venv/bin/python -m pytest -q`).
- Runnable locally with minimal setup: tests force `DATABASE_URL=sqlite://`
  (in-memory, StaticPool) in `backend/tests/conftest.py` before any app import,
  so no PostgreSQL is needed. `backend/app/db.py` already handles SQLite
  (StaticPool + `PRAGMA foreign_keys=ON`).
- Local setup:
  ```bash
  cd backend
  python3.12 -m venv .venv          # Python 3.10+ required (PEP 604 unions)
  .venv/bin/pip install -r requirements.txt
  .venv/bin/python -m pytest -q
  ```
- `email-validator` added to `backend/requirements.txt` — it was missing and
  is required by pydantic `EmailStr` fields at import time.

### Architecture notes

- `backend/app/main.py` registers routers: health, auth, org, sensitive,
  sensitive.files_router (`/org/files`), ingestion, billing, platform.
  **No duplicate router registration exists**: `sensitive.router`
  (prefix `/sensitive`) and `sensitive.files_router` (prefix `/org/files`) are
  two distinct routers from `backend/app/routers/sensitive.py`; both are
  required and removing either breaks endpoints (verified via OpenAPI — 41
  paths, no duplicate path+method).
- Settings (`backend/app/settings.py`) fail closed in `ENV=production`
  (requires 32+ char secrets, PostgreSQL, CORS allowlist); optional
  integrations (R2, email, SMS, AI, payments, Sentry) degrade to explicit
  `None`.
- Celery runs eager in tests (`task_always_eager=True` in conftest).

### Known remaining issues

- Deprecation warning from FastAPI TestClient about `httpx` vs `httpx2`
  (cosmetic, from installed starlette version).
- SQLite used for tests/local dev only; production requires PostgreSQL
  (enforced by settings validation, but migrations are only exercised against
  SQLite in CI).
- System Python is 3.9; the backend requires Python 3.10+ — always run via a
  venv (e.g. `backend/.venv`), not the system interpreter.

## Sync note (21-Nov, AutoClaw)
Repo synced with GitHub main (972c339): Phase-1 infra merged in, Phase-2 files committed+pushed. CI green expected on Actions tab. HANDOVER.md rewritten as MASTER handover.

## FINAL SMOKE-TEST STATE (2026-11-21 — AutoClaw Prompt-4 session)
- **E2E PASS (real backend, real API mode):** login (recruiter@example.com/Recruiter@123) → /dashboard (real KPIs: 9 jobs, 8 candidates, 6 submissions) → /jobs (9 rows incl. 2 API-created) → /candidates (8 rows) → /candidate/{id} detail (masked SSN + secure-link button + Submittal Package tab + 11% complete) → UI "Upload Documents" dialog (type=Resume, maya_resume.txt) → "Resume uploaded" toast → GET /api/v1/candidates/{id}/submittal-packet → **total_files: 2** (uploads listed with metadata)
- **BUG FIXED:** compat_v1 `submittal-packet` was a stub (always total_files:0) → now queries FileRecord (org-scoped, deleted_at IS NULL) and merges `files_meta` (note/cert_type/license_number). Verify with pytest + UI.
- **Honest limitations (not bugs):** document BYTES live only in the browser blob store locally — R2 `/org/files` presign wiring is still pending (Phase-2); "Generate Submittal Packet & Submit" stays disabled until starred required docs are uploaded (by design).
- **Final runs:** `npm run build` PASS (all routes incl. /login /dashboard /jobs /candidates /submissions /candidate/[id]); backend `pytest` **55/55 PASS**.
- **Next:** remaining compat surfaces (deal sheets, submittal packets PDF merge, platform console) → owner values worksheet → VPS deploy (docs/production/07) → security checklist (08).
