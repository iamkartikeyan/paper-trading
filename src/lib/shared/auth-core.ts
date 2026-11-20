/**
 * Auth core — shared by the Next.js API and the engine service (WS auth).
 * JWT access (15m) + rotating refresh (7d), bcrypt hashing.
 */
import jwt from 'jsonwebtoken'
import crypto from 'crypto'

const ACCESS_TTL_S = 15 * 60
const REFRESH_TTL_S = 7 * 24 * 60 * 60

export interface AccessClaims {
  sub: string
  email: string
  role: 'USER' | 'ADMIN'
  name: string
  type: 'access'
}

function secret(): string {
  const s = process.env.JWT_SECRET
  if (!s) throw new Error('JWT_SECRET is not configured')
  return s
}

export function signAccessToken(claims: Omit<AccessClaims, 'type'>): string {
  return jwt.sign({ ...claims, type: 'access' }, secret(), { expiresIn: ACCESS_TTL_S })
}

export function verifyAccessToken(token: string): AccessClaims | null {
  try {
    const claims = jwt.verify(token, secret()) as AccessClaims
    if (claims.type !== 'access') return null
    return claims
  } catch {
    return null
  }
}

export function generateRefreshToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = crypto.randomBytes(48).toString('base64url')
  return { token, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + REFRESH_TTL_S * 1000) }
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', secret()).update(token).digest('hex')
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url')
}

export const AUTH_CONSTANTS = { ACCESS_TTL_S, REFRESH_TTL_S }

/** bcryptjs is used via dynamic import to keep this module light in edge contexts. */
export async function hashPassword(password: string): Promise<string> {
  const bcrypt = await import('bcryptjs')
  return bcrypt.default.hash(password, 10)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const bcrypt = await import('bcryptjs')
  return bcrypt.default.compare(password, hash)
}

/**
 * Email transport abstraction:
 *  - EMAIL_TRANSPORT=console (default, sandbox): logs the message.
 *  - EMAIL_TRANSPORT=smtp: sends via nodemailer (SMTP_URL) in production.
 */
export interface MailMessage {
  to: string
  subject: string
  body: string
}

export async function sendMail(msg: MailMessage): Promise<{ delivered: boolean; transport: string; previewUrl?: string }> {
  const transport = process.env.EMAIL_TRANSPORT ?? 'console'
  if (transport === 'smtp' && process.env.SMTP_URL) {
    try {
      const nodemailer = await import('nodemailer').catch(() => null)
      if (nodemailer) {
            const mk = (nodemailer as any).default?.createTransport ?? (nodemailer as any).createTransport
        const mailer = mk(process.env.SMTP_URL)
        await mailer.sendMail({ from: process.env.SMTP_FROM ?? 'TradeSim Pro <no-reply@tradesim.pro>', ...msg })
        return { delivered: true, transport: 'smtp' }
      }
    } catch {
      // fall through to console
    }
  }
  console.log(`[mail:console] to=${msg.to} subject="${msg.subject}"\n${msg.body}`)
  return { delivered: false, transport: 'console' }
}
