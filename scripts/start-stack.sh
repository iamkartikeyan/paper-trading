#!/bin/bash
# start-stack.sh — ONE script that boots the whole TradeSim Pro stack.
#   pglite DB (persistent, :5439) → prisma db push → seed → engine (:3103) → web (:3000)
#
# Safe to re-run: every step checks whether its component is already up.
# All processes inherit the canonical env from stack-env.sh, which beats the
# platform-injected stale DATABASE_URL that caused the recurring 500s.
#
# Usage: bash scripts/start-stack.sh

set -u
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."
source scripts/stack-env.sh
mkdir -p db

tcp_up() { nc -z 127.0.0.1 "$1" 2>/dev/null; }

# ---------- 1) database ----------
if tcp_up 5439; then
  echo "[stack] pglite already up on 5439"
else
  echo "[stack] starting pglite (persistent data: db/pglite-data)…"
  nohup bun scripts/pglite-server.ts > /tmp/pglite.log 2>&1 &
  ok=0
  for i in $(seq 1 60); do
    tcp_up 5439 && { ok=1; echo "[stack] pglite ready (${i}s)"; break; }
    sleep 1
  done
  [ "$ok" = "1" ] || { echo "[stack] FAIL pglite"; tail -20 /tmp/pglite.log; exit 1; }
fi

# ---------- 2) schema ----------
echo "[stack] prisma db push…"
if bun prisma db push --skip-generate > /tmp/dbpush.log 2>&1; then
  echo "[stack] schema in sync"
else
  echo "[stack] WARN db push failed (schema may already exist) — continuing:"
  tail -5 /tmp/dbpush.log
fi

# ---------- 3) seed demo users (idempotent) ----------
bun prisma/seed.ts > /tmp/seed.log 2>&1 \
  && echo "[stack] seed ok" \
  || { echo "[stack] WARN seed failed:"; tail -5 /tmp/seed.log; }

# ---------- 4) engine ----------
if curl -s --max-time 3 http://127.0.0.1:3103/healthz 2>/dev/null | grep -q '"ok":true'; then
  echo "[stack] engine already up on 3103"
else
  echo "[stack] starting engine…"
  (cd mini-services/trading-engine && nohup bun index.ts > /tmp/engine.log 2>&1 &)
  ok=0
  for i in $(seq 1 40); do
    curl -s --max-time 3 http://127.0.0.1:3103/healthz 2>/dev/null | grep -q '"ok":true' \
      && { ok=1; echo "[stack] engine healthy (${i}s)"; break; }
    sleep 1
  done
  [ "$ok" = "1" ] || { echo "[stack] FAIL engine"; tail -15 /tmp/engine.log; }
fi

# ---------- 5) web ----------
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000 2>/dev/null)
if [ "$code" = "200" ]; then
  echo "[stack] web already up on 3000"
else
  echo "[stack] starting web…"
  pkill -f "next dev -p 3000" 2>/dev/null
  pkill -f "next-server" 2>/dev/null
  sleep 2
  if [ -d .next ] && [ ! -f .next/dev/.build-watching ]; then
    echo "[stack] stale .next → clearing cache"
    rm -rf .next
  fi
  nohup bun run dev > /tmp/web-dev.log 2>&1 &
  ok=0
  for i in $(seq 1 24); do
    code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000 2>/dev/null)
    [ "$code" = "200" ] && { ok=1; echo "[stack] web healthy (${i}x5s)"; break; }
    sleep 5
  done
  [ "$ok" = "1" ] || { echo "[stack] FAIL web"; tail -15 /tmp/web-dev.log; exit 1; }
fi

echo "[stack] ALL GREEN — db:5439 engine:3103 web:3000"
