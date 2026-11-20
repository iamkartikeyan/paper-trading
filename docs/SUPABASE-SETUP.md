# TradeSim Pro — Supabase Database Setup (A → Z)

Everything in the backend now runs on **Supabase (PostgreSQL)**: users, sessions,
portfolios, holdings, orders, trades, ledger, watchlists, alerts, candles
(OHLCV), snapshots, news cache, instruments — **and the engine's live
last-known-price table** (`MarketPrice`), which means real prices survive
redeploys on ephemeral hosts.

Verified working end-to-end: schema push → full data migration (14 tables,
29,073 candles) → engine boot → order fill → ledger/cash/holdings writes →
MarketPrice flush every 10s.

---

## 1. Create the Supabase project

1. **supabase.com** → New project (free tier is enough) → pick a region close
   to your users (e.g. Mumbai `ap-south-1` or Singapore).
2. Save the database password somewhere safe.
3. Go to **Project Settings → Database → Connection string**:
   - **Pooled** (port `6543`, pgbouncer) → this is `DATABASE_URL`
   - **Direct** (port `5432`) → this is `DIRECT_URL`

They look like:

```
DATABASE_URL=postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=10
DIRECT_URL=postgresql://postgres.<ref>:<pw>@db.<ref>.supabase.co:5432/postgres
```

> `?pgbouncer=true` on the pooled URL is mandatory — it tells Prisma to use the
> simple query protocol (no prepared statements) that pgbouncer requires.
> The engine (Render service) uses the **DIRECT** URL because it runs
> interactive transactions (order fills).

---

## 2. Apply the schema

Two options — pick one:

**Option A (recommended): SQL editor.**
Open Supabase → **SQL Editor** → paste the whole of [`supabase/schema.sql`](../supabase/schema.sql)
→ Run. Creates all 15 tables + indexes + FKs in one shot.

**Option B: Prisma push** (from your machine, with the URLs in `.env`):

```bash
bunx prisma db push          # uses DIRECT_URL
```

---

## 3. Import the existing data (one-time)

The old SQLite database (`db/custom.db`) holds your users, portfolios, orders,
watchlists and 29k candles. Copy everything A→Z:

```bash
# with DATABASE_URL/DIRECT_URL set to Supabase in .env:
bun run db:import-sqlite
```

The script wipes the target tables then re-inserts in FK-safe order and prints
a per-table verification report (`✓ table: source → target` for all 14 tables).
Re-runnable any time.

---

## 4. Point every service at Supabase

| Where | DATABASE_URL | DIRECT_URL |
|---|---|---|
| **Local dev** (`.env`) | pooled URL (6543 + `pgbouncer=true`) | direct URL (5432) |
| **Render engine** | direct URL (5432) | same as DATABASE_URL |
| **Render web** | pooled URL (6543 + `pgbouncer=true`) | direct URL (5432) |

Set them in the Render dashboard (`render.yaml` already declares `DATABASE_URL`
+ `DIRECT_URL` as `sync: false` for both services).

> Sandbox note: if a stale `DATABASE_URL=file:…` is present in your shell
> environment it overrides `.env` — prefix start commands explicitly, e.g.
> `DATABASE_URL=... DIRECT_URL=... bun run dev`. On Render/docker this doesn't exist.

---

## 5. What the engine stores in Supabase

- **All trading data** through Prisma (`execution-repository`): orders, trades,
  ledger, holdings, snapshots — inside ACID transactions.
- **`MarketPrice`** (new table): the resolver's newest **real** price per symbol
  (angel/finnhub/yahoo — never sim), flushed every 10s in 50-row chunks. At
  boot the engine hydrates from this table, newest-wins against the disk file:

```
[resolver] loaded 206 last-known real prices from disk
[resolver] loaded 206 newer prices from MarketPrice table (206 rows total)
```

That is why a fresh Render deploy still shows real last prices instead of a
blank UI. Health is visible at `/internal/status` → `resolver.db`
(`{enabled, rows, lastFlushAt, lastError}`). Disable with `ENGINE_DB_PERSIST=0`.

- **Historical candles** (`OhlcvData`, the biggest table): the nightly backfill
  upserts through the direct connection. `supabase/schema.sql` includes an
  optional `pg_cron` snippet that prunes candles older than 3 years.

---

## 6. Verify the deployment

```bash
bunx prisma db push                     # schema in sync (0 changes)
bun scripts/migrate-sqlite-to-supabase.ts   # verification report, all ✓
bun scripts/test-trade-flow.ts          # login → funds → order → DB rows ✓
bash scripts/verify-resolver.sh         # quotes/indices/persistence ✓
```

In Supabase → **Table Editor** you can watch `MarketPrice` timestamps refresh
every 10s while the engine runs, and `Order`/`Trade`/`LedgerEntry` rows appear
as trades execute.

---

## 7. Notes & safety

- **RLS is intentionally OFF** — the app talks to Postgres only from the server
  (Prisma with your connection strings); browsers never touch the DB. If you
  later expose tables to Supabase client SDKs, enable RLS first (the SQL file
  includes the exact statements, commented).
- **Secrets**: the DB password lives in Supabase URLs — keep them in `.env` /
  Render dashboard env vars only (never in the repo). `.env` is gitignored.
- **Backups**: Supabase free tier includes 7-day point-in-time recovery.
- **Old SQLite files** stay in `db/` only as the migration source; the schema
  no longer supports `file:` URLs.
