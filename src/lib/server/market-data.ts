/**
 * Market data service (Next.js side).
 *  - quotes: served from the engine's live cache (never a direct provider call)
 *  - candles: served from ohlcv_data; on cache miss → fetch from the real
 *    provider → idempotent upsert → serve (the one allowed synchronous fetch)
 *  - search: provider symbol search, cached 60s, instruments table refreshed
 *  - news: moved to src/lib/server/news.ts (hourly auto-fetch scheduler)
 */
import { db } from '@/lib/db'
import { getCache } from '@shared/cache'
import { createProviderFromEnv, TIMEFRAME_MAP, type TimeframeKey, type ProviderSearchResult } from '@shared/providers/market-data'

const provider = createProviderFromEnv()

export function isTimeframe(x: string | null): x is TimeframeKey {
  return !!x && Object.keys(TIMEFRAME_MAP).includes(x)
}

export interface CandleRow {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

const TIMEFRAME_MS: Record<TimeframeKey, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1H': 3_600_000,
  '1D': 86_400_000,
  '1W': 7 * 86_400_000,
  '1M': 30 * 86_400_000,
}

export interface CandleResponse {
  symbol: string
  timeframe: TimeframeKey
  candles: CandleRow[]
  coverage: string
  source: 'db' | 'provider'
  fetchedAt: number
}

export async function getCandles(symbol: string, timeframe: TimeframeKey, opts: { allowFetch?: boolean } = {}): Promise<CandleResponse> {
  const rows = await db.ohlcvData.findMany({
    where: { symbol, timeframe },
    orderBy: { timestamp: 'asc' },
  })

  const now = Date.now()
  const tfMs = TIMEFRAME_MS[timeframe]
  const lastTs = rows.length > 0 ? rows[rows.length - 1].timestamp.getTime() : 0
  const stale = now - lastTs > tfMs * 2.2 // tolerate gaps (closed sessions)
  const needFetch = rows.length === 0 || stale

  if (needFetch && opts.allowFetch !== false) {
    try {
      const fresh = await provider.getCandles(symbol, timeframe)
      if (fresh.length > 0) {
        // idempotent upsert (batched)
        const batch = fresh.map(c => ({
          symbol,
          timeframe,
          timestamp: new Date(c.time),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
        }))
        for (let i = 0; i < batch.length; i += 200) {
          await db.$transaction(
            batch.slice(i, i + 200).map(b =>
              db.ohlcvData.upsert({
                where: { symbol_timeframe_timestamp: { symbol: b.symbol, timeframe: b.timeframe, timestamp: b.timestamp } },
                create: b,
                update: { open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume },
              })
            )
          )
        }
        const merged = await db.ohlcvData.findMany({ where: { symbol, timeframe }, orderBy: { timestamp: 'asc' } })
        return toResponse(symbol, timeframe, merged, 'provider')
      }
    } catch (err) {
      // provider failed — serve whatever real data we have (may be empty)
      if (rows.length === 0) throw err
    }
  }
  return toResponse(symbol, timeframe, rows, rows.length > 0 ? 'db' : 'provider')
}

function toResponse(symbol: string, timeframe: TimeframeKey, rows: Array<{ timestamp: Date; open: any; high: any; low: any; close: any; volume: any }>, source: 'db' | 'provider'): CandleResponse {
  return {
    symbol,
    timeframe,
    candles: rows.map(r => ({
      time: r.timestamp.getTime(),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume),
    })),
    coverage: TIMEFRAME_MAP[timeframe].label,
    source,
    fetchedAt: Date.now(),
  }
}

// ---------------------------------------------------------------------------
// Search — real provider search, cached
// ---------------------------------------------------------------------------

export interface SearchResult extends ProviderSearchResult {
  currencyHint: string
}

export async function searchSymbols(q: string): Promise<SearchResult[]> {
  const cache = getCache()
  const key = `search:${q.toLowerCase()}`
  const cached = await cache.get<SearchResult[]>(key)
  if (cached) return cached
  const results = await provider.search(q)
  const filtered = results
    .filter(r => ['EQUITY', 'INDEX', 'ETF', 'CRYPTOCURRENCY'].includes(r.type.toUpperCase()) || r.exchange.toUpperCase().includes('NSE') || r.exchange.toUpperCase().includes('BSE') || r.exchange.toUpperCase().includes('NYSE') || r.exchange.toUpperCase().includes('NASDAQ') || r.exchange.toUpperCase().includes('NYSEAMERICAN') || r.symbol.includes('.NS') || r.symbol.includes('.BO'))
    .map(r => ({
      ...r,
      currencyHint: r.symbol.endsWith('.NS') || r.symbol.endsWith('.BO') || r.exchange.includes('NSE') || r.exchange.includes('BSE') ? 'INR' : r.symbol.includes('=X') ? 'FX' : 'USD',
    }))
  await cache.set(key, filtered, 60)
  // refresh instrument metadata cache (names/sectors — never prices)
  for (const r of filtered.slice(0, 10)) {
    await db.instrument.upsert({
      where: { symbol: r.symbol },
      create: { symbol: r.symbol, name: r.name, exchange: r.exchange, type: r.type, sector: r.sector, industry: r.industry, currency: r.currencyHint === 'FX' ? 'FX' : r.currencyHint },
      update: { name: r.name, exchange: r.exchange, sector: r.sector, industry: r.industry },
    }).catch(() => {})
  }
  return filtered
}

export async function getInstrument(symbol: string) {
  return db.instrument.findUnique({ where: { symbol } })
}

/** Ensure an instrument row exists for a symbol (used on watchlist add / order). */
export async function ensureInstrument(symbol: string): Promise<boolean> {
  const existing = await db.instrument.findUnique({ where: { symbol } })
  if (existing) return true
  try {
    const results = await provider.search(symbol.split('.')[0].replace('^', ''))
    const hit = results.find(r => r.symbol === symbol) ?? results.find(r => r.symbol.startsWith(symbol.split('.')[0]))
    if (!hit) return false
    await db.instrument.upsert({
      where: { symbol },
      create: { symbol, name: hit.name, exchange: hit.exchange, type: hit.type, sector: hit.sector, industry: hit.industry },
      update: {},
    })
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// News lives in src/lib/server/news.ts — Finnhub API + Google News RSS,
// enriched, auto-fetched every hour by the server scheduler.
// ---------------------------------------------------------------------------
