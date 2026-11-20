/**
 * NSE/BSE market hours — computed in IST (Asia/Kolkata) regardless of server TZ.
 * Regular session: Mon–Fri 09:15–15:30 IST. Pre-open 09:00–09:15.
 * (Exchange trading holidays are not tracked here; a holiday simply yields no
 * fresh ticks and the UI degrades to "showing last close".)
 */

export type MarketPhase = 'PRE_OPEN' | 'OPEN' | 'CLOSED'

export interface MarketStatus {
  phase: MarketPhase
  isOpen: boolean
  istTime: string
  istDate: string
  weekday: number
  /** minutes since midnight IST */
  minutesIST: number
}

const IST_OFFSET_MIN = 330 // UTC+5:30

/**
 * True when the always-on local market engine is the active data source.
 * In that mode the market is simulated 24×7 — data and trading NEVER pause
 * (the demo must always feel live, even at 3am or on weekends).
 */
export function isSimRuntime(): boolean {
  const p = (process.env.MARKET_DATA_PROVIDER ?? 'hybrid').toLowerCase()
  return p === 'local' || p === 'sim' || p === 'hybrid' || p === ''
}

export function istNow(now: Date = new Date()): { minutes: number; weekday: number; date: Date } {
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  let minutes = utcMinutes + IST_OFFSET_MIN
  const weekdayShift = Math.floor(minutes / 1440)
  minutes = ((minutes % 1440) + 1440) % 1440
  const day = now.getUTCDay() + weekdayShift
  return { minutes, weekday: ((day % 7) + 7) % 7, date: now }
}

export function getMarketStatus(now: Date = new Date()): MarketStatus {
  const { minutes, weekday, date } = istNow(now)
  const fmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  const dateFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
  // Sim runtime: the local engine ticks 24×7 — never report CLOSED
  if (isSimRuntime()) {
    return {
      phase: 'OPEN',
      isOpen: true,
      istTime: fmt.format(date),
      istDate: dateFmt.format(date),
      weekday,
      minutesIST: minutes,
    }
  }
  const isWeekday = weekday >= 1 && weekday <= 5
  let phase: MarketPhase = 'CLOSED'
  if (isWeekday) {
    if (minutes >= 555 && minutes < 915) phase = 'OPEN' // 09:15–15:30
    else if (minutes >= 540 && minutes < 555) phase = 'PRE_OPEN' // 09:00–09:15
  }
  return {
    phase,
    isOpen: phase === 'OPEN',
    istTime: fmt.format(date),
    istDate: dateFmt.format(date),
    weekday,
    minutesIST: minutes,
  }
}

export function isMarketOpen(now: Date = new Date()): boolean {
  return getMarketStatus(now).isOpen
}

// ---------------------------------------------------------------------------
// US market hours (America/New_York, DST-aware) — optional US symbols toggle
// ---------------------------------------------------------------------------

const US_WEEKDAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])

export function getUSMarketStatus(now: Date = new Date()): MarketStatus {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  const parts = fmt.formatToParts(now)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const weekdayStr = get('weekday')
  const hour = parseInt(get('hour').replace('24', '0'), 10) || 0
  const minute = parseInt(get('minute'), 10) || 0
  const minutes = hour * 60 + minute
  const isWeekday = US_WEEKDAYS.has(weekdayStr)
  let phase: MarketPhase = 'CLOSED'
  if (isWeekday) {
    if (minutes >= 570 && minutes < 960) phase = 'OPEN' // 09:30–16:00 ET
    else if (minutes >= 540 && minutes < 570) phase = 'PRE_OPEN'
  }
  const istFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  return {
    phase,
    isOpen: phase === 'OPEN',
    istTime: istFmt.format(now),
    istDate: new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(now),
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekdayStr),
    minutesIST: minutes,
  }
}

/** Per-symbol market: NSE and BSE symbols (.NS, .BO, ^NSEI, ^BSESN…) use IST hours; everything else uses US hours. */
export function getMarketStatusForSymbol(symbol: string, now: Date = new Date()): MarketStatus {
  const upper = symbol.toUpperCase()
  if (upper.endsWith('.NS') || upper.endsWith('.BO') || upper.startsWith('^NSE') || upper.startsWith('^BSE')) {
    return getMarketStatus(now)
  }
  return getUSMarketStatus(now)
}

export type MarketKind = 'NSE' | 'US'

export function marketKindForSymbol(symbol: string): MarketKind {
  const upper = symbol.toUpperCase()
  return upper.endsWith('.NS') || upper.endsWith('.BO') || upper.startsWith('^NSE') || upper.startsWith('^BSE') ? 'NSE' : 'US'
}
