/**
 * Engine state + internal event bus.
 * The bus is an EventEmitter in the sandbox; Redis pub/sub in production
 * (same publish/subscribe interface — see docs/SYSTEM_DESIGN.md).
 */
import { EventEmitter } from 'events'
import type { QuoteTick } from '@shared/socket-events'
import { resolverStatus } from './resolver'

export type DataQuality = 'LIVE' | 'STALE' | 'DISCONNECTED'

class EngineState {
  quotes = new Map<string, QuoteTick>()
  prevCloses = new Map<string, number>()
  quality: DataQuality = 'DISCONNECTED'
  lastTickAt = 0
  lastError: string | null = null
  tickCount = 0
  requestCount = 0
  consecutiveFailures = 0
  pollIntervalMs = 5000
  activeSymbols = new Set<string>()
  dynamicSymbols = new Set<string>()
  lastSymbolRefresh = 0
  lastBackfillAt = 0
  startedAt = Date.now()
  bus = new EventEmitter()
  wsClients = 0

  constructor() {
    this.bus.setMaxListeners(200)
  }

  get uptimeSec(): number {
    return Math.floor((Date.now() - this.startedAt) / 1000)
  }

  /** age of the freshest tick across all symbols */
  get freshestTickAgeMs(): number {
    if (!this.lastTickAt) return Infinity
    return Date.now() - this.lastTickAt
  }

  statusPayload() {
    return {
      quality: this.quality,
      lastTickAt: this.lastTickAt,
      tickCount: this.tickCount,
      requestCount: this.requestCount,
      activeSymbols: Array.from(this.activeSymbols),
      activeSymbolCount: this.activeSymbols.size,
      wsClients: this.wsClients,
      uptimeSec: this.uptimeSec,
      pollIntervalMs: this.pollIntervalMs,
      consecutiveFailures: this.consecutiveFailures,
      lastError: this.lastError,
      provider: process.env.MARKET_DATA_PROVIDER ?? 'hybrid',
      // multi-provider resolver health: angel / yahoo / sim / disk layers
      resolver: resolverStatus(),
    }
  }
}

export const state = new EngineState()
