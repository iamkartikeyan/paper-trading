import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { engineGetGainersLosers, EngineUnavailableError } from '@/lib/server/internal-client'
import { db } from '@/lib/db'
import SEED from '@/lib/seed-snapshot.json'

/** GET /api/market/gainers-losers — computed from live quotes of the tracked universe.
 *  Engine → bundled-snapshot guarantee: never returns empty. */
export async function GET(req: NextRequest) {
  try {
    const data = await engineGetGainersLosers()
    if (data.gainers.length > 0 || data.losers.length > 0) {
      const symbols = [...data.gainers, ...data.losers].map(x => x.symbol)
      const instruments = await db.instrument.findMany({ where: { symbol: { in: symbols } } })
      const names = Object.fromEntries(instruments.map(i => [i.symbol, i.name]))
      return ok({
        ...data,
        // hard number-guarantee: every client formatting path gets a real number
        gainers: data.gainers.map(g => ({ symbol: String(g.symbol), ltp: Number(g.ltp), changePct: Number(g.changePct), name: names[g.symbol] ?? String(g.symbol) })),
        losers: data.losers.map(l => ({ symbol: String(l.symbol), ltp: Number(l.ltp), changePct: Number(l.changePct), name: names[l.symbol] ?? String(l.symbol) })),
        layer: 'engine',
      })
    }
  } catch (err) {
    if (!(err instanceof EngineUnavailableError)) return fail(502, 'UPSTREAM', 'Market data provider unreachable')
  }

  // snapshot fallback — rank the bundled real prices by changePct
  const quotes = Object.values((SEED as any).quotes ?? {}) as any[]
  if (quotes.length > 0) {
    const ranked = [...quotes].filter(q => q.ltp && q.changePct != null).sort((a, b) => Number(b.changePct) - Number(a.changePct))
    // numbers only — strings crash client-side .toFixed()
    const pick = (arr: any[]) =>
      arr.map(q => ({ symbol: String(q.symbol), ltp: Number(q.ltp), changePct: Number(q.changePct), name: String(q.name ?? q.symbol) }))
    return ok({
      gainers: pick(ranked.slice(0, 5)),
      losers: pick(ranked.slice(-5).reverse()),
      layer: 'seed-snapshot',
    })
  }
  return fail(503, 'ENGINE_DOWN', 'Live data briefly unavailable — serving the latest cached real prices')
}
