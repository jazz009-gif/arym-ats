# 09 — Release Candidate Report (branch `release-candidate`, 14-Dec-2026)

Prepared under the ARYM ATS Master Finalization Prompt. Honest state — nothing here is claimed
"ready" without a verified command output (see `12-RELEASE-TEST-RESULTS.md`).

## 1. What the release-candidate branch is

`release-candidate` = `main@a0228d67` + an integration layer that combines three open PRs
**without losing any existing ATS functionality**:

| Source | Content |
|---|---|
| PR #3 `phase1-ci-hardening` | CI hardening: gitleaks, pip-audit, PG runtime tests, time-bomb test fix, runtime pins, `.gitleaks.toml`, `requirements.lock.txt` |
| PR #1 `feature/arym-bench-v1` | ARYM Bench: freelancer invite, network job sharing, freelancer portal, manager console, bench v2 (questions / negotiation / inbox / earnings), split-percentage ledger, `freelancers` directory router + model + migration, deploy kit |
| PR #2 `feature/freelancer-unit` | Freelancer directory CRUD UI (`freelancers-list.tsx`, `/freelancers` page, sidebar nav) + directory contract tests |
| This integration | Conflict resolutions + security fixes + CI hardening on top (list below) |

## 2. CRITICAL review finding on PR #1 (deletions) — resolved, do not merge blindly

PR #1's head replaces the full ATS app shell with a *preview* shell and deletes 15,014 lines of
the sandbox mock store:

- `src/components/ats/app-shell.tsx` — FunnelList / SubmittedList / OnboardingList /
  PlacementList / CandidatesList / CandidateDetail / CandidateForm / JobsList / JobForm /
  Settings / MyTeam / AdminViews / SuperAdminViews / ContactTimerCard / CommsReminderBlock all
  removed, replaced by a `PreviewPlaceholder`.
- `src/lib/mock-db.ts` — gutted to a stub (dev demo mode broken).

**Resolution applied in this RC integration:** the full shell is RESTORED and the bench is merged
in additively (freelancer portal views, network console, `FreelancersList`, bench inbox on the
manager dashboard, freelancer role guard). Every existing recruiter/manager/admin/super view is
preserved. The production build compiles the FULL route set again (`/candidates`, `/jobs`,
`/submissions`, `/candidate/[id]`, `/network`, `/freelancers`, `/login`, `/dashboard` — verified
in the build output, report 12).

## 3. Merge order for the three PRs into `release-candidate` (owner action)

Merge on GitHub in this order, resolving conflicts by **keeping the release-candidate ("ours")
side** in every conflict — the corrections listed in §4 deliver the final intended content for
every conflicted file:

1. **PR #1 → `release-candidate`** (bench superset).
2. **PR #2 → `release-candidate`** — 4 conflicts expected (`app-shell.tsx`, `models.py`,
   `api-client.ts`, `test_compat_freelancers.py`): keep OURS (PR #1's) version. PR #2's unique
   files (`freelancers-list.tsx`, `/freelancers` page, `sidebar.tsx`) merge cleanly; its CRUD
   test coverage ships as `backend/tests/test_freelancers_directory.py` (already on RC, with the
   fragile `from conftest import …` import FIXED to the package import + missing `seed`
   fixtures fixed — the tests never ran before).
3. **PR #3 → `release-candidate`** — conflicts on `package.json` / `eslint.config.mjs` /
   `conftest.py`: keep OURS. Its good content (dynamic-date fix, `.gitleaks.toml`,
   `requirements.lock.txt`, docs/08) is already on RC or merges cleanly.

## 4. Post-merge correction files (already written and tested locally — say the word and they are pushed)

| File | Correction |
|---|---|
| `src/components/ats/app-shell.tsx` | Full shell + additive bench merge (§2) |
| `src/lib/api-client.ts` | PR #1 head + production fail-closed mock guard (no fake data in prod builds) |
| `backend/app/deps.py` | Redis-backed login rate limiter (shared across workers, per-process fallback, warn-logged) |
| `backend/app/main.py` | CORS: `PUT` added to `allow_methods` |
| `backend/app/worker.py` | Fail-closed: production refuses to boot without `REDIS_URL` (memory:// broker is not durable) — **already pushed to RC** |
| `backend/app/routers/health.py` | `/health/ready` includes Redis in readiness + answers 503 when degraded — **already pushed to RC** |
| `backend/tests/conftest.py` | Merged TEST_DATABASE_URL/DATABASE_URL semantics (CI PostgreSQL override actually respected) |
| `package.json` | `engines: "node >=22"`; keeps `@radix-ui/react-label ^2.1.7` |
| `eslint.config.mjs` | PR #1 flat-config rewrite + PR #3's scripts/tests/public ignores |
| `.nvmrc` | `22` (Node 22 LTS — matches `Dockerfile` `node:22-slim` + deploy docs; PR #3's `24.22.3` would break the Docker engines check) |
| `src/lib/mock-db.ts` | Restore the full 15,014-line demo mock (PR #1 gutted it; blob-verified copy of main's version is staged locally) |

Already pushed to RC **before** the merges (no-conflict paths): hardened
`.github/workflows/ci.yml`*, `.gitleaks.toml`, `backend/tests/test_platform.py` (dynamic date),
`backend/tests/test_freelancers_directory.py`, `backend/app/worker.py`,
`backend/app/routers/health.py`, and these four reports.

\* ci.yml note: the GitHub App token cannot write workflow files (403 on
`.github/workflows/ci.yml` — verified twice). If the push did not land, apply it manually
(the exact content is in this repo's working set + `docs/production/08` B6 instructions):
open the RC branch on github.com → edit `.github/workflows/ci.yml` → paste → commit.

## 5. Canonical model / migration / API inventory (PR #1 + PR #2 overlap resolved)

- ONE `Freelancer` model (PR #1's, table `freelancers`, org-scoped) — PR #2's variant rejected
  (duplicate table definition).
- ONE ordered Alembic chain, single head:
  `551dec1a8d9d → c3f8a1d62e90 → a4f9b2c3d7e1 (freelancers) → e8f4a2b6c9d1 (bench network) → b6d2e8f4a1c7 (jobs.weekly_pay)`.
  Both PRs use the same revision id `a4f9b2c3d7e1` — no duplicate migration ids.
- ONE freelancers API surface: `/api/v1/freelancers` (directory CRUD, `app/routers/freelancers.py`)
  and `/api/v1/network/*` (bench portal, `compat_v1.py`) — separate features kept separate.
- Tests: bench v1/v2 suite (`test_compat_freelancers.py`, 289 lines) + directory CRUD suite
  (`test_freelancers_directory.py`) — both run in the verified 102-test run.

## 6. Honest remaining gaps

- PostgreSQL runtime verification of the full suite happens in CI (the hardened backend job runs
  pytest **on the PostgreSQL service**); locally only Alembic + parity was verified without a PG
  server.
- Docker build not verifiable in this sandbox (no docker daemon) — blocker documented in report 11.
- Gitleaks not verifiable locally (no binary) — CI job added; first run is the proof.
- The RC is COMPLETE after: (a) owner merges the three PRs in the §3 order, (b) the §4 correction
  files are pushed (one word in chat), (c) CI is green on the result.
