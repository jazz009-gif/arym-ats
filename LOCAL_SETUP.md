# Local setup — frontend ↔ backend

Runs the Next.js recruiter app against the real FastAPI backend (SQLite).
Demo login: **recruiter@example.com / Recruiter@123** (also manager@example.com /
Manager@123, admin@example.com / Admin@12345).

## 1. Backend (FastAPI, port 8000)

One-time venv setup:

```bash
cd backend
python3.12 -m venv .venv          # Python 3.10+ required
.venv/bin/pip install -r requirements.txt
```

Seed the local database (idempotent — skips when already seeded):

```bash
cd backend
ENV=local \
DATABASE_URL=sqlite:///./dev_local.db \
SECRET_KEY=dev-secret-key-0123456789abcdef0123456789abcdef \
SENSITIVE_DATA_KEY=dev-sensitive-key-0123456789abcdef0123 \
CORS_ORIGINS=http://localhost:3000 \
.venv/bin/python seed_dev.py
```

Start the API — run it **from the `backend/` directory** (the code imports
`app.*`, so `uvicorn backend.app.main:app` from the repo root only works with
`PYTHONPATH=backend`):

```bash
cd backend
ENV=local \
DATABASE_URL=sqlite:///./dev_local.db \
SECRET_KEY=dev-secret-key-0123456789abcdef0123456789abcdef \
SENSITIVE_DATA_KEY=dev-sensitive-key-0123456789abcdef0123 \
CORS_ORIGINS=http://localhost:3000 \
.venv/bin/uvicorn app.main:app --port 8000 --reload
```

`CORS_ORIGINS` must include `http://localhost:3000` — the browser calls the
API cross-origin and preflight fails without it.

## 2. Frontend (Next.js, port 3000)

`.env.local` at the repo root (already created, gitignored):

```
NEXT_PUBLIC_API_URL=http://localhost:8000
```

When this variable is set, `src/lib/api-client.ts` calls the FastAPI backend
directly (mock mode is OFF). `NEXT_PUBLIC_API_BASE_URL` works as an alias.
Delete/unset the variable to go back to the in-browser mock.

```bash
bun install        # or: npm install
npm run dev        # http://localhost:3000
```

## 3. Verify

```bash
curl http://localhost:8000/health/live          # {"status":"ok"}
curl -o /dev/null -w "%{http_code}\n" http://localhost:3000/login
```

Walkthrough: open http://localhost:3000/login → Sign in (recruiter prefilled)
→ /dashboard (KPIs + funnel cards) → Jobs → Candidates → click a name →
See Profile.

## Notes

- The frontend's `/api/v1/*` contract is served by a compatibility router,
  `backend/app/routers/compat_v1.py`, mounted in `backend/app/main.py`. The
  canonical backend routes (`/auth`, `/org`, `/sensitive`, …) are untouched.
- Backend tests: `cd backend && .venv/bin/python -m pytest -q` (uses its own
  in-memory SQLite, independent of `dev_local.db`).
- To reset the demo data: delete `backend/dev_local.db` and re-run the seed
  command.
- `dev_local.db` is built by `create_all` (seed), NOT by Alembic, and is
  stamped to the current head (`c3f8a1d62e90`). After a model change, always
  write the migration — CI runs `alembic upgrade head` on PostgreSQL and
  fails on drift. On this file only, add the column by hand (or reset +
  reseed), then `alembic stamp head`; check with `alembic current` (run from
  `backend/` with `DATABASE_URL=sqlite:///./dev_local.db`).
