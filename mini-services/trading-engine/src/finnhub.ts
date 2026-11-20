/**
 * Finnhub provider — tier-1 real-time source for the US market (env-gated).
 *
 * Two independent feeds, both committing REAL upstream data only:
 *   1. WebSocket trades stream (wss://ws.finnhub.io) — real-time US trades
 *      while the US market is open; auto-reconnect with backoff + resubscribe.
 *   2. REST quote poller — rate-budgeted well inside the 60 calls/min free
 *      limit; serves the last traded price whenever the socket is quiet
 *      (closed market included) and acts as an independent fallback if the
 *      websocket dies.
 *
 * Verified live against the free tier: US symbols (AAPL/MSFT/…) answer the
 * v1 quote endpoint, NSE symbols ({SYM}.NS) are NOT served. This module
 * therefore only accepts plain US tickers — NSE stays on angel/yahoo.
 * Every failure is caught: finnhub going down only means yahoo takes over.
 */
import { FinnhubProvider, type ProviderQuote } from '@shared/providers/market-data'
import { getUSMarketStatus } from '@shared/market-hours'
import { providerHealth, resolveSymbol } from './resolver'
import { mergeLtpIntoQuote } from './angel'

const WS_URL_BASE = 'wss://ws.finnhub.io?token='
const WATCHDOG_MS = 20_000
/** reconnect backoff: 5s → 10s → 20s → 40s → capped 60s */
const MAX_BACKOFF_MS = 60_000
/** websocket considered dead if silent this long while the US market is open */
const WS_SILENT_LIMIT_MS = 90_000
/** REST poll cadence (rate budget: 10 symbols × 1 call/min ≈ 10% of the free limit) */
const REST_POLL_MS = Math.max(Number(process.env.FINNHUB_REST_POLL_MS ?? 60_000), 20_000)
/** max symbols fetched per REST cycle (25 calls/cycle stays far below 60/min) */
const REST_CHUNK = 25

export function finnhubConfigured(): boolean {
  return !!process.env.FINNHUB_API_KEY
}

/** plain US ticker — no .NS/.BO suffix, no index caret, no lowercase junk */
function isUsTicker(symbol: string): boolean {
  return /^[A-Z][A-Z.]{0,14}$/.test(symbol) && !symbol.endsWith('.NS') && !symbol.endsWith('.BO')
}

export function usSymbolsFrom(activeSymbols: Iterable<string>): string[] {
  return Array.from(new Set(Array.from(activeSymbols).filter(isUsTicker)))
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

type OnQuote = (quote: ProviderQuote) => void

let running = false
let ws: WebSocket | null = null
let wsConnected = false
let lastTradeAt = 0
let subscribedSymbols: string[] = []
let reconnectAttempts = 0
let reconnectTimer: NodeJS.Timeout | null = null
let restCursor = 0
let lastRestOkAt = 0
let lastRestErrorAt = 0

function updateStatus(): void {
  const h = providerHealth.finnhub
  h.wsConnected = wsConnected
  const restFresh = Date.now() - Math.max(lastRestOkAt, 0) < REST_POLL_MS * 2.5
  if (wsConnected || restFresh) {
    h.status = 'live'
  } else if (Date.now() - lastRestErrorAt < REST_POLL_MS * 2.5 && h.lastError) {
    h.status = 'error'
  } else {
    h.status = 'connecting'
  }
}

function connectWs(apiKey: string, subscribed: string[], onQuote: OnQuote): void {
  try {
    ws?.close?.()
  } catch {
    /* previous socket already dead */
  }
  wsConnected = false
  updateStatus()
  ws = new WebSocket(`${WS_URL_BASE}${apiKey}`)

  ws.onopen = () => {
    wsConnected = true
    reconnectAttempts = 0
    providerHealth.finnhub.lastError = null
    updateStatus()
    for (const s of subscribed) {
      try {
        ws?.send(JSON.stringify({ type: 'subscribe', symbol: s }))
      } catch {
        /* individual subscribe failure is non-fatal */
      }
    }
    console.log(`[finnhub] websocket live — ${subscribed.length} US symbols subscribed`)
  }

  ws.onmessage = (ev: MessageEvent) => {
    try {
      const msg = JSON.parse(String(ev.data)) as {
        type?: string
        data?: Array<{ s?: string; p?: number; t?: number }>
      }
      if (msg.type !== 'trade' || !Array.isArray(msg.data)) return
      lastTradeAt = Date.now()
      providerHealth.finnhub.lastTickAt = lastTradeAt
      providerHealth.finnhub.status = 'live'
      providerHealth.finnhub.lastError = null
      for (const tr of msg.data) {
        const symbol = tr.s
        const price = tr.p
        if (!symbol || typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue
        onQuote(mergeTrade(symbol, price, typeof tr.t === 'number' ? tr.t : Date.now()))
      }
    } catch {
      /* malformed frame — skip */
    }
  }

  ws.onerror = () => {
    providerHealth.finnhub.lastError = 'websocket error'
    updateStatus()
  }

  ws.onclose = () => {
    wsConnected = false
    updateStatus()
    if (!running) return
    const delay = Math.min(5000 * 2 ** reconnectAttempts, MAX_BACKOFF_MS)
    reconnectAttempts++
    console.warn(`[finnhub] ws closed — reconnect in ${Math.round(delay / 1000)}s`)
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
      if (running) connectWs(apiKey, subscribedSymbols, onQuote)
    }, delay)
  }
}

/** merge a bare trade price into the best known full quote (OHLC context kept) */
function mergeTrade(symbol: string, price: number, providerTs: number): ProviderQuote {
  const prevFull = resolveSymbol(symbol)?.quote ?? null
  return mergeLtpIntoQuote(symbol, price, providerTs, prevFull, 'US')
}

/** rate-budgeted REST poller — rotates through US symbols, chunk per cycle */
async function restCycle(restProvider: FinnhubProvider, symbols: string[], onQuote: OnQuote): Promise<void> {
  const chunk: string[] = []
  for (let i = 0; i < Math.min(REST_CHUNK, symbols.length); i++) {
    chunk.push(symbols[(restCursor + i) % symbols.length])
  }
  restCursor = (restCursor + chunk.length) % Math.max(symbols.length, 1)
  if (chunk.length === 0) return
  try {
    const quotes = await restProvider.getQuotes(chunk)
    lastRestOkAt = Date.now()
    providerHealth.finnhub.lastRestPollAt = lastRestOkAt
    providerHealth.finnhub.restCalls += chunk.length
    providerHealth.finnhub.lastError = null
    updateStatus()
    for (const q of quotes) onQuote(q)
  } catch (err) {
    lastRestErrorAt = Date.now()
    providerHealth.finnhub.lastError = err instanceof Error ? err.message : String(err)
    updateStatus()
    console.warn('[finnhub] rest poll failed:', providerHealth.finnhub.lastError)
  }
}

export async function start(activeSymbols: string[], onQuote: OnQuote): Promise<void> {
  if (!finnhubConfigured()) {
    console.log('[finnhub] disabled — set FINNHUB_API_KEY to enable US real-time trades')
    return
  }
  const apiKey = process.env.FINNHUB_API_KEY!
  const symbols = usSymbolsFrom(activeSymbols)
  if (symbols.length === 0) {
    console.log('[finnhub] no US symbols in the active set — feed not started')
    return
  }
  running = true
  subscribedSymbols = symbols
  providerHealth.finnhub.enabled = true
  providerHealth.finnhub.symbols = symbols.length
  providerHealth.finnhub.status = 'connecting'
  console.log(`[finnhub] starting — ws trades + rest poller for ${symbols.length} US symbols (${REST_POLL_MS / 1000}s cadence)`)

  // websocket trades (real-time while US market is open)
  connectWs(apiKey, symbols, onQuote)

  // watchdog: silent socket during US hours → force reconnect; status upkeep
  setInterval(() => {
    if (!running) return
    const usOpen = getUSMarketStatus().isOpen
    const silent = Date.now() - lastTradeAt > WS_SILENT_LIMIT_MS
    if (usOpen && wsConnected && silent) {
      console.warn(`[finnhub] watchdog: ws silent ${Math.round((Date.now() - lastTradeAt) / 1000)}s during US hours — reconnecting`)
      connectWs(apiKey, subscribedSymbols, onQuote)
    }
    updateStatus()
  }, WATCHDOG_MS)

  // REST poller — independent second path, always on (serves last close
  // outside market hours and rescues US symbols if the socket dies)
  const restProvider = new FinnhubProvider(apiKey)
  void restCycle(restProvider, symbols, onQuote)
  setInterval(() => {
    if (running) void restCycle(restProvider, symbols, onQuote)
  }, REST_POLL_MS)
}

export function stop(): void {
  running = false
  if (reconnectTimer) clearTimeout(reconnectTimer)
  try {
    ws?.close()
  } catch {
    /* already closed */
  }
  wsConnected = false
}
