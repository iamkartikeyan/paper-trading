import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, requireAuth, parseBody } from '@/lib/server/api-helpers'
import { engineRefreshSymbols } from '@/lib/server/internal-client'

export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const alerts = await db.priceAlert.findMany({
    where: { userId: auth.claims.sub },
    orderBy: [{ isTriggered: 'asc' }, { createdAt: 'desc' }],
  })
  return ok({ alerts })
}

const createSchema = z.object({
  symbol: z.string().min(1).max(20),
  condition: z.enum(['ABOVE', 'BELOW']),
  price: z.number().positive(),
})

export async function POST(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const parsed = await parseBody(req, createSchema)
  if ('response' in parsed) return parsed.response

  const count = await db.priceAlert.count({ where: { userId: auth.claims.sub, isTriggered: false } })
  if (count >= 25) return fail(409, 'LIMIT', 'Maximum 25 active alerts')

  const alert = await db.priceAlert.create({
    data: {
      userId: auth.claims.sub,
      symbol: parsed.data.symbol.toUpperCase().trim(),
      condition: parsed.data.condition,
      price: String(parsed.data.price),
    },
  })
  engineRefreshSymbols().catch(() => {})
  return ok({ alert }, 201)
}
