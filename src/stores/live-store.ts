'use client'

import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { QuoteTick, MarketStatusPayload, PortfolioTotals, NotificationPayload, GainersLosersPayload } from '@shared/socket-events'
import { WS_EVENTS } from '@shared/socket-events'
import { getMarketStatus } from '@shared/market-hours'
import SEED from '@/lib/seed-snapshot.json'

/**
 * INSTANT SEED HYDRATION — the store boots with a bundled snapshot of real
 * market prices, so the very first paint always shows data. Fresh values
 * replace it within seconds via websocket or the REST fallback watchdog.
 *
 * LAYER 4 — browser localStorage: the newest prices the user has EVER seen
 * are cached locally and rehydrated on the next visit. Even if the backend,
 * the network and every provider are unreachable, this user never sees a
 * blank site — they see their last known real prices.
 */
const seed = SEED as unknown as { generatedAt: string; quality: string; indices: QuoteTick[]; quotes: Record<string, QuoteTick> }
const bootStatus = getMarketStatus()

const LS_KEY = 'ts-last-known-v1'
const LS_MAX_AGE = 7 * 24 * 3600 * 1000

function coerceTick(t: any, fallbackTs: number, source: string): QuoteTick {
  const n = (v: unknown): number => {
    const x = typeof v === 'number' ? v : Number.parseFloat(String(v))
    return Number.isFinite(x) ? x : 0
  }
  const ltp = n(t?.ltp)
  const prevClose = n(t?.prevClose) || ltp
  return {
    symbol: String(t?.symbol ?? ''),
    ltp,
    change: n(t?.change),
    changePct: n(t?.changePct),
    prevClose,
    open: n(t?.open) || ltp,
    dayHigh: n(t?.dayHigh) || ltp,
    dayLow: n(t?.dayLow) || ltp,
    volume: n(t?.volume),
    ts: n(t?.ts) || fallbackTs,
    receivedAt: n(t?.receivedAt) || fallbackTs,
    source: String(t?.source ?? source),
    stale: true,
    ...(t?.name != null ? { name: String(t.name) } : {}),
  }
}

function loadLocalLastKnown(): { quotes: Record<string, QuoteTick>; indices: QuoteTick[]; savedAt: number } | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > LS_MAX_AGE) return null
    if (!parsed.quotes || typeof parsed.quotes !== 'object') return null
    // defensive coercion — this blob was written by an older build
    const quotes: Record<string, QuoteTick> = {}
    for (const [sym, t] of Object.entries(parsed.quotes)) {
      const tick = coerceTick(t, parsed.savedAt, 'local-cache')
      if (tick.symbol && tick.ltp > 0) quotes[sym] = tick
    }
    const indices = Array.isArray(parsed.indices) ? parsed.indices.map((t: any) => coerceTick(t, parsed.savedAt, 'local-cache')).filter(t => t.symbol) : []
    if (Object.keys(quotes).length === 0) return null
    return { quotes, indices, savedAt: parsed.savedAt }
  } catch {
    return null
  }
}

/** boot-time layer-4 hydration — called once from ensureRestFallback() */
export function hydrateLocalLastKnown(): void {
  const local = loadLocalLastKnown()
  if (!local) return
  const seedTime = Date.parse(seed.generatedAt || '') || 0
  if (local.savedAt <= seedTime) return // seed snapshot is newer
  useLiveStore.getState().applyTicks(Object.values(local.quotes))
  if (local.indices.length > 0) useLiveStore.getState().applyIndices(local.indices)
}

let lastPersistAt = 0
let persistTimer: ReturnType<typeof setTimeout> | null = null

/** throttled localStorage persist — at most every 5s, best-effort, never throws */
function scheduleLocalPersist(): void {
  if (typeof window === 'undefined') return
  const now = Date.now()
  const run = () => {
    persistTimer = null
    lastPersistAt = Date.now()
    try {
      const st = useLiveStore.getState()
      const quotes: Record<string, QuoteTick> = {}
      for (const [sym, t] of Object.entries(st.quotes)) {
        if (!t || !(t.ltp > 0)) continue
        quotes[sym] = t
      }
      window.localStorage.setItem(
        LS_KEY,
        JSON.stringify({ quotes, indices: st.indices, marketOpen: st.marketOpen, savedAt: Date.now() })
      )
    } catch {
      /* private mode / quota — never break the app for a cache write */
    }
  }
  if (now - lastPersistAt >= 5000 && !persistTimer) {
    run()
    return
  }
  if (!persistTimer) persistTimer = setTimeout(run, 5000 - (now - lastPersistAt) + 50)
}

export type ConnectionState = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED'
export type DataQuality = 'LIVE' | 'STALE' | 'DISCONNECTED'

export interface LiveOrderUpdate {
  id: string
  symbol: string
  side: 'BUY' | 'SELL'
  type: string
  status: string
  quantity: number
  filledQuantity: number
  avgFillPrice: string | null
  totalCharges: string
  at: number
}

interface LiveState {
  connection: ConnectionState
  quality: DataQuality
  marketOpen: boolean
  marketPhase: string
  istTime: string
  quotes: Record<string, QuoteTick>
  prevQuotes: Record<string, QuoteTick>
  indices: QuoteTick[]
  gainersLosers: GainersLosersPayload | null
  portfolioTotals: PortfolioTotals | null
  notifications: NotificationPayload[]
  orderUpdates: LiveOrderUpdate[]
  tradeToasts: Array<{ id: string; symbol: string; side: string; quantity: number; price: string; at: number }>
  alertTriggers: Array<{ id: string; symbol: string; condition: string; price: string; ltp: string; at: number }>
  subscribedSymbols: Set<string>
  lastTickAt: number

  setConnection: (s: ConnectionState) => void
  applyMarketStatus: (p: MarketStatusPayload) => void
  applyTicks: (ticks: QuoteTick[]) => void
  applyIndices: (indices: QuoteTick[]) => void
  applyGainersLosers: (g: GainersLosersPayload) => void
  applyPortfolioUpdate: (totals: PortfolioTotals) => void
  pushNotification: (n: NotificationPayload) => void
  dismissNotification: (id: string) => void
  pushOrderUpdate: (u: LiveOrderUpdate) => void
  pushTradeToast: (t: { id: string; symbol: string; side: string; quantity: number; price: string }) => void
  pushAlertTrigger: (a: { id: string; symbol: string; condition: string; price: string; ltp: string }) => void
  setSubscribed: (symbols: string[]) => void
}

export const useLiveStore = create<LiveState>(set => ({
  connection: 'CONNECTING',
  quality: 'STALE', // seed data on screen — flips to LIVE once fresh ticks confirm
  marketOpen: bootStatus.isOpen,
  marketPhase: bootStatus.phase,
  istTime: bootStatus.istTime,
  quotes: seed.quotes,
  prevQuotes: {},
  indices: seed.indices,
  gainersLosers: null,
  portfolioTotals: null,
  notifications: [],
  orderUpdates: [],
  tradeToasts: [],
  alertTriggers: [],
  subscribedSymbols: new Set<string>(),
  lastTickAt: 0,

  setConnection: connection => set({ connection }),
  applyMarketStatus: p =>
    set({
      quality: p.data,
      marketOpen: p.marketOpen,
      marketPhase: p.phase,
      istTime: p.istTime,
    }),
  applyTicks: ticks =>
    set(state => {
      const prevQuotes = { ...state.quotes }
      const quotes = { ...state.quotes }
      for (const t of ticks) {
        if (!t || !t.symbol) continue
        // never let a corrupted tick overwrite a good one
        const ltp = Number(t.ltp)
        if (!Number.isFinite(ltp) || ltp <= 0) continue
        quotes[t.symbol] = { ...t, ltp }
      }
      scheduleLocalPersist()
      return { quotes, prevQuotes, lastTickAt: Date.now() }
    }),
  applyIndices: indices => set({ indices }),
  applyGainersLosers: gainersLosers => set({ gainersLosers }),
  applyPortfolioUpdate: portfolioTotals => set({ portfolioTotals }),
  pushNotification: n =>
    set(state => ({ notifications: [{ ...n, ts: n.ts ?? Date.now() }, ...state.notifications].slice(0, 30) })),
  dismissNotification: id => set(state => ({ notifications: state.notifications.filter(n => n.id !== id) })),
  pushOrderUpdate: u => set(state => ({ orderUpdates: [{ ...u, at: Date.now() }, ...state.orderUpdates].slice(0, 50) })),
  pushTradeToast: t => set(state => ({ tradeToasts: [{ ...t, at: Date.now() }, ...state.tradeToasts].slice(0, 20) })),
  pushAlertTrigger: a => set(state => ({ alertTriggers: [{ ...a, at: Date.now() }, ...state.alertTriggers].slice(0, 20) })),
  setSubscribed: symbols => set({ subscribedSymbols: new Set(symbols) }),
}))

/** selector-friendly: latest quote for a symbol (shallow-stable for re-renders) */
export function useQuote(symbol: string): { tick: QuoteTick | null; prev: QuoteTick | null } {
  return useLiveStore(useShallow(s => ({ tick: s.quotes[symbol] ?? null, prev: s.prevQuotes[symbol] ?? null })))
}

export { WS_EVENTS }
