import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAuth } from '@/lib/server/api-helpers'

/** GET /api/portfolio/snapshots?days= — equity curve points (real computed values). */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const url = new URL(req.url)
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days') ?? 30)))

  const portfolio = await db.portfolio.findFirst({ where: { userId: auth.claims.sub } })
  if (!portfolio) return ok({ snapshots: [] })

  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  const snapshots = await db.portfolioSnapshot.findMany({
    where: { portfolioId: portfolio.id, timestamp: { gte: cutoff } },
    orderBy: { timestamp: 'asc' },
  })
  return ok({
    snapshots: snapshots.map(s => ({
      timestamp: s.timestamp.toISOString(),
      totalValue: Number(s.totalValue),
      cash: Number(s.cash),
      invested: Number(s.invested),
    })),
  })
}
