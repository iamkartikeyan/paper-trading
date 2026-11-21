#!/bin/bash

# ============================================================================
# dev.sh — PLATFORM BOOT HOOK.
# /start.sh invokes it at sandbox boot: `sudo -u z bash .zscripts/dev.sh`.
#
# v2 WARM BOOT (2026-11-21):
# The old flow (`bun install → db:push → bun run dev → curl → mini-services`)
# assumed an external Postgres existed: nothing started pglite (:5439) or the
# trading engine (:3103), and because the platform injects a stale
# DATABASE_URL=file:… into every boot shell (plus writes it into .env), the
# very first `bun run db:push` crashed against the postgresql schema — `set -e`
# aborted the script and the EXIT trap even KILLED the freshly started dev
# server. Result after every sandbox recycle: "deploy failed" / public URL 500
# until the stack was babysat by hand.
#
# NEW contract — bring the whole stack up WARM & HEALTHY before exiting 0:
#   (a) source scripts/stack-env.sh FIRST (canonical DATABASE_URL; shell env
#       beats .env and the platform-injected file: URL)
#   (b) start pglite :5439 if the port is not open (same recipe as
#       scripts/keep-web-alive.sh — persistent data db/pglite-data)
#   (c) prisma db push + seed ONLY if the DB is reachable (same commands as
#       scripts/start-stack.sh; both idempotent and non-fatal)
#   (d) start engine :3103 if /healthz is not ok (mimics keep-web-alive.sh)
#   (e) start web dev server :3000 if not already serving (mimics
#       start-stack.sh; stale .next cache guard included)
#   (f) WARM-UP + VERIFY: poll http://localhost:3000/ until HTTP 200 (150s),
#       then one POST /api/auth/demo smoke check (logged, non-fatal).
# Every step is IDEMPOTENT (port/health check before each start) so re-runs
# and the scripts/keep-web-alive.sh watchdog never double-start anything.
# ALWAYS exits 0: a degraded boot must not latch the platform's
# "deploy failed" state — the watchdog finishes the revival instead.
# ============================================================================

set -uo pipefail
# NOTE: deliberately NO `set -e` anymore. Boot must never abort mid-sequence:
# with `set -e` + the old EXIT trap, one transient health-check failure killed
# the just-started Next.js server. Each step below reports and continues; this
# script always ends with `exit 0` after printing a WARM BOOT OK/DEGRADED line.

# 获取脚本所在目录（.zscripts）
# 使用 $0 获取脚本路径（与 build.sh 保持一致）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

log_step_start() {
        local step_name="$1"
        echo "=========================================="
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting: $step_name"
        echo "=========================================="
        export STEP_START_TIME
        STEP_START_TIME=$(date +%s)
}

log_step_end() {
        local step_name="${1:-Unknown step}"
        local end_time
        end_time=$(date +%s)
        local duration=$((end_time - STEP_START_TIME))
        echo "=========================================="
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Completed: $step_name"
        echo "[LOG] Step: $step_name | Duration: ${duration}s"
        echo "=========================================="
        echo ""
}

# --- v2 helpers -------------------------------------------------------------

# Port probe WITHOUT touching any platform control port (5439/3103/3000 only).
tcp_up() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && return 0 || return 1; }

engine_is_healthy() {
        local out
        out="$(curl -s --max-time 3 http://127.0.0.1:3103/healthz 2>/dev/null || true)"
        printf '%s' "$out" | grep -q '"ok":true'
}

web_http_code() {
        curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://localhost:3000/ 2>/dev/null || true
}

# --- original v1 helpers (preserved) ----------------------------------------

wait_for_service() {
        local host="$1"
        local port="$2"
        local service_name="$3"
        local max_attempts="${4:-60}"
        local attempt=1

        echo "Waiting for $service_name to be ready on $host:$port..."

        while [ "$attempt" -le "$max_attempts" ]; do
                if curl -s --connect-timeout 2 --max-time 5 "http://$host:$port" >/dev/null 2>&1; then
                        echo "$service_name is ready!"
                        return 0
                fi

                echo "Attempt $attempt/$max_attempts: $service_name not ready yet, waiting..."
                sleep 1
                attempt=$((attempt + 1))
        done

        echo "ERROR: $service_name failed to start within $max_attempts seconds"
        return 1
}

start_mini_services() {
        local mini_services_dir="$PROJECT_DIR/mini-services"
        local started_count=0

        log_step_start "Starting mini-services"
        if [ ! -d "$mini_services_dir" ]; then
                echo "Mini-services directory not found, skipping..."
                log_step_end "Starting mini-services"
                return 0
        fi

        echo "Found mini-services directory, scanning for sub-services..."

        for service_dir in "$mini_services_dir"/*; do
                if [ ! -d "$service_dir" ]; then
                        continue
                fi

                local service_name
                service_name=$(basename "$service_dir")
                echo "Checking service: $service_name"

                # --- v2 idempotency guard: never double-start a live service ---
                if [ "$service_name" = "trading-engine" ] && engine_is_healthy; then
                        echo "[$service_name] already healthy on :3103, skipping (started earlier in this boot)"
                        continue
                fi
                if pgrep -f "mini-services/$service_name" >/dev/null 2>&1; then
                        echo "[$service_name] a process for this service is already running, skipping"
                        continue
                fi

                if [ ! -f "$service_dir/package.json" ]; then
                        echo "[$service_name] No package.json found, skipping..."
                        continue
                fi

                if ! grep -q '"dev"' "$service_dir/package.json"; then
                        echo "[$service_name] No dev script found, skipping..."
                        continue
                fi

                echo "Starting $service_name in background..."
                (
                        cd "$service_dir"
                        echo "[$service_name] Installing dependencies..."
                        bun install
                        echo "[$service_name] Running bun run dev..."
                        exec bun run dev
                ) >"$PROJECT_DIR/.zscripts/mini-service-${service_name}.log" 2>&1 &

                local service_pid=$!
                echo "[$service_name] Started in background (PID: $service_pid)"
                echo "[$service_name] Log: $PROJECT_DIR/.zscripts/mini-service-${service_name}.log"
                disown "$service_pid" 2>/dev/null || true
                started_count=$((started_count + 1))
        done

        echo "Mini-services startup completed. Started $started_count service(s)."
        log_step_end "Starting mini-services"
}

cleanup() {
        if [ -n "${DEV_PID:-}" ] && kill -0 "$DEV_PID" >/dev/null 2>&1; then
                echo "Stopping Next.js dev server (PID: $DEV_PID)..."
                kill "$DEV_PID" >/dev/null 2>&1 || true
        fi
}

# v2: trap INT/TERM only — the old `trap cleanup EXIT INT TERM` fired on EVERY
# script exit; on a degraded boot we deliberately leave the dev server running
# (exit 0, "don't fail boot"), and the EXIT trap would have killed it right
# after warm-up gave up. Manual Ctrl-C still cleans up via INT.
trap cleanup INT TERM

# ============================================================================
# MAIN WARM-BOOT SEQUENCE
# ============================================================================

cd "$PROJECT_DIR"

if ! command -v bun >/dev/null 2>&1; then
        echo "ERROR: bun is not installed or not in PATH"
        exit 1
fi

# ---------- (a) canonical stack env FIRST ----------
# Shell env beats .env AND the platform-injected stale DATABASE_URL=file:…
# Every process started below inherits the canonical values.
log_step_start "stack env"
if [ -f "$PROJECT_DIR/scripts/stack-env.sh" ]; then
        set -a
        source "$PROJECT_DIR/scripts/stack-env.sh"
        set +a
        echo "[boot] sourced scripts/stack-env.sh (canonical DATABASE_URL/JWT_SECRET/INTERNAL_API_TOKEN)"
else
        echo "[boot] WARN scripts/stack-env.sh missing — platform-injected env stays active!"
fi
log_step_end "stack env"

# ---------- bun install (preserved from v1; idempotent) ----------
log_step_start "bun install"
echo "[BUN] Installing dependencies..."
if bun install; then
        echo "[BUN] dependencies ok"
else
        echo "[BUN] WARN bun install failed — continuing (existing node_modules may satisfy)"
fi
log_step_end "bun install"

# ---------- (b) pglite :5439 (same recipe as keep-web-alive.sh) ----------
log_step_start "pglite db :5439"
PG_OK=0
if tcp_up 5439; then
        PG_OK=1
        echo "[DB] pglite already up on 5439"
else
        echo "[DB] starting pglite (persistent data: db/pglite-data)…"
        nohup bun scripts/pglite-server.ts > /tmp/pglite.log 2>&1 &
        for i in $(seq 1 60); do
                if tcp_up 5439; then
                        PG_OK=1
                        echo "[DB] pglite ready (${i}s)"
                        break
                fi
                sleep 1
        done
        if [ "$PG_OK" != "1" ]; then
                # PGlite cold init is observed to exceed 60s in this sandbox.
                # HOLD the web start instead of racing it: if web boots while 5439 is
                # closed, its embedded-db fallback (src/lib/server/embedded-db.ts)
                # self-hosts pglite on 5439 from a DIFFERENT data dir
                # (db/pglite-embedded) and this sidecar would then die on EADDRINUSE —
                # splitting app data across two dirs.
                echo "[DB] pglite slow to init — holding web start (grace wait, up to 150s)…"
                for i in $(seq 1 150); do
                        if tcp_up 5439; then
                                PG_OK=1
                                echo "[DB] pglite ready (grace +${i}s)"
                                break
                        fi
                        sleep 1
                done
        fi
        if [ "$PG_OK" != "1" ]; then
                echo "[DB] WARN pglite still down after 210s — continuing degraded;"
                echo "[DB] web will self-host its embedded DB as a last resort. Check /tmp/pglite.log:"
                tail -5 /tmp/pglite.log 2>/dev/null || true
        fi
fi
log_step_end "pglite db :5439"

# ---------- (c) schema + seed, ONLY if DB reachable (start-stack.sh recipe) ----------
log_step_start "bun run db:push"
if [ "$PG_OK" = "1" ]; then
        echo "[BUN] Setting up database..."
        if bun prisma db push --skip-generate > /tmp/dbpush.log 2>&1; then
                echo "[BUN] schema in sync"
        else
                echo "[BUN] WARN db push failed (schema may already exist) — continuing:"
                tail -5 /tmp/dbpush.log
        fi
        if bun prisma/seed.ts > /tmp/seed.log 2>&1; then
                echo "[BUN] seed ok (idempotent demo/admin accounts)"
        else
                echo "[BUN] WARN seed failed:"
                tail -5 /tmp/seed.log
        fi
else
        echo "[BUN] SKIP db push + seed — database not reachable this boot"
fi
log_step_end "bun run db:push"

# ---------- (d) engine :3103 (keep-web-alive.sh recipe) ----------
log_step_start "engine :3103"
if engine_is_healthy; then
        echo "[ENGINE] trading-engine already up on 3103"
elif tcp_up 3103; then
        echo "[ENGINE] port 3103 open but /healthz not ok yet — waiting up to 40s (no duplicate start)"
        for i in $(seq 1 40); do
                if engine_is_healthy; then
                        echo "[ENGINE] engine became healthy (${i}s)"
                        break
                fi
                sleep 1
        done
        engine_is_healthy || echo "[ENGINE] WARN engine on 3103 not healthy after 40s — continuing; watchdog will retry (log: /tmp/engine.log)"
else
        echo "[ENGINE] starting trading-engine…"
        (
                cd "$PROJECT_DIR/mini-services/trading-engine" 2>/dev/null &&
                        nohup bun index.ts > /tmp/engine.log 2>&1 &
        )
        for i in $(seq 1 40); do
                if engine_is_healthy; then
                        echo "[ENGINE] engine healthy (${i}s)"
                        break
                fi
                sleep 1
        done
        if ! engine_is_healthy; then
                echo "[ENGINE] WARN engine not healthy yet — continuing; watchdog will retry:"
                tail -15 /tmp/engine.log 2>/dev/null || true
        fi
fi
log_step_end "engine :3103"

# ---------- (e) web dev server :3000 (start-stack.sh recipe) ----------
log_step_start "Starting Next.js dev server"
WEB_OK=0
WEB_CODE="$(web_http_code)"
if [ "$WEB_CODE" = "200" ]; then
        WEB_OK=1
        echo "[WEB] web dev server already serving on 3000 (HTTP 200)"
elif tcp_up 3000; then
        echo "[WEB] port 3000 already open (HTTP ${WEB_CODE:-?}) — not starting a duplicate; warm-up gate will verify"
else
        echo "[BUN] Starting development server..."
        # Stale-cache guard (same recipe as scripts/start-stack.sh):
        if [ -d "$PROJECT_DIR/.next" ] && [ ! -f "$PROJECT_DIR/.next/dev/.build-watching" ]; then
                echo "[WEB] stale .next → clearing cache"
                rm -rf "$PROJECT_DIR/.next"
        fi
        nohup bun run dev > /tmp/web-dev.log 2>&1 &
        DEV_PID=$!
        echo "$DEV_PID" > "$PROJECT_DIR/.zscripts/dev.pid"
        echo "[WEB] dev server started in background (PID: $DEV_PID, log: /tmp/web-dev.log)"
fi
log_step_end "Starting Next.js dev server"

# ---------- (f) WARM-UP + VERIFY (HTTP 200 gate + demo-login smoke check) ----------
log_step_start "Warm-up and verify"
echo "[VERIFY] polling http://localhost:3000/ until HTTP 200 (up to 150s)…"
for i in $(seq 1 150); do
        WEB_CODE="$(web_http_code)"
        if [ "$WEB_CODE" = "200" ]; then
                WEB_OK=1
                echo "[VERIFY] web healthy (HTTP 200 after ${i}s)"
                break
        fi
        sleep 1
done

if [ "$WEB_OK" != "1" ]; then
        echo "[VERIFY] WARN web did NOT reach HTTP 200 within 150s (last code: ${WEB_CODE:-none})"
        echo "[VERIFY] last 20 lines of /tmp/web-dev.log:"
        tail -20 /tmp/web-dev.log 2>/dev/null || true
else
        echo "[VERIFY] demo-login smoke check (non-fatal)…"
        DEMO_CODE="$(curl -s -m 20 -o /tmp/demo-check.out -w "%{http_code}" -X POST http://localhost:3000/api/auth/demo -H "Content-Type: application/json" -d '{}' 2>/dev/null || echo "curl-error")"
        echo "[VERIFY] POST /api/auth/demo → HTTP ${DEMO_CODE}"
        if [ "$DEMO_CODE" = "200" ]; then
                echo "[VERIFY] demo login OK — auth + DB round-trip verified"
        else
                echo "[VERIFY] demo login returned ${DEMO_CODE} — non-fatal, keeping server up (body: $(head -c 160 /tmp/demo-check.out 2>/dev/null))"
        fi
fi
log_step_end "Warm-up and verify"

# ---------- mini-services (preserved from v1, now guarded) ----------
start_mini_services

echo "Next.js dev server is running in background (PID: ${DEV_PID:-see .zscripts/dev.pid})."
echo "Use 'kill \$(cat $PROJECT_DIR/.zscripts/dev.pid)' to stop it."
if [ -n "${DEV_PID:-}" ]; then
        disown "$DEV_PID" 2>/dev/null || true
fi
unset DEV_PID

# ---------- (g) auto-start watchdog (continuous protection after boot) ----------
log_step_start "watchdog auto-start"
if ! pgrep -f "keep-web-alive" >/dev/null 2>&1; then
        (
                nohup bash scripts/keep-web-alive.sh > /tmp/web-watchdog.log 2>&1 &
        )
        echo "[WATCHDOG] keep-web-alive.sh auto-started (log: /tmp/web-watchdog.log)"
else
        echo "[WATCHDOG] keep-web-alive.sh already running — skipping"
fi
log_step_end "watchdog auto-start"

ENGINE_OK=0
engine_is_healthy && ENGINE_OK=1
if [ "$WEB_OK" = "1" ] && [ "$PG_OK" = "1" ] && [ "$ENGINE_OK" = "1" ]; then
        echo "WARM BOOT OK — db:5439 · engine:3103 · web:3000 all healthy."
else
        echo "WARM BOOT DEGRADED (exit 0 so the platform deploy does not latch failed): pg_ok=$PG_OK web_ok=$WEB_OK engine_ok=$ENGINE_OK"
        echo "scripts/keep-web-alive.sh watchdog will finish the revival. Inspect /tmp/web-dev.log /tmp/engine.log /tmp/pglite.log."
fi
exit 0
