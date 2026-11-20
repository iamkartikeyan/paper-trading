/**
 * Price model — the heart of the local live market engine.
 *
 * Every price is a PURE deterministic function of (symbol, timestamp):
 *  - identical in the Next.js process and the trading-engine service
 *  - identical across restarts and refreshes
 *  - always ticking, 24×7 — the market NEVER pauses
 *
 * The 5-year daily path embeds real market history shape:
 * 2022 Russia-Ukraine correction → 2023 recovery → Jun-2024 election rally →
 * Sep-2024 correction → Apr-2025 tariff shock → 2026 new highs.
 */
import { hashStr, mulberry32, gaussian, istDayKey, istMinutesOfDay, istDayStart, clamp } from './rng'
import { COMPANY_MAP, INDEX_MAP, ETF_MAP, type CompanyInfo, type IndexInfo } from '../instruments-data'

// ---------------------------------------------------------------------------
// Macro market factor — piecewise-linear log index shaped by real events
// ---------------------------------------------------------------------------

const MACRO_ANCHORS: Array<[string, number]> = [
  ['2021-11-01', 1.0],
  ['2022-02-18', 1.045],
  ['2022-03-15', 0.935], // Russia–Ukraine shock
  ['2022-06-08', 0.995], // recovery
  ['2022-10-20', 0.915], // global rate-hike correction
  ['2023-01-20', 0.985],
  ['2023-06-15', 1.062],
  ['2023-09-15', 1.045],
  ['2023-12-28', 1.128], // year-end rally
  ['2024-03-15', 1.145],
  ['2024-06-15', 1.198], // election-results rally
  ['2024-09-27', 1.128], // post-election-froth correction
  ['2024-11-22', 1.098], // FII outflows
  ['2025-01-20', 1.105],
  ['2025-04-09', 1.052], // global tariff shock
  ['2025-07-15', 1.138], // recovery
  ['2025-10-01', 1.162],
  ['2026-01-15', 1.224],
  ['2026-04-20', 1.183],
  ['2026-08-10', 1.262],
  ['2026-11-01', 1.305], // new highs
]

function tsOfDateStr(s: string): number {
  return Date.parse(`${s}T00:00:00Z`)
}

/** macro log-index at a given UTC ms timestamp (piecewise linear) */
export function macroIndexAt(ts: number): number {
  if (ts <= tsOfDateStr(MACRO_ANCHORS[0][0])) return MACRO_ANCHORS[0][1]
  for (let i = 1; i < MACRO_ANCHORS.length; i++) {
    const [d1, v1] = MACRO_ANCHORS[i]
    if (ts <= tsOfDateStr(d1)) {
      const [d0, v0] = MACRO_ANCHORS[i - 1]
      const t0 = tsOfDateStr(d0)
      const t1 = tsOfDateStr(d1)
      const p = (ts - t0) / (t1 - t0)
      return v0 + (v1 - v0) * p
    }
  }
  return MACRO_ANCHORS[MACRO_ANCHORS.length - 1][1]
}

// ---------------------------------------------------------------------------
// Instrument resolution
// ---------------------------------------------------------------------------

export type SymKind = 'COMPANY' | 'INDEX' | 'ETF' | 'UNKNOWN'

export interface SymMeta {
  kind: SymKind
  company?: CompanyInfo
  index?: IndexInfo
  name: string
  vol: number
  beta: number
  basePrice: number
  mcapCr: number
  isVix?: boolean
}

const META_CACHE = new Map<string, SymMeta>()

export function symMeta(symbol: string): SymMeta | null {
  const cached = META_CACHE.get(symbol)
  if (cached) return cached
  let meta: SymMeta | null = null
  const company = COMPANY_MAP.get(symbol)
  if (company) {
    meta = { kind: 'COMPANY', company, name: company.name, vol: company.vol, beta: company.beta, basePrice: company.basePrice, mcapCr: company.mcapCr }
  } else {
    const idx = INDEX_MAP.get(symbol)
    if (idx) {
      meta = {
        kind: 'INDEX',
        index: idx,
        name: idx.name,
        vol: idx.vol,
        beta: idx.kind === 'GLOBAL' ? 0.35 : 1, // global indices partially correlated
        basePrice: idx.base,
        mcapCr: 0,
        isVix: symbol === '^INDIAVIX',
      }
    } else {
      const etf = ETF_MAP.get(symbol)
      if (etf) {
        meta = { kind: 'ETF', name: etf.name, vol: etf.vol, beta: 1, basePrice: etf.base, mcapCr: etf.aumCr }
      }
    }
  }
  if (meta) META_CACHE.set(symbol, meta)
  return meta
}

export function isSimSymbol(symbol: string): boolean {
  return symMeta(symbol) !== null
}

// ---------------------------------------------------------------------------
// Trading calendar (skip weekends; holidays degrade gracefully)
// ---------------------------------------------------------------------------

/** list of IST day-start timestamps for trading days in [fromTs, toTs] */
export function tradingDaysBetween(fromTs: number, toTs: number): number[] {
  const out: number[] = []
  let t = istDayStart(fromTs)
  const end = istDayStart(toTs)
  while (t <= end) {
    const wd = new Date(t + 5.5 * 3600 * 1000).getUTCDay()
    if (wd >= 1 && wd <= 5) out.push(t)
    t += 86400000
  }
  return out
}

// ---------------------------------------------------------------------------
// Daily path — 5 years of daily candles, anchored to today's base price
// ---------------------------------------------------------------------------

export interface DailyCandle {
  time: number // IST day start (ms, UTC)
  open: number
  high: number
  low: number
  close: number
  volume: number
}

const DAILY_CACHE = new Map<string, DailyCandle[]>()
const DAILY_DAYKEY = new Map<string, number>()
export const HISTORY_DAYS = 1826 // ~5 years

/** sector-ish turnover: fraction of mcap traded per day */
function turnoverFraction(mcapCr: number): number {
  if (mcapCr > 500000) return 0.0012
  if (mcapCr > 100000) return 0.0018
  if (mcapCr > 25000) return 0.0035
  if (mcapCr > 5000) return 0.006
  return 0.012
}

/** average daily volume in shares for a company */
export function baseDailyVolume(meta: SymMeta, price: number): number {
  if (meta.kind !== 'COMPANY') return Math.round(2_000_000 * (meta.basePrice > 1000 ? 1 : 4))
  const cash = meta.mcapCr * 1e7 * turnoverFraction(meta.mcapCr)
  return Math.max(5000, Math.round(cash / price))
}

export function dailyCandles(symbol: string, now = Date.now()): DailyCandle[] {
  const cacheKey = `${symbol}`
  const todayKey = istDayKey(now)
  const cached = DAILY_CACHE.get(cacheKey)
  if (cached && DAILY_DAYKEY.get(cacheKey) === todayKey) return cached

  const meta = symMeta(symbol)
  if (!meta) return []
  const days = tradingDaysBetween(now - HISTORY_DAYS * 86400000, now)
  if (days.length === 0) return []

  const seed = hashStr(symbol)
  const rand = mulberry32(seed)
  const sigmaD = meta.vol / Math.sqrt(252)

  let prevMacro = macroIndexAt(days[0] - 86400000)
  let prevClose = meta.basePrice // provisional; rescaled later
  const rawCloses: number[] = []
  const dayVolumes: number[] = []
  const opensArr: number[] = []

  for (let i = 0; i < days.length; i++) {
    const macro = macroIndexAt(days[i])
    const macroRet = macro / prevMacro - 1
    prevMacro = macro
    const z = gaussian(rand)
    const gap = gaussian(rand) * sigmaD * 0.35
    const drift = meta.kind === 'COMPANY' ? 0.0004 : 0.0003
    let ret = meta.beta * macroRet + sigmaD * z + drift
    if (meta.isVix) ret = -2.2 * macroRet + (meta.vol / Math.sqrt(252)) * gaussian(rand)
    // crash fat-tail: rare ±3σ day
    if (Math.abs(z) > 2.9) ret *= 1.6
    const open = prevClose * (1 + gap)
    const close = open * (1 + ret)
    rawCloses.push(close)
    opensArr.push(open)
    const volMult = 1 + Math.min(3.5, Math.abs(ret) / sigmaD) * 0.8
    dayVolumes.push(baseDailyVolume(meta, close) * volMult * (0.6 + rand() * 0.9))
    prevClose = close
  }

  // rescale so the last close equals the anchor base price exactly
  const scale = meta.basePrice / rawCloses[rawCloses.length - 1]
  const out: DailyCandle[] = []
  const wRand = mulberry32(seed ^ 0x5a5a)
  for (let i = 0; i < days.length; i++) {
    const open = opensArr[i] * scale
    const close = rawCloses[i] * scale
    const wick = sigmaD * (0.4 + wRand() * 0.8)
    const high = Math.max(open, close) * (1 + wick * Math.abs(gaussian(wRand)) * 0.6)
    const low = Math.min(open, close) * (1 - wick * Math.abs(gaussian(wRand)) * 0.6)
    out.push({ time: days[i], open, high, low, close, volume: Math.round(dayVolumes[i]) })
  }
  if (DAILY_CACHE.size > 400) {
    DAILY_CACHE.clear()
    DAILY_DAYKEY.clear()
  }
  DAILY_CACHE.set(cacheKey, out)
  DAILY_DAYKEY.set(cacheKey, todayKey)
  return out
}

/** previous trading day close before `ts` (uses the daily path) */
export function prevDayClose(symbol: string, now = Date.now()): number {
  const candles = dailyCandles(symbol, now)
  if (candles.length < 2) return symMeta(symbol)?.basePrice ?? 0
  // if today is a trading day and present in the path, take second-to-last
  const todayStart = istDayStart(now)
  const last = candles[candles.length - 1]
  if (last.time === todayStart) return candles[candles.length - 2].close
  return last.close
}

// ---------------------------------------------------------------------------
// Intraday minute model — continuous 24×7 ticking with realistic session shape
// ---------------------------------------------------------------------------

const NSE_OPEN_MIN = 555 // 09:15 IST
const NSE_CLOSE_MIN = 930 // 15:30 IST

/** volatility multiplier by minute of day: market-hours U-shape, quiet night */
function sessionVolMult(m: number): number {
  if (m >= NSE_OPEN_MIN && m < NSE_CLOSE_MIN) {
    if (m < NSE_OPEN_MIN + 60) return 1.55 // volatile open
    if (m >= NSE_CLOSE_MIN - 45) return 1.25 // close pickup
    return 1.0
  }
  return 0.16 // off-hours: thin but ALIVE (24×7 market)
}

function volumeMult(m: number): number {
  if (m >= NSE_OPEN_MIN && m < NSE_CLOSE_MIN) {
    if (m < NSE_OPEN_MIN + 30) return 2.2
    if (m >= NSE_CLOSE_MIN - 30) return 1.6
    return 1.0
  }
  return 0.06
}

interface IntradayState {
  dayKey: number
  dayStartTs: number
  gap: number
  closes: number[] // closes[m] = price at end of minute m (index = minute)
  highs: number[]
  lows: number[]
  volumes: number[]
  builtTo: number // number of minutes with a close computed
  macroDayRet: number
  runHigh: number
  runLow: number
  runVol: number
}

const INTRADAY_CACHE = new Map<string, IntradayState>()

function intradayState(symbol: string, now = Date.now()): IntradayState | null {
  const meta = symMeta(symbol)
  if (!meta) return null
  const dayKey = istDayKey(now)
  const dayStartTs = istDayStart(now)
  const cached = INTRADAY_CACHE.get(symbol)
  if (cached && cached.dayKey === dayKey) return cached

  const seed = hashStr(`${symbol}:${dayKey}`)
  const rand = mulberry32(seed)
  const sigmaM = (meta.vol / Math.sqrt(252 * 375)) * 1.0
  const gapSeed = gaussian(rand)
  const prevClose = prevDayClose(symbol, now)
  const gap = gapSeed * (meta.vol / Math.sqrt(252)) * 0.4
  const macroNow = macroIndexAt(now)
  const macroPrev = macroIndexAt(now - 86400000)
  const macroDayRet = macroNow / macroPrev - 1

  const st: IntradayState = {
    dayKey,
    dayStartTs,
    gap,
    closes: [],
    highs: [],
    lows: [],
    volumes: [],
    builtTo: 0,
    macroDayRet,
    runHigh: -Infinity,
    runLow: Infinity,
    runVol: 0,
  }
  // seed minute-0 open from prevClose + gap
  const open0 = prevClose * (1 + gap)
  ;(st as any).open0 = open0
  INTRADAY_CACHE.set(symbol, st)
  return st
}

/** extend the intraday minute path deterministically up to minute m (inclusive) */
function buildTo(st: IntradayState, symbol: string, m: number, now: number): void {
  const meta = symMeta(symbol)!
  const seed = hashStr(`${symbol}:${st.dayKey}`)
  const rand = mulberry32(seed)
  const sigmaM = meta.vol / Math.sqrt(252 * 375)
  const prevClose = prevDayClose(symbol, now)
  const open0 = prevClose * (1 + st.gap)
  let close = st.builtTo === 0 ? open0 : st.closes[st.builtTo - 1]
  while (st.builtTo <= m) {
    const minuteIdx = st.builtTo
    const z = gaussian(rand)
    const vm = sessionVolMult(minuteIdx)
    let ret = meta.beta * (st.macroDayRet / 375) + sigmaM * vm * z
    if (meta.isVix) ret = -(st.macroDayRet / 375) * 2.2 + (meta.vol / Math.sqrt(252 * 375)) * vm * z
    const open = close
    close = open * (1 + ret)
    const wick = Math.abs(ret) * (0.5 + rand())
    const high = Math.max(open, close) * (1 + wick * 0.5)
    const low = Math.min(open, close) * (1 - wick * 0.5)
    const vol = baseDailyVolume(meta, close) * volumeMult(minuteIdx) * (0.5 + rand()) / 375 * 6
    st.closes[minuteIdx] = close
    st.highs[minuteIdx] = high
    st.lows[minuteIdx] = low
    st.volumes[minuteIdx] = Math.max(50, Math.round(vol))
    if (high > st.runHigh) st.runHigh = high
    if (low < st.runLow) st.runLow = low
    st.runVol += st.volumes[minuteIdx]
    st.builtTo++
  }
}

/**
 * The live price of `symbol` at timestamp `ts` — a PURE function.
 * Interpolates within the current minute + deterministic per-second jitter.
 */
export function priceAt(symbol: string, ts = Date.now()): number {
  const st = intradayState(symbol, ts)
  if (!st) return 0
  const dayStart = istDayStart(ts)
  const minuteF = istMinutesOfDay(ts)
  const m = Math.min(1439, Math.floor(minuteF))
  buildTo(st, symbol, m, ts)
  const meta = symMeta(symbol)!
  const p = minuteF - m // progress within the minute [0,1)
  const openM = m === 0 ? (st as any).open0 : st.closes[m - 1]
  const closeM = st.closes[m]
  // intra-minute: ease toward the minute close with per-second micro-noise
  const secSeed = hashStr(`${symbol}:${st.dayKey}:${m}:${Math.floor(ts / 1000)}`)
  const secRand = mulberry32(secSeed)
  const jitter = (secRand() - 0.5) * 0.0006 * (meta.vol / 0.25)
  let price = openM * (1 - p) + closeM * p
  price = price * (1 + jitter)
  return Math.max(0.05, price)
}

export interface LiveQuote {
  symbol: string
  ltp: number
  prevClose: number
  open: number
  dayHigh: number
  dayLow: number
  volume: number
  change: number
  changePct: number
  ts: number
}

export function liveQuote(symbol: string, ts = Date.now()): LiveQuote {
  const st = intradayState(symbol, ts)
  if (!st) {
    const meta = symMeta(symbol)
    return { symbol, ltp: meta?.basePrice ?? 0, prevClose: meta?.basePrice ?? 0, open: meta?.basePrice ?? 0, dayHigh: meta?.basePrice ?? 0, dayLow: meta?.basePrice ?? 0, volume: 0, change: 0, changePct: 0, ts }
  }
  const m = Math.min(1439, Math.floor(istMinutesOfDay(ts)))
  buildTo(st, symbol, m, ts)
  const ltp = priceAt(symbol, ts)
  const prevClose = prevDayClose(symbol, ts)
  const open = (st as any).open0
  return {
    symbol,
    ltp,
    prevClose,
    open,
    dayHigh: Math.max(st.runHigh, ltp),
    dayLow: Math.min(st.runLow, ltp),
    volume: st.runVol,
    change: ltp - prevClose,
    changePct: prevClose > 0 ? ((ltp - prevClose) / prevClose) * 100 : 0,
    ts,
  }
}

// ---------------------------------------------------------------------------
// Intraday candles for a day (1m base, aggregated on demand)
// ---------------------------------------------------------------------------

export interface MinCandle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** 1-minute candles of a specific IST day up to `endMinute` */
export function minuteCandlesOfDay(symbol: string, dayStartTs: number, endMinute: number, now = Date.now()): MinCandle[] {
  // we can only reconstruct *today* deterministically via the live path;
  // past days get a fresh deterministic path with the same seeds
  const st = intradayState(symbol, now)
  const out: MinCandle[] = []
  if (st && st.dayStartTs === dayStartTs) {
    buildTo(st, symbol, endMinute, now)
    for (let m = 0; m <= endMinute; m++) {
      const open = m === 0 ? (st as any).open0 : st.closes[m - 1]
      out.push({ time: dayStartTs + m * 60000, open, high: st.highs[m], low: st.lows[m], close: st.closes[m], volume: st.volumes[m] })
    }
    return out
  }
  // historical day: rebuild deterministically (same seed as that day),
  // anchored so the day's final close matches the daily candle exactly
  const dayKey = istDayKey(dayStartTs + 3600000 * 12)
  const meta = symMeta(symbol)
  if (!meta) return []
  const seed = hashStr(`${symbol}:${dayKey}`)
  const rand = mulberry32(seed)
  const sigmaM = meta.vol / Math.sqrt(252 * 375)
  // find that day's daily candle
  const daily = dailyCandles(symbol, now)
  let dayCandle: DailyCandle | null = null
  for (let i = daily.length - 1; i >= 0; i--) {
    if (daily[i].time === dayStartTs) {
      dayCandle = daily[i]
      break
    }
  }
  const endMinuteEff = Math.min(endMinute, 1439)
  const nMinutes = endMinuteEff + 1
  // first pass: raw minute returns
  const rets: number[] = []
  for (let m = 0; m < nMinutes; m++) {
    const vm = sessionVolMult(m)
    rets.push(sigmaM * vm * gaussian(rand))
  }
  // anchor: cumulative return must equal dayCandle.close/dayCandle.open
  let rawCum = 1
  for (const r of rets) rawCum *= 1 + r
  const targetCum = dayCandle ? dayCandle.close / dayCandle.open : rawCum
  const adjust = Math.pow(targetCum / rawCum, 1 / nMinutes)
  let close = dayCandle ? dayCandle.open : meta.basePrice
  for (let m = 0; m < nMinutes; m++) {
    const ret = (1 + rets[m]) * adjust - 1
    const open = close
    close = open * (1 + ret)
    const wick = Math.abs(ret) * (0.5 + rand())
    const high = Math.max(open, close) * (1 + wick * 0.5)
    const low = Math.min(open, close) * (1 - wick * 0.5)
    const vol = Math.max(50, Math.round(baseDailyVolume(meta, close) * volumeMult(m) * (0.5 + rand()) / 375 * 6))
    out.push({ time: dayStartTs + m * 60000, open, high, low, close, volume: vol })
  }
  return out
}

/** aggregate minute candles into N-minute buckets */
export function aggregate(candles: MinCandle[], factor: number): MinCandle[] {
  const out: MinCandle[] = []
  for (let i = 0; i < candles.length; i += factor) {
    const bucket = candles.slice(i, i + factor)
    if (bucket.length === 0) continue
    out.push({
      time: bucket[0].time,
      open: bucket[0].open,
      high: Math.max(...bucket.map(c => c.high)),
      low: Math.min(...bucket.map(c => c.low)),
      close: bucket[bucket.length - 1].close,
      volume: bucket.reduce((s, c) => s + c.volume, 0),
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// 52-week stats
// ---------------------------------------------------------------------------

const STATS_CACHE = new Map<string, { dayKey: number; high: number; low: number }>()

export function fiftyTwoWeek(symbol: string, now = Date.now()): { high: number; low: number } {
  const dayKey = istDayKey(now)
  const c = STATS_CACHE.get(symbol)
  if (c && c.dayKey === dayKey) return { high: c.high, low: c.low }
  const daily = dailyCandles(symbol, now)
  const oneYearAgo = now - 365 * 86400000
  let high = 0
  let low = Infinity
  for (const d of daily) {
    if (d.time < oneYearAgo) continue
    if (d.high > high) high = d.high
    if (d.low < low) low = d.low
  }
  const q = liveQuote(symbol, now)
  high = Math.max(high, q.dayHigh)
  low = Math.min(low, q.dayLow)
  const res = { high: round(high), low: round(low) }
  STATS_CACHE.set(symbol, { dayKey, ...res })
  return res
}

function round(x: number): number {
  return Math.round(x * 100) / 100
}
