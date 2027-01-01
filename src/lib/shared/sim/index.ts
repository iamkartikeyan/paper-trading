/**
 * MarketSim facade — the always-live local market data source.
 * Implements the same surface as the real providers so the app cannot
 * tell the difference. Data NEVER pauses: prices are a pure function of
 * (symbol, timestamp), ticking 24×7 with realistic session dynamics.
 */
import type { ProviderQuote, ProviderCandle, ProviderSearchResult, TimeframeKey } from '../providers/market-data'
import {
  NSE_COMPANIES, US_COMPANIES, COMPANY_MAP, INDEX_LIST, INDEX_MAP, ETF_LIST, ETF_MAP,
  SECTORS, NSE_SYMBOLS, type CompanyInfo,
} from '../instruments-data'
import { liveQuote, dailyCandles, minuteCandlesOfDay, aggregate, fiftyTwoWeek, tradingDaysBetween, symMeta, isSimSymbol } from './price-model'
import { istMinutesOfDay, istDayStart } from './rng'

export * from './price-model'
export * from './derivatives'
export * from './fundamentals'
export * from './content'

export const SIM_SOURCE = 'local-engine'

/** full quote with extended fundamentals fields */
export function simQuote(symbol: string, now = Date.now()): ProviderQuote | null {
  if (!isSimSymbol(symbol)) return null
  const q = liveQuote(symbol, now)
  const c = COMPANY_MAP.get(symbol)
  const idx = INDEX_MAP.get(symbol)
  const etf = ETF_MAP.get(symbol)
  const fifty2 = c ? fiftyTwoWeek(symbol, now) : null
  const name = c?.name ?? idx?.name ?? etf?.name ?? symbol
  const mcap = c ? c.mcapCr * 1e7 : undefined
  const tick = Math.max(0.01, q.ltp * 0.0004)
  return {
    symbol,
    ltp: Math.round(q.ltp * 100) / 100,
    change: Math.round(q.change * 100) / 100,
    changePct: Math.round(q.changePct * 100) / 100,
    prevClose: Math.round(q.prevClose * 100) / 100,
    open: Math.round(q.open * 100) / 100,
    dayHigh: Math.round(q.dayHigh * 100) / 100,
    dayLow: Math.round(q.dayLow * 100) / 100,
    volume: q.volume,
    ts: Math.floor(now / 1000) * 1000,
    currency: symbol.endsWith('.NS') ? 'INR' : idx || etf ? 'INR' : 'USD',
    exchange: symbol.endsWith('.NS') ? 'NSE' : idx?.kind === 'BSE' ? 'BSE' : idx?.kind === 'GLOBAL' ? 'GLOBAL' : symbol.includes('.') ? 'NSE' : 'US',
    name,
    marketCap: mcap,
    fiftyTwoWeekHigh: fifty2 ? fifty2.high : undefined,
    fiftyTwoWeekLow: fifty2 ? fifty2.low : undefined,
    trailingPE: c?.pe,
    priceToBook: c?.pb,
    eps: c ? Math.round((q.ltp / c.pe) * 100) / 100 : undefined,
    bid: Math.round((q.ltp - tick) * 100) / 100,
    ask: Math.round((q.ltp + tick) * 100) / 100,
  }
}

export function simQuotes(symbols: string[], now = Date.now()): ProviderQuote[] {
  const out: ProviderQuote[] = []
  for (const s of symbols) {
    const q = simQuote(s, now)
    if (q) out.push(q)
  }
  return out
}

// ---------------------------------------------------------------------------
// Candles — 5 years of history + live-updating today
// ---------------------------------------------------------------------------

const INTRADAY_DAYS: Partial<Record<TimeframeKey, number>> = { '1m': 5, '5m': 22, '15m': 22, '30m': 22, '1H': 65 }

export function simCandles(symbol: string, timeframe: TimeframeKey, now = Date.now()): ProviderCandle[] {
  if (!isSimSymbol(symbol)) return []
  if (timeframe === '1D' || timeframe === '1W' || timeframe === '1M' || timeframe === '1Y' || timeframe === '50Y') {
    const daily = dailyCandles(symbol, now)
    if (timeframe === '1D') {
      // return the full 5y daily history; today's candle is live
      const out: ProviderCandle[] = daily.map(d => ({ time: d.time + 5.5 * 3600000, open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume }))
      const q = liveQuote(symbol, now)
      const todayStart = istDayStart(now)
      const last = out[out.length - 1]
      if (last && last.time === todayStart + 5.5 * 3600000) {
        last.close = q.ltp
        last.high = Math.max(last.high, q.dayHigh)
        last.low = Math.min(last.low, q.dayLow)
        last.volume = Math.max(last.volume, q.volume)
      } else {
        out.push({ time: todayStart + 5.5 * 3600000, open: q.open, high: q.dayHigh, low: q.dayLow, close: q.ltp, volume: q.volume })
      }
      return out
    }
    // weekly / monthly / yearly aggregation
    const factor = timeframe === '1W' ? 5 : timeframe === '1M' || timeframe === '50Y' ? 21 : 252
    const out: ProviderCandle[] = []
    for (let i = 0; i < daily.length; i += factor) {
      const bucket = daily.slice(i, i + factor)
      if (bucket.length === 0) continue
      out.push({
        time: bucket[0].time + 5.5 * 3600000,
        open: bucket[0].open,
        high: Math.max(...bucket.map(d => d.high)),
        low: Math.min(...bucket.map(d => d.low)),
        close: bucket[bucket.length - 1].close,
        volume: bucket.reduce((s, d) => s + d.volume, 0),
      })
    }
    return out
  }

  // intraday timeframes from the minute model
  const days = INTRADAY_DAYS[timeframe] ?? 5
  const factorMap: Record<string, number> = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1H': 60 }
  const factor = factorMap[timeframe] ?? 1
  const dayStarts = tradingDaysBetween(now - (days + 2) * 86400000, now).slice(-days)
  const out: ProviderCandle[] = []
  for (const ds of dayStarts) {
    const isToday = ds === istDayStart(now)
    const endMinute = isToday ? Math.min(1439, Math.floor(istMinutesOfDay(now))) : 1439
    if (isToday && endMinute < 0) continue
    const minutes = minuteCandlesOfDay(symbol, ds, endMinute, now)
    const agg = factor === 1 ? minutes : aggregate(minutes, factor)
    for (const c of agg) out.push({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume })
  }
  // live-update the last (forming) candle with the exact LTP
  if (out.length > 0) {
    const q = liveQuote(symbol, now)
    const last = out[out.length - 1]
    last.close = q.ltp
    last.high = Math.max(last.high, q.ltp)
    last.low = Math.min(last.low, q.ltp)
  }
  return out
}

// ---------------------------------------------------------------------------
// Search / discovery
// ---------------------------------------------------------------------------

export function simSearch(q: string): ProviderSearchResult[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  const out: ProviderSearchResult[] = []
  const push = (symbol: string, name: string, exchange: string, type: string, sector?: string, industry?: string) =>
    out.push({ symbol, name, exchange, type, sector, industry })
  for (const c of [...NSE_COMPANIES, ...US_COMPANIES]) {
    const base = c.symbol.replace('.NS', '')
    if (base.toLowerCase().startsWith(needle) || c.name.toLowerCase().includes(needle) || c.sector.toLowerCase().includes(needle) || c.industry.toLowerCase().includes(needle)) {
      push(c.symbol, c.name, c.exchange === 'NSE' ? 'NSE' : 'NASDAQ', 'EQUITY', c.sector, c.industry)
    }
    if (out.length >= 14) break
  }
  if (out.length < 14) {
    for (const i of INDEX_LIST) {
      if (i.name.toLowerCase().includes(needle) || i.shortName.toLowerCase().includes(needle)) {
        push(i.symbol, i.name, i.kind === 'GLOBAL' ? 'GLOBAL' : 'NSE', 'INDEX')
      }
    }
    for (const e of ETF_LIST) {
      if (e.name.toLowerCase().includes(needle) || e.symbol.toLowerCase().includes(needle)) {
        push(e.symbol, e.name, 'NSE', 'ETF', 'ETF')
      }
    }
  }
  return out.slice(0, 16)
}

// ---------------------------------------------------------------------------
// Movers / sectors / breadth
// ---------------------------------------------------------------------------

export interface MoverRow {
  symbol: string
  name: string
  ltp: number
  changePct: number
  volume: number
  valueCr: number
  sector: string
  mcapCr: number
}

function toMover(c: CompanyInfo, now: number): MoverRow {
  const q = liveQuote(c.symbol, now)
  return {
    symbol: c.symbol,
    name: c.name,
    ltp: Math.round(q.ltp * 100) / 100,
    changePct: Math.round(q.changePct * 100) / 100,
    volume: q.volume,
    valueCr: Math.round((q.volume * q.ltp) / 1e7 * 10) / 10,
    sector: c.sector,
    mcapCr: c.mcapCr,
  }
}

export function marketMovers(now = Date.now(), filter?: 'GAINERS' | 'LOSERS' | 'ACTIVE' | 'VALUE') {
  let rows = NSE_COMPANIES.map(c => toMover(c, now))
  switch (filter) {
    case 'GAINERS': rows = rows.sort((a, b) => b.changePct - a.changePct).slice(0, 10); break
    case 'LOSERS': rows = rows.sort((a, b) => a.changePct - b.changePct).slice(0, 10); break
    case 'ACTIVE': rows = rows.sort((a, b) => b.volume - a.volume).slice(0, 10); break
    case 'VALUE': rows = rows.sort((a, b) => b.valueCr - a.valueCr).slice(0, 10); break
    default: break
  }
  return rows
}

export function sectorPerformance(now = Date.now()) {
  return SECTORS.map(sector => {
    const cos = NSE_COMPANIES.filter(c => c.sector === sector.name)
    const quotes = cos.map(c => liveQuote(c.symbol, now))
    const avg = quotes.reduce((s, q) => s + q.changePct, 0) / quotes.length
    const mcap = cos.reduce((s, c) => s + c.mcapCr, 0)
    return {
      sector: sector.name,
      icon: sector.icon,
      changePct: Math.round(avg * 100) / 100,
      advancing: quotes.filter(q => q.changePct > 0).length,
      declining: quotes.filter(q => q.changePct < 0).length,
      stocks: cos.length,
      mcapCr: mcap,
    }
  }).sort((a, b) => b.changePct - a.changePct)
}

export function marketBreadth(now = Date.now()) {
  const quotes = NSE_COMPANIES.map(c => liveQuote(c.symbol, now))
  return {
    advances: quotes.filter(q => q.changePct > 0).length,
    declines: quotes.filter(q => q.changePct < 0).length,
    unchanged: quotes.filter(q => Math.abs(q.changePct) < 0.01).length,
    total: quotes.length,
  }
}

export function indexQuotes(now = Date.now()) {
  return INDEX_LIST.map(i => {
    const q = liveQuote(i.symbol, now)
    return {
      symbol: i.symbol,
      name: i.name,
      shortName: i.shortName,
      kind: i.kind,
      country: i.country ?? 'India',
      ltp: Math.round(q.ltp * 100) / 100,
      change: Math.round(q.change * 100) / 100,
      changePct: Math.round(q.changePct * 100) / 100,
      dayHigh: Math.round(q.dayHigh * 100) / 100,
      dayLow: Math.round(q.dayLow * 100) / 100,
      open: Math.round(q.open * 100) / 100,
      prevClose: Math.round(q.prevClose * 100) / 100,
    }
  })
}

/** market depth (5 levels) around LTP */
export function marketDepth(symbol: string, now = Date.now()) {
  const q = liveQuote(symbol, now)
  const meta = symMeta(symbol)
  const base = meta?.kind === 'COMPANY' ? 0.0005 : 0.0002
  const buy: Array<{ price: number; qty: number; orders: number }> = []
  const sell: Array<{ price: number; qty: number; orders: number }> = []
  let cum = 0
  for (let i = 1; i <= 5; i++) {
    const bp = Math.round((q.ltp * (1 - base * i)) * 20) / 20
    const sp = Math.round((q.ltp * (1 + base * i)) * 20) / 20
    const bq = Math.round((500 + ((i * 7919) % 4000)) * (1 + (i % 3)))
    const sq = Math.round((500 + ((i * 6421) % 4200)) * (1 + (i % 2)))
    buy.push({ price: bp, qty: bq, orders: 5 + (i * 13) % 40 })
    sell.push({ price: sp, qty: sq, orders: 5 + (i * 17) % 38 })
    cum += bq + sq
  }
  return { symbol, ltp: q.ltp, buy, sell, totalQty: cum }
}

export function allSymbols(): string[] {
  return NSE_SYMBOLS
}
