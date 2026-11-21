/**
 * Next.js instrumentation — runs once per server boot in each runtime.
 * Node-only work (engine health + spawn, news scheduler) lives here.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Self-hosted DB fallback MUST run first: it rewrites DATABASE_URL to a
    // reachable postgres before any PrismaClient is constructed (fixes the
    // recurring 500 on auth routes in preview deployments).
    const { ensureEmbeddedDb } = await import('@/lib/server/embedded-db')
    try {
      await ensureEmbeddedDb()
    } catch (err) {
      console.warn(
        '[instrumentation] embedded-db bootstrap failed:',
        err instanceof Error ? err.message : err,
      )
    }
    const { ensureTradingEngine } = await import('@/lib/instrumentation-node')
    await ensureTradingEngine()
    // hourly real-news auto-fetch (Finnhub API + Google News RSS)
    const { ensureNewsScheduler } = await import('@/lib/server/news')
    ensureNewsScheduler()
  }
}
