/**
 * Ingest service — multi-provider feed layer.
 *
 * Every provider writes into the per-symbol resolver (see ./resolver.ts):
 *   1. angel   — SmartAPI WebSocketV2 LTP ticks (tier-1 NSE, env-gated, optional)
 *   2. finnhub — WebSocket trades + REST poller (tier-1 US, env-gated, optional)
 *   3. yahoo   — polling quotes (tier-2 backup, keyless, may rate-limit)
 *   4. sim     — anchored micro-walk around the newest REAL price (movement)
 *   5. disk    — last-known.json real prices (survives restarts, stale:true)
 *
 * A single commit path validates, stamps provenance, resolves the per-symbol
 * winner, updates engine state, fans out over socket.io and feeds the
 * matching/alerts workers. Failover and failback are automatic: the resolver
 * just picks the freshest source in priority order, every time.
 */
import type { Server } from 'socket.io'
import { WS_EVENTS, type QuoteTick, type BatchTicksPayload, type GainersLosersPayload } from '@shared/socket-events'
import { YahooFinanceProvider, LocalLiveProvider, ProviderError, type ProviderQuote } from '@shared/providers/market-data'
import { INDEX_SYMBOLS, NSE_UNIVERSE, US_UNIVERSE, isIndexSymbol } from '@shared/universe'
import { getMarketStatus, getUSMarketStatus } from '@shared/market-hours'
import { getCache } from '@shared/cache'
import { state } from './state'
import {
  recordQuote,
  resolveSymbol,
  anchoredSimQuote,
  loadLastKnown,
  persistLastKnown,
  providerHealth,
  FRESH_MS,
  type SourceName,
  type ResolvedQuote,
} from './resolver'
import { start as startAngelFeed, mergeLtpIntoQuote } from './angel'
import { start as startFinnhubFeed } from './finnhub'
import { runMatchingWorker } from './matching-worker'
import { runAlertsWorker } from './alerts-worker'
import { repoDb } from '@server/execution-repository'

/**
 * The polling provider: Yahoo (real, keyless) unless MARKET_DATA_PROVIDER is
 * explicitly local/sim. The resolver IS the failover brain now — we use the
 * plain Yahoo provider (not HybridProvider) so that failures THROW and the
 * sim/disk tiers take over honestly, instead of silently relabeling sim
 * prices as upstream data.
 */
const providerMode = (process.env.MARKET_DATA_PROVIDER ?? 'yahoo').toLowerCase()
const pollingRealData = providerMode !== 'local' && providerMode !== 'sim'
export let provider = pollingRealData ? new YahooFinanceProvider() : new LocalLiveProvider()

export function recreateProvider() {
  provider = pollingRealData ? new YahooFinanceProvider() : new LocalLiveProvider()
}

const OPEN_POLL_MS = Number(process.env.POLL_INTERVAL_OPEN_MS ?? 5000)
const CLOSED_POLL_MS = Number(process.env.POLL_INTERVAL_CLOSED_MS ?? 60000)
const SIM_FILL_MS = 2500
const WORKER_FLUSH_MS = 2000
const MAX_BACKOFF_MS = 60000
let backoffMs = 0
let yahooStopped = false
let globalIo: Server | null = null

/** ticks awaiting the matching/alerts workers (latest per symbol) */
const pendingWorkerTicks = new Map<string, QuoteTick>()

/** Dynamic symbols from DB: watchlists, holdings, alerts, open orders. */
export async function refreshDynamicSymbols(): Promise<void> {
  try {
    const [wlItems, holdings, alerts, openOrders] = await Promise.all([
      repoDb.watchlistItem.findMany({ select: { symbol: true } }),
      repoDb.holding.findMany({ where: { quantity: { gt: 0 } }, select: { symbol: true } }),
      repoDb.priceAlert.findMany({ where: { isTriggered: false }, select: { symbol: true } }),
      repoDb.order.findMany({ where: { status: { in: ['OPEN', 'PARTIALLY_FILLED', 'PENDING', 'QUEUED'] } }, select: { symbol: true } }),
    ])
    const dynamic = new Set<string>()
    for (const rows of [wlItems, holdings, alerts, openOrders]) for (const r of rows) dynamic.add(r.symbol)
    state.dynamicSymbols = dynamic
    state.lastSymbolRefresh = Date.now()
    rebuildActiveSymbols()
  } catch (err) {
    console.error('[ingest] dynamic symbol refresh failed:', err)
  }
}

export function rebuildActiveSymbols(): void {
  const symbols = new Set<string>([...INDEX_SYMBOLS, ...NSE_UNIVERSE])
  if ((process.env.ENABLE_US_MARKET ?? 'true') === 'true') for (const s of US_UNIVERSE) symbols.add(s)
  for (const s of state.dynamicSymbols) symbols.add(s)
  // cap sized for the local engine (no upstream rate limits in sim mode)
  state.activeSymbols = new Set(Array.from(symbols).slice(0, 260))
}

// ---------------------------------------------------------------------------
// Commit path — the ONLY way quotes reach state / sockets / workers
// ---------------------------------------------------------------------------

function toTick(symbol: string, resolved: ResolvedQuote): QuoteTick {
  const q = resolved.quote
  const label =
    resolved.source === 'sim'
      ? 'sim:anchored'
      : resolved.source === 'disk'
        ? 'last-known'
        : `${resolved.source}:${(q.exchange || 'NSE').toUpperCase()}`
  return {
    symbol,
    ltp: q.ltp,
    change: q.change,
    changePct: q.changePct,
    prevClose: q.prevClose,
    open: q.open,
    dayHigh: q.dayHigh,
    dayLow: q.dayLow,
    volume: q.volume,
    ts: q.ts,
    receivedAt: Date.now(),
    source: label,
    stale: resolved.stale,
    ...(q.name != null ? { name: q.name } : {}),
    ...(q.marketCap != null ? { marketCap: q.marketCap } : {}),
    ...(q.fiftyTwoWeekHigh != null ? { fiftyTwoWeekHigh: q.fiftyTwoWeekHigh } : {}),
    ...(q.fiftyTwoWeekLow != null ? { fiftyTwoWeekLow: q.fiftyTwoWeekLow } : {}),
    ...(q.trailingPE != null ? { trailingPE: q.trailingPE } : {}),
    ...(q.priceToBook != null ? { priceToBook: q.priceToBook } : {}),
    ...(q.eps != null ? { eps: q.eps } : {}),
    ...(q.bid != null ? { bid: q.bid } : {}),
    ...(q.ask != null ? { ask: q.ask } : {}),
  }
}

function fanOutTick(tick: QuoteTick): void {
  if (!globalIo) return
  const marketOpen = getMarketStatus().isOpen
  const payload: BatchTicksPayload = { ticks: [tick], marketOpen, serverTime: Date.now() }
  globalIo.to(`symbol:${tick.symbol}`).emit(WS_EVENTS.BATCH_TICKS, payload)
  if (isIndexSymbol(tick.symbol)) globalIo.emit(WS_EVENTS.INDICES_TICK, { indices: [tick] })
}

function commitQuote(source: SourceName, quote: ProviderQuote): void {
  recordQuote(source, quote)
  if (source === 'angel' || source === 'finnhub' || source === 'yahoo') {
    if (quote.prevClose) state.prevCloses.set(quote.symbol, quote.prevClose)
    state.lastTickAt = Date.now()
    state.tickCount++
    state.consecutiveFailures = 0
    state.lastError = null
  }
  const resolved = resolveSymbol(quote.symbol)
  if (!resolved) return
  const tick = toTick(quote.symbol, resolved)
  const prev = state.quotes.get(quote.symbol)
  const changed = !prev || prev.ltp !== tick.ltp || prev.source !== tick.source || prev.stale !== tick.stale
  state.quotes.set(quote.symbol, tick)
  void getCache().set(`quote:${quote.symbol}`, tick, 30).catch(() => {})
  if (changed) fanOutTick(tick)
  pendingWorkerTicks.set(quote.symbol, tick)
}

// ---------------------------------------------------------------------------
// Provider 2 — Yahoo polling loop (tier-2; also drives session transitions)
// ---------------------------------------------------------------------------

async function pollOnce(): Promise<void> {
  const symbols = Array.from(state.activeSymbols)
  if (symbols.length === 0) return
  state.requestCount++
  const quotes = await provider.getQuotes(symbols)
  if (quotes.length === 0) throw new ProviderError('Provider returned no quotes', 'UPSTREAM')
  providerHealth.yahoo.status = 'ok'
  providerHealth.yahoo.lastPollAt = Date.now()
  providerHealth.yahoo.lastQuoteCount = quotes.length
  providerHealth.yahoo.lastError = null
  // honest labeling: an explicitly-simulated provider is committed as sim,
  // never disguised as upstream data
  for (const q of quotes) commitQuote(pollingRealData ? 'yahoo' : 'sim', q)
}

function broadcastMarketStatus(marketOpen = getMarketStatus().isOpen): void {
  const status = getMarketStatus()
  ;globalIo?.emit(WS_EVENTS.MARKET_STATUS, {
    marketOpen,
    phase: status.phase,
    data: state.quality,
    serverTime: Date.now(),
    istTime: status.istTime,
  })
}

/** market-open/close transitions per market (queued recovery, DAY-order expiry) */
async function handleSessionTransitions(market: 'NSE' | 'US', prevOpen: boolean, nowOpen: boolean): Promise<void> {
  const { runQueuedRecovery, expireDayOrders } = await import('./session-lifecycle')
  if (!prevOpen && nowOpen) {
    console.log(`[ingest] ${market} market OPEN — recovering QUEUED/PENDING orders`)
    await runQueuedRecovery(market)
  }
  if (prevOpen && !nowOpen) {
    console.log(`[ingest] ${market} market CLOSED — expiring unfilled DAY orders`)
    await expireDayOrders(market)
    broadcastMarketStatus()
  }
}

let lastKnownNseOpen = getMarketStatus().isOpen
let lastKnownUsOpen = false

async function yahooLoop(): Promise<void> {
  while (!yahooStopped) {
    const status = getMarketStatus()
    const usOpen = getUSMarketStatus().isOpen
    const interval = status.isOpen || usOpen ? OPEN_POLL_MS : CLOSED_POLL_MS
    try {
      const usStatus = getUSMarketStatus()
      if (status.isOpen && !lastKnownNseOpen) await handleSessionTransitions('NSE', lastKnownNseOpen, true)
      if (!status.isOpen && lastKnownNseOpen) await handleSessionTransitions('NSE', lastKnownNseOpen, false)
      lastKnownNseOpen = status.isOpen
      if (usStatus.isOpen && !lastKnownUsOpen) await handleSessionTransitions('US', lastKnownUsOpen, true)
      if (!usStatus.isOpen && lastKnownUsOpen) await handleSessionTransitions('US', lastKnownUsOpen, false)
      lastKnownUsOpen = usStatus.isOpen

      // periodic dynamic symbol refresh (60s)
      if (Date.now() - state.lastSymbolRefresh > 60000) await refreshDynamicSymbols()

      await pollOnce()
      backoffMs = 0
      state.pollIntervalMs = interval
      await sleep(interval)
    } catch (err) {
      state.consecutiveFailures++
      const code = err instanceof ProviderError ? err.code : 'NETWORK'
      state.lastError = err instanceof Error ? err.message : String(err)
      providerHealth.yahoo.status = 'failing'
      providerHealth.yahoo.lastError = state.lastError
      console.error(`[ingest] yahoo poll failed (${state.consecutiveFailures}x, ${code}) — sim/disk keep serving:`, state.lastError)
      backoffMs = Math.min(backoffMs === 0 ? interval : backoffMs * 2, MAX_BACKOFF_MS)
      await sleep(backoffMs + Math.random() * 500)
    }
  }
}

// ---------------------------------------------------------------------------
// Provider 3 — anchored sim gap-filler: moves only symbols with no fresh real
// AND only while their market is open. After the close, real prices freeze —
// a sim walk around the last close would be dishonest.
// ---------------------------------------------------------------------------

async function simFillCycle(): Promise<void> {
  const now = Date.now()
  const nseOpen = getMarketStatus().isOpen
  const usOpen = getUSMarketStatus().isOpen
  for (const s of state.activeSymbols) {
    const resolved = resolveSymbol(s)
    // a fresh real winner (angel/yahoo) → no sim needed for this symbol
    if (resolved && !resolved.stale && (resolved.source === 'angel' || resolved.source === 'yahoo')) continue
    // market closed → freeze at the real last close; no synthetic movement
    const isIndian = s.endsWith('.NS') || s.endsWith('.BO') || s.startsWith('^NSE') || s.startsWith('^BSE')
    if (!(isIndian ? nseOpen : usOpen)) continue
    const q = await anchoredSimQuote(s, now)
    if (q) commitQuote('sim', q)
  }
}

// ---------------------------------------------------------------------------
// Quality + gainers/losers + worker flush housekeeping
// ---------------------------------------------------------------------------

function updateQuality(): void {
  const realFreshMs = Math.max(FRESH_MS.yahoo, state.pollIntervalMs * 2)
  const realFresh = Date.now() - providerHealth.lastRealTickAt < realFreshMs
  const newQuality: 'LIVE' | 'STALE' | 'DISCONNECTED' = state.quotes.size === 0 ? 'DISCONNECTED' : realFresh ? 'LIVE' : 'STALE'
  if (state.quality !== newQuality) {
    state.quality = newQuality
    broadcastMarketStatus()
  }
}

let lastGainersLosersAt = 0

function broadcastGainersLosers(): void {
  if (!globalIo) return
  if (Date.now() - lastGainersLosersAt < 30000) return
  lastGainersLosersAt = Date.now()
  const ranked = Array.from(state.quotes.values())
    .filter(t => !isIndexSymbol(t.symbol) && t.volume > 0 && !t.stale && !t.source?.startsWith('sim'))
    .sort((a, b) => b.changePct - a.changePct)
  const payload: GainersLosersPayload = {
    gainers: ranked.slice(0, 5).map(t => ({ symbol: t.symbol, ltp: t.ltp, changePct: t.changePct })),
    losers: ranked.slice(-5).reverse().map(t => ({ symbol: t.symbol, ltp: t.ltp, changePct: t.changePct })),
  }
  globalIo.emit(WS_EVENTS.GAINERS_LOSERS, payload)
}

async function flushWorkers(): Promise<void> {
  if (pendingWorkerTicks.size === 0) return
  const ticks = Array.from(pendingWorkerTicks.values())
  pendingWorkerTicks.clear()
  const marketOpen = getMarketStatus().isOpen
  try {
    await runMatchingWorker(ticks, marketOpen)
  } catch (err) {
    console.error('[ingest] matching worker error:', err)
  }
  try {
    await runAlertsWorker(ticks)
  } catch (err) {
    console.error('[ingest] alerts worker error:', err)
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export function startIngest(io_: Server): void {
  globalIo = io_
  yahooStopped = false
  backoffMs = 0
  state.pollIntervalMs = OPEN_POLL_MS

  // layer 4 (server disk): restore last-known real prices before anything else
  loadLastKnown()

  void yahooLoop()
  setInterval(() => simFillCycle().catch(err => console.warn('[ingest] sim fill error:', err)), SIM_FILL_MS)
  setInterval(() => flushWorkers().catch(err => console.warn('[ingest] worker flush error:', err)), WORKER_FLUSH_MS)
  setInterval(updateQuality, 5000)
  setInterval(persistLastKnown, 10_000)
  setInterval(broadcastGainersLosers, 30_000)
  setInterval(() => broadcastMarketStatus(), 60_000)

  // provider 1 — Angel One WebSocket (tier-1 NSE). Env-gated; any failure here
  // only means yahoo/sim keep serving. Angel LTP ticks merge into the last
  // known full quote so OHLC/volume context survives.
  void startAngelFeed(Array.from(state.activeSymbols), (symbol, ltp, providerTs) => {
    try {
      const prevFull = resolveSymbol(symbol)?.quote ?? null
      commitQuote('angel', mergeLtpIntoQuote(symbol, ltp, providerTs, prevFull))
    } catch {
      /* never let an angel tick crash the engine */
    }
  }).catch(err => console.warn('[angel] feed stopped:', err instanceof Error ? err.message : err))

  // provider 1b — Finnhub WebSocket + REST poller (tier-1 US market, env-gated
  // by FINNHUB_API_KEY). Independent of yahoo: if yahoo dies, US symbols still
  // have their own live real source. The module filters US tickers itself and
  // rate-budgets REST to stay far inside the 60 calls/min free limit.
  void startFinnhubFeed(Array.from(state.activeSymbols), (quote: ProviderQuote) => {
    try {
      commitQuote('finnhub', quote)
    } catch {
      /* never let a finnhub tick crash the engine */
    }
  }).catch(err => console.warn('[finnhub] feed stopped:', err instanceof Error ? err.message : err))

  updateQuality()
}

export function stopIngest(): void {
  yahooStopped = true
}

export function getQuote(symbol: string): QuoteTick | null {
  return state.quotes.get(symbol) ?? resolveTick(symbol)
}

/** resolved winner per symbol — always fresh-resolved, never a frozen copy */
export function resolveTick(symbol: string): QuoteTick | null {
  const resolved = resolveSymbol(symbol)
  return resolved ? toTick(symbol, resolved) : null
}

export function getQuotes(symbols: string[]): QuoteTick[] {
  const out: QuoteTick[] = []
  for (const s of symbols) {
    const tick = state.quotes.get(s) ?? resolveTick(s)
    if (tick) out.push(tick)
  }
  return out
}

/** On-demand single-symbol fetch (internal/execute when cache is cold).
 *  Tries the upstream provider first, then falls back to the resolver. */
export async function fetchQuoteNow(symbol: string): Promise<QuoteTick | null> {
  try {
    state.requestCount++
    const quotes = await provider.getQuotes([symbol])
    if (quotes[0]) commitQuote(pollingRealData ? 'yahoo' : 'sim', quotes[0])
  } catch (err) {
    providerHealth.yahoo.lastError = err instanceof Error ? err.message : String(err)
  }
  return getQuote(symbol)
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}
