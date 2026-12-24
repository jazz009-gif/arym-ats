# Node.js backend rewrite — assessment (10-Dec-2026)

**Sawal:** "backend ko Node.js me kar do taaki Hostinger ke managed Node.js
plans par chal jaye."

**Verdict: abhi NAHI.** Hostinger VPS (sasta option) par FastAPI backend +
Node.js frontend ka current combo production-ready hai. Rewrite ka cost/risk
uski saving se bahut bada hai.

## Scope numbers (audit 10-Dec-2026)

| Area | Size | Notes |
|---|---|---|
| `compat_v1.py` | 2,828 lines | v1 API compatibility + bench v2 (questions, negotiate, inbox, my-stats, submit) |
| `models.py` | 678 lines | 48 tables, tenancy FKs, sensitive-data columns |
| Routers | 10 files | auth/org/billing/platform/sensitive/files/ingestion/health/freelancers/compat_v1 |
| Tests | 90 pytest | tenancy, billing, security, bench v2 flows — ye coverage port ke baad dubara banana padega |
| Auth | argon2 + JWT + MFA (pyotp) | refresh rotation, login-attempt throttling |
| Security | AES-GCM-256 at-rest encryption | SENSITIVE_DATA_KEY — SSN/DOB (`app/services.py`) |
| Async | Celery + Redis pipeline | retry/backoff + DLQ replay |
| DB | SQLAlchemy 2.0 + Alembic 5-migration chain | **Postgres parity verified** (90/90 PG par pass) |
| Billing | Stripe-compatible webhooks | sandbox/live switches |

**Fair estimate:** 3–4 hafte ka disciplined port + test parity, phir billing/
tenancy/sensitive-data paths par regression risk permanently. Ye ek session ka
kaam nahi — aur aadha-done port production me kabhi mat daalo.

## Cost comparison

- **Hostinger VPS (KVM 2 class):** backend jaisa hai waisa chalega — deploy
  runbook ready hai (`docs/DEPLOY_HOSTINGER_VPS.md`). Entry VPS plans sasti
  range me aate hain (current pricing Hostinger site par check karo).
- **Rewrite:** hafton ka engineering + do codebases ka maintenance + coverage
  rebuild. Node.js plans ki monthly saving iske saamne negligible hai.

## Jab karna hi ho (phased, safe option)

1. **Strangler pattern:** naya Node.js (Fastify/NestJS) service sirf NEW
   endpoints ke liye, `compat_v1.py` ko untouched rakho.
2. Contract tests dono taraf (same request/response fixtures jo abhi pytest me
   hain, unhe JS me reuse karo).
3. Endpoint-by-endpoint traffic switch (nginx route level), billing webhooks
   sabse last me.
4. SQLite dev-parity bhi maintain rakhna (tests default in-memory sqlite par
   chalte hain, TEST_DATABASE_URL se PG parity — ye pattern naye service me
   bhi adopt karo).

## Aaj ka production answer (rewrite ke bina)

- Frontend: **already Node.js** — Next.js 16 standalone, systemd unit +
  PM2 ecosystem dono ready (`deploy/`).
- Backend: Python FastAPI VPS par — PostgreSQL **verified**, fail-closed
  settings, deploy kit ready.
- Ye combo Hostinger VPS par day-1 deploy ho sakta hai.
