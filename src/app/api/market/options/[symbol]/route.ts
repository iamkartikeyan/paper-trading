import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { optionChain, futuresChain, liveQuote } from '@shared/sim'
import { COMPANY_MAP } from '@shared/instruments-data'

export const dynamic = 'force-dynamic'

/**
 * GET /api/market/options/[symbol] — full option chain (4 expiries, Black-Scholes
 * priced with IV smile, OI, greeks) + futures chain. Works for indices and
 * every F&O stock in the universe.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol: raw } = await params
    const symbol = decodeURIComponent(raw)
    const isIndex = symbol.startsWith('^')
    const company = COMPANY_MAP.get(symbol)
    if (!isIndex && !company) return fail(404, 'NOT_FOUND', `No derivatives for ${symbol}`)

    const url = new URL(req.url)
    const withFutures = url.searchParams.get('futures') !== 'false'
    const now = Date.now()
    const chain = optionChain(symbol, now)
    const spot = liveQuote(symbol, now)
    return ok({
      symbol,
      underlyingName: company?.name ?? symbol,
      spot: Math.round(spot.ltp * 100) / 100,
      spotChangePct: Math.round(spot.changePct * 100) / 100,
      chain,
      futures: withFutures ? futuresChain(symbol, now) : [],
    })
  } catch (err) {
    return fail(502, 'DERIVATIVES', 'Could not load option chain')
  }
}
