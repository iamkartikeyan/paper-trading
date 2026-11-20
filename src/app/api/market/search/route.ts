import { NextRequest } from 'next/server'
import { ok } from '@/lib/server/api-helpers'
import { searchSymbols } from '@/lib/server/market-data'

/** GET /api/market/search?q= — real provider search (NSE/BSE/US). */
export async function GET(req: NextRequest) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim()
  if (q.length < 1) return ok({ results: [] })
  try {
    const results = await searchSymbols(q)
    return ok({ results: results.slice(0, 12) })
  } catch {
    return ok({ results: [], error: 'Search provider unreachable' })
  }
}
