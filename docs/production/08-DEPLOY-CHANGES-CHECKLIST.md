# 08 — Deploy Changes Checklist (v175, Phase 1)

Ek hi sawaal ka jawab: "deploy ke liye kya-kya change karna hai, aur mujhe kaise pata chalega?"
Har item ke saath VERIFIED-OUTPUT likha hai — wo dekh lena, kaam hua.

## A. Code-side (bhai/main karega) — Phase 1 push ho gaya (branch `phase1-ci-hardening`, 14-Dec)

| # | Change | File(s) | Verified output |
|---|--------|---------|-----------------|
| A1 | PostgreSQL migration bug fix — 94 columns ka plain-string `CURRENT_TIMESTAMP` (PG pe DDL-time crash, GitHub pe fix hua tha, local tree me nahi tha) | `backend/alembic/versions/551dec1a8d9d_*.py`, `backend/app/models.py` | GitHub main pe already fixed (a0228d6); is branch me skip — non-destructive delta |
| A2 | PG driver + email-validator requirements me (missing thi — clean server pe `alembic` aur `EmailStr` import hi fail hota) | `backend/requirements.txt` | GitHub main pe already present (81ce75e); is branch me skip |
| A3 | Pinned lock file (exact tested versions) | `backend/requirements.lock.txt` | 16 deps pinned — **pushed** |
| A4 | CI me backend tests ab REAL PostgreSQL pe chalenge (SQLite nahi) + rollback drill (downgrade/re-upgrade) | `.github/workflows/ci.yml` | ci.yml me edit ready hai — **push me workflow-file permission nahi tha, owner ko manually apply karna hai** (dekh B7) |
| A5 | CI me dependency-vulnerability audit (pip-audit) + secret scanning (gitleaks) — addendum B ke gaps closed | `.github/workflows/ci.yml`, `.gitleaks.toml` | .gitleaks.toml **pushed**; ci.yml ka hissa B7 me |
| A6 | Node pin (engines >=24 + .nvmrc 24.22.3) | `package.json`, `.nvmrc` | dono **pushed** |
| A7 | Time-bomb test fix (hardcoded 2026-12-01 expire ho gayi thi — Dec-1 ke baad har CI run red) | `backend/tests/test_platform.py` | dynamic now+7d — **pushed** |
| A8 | conftest ab postgresql:// DATABASE_URL ko override ki tarah maanta hai (garbage value pe SQLite fallback) | `backend/tests/conftest.py` | **pushed** |
| A9 | Lint scope: scripts/tests/public vendor eslint-ignored | `eslint.config.mjs` | **pushed**; lint CI step abhi deferred (repo me known eslint error candidate-detail.tsx:1494) |

## B. Owner-side (TU karega) — isi order me

| # | Kya | Kahan | Kaise pata chalega (verified output) |
|---|-----|-------|--------------------------------------|
| B1 | Hetzner account + CX22 order (4 GB, monthly billing, EUR 4.99 ≈ Rs 499) — Ubuntu 24.04 | hetzner.com | Server IP email mila + console me "Running" |
| B2 | .com domain register (Namecheap/Porkbun, ~Rs 925 first year) | registrar | Domain "Active" dashboard me |
| B3 | Cloudflare free account + domain add karke NS Cloudflare pe point | cloudflare.com | CF "Active" badge domain ke aage |
| B4 | GitHub repo CI result dekh: PR #3 (`phase1-ci-hardening` → main) ke Checks/Actions tab — jobs green | github.com/jazz009-gif/arym-ats → Pull requests → #3 → Checks | Green ticks = backend/frontend suites pass; **yahi hai proof** |
| B5 | CI green dikhne pe mera STOP report padh ke GO bolna — tab main PR merge karta hu | chat | Mera STOP report + tera GO |
| B6 | ci.yml manually apply karna (workflow-file permission GitHub App ke paas nahi hai — 3 min ka kaam): github.com pe branch `phase1-ci-hardening` khol → `.github/workflows/ci.yml` edit → `download/ci.yml` ka content paste → commit | github.com | Branch pe naya commit "Apply Phase-1 ci.yml" dikhega |
| B7 | Paisa rule yaad rakh: **CI green + STOP/GO ke baad hi** B1-B3 khareedna — pehla mahina total Rs 1,423 (VPS Rs 499 + domain Rs 925), isse zyada abhi kuch nahi | — | — |

## C. Progress tracking — "kaise pata chalega"

1. **Har baar main code change karunga to** chat me change-list milegi (kya file, kya kaam, kya output) + worklog.md me Task ID — ye rule already fix hai.
2. **CI badge** = code ka sach. PR #3 Checks green = deploy-ready code; red = ruk, mujhe job ka naam + error line bhej.
3. **Server pe**: `docker compose ps` + `/health/live` 200 = app zinda; `alembic current` = head match = DB sahi.
4. **Paisa**: pehla mahina Rs 1,423 — isse zyada abhi kuch mat kharch.

## D. Abhi ka state (sach, 14-Dec)

- Backend (GitHub main): pytest 71/71 green tha SQLite pe — par CI Dec-1 se red chal raha tha time-bomb test ki wajah se (**ab fix pushed**)
- Frontend: tsc 0, eslint 0 errors (local v175), bun 437/437
- Migration: round-trip clean; PG execution proof = PR #3 CI pe (B4)
- Phase-1 delta: **7 files pushed** branch `phase1-ci-hardening` pe (commits 1f14b8f → 6c1e436); ci.yml 1 file baaki (B6 manual apply)
- Freelancer/bench kaam: PR #1 + PR #2 open hain, main pe merge NAHI hua — CI green hone ke baad rebase karke merge honge
- Blocker: B4 (CI dekhna) + B6 (ci.yml paste) + B5 (GO) — bas itna bacha; **Rs 0 kharch hua hai ab tak**
