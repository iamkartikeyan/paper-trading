import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { signAccessToken, generateRefreshToken } from '@shared/auth-core'

const INITIAL_CASH = '1000000'

export async function GET(req: NextRequest) {
  const origin = process.env.APP_URL ?? new URL(req.url).origin
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const cookieState = req.cookies.get('oauth_state')?.value

  if (!code || !state || !cookieState || state !== cookieState) {
    return NextResponse.redirect(`${origin}/#/login?error=oauth_state`)
  }

  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) return NextResponse.redirect(`${origin}/#/login?error=oauth_not_configured`)

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    })
    const tokens = (await tokenRes.json()) as { access_token?: string }
    if (!tokens.access_token) return NextResponse.redirect(`${origin}/#/login?error=oauth_token`)

    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
    const info = (await infoRes.json()) as { sub: string; email: string; name?: string; picture?: string; email_verified?: boolean }
    if (!info.email) return NextResponse.redirect(`${origin}/#/login?error=oauth_profile`)

    let user = await db.user.findUnique({ where: { email: info.email.toLowerCase() }, include: { portfolios: true } })
    if (!user) {
      user = await db.user.create({
        data: {
          email: info.email.toLowerCase(),
          name: info.name ?? info.email.split('@')[0],
          googleId: info.sub,
          avatarUrl: info.picture,
          isVerified: true, // Google-verified email
          portfolios: { create: { name: 'Main Portfolio', cashBalance: INITIAL_CASH, realizedPnl: '0' } },
        },
        include: { portfolios: true },
      })
      await db.ledgerEntry.create({
        data: { portfolioId: user.portfolios[0].id, type: 'CASH_CREDIT', amount: INITIAL_CASH, referenceType: 'SIGNUP', description: 'Initial virtual capital allocation' },
      })
      await db.portfolioSnapshot.create({
        data: { portfolioId: user.portfolios[0].id, timestamp: new Date(), totalValue: INITIAL_CASH, cash: INITIAL_CASH, invested: '0' },
      })
    } else if (!user.googleId) {
      await db.user.update({ where: { id: user.id }, data: { googleId: info.sub, avatarUrl: user.avatarUrl ?? info.picture } })
    }

    const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role, name: user.name })
    const refresh = generateRefreshToken()
    await db.refreshToken.create({ data: { userId: user.id, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt } })

    // hand tokens to the SPA via the URL hash (never a query string)
    const redirect = NextResponse.redirect(`${origin}/#/oauth-callback?access=${accessToken}&refresh=${refresh.token}`)
    redirect.cookies.delete('oauth_state')
    return redirect
  } catch {
    return NextResponse.redirect(`${origin}/#/login?error=oauth_failed`)
  }
}
