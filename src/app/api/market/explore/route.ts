import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import {
  marketMovers, sectorPerformance, marketBreadth, indexQuotes, simQuotes, liveQuote, fiftyTwoWeek,
} from '@shared/sim'
import { NSE_COMPANIES, ETF_LIST, COMPANY_MAP } from '@shared/instruments-data'

export const dynamic = 'force-dynamic'

/**
 * GET /api/market/explore — the entire market snapshot for the Markets section:
 * movers, sectors, breadth, indices, 52w extremes, heatmap, ETFs, global markets.
 */
export async function GET(req: NextRequest) {
  try {
    const now = Date.now()
    const gainers = marketMovers(now, 'GAINERS')
    const losers = marketMovers(now, 'LOSERS')
    const active = marketMovers(now, 'ACTIVE')
    const byValue = marketMovers(now, 'VALUE')
    const sectors = sectorPerformance(now)
    const breadth = marketBreadth(now)
    const indices = indexQuotes(now)

    // 52-week extremes
    const with52 = NSE_COMPANIES.map(c => {
      const q = liveQuote(c.symbol, now)
      const w = fiftyTwoWeek(c.symbol, now)
      return { symbol: c.symbol, name: c.name, sector: c.sector, ltp: Math.round(q.ltp * 100) / 100, changePct: Math.round(q.changePct * 100) / 100, high52: w.high, low52: w.low, pctFromHigh: Math.round(((q.ltp - w.high) / w.high) * 10000) / 100 }
    })
    const nearHigh = with52.filter(s => s.pctFromHigh > -3).sort((a, b) => b.pctFromHigh - a.pctFromHigh).slice(0, 10)
    const nearLow = with52.slice().sort((a, b) => a.pctFromHigh - b.pctFromHigh).slice(0, 10)

    // heatmap: all stocks with day change for treemap
    const heatmap = marketMovers(now).map(m => ({ symbol: m.symbol, name: m.name, sector: m.sector, changePct: m.changePct, ltp: m.ltp, mcapCr: m.mcapCr }))

    // ETF list with live prices
    const etfs = ETF_LIST.map(e => {
      const q = liveQuote(e.symbol, now)
      return { symbol: e.symbol, name: e.name, category: e.category, tracks: e.tracks, aumCr: e.aumCr, expenseRatio: e.expenseRatio, ltp: Math.round(q.ltp * 100) / 100, changePct: Math.round(q.changePct * 100) / 100, volume: q.volume }
    })

    // US stocks
    const usStocks = simQuotes(['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'AMD', 'NFLX', 'JPM'], now).map(q => ({
      symbol: q.symbol, name: q.name ?? q.symbol, ltp: q.ltp, changePct: q.changePct, currency: 'USD',
    }))

    // market-cap buckets
    const buckets = (['LARGE', 'MID', 'SMALL'] as const).map(cls => ({
      class: cls,
      stocks: with52
        .filter(s => COMPANY_MAP.get(s.symbol)?.mcapClass === cls)
        .sort((a, b) => b.changePct - a.changePct)
        .slice(0, 12),
    }))

    return ok({ gainers, losers, active, byValue, sectors, breadth, indices, nearHigh, nearLow, heatmap, etfs, usStocks, buckets, generatedAt: now })
  } catch (err) {
    return fail(502, 'MARKET_DATA', 'Could not load market snapshot')
  }
}
