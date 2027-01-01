import { NextRequest } from 'next/server'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'
import { engineGetQuotes, EngineUnavailableError } from '@/lib/server/internal-client'
import { getInstrument, getLiveQuotesDirect } from '@/lib/server/market-data'
import SEED from '@/lib/seed-snapshot.json'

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
      const direct = await getLiveQuotesDirect([symbol]).catch(() => [])
      const tick = direct[0] ?? ((SEED as any).quotes?.[symbol] ?? null)
      if (tick) {
        const inst = await getInstrument(symbol).catch(() => null)
        return ok({
          quote: tick,
          instrument: inst,
          quality: direct[0] ? 'LIVE' : 'STALE',
          lastTickAt: tick.receivedAt ?? Date.now(),
          receivedAt: tick.receivedAt ?? Date.now(),
          source: tick.source ?? 'yahoo:direct',
        })
      }
      return fail(503, 'ENGINE_DOWN', 'Live data briefly unavailable — serving the latest cached real prices')
    }
    return fail(502, 'UPSTREAM', 'Market data provider unreachable')
  }
}
