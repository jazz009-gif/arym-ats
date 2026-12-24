# Local setup — frontend ↔ backend

Runs the Next.js recruiter app against the real FastAPI backend (SQLite).
Demo login: **recruiter@example.com / Recruiter@123** (also manager@example.com /
Manager@123, admin@example.com / Admin@12345, and freelancer@example.com /
Freelancer@123 — the ARYM Bench freelancer portal).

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

## 4. ARYM Bench walkthrough (the freelance recruiter network)

The Bench is the built-in freelance bench — freelancers log in on the agency's
org, see ONLY the network-shared jobs, submit candidates with basic fields,
and the agency accepts/rejects with a recorded split. Spec:
`docs/ARYM_Freelancer_Network_Spec_v1.md`.

1. **Manager/admin side** — sign in as `manager@example.com / Manager@123`
   (or admin) → the top-bar **Bench** tab:
   - **Network Jobs**: 2 seeded jobs are already shared (ICU 25%, Med-Surg 20%).
     Toggle any job's Network switch, set the commission %, hit "Save %".
   - **Freelancers**: invite one by email — a one-time password comes back
     ONCE (share it yourself; ARYM never emails it). `freelancer@example.com`
     is already seeded.
   - **Submissions**: the bench inbox — Accept (records the freelancer's
     split %; the candidate enters the pipeline as Externally Submitted) or
     Reject (the freelancer sees your reason).
2. **Freelancer side** — open a second browser window (or incognito), sign in
   as `freelancer@example.com / Freelancer@123` → the Bench portal is the ONLY
   tab: Job Feed (shared jobs + commission, client names confidential) →
   **Submit candidate** (basic fields only — no SSN/DOB vault fields) →
   My Submissions (stage + the split once accepted).
3. Verify the isolation: the freelancer hitting any internal page gets bounced
   to the Bench; the API refuses `role=freelancer` on every non-bench endpoint
   (403). The candidate lands in the AGENCY's candidate pool — the freelancer
   is only the source record.

Bench endpoints live in `backend/app/routers/compat_v1.py` (the
`/api/v1/bench/*` section); tests in `backend/tests/test_compat_bench.py`.

## Notes

- The frontend's `/api/v1/*` contract is served by a compatibility router,
  `backend/app/routers/compat_v1.py`, mounted in `backend/app/main.py`. The
  canonical backend routes (`/auth`, `/org`, `/sensitive`, …) are untouched.
- Backend tests: `cd backend && .venv/bin/python -m pytest -q` (uses its own
  in-memory SQLite, independent of `dev_local.db`).
- To reset the demo data: delete `backend/dev_local.db` and re-run the seed
  command.
- `dev_local.db` is built by `create_all` (seed), NOT by Alembic, and is
  stamped to the current head (`a4c7e2d91b30`). After a model change, always
  write the migration — CI runs `alembic upgrade head` on PostgreSQL and
  fails on drift. On this file only, add the column by hand (or reset +
  reseed), then `alembic stamp head`; check with `alembic current` (run from
  `backend/` with `DATABASE_URL=sqlite:///./dev_local.db`).