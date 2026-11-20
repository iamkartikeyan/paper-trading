/**
 * WebSocket event schema — shared between the engine service and the web client.
 * (See docs/SYSTEM_DESIGN.md §6.)
 */

export const WS_EVENTS = {
  // client → server
  AUTH: 'AUTH',
  SUBSCRIBE: 'SUBSCRIBE',
  UNSUBSCRIBE: 'UNSUBSCRIBE',
  // server → client
  AUTH_OK: 'AUTH_OK',
  AUTH_ERROR: 'AUTH_ERROR',
  BATCH_TICKS: 'BATCH_TICKS',
  INDICES_TICK: 'INDICES_TICK',
  ORDER_UPDATE: 'ORDER_UPDATE',
  TRADE_EXECUTED: 'TRADE_EXECUTED',
  PORTFOLIO_UPDATE: 'PORTFOLIO_UPDATE',
  ALERT_TRIGGERED: 'ALERT_TRIGGERED',
  MARKET_STATUS: 'MARKET_STATUS',
  NOTIFICATION: 'NOTIFICATION',
  GAINERS_LOSERS: 'GAINERS_LOSERS',
} as const

export type QuoteSource = string

export interface QuoteTick {
  symbol: string
  ltp: number
  change: number
  changePct: number
  prevClose: number
  open: number
  dayHigh: number
  dayLow: number
  volume: number
  /** provider quote timestamp (ms) */
  ts: number
  /** server receive time (ms) */
  receivedAt: number
  source: QuoteSource
  /** true when no live provider (angel/yahoo) is fresh — UI shows updated-time */
  stale?: boolean
  /** extended fields (present when the provider supplies them) */
  name?: string
  marketCap?: number
  fiftyTwoWeekHigh?: number
  fiftyTwoWeekLow?: number
  trailingPE?: number
  priceToBook?: number
  eps?: number
  bid?: number
  ask?: number
}

export interface BatchTicksPayload {
  ticks: QuoteTick[]
  marketOpen: boolean
  serverTime: number
}

export interface OrderUpdateFill {
  id: string
  quantity: number
  price: string
  charges: string
  executedAt: string
}

export interface OrderUpdatePayload {
  order: {
    id: string
    symbol: string
    side: 'BUY' | 'SELL'
    type: 'MARKET' | 'LIMIT' | 'SL' | 'SL_M'
    status: string
    quantity: number
    filledQuantity: number
    avgFillPrice: string | null
    totalCharges: string
    rejectReason?: string | null
  }
  fills: OrderUpdateFill[]
}

export interface TradeExecutedPayload {
  trade: {
    id: string
    orderId: string
    symbol: string
    side: 'BUY' | 'SELL'
    quantity: number
    price: string
    charges: string
    executedAt: string
  }
}

export interface PortfolioTotals {
  cash: string
  invested: string
  totalValue: string
  dayPnl: string
  totalPnl: string
  realizedPnl: string
  unrealizedPnl: string
}

export interface PortfolioUpdatePayload {
  totals: PortfolioTotals
}

export interface AlertTriggeredPayload {
  alert: {
    id: string
    symbol: string
    condition: 'ABOVE' | 'BELOW'
    price: string
    ltpAtTrigger: string
    triggeredAt: string
  }
}

export interface MarketStatusPayload {
  marketOpen: boolean
  phase: 'PRE_OPEN' | 'OPEN' | 'CLOSED'
  data: 'LIVE' | 'STALE' | 'DISCONNECTED'
  serverTime: number
  istTime: string
}

export interface NotificationPayload {
  id: string
  type: 'success' | 'error' | 'info'
  title: string
  body: string
  ts: number
}

export interface GainersLosersPayload {
  gainers: Array<{ symbol: string; ltp: number; changePct: number }>
  losers: Array<{ symbol: string; ltp: number; changePct: number }>
}

export interface AuthPayload {
  token: string
}

export interface SubscribePayload {
  symbols: string[]
}
