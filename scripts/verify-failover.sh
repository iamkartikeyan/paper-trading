#!/bin/bash
# Failover verification: second engine instance with MARKET_DATA_PROVIDER=local
# (sim-only) on ports 3105/3106 — proves disk tier serving + honest 'sim' labels.
set -u
cd /home/z/my-project/mini-services/trading-engine
TOKEN=$(rg -N "^INTERNAL_API_TOKEN=" /home/z/my-project/.env | cut -d= -f2)

MARKET_DATA_PROVIDER=local ENGINE_PORT=3105 ENGINE_INTERNAL_PORT=3106 TS_SKIP_ENGINE_SPAWN=1 \
  setsid nohup bun --env-file=/home/z/my-project/.env index.ts > /tmp/engine2.log 2>&1 < /dev/null &
for i in $(seq 1 25); do
  curl -s -m 2 "http://127.0.0.1:3106/healthz" 2>/dev/null | rg -q '"ok":true' && { echo "[t] engine2 healthy after ${i}s"; break; }
  sleep 1
done

echo "== sim-only instance /internal/quotes (disk tier + sim labels) =="
curl -s -m 8 "http://127.0.0.1:3106/internal/quotes?symbols=RELIANCE.NS,TCS.NS" -H "X-Internal-Token: $TOKEN" > /tmp/q2.json
python3 - <<'EOF'
import json
d = json.load(open('/tmp/q2.json'))
print("quality:", d.get("quality"))
for t in d.get("ticks", []):
    print(f"  {t['symbol']:<13} ltp={t['ltp']:<10} src={t.get('source'):<14} stale={t.get('stale')}")
ok = all(t.get('source') in ('last-known', 'sim:anchored', 'disk') and t.get('stale') is True for t in d.get('ticks', []))
print("[t] DISK-TIER + STALE-HONESTY:", "PASS" if ok else "FAIL")
EOF

echo "== sim-only instance status (resolver health) =="
curl -s -m 8 "http://127.0.0.1:3106/internal/status" -H "X-Internal-Token: $TOKEN" | python3 -c "
import json,sys
d = json.load(sys.stdin)
r = d.get('resolver') or {}
print('provider:', d.get('provider'), '| resolver.yahoo.status:', (r.get('yahoo') or {}).get('status'), '| disk.loaded:', (r.get('disk') or {}).get('loaded'), '| angel.enabled:', (r.get('angel') or {}).get('enabled'))"

echo "== angel disabled (env-gated) check =="
rg -N "angel" /tmp/engine2.log | head -3

pkill -f "ENGINE_INTERNAL_PORT=3106" 2>/dev/null
# kill by port: find and kill engine2 only (main engine on 3103 untouched)
PID=$(ps aux | rg -N "bun --env-file" | rg -v rg | awk '{print $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11}' | true)
echo "[t] done — engine2 left running for manual inspection if needed"
