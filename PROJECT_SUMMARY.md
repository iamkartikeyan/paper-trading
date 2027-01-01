# TradeSim Pro (Rehearo) — Complete Technical Summary & Architecture Reference

> **Last updated:** December 18, 2026  
> **GitHub Repo:** `iamkartikeyan/paper-trading`  
> **Production URL (Vercel):** `https://paper-trading-six.vercel.app`  
> **Database:** Supabase PostgreSQL (`czzrjjikibgqlcpkaapm`, region `eu-west-1`)

---

## 1. High-Level System Architecture

TradeSim Pro ek full-stack paper trading platform hai jo real Indian (NSE/BSE indices & equities) aur US stock prices ke saath virtual capital (`₹10,00,000` starting balance) par realistic order execution, portfolio tracking, historical charting, aur market analytics run karta hai.

System **3 main layers** aur **dual deployment mode** (Local full-stack with live WebSocket + Vercel Serverless standalone) mein kaam karta hai:

```
┌────────────────────────────────────────────────────────────────────────────┐
│  1. FRONTEND (Next.js 16 App Router + Hash SPA Views + Socket.IO Client)  │
│     • Zustand stores (auth-store, live-store) + TanStack React Query       │
│     • TradingView Lightweight Charts v5 + Recharts                         │
│     • Global QuickOrderDialog (Buy/Sell from Topbar, Markets, Watchlists)  │
└───────────────────────────────┬──────────────────────┬─────────────────────┘
                                │ REST (/api/*)         │ WebSocket (:3003)
                                ▼                      ▼
┌───────────────────────────────────────────┐  ┌─────────────────────────────┐
│  2. NEXT.JS SERVERLESS / API ROUTES       │  │  3. TRADING ENGINE SERVICE   │
│     • 45 API endpoints (src/app/api/**)   │  │     (mini-services/engine)   │
│     • Prisma Client ORM (@prisma/client)  │  │     • Angel One WebSocketV2  │
│     • Direct Yahoo fallback (Vercel)      │◄─┤     • Yahoo v7/v8 polling    │
│     • Serverless executeOrderWithQuote    │  │     • Matching worker        │
│       fallback when engine is offline     │  │     • Alerts & Snapshots     │
└───────────────────────────────┬───────────┘  └──────────────┬──────────────┘
                                │                             │
                                └──────────────┬──────────────┘
                                               ▼
                 ┌──────────────────────────────────────────────┐
                 │  SUPABASE POSTGRESQL (aws-0-eu-west-1)       │
                 │  • Pooled :6543 (?pgbouncer=true)            │
                 │  • Session/Direct :5432 (Prisma + Engine)    │
                 │  • 15 Tables (Decimal(19,4) accounting)      │
                 └──────────────────────────────────────────────┘
```

---

## 2. Languages, Runtimes & Complete Tech Stack

### Core Languages & Runtimes
| Layer | Technology | Details |
| :--- | :--- | :--- |
| **Language** | **TypeScript `^5`** | Full-stack strict typing across frontend, Next.js API routes, matching engine, aur background workers |
| **Framework** | **Next.js `^16.1.1` (Turbopack)** | `next dev -p 3000` (dev) & serverless App Router APIs (`next.config.ts`) |
| **UI Library** | **React `^19.0.0`** & **`react-dom ^19.0.0`** | Hash-routed SPA (`src/lib/hash-router.ts`) inside Next.js |
| **Package Manager / Runtime** | **Bun** (v1.3+/v1.4+) & **Node.js** | Local dev, engine daemon, scripts, aur Vercel install (`bun install`) |
| **Database ORM** | **Prisma `^6.11.1`** (`@prisma/client` `6.19.2` generated) | PostgreSQL datasource (`DATABASE_URL` + `DIRECT_URL`) |
| **Decimal Math** | **`decimal.js ^10.6.0`** | Precision `28`, `ROUND_HALF_UP` — zero JavaScript floating-point drift on money/P&L |

### Frontend & UI Libraries (`package.json`)
- **Styling & Design System:**
  - `tailwindcss ^4`, `@tailwindcss/postcss ^4`, `tw-animate-css ^1.3.5`, `tailwindcss-animate ^1.0.7`
  - `class-variance-authority ^0.7.1`, `clsx ^2.1.1`, `tailwind-merge ^3.3.1`
  - `next-themes ^0.4.6` (Light / Dark / System toggle)
  - Google Fonts via `next/font/google`: `DM_Sans` (`--font-sans-base`), `JetBrains_Mono` (`--font-mono-num`), `Sora` (`--font-display`)
- **UI Primitives & Components:**
  - `@radix-ui/*` (Dialog, Select, Tabs, Popover, Tooltip, Sheet, Dropdown Menu, Accordion, Alert Dialog, Switch, Slider, etc.)
  - `lucide-react ^0.525.0` (icons)
  - `cmdk ^1.1.1` (`⌘K` Command Palette)
  - `sonner ^2.0.6` (toast notifications)
  - `framer-motion ^12.23.2` (animations)
  - `canvas-confetti ^1.9.4` (ATH / fill celebrations)
  - `@dnd-kit/core ^6.3.1` & `@dnd-kit/sortable ^10.0.0` (watchlist drag-and-drop)
  - `react-hook-form ^7.60.0` + `@hookform/resolvers ^5.1.1` + `zod ^4.0.2`
- **State, Data Fetching & Real-time:**
  - `@tanstack/react-query ^5.82.0` (client caching, polling fallback, query invalidation)
  - `zustand ^5.0.6` (`useAuthStore` + `useLiveStore`)
  - `socket.io ^4.8.4` & `socket.io-client ^4.8.4`
- **Charts:**
  - `lightweight-charts ^5.3.0` (Candlestick, Area Line, SMA 20/50 overlays, Volume histogram)
  - `recharts ^2.15.4` (analytics & visualizations)

### Backend, Auth, Caching & Testing
- **Auth & Security:** `jsonwebtoken ^9.0.3`, `bcryptjs ^3.0.3`, `next-auth ^4.24.11`
- **Caching / PubSub:** `ioredis ^6.0.0` (with in-memory `MemoryCacheStore` fallback in `src/lib/shared/cache.ts`)
- **Market Feeds:**
  - `smartapi-javascript ^1.0.27` (Angel One SmartAPI WebSocketV2)
  - Custom keyless Yahoo Finance HTTP v7/v8/v10 provider (`src/lib/shared/providers/market-data.ts`)
  - Optional Finnhub WebSocket/REST (`mini-services/trading-engine/src/finnhub.ts`)
- **Local Test DB & Unit Testing:**
  - `@electric-sql/pglite ^0.5.17` & `@electric-sql/pglite-socket ^0.2.20` (for offline Postgres wire emulation via `scripts/pglite-server.ts`)
  - `vitest ^5.1.1` (matching engine unit tests in `packages/matching-engine/__tests__/`)
- **Linting:** `eslint ^9` + `eslint-config-next ^16.1.1`

---

## 3. Environment Variables & API Keys Inventory

> **Security Note:** Security best practices ke hisaab se raw passwords, tokens, aur private secrets is file mein store nahi kiye gaye hain; unke exact variable names aur configuration location neeche di gayi hai (actual values `.env` aur Vercel Encrypted Environment Variables mein stored hain).

### Configured Active Keys (`.env` & Vercel Production/Preview)
| Variable Name | Service / Role | Where Used | Status |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | **Supabase Transaction Pooler** (`aws-0-eu-west-1.pooler.supabase.com:6543`, `?pgbouncer=true&connection_limit=15`) | `src/lib/db.ts`, `prisma/schema.prisma`, Vercel Serverless | Active (Vercel + Local) |
| `DIRECT_URL` | **Supabase Session Pooler** (`aws-0-eu-west-1.pooler.supabase.com:5432`) | `prisma db push`, interactive transactions (`execution-repository.ts`) | Active (Vercel + Local) |
| `JWT_SECRET` | **HS256 Auth Signing Secret** | `src/lib/shared/auth-core.ts` (access token sign/verify) | Active (Vercel + Local) |
| `INTERNAL_API_TOKEN` | **Next.js ↔ Trading Engine Guard** (`X-Internal-Token` header) | `src/lib/server/internal-client.ts`, `mini-services/trading-engine/index.ts` | Active (Vercel + Local) |
| `ANGEL_API_KEY` | **Angel One SmartAPI App Key** | `mini-services/trading-engine/src/angel.ts` | Active (Local Engine) |
| `ANGEL_CLIENT_CODE` | **Angel One Client ID** | `mini-services/trading-engine/src/angel.ts` | Active (Local Engine) |
| `ANGEL_PIN` | **Angel One MPIN** | `mini-services/trading-engine/src/angel.ts` | Active (Local Engine) |
| `ANGEL_TOTP_SECRET` | **Angel One Base32 TOTP Seed** (RFC 6238 6-digit TOTP generated in-code) | `mini-services/trading-engine/src/angel.ts` (`generateTotp`) | Active (Local Engine) |
| `SUPABASE_URL` | `https://czzrjjikibgqlcpkaapm.supabase.co` | Vercel + `.env` (REST HTTP 200 verified) | Active (Vercel + Local) |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase public client key (`sb_publishable_...`) | Vercel + `.env` | Active (Vercel + Local) |
| `SUPABASE_SECRET_KEY` | Supabase admin API key (`sb_secret_...`) | Vercel + `.env` | Active (Vercel + Local) |
| `SUPABASE_JWKS_URL` | `https://czzrjjikibgqlcpkaapm.supabase.co/auth/v1/.well-known/jwks.json` | Vercel + `.env` (JWKS HTTP 200 verified) | Active (Vercel + Local) |

### Optional Environment Variables (Code-Supported)
- `FINNHUB_API_KEY` — Enables US market WebSocket trade stream & Finnhub publisher news images
- `ENGINE_INTERNAL_URL` — Cross-host trading engine HTTP URL (e.g. Render engine deployment; defaults to `http://127.0.0.1:3103`)
- `ENGINE_PORT` (`3003`), `ENGINE_INTERNAL_PORT` (`3103`), `ENGINE_COMBINED_PORT`, `ENGINE_FILL_FRACTION` (`0.5`)
- `REDIS_URL` — Switches `getCache()` from `MemoryCacheStore` to `RedisCacheStore`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXT_PUBLIC_APP_URL` — Google OAuth login (`/api/auth/google/*`)
- `SMTP_URL` — Real email delivery via optional `nodemailer` (otherwise console/log transport in dev)

---

## 4. Database Schema (Supabase PostgreSQL / Prisma — 15 Models)

Defined in [`prisma/schema.prisma`](file:///Users/kartikeyansahani/Downloads/paper%20trading/prisma/schema.prisma). Sabhi money/price columns `Decimal @db.Decimal(19, 4)` type use karte hain.

### Enums
- `OrderSide`: `BUY`, `SELL`
- `OrderType`: `MARKET`, `LIMIT`, `SL`, `SL_M`
- `OrderStatus`: `PENDING`, `QUEUED`, `OPEN`, `PARTIALLY_FILLED`, `FILLED`, `CANCELLED`, `REJECTED`, `EXPIRED`
- `LedgerType`: `CASH_DEBIT`, `CASH_CREDIT`, `HOLDING_BUY`, `HOLDING_SELL`, `CHARGE`
- `AlertCondition`: `ABOVE`, `BELOW`
- `UserRole`: `USER`, `ADMIN`

### Tables
1. **`User`** — `id`, `email` (unique), `passwordHash` (`bcryptjs`), `name`, `avatarUrl`, `isVerified`, `role`, `googleId`, `verificationToken`, `resetToken`, `resetTokenExpires`
2. **`RefreshToken`** — `tokenHash` (unique), `expiresAt`, `revokedAt`, linked to `User` (30-day refresh rotation)
3. **`Portfolio`** — `userId`, `name`, `cashBalance` (`Decimal(19,4)`), `realizedPnl` (`Decimal(19,4)`)
4. **`Holding`** — `@@unique([portfolioId, symbol])`, `quantity`, `avgBuyPrice`
5. **`Order`** — `symbol`, `side`, `type`, `quantity`, `filledQuantity`, `price`, `triggerPrice`, `status`, `isActivated` (SL trigger state), `idempotencyKey` (unique), `rejectReason`, `avgFillPrice`, `totalCharges`
6. **`Trade`** — Per-fill execution record (`orderId`, `symbol`, `side`, `quantity`, `price`, `charges`, `chargesBreakdown` JSON, `realizedPnl`, `executedAt`)
7. **`LedgerEntry`** — Immutable double-entry audit log (`CASH_DEBIT`, `CASH_CREDIT`, `HOLDING_BUY`, `HOLDING_SELL`, `CHARGE`, `referenceType`, `referenceId`, `description`)
8. **`Watchlist` & `WatchlistItem`** — Multiple user watchlists with drag-sort `position` (`@@unique([watchlistId, symbol])`)
9. **`OhlcvData`** — Historical candles cached across `1m`, `5m`, `15m`, `30m`, `1H`, `1D`, `1W`, `1M` (`@@unique([symbol, timeframe, timestamp])`)
10. **`PortfolioSnapshot`** — Time-series snapshots (`totalValue`, `cash`, `invested`) for the 30D equity curve
11. **`PriceAlert`** — User alerts (`ABOVE` / `BELOW` target price, `isTriggered`, `triggeredAt`, `ltpAtTrigger`)
12. **`NewsCache`** — Cached headlines (`headline`, `source`, `url` unique, `symbol`, `category`, `sentiment`, `summary`, `provider`: `finnhub | gnews`)
13. **`Instrument`** — Symbol metadata cache (`symbol`, `name`, `exchange`, `type`, `sector`, `industry`, `currency`)
14. **`MarketPrice`** — Persistent last-known real quote snapshots (`symbol`, `quote` Json, `updatedAt`) so prices survive restarts

---

## 5. Backend Logic & Engine Internals

### A. Pure Matching Engine (`packages/matching-engine/src/engine.ts`)
Framework-free, DB-free pure deterministic financial engine backed by `Decimal.js` (`precision: 28`):
- **Pre-trade Validation (`validateOrderDraft`):**
  - Verifies non-zero quantity, positive Limit/Trigger prices, quote staleness (`maxQuoteAgeMs`), BUY affordability (order value + charges vs `cash`), aur SELL short-sell guard (available holding minus `reservedSellQty` from active open/queued sell orders).
- **Order Execution (`processOrderTick`):**
  - **`MARKET`**: Immediate fill against live LTP.
  - **`LIMIT`**: `BUY` fills when `LTP <= limitPrice` (at best/limit price); `SELL` fills when `LTP >= limitPrice`.
  - **`SL` (Stop-Loss Limit) & `SL_M` (Stop-Loss Market)**: Dormant until `LTP` crosses `triggerPrice` (`isActivated = true`), then behaves as Limit (`SL`) or Market (`SL_M`).
  - **`AMO` / Off-Hours**: Orders placed when market is closed enter `QUEUED` status and execute via `session-lifecycle.ts` recovery on the first live session tick.
- **Realistic Indian Brokerage & Statutory Charges (`computeCharges`):**
  - Brokerage (`0.1%` / `0.03%`, min `₹5` in preview)
  - STT (`0.1%` on equity delivery)
  - NSE Exchange Transaction Charge (`0.00297%`)
  - SEBI Turnover Fee (`₹10/Cr`)
  - GST (`18%` on Brokerage + Exchange Txn + SEBI)
  - Stamp Duty (`0.015%` on BUY)

### B. ACID Execution Repository (`src/lib/server/execution-repository.ts`)
- **`executeOrderWithQuote(orderId, quote)`** runs a single Prisma `$transaction`:
  1. Updates `Order` (`status`, `filledQuantity`, `avgFillPrice`, `totalCharges`, `isActivated`).
  2. Creates `Trade` row with full `chargesBreakdown` JSON and calculated `realizedPnl` on sells.
  3. Upserts `Holding` (weighted average buy price on BUY; quantity decrement + realized P&L credit on SELL).
  4. Debits/credits `Portfolio.cashBalance` and updates `Portfolio.realizedPnl`.
  5. Writes double-entry `LedgerEntry` rows (`CASH_DEBIT`/`CASH_CREDIT`, `HOLDING_BUY`/`HOLDING_SELL`, `CHARGE`).

### C. Trading Engine Daemon (`mini-services/trading-engine/`)
Runs two servers: **Socket.IO (`:3003`)** for browser live streaming and **Token-Guarded Internal HTTP API (`127.0.0.1:3103`)** for Next.js:
- **`angel.ts`**: Authenticates with Angel One SmartAPI using API Key + Client Code + MPIN + RFC-6238 inline TOTP, loads NSE Scrip Master (`angel-tokens.json`, ~10,182 symbols), and maintains a live **WebSocketV2** stream (`176` NSE tokens) with a watchdog reconnect + `unhandledRejection` crash guard.
- **`ingest.ts` & `resolver.ts`**: Merges Angel One ticks, Yahoo Finance v7/v8 batches, and Finnhub trades; tracks provenance (`source`, `ts`, `receivedAt`, `stale`), hydrates/flushes `MarketPrice` table + disk snapshot every 10s, and broadcasts ticks + Gainers/Losers over Socket.IO.
- **`matching-worker.ts`**: Evaluates `OPEN` / `PARTIALLY_FILLED` orders on every incoming real tick and pushes `order:update` + `portfolio:update` to user rooms.
- **`alerts-worker.ts`**: Evaluates untriggered `PriceAlert` rules against live ticks and emits `alert:triggered`.
- **`snapshot-worker.ts`**: Records `PortfolioSnapshot` rows periodically for the equity curve.
- **`session-lifecycle.ts`**: Transitions `QUEUED` AMO orders on market open and expires unfilled `DAY` orders on close.
- **`backfill.ts`**: Automatically backfills `OhlcvData` historical candles nightly.

### D. Dual-Mode Vercel Serverless Resilience (`src/lib/server/market-data.ts`)
Kyunki Vercel par standalone long-lived trading-engine daemon (`:3103`) run nahi hota, Next.js API routes mein graceful serverless fallback hai:
- **`getLiveQuotesDirect(symbols)`**: Jab `engineGetQuotes` `EngineUnavailableError` throw karta hai, tab Next.js API seedha Yahoo Finance se live quotes fetch karta hai (10-second cache ke saath) aur `/api/market/explore`, `/api/market/indices`, `/api/market/quotes`, `/api/market/quote/[symbol]`, aur `/api/market/gainers-losers` ko **live real data** deta hai.
- **Standalone Order Execution (`src/app/api/orders/route.ts`)**: Agar engine HTTP API reachable na ho, to `POST /api/orders` live Yahoo quote fetch karke seedha `executeOrderWithQuote` (MARKET) ya `openPendingOrder` (LIMIT/SL) Prisma transaction ke through Supabase par execute karta hai.
- **Yahoo Corporate Fundamentals (`YahooFinanceProvider.getCompanySummary`)**: Real company profile description, P/E, P/B, EPS, Book Value, ROE, ROA, Debt/Equity, quarterly/annual income statements, shareholding breakdown, aur analyst consensus + mean price target laata hai (30-min cache).

---

## 6. Complete Next.js API Route Inventory (45 Routes)

### Authentication (`/api/auth/*`)
- `POST /api/auth/demo` — Provision/reuse `demo@tradesim.pro` (`₹10,00,000` cash, 12-item starter watchlist, JWT + RefreshToken)
- `POST /api/auth/signup` — Account registration + initial virtual capital allocation
- `POST /api/auth/login` — Email/password verification (`bcryptjs`) + JWT issuance
- `POST /api/auth/refresh` — Refresh token rotation
- `POST /api/auth/logout` — Revoke session token
- `GET /api/auth/me` — Current authenticated user profile
- `GET /api/auth/google/start` & `GET /api/auth/google/callback` — Google OAuth flow
- `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`

### Market Data & Research (`/api/market/*`)
- `GET /api/market/indices` — `NIFTY 50`, `SENSEX`, `BANK NIFTY` live quotes (Engine → Yahoo Direct → Seed)
- `GET /api/market/explore` — Unified live Markets overview (NSE stocks, gainers/losers, breadth, market-cap weighted sectors, sector heatmap, 6 primary index 1D sparklines, 52W high/low, ETFs, US stocks)
- `GET /api/market/stock/[symbol]` — Complete stock/index/ETF detail (live quote, 52W from 1D candles, 1D–5Y returns, real Yahoo fundamentals & quarterly/annual financials, analyst consensus, shareholding, candle-computed SMA/RSI/MACD technicals, live peers/constituents, stock news)
- `GET /api/market/candles/[symbol]` — Range-aware OHLCV series (`?range=1d|1w|5d|1m|3m|6m|ytd|1y|5y|max` including 50-year monthly history, stored in `OhlcvData`)
- `GET /api/market/quotes?symbols=...` & `GET /api/market/quote/[symbol]` — Live quotes
- `GET /api/market/gainers-losers` — Real non-stale Top Gainers & Losers
- `GET /api/market/search?q=...` — Yahoo search + `Instrument` table sync
- `GET /api/market/screener` — Screener filters across tracked equities
- `GET /api/market/options/[symbol]` — Option chain data for indices & stocks
- `GET /api/market/news` — Finnhub + Google News RSS enriched & deduplicated headlines
- `GET /api/market/status` & `GET /api/market/content` — Market hours status + IPO / Mutual Fund / Calendar / Learn data

### Trading, Portfolio, Watchlists & Alerts
- `GET / POST /api/orders`, `GET /api/orders/[id]`, `POST /api/orders/[id]/cancel`
- `GET /api/trades` — Executed fills with JSON charge breakdowns & realized P&L
- `GET /api/portfolio` — Valuation, cash, invested, day/total P&L
- `GET /api/portfolio/holdings` — Open equity holdings marked to live prices
- `POST /api/portfolio/funds` — Virtual Add/Withdraw cash (`max ₹50L/txn`) with ledger entry
- `GET /api/portfolio/ledger` & `GET /api/portfolio/snapshots` — Audit trail & 30D equity curve
- `GET / POST /api/watchlists`, `PATCH / DELETE /api/watchlists/[id]`, `POST /api/watchlists/[id]/items`, `PATCH /api/watchlists/[id]/items` (reorder), `DELETE /api/watchlists/[id]/items/[symbol]`
- `GET / POST /api/alerts`, `DELETE /api/alerts/[id]`
- `GET /api/leaderboard` — Top traders ranking
- `GET /api/admin/health`, `GET /api/admin/users`, `POST /api/admin/backfill`
- `GET /api/deploy-info`, `GET /api/openapi`

---

## 7. Frontend Features, Views & Design System

### Design & Branding
- **Brand:** Rehearo (`public/brand/logo-mark.png`, `logo-light.png`, `logo-dark.png`, `src/app/icon.png`)
- **Theme Colors (`src/app/globals.css`):**
  - Brand Green: **`#00D09C`** (`--primary` / `--brand`)
  - Profit Text Green: **`#00B386`** (`--up`)
  - Loss Red: **`#dc2626`** (light) / **`#f87171`** (dark)
  - Light Surface: `#f5f7fa` bg / `#ffffff` card; Dark Surface: `#0c0d11` bg / `#13161d` card
- **Logos:** 180+ NSE/US corporate PNG icons in `public/logos/` + clean branded monogram fallback in `CompanyLogo` (`src/components/app/company-logo.tsx`) + IPO & AMC mutual fund logos.

### Global Quick-Trade Architecture (Zerodha Kite & Groww Pattern)
- **`src/components/app/quick-order-dialog.tsx`** + **`src/lib/quick-order.ts`** (`openQuickOrder(symbol?, side?)`) + **`src/components/app/quick-trade-buttons.tsx`** (`B` / `S` pills):
  - **Topbar (`shell.tsx`):** Persistent **`+ Buy / Sell`** button on every page.
  - **Watchlists (`watchlist-view.tsx`):** Inline **`B` / `S`** buttons on every row + drag reorder.
  - **Markets (`markets-view.tsx`):** Interactive **Nifty 50 / Sensex / Bank Nifty / Next 50 / Nifty IT / Nifty Auto** tiles with 1D sparklines, `IndexAreaChart` (`1D/1W/1M/3M/1Y`), `MarketBreadthBar`, sector-grouped mcap-weighted heatmap, plus **`B` / `S`** quick-trade buttons on Top Gainers, Top Losers, and Screener rows.
  - **Positions (`positions-view.tsx`):** Live MTM P&L + **`B` / `S`** (Add/Exit) buttons + `+ New order`.
  - **Orders (`orders-view.tsx`):** Live order book + Smart Orders (`GTT`, `Iceberg`, `Bracket`, `Cover` orchestrations via `src/lib/order-orchestrator.ts`) + `+ New order`.
  - **`⌘K` Search (`command-palette.tsx`):** Direct **`B` / `S`** buttons right inside search results.

### Complete Views Inventory (`src/components/app/views/` — 30 Screens)
- **Core:** `landing-view.tsx`, `login-view.tsx`, `dashboard-view.tsx`, `markets-view.tsx`, `stock-view.tsx`, `watchlist-view.tsx`
- **Trading & Execution:** `orders-view.tsx`, `tradebook-view.tsx`, `positions-view.tsx`, `basket-view.tsx`, `option-chain-view.tsx`, `strategies-view.tsx`, `alerts-view.tsx`
- **Portfolio & Money:** `portfolio-view.tsx`, `funds-view.tsx`, `analytics-view.tsx`
- **Discovery & Investing:** `screener-view.tsx`, `ipo-view.tsx`, `mutual-funds-view.tsx`, `calendar-view.tsx`, `news-view.tsx`
- **Community, Learning & Account:** `leaderboard-view.tsx`, `learn-view.tsx`, `notifications-view.tsx`, `settings-view.tsx`, `help-view.tsx`, `api-docs-view.tsx`, `admin-view.tsx`, `marketing-view.tsx`, `stub-views.tsx`

---

## 8. Key NPM Scripts & Operational Setup

| Command | Purpose |
| :--- | :--- |
| `source scripts/stack-env.sh && bun run dev` | Starts Next.js on `http://localhost:3000` (auto-spawns Trading Engine `:3003`/`:3103` via `src/lib/instrumentation-node.ts`) |
| `bun run db:push` | Syncs `prisma/schema.prisma` to active PostgreSQL (`DIRECT_URL`) |
| `bun run db:generate` | Regenerates `@prisma/client` |
| `bun run lint` | Runs `eslint .` across the repo |
| `npx vitest run` | Runs unit tests in `packages/matching-engine/__tests__/` |
| `vercel --prod --yes` | Deploys Next.js bundle to `https://paper-trading-six.vercel.app` (excludes `db/`, `node_modules/`, `.env` via `.vercelignore`) |
