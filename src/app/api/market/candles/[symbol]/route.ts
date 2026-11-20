import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { getCandles, isTimeframe } from '@/lib/server/market-data'

/**
 * GET /api/market/candles/:symbol?timeframe=1m|5m|15m|30m|1H|1D|1W|1M
 * Served from the ohlcv store; on miss → fetch from the real provider → store → serve.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = await ctx.params
  const symbol = decodeURIComponent(raw).toUpperCase().trim()
  const timeframe = new URL(req.url).searchParams.get('timeframe') ?? '1D'
  if (!isTimeframe(timeframe)) return fail(400, 'BAD_TIMEFRAME', 'timeframe must be one of 1m,5m,15m,30m,1H,1D,1W,1M')
  try {
    const data = await getCandles(symbol, timeframe)
    return ok({ ...data, lastUpdated: data.candles.length > 0 ? data.candles[data.candles.length - 1].time : null })
  } catch {
    return fail(502, 'UPSTREAM', 'Historical data provider unreachable — try again shortly')
  }
}
