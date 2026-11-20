import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAuth } from '@/lib/server/api-helpers'
import { valuePortfolio } from '@engine/engine'
import { engineGetQuotes } from '@/lib/server/internal-client'
import { getMarketStatus } from '@shared/market-hours'

/** GET /api/portfolio — full live summary (provenance-stamped). */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response

  const portfolio = await db.portfolio.findFirst({ where: { userId: auth.claims.sub } })
  if (!portfolio) return ok({ portfolio: null })

  const holdings = await db.holding.findMany({ where: { portfolioId: portfolio.id, quantity: { gt: 0 } } })
  const symbols = holdings.map(h => h.symbol)

  let ticks: Array<{ symbol: string; ltp: number; prevClose: number; ts: number; receivedAt: number; source: string }> = []
  let dataQuality = 'DISCONNECTED'
  let lastTickAt: number | null = null
  if (symbols.length > 0) {
    try {
      const res = await engineGetQuotes(symbols)
      ticks = res.ticks
      dataQuality = res.quality
      lastTickAt = res.lastTickAt
    } catch {
      // engine unavailable — holdings valued at cost, flagged honestly
    }
  }

  const prices: Record<string, string> = {}
  const prevCloses: Record<string, string> = {}
  const tickMap = new Map(ticks.map(t => [t.symbol, t]))
  const holdingsState: Record<string, { quantity: number; avgBuyPrice: string }> = {}
  for (const h of holdings) {
    holdingsState[h.symbol] = { quantity: h.quantity, avgBuyPrice: h.avgBuyPrice.toString() }
    const t = tickMap.get(h.symbol)
    if (t) prices[h.symbol] = String(t.ltp)
    if (t?.prevClose) prevCloses[h.symbol] = String(t.prevClose)
  }

  const valuation = valuePortfolio(
    { cash: portfolio.cashBalance.toString(), realizedPnl: portfolio.realizedPnl.toString(), holdings: holdingsState, prices },
    prevCloses
  )

  const marketStatus = getMarketStatus()
  return ok({
    portfolio: {
      id: portfolio.id,
      name: portfolio.name,
      cash: portfolio.cashBalance.toString(),
      realizedPnl: portfolio.realizedPnl.toString(),
    },
    valuation,
    market: { open: marketStatus.isOpen, phase: marketStatus.phase, istTime: marketStatus.istTime, istDate: marketStatus.istDate },
    dataQuality,
    lastTickAt,
    holdingsCount: holdings.length,
  })
}
