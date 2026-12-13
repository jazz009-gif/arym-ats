# 12 — Release Test Results (release-candidate working set, 14-Dec-2026)

Every number below is from an actual command run in this session's sandbox
(preview tree = the exact RC working set: main ∪ PR#1 ∪ PR#2 ∪ corrections).
Environment: Node v24.23.0 locally (dev/CI standardize on Node 24 via
`.nvmrc` `24.22.3` + `engines >=24`; Docker runtime is `node:22-slim` from
PR #1's production Dockerfile — Next standalone supports both 22 and 24; the
runtime tag is the one documented delta, one-line bump at PR #1 merge if wanted).

## Backend

| Command | Result |
|---|---|
| `backend/.venv/bin/python -m pytest tests/ -q` | **102 passed**, 1 warning (Starlette deprecation) — 45.6s / 46.6s across two runs |
| `pip-audit -r backend/requirements.txt` | **No known vulnerabilities found** |
| Alembic chain | single head `b6d2e8f4a1c7`; chain `551dec1a8d9d → c3f8a1d62e90 → a4f9b2c3d7e1 → e8f4a2b6c9d1 → b6d2e8f4a1c7` (freelancers + bench + weekly_pay migrations verified present, single revision ids) |

Suite composition notes: the 102 = prior 90 + PR #1's bench v1/v2 suite + PR #2's directory CRUD
suite (11 tests, fixed: package import + 2 missing `seed` fixtures — those two tests had never
executed before this integration and initially failed with 401s on an empty DB).

PostgreSQL runtime: **CI-gated, not yet locally proven** (no local PG server in this sandbox).
The hardened CI job runs the whole suite against the `postgres:16` service via the conftest
`DATABASE_URL` override; the first green CI run is the required proof.

## Frontend

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **0 errors** (with full mock-db restored) |
| `npm run lint` | **0 errors**, 35 warnings (react-hooks rules downgraded to warn by design) |
| `npm run build` (production) | **PASSED** — full route manifest: `/`, `/login`, `/dashboard`, `/candidates`, `/candidate/[id]`, `/jobs`, `/submissions`, `/network`, `/freelancers` + legacy `/api/*` dynamic routes |
| `bun install --frozen-lockfile` | **PASSED** — 887 packages, lockfile ↔ package.json consistent (PR #1's package.json + main's `bun.lock`; PR #3's `^1.2.7` label downgrade rejected — verified against the live npm registry: only 1.x stable is 1.0.0, so `^1.2.7` cannot resolve; reverted to `^2.1.7` on phase1-ci-hardening @ 9f1c9b19) |
| `bun test` | No test files in the repo tree — no-op (the 437-test sandbox suite lives in the owner's zip, not in git). Step kept in CI harmlessly |
| `npx prisma generate` | PASSED (needed by the legacy `/api/*` routes) |

## Security tooling

| Check | Result |
|---|---|
| `pip-audit` | Clean (above) |
| gitleaks | **BLOCKED locally** (binary unavailable; download blocked in sandbox) — CI job `secret-scan` added (gitleaks-action@v2, existing `.gitleaks.toml` semantics); first CI run is the proof |
| Docker build | **BLOCKED locally** (no docker daemon) — see report 11 D3 |

## CI workflow (hardened `.github/workflows/ci.yml`)

- `backend` job: pip-audit → alembic upgrade head on PostgreSQL → parity autogenerate →
  **pytest on PostgreSQL** (was SQLite-only).
- `frontend` job: bun pinned to 1.3.14, node pinned via `.nvmrc`, frozen-lockfile install,
  prisma generate, tsc, **lint (new)**, build, bun test.
- `secret-scan` job: gitleaks full history (new).
- Push note: the GitHub App token cannot write workflow files (403 verified on
  `.github/workflows/ci.yml`). The hardened content ships on the phase1-ci-hardening working set
  + `download/ci.yml` in the delivery zip — owner applies it per docs/08 B6 (3-minute manual
  step) if the automated push did not land.

## Local verification of the restored full-ATS surface

- 129 missing files restored from the blob-verified reference copy (spot-verified byte-exact
  against main blob SHAs: `prisma/schema.prisma` 5108f3d7, `src/lib/secure-store.ts` e54b21ee —
  both EXACT matches).
- The production build compiles the complete route set (report above) — the PR #1 preview-shell
  regression (§2 of report 09) is proven fixed.
