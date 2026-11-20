'use client'

/**
 * Socket client — single socket.io connection per browser tab.
 * Connects through the gateway: io('/?XTransformPort=3003').
 * Exponential-backoff reconnection + AUTH + SUBSCRIBE management,
 * dispatching every event into the Zustand live store.
 */
import { io, type Socket } from 'socket.io-client'
import { WS_EVENTS } from '@shared/socket-events'
import { useLiveStore } from '@/stores/live-store'
import { useAuthStore } from '@/stores/auth-store'

let socket: Socket | null = null
let desiredSymbols = new Set<string>()
let bound = false

export function getSocket(): Socket | null {
  return socket
}

function bindEvents(s: Socket): void {
  if (bound) return
  bound = true

  s.on('connect', () => {
    useLiveStore.getState().setConnection('CONNECTED')
    // re-auth + re-subscribe after (re)connect
    const token = useAuthStore.getState().accessToken
    if (token) s.emit(WS_EVENTS.AUTH, { token })
    if (desiredSymbols.size > 0) {
      s.emit(WS_EVENTS.SUBSCRIBE, { symbols: Array.from(desiredSymbols) })
    }
  })

  s.on('disconnect', () => {
    useLiveStore.getState().setConnection('DISCONNECTED')
  })

  s.on('reconnect_attempt', () => {
    useLiveStore.getState().setConnection('CONNECTING')
  })

  s.on(WS_EVENTS.AUTH_OK, () => {
    // authenticated — server joins this socket into user:{uid} room
  })

  s.on(WS_EVENTS.BATCH_TICKS, (payload: { ticks: any[] }) => {
    if (payload?.ticks?.length) useLiveStore.getState().applyTicks(payload.ticks)
  })

  s.on(WS_EVENTS.INDICES_TICK, (payload: { indices: any[] }) => {
    if (payload?.indices) useLiveStore.getState().applyIndices(payload.indices)
  })

  s.on(WS_EVENTS.GAINERS_LOSERS, (payload: any) => {
    if (payload) useLiveStore.getState().applyGainersLosers(payload)
  })

  s.on(WS_EVENTS.MARKET_STATUS, (payload: any) => {
    if (payload) useLiveStore.getState().applyMarketStatus(payload)
  })

  s.on(WS_EVENTS.PORTFOLIO_UPDATE, (payload: any) => {
    if (payload?.totals) useLiveStore.getState().applyPortfolioUpdate(payload.totals)
  })

  s.on(WS_EVENTS.ORDER_UPDATE, (payload: any) => {
    const o = payload?.order
    if (o) {
      useLiveStore.getState().pushOrderUpdate({
        id: o.id,
        symbol: o.symbol,
        side: o.side,
        type: o.type,
        status: o.status,
        quantity: o.quantity,
        filledQuantity: o.filledQuantity,
        avgFillPrice: o.avgFillPrice,
        totalCharges: o.totalCharges,
        at: Date.now(),
      })
    }
  })

  s.on(WS_EVENTS.TRADE_EXECUTED, (payload: any) => {
    const t = payload?.trade
    if (t) {
      useLiveStore.getState().pushTradeToast({
        id: t.id,
        symbol: t.symbol,
        side: t.side,
        quantity: t.quantity,
        price: t.price,
      })
    }
  })

  s.on(WS_EVENTS.ALERT_TRIGGERED, (payload: any) => {
    const a = payload?.alert
    if (a) {
      useLiveStore.getState().pushAlertTrigger({
        id: a.id,
        symbol: a.symbol,
        condition: a.condition,
        price: a.price,
        ltp: a.ltpAtTrigger,
      })
    }
  })

  s.on(WS_EVENTS.NOTIFICATION, (payload: any) => {
    if (payload) useLiveStore.getState().pushNotification(payload)
  })
}

/**
 * Socket endpoint — sandbox gateway by default (/?XTransformPort=3003).
 * Cloud deployments override at build time:
 *   NEXT_PUBLIC_WS_URL=https://tradesim-engine.onrender.com   (split services)
 *   NEXT_PUBLIC_WS_PATH=/socket.io                            (custom engine path)
 * Docker prod (Caddy): NEXT_PUBLIC_WS_URL=/ + NEXT_PUBLIC_WS_PATH=/engine-ws/socket.io
 */
const WS_URL = process.env.NEXT_PUBLIC_WS_URL || '/?XTransformPort=3003'
const WS_PATH = process.env.NEXT_PUBLIC_WS_PATH || undefined

export function ensureSocket(): Socket {
  if (socket?.connected) return socket
  if (socket) {
    bindEvents(socket)
    if (!socket.connected) socket.connect()
    return socket
  }
  socket = io(WS_URL, {
    ...(WS_PATH ? { path: WS_PATH } : {}),
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 30000,
    timeout: 12000,
  })
  bindEvents(socket)
  return socket
}

export function disconnectSocket(): void {
  socket?.disconnect()
  socket = null
  bound = false
  desiredSymbols = new Set()
}

/** subscribe to a set of symbols (additive) */
export function subscribeSymbols(symbols: string[]): void {
  const s = ensureSocket()
  const fresh = symbols.filter(x => !desiredSymbols.has(x))
  if (fresh.length === 0) return
  for (const x of fresh) desiredSymbols.add(x)
  useLiveStore.getState().setSubscribed(Array.from(desiredSymbols))
  if (s.connected) s.emit(WS_EVENTS.SUBSCRIBE, { symbols: fresh })
}

export function unsubscribeSymbols(symbols: string[]): void {
  if (!socket) return
  for (const x of symbols) desiredSymbols.delete(x)
  useLiveStore.getState().setSubscribed(Array.from(desiredSymbols))
  socket.emit(WS_EVENTS.UNSUBSCRIBE, { symbols })
}

export function authenticateSocket(token: string): void {
  const s = ensureSocket()
  s.emit(WS_EVENTS.AUTH, { token })
}
