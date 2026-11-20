import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAdmin } from '@/lib/server/api-helpers'

/** GET /api/admin/users — read-only monitoring of all users & portfolios. */
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if ('response' in auth) return auth.response
  const users = await db.user.findMany({
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isVerified: true,
      createdAt: true,
      portfolios: { select: { id: true, name: true, cashBalance: true, realizedPnl: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  const counts = {
    orders: await db.order.count(),
    trades: await db.trade.count(),
    openOrders: await db.order.count({ where: { status: { in: ['OPEN', 'PARTIALLY_FILLED'] } } }),
    alerts: await db.priceAlert.count({ where: { isTriggered: false } }),
  }
  return ok({ users, counts })
}
