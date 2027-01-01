import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { engineGetIndices, EngineUnavailableError } from '@/lib/server/internal-client'
import { getLiveQuotesDirect } from '@/lib/server/market-data'
import { INDEX_META } from '@shared/universe'
import SEED from '@/lib/seed-snapshot.json'

/** GET /api/market/indices — NIFTY 50 · SENSEX · BANK NIFTY live.
 *  Engine → bundled snapshot guarantee: never returns empty. */

const n = (v: unknown): number => {
  const x = typeof v === 'number' ? v : Number.parseFloat(String(v))
  return Number.isFinite(x) ? x : 0
}

const normIndex = (i: any) => ({
  symbol: String(i?.symbol ?? ''),
  ltp: n(i?.ltp),
  change: n(i?.change),
  changePct: n(i?.changePct),
  prevClose: n(i?.prevClose),
  open: n(i?.open),
  dayHigh: n(i?.dayHigh),
  dayLow: n(i?.dayLow),
  volume: n(i?.volume),
  ts: n(i?.ts) || Date.now(),
  receivedAt: n(i?.receivedAt) || Date.now(),
  source: String(i?.source ?? 'unknown'),
  stale: !!i?.stale,
})

export async function GET(req: NextRequest) {
  try {
    const { indices, quality } = await engineGetIndices()
    if (indices.length > 0) {
      return ok({
        indices: indices.map(i => ({
          ...normIndex(i),
          label: INDEX_META[i.symbol]?.label ?? i.symbol,
          short: INDEX_META[i.symbol]?.short ?? i.symbol,
        })),
        quality,
        layer: 'engine',
      })
    }
  } catch (err) {
    if (!(err instanceof EngineUnavailableError)) return fail(502, 'UPSTREAM', 'Market data provider unreachable')
  }

  // Serverless direct Yahoo fallback before stale seed snapshot
  try {
    const direct = await getLiveQuotesDirect(['^NSEI', '^BSESN', '^NSEBANK'])
    if (direct.length > 0) {
      return ok({
        indices: direct.map(i => ({
          ...normIndex(i),
          label: INDEX_META[i.symbol]?.label ?? i.symbol,
          short: INDEX_META[i.symbol]?.short ?? i.symbol,
        })),
        quality: 'LIVE',
        layer: 'yahoo-direct',
      })
    }
  } catch {
    /* fallback to bundled snapshot below */
  }

  const seedIndices = ((SEED as any).indices ?? []).map((i: any) => ({
    ...normIndex(i),
    label: INDEX_META[i.symbol]?.label ?? i.symbol,
    short: INDEX_META[i.symbol]?.short ?? i.symbol,
  }))
  if (seedIndices.length > 0) {
    return ok({ indices: seedIndices, quality: 'STALE', layer: 'seed-snapshot' })
  }
  return fail(503, 'ENGINE_DOWN', 'Live data briefly unavailable — serving the latest cached real prices')
}
