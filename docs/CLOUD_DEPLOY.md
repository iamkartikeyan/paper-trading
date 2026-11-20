# TradeSim Pro — Cloud Deployment Guide

Backend ka poori tarah cloud pe chalane ke do raste hain. Dono me provider
stack (Angel One WS + Finnhub WS/REST + Yahoo + resolver) same rehta hai.

## Architecture recap

```
browser ── SSE/socket.io ── engine (cloud)                    engine ke andar:
            │                  ├─ angel   SmartAPI WS  (NSE tier-1)      resolver picks
            ├─ REST /snapshot  ├─ finnhub trades WS (US tier-1)          freshest source
            └─ Next.js API     ├─ yahoo    1-min poll (backup)           per symbol:
                               ├─ disk     last-known.json               angel → finnhub →
                               └─ sim      anchored micro-walk           yahoo → sim → disk
```

## Option A — Render Blueprint (recommended, ~10 min)

1. Repo GitHub pe push karo.
2. Render dashboard → **New → Blueprint** → repo select karo — `render.yaml`
   se `tradesim-engine` + `tradesim-web` dono ban jayenge.
3. Engine service ke **Environment** me ye secrets bharo:
   - `FINNHUB_API_KEY` — Finnhub key (US real-time)
   - `ANGEL_API_KEY`, `ANGEL_CLIENT_CODE`, `ANGEL_PIN`, `ANGEL_TOTP_SECRET`
     — chaaron aane pe NSE real-time ticks khud start ho jayenge
     (watchdog miss-window pe auto re-login karta hai)
   - `JWT_SECRET`, `INTERNAL_API_TOKEN` — web wale se SAME value
4. Engine deploy hone ke baad uska public URL copy karo
   (`https://tradesim-engine-xxxx.onrender.com`) aur web service me set karo:
   - `NEXT_PUBLIC_WS_URL = <engine-url>`
   - `NEXT_PUBLIC_WS_PATH = /engine-ws`
   - `ENGINE_INTERNAL_URL = <engine-url>`
   phir web ko **Manual Deploy → Deploy latest commit** karo
   (`NEXT_PUBLIC_*` build-time pe bake hota hai).
5. Free tier ke sleep se bachne ke liye UptimeRobot/Laravel-ping
   `https://tradesim-engine-xxxx.onrender.com/healthz` pe 10-min interval ka
   monitor lagao — SSE clients khud bhi service awake rakhte hain jab logged in.

> Engine `ENGINE_COMBINED_PORT=1` ke saath chalta hai: ek hi public port pe
> `/internal/*` (token-guarded), `/healthz` aur socket.io. Isliye sirf $PORT
> expose karna padta hai.

## Option B — Docker VPS (docker-compose, full control)

```bash
cp .env.example .env    # secrets + FINNHUB_API_KEY + ANGEL_* bharna
docker compose up -d --build
docker compose exec web npx prisma migrate deploy --schema prisma/schema.prisma
```

Caddy `:8080` pe web serve karta hai aur `/engine-ws/*` ko engine pe proxy
karta hai — web me `NEXT_PUBLIC_WS_URL=/` + `NEXT_PUBLIC_WS_PATH=/engine-ws/socket.io`
build args do (ya sandbox jaisa gateway mode default rehne do).

## Local / sandbox (current preview)

Kuch nahi karna — `bun run dev` ke instrumentation khud engine spawn karta
hai aur root `.env` (FINNHUB_API_KEY / ANGEL_API_KEY) inherit hota hai.
Engine status: `GET :3003/healthz` ya internal status API se
`resolver.finnhub` / `resolver.angel` dikhta hai.

## Angel One — 4 credentials kyun chahiye?

`ANGEL_API_KEY` (X-APIKey) sirf app identify karta hai. SmartAPI login
`generateSession(clientCode, PIN, TOTP)` chahta hai, isliye:

| Env var | Kahan se milega |
| --- | --- |
| `ANGEL_API_KEY` | SmartAPI app ka app-key |
| `ANGEL_CLIENT_CODE` | Angel One login ID |
| `ANGEL_PIN` | Account ka 4-digit MPIN |
| `ANGEL_TOTP_SECRET` | SmartAPI TOTP enable karne pe dikhne wala base32 secret |

Chaaron set hone pe engine boot pe `WebSocketV2` connect karke saare tracked
NSE tokens subscribe karta hai — resolver turant angel ko priority deta hai,
aur jab tak ticks fresh hain yahoo khud-ba-khud override nahi karega.

## Data honesty rules (production bhi follow karta hai)

- Providers sirf REAL upstream data return karte hain — fail hone pe throw
  karte hain, values invent nahi karte.
- Koi bhi source fresh window (angel 10s / finnhub 10s / yahoo 45s) se bahar
  ho to resolver stale flag ke saath next tier serve karta hai — UI ko purana
  time dikhna chahiye, fake LIVE nahi.
- Sim layer sirf market-hours me chalti hai aur sabse naye REAL price se
  anchored hoti hai — kabhi real price se door nahi bhagti.
