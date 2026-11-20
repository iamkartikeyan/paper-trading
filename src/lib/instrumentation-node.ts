/**
 * Node-only instrumentation logic (imported from src/instrumentation.ts when
 * NEXT_RUNTIME === 'nodejs'). Guarantees the trading-engine mini-service is
 * alive in every environment — spawns it detached if the port isn't healthy.
 */
export async function ensureTradingEngine(): Promise<void> {
  if (process.env.TS_SKIP_ENGINE_SPAWN === '1') return

  const port = Number(process.env.ENGINE_INTERNAL_PORT ?? 3103)
  const healthy = await probe(port).catch(() => false)
  if (healthy) {
    console.log('[instrumentation] trading-engine already healthy — not spawning')
    return
  }

  try {
    const { spawn } = await import('node:child_process')
    const path = await import('node:path')
    const fs = await import('node:fs')
    // cwd differs between dev (project root) and standalone prod (.next/standalone)
    const candidates = [
      path.join(process.cwd(), 'mini-services', 'trading-engine'),
      path.join(process.cwd(), '..', 'mini-services', 'trading-engine'),
      path.join(process.cwd(), '..', '..', 'mini-services', 'trading-engine'),
    ]
    const engineDir = candidates.find(c => fs.existsSync(path.join(c, 'index.ts')))
    if (!engineDir) {
      console.warn('[instrumentation] trading-engine sources not found near', process.cwd(), '— REST fallback layers will serve prices')
      return
    }
    const child = spawn('bun', ['index.ts'], {
      cwd: engineDir,
      env: { ...process.env, TS_SKIP_ENGINE_SPAWN: '1' },
      detached: true,
      stdio: 'ignore',
    })
    child.unref()
    console.log(`[instrumentation] spawned trading-engine (pid ${child.pid}) — waiting for health…`)
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1000))
      if (await probe(port).catch(() => false)) {
        console.log('[instrumentation] trading-engine healthy after', i + 1, 's')
        return
      }
    }
    console.warn('[instrumentation] engine not healthy in 30s — REST fallback will serve cached/snapshot prices')
  } catch (err) {
    console.warn('[instrumentation] engine spawn failed:', err instanceof Error ? err.message : err)
  }
}

async function probe(port: number): Promise<boolean> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 2000)
  try {
    const res = await fetch(`http://127.0.0.1:${port}/internal/status`, {
      headers: { 'X-Internal-Token': process.env.INTERNAL_API_TOKEN ?? 'tsim_internal_7k2m9x4q' },
      signal: controller.signal,
    })
    return res.ok
  } finally {
    clearTimeout(t)
  }
}
