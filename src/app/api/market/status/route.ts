import { NextRequest } from 'next/server'
import { ok } from '@/lib/server/api-helpers'
import { getMarketStatus } from '@shared/market-hours'
import { engineStatus, EngineUnavailableError } from '@/lib/server/internal-client'

/** GET /api/market/status — market phase (IST) + engine data quality. */
export async function GET(req: NextRequest) {
  const status = getMarketStatus()
  let engine: Record<string, any> | null = null
  try {
    engine = await engineStatus()
  } catch (err) {
    if (!(err instanceof EngineUnavailableError)) throw err
  }
  return ok({
    market: { open: status.isOpen, phase: status.phase, istTime: status.istTime, istDate: status.istDate },
    engine: engine
      ? {
          quality: engine.quality,
          lastTickAt: engine.lastTickAt,
          tickCount: engine.tickCount,
          wsClients: engine.wsClients,
          activeSymbols: engine.activeSymbolCount,
          provider: engine.provider,
          uptimeSec: engine.uptimeSec,
          // multi-provider resolver health (angel / yahoo / sim / disk layers)
          resolver: engine.resolver ?? null,
        }
      : null,
  })
}
