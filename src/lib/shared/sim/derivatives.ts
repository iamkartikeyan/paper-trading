/**
 * Derivatives — realistic option chains priced with Black-Scholes,
 * deterministic IV smile, OI build-up and greeks. NSE-style layout.
 */
import { hashStr, mulberry32 } from './rng'
import { liveQuote } from './price-model'

export interface OptionRow {
  strike: number
  callOi: number
  callVolume: number
  callIv: number
  callLtp: number
  callDelta: number
  callTheta: number
  callGamma: number
  callVega: number
  callChange: number
  putOi: number
  putVolume: number
  putIv: number
  putLtp: number
  putDelta: number
  putTheta: number
  putGamma: number
  putVega: number
  putChange: number
  // computed per expiry batch
  callOiChange?: number
  putOiChange?: number
}

export interface OptionExpiry {
  expiry: string // YYYY-MM-DD
  daysToExpiry: number
  rows: OptionRow[]
  atmStrike: number
  maxPain: number
  pcr: number
}

export interface OptionChain {
  symbol: string
  spot: number
  underlying: string
  lotSize: number
  expiries: OptionExpiry[]
  totalCallOi: number
  totalPutOi: number
  pcr: number
  maxPain: number
  ivAvg: number
}

// --- Black-Scholes ----------------------------------------------------------

function normCdf(x: number): number {
  // Abramowitz & Stegun
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989422804014327 * Math.exp(-x * x / 2)
  const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x >= 0 ? 1 - p : p
}

function normPdf(x: number): number {
  return 0.3989422804014327 * Math.exp(-x * x / 2)
}

export function bsPrice(S: number, K: number, T: number, r: number, sigma: number, isCall: boolean): number {
  if (T <= 0 || sigma <= 0) return Math.max(0, isCall ? S - K : K - S)
  const sqT = Math.sqrt(T)
  const d1 = (Math.log(S / K) + (r + sigma * sigma / 2) * T) / (sigma * sqT)
  const d2 = d1 - sigma * sqT
  if (isCall) return S * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2)
  return K * Math.exp(-r * T) * normCdf(-d2) - S * normCdf(-d1)
}

export function bsGreeks(S: number, K: number, T: number, r: number, sigma: number) {
  if (T <= 0 || sigma <= 0) return { delta: 0, gamma: 0, theta: 0, vega: 0 }
  const sqT = Math.sqrt(T)
  const d1 = (Math.log(S / K) + (r + sigma * sigma / 2) * T) / (sigma * sqT)
  const d2 = d1 - sigma * sqT
  const nd1 = normCdf(d1)
  const pdf = normPdf(d1)
  const delta = nd1
  const gamma = pdf / (S * sigma * sqT)
  const vega = S * pdf * sqT / 100
  const thetaCall = (-S * pdf * sigma / (2 * sqT) - r * K * Math.exp(-r * T) * normCdf(d2)) / 365
  return { delta, gamma, theta: thetaCall, vega }
}

// --- IV smile ----------------------------------------------------------------

function ivAt(baseIv: number, moneyness: number, isPut: boolean): number {
  // smile: OTM puts richer (crash hedging), slight call skew
  const dist = Math.abs(Math.log(moneyness)) * 100
  let iv = baseIv + dist * 0.35
  if (isPut && moneyness < 1) iv += dist * 0.25
  return Math.max(0.07, Math.min(1.2, iv))
}

// --- Expiry calendar: Tuesdays (weekly) + last Tuesday of month (monthly) ----

function nextExpiries(count: number, now: number): Array<{ date: Date; days: number; isMonthly: boolean }> {
  const out: Array<{ date: Date; days: number; isMonthly: boolean }> = []
  const d = new Date(now + 5.5 * 3600 * 1000)
  d.setUTCHours(0, 0, 0, 0)
  // advance day by day collecting Tuesdays
  for (let i = 0; i < 90 && out.length < count; i++) {
    const day = new Date(d.getTime() + i * 86400000)
    if (day.getUTCDay() === 2) { // Tuesday
      const isMonthly = new Date(day.getTime() + 7 * 86400000).getUTCMonth() !== day.getUTCMonth()
      out.push({ date: day, days: i, isMonthly })
    }
  }
  // ensure we have monthly expiries; prefer: weekly, weekly, monthly, monthly
  return out
}

const LOT_SIZES: Record<string, number> = {
  '^NSEI': 75,
  '^NSEBANK': 35,
  '^NSMIDCP': 25,
}

export function optionChain(symbol: string, now = Date.now()): OptionChain {
  const q = liveQuote(symbol, now)
  const spot = q.ltp
  const lotSize = LOT_SIZES[symbol] ?? Math.max(1, Math.round(2_000_000 / spot / 50) * 50)
  const strikeStep =
    symbol === '^NSEI' ? 50 :
    symbol === '^NSEBANK' ? 100 :
    spot > 5000 ? 100 :
    spot > 2000 ? 50 :
    spot > 1000 ? 20 :
    spot > 500 ? 10 :
    spot > 200 ? 5 :
    spot > 100 ? 2.5 :
    spot > 50 ? 1 :
    spot > 20 ? 0.5 : 0.2
  const atmStrike = Math.round(spot / strikeStep) * strikeStep
  const expiries = nextExpiries(4, now)
  const r = 0.0655
  const baseIv = symbol === '^NSEI' ? 0.132 : symbol === '^NSEBANK' ? 0.155 : 0.24
  const chain: OptionChain = {
    symbol,
    spot,
    underlying: symbol,
    lotSize,
    expiries: [],
    totalCallOi: 0,
    totalPutOi: 0,
    pcr: 0,
    maxPain: atmStrike,
    ivAvg: baseIv,
  }

  for (const { date, days } of expiries) {
    const T = Math.max(0.5 / 365, days / 365)
    const seed = hashStr(`${symbol}:${date.toISOString().slice(0, 10)}`)
    const rand = mulberry32(seed)
    const rows: OptionRow[] = []
    let callOiSum = 0
    let putOiSum = 0
    // max-pain computation
    let maxPain = atmStrike
    let minTotal = Infinity
    for (let k = -10; k <= 10; k++) {
      const strike = Math.round((atmStrike + k * strikeStep) * 100) / 100
      if (strike <= 0) continue
      const moneyness = strike / spot
      const cIv = ivAt(baseIv * (1 + days * 0.002), moneyness, false)
      const pIv = ivAt(baseIv * (1 + days * 0.002), moneyness, true)
      const cLtp = bsPrice(spot, strike, T, r, cIv, true)
      const pLtp = bsPrice(spot, strike, T, r, pIv, false)
      const cG = bsGreeks(spot, strike, T, r, cIv)
      const pG = bsGreeks(spot, strike, T, r, pIv)
      const atmBoost = Math.exp(-(k * k) / 14)
      const callOi = Math.round((60000 + rand() * 180000) * atmBoost * (days === 0 ? 2.4 : 1))
      const putOi = Math.round((55000 + rand() * 170000) * atmBoost * (k <= 0 ? 1.35 : 0.75) * (days === 0 ? 2.4 : 1))
      const callVol = Math.round(callOi * (0.25 + rand() * 0.9))
      const putVol = Math.round(putOi * (0.25 + rand() * 0.9))
      const callChange = cLtp * (rand() - 0.45) * 0.3
      const putChange = pLtp * (rand() - 0.55) * 0.3
      callOiSum += callOi
      putOiSum += putOi
      rows.push({
        strike,
        callOi, callVolume: callVol, callIv: cIv * 100, callLtp: r2(cLtp),
        callDelta: r2(cG.delta), callTheta: r1(cG.theta), callGamma: r4(cG.gamma), callVega: r2(cG.vega), callChange: r2(callChange),
        putOi, putVolume: putVol, putIv: pIv * 100, putLtp: r2(Math.max(0.05, pLtp)),
        putDelta: r2(pG.delta), putTheta: r1(pG.theta), putGamma: r4(pG.gamma), putVega: r2(pG.vega), putChange: r2(putChange),
        callOiChange: Math.round((rand() - 0.4) * callOi * 0.3),
        putOiChange: Math.round((rand() - 0.4) * putOi * 0.3),
      })
    }
    // max pain: strike minimising total payout to option buyers
    for (const test of rows) {
      let total = 0
      for (const row of rows) {
        if (test.strike > row.strike) total += (test.strike - row.strike) * row.callOi
        if (test.strike < row.strike) total += (row.strike - test.strike) * row.putOi
      }
      if (total < minTotal) {
        minTotal = total
        maxPain = test.strike
      }
    }
    chain.expiries.push({
      expiry: date.toISOString().slice(0, 10),
      daysToExpiry: days,
      rows,
      atmStrike,
      maxPain,
      pcr: callOiSum > 0 ? r2(putOiSum / callOiSum) : 0,
    })
    chain.totalCallOi += callOiSum
    chain.totalPutOi += putOiSum
  }
  chain.pcr = chain.totalCallOi > 0 ? r2(chain.totalPutOi / chain.totalCallOi) : 0
  chain.maxPain = chain.expiries[0]?.maxPain ?? atmStrike
  chain.ivAvg = baseIv * 100
  return chain
}

function r2(x: number) { return Math.round(x * 100) / 100 }
function r1(x: number) { return Math.round(x * 10) / 10 }
function r4(x: number) { return Math.round(x * 10000) / 10000 }

/** futures chain — priced with cost-of-carry */
export interface FutureRow {
  expiry: string
  days: number
  ltp: number
  change: number
  changePct: number
  oi: number
  volume: number
  basis: number
}

export function futuresChain(symbol: string, now = Date.now()): FutureRow[] {
  const q = liveQuote(symbol, now)
  const r = 0.0655
  const expiries = nextExpiries(3, now)
  return expiries.map(({ date, days }) => {
    const rand = mulberry32(hashStr(`${symbol}:FUT:${date.toISOString().slice(0, 10)}`))
    const carry = q.ltp * (Math.exp(r * days / 365) - 1)
    const ltp = r2(q.ltp + carry + (rand() - 0.5) * q.ltp * 0.002)
    const prev = r2(ltp / (1 + (rand() - 0.48) * 0.01))
    return {
      expiry: date.toISOString().slice(0, 10),
      days,
      ltp,
      change: r2(ltp - prev),
      changePct: r2(((ltp - prev) / prev) * 100),
      oi: Math.round(40000 + rand() * 900000),
      volume: Math.round(20000 + rand() * 400000),
      basis: r2(ltp - q.ltp),
    }
  })
}
