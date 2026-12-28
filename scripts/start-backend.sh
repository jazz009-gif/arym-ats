#!/usr/bin/env bash
# ARYM ATS — start the FastAPI backend (sandbox preview stack).
# The sandbox recycle kills processes; the frontend (.env) auto-wires to
# /backend-proxy -> 127.0.0.1:8000, so ONLY this script needs re-running
# after a recycle. DB + seed persist in work/arym-ats/backend/arym_dev.db.
#
# Usage: bash /home/z/my-project/scripts/start-backend.sh
set -euo pipefail
cd /home/z/my-project/work/arym-ats/backend

export DATABASE_URL="sqlite:///./arym_dev.db"
# Fail-closed settings require a non-empty HMAC key outside production;
# this is the sandbox dev secret (not used in any deployment).
export SECRET_KEY="arym-sandbox-dev-secret-2026"

# Seed only on a fresh database (seed_dev.py exits early when org exists).
if [ ! -f arym_dev.db ]; then
  .venv/bin/python seed_dev.py
fi

exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
