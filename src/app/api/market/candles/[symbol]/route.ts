import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { getCandles, getCandlesByRange, isChartRange, isTimeframe } from '@/lib/server/market-data'

/**
 * GET /api/market/candles/:symbol?range=1d|1w|5d|1m|3m|6m|ytd|1y|5y|max
 * (also accepts legacy ?timeframe=1m|5m|15m|30m|1H|1D|1W|1M|1Y|50Y)
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = await ctx.params
  const symbol = decodeURIComponent(raw).toUpperCase().trim()
  const sp = new URL(req.url).searchParams
  const rangeParam = sp.get('range')
  const timeframeParam = sp.get('timeframe')

  try {
    if (rangeParam) {
      if (!isChartRange(rangeParam)) {
        return fail(400, 'BAD_RANGE', 'range must be one of 1d,1w,5d,1m,3m,6m,ytd,1y,5y,max')
      }
      const data = await getCandlesByRange(symbol, rangeParam)
      return ok({ ...data, lastUpdated: data.candles.length > 0 ? data.candles[data.candles.length - 1].time : null })
    }

    const timeframe = timeframeParam ?? '1D'
    if (!isTimeframe(timeframe)) {
      return fail(400, 'BAD_TIMEFRAME', 'timeframe must be one of 1m,5m,15m,30m,1H,1D,1W,1M,1Y,50Y')
    }
    const data = await getCandles(symbol, timeframe)
    return ok({ ...data, lastUpdated: data.candles.length > 0 ? data.candles[data.candles.length - 1].time : null })
  } catch {
    return fail(502, 'UPSTREAM', 'Historical data provider unreachable — try again shortly')
  }
}
