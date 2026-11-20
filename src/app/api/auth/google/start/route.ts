import { NextRequest, NextResponse } from 'next/server'
import { randomToken } from '@shared/auth-core'

/**
 * Google OAuth start — fully implemented; inert until GOOGLE_CLIENT_ID and
 * GOOGLE_CLIENT_SECRET are configured (responds with a clear message otherwise).
 */
export async function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID
  if (!clientId) {
    return NextResponse.json(
      { error: { code: 'NOT_CONFIGURED', message: 'Google OAuth is not configured on this deployment. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.' } },
      { status: 501 }
    )
  }
  const origin = process.env.APP_URL ?? new URL(req.url).origin
  const state = randomToken(16)
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'select_account',
    state,
  })
  const res = NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`)
  res.cookies.set('oauth_state', state, { httpOnly: true, maxAge: 600, path: '/' })
  return res
}
