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
import { getMarketStatusForSymbol } from '@shared/market-hours'
import {
  createProviderFromEnv,
  YahooFinanceProvider,
  TIMEFRAME_MAP,
  type TimeframeKey,
  type ProviderSearchResult,
  type ProviderCompanySummary,
} from '@shared/providers/market-data'
import type { QuoteTick } from '@shared/socket-events'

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
  '1Y': 365 * 86_400_000,
  '50Y': 30 * 86_400_000,
}

const RANGE_CUTOFF_MS: Record<TimeframeKey, number> = {
  '1m': 36 * 3_600_000, // latest session (filtered to last day below)
  '5m': 7 * 86_400_000,
  '15m': 35 * 86_400_000,
  '30m': 35 * 86_400_000,
  '1H': 95 * 86_400_000,
  '1D': 370 * 86_400_000,
  '1W': 5 * 366 * 86_400_000,
  '1M': 50 * 366 * 86_400_000,
  '1Y': 50 * 366 * 86_400_000,
  '50Y': 50 * 365.25 * 86_400_000,
}

function sliceToRange(symbol: string, timeframe: TimeframeKey, rows: Array<{ timestamp: Date; open: any; high: any; low: any; close: any; volume: any }>) {
  if (rows.length === 0) return rows
  const lastTs = rows[rows.length - 1].timestamp.getTime()
  if (timeframe === '1m') {
    // Keep only the latest trading session day in IST so 1m never mixes older days
    const istKey = (ms: number) => new Date(ms + 19_800_000).toISOString().slice(0, 10)
    const targetDay = istKey(lastTs)
    return rows.filter(r => istKey(r.timestamp.getTime()) === targetDay)
  }
  const cutoff = lastTs - RANGE_CUTOFF_MS[timeframe]
  return rows.filter(r => r.timestamp.getTime() >= cutoff)
}

export interface CandleResponse {
  symbol: string
  timeframe: TimeframeKey
  candles: CandleRow[]
  coverage: string
  source: 'db' | 'provider'
  fetchedAt: number
}

export type ChartRangeKey = '1d' | '1w' | '5d' | '1m' | '3m' | '6m' | 'ytd' | '1y' | '5y' | 'max'

const RANGE_SPECS: Record<ChartRangeKey, { tf: TimeframeKey; label: string }> = {
  '1d': { tf: '1m', label: '1 day (1m interval)' },
  '5d': { tf: '5m', label: '5 days (5m interval)' },
  '1w': { tf: '5m', label: '1 week (5m interval)' },
  '1m': { tf: '15m', label: '1 month (15m interval)' },
  '3m': { tf: '1H', label: '3 months (1H interval)' },
  '6m': { tf: '1D', label: '6 months (1D interval)' },
  'ytd': { tf: '1D', label: 'Year to date (1D interval)' },
  '1y': { tf: '1D', label: '1 year (1D interval)' },
  '5y': { tf: '1W', label: '5 years (1W interval)' },
  'max': { tf: '1M', label: 'Max history (1M interval)' },
}

export function isChartRange(x: string | null): x is ChartRangeKey {
  return !!x && Object.keys(RANGE_SPECS).includes(x.toLowerCase())
}

export async function getCandlesByRange(symbol: string, rawRange: string): Promise<CandleResponse & { range: ChartRangeKey }> {
  const rangeKey = rawRange.toLowerCase() as ChartRangeKey
  const spec = RANGE_SPECS[rangeKey]
  const base = await getCandles(symbol, spec.tf)
  let candles = base.candles

  if (candles.length > 0) {
    const lastMs = candles[candles.length - 1].time
    if (rangeKey === '1w') {
      const cutoff = lastMs - 7 * 86_400_000
      candles = candles.filter(c => c.time >= cutoff)
    } else if (rangeKey === '3m') {
      const cutoff = lastMs - 92 * 86_400_000
      candles = candles.filter(c => c.time >= cutoff)
    } else if (rangeKey === '6m') {
      const cutoff = lastMs - 183 * 86_400_000
      candles = candles.filter(c => c.time >= cutoff)
    } else if (rangeKey === 'ytd') {
      const yr = new Date(lastMs + 19_800_000).getUTCFullYear()
      const jan1 = Date.UTC(yr, 0, 1) - 19_800_000
      candles = candles.filter(c => c.time >= jan1)
    }
  }

  let coverage = spec.label
  if (rangeKey === 'max' && candles.length > 0) {
    const startYr = new Date(candles[0].time).getUTCFullYear()
    const endYr = new Date(candles[candles.length - 1].time).getUTCFullYear()
    const yrs = Math.max(1, endYr - startYr)
    coverage = `${yrs} yrs (${startYr}–${endYr})`
  }

  return {
    ...base,
    range: rangeKey,
    candles,
    coverage,
  }
}

export async function getCandles(symbol: string, timeframe: TimeframeKey, opts: { allowFetch?: boolean } = {}): Promise<CandleResponse> {
  // 50Y shares the same monthly (1M) series in DB — zero duplicate storage or extra fetches
  const storageTf: TimeframeKey = timeframe === '50Y' ? '1M' : timeframe
  const cache = getCache()
  const memKey = `candles-resp:${symbol}:${timeframe}`
  const memHit = await cache.get<CandleResponse>(memKey)
  if (memHit) return memHit

  const rows = await db.ohlcvData.findMany({
    where: { symbol, timeframe: storageTf },
    orderBy: { timestamp: 'asc' },
  })

  const now = Date.now()
  const marketOpen = getMarketStatusForSymbol(symbol).isOpen
  const ttlSec = marketOpen ? 45 : 300
  const tfMs = TIMEFRAME_MS[storageTf]
  const lastTs = rows.length > 0 ? rows[rows.length - 1].timestamp.getTime() : 0
  const firstTs = rows.length > 0 ? rows[0].timestamp.getTime() : 0
  const spanInsufficient =
    (storageTf === '1W' && lastTs - firstTs < 2.5 * 365 * 86_400_000) ||
    ((storageTf === '1M' || storageTf === '1Y') && lastTs - firstTs < 5.5 * 365 * 86_400_000)
  const isIntraday = storageTf === '1m' || storageTf === '5m' || storageTf === '15m' || storageTf === '30m' || storageTf === '1H'
  const marketClosedRecently = rows.length > 0 && isIntraday && !marketOpen && now - lastTs < 72 * 3_600_000
  const stale = !marketClosedRecently && (now - lastTs > tfMs * 2.2 || spanInsufficient)
  const needFetch = rows.length === 0 || stale

  if (needFetch && opts.allowFetch !== false) {
    try {
      const fresh = await provider.getCandles(symbol, storageTf)
      if (fresh.length > 0) {
        const batch = fresh.map(c => ({
          symbol,
          timeframe: storageTf,
          timestamp: new Date(c.time),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
        }))
        // Persist in background if cold, or single bulk createMany + tail update
        await db.ohlcvData.createMany({ data: batch, skipDuplicates: true })
        const tail = batch[batch.length - 1]
        await db.ohlcvData.upsert({
          where: { symbol_timeframe_timestamp: { symbol: tail.symbol, timeframe: tail.timeframe, timestamp: tail.timestamp } },
          create: tail,
          update: { open: tail.open, high: tail.high, low: tail.low, close: tail.close, volume: tail.volume },
        })
        const merged = rows.length === 0
          ? batch.map(b => ({ timestamp: b.timestamp, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }))
          : await db.ohlcvData.findMany({ where: { symbol, timeframe: storageTf }, orderBy: { timestamp: 'asc' } })
        const resp = toResponse(symbol, timeframe, sliceToRange(symbol, timeframe, merged), 'provider')
        await cache.set(memKey, resp, ttlSec)
        return resp
      }
    } catch (err) {
      // provider failed — serve whatever real data we have (may be empty)
      if (rows.length === 0) throw err
    }
  }
  const sliced = sliceToRange(symbol, timeframe, rows)
  const resp = toResponse(symbol, timeframe, sliced, sliced.length > 0 ? 'db' : 'provider')
  if (resp.candles.length > 0) await cache.set(memKey, resp, ttlSec)
  return resp
}

function toResponse(symbol: string, timeframe: TimeframeKey, rows: Array<{ timestamp: Date; open: any; high: any; low: any; close: any; volume: any }>, source: 'db' | 'provider'): CandleResponse {
  let coverage = TIMEFRAME_MAP[timeframe].label
  if (timeframe === '50Y' && rows.length > 0) {
    const startYr = new Date(rows[0].timestamp).getUTCFullYear()
    const endYr = new Date(rows[rows.length - 1].timestamp).getUTCFullYear()
    const yrs = Math.max(1, endYr - startYr)
    coverage = yrs >= 49 ? `50 years (${startYr}–${endYr})` : `${yrs} yrs available (since ${startYr})`
  }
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
    coverage,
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

const summaryProvider = new YahooFinanceProvider()

/**
 * Direct Yahoo Finance live quote fetcher used on serverless hosts (e.g. Vercel)
 * where the standalone trading-engine process is unavailable. Cached for 10s per symbol.
 */
export async function getLiveQuotesDirect(symbols: string[]): Promise<QuoteTick[]> {
  if (symbols.length === 0) return []
  const cache = getCache()
  const result = new Map<string, QuoteTick>()
  const missing: string[] = []

  for (const sym of symbols) {
    const cached = await cache.get<QuoteTick>(`direct-quote:${sym}`)
    if (cached) result.set(sym, cached)
    else missing.push(sym)
  }

  if (missing.length > 0) {
    try {
      const fresh = await summaryProvider.getQuotes(missing)
      const now = Date.now()
      for (const q of fresh) {
        const tick: QuoteTick = {
          symbol: q.symbol,
          ltp: q.ltp,
          change: q.change,
          changePct: q.changePct,
          prevClose: q.prevClose,
          open: q.open,
          dayHigh: q.dayHigh,
          dayLow: q.dayLow,
          volume: q.volume,
          ts: q.ts,
          receivedAt: now,
          source: 'yahoo:direct',
          stale: false,
          name: q.name,
          fiftyTwoWeekHigh: q.fiftyTwoWeekHigh,
          fiftyTwoWeekLow: q.fiftyTwoWeekLow,
        }
        result.set(q.symbol, tick)
        await cache.set(`direct-quote:${q.symbol}`, tick, 10)
      }
    } catch {
      /* upstream unreachable — return whatever was cached */
    }
  }

  return symbols.map(s => result.get(s)).filter((t): t is QuoteTick => !!t)
}

/**
 * Lightweight 1D sparkline closes (~40 points) for Markets index tiles.
 * Reads memory cache first, then fetches 5m 1D bars in memory with ZERO blocking DB writes.
 */
export async function getFastSparklineCloses(symbol: string): Promise<number[]> {
  const cache = getCache()
  const key = `spark:1d:${symbol}`
  const cached = await cache.get<number[]>(key)
  if (cached) return cached

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=false`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return []
    const data = await res.json()
    const closesRaw: Array<number | null> = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? []
    const closes = closesRaw.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
    if (closes.length === 0) return []
    const sampled: number[] = []
    if (closes.length <= 40) {
      sampled.push(...closes)
    } else {
      const step = (closes.length - 1) / 39
      for (let k = 0; k < 39; k++) sampled.push(closes[Math.round(k * step)])
      sampled.push(closes[closes.length - 1])
    }
    const ttl = getMarketStatusForSymbol(symbol).isOpen ? 45 : 300
    await cache.set(key, sampled, ttl)
    return sampled
  } catch {
    return []
  }
}

export async function getCompanySummary(symbol: string): Promise<ProviderCompanySummary | null> {
  if (!symbol || symbol.startsWith('^')) return null
  const cache = getCache()
  const key = `company-summary:${symbol}`
  const cached = await cache.get<ProviderCompanySummary | null>(key)
  if (cached !== null) return cached
  const fresh = await summaryProvider.getCompanySummary(symbol).catch(() => null)
  if (fresh) {
    await cache.set(key, fresh, 1800)
  }
  return fresh
}

// ---------------------------------------------------------------------------
// News lives in src/lib/server/news.ts — Finnhub API + Google News RSS,
// enriched, auto-fetched every hour by the server scheduler.
// ---------------------------------------------------------------------------
