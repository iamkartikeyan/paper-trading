import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const { id } = await ctx.params
  const alert = await db.priceAlert.findUnique({ where: { id } })
  if (!alert || alert.userId !== auth.claims.sub) return fail(404, 'NOT_FOUND', 'Alert not found')
  await db.priceAlert.delete({ where: { id } })
  return ok({ ok: true })
}
