import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, requireAdmin } from '@/lib/server/api-helpers'
import { engineStatus, EngineUnavailableError } from '@/lib/server/internal-client'
import { getMarketStatus } from '@shared/market-hours'
import { getCache } from '@shared/cache'

/** GET /api/admin/health — system health: provider, engine, ws clients, data volume. */
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if ('response' in auth) return auth.response

  let engine: Record<string, any> | null = null
  try {
    engine = await engineStatus()
  } catch {
    engine = null
  }

  const [users, portfolios, orders, trades, ohlcv, snapshots, watchlists, newsItems] = await Promise.all([
    db.user.count(),
    db.portfolio.count(),
    db.order.count(),
    db.trade.count(),
    db.ohlcvData.count(),
    db.portfolioSnapshot.count(),
    db.watchlist.count(),
    db.newsCache.count(),
  ])

  const status = getMarketStatus()
  return ok({
    market: { open: status.isOpen, phase: status.phase, istTime: status.istTime, istDate: status.istDate },
    engine: engine
      ? {
          quality: engine.quality,
          provider: engine.provider,
          lastTickAt: engine.lastTickAt,
          tickCount: engine.tickCount,
          requestCount: engine.requestCount,
          consecutiveFailures: engine.consecutiveFailures,
          lastError: engine.lastError,
          wsClients: engine.wsClients,
          activeSymbols: engine.activeSymbolCount,
          activeSymbolList: (engine.activeSymbols as string[]).slice(0, 130),
          uptimeSec: engine.uptimeSec,
          pollIntervalMs: engine.pollIntervalMs,
        }
      : null,
    db: { users, portfolios, orders, trades, ohlcv, snapshots, watchlists, newsItems },
    cache: { type: process.env.REDIS_URL ? 'redis' : 'memory' },
  })
}
