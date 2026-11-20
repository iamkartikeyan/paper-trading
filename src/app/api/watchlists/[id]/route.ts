import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, requireAuth, parseBody } from '@/lib/server/api-helpers'

async function ownWatchlist(req: NextRequest, id: string) {
  const auth = requireAuth(req)
  if ('response' in auth) return { response: auth.response } as const
  const wl = await db.watchlist.findUnique({ where: { id }, include: { items: { orderBy: { position: 'asc' } } } })
  if (!wl || wl.userId !== auth.claims.sub) return { response: fail(404, 'NOT_FOUND', 'Watchlist not found') } as const
  return { wl, claims: auth.claims } as const
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const r = await ownWatchlist(req, id)
  if ('response' in r) return r.response
  return ok({ watchlist: r.wl })
}

const patchSchema = z.object({ name: z.string().min(1).max(40) })

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const r = await ownWatchlist(req, id)
  if ('response' in r) return r.response
  const parsed = await parseBody(req, patchSchema)
  if ('response' in parsed) return parsed.response
  const updated = await db.watchlist.update({ where: { id }, data: { name: parsed.data.name.trim() } })
  return ok({ watchlist: updated })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const r = await ownWatchlist(req, id)
  if ('response' in r) return r.response
  await db.watchlist.delete({ where: { id } })
  return ok({ ok: true })
}
