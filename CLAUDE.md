# CLAUDE.md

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
