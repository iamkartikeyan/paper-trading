import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, parseBody, rateLimit, clientIP } from '@/lib/server/api-helpers'
import { verifyPassword, signAccessToken, generateRefreshToken } from '@shared/auth-core'

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export async function POST(req: NextRequest) {
  if (!(await rateLimit(`login:${clientIP(req)}`, 20, 300))) {
    return fail(429, 'RATE_LIMITED', 'Too many login attempts — try again shortly')
  }
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  const { email, password } = parsed.data

  const user = await db.user.findUnique({ where: { email: email.toLowerCase().trim() } })
  if (!user || !user.passwordHash) return fail(401, 'INVALID_CREDENTIALS', 'Incorrect email or password')
  if (!(await verifyPassword(password, user.passwordHash))) {
    return fail(401, 'INVALID_CREDENTIALS', 'Incorrect email or password')
  }
  if (!user.isVerified) {
    return fail(403, 'EMAIL_NOT_VERIFIED', 'Verify your email before signing in — check your inbox')
  }

  const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role, name: user.name })
  const refresh = generateRefreshToken()
  await db.refreshToken.create({ data: { userId: user.id, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt } })

  return ok({
    accessToken,
    refreshToken: refresh.token,
    user: { id: user.id, email: user.email, name: user.name, role: user.role, avatarUrl: user.avatarUrl },
  })
}
