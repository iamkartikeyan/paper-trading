#!/bin/bash
# One-shot: repair sandbox stack + rebuild deploy bundle + verify. Logs to /tmp/deploy-prep.log
set -u
cd /home/z/my-project
echo "=== [$(date '+%F %T')] deploy-prep started ==="

echo "--- Phase 1: stack repair ---"
pgrep -f pglite-server >/dev/null 2>&1 || { echo "starting pglite-server"; nohup bun scripts/pglite-server.ts > /tmp/pglite.log 2>&1 & }
for i in $(seq 1 40); do (exec 3<>/dev/tcp/127.0.0.1/5439) 2>/dev/null && { echo "db:up after try $i"; break; }; sleep 2; done
(exec 3<>/dev/tcp/127.0.0.1/5439) 2>/dev/null && echo "db:up" || echo "db:down (web embedded-db will self-host)"
bash scripts/start-stack.sh > /tmp/startstack-repair.log 2>&1
echo "start-stack exit: $?"
pgrep -f keep-web-alive >/dev/null 2>&1 || { nohup bash scripts/keep-web-alive.sh > /tmp/web-watchdog.log 2>&1 & echo "watchdog started"; }

echo "--- Phase 2: rebuild deploy bundle ---"
BUILD_ID=$(date +%s)
if BUILD_ID=$BUILD_ID bash .zscripts/build.sh > /tmp/build-prep.log 2>&1; then
  echo "BUILD_OK id=$BUILD_ID"
else
  echo "BUILD_RETRY id=$BUILD_ID"
  BUILD_ID=$(date +%s)
  if BUILD_ID=$BUILD_ID bash .zscripts/build.sh >> /tmp/build-prep.log 2>&1; then echo "BUILD_OK id=$BUILD_ID"; else echo "BUILD_FAILED id=$BUILD_ID"; fi
fi
TARBALL=/tmp/build_fullstack_$BUILD_ID.tar.gz
if [ -f "$TARBALL" ]; then
  echo "tarball_size: $(du -h $TARBALL | cut -f1)"
  echo "db_entries: $(tar -tzf $TARBALL | grep -c '^./db/')"
  echo "embedded_dir_env: $(tar -xzOf $TARBALL ./start.sh | grep -c 'EMBEDDED_DB_DATA_DIR')"
  echo "readiness_loop: $(tar -xzOf $TARBALL ./start.sh | grep -c 'ATTEMPT -lt 15')"
  echo "conditional_url_left: $(tar -xzOf $TARBALL ./start.sh | grep -c 'DATABASE_URL:-')"
else
  echo "NO TARBALL for BUILD_ID=$BUILD_ID; tail of build log:"
  tail -15 /tmp/build-prep.log
fi

echo "--- Phase 3: verify stack (up to 150s for web) ---"
for i in $(seq 1 15); do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 --max-time 8)
  echo "web check $i: $CODE"
  [ "$CODE" = "200" ] && break
  sleep 10
done
if [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000 --max-time 8)" != "200" ]; then
  echo "web still down - starting dev server directly"
  pgrep -f "next dev|next-server" >/dev/null 2>&1 || { nohup bun run dev > /tmp/web-dev.log 2>&1 & }
  for i in $(seq 1 15); do
    CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 --max-time 8)
    [ "$CODE" = "200" ] && { echo "web:200 after direct start (try $i)"; break; }
    sleep 10
  done
fi
echo "final_web: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000 --max-time 8)"
echo "final_engine: $(curl -s http://127.0.0.1:3103/healthz --max-time 8)"
(exec 3<>/dev/tcp/127.0.0.1/5439) 2>/dev/null && echo "final_db:up" || echo "final_db:down"
echo "final_auth: $(curl -s -m 30 -X POST http://localhost:3000/api/auth/demo -H 'Content-Type: application/json' -d '{}' | head -c 60)"
echo "final_watchdog: $(pgrep -fc keep-web-alive || echo 0) instance(s)"
echo "=== [$(date '+%F %T')] deploy-prep finished ==="
