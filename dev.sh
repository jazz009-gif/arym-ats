#!/usr/bin/env bash
# ARYM ATS — development mode (full stack) in one command.
#
#   bash dev.sh              start backend + frontend, wait until both answer, print demo logins
#   bash dev.sh --setup      only install dependencies and prepare the dev database (no servers)
#   bash dev.sh --check      verify only: dependencies, database, both servers, Bench end to end
#   bash dev.sh --stop       stop servers started by `bash dev.sh`
#   bash dev.sh -p 3001      same, with the frontend on another port (other options go to `next dev`)
#
# Servers left behind by an earlier run (for example when the launcher was
# killed) are taken over instead of started twice. A backend that was started
# some other way and already answers on the API port is simply used.
#
# The settings exported below are DEV-ONLY demo values (the same ones
# backend/seed_dev.py uses) and apply only to the processes started here.
# Stop the servers with Ctrl+C.
set -euo pipefail

cd "$(dirname "$0")"
ROOT="$(pwd)"
API_PORT="${API_PORT:-8000}"
WEB_PORT="${WEB_PORT:-3000}"
RUN_DIR="$ROOT/.dev-run"
BACKEND_PID=""
FRONTEND_PID=""
export ENV=local
export DATABASE_URL="${DATABASE_URL:-sqlite:///./dev_local.db}"
export SECRET_KEY="${SECRET_KEY:-dev-secret-key-0123456789abcdef0123456789abcdef}"
export SENSITIVE_DATA_KEY="${SENSITIVE_DATA_KEY:-dev-sensitive-key-0123456789abcdef0123}"
export BACKEND_INTERNAL_URL="${BACKEND_INTERNAL_URL:-http://127.0.0.1:${API_PORT}}"

say() { printf '%s\n' "$*"; }
fail() { say "FAIL: $*"; exit 1; }

cmd="${1:-}"
WEB_ARGS=()
if [ "$cmd" != "--setup" ] && [ "$cmd" != "--check" ] && [ "$cmd" != "--stop" ]; then
  # Not one of the three commands: the arguments are options for `next dev`
  # (for example `npm run dev -- -p 3001`), except the frontend port, which the
  # readiness check below needs as well.
  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help)
        say "usage: bash dev.sh [-p <port>] [next dev options] | --setup | --check | --stop"
        exit 0 ;;
      -p|--port)
        [ $# -ge 2 ] || fail "$1 needs a port number"
        WEB_PORT="$2"; shift 2 ;;
      --port=*) WEB_PORT="${1#*=}"; shift ;;
      *) WEB_ARGS+=("$1"); shift ;;
    esac
  done
fi

ensure_deps() {
  if [ ! -x backend/.venv/bin/python ]; then
    say "-> backend/.venv is missing: creating it and installing requirements"
    python3 -m venv backend/.venv
    backend/.venv/bin/pip install -q -r backend/requirements.txt
  fi
  if [ ! -d node_modules/next ]; then
    say "-> node_modules is missing: npm ci"
    npm ci --no-audit --no-fund
  fi
}

db_scalar() {  # one value from the dev database (dev.sh's own SQLite file only)
  ( cd backend && .venv/bin/python - "$1" <<'PY'
import sqlite3
import sys

try:
    row = sqlite3.connect("dev_local.db").execute(sys.argv[1]).fetchone()
    print(row[0] if row else 0)
except sqlite3.OperationalError:   # e.g. no alembic_version table yet
    print(0)
PY
  )
}

migrate() {  # run one alembic command; on failure show why instead of dying silently
  local out
  if ! out="$(cd backend && .venv/bin/python -m alembic "$@" 2>&1)"; then
    printf '%s\n' "$out" | tail -n 12
    fail "alembic $* failed — see above"
  fi
  printf '%s\n' "$out" | tail -n 1
}

ensure_db() {
  # The dev database can be in three states:
  #   nothing built yet -> the migrations build it
  #   migrated, older   -> the migrations bring it up to date
  #   never stamped     -> built by create_all() (the old seed), every column
  #                        already present: record the head, do not replay
  case "${DATABASE_URL}" in
    sqlite:///dev_local.db|sqlite:///./dev_local.db|"")
      if [ "$(db_scalar "SELECT count(*) FROM sqlite_master WHERE type='table'")" = "0" ]; then
        migrate upgrade head
      elif [ "$(db_scalar "SELECT count(*) FROM alembic_version")" = "0" ]; then
        migrate stamp head
      else
        migrate upgrade head
      fi
      ;;
    *) migrate upgrade head ;;
  esac
  ( cd backend && .venv/bin/python seed_dev.py )   # exits by itself when already seeded
}

pattern_of() {  # command-line text that identifies the two servers
  case "$1" in
    # the real cmdline is "uvicorn app.main:app" (module:attr, with a colon!)
    backend) echo 'uvicorn app\.main[:.]app' ;;
    *) echo '\.bin/next|bin/next' ;;
  esac
}

process_cmdline() { tr '\0' ' ' < "/proc/$1/cmdline" 2>/dev/null; }  # one line, arguments separated by spaces

is_ours() {  # <pid> <pattern>: is this pid really one of the two servers?
  [ -n "$1" ] || return 1
  if [ -r "/proc/$1/cmdline" ]; then process_cmdline "$1" | grep -qaE "$2"; else kill -0 "$1" 2>/dev/null; fi
}

# A pid file alone proves nothing (after a restart the number can belong to
# another program), so a recorded pid counts only while it is really our server.
recorded() {  # <name>: print the pid of our server if an earlier run left it running
  local pid
  pid="$(cat "$RUN_DIR/$1.pid" 2>/dev/null || true)"
  if [ -n "$pid" ] && is_ours "$pid" "$(pattern_of "$1")"; then echo "$pid"; else return 1; fi
}

other_launcher() {  # a running `dev.sh` that starts servers, other than this one
  local pid line
  for pid in $(pgrep -u "$(id -u)" -f 'dev\.sh' 2>/dev/null); do
    [ "$pid" != "$$" ] && [ "$pid" != "$PPID" ] || continue
    line="$(process_cmdline "$pid")"
    # the whole command is "bash dev.sh [options]" — not a longer command line that merely mentions it
    printf '%s\n' "$line" | grep -qE '^([^ ]+ )?([^ ]*/)?dev\.sh( -.*)?[[:space:]]*$' || continue
    case "$line" in *--check*|*--stop*|*--setup*) continue ;; esac
    echo "$pid"
    return 0
  done
  return 1
}

gone() { [ -n "$1" ] && ! kill -0 "$1" 2>/dev/null; }  # a server this run is responsible for has exited

children_of() { pgrep -u "$(id -u)" -P "$1" 2>/dev/null; }

server_tree() {  # <pid>: the pid and every worker child under it (recursively)
  local p
  for p in $(children_of "$1"); do server_tree "$p"; done
  echo "$1"
}

looks_like_server() {  # <pid> <name>: alive and really one of this server's processes?
  local line pat
  pat="$(pattern_of "$2")"
  case "$2" in
    backend) pat="$pat|spawn_main" ;;      # uvicorn --reload worker (multiprocessing)
    *) pat="$pat|next-server" ;;           # the child of `next dev` that holds the port
  esac
  [ -r "/proc/$1/cmdline" ] || return 1
  line="$(process_cmdline "$1")"
  [ -n "$line" ] || return 1
  printf '%s\n' "$line" | grep -qaE "$pat"
}

api_up() { curl -fsS "http://127.0.0.1:${API_PORT}/health/ready" 2>/dev/null | grep -q '"database":true'; }

web_up() { curl -fsS -o /dev/null "http://localhost:${WEB_PORT}/" 2>/dev/null; }

stop_server() {  # <pid> <name>: stop a server, but only if it is really the one that was recorded
  local file="$RUN_DIR/$2.pid" pattern p children=""
  pattern="$(pattern_of "$2")"
  if [ -n "$1" ] && is_ours "$1" "$pattern"; then
    # the reload worker (uvicorn) and the next-server child hold the port even
    # when the parent dies — so collect the tree first, then stop all of it
    children="$(server_tree "$1" | grep -vx -e "$1")"
    kill -TERM "$1" 2>/dev/null || true
    for p in $children; do
      looks_like_server "$p" "$2" && kill -TERM "$p" 2>/dev/null || true
    done
    # give the servers a few seconds to shut down cleanly, then force-kill
    i=0
    while is_ours "$1" "$pattern" && [ "$i" -lt 15 ]; do sleep 0.2; i=$((i+1)); done
    if is_ours "$1" "$pattern"; then kill -KILL "$1" 2>/dev/null || true; fi
    for p in $children; do
      if kill -0 "$p" 2>/dev/null && looks_like_server "$p" "$2"; then kill -KILL "$p" 2>/dev/null || true; fi
    done
  fi
  if [ -z "$1" ] || [ "$(cat "$file" 2>/dev/null)" = "$1" ]; then rm -f "$file"; fi
}

stop() {
  local name pid
  for name in backend frontend; do
    pid="$(cat "$RUN_DIR/$name.pid" 2>/dev/null || true)"
    stop_server "$pid" "$name"
  done
}

start() {
  local pid port
  mkdir -p "$RUN_DIR"
  if pid="$(other_launcher)"; then
    fail "dev.sh is already running (pid $pid) — the app is at http://localhost:${WEB_PORT}. Stop it with: bash dev.sh --stop"
  fi
  if pid="$(recorded backend)"; then
    say "-> backend: left running by an earlier run (pid $pid) — taking it over"
    BACKEND_PID="$pid"
  elif api_up; then
    say "-> backend: port ${API_PORT} already answers like the ARYM backend — using that one"
  else
    ( cd backend && exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --reload ) \
      > "$RUN_DIR/backend.log" 2>&1 &
    BACKEND_PID=$!
    echo "$BACKEND_PID" > "$RUN_DIR/backend.pid"
  fi
  if pid="$(recorded frontend)"; then
    say "-> frontend: left running by an earlier run (pid $pid) — taking it over"
    FRONTEND_PID="$pid"
    port="$(process_cmdline "$pid" | grep -oE ' -p [0-9]+' | grep -oE '[0-9]+' || true)"
    [ -z "$port" ] || WEB_PORT="$port"
  else
    if web_up; then
      say "-> NOTE: port ${WEB_PORT} is already used by another server (not one started by dev.sh)."
      say "   If the browser shows an old version of the app, stop that server and run this again."
    fi
    node_modules/.bin/next dev -p "$WEB_PORT" ${WEB_ARGS[@]+"${WEB_ARGS[@]}"} > "$RUN_DIR/frontend.log" 2>&1 &
    FRONTEND_PID=$!
    echo "$FRONTEND_PID" > "$RUN_DIR/frontend.pid"
  fi
  trap cleanup EXIT
  trap 'cleanup; exit 130' INT
  trap 'cleanup; exit 143' TERM
}

cleanup() {  # stops the servers this run is responsible for; a backend started elsewhere keeps running
  trap - INT TERM
  stop_server "$BACKEND_PID" backend
  stop_server "$FRONTEND_PID" frontend
  BACKEND_PID=""
  FRONTEND_PID=""
}

wait_ready() {
  local i api=0 web=0
  for i in $(seq 1 90); do
    [ "$api" = 1 ] || { api_up && api=1; }
    [ "$web" = 1 ] || { web_up && web=1; }   # first call compiles the page
    if [ "$api" = 1 ] && [ "$web" = 1 ]; then return 0; fi
    if gone "$BACKEND_PID"; then fail "backend exited — last lines of backend.log: $(tail -n 4 "$RUN_DIR/backend.log")"; fi
    if gone "$FRONTEND_PID"; then fail "frontend exited — last lines of frontend.log: $(tail -n 4 "$RUN_DIR/frontend.log")"; fi
    sleep 1
  done
  fail "servers did not answer within 90s (see $RUN_DIR)"
}

hold() {  # stay in the foreground while both servers run; stop if one of them exits
  while sleep 3; do
    if gone "$BACKEND_PID" || ! api_up; then
      fail "backend stopped — last lines of backend.log: $(tail -n 4 "$RUN_DIR/backend.log")"
    fi
    if gone "$FRONTEND_PID"; then
      fail "frontend stopped — last lines of frontend.log: $(tail -n 4 "$RUN_DIR/frontend.log")"
    fi
  done
}

banner() {
  say ""
  say "ARYM ATS — development mode is running"
  say "  app    http://localhost:${WEB_PORT}   (or http://127.0.0.1:${WEB_PORT})"
  say "  api    http://127.0.0.1:${API_PORT}/docs"
  say "  logs   .dev-run/backend.log and .dev-run/frontend.log"
  say ""
  say "  Demo logins (the login page buttons fill in the same accounts):"
  say "    Freelancer  freelancer@example.com / Freelancer@123   Bench portal: Dashboard / Jobs / Submissions"
  say "    Manager     manager@example.com / Manager@123        Bench inbox on the dashboard + the Network tab"
  say "    Admin       admin@example.com / Admin@12345          Network tab (ARYM Bench console)"
  say "    Recruiter   recruiter@example.com / Recruiter@123    no Bench tab by design (recruiters are not on the network)"
  say ""
  say "  Stop: Ctrl+C, or: bash dev.sh --stop"
  say ""
}

bench_e2e() {  # freelancer login + stats THROUGH the frontend proxy (browser -> Next -> backend)
  backend/.venv/bin/python - "$WEB_PORT" <<'PY'
import json
import sys
import urllib.request

base = f"http://localhost:{sys.argv[1]}/backend-proxy/api/v1"


def call(path, payload=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(base + path, data=json.dumps(payload).encode() if payload else None, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read() or b"null")


login = call("/auth/login", {"email": "freelancer@example.com", "password": "Freelancer@123"})
stats = call("/network/my-stats", token=login["access_token"])
print(f"freelancer weekly earning total = {stats['total_weekly_earning']}")
PY
}

check() {
  local bad=0 head cur
  report() { if [ "$2" = 0 ]; then say "ok    $1"; else say "FAIL  $1"; bad=1; fi; }

  if [ -x backend/.venv/bin/python ]; then report "backend virtualenv (backend/.venv)" 0
  else report "backend virtualenv missing — run: bash dev.sh" 1; fi
  if [ -d node_modules/next ]; then report "frontend dependencies (node_modules)" 0
  else report "node_modules missing — run: npm ci (or bash dev.sh)" 1; fi

  if [ -x backend/.venv/bin/python ]; then
    head="$(cd backend && .venv/bin/python -m alembic heads 2>/dev/null | grep -oE '^[0-9a-f]{12}' | head -n 1 || true)"
    cur="$(cd backend && .venv/bin/python -m alembic current 2>/dev/null | grep -oE '^[0-9a-f]{12}' | head -n 1 || true)"
    if [ -n "$head" ] && [ "$head" = "$cur" ]; then report "database schema is at head ($head)" 0
    else report "database schema: current='${cur:-none}' head='${head:-unknown}' — run: bash dev.sh" 1; fi
  fi

  if api_up; then
    report "backend answers /health/ready on :${API_PORT}" 0
  else report "backend is not answering on :${API_PORT} — run: bash dev.sh" 1; fi

  if web_up; then
    report "frontend answers on :${WEB_PORT}" 0
  else report "frontend is not answering on :${WEB_PORT} — run: bash dev.sh" 1; fi

  if bench_e2e > /dev/null 2>&1; then report "Bench end to end (freelancer login + stats through the frontend proxy): $(bench_e2e 2>/dev/null)" 0
  else report "Bench end to end through the frontend proxy" 1; fi

  say ""
  [ "$bad" = 0 ] && say "DEV CHECK: PASS" || say "DEV CHECK: FAILED"
  exit "$bad"
}

case "$cmd" in
  --check) check ;;
  --stop) stop; say "stopped" ;;
  --setup) ensure_deps; ensure_db; say "setup done — start with: bash dev.sh (or npm run dev)" ;;
  *)
    ensure_deps
    ensure_db
    start
    wait_ready
    banner
    hold
    ;;
esac
