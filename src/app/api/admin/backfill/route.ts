import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ok, fail, requireAdmin, parseBody } from '@/lib/server/api-helpers'
import { engineBackfill } from '@/lib/server/internal-client'

const schema = z.object({ symbol: z.string().min(1).max(20).optional(), timeframe: z.enum(['1m', '5m', '15m', '30m', '1H', '1D', '1W', '1M']).optional() })

/** POST /api/admin/backfill — manual historical backfill trigger. */
export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req)
  if ('response' in auth) return auth.response
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  try {
    const result = await engineBackfill(parsed.data.symbol?.toUpperCase(), parsed.data.timeframe)
    return ok(result ?? { ok: true })
  } catch {
    return fail(503, 'ENGINE_DOWN', 'Trading engine unavailable — cannot backfill right now')
  }
}
