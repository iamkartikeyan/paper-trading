import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const { id } = await ctx.params
  const order = await db.order.findUnique({
    where: { id },
    include: { trades: { orderBy: { executedAt: 'asc' } } },
  })
  if (!order || (order.userId !== auth.claims.sub && auth.claims.role !== 'ADMIN')) {
    return fail(404, 'NOT_FOUND', 'Order not found')
  }
  return ok({ order })
}
