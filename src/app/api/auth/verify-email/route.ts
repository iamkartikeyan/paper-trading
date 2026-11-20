import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, fail } from '@/lib/server/api-helpers'

/** GET /api/auth/verify-email?token=… (also accepts POST { token }) */
export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get('token')
  if (!token) return fail(400, 'MISSING_TOKEN', 'Verification token required')
  const user = await db.user.findFirst({ where: { verificationToken: token } })
  if (!user) return fail(400, 'INVALID_TOKEN', 'This verification link is invalid or already used')
  if (!user.isVerified) {
    await db.user.update({ where: { id: user.id }, data: { isVerified: true, verificationToken: null } })
  }
  return ok({ ok: true, email: user.email, message: 'Email verified — sign in to start trading' })
}

export async function POST(req: NextRequest) {
  return GET(req)
}
