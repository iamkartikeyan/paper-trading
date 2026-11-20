# TradeSim Pro — System Design Document

> "Real data, fake money, real emotions."
> A virtual trading platform for Indian markets where **every market data point is real and live**; only the money is virtual.

**Product name:** TradeSim Pro
**Alternative names suggested:** PaperPulse · DalalSim · RupeeRun
**Version:** 1.0 · **Date:** 2026-11-20

---

## 1. Concept

Users sign up and receive **₹10,00,000 virtual cash** in a default "Main Portfolio". They place MARKET / LIMIT / SL / SL-M orders on real NSE/BSE (optional US) symbols. Orders execute against **live market prices** streamed from a real provider. Users build portfolios, track live P&L, set price alerts, and compete on a leaderboard — with zero real-money risk.

**The Prime Directive — NO FAKE DATA:**
- Every price, candle, volume figure and news headline originates from a real upstream market-data provider.
- Nothing is interpolated, simulated, randomized or fabricated — ever.
- If the provider is unreachable, the UI shows **"Live data paused — reconnecting"** and prices freeze at their last real value (with a STALE/DISCONNECTED badge). We degrade; we never invent.

---

## 2. Architecture Overview

```
                                ┌──────────────────────────────────────────────────┐
                                │                 REAL WORLD                       │
                                │  Yahoo Finance (default, keyless, real-time NSE) │
                                │  Finnhub.io · Kite Connect · Angel One · Polygon │
                                │  (provider abstraction — swap via env, zero      │
                                │   business-logic changes)                        │
                                └───────────────▲──────────────────────────────────┘
                                                │  HTTPS polling (multi-symbol batch,
                                                │  5s cadence in market hours)
┌───────────────────────────────────────────────┴───────────────────────────────────────┐
│                        TRADING-ENGINE SERVICE  (port 3003)                            │
│  mini-services/trading-engine — Node/Bun + socket.io                                   │
│                                                                                        │
│  ┌──────────────┐   ┌───────────────┐   ┌──────────────────┐   ┌───────────────────┐  │
│  │ INGEST       │──▶│ QUOTE CACHE   │──▶│ MATCHING WORKER  │──▶│ EXECUTION         │  │
│  │ SERVICE      │   │ (CacheStore:  │   │ (per tick: check │   │ (Prisma ACID txn: │  │
│  │ validate +   │   │  Redis in prod│   │ OPEN/STOP orders │   │  trades, holdings,│  │
│  │ provenance   │   │  in-proc in   │   │ vs live LTP via  │   │  cash, ledger)    │  │
│  │ stamping     │   │  sandbox)     │   │ PURE engine pkg) │   └───────────────────┘  │
│  └──────────────┘   └───────┬───────┘   └──────────────────┘   ┌───────────────────┐  │
│         │                  │                                  │ SNAPSHOT WORKER   │  │
│         │                  ▼                                  │ (5-min portfolio  │  │
│  ┌────────────────────────────────────┐                        │  valuations in    │  │
│  │ INTERNAL EVENT BUS                 │◀──────────────────────│  market hours)    │  │
│  │ (Redis pub/sub in prod,            │                        ├───────────────────┤  │
│  │  EventEmitter in sandbox)          │──────────────────────▶│ ALERTS WORKER     │  │
│  └───────────────┬────────────────────┘                        │ (price crossings) │  │
│                  │                                             ├───────────────────┤  │
│                  ▼                                             │ NIGHTLY BACKFILL  │  │
│  ┌────────────────────────────────────┐                        │ (1Y daily candles │  │
│  │ socket.io SERVER (path "/")        │                        │  for all tracked  │  │
│  │ rooms: symbol:{sym}, user:{uid}    │                        │  symbols)         │  │
│  │ events: BATCH_TICKS, ORDER_UPDATE, │                        └───────────────────┘  │
│  │  TRADE_EXECUTED, PORTFOLIO_UPDATE, │  + internal HTTP API (token-guarded):          │
│  │  ALERT_TRIGGERED, MARKET_STATUS …  │  /internal/execute /internal/quotes           │
│  └────────────────────────────────────┘  /internal/refresh-symbols /internal/status    │
└───────────────▲──────────────────────────────▲──────────────────────────▲──────────────┘
                │ socket.io (wss via gateway)  │ REST + internal HTTP      │ admin health
                │ io("/?XTransformPort=3003")  │                           │
┌───────────────┴──────────────────────────────┴──────────────────────────┴──────────────┐
│                     NEXT.JS 16 APP  (port 3000, user-facing "/")                       │
│                                                                                        │
│  SPA (hash-routed views): Dashboard · Watchlist · Stock Detail · Orders · Tradebook    │
│  · Portfolio · Leaderboard · Alerts · Admin · API Docs · Onboarding tour               │
│  State: Zustand (live quotes + auth) · TanStack Query (REST) · socket.io-client        │
│                                                                                        │
│  REST API /api/*: auth (JWT) · portfolio · orders (Idempotency-Key) · trades           │
│   · watchlists · market (quote/candles/search/indices/gainers-losers/news)             │
│   · leaderboard · alerts · admin · openapi.json                                        │
│  Market reads are served from the engine cache / DB; never a synchronous upstream      │
│  provider call inside a user request — except the documented candle cache-miss         │
│  (fetch → store → serve), which is explicitly allowed by spec.                         │
└──────────────────────────────┬─────────────────────────────────────────────────────────┘
                               │ Prisma (Decimal money, ACID)
                        ┌──────▼─────────────────────────────┐
                        │  PostgreSQL + TimescaleDB (prod)   │
                        │  SQLite + WAL (sandbox runtime)    │
                        │  ohlcv_data hypertable in prod     │
                        └────────────────────────────────────┘
```

**Two-process single-writer discipline:** order *fills* are written only by the engine service (the matching worker and `/internal/execute`). The web app inserts order rows (status `QUEUED`/`PENDING`) and then asks the engine to execute — eliminating cross-process write races on the hot path. SQLite WAL mode (prod: Postgres) keeps the two processes safe.

---

## 3. Tech Stack (as implemented)

| Layer | Sandbox runtime (this deployment) | Production target (docker-compose) |
|---|---|---|
| Frontend | Next.js 16 App Router + TypeScript, Tailwind 4, shadcn/ui, Framer Motion, Zustand, TanStack Query, socket.io-client, lightweight-charts v5 | identical |
| Realtime | socket.io service on :3003 behind gateway (`/?XTransformPort=3003`) | identical (+ horizontal scale via Redis adapter) |
| API | Next.js route handlers (REST, OpenAPI-documented) | identical |
| Engine | `packages/matching-engine` — pure, framework-free, DB-free, network-free; injected prices | identical |
| DB | Prisma + SQLite (WAL), `Decimal` money | Prisma + PostgreSQL, `DECIMAL(19,4)`, TimescaleDB hypertable |
| Cache | in-process `CacheStore` (TTL) | Redis (quotes, rate-limits, pub/sub) — same interface |
| Market data | `YahooProvider` (keyless, real-time NSE/BSE/US) | same default; `FinnhubProvider` / Kite / Angel / Polygon via env |
| Auth | JWT access (15m) + rotating refresh (7d), bcryptjs, email-verification tokens | + Google OAuth + SMTP transport |

**Provider selection:** `MARKET_DATA_PROVIDER=yahoo|finnhub|kite|angel|polygon` + the matching `*_API_KEY`. Business logic depends only on the `MarketDataProvider` interface (`getQuotes(symbols)`, `getCandles(symbol, interval, range)`, `search(q)`, `getNews()`), so providers swap with zero logic changes.

---

## 4. Data Flow

### 4.1 Live quotes (the hot path)
1. **Ingest service** (engine svc) maintains the *active symbol set* = NIFTY 50-class tracked universe ∪ all watchlist symbols ∪ all holding symbols ∪ alert symbols ∪ indices (`^NSEI ^BSESN ^NSEBANK`).
2. Every **5s in market hours** (60s off-hours) it fetches a **single batched multi-symbol quote request** from the provider (Yahoo cookie+crumb quote API / Finnhub batch) — validated, stamped with `source` + `providerTs` + `receivedAt`, written to the quote cache (key `quote:{symbol}`, TTL 5s…30s adaptive).
3. Each batch publishes `BATCH_TICKS` on the internal bus → fan-out to every connected client (subscribed symbols only), and feeds the matching worker + alerts worker.
4. **Staleness guard:** a quote older than 5s cannot execute a MARKET order (reject: `"price stale"`). Quote age > 15s → UI badge flips to STALE (amber). Provider failure → exponential backoff (5s→10s→20s→40s→60s cap), 3 consecutive failures → clients get `MARKET_STATUS { data: 'DISCONNECTED' }` and the *"Live data paused — reconnecting"* banner. **Prices never advance without a real tick.**

### 4.2 Order lifecycle data flow
```
User → POST /api/orders (Idempotency-Key header)
  → auth, zod validation, symbol + quote staleness check, funds/holdings pre-check
  → INSERT orders row (status QUEUED if market closed, else PENDING)
  → POST engine /internal/execute {orderId}
      engine (single writer):
        MARKET  → price = live LTP (validate staleness <5s) → fill now
        LIMIT/SL/SL-M → status OPEN (worker evaluates every tick)
        → Prisma $transaction: trades row(s) + holdings upsert (weighted avg)
          + cash update + double-entry ledger + order status
        → bus: ORDER_UPDATE (user room) + TRADE_EXECUTED + PORTFOLIO_UPDATE
  → API responds with the order (already filled for MARKET)
UI: toast + orders table live-updates via socket events; no polling needed.
```

### 4.3 Historical candles
- `GET /market/candles/:symbol?timeframe=1m|5m|15m|30m|1H|1D|1W|1M`
- Serve from `ohlcv_data` (unique `symbol+timeframe+timestamp`). On cache miss → fetch real history from provider → idempotent upsert → serve from DB (the one allowed synchronous provider call).
- Daily candles retain **1 year**. Intraday timeframes retain the maximum the upstream provider genuinely offers (Yahoo: 1m ≈ 7 days, 5m–1H ≈ 60 days). We never synthesize the missing history; the UI labels the true covered range.
- Nightly backfill (16:05 IST) refreshes candles for every tracked symbol; idempotent.

### 4.4 Portfolio snapshots
Every 5 minutes during market hours the snapshot worker values every portfolio from live quotes (holdings × LTP + cash) and writes `portfolio_snapshots`. These power the equity curve, leaderboard periods and ATH detection. An initial snapshot (₹10,00,000 = cash) is written at signup. Retention: 365 days (monthly cleanup job).

---

## 5. Order Matching — State Machine

```
                         ┌───────────────────────────────────────────────────┐
                         │ POST /orders  (Idempotency-Key enforced)          │
                         │ validations: qty ≥ 1 integer · symbol exists      │
                         │  · no short selling (SELL ≤ holdings)             │
                         │  · BUY: cash ≥ est. value + est. charges          │
                         │  · MARKET: quote staleness < 5s                   │
                         └───────────────────────┬───────────────────────────┘
                                                 │
                        ┌────────────────────────┴───────────────────────┐
                        ▼                                                ▼
                 validation failed                              market open? (IST 9:15–15:30)
                        │                                                │
                        ▼                                       no ───────┴─────── yes
                  [REJECTED] (terminal)                          │                  │
                                                            [QUEUED]         type == MARKET?
                                                        (executes on first     │                │
                                                         tick next session)   │                │
                                                                                 ▼                ▼
                                                                        LIMIT/SL/SL-M      MARKET → immediate
                                                                        → [OPEN]            fill at live LTP
                                                                              │                │
                                            each provider tick:               │        ┌───────┴────────┐
                                            evaluate order vs LTP             │        │ full fill      │
                                                                              │        ▼                ▼
                                                        ┌─────────────────────┤   [FILLED]   [PARTIALLY_FILLED]
                                                        │                     │        (cash-constrained chunk)
                                          condition met │                     │             │
                                          (see rules)   │                     │             │ next ticks keep
                                                        ▼                     │             │ filling remainder
                                              fill chunk                   │             ▼
                                              (LIMIT orders fill in         ├──────────▶ [FILLED]
                                               chunks; each chunk =         │
                                               separate trades row)         │ user cancel (OPEN/PARTIAL only)
                                                        │                   ▼
                                                        │             [CANCELLED] (terminal)
                                                        └────▶ 15:30 IST close: unfilled DAY
                                                                remainder → [EXPIRED] (terminal)
```

**Fill evaluation rules (per tick, pure function — `evaluateTick(order, ltp)`):**

| Order type | Activation | Fill condition | Fill price |
|---|---|---|---|
| MARKET | immediate | always (staleness <5s) | LTP |
| LIMIT BUY | immediate | LTP ≤ limitPrice | LTP |
| LIMIT SELL | immediate | LTP ≥ limitPrice | LTP |
| SL (stop-limit) BUY | LTP ≥ trigger → becomes LIMIT BUY | then LTP ≤ limitPrice | LTP |
| SL (stop-limit) SELL | LTP ≤ trigger → becomes LIMIT SELL | then LTP ≥ limitPrice | LTP |
| SL-M BUY | LTP ≥ trigger | always once activated | LTP |
| SL-M SELL | LTP ≤ trigger | always once activated | LTP |

- **Partial fills:** LIMIT-class orders fill in chunks — each tick that satisfies the condition fills `min(remaining, ceil(quantity × FILL_FRACTION))` with `FILL_FRACTION=0.5` default (env-tunable); MARKET/SL-M fill the maximum affordable/executable quantity at once. Every chunk = its own `trades` row. Orders transition `OPEN ⇄ PARTIALLY_FILLED → FILLED`.
- **Cash-constrained BUY fills:** if cash < full chunk value at execution, fill the affordable integral quantity (≥1) or reject; remainder stays open.
- **Average price:** BUY → weighted average `(oldQty·oldAvg + fillQty·fillPrice)/(oldQty+fillQty)`. SELL → avg unchanged, quantity decreases, realized P&L accrues `(fillPrice − avg) × qty − charges`.
- **Atomicity:** one fill = one Prisma ` $transaction` (order update + trade insert + holdings upsert + cash debit/credit + ledger lines). Never a partial DB write.
- **Charges (per fill, realistic India schedule):** brokerage `0.1%` min ₹5 (per user spec) · STT `0.1%` sell-side (delivery) · NSE transaction `0.00297%` both sides · SEBI `₹10/crore` · GST `18%` on (brokerage + txn + SEBI) · stamp duty `0.015%` buy-side. Shown as line items in the confirmation modal, stored, and debited from virtual cash.

**Double-entry ledger per fill (debits == credits, fully auditable):**
```
BUY  250 × 1377.90 = ₹344,475.00, charges ₹355.28
  CASH_DEBIT   344,475.00   (ref: trade#..)     ┐ cash leg
  HOLDING_BUY  344,475.00                        ├─ balanced pair
  CHARGE        355.28 ×N (one line per levy)   ┘ charge legs
SELL 100 × 1390.00 = ₹139,000.00, charges ₹146.44
  HOLDING_SELL 139,000.00  ·  CASH_CREDIT 138,853.56 (+CHARGE lines)
```

---

## 6. WebSocket Event Schema (socket.io, path `/`)

Client → Server:
```ts
'AUTH'            { token: string }                 // joins room user:{uid}
'SUBSCRIBE'       { symbols: string[] }             // joins symbol:{sym} rooms
'UNSUBSCRIBE'     { symbols: string[] }
```

Server → Client (all payloads carry provenance `{ source, providerTs, receivedAt }`):
```ts
'BATCH_TICKS'     { ticks: QuoteTick[], marketOpen: boolean }
  QuoteTick = { symbol, ltp, change, changePct, prevClose, open, dayHigh, dayLow,
                volume, ts, source }

'INDICES_TICK'    { indices: QuoteTick[] }          // ^NSEI ^BSESN ^NSEBANK

'ORDER_UPDATE'    { order: { id, symbol, side, type, status, quantity,
                filledQuantity, avgFillPrice, fills: Fill[] } }

'TRADE_EXECUTED'  { trade: { id, orderId, symbol, side, quantity, price,
                charges, executedAt } }

'PORTFOLIO_UPDATE'{ totals: { cash, invested, totalValue, dayPnl,
                totalPnl, realizedPnl, unrealizedPnl } }

'ALERT_TRIGGERED' { alert: { id, symbol, condition, price, triggeredAt,
                ltpAtTrigger } }

'MARKET_STATUS'   { marketOpen: boolean, phase: 'PRE_OPEN'|'OPEN'|'CLOSED',
                data: 'LIVE'|'STALE'|'DISCONNECTED', serverTime }

'NOTIFICATION'    { id, type: 'success'|'error'|'info', title, body, ts }

'AUTH_OK' | 'AUTH_ERROR' { message }
```

**Reconnection:** frontend uses socket.io built-in exponential backoff (1s→2s→4s…cap 30s, `reconnectionAttempts: Infinity`); on `connect` it re-emits `AUTH` + current subscriptions. Backend provider polling uses its own exponential backoff (5s→60s cap) with jitter. Both surfaces expose the LIVE / STALE / DISCONNECTED badge.

---

## 7. Database Schema (Prisma)

Exactly the specified tables (+3 infrastructure tables, marked ★):

| Table | Key fields | Notes |
|---|---|---|
| `users` | id, email, passwordHash, name, avatarUrl, isVerified, role, googleId★, verificationToken★, resetToken★/expires★, createdAt | ★ fields power email-verify / forgot-password / OAuth |
| `refresh_tokens`★ | id, userId, tokenHash, expiresAt, revokedAt | rotating refresh sessions |
| `portfolios` | id, userId, name, cashBalance **Decimal**, realizedPnl **Decimal** | default "Main Portfolio", ₹10,00,000 on signup |
| `holdings` | id, portfolioId, symbol, quantity Int, avgBuyPrice **Decimal** | unique(portfolioId, symbol) |
| `orders` | id, userId, portfolioId, symbol, side, type, quantity, filledQuantity, price, triggerPrice, status, idempotencyKey **unique**, createdAt, updatedAt | status enum per §5 |
| `trades` | id, orderId, portfolioId, symbol, side, quantity, price **Decimal**, charges **Decimal**, chargesBreakdown String(JSON)★, executedAt | one row per fill chunk |
| `ledger_entries` | id, portfolioId, type, amount **Decimal**, referenceType/referenceId★, createdAt | double-entry (CASH_DEBIT/CASH_CREDIT/HOLDING_BUY/HOLDING_SELL/CHARGE) |
| `watchlists` / `watchlist_items` | + position, symbol | CRUD + drag-reorder |
| `ohlcv_data` | symbol, timeframe, timestamp, open/high/low/close/volume **Decimal** | unique(symbol,timeframe,timestamp); TimescaleDB hypertable in prod |
| `portfolio_snapshots` | portfolioId, timestamp, totalValue/cash/invested **Decimal** | 5-min cadence in market hours; 365d retention |
| `price_alerts` | id, userId, symbol, condition(ABOVE/BELOW), price, isTriggered, triggeredAt, createdAt | |
| `news_cache` | id, headline, source, url, symbol?, publishedAt | real RSS/API headlines, 5-min TTL |
| `instruments`★ | symbol, name, exchange, type, sector?, industry?, currency | metadata cache (names/sectors — never prices) |

All money is Prisma `Decimal` (exact, decimal.js-backed; `DECIMAL(19,4)` native type on the Postgres schema). Full indexes on every FK + hot query path; cascades: user → portfolios → holdings/orders/ledger/snapshots; order → trades.

---

## 8. API Surface (REST, documented via /api/openapi.json + in-app API Docs view)

```
Auth      POST /api/auth/signup · login · refresh · logout · verify-email
          resend-verification · forgot-password · reset-password · GET me
          GET  /api/auth/google/start → /callback        (env-gated)
Portfolio GET  /api/portfolio · /holdings · /ledger · /snapshots
Orders    POST /api/orders (Idempotency-Key header) · GET /api/orders?status=&side=&type=&from=&to=
          GET /api/orders/:id · POST /api/orders/:id/cancel
Trades    GET  /api/trades
Watchlists CRUD /api/watchlists · /api/watchlists/:id · items + reorder
Market    GET  /api/market/quote/:symbol · candles/:symbol?timeframe= · search?q=
          GET  /api/market/indices · gainers-losers · news · status
Social    GET  /api/leaderboard?period=weekly|monthly|all
Alerts    CRUD /api/alerts
Admin     GET  /api/admin/users · health · POST /api/admin/backfill
Meta      GET  /api/openapi.json
```

---

## 9. Data Provenance Guard

- Every quote payload from the backend carries `{ source, ts, receivedAt }` — the UI badge on every market widget renders **LIVE** (green pulse, age <15s) / **STALE** (amber) / **DISCONNECTED** (red).
- Market-closed hours: charts and tables show the true last close; header states *"Market Closed — showing last close"*.
- The engine refuses MARKET execution on quotes older than 5s (`PRICE_STALE` rejection) — even under provider outage, an order never fills against invented data.

## 10. Testing Strategy

- `packages/matching-engine` is pure: prices/holdings/cash are injected; zero I/O, zero framework imports. **36 vitest unit cases** cover: charge math (every levy, minimums, rounding), limit/stop/SL-M activation & fill conditions both sides, chunked partial fills, cash-constrained fills, short-sell rejection, staleness rejection, weighted-average recalc, realized-P&L accrual, ledger balancing, expiry-at-close, queued-order recovery, idempotency, decimal precision.
- Integration: full BUY → hold → SELL flow through the engine + repository against a temp SQLite DB (vitest).
- E2E: Agent-Browser pass over the live app (signup → verify → order → chart → portfolio → admin).

## 11. Deployment

**Sandbox (this preview):** Next dev :3000 + engine service :3003 (auto-started by the dev harness) + SQLite (WAL) + in-proc cache bus. Graceful degradation: if the engine service is down, the app still serves auth/portfolio/orders-history from REST and clearly marks live data DISCONNECTED (REST polling fallback keeps quotes flowing from cache).

**Production (`docker-compose.yml`):** `web` (Next standalone) · `engine` (socket.io service) · `postgres` (TimescaleDB, DECIMAL(19,4), hypertable migration) · `redis` (quotes cache + pub/sub + rate-limits) · Caddy gateway. `.env.example` documents every key.

## 12. Honest Adaptations (documented, not hidden)

1. Sandbox runs SQLite (WAL) instead of Postgres — identical Prisma models; Postgres schema with DECIMAL(19,4) + TimescaleDB hypertable ships in `docker/postgres/` for the compose stack.
2. Sandbox cache bus is in-process; Redis implementation (same `CacheStore` interface) activates via `REDIS_URL` in production.
3. Default provider is Yahoo Finance (keyless, real-time NSE quotes, "Free Realtime Quote" source) so the sandbox streams genuinely live data with zero keys; Finnhub/Kite/Angel/Polygon adapters sit behind the same interface and activate by env.
4. Email sending is an `EmailTransport` interface — console/dev-link transport by default, SMTP in production. Google OAuth routes are fully implemented but inert until `GOOGLE_CLIENT_ID/SECRET` are set.
5. Single user-visible route `/` (sandbox constraint): the full multi-view experience runs as a hash-routed SPA (`#/stock/RELIANCE.NS`, `#/orders`, …) with animated view transitions.
