#!/bin/bash
# Final boot: dev server + engine, regenerate the seed snapshot from REAL
# yahoo prices, final endpoint sweep. All within one call.
set -u
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; pkill -f "next-server" 2>/dev/null; pkill -f "bun index.ts" 2>/dev/null; sleep 1

setsid nohup bun run dev >> dev.log 2>&1 < /dev/null &
next_ok=0
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -m 4 -w "%{http_code}" http://localhost:3000/ 2>/dev/null)
  [ "$code" = "200" ] && { next_ok=1; echo "[boot] next ready (${i}s)"; break; }
  sleep 1
done
[ "$next_ok" = "1" ] || { echo "[boot] FAIL next"; tail -20 dev.log; exit 1; }

eng_ok=0
for i in $(seq 1 40); do
  curl -s -m 2 http://127.0.0.1:3103/healthz 2>/dev/null | rg -q '"ok":true' && { eng_ok=1; echo "[boot] engine healthy (${i}s)"; break; }
  sleep 1
done
[ "$eng_ok" = "1" ] || { echo "[boot] FAIL engine"; rg "instrumentation|engine" dev.log | tail -5; exit 1; }

echo "[boot] waiting 15s for yahoo poll to fill the universe…"
sleep 15

echo "== regenerate seed snapshot from REAL prices =="
bun run scripts/gen-seed-snapshot.ts 2>&1 | tail -3
python3 - <<'EOF'
import json
d = json.load(open('src/lib/seed-snapshot.json'))
r = (d.get('quotes') or {}).get('RELIANCE.NS') or {}
n = (d.get('quotes') or {})
print(f"seed: {len(n)} quotes, {len(d.get('indices') or [])} indices, generatedAt={d.get('generatedAt')}")
print(f"RELIANCE.NS in seed: ltp={r.get('ltp')} ({type(r.get('ltp')).__name__}) src={r.get('source')}")
nums = all(isinstance(q.get('ltp'), (int, float)) for q in n.values() if q.get('ltp') is not None)
print("[seed] all-ltp-numbers:", "PASS" if nums else "FAIL")
EOF

echo "== final endpoint sweep =="
for ep in "market/quotes?symbols=RELIANCE.NS" "market/indices" "market/gainers-losers" "market/status" "market/news?limit=4"; do
  code=$(curl -s -o /dev/null -m 10 -w "%{http_code}" "http://localhost:3000/api/$ep")
  echo "  /api/$ep -> $code"
done

curl -s -m 10 "http://localhost:3000/api/market/status" | python3 -c "
import json,sys
d = json.load(sys.stdin)['data']
eng = d.get('engine') or {}
r = eng.get('resolver') or {}
print('  status: quality=', eng.get('quality'), '| yahoo=', (r.get('yahoo') or {}).get('status'), '| disk.loaded=', (r.get('disk') or {}).get('loaded'), '| angel=', (r.get('angel') or {}).get('enabled'))"
echo "[boot] DONE"
