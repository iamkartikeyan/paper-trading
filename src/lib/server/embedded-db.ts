/**
 * embedded-db.ts — SELF-HOSTING DATABASE FALLBACK.
 *
 * WHY THIS EXISTS (the recurring 500 bug):
 * The platform's preview deployment (the public space-z.ai URL) builds the app
 * with `DATABASE_URL=file:…/db/custom.db` while prisma/schema.prisma declares
 * `provider = "postgresql"`. PrismaClient then refuses to boot:
 *   "the URL must start with the protocol `postgresql://`"
 * → every DB-touching route (auth/demo, auth/login, portfolio…) returns 500
 *   with an empty body, while quote/chart routes (engine REST fallback) keep
 *   working. Restarting the sandbox never fixed it because the preview runs
 *   OUTSIDE this sandbox and is rebuilt from the repo by the platform.
 *
 * THE FIX: if no reachable Postgres exists, the app boots its own Postgres
 * wire server in-process (PGlite, same engine the dev stack uses) on
 * 127.0.0.1:5439, points DATABASE_URL/DIRECT_URL at it, applies the schema
 * from the bundled SQL and seeds the demo/admin accounts. Works in every
 * environment: sandbox (real pglite-server already up → no-op), preview
 * (no postgres at all → self-hosts), Supabase (real URL → no-op).
 *
 * The embedded data dir lives under db/ (a sidecar the platform preserves
 * across preview rebuilds), so preview user data survives redeploys too.
 */
import net from 'node:net'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { SCHEMA_SQL } from '@/lib/generated/schema-sql'

const EMBEDDED_URL =
  'postgresql://postgres:postgres@127.0.0.1:5439/postgres?pgbouncer=true&connection_limit=20'

let bootPromise: Promise<void> | null = null

/** Idempotent: call at server boot (instrumentation) before any request. */
export function ensureEmbeddedDb(): Promise<void> {
  bootPromise ??= boot().catch(err => {
    bootPromise = null // allow a retry on the next boot/path
    throw err
  })
  return bootPromise
}

function isPgUrl(u: string | undefined | null): boolean {
  return !!u && (u.startsWith('postgresql://') || u.startsWith('postgres://'))
}

function portOpen(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const sock = net.connect({ host: '127.0.0.1', port })
    const done = (ok: boolean) => {
      sock.destroy()
      resolve(ok)
    }
    sock.setTimeout(1500)
    sock.once('connect', () => done(true))
    sock.once('timeout', () => done(false))
    sock.once('error', () => done(false))
  })
}

/**
 * Data dir: the embedded instance uses its OWN directory (db/pglite-embedded)
 * so it can never collide with the dev stack's wire-server dir (db/pglite-data).
 * cwd differs between dev (project root) and standalone (.next/standalone) —
 * walk up like instrumentation-node does.
 */
function resolveDataDir(): string {
  // Explicit override (e.g. packaged start.sh → /tmp/tradesim-pglite) when the
  // default db/ location isn't writable (FC /app layer → EPERM at PGlite init).
  if (process.env.EMBEDDED_DB_DATA_DIR) {
    return process.env.EMBEDDED_DB_DATA_DIR
  }
  const candidates = [
    join(process.cwd(), 'db', 'pglite-embedded'),
    join(process.cwd(), '..', 'db', 'pglite-embedded'),
    join(process.cwd(), '..', '..', 'db', 'pglite-embedded'),
  ]
  const withDb = candidates.find(c => existsSync(join(c, '..')))
  return withDb ?? candidates[0]
}

async function boot(): Promise<void> {
  // 1) Real Postgres reachable? (sandbox stack / Supabase / docker) → no-op
  if (isPgUrl(process.env.DATABASE_URL) && (await portOpen(5439))) return
  if (isPgUrl(process.env.DATABASE_URL) && !process.env.DATABASE_URL!.includes('127.0.0.1')) {
    // Remote postgres URL (e.g. Supabase) — trust it even if our probe can't
    // judge reachability (probe is localhost-only).
    return
  }

  console.warn(
    `[embedded-db] DATABASE_URL='${process.env.DATABASE_URL ?? '(unset)'}' has no reachable postgres → booting self-hosted PGlite on 127.0.0.1:5439`,
  )

  // turbopackIgnore/webpackIgnore: the packages MUST load from node_modules at
  // runtime, NOT from the server bundle. PGlite resolves its WASM via __dirname
  // of its dist/ — bundling breaks that ("PGlite failed to initialize properly"
  // in standalone builds). serverExternalPackages alone didn't cover these
  // dynamic imports, so the comments are load-bearing. Do not remove.
  const { PGlite } = await import(
    /* turbopackIgnore: true */ /* webpackIgnore: true */ '@electric-sql/pglite',
  )
  const { PGLiteSocketServer } = await import(
    /* turbopackIgnore: true */ /* webpackIgnore: true */ '@electric-sql/pglite-socket',
  )

  const dataDir = resolveDataDir()
  mkdirSync(dataDir, { recursive: true })

  let ownsServer = true
  let pglite = new PGlite(dataDir)
  try {
    const server = new PGLiteSocketServer({ db: pglite, port: 5439, host: '127.0.0.1', maxConnections: 32 })
    await server.start()
    console.log('[embedded-db] wire server up on 127.0.0.1:5439')
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('EADDRINUSE') || (await portOpen(5439))) {
      // Another process (or app instance) already owns 5439 — reuse it instead
      // of fighting over the data dir.
      ownsServer = false
      console.warn('[embedded-db] port 5439 busy — reusing the existing server')
    } else {
      // Data dir from an unclean shutdown is unusable — quarantine it (kept
      // for forensics) and retry once with a fresh directory.
      const quarantined = `${dataDir}.quarantine-${Date.now()}`
      try {
        renameSync(dataDir, quarantined)
        mkdirSync(dataDir, { recursive: true })
        pglite = new PGlite(dataDir)
        const retry = new PGLiteSocketServer({ db: pglite, port: 5439, host: '127.0.0.1', maxConnections: 32 })
        await retry.start()
        console.warn(`[embedded-db] init failed (${msg}) — quarantined old dir, fresh DB at ${dataDir}`)
      } catch (retryErr) {
        throw new Error(
          `embedded-db boot failed after quarantine: ${retryErr instanceof Error ? retryErr.message : retryErr}`,
        )
      }
    }
  }

  // 2) Point Prisma at the (new or pre-existing) embedded server.
  process.env.DATABASE_URL = EMBEDDED_URL
  process.env.DIRECT_URL = EMBEDDED_URL

  // 3) Schema — bundled SQL, no prisma CLI needed at runtime.
  const reg = await pglite.query<{ t: string | null }>(`select to_regclass('public."User"') as t`)
  if (!reg.rows[0]?.t) {
    await pglite.exec(SCHEMA_SQL)
    console.log('[embedded-db] schema applied (', SCHEMA_SQL.length, 'bytes )')
  }

  // 4) Seed demo/admin accounts (mirrors prisma/seed.ts).
  const count = await pglite.query<{ c: number }>(`select count(*)::int as c from "User"`)
  if ((count.rows[0]?.c ?? 0) === 0) {
    await seedDemoUsers()
  }

  if (ownsServer) console.log('[embedded-db] ready — auth + DB routes live')
}

/** Same accounts & starting capital as prisma/seed.ts (₹10,00,000 each). */
async function seedDemoUsers(): Promise<void> {
  console.log('[embedded-db] seeding demo + admin users…')
  const { PrismaClient } = await import('@prisma/client')
  const bcrypt = (await import('bcryptjs')).default
  const db = new PrismaClient()
  try {
    const accounts = [
      {
        email: 'demo@tradesim.pro',
        name: 'Demo Trader',
        password: 'Demo@12345',
        role: 'USER' as const,
        watchlistSymbols: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS', 'ICICIBANK.NS', 'SBIN.NS', 'ITC.NS', 'TATAMOTORS.NS'],
      },
      {
        email: 'admin@tradesim.pro',
        name: 'Platform Admin',
        password: 'Admin@12345',
        role: 'ADMIN' as const,
        watchlistSymbols: ['^NSEI', 'RELIANCE.NS', 'TCS.NS'],
      },
    ]
    const INITIAL_CASH = '1000000'
    for (const a of accounts) {
      const existing = await db.user.findUnique({ where: { email: a.email } })
      if (existing) continue
      const user = await db.user.create({
        data: {
          email: a.email,
          name: a.name,
          passwordHash: await bcrypt.hash(a.password, 10),
          isVerified: true,
          role: a.role,
          portfolios: { create: { name: 'Main Portfolio', cashBalance: INITIAL_CASH, realizedPnl: '0' } },
        },
        include: { portfolios: true },
      })
      const portfolio = user.portfolios[0]
      await db.ledgerEntry.create({
        data: {
          portfolioId: portfolio.id,
          type: 'CASH_CREDIT',
          amount: INITIAL_CASH,
          referenceType: 'SIGNUP',
          description: 'Initial virtual capital allocation (seed)',
        },
      })
      await db.portfolioSnapshot.create({
        data: { portfolioId: portfolio.id, timestamp: new Date(), totalValue: INITIAL_CASH, cash: INITIAL_CASH, invested: '0' },
      })
      const wl = await db.watchlist.create({ data: { userId: user.id, name: 'My Watchlist' } })
      await db.watchlistItem.createMany({
        data: a.watchlistSymbols.map((symbol, i) => ({ watchlistId: wl.id, symbol, position: i })),
      })
      console.log(`[embedded-db] seeded ${a.role === 'ADMIN' ? 'admin' : 'demo'} user: ${a.email}`)
    }
  } finally {
    await db.$disconnect()
  }
}
