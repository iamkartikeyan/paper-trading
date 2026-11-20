import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, parseBody, rateLimit, clientIP } from '@/lib/server/api-helpers'
import { randomToken, sendMail } from '@shared/auth-core'

const schema = z.object({ email: z.string().email() })

export async function POST(req: NextRequest) {
  if (!(await rateLimit(`resend:${clientIP(req)}`, 5, 600))) {
    return fail(429, 'RATE_LIMITED', 'Too many requests — try again later')
  }
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  const user = await db.user.findUnique({ where: { email: parsed.data.email.toLowerCase().trim() } })
  // do not reveal whether the account exists
  if (!user || user.isVerified) return ok({ ok: true, message: 'If the account exists and is unverified, a new link has been sent' })

  const verificationToken = randomToken(24)
  await db.user.update({ where: { id: user.id }, data: { verificationToken } })
  const base = process.env.APP_URL ?? new URL(req.url).origin
  const verifyUrl = `${base}/#/verify-email?token=${verificationToken}`
  const mail = await sendMail({
    to: user.email,
    subject: 'Verify your TradeSim Pro account',
    body: `Verify your email:\n${verifyUrl}`,
  })
  return ok({
    ok: true,
    message: 'If the account exists and is unverified, a new link has been sent',
    ...(mail.transport === 'console' ? { devVerifyUrl: verifyUrl } : {}),
  })
}
