import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'

const CANCELLABLE = ['PENDING', 'QUEUED', 'OPEN', 'PARTIALLY_FILLED']

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const { id } = await ctx.params
  const order = await db.order.findUnique({ where: { id } })
  if (!order || (order.userId !== auth.claims.sub && auth.claims.role !== 'ADMIN')) {
    return fail(404, 'NOT_FOUND', 'Order not found')
  }
  if (!CANCELLABLE.includes(order.status)) {
    return fail(409, 'NOT_CANCELLABLE', `Order is ${order.status} — only open/partially filled orders can be cancelled`)
  }
  // single conditional update — safe against a simultaneous engine fill
  const res = await db.order.updateMany({
    where: { id, status: { in: CANCELLABLE as never[] } },
    data: { status: 'CANCELLED' },
  })
  if (res.count === 0) {
    const fresh = await db.order.findUnique({ where: { id } })
    return fail(409, 'NOT_CANCELLABLE', `Order just transitioned to ${fresh?.status ?? 'unknown'} — cannot cancel`)
  }
  const updated = await db.order.findUnique({ where: { id }, include: { trades: true } })
  return ok({ order: updated, message: 'Order cancelled' })
}
