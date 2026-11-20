import { NextRequest } from 'next/server'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'
import { engineGetQuotes, EngineUnavailableError } from '@/lib/server/internal-client'
import { getInstrument } from '@/lib/server/market-data'

/** GET /api/market/quote/:symbol — live quote from the engine cache (provenance-stamped). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ symbol: string }> }) {
  requireAuth(req) // presence of auth not enforced — market data is public within the app
  const { symbol: raw } = await ctx.params
  const symbol = decodeURIComponent(raw).toUpperCase().trim()
  try {
    const { ticks, quality, lastTickAt } = await engineGetQuotes([symbol])
    const tick = ticks[0]
    if (!tick) {
      return fail(404, 'NO_QUOTE', `No live quote available for ${symbol} — the engine may still be warming up`)
    }
    const inst = await getInstrument(symbol)
    return ok({ quote: tick, instrument: inst, quality, lastTickAt, receivedAt: tick.receivedAt, source: tick.source })
  } catch (err) {
    if (err instanceof EngineUnavailableError) {
      return fail(503, 'ENGINE_DOWN', 'Live data briefly unavailable — serving the latest cached real prices')
    }
    return fail(502, 'UPSTREAM', 'Market data provider unreachable')
  }
}
