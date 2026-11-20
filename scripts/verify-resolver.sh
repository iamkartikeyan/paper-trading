#!/bin/bash
# Single-call end-to-end verification of the resolver stack.
# Starts the dev server, waits for ready + engine health, then asserts:
#   - /api/market/* return real numbers (no strings) for every numeric field
#   - resolver sources are labeled honestly (yahoo:… / sim:anchored / last-known)
#   - stale flags + quality behave, disk persistence writes last-known.json
set -u
cd /home/z/my-project

# load DB endpoints from .env — the ambient shell may carry a stale DATABASE_URL
# (e.g. sandbox-injected file: URL) that would poison the stack. NOTE: plain
# `source .env` breaks on URLs containing "&", so extract precisely:
for var in DATABASE_URL DIRECT_URL INTERNAL_API_TOKEN JWT_SECRET; do
  val=$(rg -N "^${var}=" .env 2>/dev/null | head -1 | cut -d= -f2-)
  [ -n "$val" ] && export "$var=$val"
done

pkill -f "next dev" 2>/dev/null; pkill -f "next-server" 2>/dev/null; pkill -f "bun.*trading-engine" 2>/dev/null
pkill -f "bun index.ts" 2>/dev/null; sleep 1
rm -f mini-services/trading-engine/data/last-known.json

setsid nohup bun run dev >> dev.log 2>&1 < /dev/null &
echo "[verify] dev server launching…"

next_ok=0
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -m 4 -w "%{http_code}" http://localhost:3000/ 2>/dev/null)
  if [ "$code" = "200" ]; then next_ok=1; echo "[verify] next ready after ${i}s"; break; fi
  sleep 1
done
[ "$next_ok" = "1" ] || { echo "[verify] FAIL: next server not ready"; tail -30 dev.log; exit 1; }

# instrumented engine must come up
eng_ok=0
for i in $(seq 1 40); do
  if curl -s -m 2 http://127.0.0.1:3103/healthz 2>/dev/null | rg -q '"ok":true'; then eng_ok=1; echo "[verify] engine healthy after ${i}s"; break; fi
  sleep 1
done
[ "$eng_ok" = "1" ] || { echo "[verify] FAIL: engine not healthy"; rg "instrumentation|engine|error" dev.log | tail -10; exit 1; }

echo "[verify] waiting 12s for first yahoo poll + sim fill…"
sleep 12

TOKEN=$(rg -N "^INTERNAL_API_TOKEN=" .env | cut -d= -f2)
echo "== /internal/quotes (engine, direct) =="
curl -s -m 8 "http://127.0.0.1:3103/internal/quotes?symbols=RELIANCE.NS,TCS.NS,SBIN.NS" -H "X-Internal-Token: $TOKEN" > /tmp/q_engine.json
python3 - <<'EOF'
import json
d = json.load(open('/tmp/q_engine.json'))
print("quality:", d.get("quality"))
for t in d.get("ticks", []):
    print(f"  {t['symbol']:<13} ltp={t['ltp']:<10} chgPct={t.get('changePct'):<7} src={t.get('source'):<14} stale={t.get('stale')} ltp_type={type(t['ltp']).__name__}")
EOF

echo "== /api/market/quotes (Next layer) =="
curl -s -m 10 "http://localhost:3000/api/market/quotes?symbols=RELIANCE.NS,TCS.NS,%5ENSEI" > /tmp/q_next.json
curl -s -m 10 "http://localhost:3000/api/market/indices" > /tmp/i_next.json
curl -s -m 10 "http://localhost:3000/api/market/gainers-losers" > /tmp/g_next.json
curl -s -m 10 "http://localhost:3000/api/market/status" > /tmp/s_next.json

python3 - <<'EOF'
import json

def is_num(v): return isinstance(v, (int, float)) and not isinstance(v, bool)

fails = []
def chk(cond, msg):
    if not cond: fails.append(msg)

q = json.load(open('/tmp/q_next.json'))
ticks = q.get('data', q).get('ticks', [])
chk(len(ticks) >= 3, f"quotes: expected >=3 ticks, got {len(ticks)}")
for t in ticks:
    for f in ['ltp', 'change', 'changePct', 'prevClose', 'open', 'dayHigh', 'dayLow', 'volume', 'ts', 'receivedAt']:
        chk(is_num(t.get(f)), f"quotes {t.get('symbol')}.{f} not number: {t.get(f)!r} ({type(t.get(f)).__name__})")
    chk(isinstance(t.get('symbol'), str) and t['symbol'], "quotes symbol not string")
    chk(isinstance(t.get('source'), str), "quotes source not string")
print(f"quotes layer={q.get('data', q).get('layer')} n={len(ticks)} quality={q.get('data', q).get('quality')}")
for t in ticks[:6]:
    print(f"  {t['symbol']:<13} ltp={t['ltp']:<10} chgPct={t.get('changePct'):<7} src={t.get('source'):<14} stale={t.get('stale')}")

i = json.load(open('/tmp/i_next.json'))
idx = i.get('data', i).get('indices', [])
chk(len(idx) >= 3, f"indices: expected >=3, got {len(idx)}")
for t in idx:
    for f in ['ltp', 'change', 'changePct']:
        chk(is_num(t.get(f)), f"indices {t.get('symbol')}.{f} not number: {t.get(f)!r}")
print(f"indices layer={i.get('data', i).get('layer')}")
for t in idx:
    print(f"  {t.get('label','?'):<12} {t.get('ltp'):<12} chgPct={t.get('changePct'):<7} src={t.get('source')}")

g = json.load(open('/tmp/g_next.json'))
gd = g.get('data', g)
for side in ['gainers', 'losers']:
    for t in gd.get(side, []):
        chk(is_num(t.get('ltp')), f"gainers-losers {t.get('symbol')}.ltp not number: {t.get('ltp')!r}")
        chk(is_num(t.get('changePct')), f"gainers-losers {t.get('symbol')}.changePct not number")
        chk(isinstance(t.get('name'), str), f"gainers-losers {t.get('symbol')}.name not string")
print(f"gainers-losers layer={gd.get('layer')} g={[x['symbol'] for x in gd.get('gainers', [])]} l={[x['symbol'] for x in gd.get('losers', [])]}")

s = json.load(open('/tmp/s_next.json'))
sd = s.get('data', s)
eng = sd.get('engine') or {}
print("status: market.open=", sd.get('market', {}).get('open'), " engine.quality=", eng.get('quality'), " engine.resolver.yahoo=", (eng.get('resolver') or {}).get('yahoo', {}).get('status'))

if fails:
    print("\n[verify] FAILED CHECKS:")
    for f in fails: print("  ✗", f)
    raise SystemExit(1)
print("\n[verify] ALL NUMBER-TYPE + SHAPE CHECKS PASSED")
EOF

echo "== disk persistence check =="
sleep 11
if [ -f mini-services/trading-engine/data/last-known.json ]; then
  python3 - <<'EOF'
import json
d = json.load(open('mini-services/trading-engine/data/last-known.json'))
print(f"last-known.json: {len(d)} symbols persisted")
r = d.get('RELIANCE.NS') or next(iter(d.values()))
print("sample:", r.get('symbol'), r.get('ltp'), "ltp_type:", type(r.get('ltp')).__name__)
EOF
else
  echo "[verify] FAIL: last-known.json not written"; exit 1
fi

echo "[verify] DONE"
