# TradeSim Pro

> **Real data · Fake money · Real emotions.**
> A production-grade paper trading platform for Indian markets (NSE/BSE, optional US). Every price, candle, volume figure and headline is **real and live** — only the money is virtual (₹10,00,000 on signup). Zero mock data, ever.

```
╔══════════════════════════════════════════════════════════════════════╗
║  Dashboard ▸ Watchlists ▸ Live Charts ▸ Orders ▸ Portfolio            ║
║  ▸ Tradebook ▸ Leaderboard ▸ Alerts ▸ Admin ▸ ⌘K command palette     ║
╚══════════════════════════════════════════════════════════════════════╝
```

---

## Quick start (sandbox)

The deployed preview runs with zero configuration:

- **Next.js app** — port 3000 (UI + REST API)
- **Trading engine service** — port 3003 (socket.io, live ingest, matching worker)
- **SQLite (WAL)** + Prisma, in-process cache bus, keyless **Yahoo Finance** real-time provider

Demo accounts (pre-verified, virtual ₹10,00,000 each):

| Account | Email | Password |
|---|---|---|
| Demo trader | `demo@tradesim.pro` | `Demo@12345` |
| Admin | `admin@tradesim.pro` | `Admin@12345` |

```bash
bun install
bun run db:push          # apply the Prisma schema (SQLite)
bun prisma/seed.ts       # users + watchlists ONLY (never market data)
bun run dev              # web on :3000
cd mini-services/trading-engine && bun run dev   # engine on :3003
bunx vitest run          # 50 tests: 49 matching-engine unit + 1 integration
```

## Production (docker-compose)

```bash
cp .env.example .env                 # set JWT_SECRET + INTERNAL_API_TOKEN
docker compose up -d --build
docker compose exec web npx prisma migrate deploy --schema prisma/schema.prisma
docker compose exec postgres psql -U tradesim tradesim -f /schema/hypertable.sql
```

Stack: `web` (Next.js standalone) · `engine` (Bun + socket.io) · `postgres` (TimescaleDB, `DECIMAL(19,4)` money, OHLCV hypertable with compression + retention) · `redis` (quote cache, rate limits, pub/sub) · `caddy` (reverse proxy + websocket).

---

## Architecture

```
                    ┌────────────────────────────────────────────────┐
                    │                  REAL WORLD                    │
                    │ NSE: Angel One WS (tier-1, env-gated)          │
                    │ US:  Finnhub WS trades + REST (tier-1, keyed)  │
                    │ both: Yahoo poll (tier-2 backup, keyless)      │
                    └──────────────▲───────────────────────────────┘
                                 │ per-provider slots
                                 │
                    ┌────────────┴────────────┐
                    │  RESOLVER (per symbol)  │
                    │  angel → finnhub → yahoo│
                    │  → sim → disk → cache   │
                    │  freshest FRESH window  │
                    │  wins; stale is labelled│
                    └────────────┬────────────┘
                                 │ batched polling (5s market / 60s closed)
┌────────────────────────────────┴───────────────────────────────────────────┐
│                    TRADING-ENGINE SERVICE  (:3003)                         │
│  ingest → quote cache (Redis/in-proc, provenance-stamped)                  │
│    → socket.io fan-out (symbol/user rooms)                                 │
│    → MATCHING WORKER (pure engine pkg, ACID fills)                         │
│    → ALERTS WORKER · SNAPSHOT WORKER (5-min) · NIGHTLY BACKFILL            │
│  internal HTTP API (token-guarded): /execute /quotes /refresh-symbols      │
│                                      /status /backfill /emit               │
└──────▲──────────────────────────────▲──────────────────────────────────────┘
       │ socket.io (wss)              │ REST + internal HTTP
┌──────┴──────────────────────────────┴──────────────────────────────────────┐
│                     NEXT.JS 16 APP  (:3000, route "/")                     │
│  SPA views: Dashboard Watchlists Stock Orders Tradebook Portfolio          │
│             Leaderboard Alerts Admin API-Docs (hash routing, animated)    │
│  State: Zustand (live/auth) · TanStack Query (REST) · socket.io-client     │
│  API /api/*: auth (JWT+refresh) · portfolio · orders (Idempotency-Key)     │
│    · trades · watchlists · market · leaderboard · alerts · admin · openapi │
└──────────────────────────────┬─────────────────────────────────────────────┘
                     Prisma (Decimal money, ACID)
               ┌──────────────▼───────────────┐
               │ PostgreSQL + TimescaleDB     │   (SQLite + WAL in sandbox)
               │ ohlcv_data hypertable        │
               └──────────────────────────────┘
```

Full design document: **[docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md)** — data flow, order state machine, WebSocket event schema, charges model, testing strategy.

## Live data — provider resolver

Per symbol, every provider writes its own slot; the resolver picks the freshest
source by priority — failover and failback need no state machine:

| Priority | Source | Market | Freshness window | Activation |
| --- | --- | --- | --- | --- |
| 1 | **Angel One WebSocketV2** | NSE | 10s | `ANGEL_API_KEY` + `ANGEL_CLIENT_CODE` + `ANGEL_PIN` + `ANGEL_TOTP_SECRET` |
| 2 | **Finnhub** (WS trades + REST poller) | US | 10s | `FINNHUB_API_KEY` |
| 3 | **Yahoo Finance** (poll) | both | 45s | keyless, default |
| 4 | anchored sim | — | — | only while market open, anchored to newest real price |
| 5 | disk `last-known.json` | — | — | served `stale:true` |
| 6 | localStorage | — | — | client-side, never-empty UI |

Stale data is always labelled with its last-update time — the backend never
pretends an old price is live. Health of every layer: `resolver` block in the
engine status payload. Cloud deployment: **[docs/CLOUD_DEPLOY.md](docs/CLOUD_DEPLOY.md)** +
`render.yaml` blueprint (engine runs `ENGINE_COMBINED_PORT=1` — one public port
serves socket.io `/engine-ws`, token-guarded `/internal/*` and `/healthz`).

## The no-fake-data guarantee

- Every quote carries `{ source, ts, receivedAt }` provenance; every widget shows a **LIVE / STALE / DISCONNECTED** badge.
- MARKET orders refuse to execute against quotes older than 5 seconds (`PRICE_STALE`).
- On provider outage the UI freezes at last real values with a *"Live data paused — reconnecting"* banner — nothing is interpolated or simulated.
- After market close (NSE 9:15–15:30 IST, US 9:30–16:00 ET), the UI states *"Market Closed — showing last close"*; orders queue for the next session open.
- Candles come from the provider and are stored in `ohlcv_data`; the UI labels the true covered range (daily = 1 year; intraday = the maximum the provider genuinely serves).

## Trading engine

`packages/matching-engine` — pure, framework-free, DB-free, network-free (prices injected). 49 unit tests + 1 DB integration test:

- **Order types:** MARKET · LIMIT · SL (stop-limit) · SL-M (stop-market)
- **Lifecycle:** `PENDING → QUEUED → OPEN → PARTIALLY_FILLED → FILLED / CANCELLED / REJECTED / EXPIRED`
- LIMIT BUY fills when LTP ≤ limit; LIMIT SELL when LTP ≥ limit; stops activate on trigger cross; SL-M fills at market
- Chunked partial fills for LIMIT-class orders (`ENGINE_FILL_FRACTION`, default 50% per touch; each chunk = its own `trades` row)
- No short selling; buys validated against cash **including charges**; sells reserved across all open orders
- **Charges (per fill):** brokerage 0.1% (min ₹5) · STT 0.1% sell-side · NSE txn 0.00297% · SEBI ₹10/cr · GST 18% · stamp 0.015% buy-side
- Every fill = one Prisma `$transaction`: trades row + holdings (weighted-average) + cash + **double-entry ledger** (debits ≡ credits)
- Day orders expire at market close; queued orders recover on next session open; idempotency keys dedupe double-clicks

## API

Interactive docs in-app (**API Docs** view, Swagger UI) · raw spec: `GET /api/openapi`. Highlights:

```
POST /api/orders          (Idempotency-Key header required)
GET  /api/orders?status=&side=&type=&page=
POST /api/orders/:id/cancel
GET  /api/portfolio · /holdings · /ledger · /snapshots
GET  /api/market/quote/:symbol · /candles/:symbol?timeframe=
GET  /api/market/search?q= · /indices · /gainers-losers · /news · /status
GET  /api/leaderboard?period=weekly|monthly|all
CRUD /api/watchlists/* · /api/alerts
GET  /api/admin/health · /users   POST /api/admin/backfill   (admin role)
```

## Project structure

```
├── src/
│   ├── app/                     # Next.js: page.tsx (SPA), api/* (REST)
│   ├── components/app/          # shell, views, chart, order panel, atoms…
│   ├── lib/
│   │   ├── shared/              # providers, market hours, cache, auth, events
│   │   ├── server/              # execution repository, internal client, helpers
│   │   └── …                    # api client, socket, hash router, formatting
│   └── stores/                  # Zustand (auth, live)
├── packages/matching-engine/    # PURE engine + tests (no I/O, no framework)
├── mini-services/trading-engine/# socket.io + ingest + workers (:3003)
├── prisma/                      # schema (SQLite) + seed (users only)
├── docker/                      # Postgres schema, TimescaleDB SQL, Dockerfiles
├── docker-compose.yml           # production stack
└── docs/SYSTEM_DESIGN.md        # full design document
```

## Honest implementation notes

1. **Sandbox runs SQLite** (WAL) with the same Prisma models; the Postgres schema with `DECIMAL(19,4)` + hypertables ships in `docker/`.
2. **Cache bus** is in-process in the sandbox; Redis activates via `REDIS_URL` (same `CacheStore` interface).
3. **Default provider is Yahoo Finance** (keyless, real-time NSE quotes) so the live demo needs no keys. Finnhub/Kite/Angel/Polygon adapters sit behind the same interface and activate by env.
4. **Email** uses a console transport by default (signup returns the verification link in dev); SMTP in production. Google OAuth is fully coded but inert until credentials are set.
5. **Intraday candle depth** is limited to what the provider genuinely serves (Yahoo: 1m ≈ 7 days, 5m–1H ≈ 60 days). We label it honestly instead of fabricating history.
6. The sandbox exposes a single Next.js route (`/`), so the multi-view app runs as a hash-routed SPA (`#/stock/RELIANCE.NS`, `#/orders`, …) with animated transitions.
