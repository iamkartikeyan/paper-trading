#!/bin/bash
# keep-web-alive.sh — TradeSim Pro web server watchdog.
# Checks every 20s; restarts `bun run dev` whenever port 3000 stops
# responding. Designed to be launched by cron revival or manually:
#   nohup bash scripts/keep-web-alive.sh > /tmp/web-watchdog.log 2>&1 &

cd /home/z/my-project
LOCK=/tmp/web-watchdog.lock
LOG=/tmp/web-watchdog.log

# --- single instance guard ---
if [ -f "$LOCK" ] && kill -0 "$(cat $LOCK)" 2>/dev/null; then
  echo "$(date '+%F %T') watchdog already running (pid $(cat $LOCK)) — exiting"
  exit 0
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT

echo "$(date '+%F %T') watchdog started (pid $$)"

start_web() {
  echo "$(date '+%F %T') [DOWN] port 3000 not responding → starting web server"
  # kill any zombie dev processes first (they block the port / stale state)
  pkill -f "next dev -p 3000" 2>/dev/null
  pkill -f "next-server" 2>/dev/null
  sleep 2
  # stale build cache causes corrupted-chunk crashes after abrupt kills —
  # clear it only when it was left behind by an unclean shutdown
  if [ -d .next ] && [ ! -f .next/dev/.build-watching ]; then
    echo "$(date '+%F %T') stale .next detected → clearing cache"
    rm -rf .next
  fi
  (nohup bun run dev > /tmp/web-dev.log 2>&1 &)
}

wait_healthy() {
  # dev server needs time to compile; poll up to 90s
  for i in $(seq 1 18); do
    code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000)
    if [ "$code" = "200" ]; then
      echo "$(date '+%F %T') [UP] web server healthy (HTTP 200)"
      return 0
    fi
    sleep 5
  done
  echo "$(date '+%F %T') [WARN] web server did not become healthy in 90s"
  return 1
}

while true; do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 8 http://localhost:3000)
  if [ "$code" != "200" ]; then
    start_web
    wait_healthy || true
  fi
  sleep 20
done
