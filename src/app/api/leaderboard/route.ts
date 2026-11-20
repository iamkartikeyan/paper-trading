import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAuth } from '@/lib/server/api-helpers'
import { dec } from '@engine/engine'
import { engineGetQuotes } from '@/lib/server/internal-client'
import { istNow } from '@shared/market-hours'

/**
 * GET /api/leaderboard?period=weekly|monthly|all
 * Ranked by REAL total return % computed from portfolio snapshots:
 *   return = (currentValue / valueAtPeriodStart) − 1
 * All-time baseline is the ₹10,00,000 initial allocation (first snapshot).
 */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const period = (new URL(req.url).searchParams.get('period') ?? 'all') as 'weekly' | 'monthly' | 'all'

  // period start boundary (IST)
  const { date } = istNow()
  const now = new Date()
  let startBoundary: Date
  if (period === 'weekly') {
    const d = new Date(now)
    const istNowMs = Date.now()
    const dow = date.includes('Sun') ? 0 : date.includes('Mon') ? 1 : date.includes('Tue') ? 2 : date.includes('Wed') ? 3 : date.includes('Thu') ? 4 : date.includes('Fri') ? 5 : 6
    d.setUTCDate(d.getUTCDate() - ((dow + 6) % 7)) // last Monday
    d.setUTCHours(0, 0, 0, 0)
    startBoundary = d
  } else if (period === 'monthly') {
    const d = new Date(now)
    d.setUTCDate(1)
    d.setUTCHours(0, 0, 0, 0)
    startBoundary = d
  } else {
    startBoundary = new Date(0)
  }

  const portfolios = await db.portfolio.findMany({ include: { user: { select: { id: true, name: true, avatarUrl: true } } } })
  const rows: Array<{
    userId: string
    name: string
    avatarUrl: string | null
    totalValue: number
    startValue: number
    returnPct: number
    trades: number
  }> = []

  for (const p of portfolios) {
    const holdings = await db.holding.findMany({ where: { portfolioId: p.id, quantity: { gt: 0 } } })
    const symbols = holdings.map(h => h.symbol)
    let totalValue = Number(p.cashBalance)
    try {
      if (symbols.length > 0) {
        const { ticks } = await engineGetQuotes(symbols)
        const tickMap = new Map(ticks.map(t => [t.symbol, t.ltp]))
        for (const h of holdings) totalValue += (tickMap.get(h.symbol) ?? Number(h.avgBuyPrice)) * h.quantity
      }
    } catch {
      for (const h of holdings) totalValue += Number(h.avgBuyPrice) * h.quantity
    }

    // value at period start: first snapshot before/at the boundary (fallback: initial capital)
    let startValue: number | null = null
    if (period === 'all') {
      const first = await db.portfolioSnapshot.findFirst({ where: { portfolioId: p.id }, orderBy: { timestamp: 'asc' } })
      startValue = first ? Number(first.totalValue) : 1000000
    } else {
      const snap = await db.portfolioSnapshot.findFirst({
        where: { portfolioId: p.id, timestamp: { lte: startBoundary } },
        orderBy: { timestamp: 'desc' },
      })
      if (snap) startValue = Number(snap.totalValue)
    }
    if (startValue == null || startValue <= 0) continue // not enough REAL history for this period yet

    const tradesCount = await db.trade.count({ where: { portfolioId: p.id } })
    rows.push({
      userId: p.user.id,
      name: p.user.name,
      avatarUrl: p.user.avatarUrl,
      totalValue,
      startValue,
      returnPct: Number(dec(totalValue).minus(startValue).dividedBy(startValue).times(100).toDecimalPlaces(2)),
      trades: tradesCount,
    })
  }

  rows.sort((a, b) => b.returnPct - a.returnPct)
  const meIndex = rows.findIndex(r => r.userId === auth.claims.sub)
  return ok({
    period,
    leaderboard: rows.slice(0, 50).map((r, i) => ({ rank: i + 1, ...r })),
    myRank: meIndex >= 0 ? { rank: meIndex + 1, ...rows[meIndex] } : null,
  })
}
