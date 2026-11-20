import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import {
  liveQuote, fiftyTwoWeek, financials, shareholding, dividendHistory, corporateActions,
  analystRatings, peers, technicals, simCandles, marketDepth,
} from '@shared/sim'
import { COMPANY_MAP, ETF_MAP } from '@shared/instruments-data'
import { getNewsForSymbol } from '@/lib/server/news'

export const dynamic = 'force-dynamic'

/**
 * GET /api/market/stock/[symbol] — the complete stock detail page payload:
 * quote, company profile, 5y stats, fundamentals, financials, shareholding,
 * dividends, corporate actions, analysts, peers, technicals, depth & news.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol: raw } = await params
    const symbol = decodeURIComponent(raw)
    const company = COMPANY_MAP.get(symbol)
    const etf = ETF_MAP.get(symbol)
    if (!company && !etf) return fail(404, 'NOT_FOUND', `Unknown symbol ${symbol}`)

    const now = Date.now()
    const q = liveQuote(symbol, now)
    const w = fiftyTwoWeek(symbol, now)
    const daily = simCandles(symbol, '1D', now)

    // 5y return, 1y return, 1m return from the daily path
    const ret = (days: number) => {
      const target = daily.length - 1 - days
      if (target < 0) return 0
      return Math.round(((q.ltp - daily[target].close) / daily[target].close) * 10000) / 100
    }

    const fin = financials(symbol, now)
    return ok({
      symbol,
      company: company
        ? {
            name: company.name,
            sector: company.sector,
            industry: company.industry,
            mcapCr: company.mcapCr,
            mcapClass: company.mcapClass,
            promoterPct: company.promoterPct,
            fiiPct: company.fiiPct,
            diiPct: company.diiPct,
            divYield: company.divYield,
            pe: company.pe,
            pb: company.pb,
            isNifty50: company.isNifty50,
          }
        : null,
      etf: etf ? { name: etf.name, category: etf.category, tracks: etf.tracks, aumCr: etf.aumCr, expenseRatio: etf.expenseRatio } : null,
      quote: {
        ltp: Math.round(q.ltp * 100) / 100,
        change: Math.round(q.change * 100) / 100,
        changePct: Math.round(q.changePct * 100) / 100,
        open: Math.round(q.open * 100) / 100,
        dayHigh: Math.round(q.dayHigh * 100) / 100,
        dayLow: Math.round(q.dayLow * 100) / 100,
        prevClose: Math.round(q.prevClose * 100) / 100,
        volume: q.volume,
      },
      week52: w,
      returns: { d1: Math.round(q.changePct * 100) / 100, w1: ret(5), m1: ret(21), m6: ret(125), y1: ret(250), y5: Math.round(((q.ltp - (daily[0]?.close ?? q.ltp)) / (daily[0]?.close ?? q.ltp)) * 10000) / 100 },
      fundamentals: fin?.ratios ?? null,
      financials: fin ? { annual: fin.annual, quarters: fin.quarters, balanceSheet: fin.bs, cashFlow: fin.cf } : null,
      shareholding: shareholding(symbol, now),
      dividends: dividendHistory(symbol, now),
      corporateActions: corporateActions(symbol, now),
      analysts: analystRatings(symbol, now),
      peers: peers(symbol).map(p => {
        const pq = liveQuote(p.symbol, now)
        return { symbol: p.symbol, name: p.name, ltp: Math.round(pq.ltp * 100) / 100, changePct: Math.round(pq.changePct * 100) / 100, pe: p.pe, mcapCr: p.mcapCr }
      }),
      technicals: technicals(symbol, now),
      depth: marketDepth(symbol, now),
      news: await getNewsForSymbol(symbol, now),
    })
  } catch (err) {
    return fail(502, 'MARKET_DATA', 'Could not load stock details')
  }
}
