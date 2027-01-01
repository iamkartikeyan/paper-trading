import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { liveQuote, fiftyTwoWeek, peers } from '@shared/sim'
import { COMPANY_MAP, ETF_MAP, NSE_COMPANIES } from '@shared/instruments-data'
import { INDEX_META, isIndexSymbol } from '@shared/universe'
import { getCandles, getCompanySummary, type CandleRow } from '@/lib/server/market-data'
import { engineGetQuotes } from '@/lib/server/internal-client'
import { getNewsForSymbol } from '@/lib/server/news'

export const dynamic = 'force-dynamic'

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function isRealTick(t: any): boolean {
  return !!t && Number.isFinite(t.ltp) && t.ltp > 0 && !t.stale && !String(t.source ?? '').startsWith('sim')
}

function computeReturns(ltp: number, d1Pct: number, daily: CandleRow[], weekly: CandleRow[]) {
  const retFromSeries = (candles: CandleRow[], daysAgo: number): number | null => {
    if (candles.length < 2 || ltp <= 0) return null
    const targetMs = candles[candles.length - 1].time - daysAgo * 86_400_000
    let base: CandleRow | null = null
    for (const c of candles) {
      if (c.time >= targetMs) {
        base = c
        break
      }
    }
    if (!base) base = candles[0]
    if (!base || base.close <= 0) return null
    return round2(((ltp - base.close) / base.close) * 100)
  }

  return {
    d1: round2(d1Pct),
    w1: retFromSeries(daily, 7),
    m1: retFromSeries(daily, 30),
    m6: retFromSeries(daily, 183),
    y1: daily.length >= 2 && daily[0].close > 0 ? round2(((ltp - daily[0].close) / daily[0].close) * 100) : null,
    y5: weekly.length >= 2 && weekly[0].close > 0 ? round2(((ltp - weekly[0].close) / weekly[0].close) * 100) : null,
  }
}

function computeTechnicals(daily: CandleRow[], isIndex: boolean) {
  if (daily.length < 20) return null
  const closes = daily.map(d => d.close)
  const sma = (n: number) => (closes.length >= n ? round2(closes.slice(-n).reduce((s, x) => s + x, 0) / n) : null)

  const sma20 = sma(20)
  const sma50 = sma(50)
  const sma200 = sma(200)

  let rsi: number | null = null
  if (closes.length >= 15) {
    let gains = 0
    let losses = 0
    for (let i = closes.length - 14; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1]
      if (d > 0) gains += d
      else losses -= d
    }
    const rs = losses === 0 ? 100 : gains / losses
    rsi = Math.round((100 - 100 / (1 + rs)) * 10) / 10
  }

  let macd: number | null = null
  let macdSignal: number | null = null
  let macdHist: number | null = null
  if (closes.length >= 26) {
    const emaSeries = (n: number) => {
      const k = 2 / (n + 1)
      let e = closes[0]
      const out = [e]
      for (let i = 1; i < closes.length; i++) {
        e = closes[i] * k + e * (1 - k)
        out.push(e)
      }
      return out
    }
    const ema12 = emaSeries(12)
    const ema26 = emaSeries(26)
    const macdSeries = ema12.map((v, i) => v - ema26[i])
    const sigK = 2 / (9 + 1)
    let sig = macdSeries[0]
    for (let i = 1; i < macdSeries.length; i++) {
      sig = macdSeries[i] * sigK + sig * (1 - sigK)
    }
    macd = round2(macdSeries[macdSeries.length - 1])
    macdSignal = round2(sig)
    macdHist = round2(macd - macdSignal)
  }

  const last20 = daily.slice(-20)
  const avgVol = !isIndex ? Math.round(last20.reduce((s, d) => s + (d.volume || 0), 0) / last20.length) : 0
  const vwapSum = !isIndex ? last20.reduce((s, d) => s + ((d.high + d.low + d.close) / 3) * (d.volume || 0), 0) : 0
  const volSum = !isIndex ? last20.reduce((s, d) => s + (d.volume || 0), 0) : 0
  const vwap20 = !isIndex && volSum > 0 ? round2(vwapSum / volSum) : null

  const last = closes[closes.length - 1]
  const trend =
    sma20 != null && sma50 != null
      ? sma20 > sma50 && last >= sma20
        ? 'Bullish'
        : sma20 < sma50 && last <= sma20
          ? 'Bearish'
          : 'Neutral'
      : 'Neutral'

  const signal =
    rsi != null && rsi > 70
      ? 'Overbought'
      : rsi != null && rsi < 30
        ? 'Oversold'
        : macd != null && macdSignal != null
          ? macd > macdSignal
            ? 'Bullish Momentum'
            : 'Bearish Momentum'
          : 'Neutral'

  return {
    sma20,
    sma50,
    sma200,
    rsi,
    macd,
    macdSignal,
    macdHist,
    avgVolume: avgVol > 0 ? avgVol : null,
    vwap20,
    trend,
    signal,
  }
}

function indexConstituentList(symbol: string) {
  const byMcap = (list: typeof NSE_COMPANIES) => list.slice().sort((a, b) => b.mcapCr - a.mcapCr).slice(0, 15)
  switch (symbol) {
    case '^NSEI':
      return byMcap(NSE_COMPANIES.filter(c => c.isNifty50))
    case '^NSEBANK':
      return byMcap(NSE_COMPANIES.filter(c => /bank/i.test(c.industry)))
    case '^NSMIDCP':
      return byMcap(NSE_COMPANIES.filter(c => !c.isNifty50))
    case '^CNXIT':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Information Technology'))
    case '^CNXAUTO':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Consumer Cyclical' && /auto|vehicle|tyre|motor/i.test(c.industry)))
    case '^CNXPHARMA':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Healthcare'))
    case '^CNXFMCG':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Consumer Defensive'))
    case '^CNXMETAL':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Materials'))
    case '^CNXENERGY':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Energy'))
    case '^CNXREALTY':
      return byMcap(NSE_COMPANIES.filter(c => c.sector === 'Real Estate'))
    default:
      return []
  }
}

/**
 * GET /api/market/stock/[symbol] — unified instrument detail payload backed by
 * real live engine quotes, real historical OHLCV candles, and cached Yahoo company fundamentals.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol: raw } = await params
    const symbol = decodeURIComponent(raw).toUpperCase().trim()
    const company = COMPANY_MAP.get(symbol)
    const etf = ETF_MAP.get(symbol)
    const isIdx = isIndexSymbol(symbol) || symbol.startsWith('^')
    const idxMeta = INDEX_META[symbol]

    if (!company && !etf && !isIdx && !idxMeta) {
      return fail(404, 'NOT_FOUND', `Unknown symbol ${symbol}`)
    }

    const now = Date.now()
    const peerList = !isIdx && !etf ? peers(symbol).slice(0, 8) : []
    const constituentBase = isIdx ? indexConstituentList(symbol) : []
    const batchSymbols = Array.from(
      new Set([symbol, ...peerList.map(p => p.symbol), ...constituentBase.map(c => c.symbol)])
    )

    // Parallel fetch: live engine ticks + real 1D/1W candles + real Yahoo company summary + news
    const [engineRes, dailyRes, weeklyRes, summary, news] = await Promise.all([
      engineGetQuotes(batchSymbols).catch(() => ({ ticks: [] as any[] })),
      getCandles(symbol, '1D').catch(() => ({ candles: [] as CandleRow[] })),
      getCandles(symbol, '1W').catch(() => ({ candles: [] as CandleRow[] })),
      !isIdx && !etf ? getCompanySummary(symbol).catch(() => null) : Promise.resolve(null),
      getNewsForSymbol(symbol, now).catch(() => []),
    ])

    const tickMap = new Map<string, any>()
    for (const t of engineRes.ticks ?? []) tickMap.set(t.symbol, t)

    const engineTick = tickMap.get(symbol) ?? null
    const dailyCandles = dailyRes.candles ?? []
    const weeklyCandles = weeklyRes.candles ?? []

    // Real 52W range from 1D candles (1 year history)
    let week52: { high: number; low: number } | null = null
    if (dailyCandles.length > 0) {
      let low = Infinity
      let high = -Infinity
      for (const c of dailyCandles) {
        if (c.low > 0 && c.low < low) low = c.low
        if (c.high > high) high = c.high
      }
      if (Number.isFinite(low) && Number.isFinite(high)) {
        week52 = { high: round2(high), low: round2(low) }
      }
    }
    if (!week52 && engineTick?.fiftyTwoWeekHigh && engineTick?.fiftyTwoWeekLow) {
      week52 = {
        high: round2(Number(engineTick.fiftyTwoWeekHigh)),
        low: round2(Number(engineTick.fiftyTwoWeekLow)),
      }
    }
    if (!week52 && !isIdx) {
      week52 = fiftyTwoWeek(symbol, now)
    }

    const q = engineTick ?? (isIdx ? null : liveQuote(symbol, now))
    const ltp = q ? round2(Number(q.ltp)) : 0
    const changePct = q ? round2(Number(q.changePct ?? 0)) : 0

    // Bound 52W by live LTP / Day High/Low so LTP never sits outside 52W bounds
    if (week52 && q && ltp > 0) {
      week52 = {
        high: round2(Math.max(week52.high, Number(q.dayHigh || ltp), ltp)),
        low: round2(Math.min(week52.low, Number(q.dayLow || ltp), ltp)),
      }
    }

    const returns = ltp > 0 ? computeReturns(ltp, changePct, dailyCandles, weeklyCandles) : null
    const tech = computeTechnicals(dailyCandles, isIdx)

    if (isIdx) {
      const constituents = constituentBase
        .map(c => {
          const ct = tickMap.get(c.symbol)
          if (!isRealTick(ct)) return null
          return {
            symbol: c.symbol,
            name: c.name,
            sector: c.sector,
            ltp: round2(Number(ct.ltp)),
            changePct: round2(Number(ct.changePct ?? 0)),
            mcapCr: c.mcapCr,
          }
        })
        .filter((x): x is NonNullable<typeof x> => !!x)

      return ok({
        symbol,
        kind: 'INDEX',
        index: {
          name: idxMeta?.label ?? engineTick?.name ?? symbol,
          exchange: symbol === '^BSESN' ? 'BSE' : 'NSE',
        },
        company: null,
        etf: null,
        quote: engineTick
          ? {
              ltp: round2(Number(engineTick.ltp)),
              change: round2(Number(engineTick.change ?? 0)),
              changePct: round2(Number(engineTick.changePct ?? 0)),
              open: round2(Number(engineTick.open ?? engineTick.ltp)),
              dayHigh: round2(Number(engineTick.dayHigh ?? engineTick.ltp)),
              dayLow: round2(Number(engineTick.dayLow ?? engineTick.ltp)),
              prevClose: round2(Number(engineTick.prevClose ?? engineTick.ltp)),
              volume: Number(engineTick.volume ?? 0),
            }
          : null,
        week52,
        returns,
        fundamentals: null,
        financials: null,
        shareholding: null,
        analystTrend: null,
        targetMeanPrice: null,
        profile: null,
        peers: [],
        constituents,
        technicals: tech,
        news,
      })
    }

    const mcapCr =
      summary?.marketCap != null && summary.marketCap > 0
        ? Math.round(summary.marketCap / 1e7)
        : (company?.mcapCr ?? null)

    const fundamentals =
      summary || company
        ? {
            marketCapCr: mcapCr,
            pe: summary?.pe != null ? round2(summary.pe) : (company?.pe ?? null),
            pb: summary?.pb != null ? round2(summary.pb) : (company?.pb ?? null),
            eps: summary?.eps != null ? round2(summary.eps) : null,
            bookValue: summary?.bookValue != null ? round2(summary.bookValue) : null,
            beta: summary?.beta != null ? round2(summary.beta) : (company?.beta ?? null),
            roe: summary?.roePct != null ? summary.roePct : null,
            roa: summary?.roaPct != null ? summary.roaPct : null,
            debtToEquity: summary?.debtToEquity != null ? summary.debtToEquity : null,
            dividendYield: summary?.dividendYieldPct != null ? summary.dividendYieldPct : (company?.divYield ?? null),
            profitMarginPct: summary?.profitMarginPct ?? null,
            ebitdaMarginPct: summary?.ebitdaMarginPct ?? null,
            revenueCr: summary?.revenueTotal != null ? Math.round(summary.revenueTotal / 1e7) : null,
          }
        : null

    const shareholding = summary?.promotersPct != null || summary?.institutionsPct != null
      ? {
          promotersPct: summary.promotersPct ?? 0,
          institutionsPct: summary.institutionsPct ?? 0,
          publicPct: Math.max(0, round2(100 - (summary.promotersPct ?? 0) - (summary.institutionsPct ?? 0))),
          institutionsCount: summary.institutionsCount ?? null,
          source: 'yahoo' as const,
        }
      : company
        ? {
            promotersPct: company.promoterPct,
            institutionsPct: round2(company.fiiPct + company.diiPct),
            publicPct: Math.max(0, round2(100 - company.promoterPct - company.fiiPct - company.diiPct)),
            institutionsCount: null,
            source: 'reference' as const,
          }
        : null

    const mapIncomeRows = (rows: Array<{ period: string; revenue: number; netIncome: number | null; marginPct: number | null }> | undefined) =>
      (rows ?? []).map(r => ({
        period: r.period,
        revenueCr: Math.round(r.revenue / 1e7),
        netIncomeCr: r.netIncome != null ? Math.round(r.netIncome / 1e7) : null,
        marginPct: r.marginPct,
      }))

    const annualIncome = mapIncomeRows(summary?.annualIncome)
    const quarterlyIncome = mapIncomeRows(summary?.quarterlyIncome)
    const realFinancials =
      annualIncome.length > 0 || quarterlyIncome.length > 0
        ? {
            currency: summary?.currency ?? 'INR',
            annual: annualIncome,
            quarters: quarterlyIncome,
          }
        : null

    const livePeers = peerList
      .map(p => {
        const pt = tickMap.get(p.symbol)
        if (!isRealTick(pt)) return null
        return {
          symbol: p.symbol,
          name: p.name,
          ltp: round2(Number(pt.ltp)),
          changePct: round2(Number(pt.changePct ?? 0)),
          pe: p.pe,
          mcapCr: p.mcapCr,
        }
      })
      .filter((x): x is NonNullable<typeof x> => !!x)

    return ok({
      symbol,
      kind: etf ? 'ETF' : 'EQUITY',
      index: null,
      company: company
        ? {
            name: company.name,
            sector: company.sector,
            industry: company.industry,
            mcapCr: mcapCr ?? company.mcapCr,
            mcapClass: company.mcapClass,
            isNifty50: company.isNifty50,
          }
        : null,
      etf: etf
        ? {
            name: etf.name,
            category: etf.category,
            tracks: etf.tracks,
            aumCr: etf.aumCr,
            expenseRatio: etf.expenseRatio,
          }
        : null,
      quote: q
        ? {
            ltp: round2(Number(q.ltp)),
            change: round2(Number(q.change ?? 0)),
            changePct: round2(Number(q.changePct ?? 0)),
            open: round2(Number(q.open ?? q.ltp)),
            dayHigh: round2(Number(q.dayHigh ?? q.ltp)),
            dayLow: round2(Number(q.dayLow ?? q.ltp)),
            prevClose: round2(Number(q.prevClose ?? q.ltp)),
            volume: Number(q.volume ?? 0),
          }
        : null,
      week52,
      returns,
      fundamentals,
      financials: realFinancials,
      shareholding,
      analystTrend: summary?.analystTrend ?? null,
      targetMeanPrice: summary?.targetMeanPrice != null ? round2(summary.targetMeanPrice) : null,
      profile: summary?.description
        ? {
            description: summary.description,
            website: summary.website,
            employees: summary.employees,
          }
        : null,
      peers: livePeers,
      constituents: [],
      technicals: tech,
      news,
    })
  } catch (err) {
    console.error('[GET /api/market/stock/[symbol]]', err)
    return fail(502, 'MARKET_DATA', 'Could not load instrument details')
  }
}
