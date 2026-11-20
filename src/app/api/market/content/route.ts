import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import {
  marketNews, ipoList, mutualFunds, economicCalendar, earningsCalendar,
  fiiDiiActivity, bulkDeals, marketHolidays,
} from '@shared/sim'

export const dynamic = 'force-dynamic'

/**
 * GET /api/market/content — news, IPO pipeline, mutual funds, calendars,
 * FII/DII flows, bulk deals & holidays for the discovery sections.
 * Query: ?kind=news|ipos|funds|calendar|all  &  ?symbol= for per-stock news
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url)
    const kind = url.searchParams.get('kind') ?? 'all'
    const now = Date.now()

    if (kind === 'news') {
      const symbol = url.searchParams.get('symbol')
      const { newsForSymbol } = await import('@shared/sim')
      return ok({ news: symbol ? newsForSymbol(symbol, now, 40) : marketNews(now, 60) })
    }
    if (kind === 'ipos') return ok({ ipos: ipoList(now) })
    if (kind === 'funds') return ok({ funds: mutualFunds(now) })
    if (kind === 'calendar') {
      return ok({
        economic: economicCalendar(now),
        earnings: earningsCalendar(now),
        fiiDii: fiiDiiActivity(now),
        bulkDeals: bulkDeals(now),
        holidays: marketHolidays(),
      })
    }
    if (kind === 'dividends') {
      // dividend calendar over the NIFTY-50 names for the next 6 months
      const { dividendHistory } = await import('@shared/sim')
      const { NIFTY50_SYMBOLS } = await import('@shared/instruments-data')
      const horizon = now + 200 * 86400000
      const rows = NIFTY50_SYMBOLS.flatMap((sym: string) =>
        dividendHistory(sym, now)
          .filter(d => new Date(d.date).getTime() >= now - 30 * 86400000 && new Date(d.date).getTime() <= horizon)
          .map(d => ({ symbol: sym, date: d.date, amount: d.amount, type: d.type }))
      ).sort((a: any, b: any) => a.date.localeCompare(b.date))
      return ok({ dividends: rows })
    }
    return ok({
      news: marketNews(now, 60),
      ipos: ipoList(now),
      funds: mutualFunds(now),
      economic: economicCalendar(now),
      earnings: earningsCalendar(now),
      fiiDii: fiiDiiActivity(now),
      bulkDeals: bulkDeals(now),
      holidays: marketHolidays(),
    })
  } catch (err) {
    return fail(502, 'CONTENT', 'Could not load market content')
  }
}
