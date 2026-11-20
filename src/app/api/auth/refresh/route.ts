import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, parseBody } from '@/lib/server/api-helpers'
import { signAccessToken, generateRefreshToken, hashToken } from '@shared/auth-core'

const schema = z.object({ refreshToken: z.string().min(10) })

export async function POST(req: NextRequest) {
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response

  const tokenHash = hashToken(parsed.data.refreshToken)
  const row = await db.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } })
  if (!row || row.revokedAt || row.expiresAt < new Date()) {
    return fail(401, 'INVALID_REFRESH', 'Session expired — sign in again')
  }

  // rotate: revoke old, issue new pair
  await db.refreshToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } })
  const accessToken = signAccessToken({ sub: row.user.id, email: row.user.email, role: row.user.role, name: row.user.name })
  const refresh = generateRefreshToken()
  await db.refreshToken.create({ data: { userId: row.user.id, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt } })

  return ok({
    accessToken,
    refreshToken: refresh.token,
    user: { id: row.user.id, email: row.user.email, name: row.user.name, role: row.user.role, avatarUrl: row.user.avatarUrl },
  })
}
