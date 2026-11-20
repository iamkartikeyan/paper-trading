/**
 * API helpers — auth guard, zod parsing, JSON responses, rate limiting.
 */
import { NextRequest, NextResponse } from 'next/server'
import { verifyAccessToken, type AccessClaims } from '@shared/auth-core'
import { getCache } from '@shared/cache'
import { db } from '@/lib/db'

export function ok<T>(data: T, init?: number): NextResponse {
  return NextResponse.json(data as any, { status: init ?? 200 })
}

export function fail(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status })
}

export function getBearer(req: NextRequest): string | null {
  const h = req.headers.get('authorization') ?? ''
  return h.startsWith('Bearer ') ? h.slice(7) : null
}

export function authUser(req: NextRequest): AccessClaims | null {
  const token = getBearer(req)
  if (!token) return null
  return verifyAccessToken(token)
}

export function requireAuth(req: NextRequest): { claims: AccessClaims } | { response: NextResponse } {
  const claims = authUser(req)
  if (!claims) return { response: fail(401, 'UNAUTHORIZED', 'Sign in to continue') }
  return { claims }
}

export async function requireAdmin(req: NextRequest): Promise<{ claims: AccessClaims } | { response: NextResponse }> {
  const r = requireAuth(req)
  if ('response' in r) return r
  const user = await db.user.findUnique({ where: { id: r.claims.sub } })
  if (!user || user.role !== 'ADMIN') return { response: fail(403, 'FORBIDDEN', 'Admin access required') }
  return r
}

/** Simple per-IP rate limit (memory/redis cache). */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  const cache = getCache()
  const n = await cache.incr(`rl:${key}`, windowSec)
  return n <= limit
}

export function clientIP(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip') ?? 'local'
}

export async function parseBody<T>(req: NextRequest, schema: { safeParse: (x: unknown) => { success: boolean; data?: T; error?: { issues: Array<{ message: string }> } } }): Promise<{ data: T } | { response: NextResponse }> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return { response: fail(400, 'BAD_JSON', 'Request body must be valid JSON') }
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const msg = parsed.error?.issues?.[0]?.message ?? 'Invalid request'
    return { response: fail(400, 'VALIDATION', msg) }
  }
  return { data: parsed.data as T }
}
