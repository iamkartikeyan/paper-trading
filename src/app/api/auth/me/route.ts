import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, requireAuth } from '@/lib/server/api-helpers'

export async function GET(req: NextRequest) {
  const auth = requireAuth(req)
  if ('response' in auth) return auth.response
  const user = await db.user.findUnique({
    where: { id: auth.claims.sub },
    include: { portfolios: { select: { id: true, name: true, cashBalance: true, realizedPnl: true } } },
  })
  if (!user) return fail(404, 'NOT_FOUND', 'User not found')
  return ok({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      avatarUrl: user.avatarUrl,
      isVerified: user.isVerified,
      createdAt: user.createdAt,
    },
    portfolios: user.portfolios,
  })
}
