import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, parseBody, rateLimit, clientIP } from '@/lib/server/api-helpers'
import { randomToken, sendMail } from '@shared/auth-core'

const schema = z.object({ email: z.string().email() })

export async function POST(req: NextRequest) {
  if (!(await rateLimit(`forgot:${clientIP(req)}`, 5, 600))) {
    return ok({ ok: true }) // never leak rate-limit state here
  }
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  const user = await db.user.findUnique({ where: { email: parsed.data.email.toLowerCase().trim() } })
  if (!user) return ok({ ok: true, message: 'If the account exists, a reset link has been sent' })

  const resetToken = randomToken(24)
  await db.user.update({
    where: { id: user.id },
    data: { resetToken, resetTokenExpires: new Date(Date.now() + 60 * 60 * 1000) },
  })
  const base = process.env.APP_URL ?? new URL(req.url).origin
  const resetUrl = `${base}/#/reset-password?token=${resetToken}`
  const mail = await sendMail({
    to: user.email,
    subject: 'Reset your TradeSim Pro password',
    body: `Reset your password (valid 1 hour):\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
  })
  return ok({
    ok: true,
    message: 'If the account exists, a reset link has been sent',
    ...(mail.transport === 'console' ? { devResetUrl: resetUrl } : {}),
  })
}
