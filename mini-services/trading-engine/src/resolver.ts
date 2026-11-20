/**
 * Multi-provider per-symbol resolver — the failover/failback core.
 *
 * Every provider writes its own data into its own slot; for each symbol the
 * resolver simply picks the highest-priority FRESH source. No state machine:
 * failover happens automatically when a source goes quiet, failback happens
 * automatically the moment it returns (its entries become fresh again).
 *
 * Layers, highest priority first:
 *   1. angel   — SmartAPI WebSocketV2 real-time LTP ticks (env-gated; NSE tier-1)
 *   2. finnhub — Finnhub WebSocket trades + REST (env-gated; US tier-1)
 *   3. yahoo   — Yahoo Finance polling (keyless; unofficial, may be delayed /
 *                rate-limited — backup for BOTH markets)
 *   4. sim     — anchored micro-walk around the newest REAL price. Keeps the
 *                site moving when all live providers are down, but never
 *                wanders away from the real price (±0.06% band, mean-reverting)
 *   5. disk    — last-known REAL price persisted to data/last-known.json.
 *                Survives engine restarts; served with stale:true
 *   6. localStorage — handled client-side in the web app (last browser cache)
 *
 * Honesty rule: whenever no real source is fresh, resolved ticks carry
 * stale:true and the engine's quality becomes STALE — the UI shows the
 * last-update time instead of pretending the price is live.
 */
import fs from 'fs'
import path from 'path'
import type { ProviderQuote } from '@shared/providers/market-data'

export type SourceName = 'angel' | 'finnhub' | 'yahoo' | 'sim' | 'disk'

export interface SourceEntry {
  quote: ProviderQuote
  /** server receive time of this entry (ms) */
  recvTs: number
}

export interface ResolvedQuote {
  quote: ProviderQuote
  source: SourceName
  /** true when no live provider (angel/yahoo) is fresh for this symbol */
  stale: boolean
}

/** freshness window per source — older than this and the next tier wins */
export const FRESH_MS: Record<SourceName, number> = {
  angel: 10_000,
  finnhub: 10_000,
  yahoo: 45_000,
  sim: 8_000,
  disk: Number.POSITIVE_INFINITY,
}

const REAL_SOURCES: SourceName[] = ['angel', 'finnhub', 'yahoo']
/** priority order for the "fresh" scan. angel is NSE-only, finnhub US-only,
 *  yahoo covers both — so one global order serves every market. */
const PRIORITY: SourceName[] = ['angel', 'finnhub', 'yahoo']

const sources = new Map<string, Partial<Record<SourceName, SourceEntry>>>()

export const providerHealth = {
  angel: {
    enabled: false,
    status: 'off' as 'off' | 'connecting' | 'live' | 'error',
    lastTickAt: 0,
    lastError: null as string | null,
    tokens: 0,
    nextReauthAt: 0,
  },
  finnhub: {
    enabled: false,
    status: 'off' as 'off' | 'connecting' | 'live' | 'error',
    lastTickAt: 0,
    lastError: null as string | null,
    symbols: 0,
    wsConnected: false,
    lastRestPollAt: 0,
    restCalls: 0,
  },
  yahoo: { status: 'init' as 'init' | 'ok' | 'failing', lastPollAt: 0, lastQuoteCount: 0, lastError: null as string | null },
  disk: { path: '' as string, loaded: 0, lastPersistAt: 0, writes: 0 },
  db: { enabled: false, loaded: 0, lastFlushAt: 0, writes: 0, rows: 0, lastError: null as string | null },
  /** last time ANY real provider (angel/finnhub/yahoo) delivered data */
  lastRealTickAt: 0,
}

export function recordQuote(name: SourceName, quote: ProviderQuote, recvTs = Date.now()): void {
  if (!quote?.symbol || !Number.isFinite(quote.ltp) || quote.ltp <= 0) return
  let slot = sources.get(quote.symbol)
  if (!slot) {
    slot = {}
    sources.set(quote.symbol, slot)
  }
  slot[name] = { quote, recvTs }
  if (name === 'angel' || name === 'finnhub' || name === 'yahoo') providerHealth.lastRealTickAt = recvTs
}

function entryFor(symbol: string, name: SourceName): SourceEntry | null {
  return sources.get(symbol)?.[name] ?? null
}

/** newest entry across the real sources (angel, finnhub, yahoo, disk) */
function newestReal(symbol: string): { entry: SourceEntry; source: SourceName } | null {
  let best: { entry: SourceEntry; source: SourceName } | null = null
  for (const src of [...REAL_SOURCES, 'disk'] as SourceName[]) {
    const e = entryFor(symbol, src)
    if (e && (!best || e.recvTs > best.entry.recvTs)) best = { entry: e, source: src }
  }
  return best
}

/** true when at least one live provider is inside its freshness window */
function anyFreshReal(symbol?: string): boolean {
  const now = Date.now()
  if (symbol) {
    for (const src of PRIORITY) {
      const e = entryFor(symbol, src)
      if (e && now - e.recvTs < FRESH_MS[src]) return true
    }
    return false
  }
  return now - providerHealth.lastRealTickAt < FRESH_MS.yahoo
}

/**
 * THE RESOLVER — per symbol: first fresh source in priority order wins;
 * fresh anchored sim beats a frozen stale real price (movement + honesty);
 * a stale real price beats an old sim tick.
 */
export function resolveSymbol(symbol: string): ResolvedQuote | null {
  const now = Date.now()
  for (const src of PRIORITY) {
    const e = entryFor(symbol, src)
    if (e && now - e.recvTs < FRESH_MS[src]) return { quote: e.quote, source: src, stale: false }
  }
  const sim = entryFor(symbol, 'sim')
  if (sim && now - sim.recvTs < FRESH_MS.sim) return { quote: sim.quote, source: 'sim', stale: !anyFreshReal(symbol) }
  const real = newestReal(symbol)
  if (real) return { quote: real.entry.quote, source: real.source, stale: true }
  if (sim) return { quote: sim.quote, source: 'sim', stale: true }
  return null
}

// ---------------------------------------------------------------------------
// Anchored sim — movement around the newest REAL price, never away from it
// ---------------------------------------------------------------------------

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** smooth deterministic wander in ±span — continuous in time, per-symbol phase */
function wander(symbol: string, now: number, span = 0.0006): number {
  const phase = (hashStr(symbol) % 628) / 100
  const t = now / 1000
  const w = Math.sin(t / 37 + phase) * 0.5 + Math.sin(t / 11 + phase * 2.7) * 0.3 + Math.sin(t / 3.3 + phase * 5.1) * 0.2
  return w * span
}

const round2 = (v: number) => Math.round(v * 100) / 100

/**
 * Build a sim quote for `symbol`:
 *  - around the newest REAL price when one exists (anchor micro-walk)
 *  - from the shared deterministic sim engine otherwise (never-empty guarantee)
 */
export async function anchoredSimQuote(symbol: string, now = Date.now()): Promise<ProviderQuote | null> {
  const real = newestReal(symbol)
  if (real) {
    const base = real.entry.quote
    const ltp = round2(base.ltp * (1 + wander(symbol, now)))
    const prevClose = base.prevClose || base.ltp
    return {
      ...base,
      ltp,
      change: round2(ltp - prevClose),
      changePct: prevClose ? round2(((ltp - prevClose) / prevClose) * 100) : 0,
      dayHigh: Math.max(base.dayHigh || ltp, ltp),
      dayLow: Math.min(base.dayLow || ltp, ltp),
      volume: (base.volume || 0) + Math.floor((Math.sin(now / 23_000 + hashStr(symbol) % 100) * 0.5 + 0.5) * 350),
      ts: now,
      currency: base.currency ?? 'INR',
      exchange: base.exchange ?? 'NSE',
    }
  }
  // no real anchor yet — shared sim engine covers the whole tracked universe
  const { simQuotes } = await import('@shared/sim')
  return simQuotes([symbol], now)[0] ?? null
}

/** does the resolver have ANY data (real or sim) for this symbol? */
export function hasAnySource(symbol: string): boolean {
  const slot = sources.get(symbol)
  return !!slot && Object.keys(slot).length > 0
}

// ---------------------------------------------------------------------------
// Persistence — layer 3 (disk) + layer 3.5 (Postgres/Supabase MarketPrice)
// ---------------------------------------------------------------------------

const DATA_DIR = path.join(process.cwd(), 'data')
const DISK_FILE = path.join(DATA_DIR, 'last-known.json')

/**
 * newest REAL price per symbol (angel/finnhub/yahoo — never sim) — the exact
 * payload both the disk file and the MarketPrice table persist.
 */
function collectRealQuotes(): Record<string, ProviderQuote> {
  const out: Record<string, ProviderQuote> = {}
  for (const [symbol, slot] of sources) {
    let best: SourceEntry | null = null
    for (const src of REAL_SOURCES) {
      const e = slot[src]
      if (e && (!best || e.recvTs > best.recvTs)) best = e
    }
    if (best) {
      out[symbol] = {
        symbol,
        ltp: best.quote.ltp,
        change: best.quote.change,
        changePct: best.quote.changePct,
        prevClose: best.quote.prevClose,
        open: best.quote.open,
        dayHigh: best.quote.dayHigh,
        dayLow: best.quote.dayLow,
        volume: best.quote.volume,
        ts: best.quote.ts,
        currency: best.quote.currency,
        exchange: best.quote.exchange,
        ...(best.quote.name != null ? { name: best.quote.name } : {}),
      }
    }
  }
  return out
}

function coerceQuote(q: unknown, symbol: string, fallbackTs: number): ProviderQuote | null {
  const row = q as Partial<ProviderQuote> | null
  const ltp = Number(row?.ltp)
  if (!row || !Number.isFinite(ltp) || ltp <= 0) return null
  return {
    symbol: String(row.symbol ?? symbol),
    ltp,
    change: Number(row.change ?? 0),
    changePct: Number(row.changePct ?? 0),
    prevClose: Number(row.prevClose ?? ltp),
    open: Number(row.open ?? ltp),
    dayHigh: Number(row.dayHigh ?? ltp),
    dayLow: Number(row.dayLow ?? ltp),
    volume: Number(row.volume ?? 0),
    ts: Number(row.ts) || fallbackTs,
    currency: String(row.currency ?? 'INR'),
    exchange: String(row.exchange ?? 'NSE'),
    ...(row.name != null ? { name: String(row.name) } : {}),
  }
}

export function loadLastKnown(): number {
  try {
    providerHealth.disk.path = DISK_FILE
    if (fs.existsSync(DISK_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DISK_FILE, 'utf8')) as Record<string, unknown>
      const now = Date.now()
      let count = 0
      for (const [symbol, q] of Object.entries(raw)) {
        const quote = coerceQuote(q, symbol, now)
        if (!quote) continue
        recordQuote('disk', quote, now) // recvTs = now so it outranks nothing stale
        count++
      }
      providerHealth.disk.loaded = count
      console.log(`[resolver] loaded ${count} last-known real prices from disk`)
    }
  } catch (err) {
    console.warn('[resolver] last-known load failed:', err instanceof Error ? err.message : err)
  }
  // DB layer (Supabase / any Postgres): hydrate on top — newest updatedAt wins
  // per symbol, so a fresh cloud copy outranks an older disk copy and vice versa.
  void loadLastKnownFromDb()
  return providerHealth.disk.loaded
}

async function loadLastKnownFromDb(): Promise<void> {
  if (process.env.ENGINE_DB_PERSIST === '0') return
  try {
    const { repoDb } = await import('@server/execution-repository')
    const rows = await repoDb.marketPrice.findMany()
    const now = Date.now()
    let count = 0
    for (const row of rows) {
      const storedTs = Number(row.updatedAt) || 0
      const existing = entryFor(row.symbol, 'disk')
      // disk recvTs is "now" — only DB rows strictly newer than the disk file
      // payload (its quote ts) are worth re-recording
      const diskQuoteTs = existing?.quote.ts ?? 0
      if (storedTs <= diskQuoteTs) continue
      const quote = coerceQuote(row.quote, row.symbol, storedTs)
      if (!quote) continue
      recordQuote('disk', quote, now)
      count++
    }
    providerHealth.db.enabled = true
    providerHealth.db.loaded = count
    providerHealth.db.rows = rows.length
    if (rows.length > 0) console.log(`[resolver] loaded ${count} newer prices from MarketPrice table (${rows.length} rows total)`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (!/does not exist|P2021|P1001|Can't reach/i.test(msg)) {
      console.warn('[resolver] MarketPrice hydrate skipped:', msg)
    }
    // db layer stays disabled — disk-only mode (local dev without Postgres)
  }
}

/** persist the newest REAL (angel/yahoo) price per symbol — never sim prices */
export function persistLastKnown(): void {
  const out = collectRealQuotes()
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = `${DISK_FILE}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(out))
    fs.renameSync(tmp, DISK_FILE)
    providerHealth.disk.lastPersistAt = Date.now()
    providerHealth.disk.writes++
  } catch (err) {
    console.warn('[resolver] last-known persist failed:', err instanceof Error ? err.message : err)
  }
  void flushQuotesToDb(out)
}

// --- Postgres/Supabase flush (async, throttled, never blocks the resolver) ---

let dbFlushBusy = false
let dbFlushPending: Record<string, ProviderQuote> | null = null
let dbFlushFailureStreak = 0

async function flushQuotesToDb(quotes: Record<string, ProviderQuote>): Promise<void> {
  if (process.env.ENGINE_DB_PERSIST === '0') return
  if (dbFlushBusy) {
    dbFlushPending = quotes // latest snapshot wins; catch up on next round
    return
  }
  dbFlushBusy = true
  try {
    const { repoDb } = await import('@server/execution-repository')
    const entries = Object.entries(quotes)
    const CHUNK = 50
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK)
      await Promise.all(
        chunk.map(([symbol, quote]) =>
          repoDb.marketPrice.upsert({
            where: { symbol },
            create: { symbol, quote: quote as unknown as object },
            update: { quote: quote as unknown as object },
          })
        )
      )
    }
    providerHealth.db.enabled = true
    providerHealth.db.lastFlushAt = Date.now()
    providerHealth.db.writes++
    providerHealth.db.rows = entries.length
    providerHealth.db.lastError = null
    dbFlushFailureStreak = 0
  } catch (err) {
    dbFlushFailureStreak++
    providerHealth.db.lastError = err instanceof Error ? err.message : String(err)
    // stay quiet unless it keeps failing (e.g. table missing on old DBs)
    if (dbFlushFailureStreak === 1 || dbFlushFailureStreak % 30 === 0) {
      console.warn('[resolver] MarketPrice flush failed:', providerHealth.db.lastError)
    }
  } finally {
    dbFlushBusy = false
    if (dbFlushPending) {
      const next = dbFlushPending
      dbFlushPending = null
      void flushQuotesToDb(next)
    }
  }
}

/** health snapshot for /internal/status */
export function resolverStatus() {
  return {
    layers: ['angel', 'finnhub', 'yahoo', 'sim', 'disk', 'localStorage'],
    freshWindows: FRESH_MS,
    trackedSymbols: sources.size,
    ...providerHealth,
  }
}
