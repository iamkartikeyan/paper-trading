/**
 * Historical backfill — fetches REAL daily candles (1 year) from the provider
 * and upserts them into ohlcv_data. Idempotent. Runs nightly after market
 * close (16:05 IST) and on boot if stale. Can be triggered from the admin panel.
 */
import { repoDb } from '@server/execution-repository'
import { TIMEFRAME_MAP, createProviderFromEnv, type TimeframeKey } from '@shared/providers/market-data'
import { istNow } from '@shared/market-hours'
import { state } from './state'

export interface BackfillResult {
  symbol: string
  timeframe: TimeframeKey
  candles: number
  error?: string
}

export async function backfillSymbol(symbol: string, timeframe: TimeframeKey = '1D'): Promise<BackfillResult> {
  const provider = createProviderFromEnv()
  try {
    const candles = await provider.getCandles(symbol, timeframe)
    if (candles.length === 0) return { symbol, timeframe, candles: 0, error: 'no candles returned' }
    // idempotent upsert in batches
    const batchSize = 200
    for (let i = 0; i < candles.length; i += batchSize) {
      const batch = candles.slice(i, i + batchSize).map(c => ({
        symbol,
        timeframe,
        timestamp: new Date(c.time),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }))
      await repoDb.$transaction(
        batch.map(c =>
          repoDb.ohlcvData.upsert({
            where: { symbol_timeframe_timestamp: { symbol: c.symbol, timeframe: c.timeframe, timestamp: c.timestamp } },
            create: c,
            update: { open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume },
          })
        )
      )
    }
    return { symbol, timeframe, candles: candles.length }
  } catch (err) {
    return { symbol, timeframe, candles: 0, error: err instanceof Error ? err.message : String(err) }
  }
}

/** All symbols the app currently tracks (watchlists + holdings + orders). */
export async function trackedSymbols(): Promise<string[]> {
  const [wl, holdings, orders] = await Promise.all([
    repoDb.watchlistItem.findMany({ select: { symbol: true } }),
    repoDb.holding.findMany({ where: { quantity: { gt: 0 } }, select: { symbol: true } }),
    repoDb.order.findMany({ select: { symbol: true } }),
  ])
  return Array.from(new Set([...wl, ...holdings, ...orders].map(r => r.symbol)))
}

export async function backfillAll(): Promise<BackfillResult[]> {
  const symbols = await trackedSymbols()
  const results: BackfillResult[] = []
  for (const symbol of symbols) {
    const r = await backfillSymbol(symbol, '1D')
    results.push(r)
    await new Promise(res => setTimeout(res, 400)) // be gentle with the provider
  }
  state.lastBackfillAt = Date.now()
  return results
}

/** Nightly scheduler: 16:05 IST, plus boot-time catch-up if last run > 20h ago. */
export function startBackfillScheduler(): void {
  setInterval(
    async () => {
      const { minutes, weekday } = istNow()
      const isNightlySlot = weekday >= 1 && weekday <= 5 && minutes === 965 // 16:05 IST
      const isStale = Date.now() - state.lastBackfillAt > 20 * 60 * 60 * 1000
      if (isNightlySlot || isStale) {
        console.log('[backfill] starting nightly candle backfill')
        try {
          const results = await backfillAll()
          const ok = results.filter(r => !r.error).length
          console.log(`[backfill] completed: ${ok}/${results.length} symbols refreshed`)
        } catch (err) {
          console.error('[backfill] failed:', err)
        }
      }
    },
    60 * 1000
  )
}

export function timeframeCoverage(timeframe: TimeframeKey): string {
  return TIMEFRAME_MAP[timeframe].label
}
