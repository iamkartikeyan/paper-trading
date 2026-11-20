import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, requireAuth, parseBody } from '@/lib/server/api-helpers'
import { engineGetQuotes, engineRefreshSymbols } from '@/lib/server/internal-client'

export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const watchlists = await db.watchlist.findMany({
    where: { userId: auth.claims.sub },
    include: { items: { orderBy: { position: 'asc' } } },
  })
  // join live ticks for the items (single engine call)
  const symbols = Array.from(new Set(watchlists.flatMap(w => w.items.map(i => i.symbol))))
  let tickMap = new Map<string, any>()
  try {
    if (symbols.length > 0) {
      const res = await engineGetQuotes(symbols)
      tickMap = new Map(res.ticks.map(t => [t.symbol, t]))
    }
  } catch {
    // honest degradation — items still render without live prices
  }
  const instruments = await db.instrument.findMany({ where: { symbol: { in: symbols } } })
  const instMap = new Map(instruments.map(i => [i.symbol, i]))
  return ok({
    watchlists: watchlists.map(w => ({
      id: w.id,
      name: w.name,
      createdAt: w.createdAt,
      items: w.items.map(i => {
        const t = tickMap.get(i.symbol)
        return {
          symbol: i.symbol,
          position: i.position,
          name: instMap.get(i.symbol)?.name ?? i.symbol,
          ltp: t?.ltp ?? null,
          change: t?.change ?? null,
          changePct: t?.changePct ?? null,
          dayHigh: t?.dayHigh ?? null,
          dayLow: t?.dayLow ?? null,
          volume: t?.volume ?? null,
          live: !!t,
        }
      }),
    })),
  })
}

const createSchema = z.object({ name: z.string().min(1).max(40) })

export async function POST(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const parsed = await parseBody(req, createSchema)
  if ('response' in parsed) return parsed.response
  const count = await db.watchlist.count({ where: { userId: auth.claims.sub } })
  if (count >= 10) return fail(409, 'LIMIT', 'Maximum 10 watchlists')
  const wl = await db.watchlist.create({ data: { userId: auth.claims.sub, name: parsed.data.name.trim() } })
  return ok({ watchlist: { id: wl.id, name: wl.name, items: [] } }, 201)
}
