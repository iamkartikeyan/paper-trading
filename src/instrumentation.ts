/**
 * Next.js instrumentation — runs once per server boot in each runtime.
 * Node-only work (engine health + spawn, news scheduler) lives here.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureTradingEngine } = await import('@/lib/instrumentation-node')
    await ensureTradingEngine()
    // hourly real-news auto-fetch (Finnhub API + Google News RSS)
    const { ensureNewsScheduler } = await import('@/lib/server/news')
    ensureNewsScheduler()
  }
}
