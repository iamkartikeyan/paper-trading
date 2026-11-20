import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, parseBody, rateLimit, clientIP } from '@/lib/server/api-helpers'
import { hashPassword } from '@shared/auth-core'

const schema = z.object({
  token: z.string().min(10),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
})

export async function POST(req: NextRequest) {
  if (!(await rateLimit(`reset:${clientIP(req)}`, 10, 600))) return fail(429, 'RATE_LIMITED', 'Too many attempts')
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  const user = await db.user.findFirst({ where: { resetToken: parsed.data.token } })
  if (!user || !user.resetTokenExpires || user.resetTokenExpires < new Date()) {
    return fail(400, 'INVALID_TOKEN', 'This reset link is invalid or has expired')
  }
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(parsed.data.password), resetToken: null, resetTokenExpires: null },
  })
  // revoke all sessions after a password reset
  await db.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } })
  return ok({ ok: true, message: 'Password updated — sign in with your new password' })
}
