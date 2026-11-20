import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, parseBody } from '@/lib/server/api-helpers'
import { hashToken } from '@shared/auth-core'

const schema = z.object({ refreshToken: z.string().min(10).optional() })

export async function POST(req: NextRequest) {
  const parsed = await parseBody(req, schema)
  if ('response' in parsed) return parsed.response
  if (parsed.data.refreshToken) {
    await db.refreshToken.updateMany({
      where: { tokenHash: hashToken(parsed.data.refreshToken) },
      data: { revokedAt: new Date() },
    })
  }
  return ok({ ok: true })
}
