import { PrismaClient } from '@prisma/client'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Heal stale datasource env: some shells still export the legacy SQLite URL
 * (`file:…/custom.db`) from before the Supabase migration. Next.js gives
 * process.env precedence over .env, so a stale inherited value would break
 * the PostgreSQL datasource at runtime. If DATABASE_URL / DIRECT_URL are
 * absent or file: URLs, re-read the real Postgres URL from the project .env.
 */
function healDatasourceUrl(varName: 'DATABASE_URL' | 'DIRECT_URL'): void {
  const current = process.env[varName]
  const valid = !!current && (current.startsWith('postgresql://') || current.startsWith('postgres://'))
  if (valid) return
  try {
    const raw = readFileSync(join(process.cwd(), '.env'), 'utf8')
    for (const line of raw.split('\n')) {
      const m = line.match(new RegExp(`^${varName}=postgres(ql)?://\\S+`))
      if (m) {
        let host = '(local)'
        try {
          host = new URL(m[0].slice(varName.length + 1)).host
        } catch {
          /* keep placeholder */
        }
        console.warn(`[db] healed stale ${varName} → postgres@${host}`)
        process.env[varName] = m[0].slice(varName.length + 1)
        return
      }
    }
  } catch {
    /* no .env file — nothing to heal from */
  }
}

healDatasourceUrl('DATABASE_URL')
healDatasourceUrl('DIRECT_URL')

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error', 'warn'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
