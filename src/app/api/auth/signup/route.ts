import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, parseBody, rateLimit, clientIP } from '@/lib/server/api-helpers'
import { hashPassword, randomToken, sendMail } from '@shared/auth-core'

const schema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(60),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
})

const INITIAL_CASH = '1000000' // ₹10,00,000 virtual capital

export async function POST(req: NextRequest) {
  if (!(await rateLimit(`signup:${clientIP(req)}`, 10, 600))) {
    return fail(429, 'RATE_LIMITED', 'Too many signup attempts — try again in a few minutes')
  }
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  const { name, email, password } = parsed.data
  const emailNorm = email.toLowerCase().trim()

  const existing = await db.user.findUnique({ where: { email: emailNorm } })
  if (existing) return fail(409, 'EMAIL_TAKEN', 'An account with this email already exists')

  const passwordHash = await hashPassword(password)
  const verificationToken = randomToken(24)

  const user = await db.user.create({
    data: {
      email: emailNorm,
      name: name.trim(),
      passwordHash,
      verificationToken,
      portfolios: {
        create: {
          name: 'Main Portfolio',
          cashBalance: INITIAL_CASH,
          realizedPnl: '0',
        },
      },
    },
    include: { portfolios: true },
  })

  const portfolio = user.portfolios[0]

  // initial capital ledger entry + first snapshot (true starting state — not market data)
  await db.ledgerEntry.create({
    data: {
      portfolioId: portfolio.id,
      type: 'CASH_CREDIT',
      amount: INITIAL_CASH,
      referenceType: 'SIGNUP',
      description: 'Initial virtual capital allocation',
    },
  })
  await db.portfolioSnapshot.create({
    data: { portfolioId: portfolio.id, timestamp: new Date(), totalValue: INITIAL_CASH, cash: INITIAL_CASH, invested: '0' },
  })
  // default watchlist with liquid NSE names (symbol names only — prices always live)
  const { NSE_UNIVERSE } = await import('@shared/universe')
  const wl = await db.watchlist.create({ data: { userId: user.id, name: 'My Watchlist' } })
  await db.watchlistItem.createMany({
    data: NSE_UNIVERSE.slice(0, 12).map((symbol, i) => ({ watchlistId: wl.id, symbol, position: i })),
  })

  const base = process.env.APP_URL ?? new URL(req.url).origin
  const verifyUrl = `${base}/#/verify-email?token=${verificationToken}`
  const mail = await sendMail({
    to: emailNorm,
    subject: 'Verify your TradeSim Pro account',
    body: `Welcome to TradeSim Pro, ${name}!\n\nVerify your email to activate your ₹10,00,000 virtual portfolio:\n${verifyUrl}\n\nIf you did not sign up, ignore this email.`,
  })

  return ok({
    user: { id: user.id, email: user.email, name: user.name, isVerified: user.isVerified },
    message: 'Account created. Verify your email to start trading.',
    // DEV ONLY: console transport surfaces the link so the sandbox flow is completable
    ...(mail.transport === 'console' ? { devVerifyUrl: verifyUrl } : {}),
  }, 201)
}
