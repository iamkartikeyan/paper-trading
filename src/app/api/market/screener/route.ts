import { NextRequest } from 'next/server'
import { ok } from '@/lib/server/api-helpers'
import { liveQuote, fiftyTwoWeek, technicals, financials } from '@shared/sim'
import { NSE_COMPANIES } from '@shared/instruments-data'

export const dynamic = 'force-dynamic'

/**
 * GET /api/market/screener — one row per NSE stock with fundamentals +
 * technicals so the screener can filter client-side instantly.
 */
export async function GET(_req: NextRequest) {
  const now = Date.now()
  const rows = NSE_COMPANIES.map(c => {
    const q = liveQuote(c.symbol, now)
    const w = fiftyTwoWeek(c.symbol, now)
    const t = technicals(c.symbol, now)
    const fin = financials(c.symbol, now)
    return {
      symbol: c.symbol,
      name: c.name,
      sector: c.sector,
      industry: c.industry,
      mcapClass: c.mcapClass,
      mcapCr: c.mcapCr,
      ltp: Math.round(q.ltp * 100) / 100,
      changePct: Math.round(q.changePct * 100) / 100,
      volume: q.volume,
      pe: c.pe,
      pb: c.pb,
      roe: fin?.ratios?.roe ?? null,
      roce: fin?.ratios?.roce ?? null,
      eps: fin?.ratios?.eps ?? null,
      debtToEquity: fin?.ratios?.debtToEquity ?? null,
      dividendYield: c.divYield,
      rsi: t?.rsi ?? null,
      signal: t?.signal ?? null,
      trend: t?.trend ?? null,
      above52HighPct: w.high > 0 ? Math.round((q.ltp / w.high - 1) * 10000) / 100 : null,
      above52LowPct: w.low > 0 ? Math.round((q.ltp / w.low - 1) * 10000) / 100 : null,
      isNifty50: c.isNifty50,
    }
  })
  return ok({ rows, updatedAt: now })
}
