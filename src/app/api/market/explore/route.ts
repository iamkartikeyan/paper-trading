import { NextRequest } from 'next/server'
import { ok, fail } from '@/lib/server/api-helpers'
import { engineGetQuotes } from '@/lib/server/internal-client'
import { getFastSparklineCloses, getLiveQuotesDirect } from '@/lib/server/market-data'
import { getCache } from '@shared/cache'
import { simQuotes } from '@shared/sim'
import { liveQuote, fiftyTwoWeek } from '@shared/sim/price-model'
import {
  NSE_COMPANIES, ETF_LIST, INDEX_LIST, SECTORS, US_COMPANIES,
} from '@shared/instruments-data'
import type { QuoteTick } from '@shared/socket-events'

export const dynamic = 'force-dynamic'

const US_TOP_SYMBOLS = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'AMD', 'NFLX', 'JPM']

const INDEX_READABLE_NAMES: Record<string, string> = {
  '^NSEI': 'Nifty 50',
  '^BSESN': 'BSE Sensex',
  '^NSEBANK': 'Bank Nifty',
  '^NSMIDCP': 'Nifty Next 50',
  '^CNXIT': 'Nifty IT',
  '^CNXAUTO': 'Nifty Auto',
  '^CNXPHARMA': 'Nifty Pharma',
  '^CNXFMCG': 'Nifty FMCG',
  '^CNXMETAL': 'Nifty Metal',
  '^CNXENERGY': 'Nifty Energy',
  '^CNXPSUBANK': 'Nifty PSU Bank',
  '^CNXINFRA': 'Nifty Infra',
  '^CNXREALTY': 'Nifty Realty',
  '^CNXDEFENCE': 'Nifty Defence',
  '^INDIAVIX': 'India VIX',
  '^GSPC': 'S&P 500',
  '^IXIC': 'Nasdaq Composite',
  '^DJI': 'Dow Jones',
  '^FTSE': 'FTSE 100',
  '^GDAXI': 'DAX',
  '^N225': 'Nikkei 225',
  '^HSI': 'Hang Seng',
  '^SSEC': 'Shanghai Composite',
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function isRealTick(t: QuoteTick | undefined): t is QuoteTick {
  return !!t && Number.isFinite(t.ltp) && t.ltp > 0 && !t.stale && !String(t.source ?? '').startsWith('sim')
}

export async function GET(_req: NextRequest) {
  try {
    const cache = getCache()
    const cachedPayload = await cache.get<Record<string, unknown>>('explore:payload:v2')
    if (cachedPayload) return ok(cachedPayload)

    const now = Date.now()

    const requestedSymbols = [
      ...INDEX_LIST.map(i => i.symbol),
      ...NSE_COMPANIES.map(c => c.symbol),
      ...ETF_LIST.map(e => e.symbol),
      ...US_TOP_SYMBOLS,
    ]

    const tickMap = new Map<string, QuoteTick>()
    let quality: 'LIVE' | 'SEED' = 'SEED'
    let updatedAt = now

    try {
      const res = await engineGetQuotes(requestedSymbols)
      for (const tick of res.ticks ?? []) {
        tickMap.set(tick.symbol, tick)
      }
      const realTicks = Array.from(tickMap.values()).filter(isRealTick)
      if (realTicks.length > 0) {
        quality = 'LIVE'
        updatedAt = realTicks.reduce((max, t) => Math.max(max, Number(t.ts ?? t.receivedAt ?? 0)), 0) || now
      }
    } catch {
      // Standalone serverless fallback (e.g. Vercel without local/Render trading engine)
      const directTicks = await getLiveQuotesDirect(requestedSymbols).catch(() => [])
      for (const tick of directTicks) {
        tickMap.set(tick.symbol, tick)
      }
      const realTicks = Array.from(tickMap.values()).filter(isRealTick)
      if (realTicks.length > 0) {
        quality = 'LIVE'
        updatedAt = realTicks.reduce((max, t) => Math.max(max, Number(t.ts ?? t.receivedAt ?? 0)), 0) || now
      }
    }

    const useLiveOnly = quality === 'LIVE'

    // Build NSE equities from real live engine quotes (never mix simulated outliers into live movers/breadth)
    const nseRows = NSE_COMPANIES.flatMap(c => {
      const t = tickMap.get(c.symbol)
      if (useLiveOnly) {
        if (!isRealTick(t)) return []
        const ltp = round2(t.ltp)
        const change = round2(t.change)
        const changePct = round2(t.changePct)
        const volume = Number(t.volume ?? 0)
        return [{
          symbol: c.symbol,
          name: c.name,
          sector: c.sector,
          industry: c.industry,
          mcapClass: c.mcapClass,
          isNifty50: c.isNifty50,
          ltp,
          change,
          changePct,
          volume,
          dayHigh: round2(t.dayHigh || ltp),
          dayLow: round2(t.dayLow || ltp),
          valueCr: Math.round(((volume * ltp) / 1e7) * 10) / 10,
          mcapCr: c.mcapCr,
        }]
      }
      const q = liveQuote(c.symbol, now)
      const ltp = round2(q.ltp)
      const changePct = round2(q.changePct)
      return [{
        symbol: c.symbol,
        name: c.name,
        sector: c.sector,
        industry: c.industry,
        mcapClass: c.mcapClass,
        isNifty50: c.isNifty50,
        ltp,
        change: round2(q.change),
        changePct,
        volume: q.volume,
        dayHigh: round2(q.dayHigh),
        dayLow: round2(q.dayLow),
        valueCr: Math.round(((q.volume * ltp) / 1e7) * 10) / 10,
        mcapCr: c.mcapCr,
      }]
    })

    // Strictly separate gainers (> 0), losers (< 0), active, and value from the unified quote set
    const gainers = nseRows
      .filter(r => r.changePct > 0.005)
      .sort((a, b) => b.changePct - a.changePct)
      .slice(0, 25)

    const losers = nseRows
      .filter(r => r.changePct < -0.005)
      .sort((a, b) => a.changePct - b.changePct)
      .slice(0, 25)

    const active = nseRows
      .filter(r => r.volume > 0)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 25)

    const byValue = nseRows
      .filter(r => r.valueCr > 0)
      .sort((a, b) => b.valueCr - a.valueCr)
      .slice(0, 25)

    // Breadth strictly matches the tracked rows
    const advances = nseRows.filter(r => r.changePct > 0.005).length
    const declines = nseRows.filter(r => r.changePct < -0.005).length
    const unchanged = nseRows.length - advances - declines
    const breadth = {
      advances,
      declines,
      unchanged,
      total: nseRows.length,
    }

    // Market-cap weighted sector performance computed from the exact same nseRows
    const sectors = SECTORS.map(sec => {
      const cos = nseRows.filter(r => r.sector === sec.name)
      const mcapCr = cos.reduce((s, r) => s + r.mcapCr, 0)
      const weightedPct = mcapCr > 0
        ? cos.reduce((s, r) => s + r.changePct * r.mcapCr, 0) / mcapCr
        : 0
      return {
        sector: sec.name,
        icon: sec.icon,
        changePct: round2(weightedPct),
        advancing: cos.filter(r => r.changePct > 0.005).length,
        declining: cos.filter(r => r.changePct < -0.005).length,
        unchanged: cos.filter(r => Math.abs(r.changePct) <= 0.005).length,
        stocks: cos.length,
        mcapCr,
      }
    })
      .filter(s => s.stocks > 0)
      .sort((a, b) => b.changePct - a.changePct)

    // Indices from the exact same live engine ticks (so Dashboard and Markets match 1:1)
    const indices = INDEX_LIST.flatMap(i => {
      const t = tickMap.get(i.symbol)
      if (useLiveOnly) {
        if (!isRealTick(t)) return []
        return [{
          symbol: i.symbol,
          name: INDEX_READABLE_NAMES[i.symbol] ?? i.name,
          shortName: INDEX_READABLE_NAMES[i.symbol] ?? i.shortName,
          kind: i.kind,
          country: i.country ?? 'India',
          ltp: round2(t.ltp),
          change: round2(t.change),
          changePct: round2(t.changePct),
          dayHigh: round2(t.dayHigh || t.ltp),
          dayLow: round2(t.dayLow || t.ltp),
          open: round2(t.open || t.ltp),
          prevClose: round2(t.prevClose || t.ltp),
        }]
      }
      const q = liveQuote(i.symbol, now)
      return [{
        symbol: i.symbol,
        name: INDEX_READABLE_NAMES[i.symbol] ?? i.name,
        shortName: INDEX_READABLE_NAMES[i.symbol] ?? i.shortName,
        kind: i.kind,
        country: i.country ?? 'India',
        ltp: round2(q.ltp),
        change: round2(q.change),
        changePct: round2(q.changePct),
        dayHigh: round2(q.dayHigh),
        dayLow: round2(q.dayLow),
        open: round2(q.open),
        prevClose: round2(q.prevClose),
      }]
    })

    // 52-week extremes using real live Yahoo/engine high/low when present, bounded cleanly by day range
    const with52 = nseRows.map(r => {
      const tick = tickMap.get(r.symbol)
      const fallback = fiftyTwoWeek(r.symbol, now)
      const rawHigh = tick?.fiftyTwoWeekHigh && Number(tick.fiftyTwoWeekHigh) > 0 ? Number(tick.fiftyTwoWeekHigh) : fallback.high
      const rawLow = tick?.fiftyTwoWeekLow && Number(tick.fiftyTwoWeekLow) > 0 ? Number(tick.fiftyTwoWeekLow) : fallback.low
      const high52 = round2(Math.max(rawHigh, r.dayHigh, r.ltp))
      const low52 = round2(Math.min(rawLow, r.dayLow, r.ltp))
      const pctFromHigh = high52 > 0 ? round2(((r.ltp - high52) / high52) * 100) : 0
      const pctAboveLow = low52 > 0 ? round2(((r.ltp - low52) / low52) * 100) : 0
      return {
        symbol: r.symbol,
        name: r.name,
        sector: r.sector,
        ltp: r.ltp,
        changePct: r.changePct,
        high52,
        low52,
        pctFromHigh,
        pctAboveLow,
      }
    })
    const nearHigh = with52.slice().sort((a, b) => b.pctFromHigh - a.pctFromHigh).slice(0, 12)
    const nearLow = with52.slice().sort((a, b) => a.pctAboveLow - b.pctAboveLow).slice(0, 12)

    // Heatmap includes all tracked live NSE companies sorted by market cap within sectors
    const heatmap = nseRows
      .slice()
      .sort((a, b) => b.mcapCr - a.mcapCr)
      .map(r => ({
        symbol: r.symbol,
        name: r.name,
        sector: r.sector,
        changePct: r.changePct,
        ltp: r.ltp,
        mcapCr: r.mcapCr,
      }))

    const etfs = ETF_LIST.map(e => {
      const t = tickMap.get(e.symbol)
      if (isRealTick(t)) {
        return { ...e, ltp: round2(t.ltp), change: round2(t.change), changePct: round2(t.changePct) }
      }
      const q = liveQuote(e.symbol, now)
      return { ...e, ltp: round2(q.ltp), change: round2(q.change), changePct: round2(q.changePct) }
    })

    const usMetaMap = new Map(US_COMPANIES.map(u => [u.symbol, u]))
    const simUs = new Map(simQuotes(US_TOP_SYMBOLS, now).map(q => [q.symbol, q]))
    const usStocks = US_TOP_SYMBOLS.map(sym => {
      const t = tickMap.get(sym)
      const meta = usMetaMap.get(sym)
      if (isRealTick(t)) {
        return {
          symbol: sym,
          name: meta?.name ?? sym,
          ltp: round2(t.ltp),
          change: round2(t.change),
          changePct: round2(t.changePct),
        }
      }
      const s = simUs.get(sym)
      return {
        symbol: sym,
        name: meta?.name ?? s?.name ?? sym,
        ltp: round2(s?.ltp ?? meta?.basePrice ?? 100),
        change: round2(s?.change ?? 0),
        changePct: round2(s?.changePct ?? 0),
      }
    })

    const buckets = (['LARGE', 'MID', 'SMALL'] as const).map(cls => ({
      class: cls,
      stocks: nseRows.filter(r => r.mcapClass === cls).slice(0, 8),
    }))

    // 1D sparklines for primary Indian index tiles (in-memory cached, zero blocking DB writes)
    const primaryIndices = indices.filter(i => i.kind !== 'GLOBAL').slice(0, 6)
    const sparkEntries = await Promise.all(
      primaryIndices.map(async idx => {
        const sampled = await getFastSparklineCloses(idx.symbol)
        return [idx.symbol, sampled] as const
      })
    )
    const sparklines: Record<string, number[]> = Object.fromEntries(sparkEntries)

    const payload = {
      gainers,
      losers,
      active,
      byValue,
      sectors,
      breadth,
      indices,
      sparklines,
      nearHigh,
      nearLow,
      heatmap,
      etfs,
      usStocks,
      buckets,
      stocks: nseRows,
      quality,
      updatedAt,
      generatedAt: now,
    }
    if (quality === 'LIVE') {
      await cache.set('explore:payload:v2', payload, 15)
    }
    return ok(payload)
  } catch (err) {
    console.error('[GET /api/market/explore]', err)
    return fail(500, 'EXPLORE_FAILED', 'Could not compute market overview')
  }
}
