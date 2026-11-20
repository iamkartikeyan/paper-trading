import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string; symbol: string }> }) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const { id, symbol } = await ctx.params
  const wl = await db.watchlist.findUnique({ where: { id } })
  if (!wl || wl.userId !== auth.claims.sub) return fail(404, 'NOT_FOUND', 'Watchlist not found')
  const sym = decodeURIComponent(symbol).toUpperCase()
  const res = await db.watchlistItem.deleteMany({ where: { watchlistId: id, symbol: sym } })
  if (res.count === 0) return fail(404, 'NOT_FOUND', `${sym} not in this watchlist`)
  return ok({ ok: true })
}
