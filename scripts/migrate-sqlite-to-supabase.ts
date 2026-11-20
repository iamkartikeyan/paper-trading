/**
 * TradeSim Pro — one-shot SQLite → Supabase (Postgres) data migration.
 *
 * Copies EVERY table A→Z from the local SQLite database (db/custom.db) into
 * the target Postgres database (Supabase or any Postgres), in FK-safe order,
 * idempotent (wipe-then-insert), with full per-table count verification.
 *
 * Usage:
 *   # target comes from .env (DIRECT_URL/DATABASE_URL) or pass explicitly:
 *   bun scripts/migrate-sqlite-to-supabase.ts [--sqlite file:./db/custom.db] [--pg postgresql://…]
 *
 * SQLite storage conversion handled here:
 *   - DateTime  = unix epoch ms (number)  → new Date(ms)
 *   - Boolean   = 0/1                     → true/false
 *   - Decimal   = number                  → passed through to DECIMAL(19,4)
 */
import { PrismaClient } from '@prisma/client'
import Database from 'bun:sqlite'

// ---- resolve args -----------------------------------------------------------

function argOf(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const SQLITE_PATH = (argOf('--sqlite') ?? './db/custom.db').replace(/^file:/, '')
const PG_URL = argOf('--pg') ?? process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? ''

if (!PG_URL || PG_URL.startsWith('file:')) {
  console.error(
    `[migrate] target must be a Postgres URL. Pass --pg postgresql://… or set DATABASE_URL to Supabase.\n` +
      `  Supabase pooled:  postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=10\n` +
      `  Supabase direct:  postgresql://postgres.<ref>:<pw>@db.<ref>.supabase.co:5432/postgres`
  )
  process.exit(1)
}

const dst = new PrismaClient({ datasourceUrl: PG_URL, log: ['error'] })

// ---- table metadata (SQLite storage → Prisma input) -------------------------

interface TableSpec {
  table: string // SQLite/Postgres table name
  dates: string[] // epoch-ms number → Date
  bools: string[] // 0/1 → boolean
  decimals: string[] // informational — numbers pass through to DECIMAL(19,4)
}

const TABLES: TableSpec[] = [
  { table: 'User', dates: ['createdAt', 'updatedAt', 'resetTokenExpires'], bools: ['isVerified'], decimals: [] },
  { table: 'RefreshToken', dates: ['expiresAt', 'revokedAt', 'createdAt'], bools: [], decimals: [] },
  { table: 'Portfolio', dates: ['createdAt', 'updatedAt'], bools: [], decimals: ['cashBalance', 'realizedPnl'] },
  { table: 'Holding', dates: ['updatedAt'], bools: [], decimals: ['avgBuyPrice'] },
  {
    table: 'Order',
    dates: ['createdAt', 'updatedAt'],
    bools: ['isActivated'],
    decimals: ['price', 'triggerPrice', 'avgFillPrice', 'totalCharges'],
  },
  { table: 'Trade', dates: ['executedAt'], bools: [], decimals: ['price', 'charges', 'realizedPnl'] },
  { table: 'LedgerEntry', dates: ['createdAt'], bools: [], decimals: ['amount'] },
  { table: 'Watchlist', dates: ['createdAt'], bools: [], decimals: [] },
  { table: 'WatchlistItem', dates: [], bools: [], decimals: [] },
  { table: 'OhlcvData', dates: ['timestamp'], bools: [], decimals: ['open', 'high', 'low', 'close', 'volume'] },
  { table: 'PortfolioSnapshot', dates: ['timestamp'], bools: [], decimals: ['totalValue', 'cash', 'invested'] },
  { table: 'PriceAlert', dates: ['triggeredAt', 'createdAt'], bools: ['isTriggered'], decimals: ['price', 'ltpAtTrigger'] },
  { table: 'NewsCache', dates: ['publishedAt', 'fetchedAt'], bools: [], decimals: [] },
  { table: 'Instrument', dates: ['updatedAt'], bools: [], decimals: [] },
]

const CHUNK = 500

function convert(spec: TableSpec, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) {
    if (spec.dates.includes(k)) {
      out[k] = v == null ? null : new Date(Number(v))
    } else if (spec.bools.includes(k)) {
      out[k] = v == null ? null : Number(v) !== 0
    } else {
      out[k] = v
    }
  }
  return out
}

async function copyRows(dst: PrismaClient, model: keyof PrismaClient & string, rows: Record<string, unknown>[]): Promise<number> {
  const client = dst[model] as unknown as { createMany: (a: { data: unknown[] }) => Promise<unknown> }
  let n = 0
  for (let i = 0; i < rows.length; i += CHUNK) {
    const batch = rows.slice(i, i + CHUNK)
    await client.createMany({ data: batch })
    n += batch.length
  }
  return n
}

async function main(): Promise<void> {
  console.log(`[migrate] source (SQLite): ${SQLITE_PATH}`)
  console.log(`[migrate] target (Postgres): ${PG_URL.replace(/:[^:@/]+@/, ':***@')}`)

  const sqlite = new Database(SQLITE_PATH, { readonly: true })

  // ---- 1. read everything from SQLite, converted --------------------------
  const data = new Map<string, Record<string, unknown>[]>()
  const sourceCounts: Record<string, number> = {}
  for (const spec of TABLES) {
    const rows = sqlite.query(`SELECT * FROM "${spec.table}"`).all() as Record<string, unknown>[]
    data.set(spec.table, rows.map(r => convert(spec, r)))
    sourceCounts[spec.table] = rows.length
  }
  sqlite.close()
  console.log('[migrate] source counts:', JSON.stringify(sourceCounts))

  // ---- 2. wipe target (reverse FK order) ----------------------------------
  console.log('[migrate] wiping target tables…')
  await dst.trade.deleteMany()
  await dst.order.deleteMany()
  await dst.ledgerEntry.deleteMany()
  await dst.holding.deleteMany()
  await dst.portfolioSnapshot.deleteMany()
  await dst.portfolio.deleteMany()
  await dst.refreshToken.deleteMany()
  await dst.watchlistItem.deleteMany()
  await dst.watchlist.deleteMany()
  await dst.priceAlert.deleteMany()
  await dst.newsCache.deleteMany()
  await dst.instrument.deleteMany()
  await dst.ohlcvData.deleteMany()
  await dst.marketPrice.deleteMany()
  await dst.user.deleteMany()

  // ---- 3. insert in FK order ----------------------------------------------
  console.log('[migrate] copying…')
  for (const spec of TABLES) {
    const rows = data.get(spec.table) ?? []
    const model = (spec.table === 'User' ? 'user'
      : spec.table === 'Order' ? 'order'
      : spec.table.charAt(0).toLowerCase() + spec.table.slice(1)) as keyof PrismaClient & string
    await copyRows(dst, model, rows)
    console.log(`  ✓ ${spec.table.padEnd(18)} ${rows.length}`)
  }

  // ---- 4. verification ------------------------------------------------------
  const targetCounts: Record<string, number> = {}
  let ok = true
  for (const spec of TABLES) {
    const model = (spec.table === 'User' ? 'user'
      : spec.table === 'Order' ? 'order'
      : spec.table.charAt(0).toLowerCase() + spec.table.slice(1)) as keyof PrismaClient & string
    const client = dst[model] as unknown as { count: () => Promise<number> }
    const tc = await client.count()
    targetCounts[spec.table] = tc
    const match = (sourceCounts[spec.table] ?? 0) === tc
    if (!match) ok = false
    console.log(`  ${match ? '✓' : '✗'} ${spec.table.padEnd(18)} ${String(sourceCounts[spec.table]).padStart(7)} → ${String(tc).padStart(7)}`)
  }
  const mp = await dst.marketPrice.count()
  console.log(`  · MarketPrice      (engine fills this live — current rows: ${mp})`)
  console.log(ok ? '\n[migrate] MIGRATION COMPLETE — all tables verified ✓' : '\n[migrate] COUNT MISMATCH — investigate above')
  await dst.$disconnect()
  process.exit(ok ? 0 : 2)
}

main().catch(err => {
  console.error('[migrate] FAILED:', err instanceof Error ? err.message : err)
  process.exit(1)
})
