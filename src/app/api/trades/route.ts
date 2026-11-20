import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAuth } from '@/lib/server/api-helpers'

export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const url = new URL(req.url)
  const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
  const pageSize = Math.min(100, Number(url.searchParams.get('pageSize') ?? 50))
  const symbol = url.searchParams.get('symbol')

  const where: any = { portfolio: { userId: auth.claims.sub } }
  if (symbol) where.symbol = symbol

  const [trades, total] = await Promise.all([
    db.trade.findMany({ where, orderBy: { executedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    db.trade.count({ where }),
  ])
  return ok({ trades, total, page, pageSize })
}
