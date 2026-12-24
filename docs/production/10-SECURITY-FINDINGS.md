# 10 — Security Findings (release-candidate audit, 14-Dec-2026)

Scope: backend auth/authz/tenancy, sensitive-data handling, frontend token handling, CI supply
chain. Fixes marked FIXED are in the RC working set with test evidence in report 12.

## P1 — fixed in this RC

| # | Finding | Evidence | Fix |
|---|---------|----------|-----|
| S1 | CORS `allow_methods` missing `PUT` | `backend/app/main.py:76` (main) | FIXED — `["GET","POST","PUT","PATCH","DELETE","OPTIONS"]` |
| S2 | Celery worker silently falls back to `memory://` broker when `REDIS_URL` missing — tasks lost on restart, no cross-process delivery | `backend/app/worker.py:18` | FIXED — `ConfigurationError` at import in production without `REDIS_URL` (fail-closed, same rule as `DATABASE_URL`) |
| S3 | `/health/ready` readiness ignored a configured-but-down Redis; always HTTP 200 | `backend/app/routers/health.py:43-44` | FIXED — Redis in the `ok` computation; 503 + `"status":"degraded"` when not ok |
| S4 | Login rate limiter was per-process (in-memory deque) — with `uvicorn --workers 2` an attacker gets 2× the budget and every replica resets the window | `backend/app/deps.py:125-149` | FIXED — Redis-backed limiter (`arym:login-rl:<key>`, INCR+EXPIRE 300s, 10 attempts); per-process fallback only when `REDIS_URL` unset (dev/tests), warn-logged on Redis errors so logins never hard-fail on a cache blip |
| S5 | Frontend fell back to the localStorage demo mock whenever `NEXT_PUBLIC_API_BASE_URL` was empty — a production build with a missing build-arg would serve FAKE data silently | `src/lib/api-client.ts:120-125` | FIXED — production builds throw `ApiError(503)` instead of entering mock mode; dev keeps the mock |
| S6 | CI ran backend tests on SQLite only; no dependency-vulnerability audit; no secret scanning | main `.github/workflows/ci.yml` | FIXED — hardened ci.yml: pytest against the PostgreSQL service, `pip-audit -r requirements.txt`, gitleaks full-history job; conftest honors the CI `DATABASE_URL` override |

## P2 — documented, NOT fixed in this RC (deliberate; needs product decision / owner input)

| # | Finding | Evidence | Recommendation |
|---|---------|----------|----------------|
| S7 | JWT access + refresh tokens stored in `localStorage` — any XSS exfiltrates both | `src/lib/api-client.ts:12,32,79,98` | Move refresh token to an HttpOnly, Secure, SameSite cookie; keep access token in memory. Migration touches login/refresh/logout and the API client — schedule as its own reviewed change, do not rush it into this RC |
| S8 | `SENSITIVE_DATA_KEY` has no rotation story — losing it makes all SSN/DOB ciphertext unreadable; reusing it across environments weakens both | `backend/app/settings.py:32`, `backend/app/services.py` | Document key custody (password manager + encrypted offsite copy), then add a versioned-key rotation path (`key_id` column + re-encrypt job) in a dedicated change |
| S9 | 36 legacy Next.js API routes (`src/app/api/**`) remain in the tree — sandbox-era surfaces (Prisma + mock-db imports) that duplicate the FastAPI contract | `src/app/api/**/route.ts` | They are dormant in the RC (frontend calls go to FastAPI or the client-side mock, not these paths), but they are attack surface. Gate the whole directory behind an env flag or delete in a follow-up PR after a route-by-route audit |
| S10 | compat_v1 ancillary stubs return fake success (`/tasks` empty, crash/maintenance marks ok, `/clients/coversheets` empty) | `backend/app/routers/compat_v1.py:2206-2253` | Benign (empty-list responses), but each stub should either grow a real table or return `501` so the frontend can show an honest state. Notifications/tasks are now REAL (PR #1); the rest is a short list |
| S11 | Secondary-admin privilege rides `feature_overrides.secondary_admin_emails` on the org row rather than a stored role | `compat_v1.py:_frontend_user` | Works and is audited, but org-level JSON overrides are easy to mis-edit. Consider a proper org-membership role table in v2 |

## P3 — notes

- Sensitive vault: SSN/DOB encrypted at rest (AES-GCM, `SENSITIVE_DATA_KEY`), recruiter surfaces
  read masked values only, one-time secure-fill links never re-display full values, access is
  logged (`SensitiveAccessLog`). Design verified in `backend/app/services.py`,
  `routers/sensitive.py`, `src/lib/secure-store.ts` (blob-identical to main).
- Tenant isolation: every org-scoped query filters by the JWT org (`deps.org_scope`), cross-org
  ids return 404; bench endpoints re-verify `network_visible` + open status per request; a
  freelancer can only ever reach `/api/v1/network/*`, `/auth/me`, notifications and the split
  PATCH on their own submissions (`deps.py:require_auth`). Covered by
  `test_tenant_isolation_freelancer_scoped_to_own_org` and the directory CRUD isolation tests.
- CI supply chain: gitleaks allowlist covers only CI dummy secrets and test fixtures (existing
  `.gitleaks.toml` semantics kept); pip-audit is a hard gate — currently clean.
