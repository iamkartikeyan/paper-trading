import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAuth } from '@/lib/server/api-helpers'

/** GET /api/portfolio/ledger?page=&pageSize=&type= — double-entry audit trail. */
export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const url = new URL(req.url)
  const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
  const pageSize = Math.min(200, Number(url.searchParams.get('pageSize') ?? 50))
  const type = url.searchParams.get('type')

  const portfolio = await db.portfolio.findFirst({ where: { userId: auth.claims.sub } })
  if (!portfolio) return ok({ entries: [], total: 0 })

  const where: any = { portfolioId: portfolio.id }
  if (type) where.type = type

  const [entries, total] = await Promise.all([
    db.ledgerEntry.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    db.ledgerEntry.count({ where }),
  ])
  return ok({ entries, total, page, pageSize })
}
