import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAuth } from '@/lib/server/api-helpers'
import { engineGetQuotes } from '@/lib/server/internal-client'

/** GET /api/portfolio/holdings — holdings joined with live LTP + P&L. */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const portfolio = await db.portfolio.findFirst({ where: { userId: auth.claims.sub } })
  if (!portfolio) return ok({ holdings: [] })

  const holdings = await db.holding.findMany({ where: { portfolioId: portfolio.id, quantity: { gt: 0 } }, orderBy: { updatedAt: 'desc' } })
  if (holdings.length === 0) return ok({ holdings: [] })

  const symbols = holdings.map(h => h.symbol)
  let tickMap = new Map<string, { ltp: number; changePct: number; dayHigh: number; dayLow: number; prevClose: number; ts: number; receivedAt: number; source: string }>()
  let dataQuality = 'DISCONNECTED'
  try {
    const res = await engineGetQuotes(symbols)
    dataQuality = res.quality
    tickMap = new Map(res.ticks.map(t => [t.symbol, t as any]))
  } catch {
    // honest degradation
  }

  const instruments = await db.instrument.findMany({ where: { symbol: { in: symbols } } })
  const instMap = new Map(instruments.map(i => [i.symbol, i]))

  const out = holdings.map(h => {
    const t = tickMap.get(h.symbol)
    const ltp = t?.ltp ?? Number(h.avgBuyPrice)
    const value = ltp * h.quantity
    const invested = Number(h.avgBuyPrice) * h.quantity
    const pnl = value - invested
    return {
      symbol: h.symbol,
      name: instMap.get(h.symbol)?.name ?? h.symbol,
      sector: instMap.get(h.symbol)?.sector ?? null,
      quantity: h.quantity,
      avgPrice: Number(h.avgBuyPrice),
      ltp,
      prevClose: t?.prevClose ?? null,
      changePct: t?.changePct ?? null,
      dayHigh: t?.dayHigh ?? null,
      dayLow: t?.dayLow ?? null,
      currentValue: value,
      invested,
      pnl,
      pnlPct: invested > 0 ? (pnl / invested) * 100 : 0,
      dayPnl: t?.prevClose ? (ltp - t.prevClose) * h.quantity : null,
      ltpSource: t?.source ?? 'unavailable',
      ltpTs: t?.ts ?? null,
      live: !!t,
    }
  })
  return ok({ holdings: out, dataQuality })
}
