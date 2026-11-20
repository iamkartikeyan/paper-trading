/**
 * Internal client — typed bridge from the Next.js app to the trading-engine
 * service's token-guarded internal API (localhost only).
 */
import type { QuoteTick, GainersLosersPayload } from '@shared/socket-events'

// localhost in dev/sandbox; a cross-service URL in split deployments
// (ENGINE_INTERNAL_URL=http://engine-xxxx.ondigitalocean.app:3103 etc.)
const ENGINE_URL = process.env.ENGINE_INTERNAL_URL ?? `http://127.0.0.1:${process.env.ENGINE_INTERNAL_PORT ?? 3103}`
const TOKEN = process.env.INTERNAL_API_TOKEN ?? 'dev-internal-token'

async function call<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? 10000)
  let res: Response
  try {
    res = await fetch(`${ENGINE_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-Internal-Token': TOKEN, ...(init?.headers ?? {}) },
      signal: controller.signal,
    })
  } catch (err) {
    // network failure / connection refused / abort → engine is unavailable
    throw new EngineUnavailableError(`engine unreachable: ${err instanceof Error ? err.message : err}`)
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new EngineUnavailableError(`engine ${res.status}: ${body.slice(0, 200)}`)
  }
  return (await res.json()) as T
}

export class EngineUnavailableError extends Error {}

export function engineGetQuotes(symbols: string[]): Promise<{ ticks: QuoteTick[]; quality: string; lastTickAt: number }> {
  return call(`/internal/quotes?symbols=${encodeURIComponent(symbols.join(','))}`, { timeoutMs: 5000 })
}

export function engineGetIndices(): Promise<{ indices: QuoteTick[]; quality: string }> {
  return call('/internal/indices', { timeoutMs: 5000 })
}

export function engineGetGainersLosers(): Promise<GainersLosersPayload> {
  return call('/internal/gainers-losers', { timeoutMs: 5000 })
}

export function engineExecuteOrder(orderId: string): Promise<{
  order: any
  trade: any | null
  notes?: Array<{ code: string; message: string }>
  alreadyProcessed?: boolean
}> {
  return call('/internal/execute', { method: 'POST', body: JSON.stringify({ orderId }), timeoutMs: 15000 })
}

export function engineRefreshSymbols(): Promise<{ activeSymbols: number }> {
  return call('/internal/refresh-symbols', { method: 'POST', timeoutMs: 8000 })
}

export function engineStatus(): Promise<Record<string, any>> {
  return call('/internal/status', { timeoutMs: 5000 })
}

export function engineBackfill(symbol?: string, timeframe?: string): Promise<any> {
  return call('/internal/backfill', { method: 'POST', body: JSON.stringify({ symbol, timeframe }), timeoutMs: 120000 })
}

export function engineEmit(room: string, event: string, payload: unknown): Promise<{ ok: boolean }> {
  return call('/internal/emit', { method: 'POST', body: JSON.stringify({ room, event, payload }), timeoutMs: 5000 })
}
