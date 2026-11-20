import { NextRequest, NextResponse } from 'next/server'
import net from 'node:net'

/**
 * Deployment diagnostics — reports which runtime serves this request and what
 * it can reach. Never returns secrets (hosts only, no passwords/tokens).
 */
export const dynamic = 'force-dynamic'

function tcpProbe(host: string, port: number, timeout = 3000): Promise<string> {
  return new Promise(resolve => {
    const s = new net.Socket()
    const done = (r: string) => { try { s.destroy() } catch {} ; resolve(r) }
    s.setTimeout(timeout)
    s.once('connect', () => done('CONNECTED'))
    s.once('timeout', () => done('TIMEOUT'))
    s.once('error', e => done('FAIL:' + (e as Error).message.slice(0, 60)))
    s.connect(port, host)
  })
}

async function httpProbe(url: string, timeout = 3000): Promise<string> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeout) })
    return `HTTP_${r.status}`
  } catch (e) {
    return 'FAIL:' + (e as Error).message.slice(0, 60)
  }
}

function hostOf(url: string | undefined): string | null {
  if (!url) return null
  try { return new URL(url).host } catch { return '(unparsable)' }
}

export async function GET(req: NextRequest) {
  const dbUrl = process.env.DATABASE_URL
  const [tcpSandboxDb, tcpLocalDb, httpSandboxEngine, httpLocalEngine] = await Promise.all([
    tcpProbe('21.0.13.146', 5439),
    tcpProbe('127.0.0.1', 5439),
    httpProbe('http://21.0.13.146:3103/healthz'),
    httpProbe('http://127.0.0.1:3103/healthz'),
  ])
  return NextResponse.json({
    runtime: {
      nodeEnv: process.env.NODE_ENV ?? null,
      host: req.headers.get('host'),
      cwd: process.cwd(),
    },
    env: {
      databaseUrlHost: hostOf(dbUrl),
      directUrlHost: hostOf(process.env.DIRECT_URL),
      engineInternalUrl: hostOf(process.env.ENGINE_INTERNAL_URL) ?? '(default 127.0.0.1:3103)',
      hasJwtSecret: !!process.env.JWT_SECRET,
      hasInternalToken: !!process.env.INTERNAL_API_TOKEN,
    },
    probes: { tcpSandboxDb, tcpLocalDb, httpSandboxEngine, httpLocalEngine },
  })
}
