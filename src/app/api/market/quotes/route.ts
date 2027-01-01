import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { engineGetQuotes, EngineUnavailableError } from '@/lib/server/internal-client'
import { getLiveQuotesDirect } from '@/lib/server/market-data'
import { NSE_UNIVERSE } from '@shared/universe'
import { db } from '@/lib/db'
import SEED from '@/lib/seed-snapshot.json'

interface Tick {
  symbol: string
  ltp: number
  change?: number
  changePct?: number
  prevClose?: number
  open?: number
  dayHigh?: number
  dayLow?: number
  volume?: number
  ts?: number
  receivedAt?: number
  source?: string
  name?: string
  stale?: boolean
}

/** HARD NUMBER GUARANTEE — every numeric field is coerced client-side-safe.
 *  Prisma Decimals, JSON fallbacks and cached blobs can surface strings;
 *  a single string here crashes the whole UI with "toFixed is not a function". */
function normalizeTick(t: any): Tick {
  const n = (v: unknown): number => {
    const x = typeof v === 'number' ? v : Number.parseFloat(String(v))
    return Number.isFinite(x) ? x : 0
  }
  return {
    symbol: String(t?.symbol ?? ''),
    ltp: n(t?.ltp),
    change: n(t?.change),
    changePct: n(t?.changePct),
    prevClose: n(t?.prevClose),
    open: n(t?.open),
    dayHigh: n(t?.dayHigh),
    dayLow: n(t?.dayLow),
    volume: n(t?.volume),
    ts: n(t?.ts) || Date.now(),
    receivedAt: n(t?.receivedAt) || Date.now(),
    source: String(t?.source ?? 'unknown'),
    stale: !!t?.stale,
    ...(t?.name != null ? { name: String(t.name) } : {}),
  }
}

type Quality = 'LIVE' | 'STALE' | 'DISCONNECTED'

/** LAST-RESORT GUARANTEE — the bundled real-price snapshot. */
function seedTicks(symbols: string[]): Tick[] {
  const quotes = (SEED as any).quotes ?? {}
  const out: Tick[] = []
  for (const s of symbols) {
    const t = quotes[s]
    if (t) out.push(normalizeTick({ ...t, source: t.source ?? 'seed-snapshot', stale: true }))
  }
  return out
}

/** DB FALLBACK — derive a quote from the latest 1D candle per symbol. */
async function dbTicks(symbols: string[]): Promise<Tick[]> {
  const out: Tick[] = []
  for (const s of symbols) {
    try {
      const candles = await db.ohlcvData.findMany({
        where: { symbol: s, timeframe: '1D' },
        orderBy: { timestamp: 'desc' },
        take: 2,
      })
      if (candles.length === 0) continue
      const last = candles[0]
      const prev = candles[1] ?? last
      const ltp = Number(last.close)
      const prevClose = Number(prev.close)
      out.push(normalizeTick({
        symbol: s,
        ltp,
        change: Number((ltp - prevClose).toFixed(2)),
        changePct: prevClose ? Number((((ltp - prevClose) / prevClose) * 100).toFixed(2)) : 0,
        prevClose,
        open: Number(last.open),
        dayHigh: Number(last.high),
        dayLow: Number(last.low),
        volume: Number(last.volume),
        ts: new Date(last.timestamp).getTime(),
        receivedAt: Date.now(),
        source: 'db-candle',
        stale: true,
      }))
    } catch {
      /* per-symbol DB errors are non-fatal */
    }
  }
  return out
}

/** GET /api/market/quotes?symbols=RELIANCE.NS,TCS.NS — real quotes with a
 *  three-layer guarantee: engine cache → DB candles → bundled snapshot.
 *  This endpoint NEVER returns an empty tick list while any layer has data. */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('symbols') ?? ''
  const requested = raw
    .split(',')
    .map(s => s.toUpperCase().trim())
    .filter(Boolean)
    .slice(0, 60)

  const symbols = requested.length > 0 ? requested : NSE_UNIVERSE.slice(0, 25)
  let quality: Quality = 'STALE'

  // Layer 1 — engine cache (fresh, provider-backed)
  try {
    const { ticks, quality: q, lastTickAt } = await engineGetQuotes(symbols)
    if (ticks.length > 0) return ok({ ticks: ticks.map(normalizeTick), quality: q, lastTickAt, count: ticks.length, layer: 'engine' })
    quality = (q === 'LIVE' ? 'STALE' : q) as Quality
  } catch (err) {
    if (!(err instanceof EngineUnavailableError)) {
      return fail(502, 'UPSTREAM', 'Market data provider unreachable')
    }
    quality = 'STALE'
  }

  // Layer 1b — direct Yahoo Finance quotes (serverless hosts such as Vercel)
  try {
    const direct = await getLiveQuotesDirect(symbols)
    if (direct.length > 0) return ok({ ticks: direct.map(normalizeTick), quality: 'LIVE', lastTickAt: Date.now(), count: direct.length, layer: 'yahoo-direct' })
  } catch {
    /* keep falling */
  }

  // Layer 2 — DB candles (real historical closes)
  try {
    const ticks = await dbTicks(symbols)
    if (ticks.length > 0) return ok({ ticks, quality, lastTickAt: Date.now(), count: ticks.length, layer: 'db-candles' })
  } catch {
    /* DB down → keep falling */
  }

  // Layer 3 — bundled real-price snapshot
  const ticks = seedTicks(symbols)
  if (ticks.length > 0) return ok({ ticks, quality: 'STALE', lastTickAt: Date.now(), count: ticks.length, layer: 'seed-snapshot' })

  return fail(503, 'NO_DATA', 'No market data available yet — engine warming up')
}
