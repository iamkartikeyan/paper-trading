#!/bin/bash
# keep-web-alive.sh (v2) — TradeSim Pro stack watchdog.
# Guards ALL THREE stack components, not just web:
#   pglite DB :5439  ·  engine :3103  ·  web :3000
# Revives whichever is down, with the canonical env from stack-env.sh
# (defeats the platform-injected stale DATABASE_URL=file:…).
#
# Launch:  nohup bash scripts/keep-web-alive.sh > /tmp/web-watchdog.log 2>&1 &

cd /home/z/my-project
source scripts/stack-env.sh
LOCK=/tmp/web-watchdog.lock

if [ -f "$LOCK" ] && kill -0 "$(cat $LOCK)" 2>/dev/null; then
  echo "$(date '+%F %T') watchdog already running (pid $(cat $LOCK)) — exiting"
  exit 0
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT

echo "$(date '+%F %T') watchdog v2 started (pid $$)"

tcp_up() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && exec 3>&- && return 0 || return 1; }

revive_db() {
  echo "$(date '+%F %T') [DOWN] pglite :5439 → starting (persistent db/pglite-data)"
  nohup bun scripts/pglite-server.ts > /tmp/pglite.log 2>&1 &
  for i in $(seq 1 30); do
    tcp_up 5439 && { echo "$(date '+%F %T') [UP] pglite ready"; return 0; }
    sleep 2
  done
  echo "$(date '+%F %T') [WARN] pglite did not come up in 60s"
  return 1
}

revive_engine() {
  echo "$(date '+%F %T') [DOWN] engine :3103 → starting"
  (
    [ -f scripts/stack-env.sh ] && set -a && source scripts/stack-env.sh && set +a
    cd mini-services/trading-engine && nohup bun index.ts > /tmp/engine.log 2>&1 &
  )
  for i in $(seq 1 20); do
    curl -s --max-time 3 http://127.0.0.1:3103/healthz 2>/dev/null | rg -q '"ok":true' \
      && { echo "$(date '+%F %T') [UP] engine healthy"; return 0; }
    sleep 2
  done
  echo "$(date '+%F %T') [WARN] engine did not become healthy in 40s"
  return 1
}

revive_web() {
  echo "$(date '+%F %T') [DOWN] web :3000 → starting"
  pkill -f "next dev -p 3000" 2>/dev/null
  pkill -f "next-server" 2>/dev/null
  sleep 2
  if [ -d .next ] && [ ! -f .next/dev/.build-watching ]; then
    echo "$(date '+%F %T') stale .next detected → clearing cache"
    rm -rf .next
  fi
  nohup bun run dev > /tmp/web-dev.log 2>&1 &
  for i in $(seq 1 18); do
    code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000 2>/dev/null)
    if [ "$code" = "200" ]; then
      echo "$(date '+%F %T') [UP] web server healthy (HTTP 200)"
      return 0
    fi
    sleep 5
  done
  echo "$(date '+%F %T') [WARN] web did not become healthy in 90s"
  return 1
}

while true; do
  tcp_up 5439 || { revive_db && { bun prisma db push --skip-generate > /tmp/dbpush.log 2>&1 || true; }; }
  curl -s --max-time 5 http://127.0.0.1:3103/healthz 2>/dev/null | rg -q '"ok":true' || revive_engine
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 8 http://localhost:3000 2>/dev/null)
  [ "$code" = "200" ] || revive_web
  sleep 20
done
