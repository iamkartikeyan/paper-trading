import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail, rateLimit, clientIP } from '@/lib/server/api-helpers'
import { signAccessToken, generateRefreshToken } from '@shared/auth-core'

const DEMO_EMAIL = 'demo@tradesim.pro'
const INITIAL_CASH = '1000000' // ₹10,00,000 virtual capital

// One-click demo access: instant session on a shared demo account.
// POST /api/auth/demo — no credentials required.
export async function POST(req: NextRequest) {
  try {
    if (!(await rateLimit(`demo:${clientIP(req)}`, 30, 300))) {
      return fail(429, 'RATE_LIMITED', 'Too many demo logins — try again in a few minutes')
    }

    // Provision the demo account on first use; reuse it afterwards (no duplicate cash).
    let user = await db.user.findUnique({
      where: { email: DEMO_EMAIL },
      include: { portfolios: true },
    })

    if (!user) {
      user = await db.user.create({
        data: {
          email: DEMO_EMAIL,
          name: 'Demo Trader',
          passwordHash: null,
          isVerified: true,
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
      await db.ledgerEntry.create({
        data: {
          portfolioId: portfolio.id,
          type: 'CASH_CREDIT',
          amount: INITIAL_CASH,
          referenceType: 'SIGNUP',
          description: 'Initial virtual capital allocation (demo account)',
        },
      })
      await db.portfolioSnapshot.create({
        data: { portfolioId: portfolio.id, timestamp: new Date(), totalValue: INITIAL_CASH, cash: INITIAL_CASH, invested: '0' },
      })
      const { NSE_UNIVERSE } = await import('@shared/universe')
      const wl = await db.watchlist.create({ data: { userId: user.id, name: 'My Watchlist' } })
      await db.watchlistItem.createMany({
        data: NSE_UNIVERSE.slice(0, 12).map((symbol, i) => ({ watchlistId: wl.id, symbol, position: i })),
      })
    }

    const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role, name: user.name })
    const refresh = generateRefreshToken()
    await db.refreshToken.create({ data: { userId: user.id, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt } })

    return ok({
      accessToken,
      refreshToken: refresh.token,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, avatarUrl: user.avatarUrl },
      demo: true,
    })
  } catch (err) {
    console.error('[POST /api/auth/demo]', err)
    return fail(503, 'DB_UNAVAILABLE', 'Database connection failed — verify DATABASE_URL points to a reachable Postgres instance')
  }
}
