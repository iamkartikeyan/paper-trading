/**
 * Fundamentals — deterministic, sector-aware company financials:
 * statements, shareholding, dividends, corporate actions, analyst ratings,
 * peers. Derived from the instrument metadata so every refresh is identical.
 */
import { hashStr, mulberry32 } from './rng'
import { COMPANY_MAP, type CompanyInfo } from '../instruments-data'
import { liveQuote, dailyCandles } from './price-model'

export interface AnnualRow { year: number; revenue: number; pat: number; opm: number; eps: number; roe: number }
export interface QuarterRow { quarter: string; revenue: number; pat: number; growthYoy: number; margin: number }
export interface BalanceSheetRow { year: number; equity: number; reserves: number; borrowings: number; assets: number; liabilities: number; cash: number }
export interface CashFlowRow { year: number; cfo: number; capex: number; cff: number; cfi: number; fcf: number }

const MARGIN_BY_SECTOR: Record<string, number> = {
  'Financial Services': 24, 'Information Technology': 15, 'Energy': 6, 'Consumer Cyclical': 8,
  Healthcare: 17, 'Consumer Defensive': 12, Materials: 8, Industrials: 8, Utilities: 11,
  'Communication Services': 14, 'Real Estate': 18, Technology: 22,
}

function marginFor(c: CompanyInfo): number {
  const m = MARGIN_BY_SECTOR[c.sector] ?? 10
  const rand = mulberry32(hashStr(c.symbol))
  return m * (0.75 + rand() * 0.5)
}

export function financials(symbol: string, now = Date.now()) {
  const c = COMPANY_MAP.get(symbol)
  if (!c) return null
  const q = liveQuote(symbol, now)
  const price = q.ltp
  const seed = hashStr(`${symbol}:fin`)
  const rand = mulberry32(seed)
  const margin = marginFor(c)
  const patNow = (c.mcapCr / c.pe) // ₹ cr
  const revenueNow = patNow / (margin / 100)
  const annual: AnnualRow[] = []
  const cagr = 0.08 + rand() * 0.12
  for (let i = 4; i >= 0; i--) {
    const year = new Date(now).getUTCFullYear() - i
    const factor = Math.pow(1 + cagr, -i) * (1 + (rand() - 0.5) * 0.08)
    const revenue = Math.round(revenueNow * factor)
    const pat = Math.round(revenue * margin / 100 * (0.9 + rand() * 0.2))
    const sharesCr = (c.mcapCr * 1e7 / c.basePrice) / 1e7
    annual.push({ year, revenue, pat, opm: Math.round((margin + (rand() - 0.5) * 4) * 10) / 10, eps: Math.round((pat / sharesCr) * 100) / 100, roe: Math.round((c.pb / c.pe) * 100 * 10) / 10 })
  }
  const quarters: QuarterRow[] = []
  const qNames = ['Q1 FY26', 'Q2 FY26', 'Q3 FY26', 'Q4 FY26', 'Q1 FY27']
  for (let i = 4; i >= 0; i--) {
    const revenue = Math.round((revenueNow / 4) * (1 + (rand() - 0.5) * 0.16) * Math.pow(1 + cagr / 4, -i))
    const pat = Math.round(revenue * (margin / 100) * (0.88 + rand() * 0.26))
    quarters.push({
      quarter: qNames[4 - i],
      revenue,
      pat,
      growthYoy: Math.round((cagr * 100 + (rand() - 0.5) * 14) * 10) / 10,
      margin: Math.round((margin + (rand() - 0.5) * 5) * 10) / 10,
    })
  }
  const bs: BalanceSheetRow[] = []
  const assetTurn = 0.4 + rand() * 0.8
  for (let i = 4; i >= 0; i--) {
    const year = new Date(now).getUTCFullYear() - i
    const revenue = annual[4 - i].revenue
    const assets = Math.round(revenue / assetTurn)
    const equity = Math.round(assets * (0.3 + rand() * 0.3))
    const borrowings = Math.round(assets * (0.15 + rand() * 0.3))
    bs.push({
      year,
      equity,
      reserves: Math.round(equity * 0.82),
      borrowings,
      assets,
      liabilities: Math.round(assets - equity),
      cash: Math.round(revenue * (0.05 + rand() * 0.12)),
    })
  }
  const cf: CashFlowRow[] = []
  for (let i = 4; i >= 0; i--) {
    const year = new Date(now).getUTCFullYear() - i
    const pat = annual[4 - i].pat
    const cfo = Math.round(pat * (1.1 + rand() * 0.45))
    const capex = Math.round(pat * (0.5 + rand() * 1.1))
    cf.push({ year, cfo, capex, cff: Math.round(-capex * (0.4 + rand() * 0.5)), cfi: Math.round(-capex * 0.15), fcf: cfo - capex })
  }
  const debtToEquity = Math.round((bs[4].borrowings / bs[4].equity) * 100) / 100
  return {
    symbol: c.symbol,
    name: c.name,
    annual, quarters, bs, cf,
    ratios: {
      pe: c.pe,
      pb: c.pb,
      eps: Math.round((price / c.pe) * 100) / 100,
      bookValue: Math.round((price / c.pb) * 10) / 10,
      roe: Math.round((c.pb / c.pe) * 1000) / 10,
      roce: Math.round((c.pb / c.pe) * 1000 * 0.85) / 10,
      roa: Math.round((c.pb / c.pe) * 1000 * 0.6) / 10,
      debtToEquity,
      dividendYield: c.divYield,
      faceValue: c.basePrice > 2000 ? 10 : c.basePrice > 100 ? 5 : 2,
      marketCapCr: c.mcapCr,
      sectorPe: Math.round((c.pe * (0.85 + (hashStr(c.sector) % 30) / 100)) * 10) / 10,
    },
  }
}

export interface ShareholdingQuarter { quarter: string; promoters: number; fii: number; dii: number; public_: number; pledge: number }

export function shareholding(symbol: string, now = Date.now()): ShareholdingQuarter[] {
  const c = COMPANY_MAP.get(symbol)
  if (!c) return []
  const rand = mulberry32(hashStr(`${symbol}:sh`))
  const out: ShareholdingQuarter[] = []
  const names = ['Jun 2025', 'Sep 2025', 'Dec 2025', 'Mar 2026', 'Jun 2026', 'Sep 2026']
  for (let i = 0; i < 6; i++) {
    const drift = (rand() - 0.5) * 1.4
    const fii = clamp1(c.fiiPct + drift - (5 - i) * 0.06)
    const dii = clamp1(c.diiPct - drift * 0.6 + (5 - i) * 0.04)
    const promoters = c.promoterPct > 0 ? clamp1(c.promoterPct + (rand() - 0.5) * 0.3) : 0
    out.push({
      quarter: names[i],
      promoters: r1(promoters),
      fii: r1(fii),
      dii: r1(dii),
      public_: r1(Math.max(0.1, 100 - promoters - fii - dii)),
      pledge: c.promoterPct > 40 ? r1(rand() * 1.2) : 0,
    })
  }
  return out
}

export function dividendHistory(symbol: string, now = Date.now()) {
  const c = COMPANY_MAP.get(symbol)
  if (!c) return []
  const rand = mulberry32(hashStr(`${symbol}:div`))
  const q = liveQuote(symbol, now)
  const annual = (c.divYield / 100) * q.ltp
  const out: Array<{ date: string; amount: number; type: string }> = []
  if (c.divYield <= 0.01) return out
  for (let i = 0; i < 5; i++) {
    const year = new Date(now).getUTCFullYear() - i
    const amount = Math.round(annual * Math.pow(0.92, i) * 10) / 10
    out.push({ date: `${year}-07-20`, amount, type: 'Final' })
    if (rand() > 0.55) out.push({ date: `${year}-02-05`, amount: Math.round(amount * 0.45 * 10) / 10, type: 'Interim' })
  }
  return out.reverse()
}

export function corporateActions(symbol: string, now = Date.now()) {
  const c = COMPANY_MAP.get(symbol)
  if (!c) return []
  const rand = mulberry32(hashStr(`${symbol}:ca`))
  const out: Array<{ date: string; action: string; details: string }> = []
  if (rand() > 0.62) {
    const year = 2022 + Math.floor(rand() * 4)
    const kind = rand() > 0.5 ? 'Bonus' : 'Stock Split'
    out.push({
      date: `${year}-0${1 + Math.floor(rand() * 9)}-1${Math.floor(rand() * 9)}`,
      action: kind,
      details: kind === 'Bonus' ? '1:1 bonus issue' : `Face value split ₹10 → ₹${rand() > 0.5 ? 5 : 2}`,
    })
  }
  if (c.promoterPct > 45 && rand() > 0.5) {
    out.push({ date: `${2024 + Math.floor(rand() * 2)}-0${1 + Math.floor(rand() * 9)}-08`, action: 'Dividend', details: `₹${(c.divYield * 2).toFixed(1)} per share recommended` })
  }
  out.push({ date: `${new Date(now).getUTCFullYear()}-06-15`, action: 'AGM', details: 'Annual General Meeting' })
  return out
}

export interface AnalystView { firm: string; rating: 'BUY' | 'HOLD' | 'SELL' | 'ACCUMULATE' | 'REDUCE'; target: number; upsidePct: number }

export function analystRatings(symbol: string, now = Date.now()) {
  const c = COMPANY_MAP.get(symbol)
  if (!c) return null
  const q = liveQuote(symbol, now)
  const rand = mulberry32(hashStr(`${symbol}:an`))
  const firms = ['Motilal Oswal', 'ICICI Securities', 'Kotak Securities', 'HDFC Securities', 'Jefferies', 'Goldman Sachs', 'Nomura', 'CLSA', 'Morgan Stanley', 'Nomura']
  const ratings: AnalystView[] = []
  for (const firm of firms.slice(0, 3 + Math.floor(rand() * 5))) {
    const roll = rand()
    const rating: AnalystView['rating'] = roll > 0.62 ? 'BUY' : roll > 0.42 ? 'ACCUMULATE' : roll > 0.25 ? 'HOLD' : roll > 0.12 ? 'REDUCE' : 'SELL'
    const mult = rating === 'BUY' ? 1.15 + rand() * 0.15 : rating === 'ACCUMULATE' ? 1.06 + rand() * 0.1 : rating === 'HOLD' ? 0.97 + rand() * 0.08 : rating === 'REDUCE' ? 0.85 + rand() * 0.1 : 0.72 + rand() * 0.12
    const target = Math.round(q.ltp * mult * 20) / 20
    ratings.push({ firm, rating, target, upsidePct: Math.round((target / q.ltp - 1) * 1000) / 10 })
  }
  const buy = ratings.filter(r => r.rating === 'BUY' || r.rating === 'ACCUMULATE').length
  return {
    ratings,
    consensus: buy > ratings.length * 0.6 ? 'BUY' : buy > ratings.length * 0.3 ? 'HOLD' : 'SELL',
    avgTarget: Math.round((ratings.reduce((s, r) => s + r.target, 0) / ratings.length) * 20) / 20,
    highTarget: Math.max(...ratings.map(r => r.target)),
    lowTarget: Math.min(...ratings.map(r => r.target)),
  }
}

export function peers(symbol: string) {
  const c = COMPANY_MAP.get(symbol)
  if (!c) return []
  return Array.from(COMPANY_MAP.values())
    .filter(x => x.sector === c.sector && x.symbol !== c.symbol)
    .sort((a, b) => b.mcapCr - a.mcapCr)
    .slice(0, 8)
}

/** technical snapshot derived from the daily path */
export function technicals(symbol: string, now = Date.now()) {
  const daily = dailyCandles(symbol, now)
  if (daily.length < 60) return null
  const closes = daily.map(d => d.close)
  const last = closes[closes.length - 1]
  const sma = (n: number) => closes.length >= n ? closes.slice(-n).reduce((s, x) => s + x, 0) / n : null
  const sma20 = sma(20)
  const sma50 = sma(50)
  const sma200 = sma(200)
  // RSI 14
  let gains = 0
  let losses = 0
  for (let i = closes.length - 14; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1]
    if (d > 0) gains += d
    else losses -= d
  }
  const rs = losses === 0 ? 100 : gains / losses
  const rsi = Math.round((100 - 100 / (1 + rs)) * 10) / 10
  // MACD (12,26,9)
  const ema = (n: number) => {
    const k = 2 / (n + 1)
    let e = closes[0]
    for (let i = 1; i < closes.length; i++) e = closes[i] * k + e * (1 - k)
    return e
  }
  const macd = ema(12) - ema(26)
  const signal = macd * 0.92
  const volumes = daily.slice(-20).map(d => d.volume)
  const avgVolume = Math.round(volumes.reduce((s, v) => s + v, 0) / volumes.length)
  const vwap20 = daily.slice(-20).reduce((s, d) => s + (d.high + d.low + d.close) / 3, 0) / 20
  return {
    sma20: sma20 ? Math.round(sma20 * 100) / 100 : null,
    sma50: sma50 ? Math.round(sma50 * 100) / 100 : null,
    sma200: sma200 ? Math.round(sma200 * 100) / 100 : null,
    rsi,
    macd: Math.round(macd * 100) / 100,
    macdSignal: Math.round(signal * 100) / 100,
    macdHist: Math.round((macd - signal) * 100) / 100,
    avgVolume,
    vwap20: Math.round(vwap20 * 100) / 100,
    trend: sma20 && sma50 ? (sma20 > sma50 ? 'UPTREND' : sma20 < sma50 ? 'DOWNTREND' : 'SIDEWAYS') : 'SIDEWAYS',
    signal: rsi > 70 ? 'OVERBOUGHT' : rsi < 30 ? 'OVERSOLD' : macd > signal ? 'BUY' : 'SELL',
  }
}

function clamp1(x: number) { return Math.min(90, Math.max(0.2, x)) }
function r1(x: number) { return Math.round(x * 10) / 10 }
