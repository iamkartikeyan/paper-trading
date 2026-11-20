import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, requireAuth, parseBody } from '@/lib/server/api-helpers'
import { engineRefreshSymbols } from '@/lib/server/internal-client'
import { ensureInstrument } from '@/lib/server/market-data'

/** POST /api/watchlists/:id/items — add symbol · PATCH — reorder (drag-and-drop order). */

const addSchema = z.object({ symbol: z.string().min(1).max(20) })
const reorderSchema = z.object({ symbols: z.array(z.string()).max(100) })

async function ownWatchlist(req: NextRequest, id: string) {
  const auth = requireAuth(req)
  if ('response' in auth) return { response: auth.response } as const
  const wl = await db.watchlist.findUnique({ where: { id } })
  if (!wl || wl.userId !== auth.claims.sub) return { response: fail(404, 'NOT_FOUND', 'Watchlist not found') } as const
  return { wl } as const
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const r = await ownWatchlist(req, id)
  if ('response' in r) return r.response
  const parsed = await parseBody(req, addSchema)
  if ('response' in parsed) return parsed.response
  const symbol = parsed.data.symbol.toUpperCase().trim()

  const count = await db.watchlistItem.count({ where: { watchlistId: id } })
  if (count >= 50) return fail(409, 'LIMIT', 'Maximum 50 symbols per watchlist')
  const exists = await db.watchlistItem.findUnique({ where: { watchlistId_symbol: { watchlistId: id, symbol } } })
  if (exists) return fail(409, 'DUPLICATE', `${symbol} is already in this watchlist`)

  // resolve real instrument metadata so the list shows a proper name
  await ensureInstrument(symbol)

  await db.watchlistItem.create({ data: { watchlistId: id, symbol, position: count } })
  engineRefreshSymbols().catch(() => {})
  return ok({ ok: true, symbol }, 201)
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const r = await ownWatchlist(req, id)
  if ('response' in r) return r.response
  const parsed = await parseBody(req, reorderSchema)
  if ('response' in parsed) return parsed.response
  await db.$transaction(
    parsed.data.symbols.map((symbol, position) =>
      db.watchlistItem.updateMany({ where: { watchlistId: id, symbol }, data: { position } })
    )
  )
  return ok({ ok: true })
}
