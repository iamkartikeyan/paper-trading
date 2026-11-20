'use client'

/**
 * REST fallback watchdog — guarantees the UI always has real price data,
 * even when the websocket can't connect (mobile networks, proxies, VPNs).
 *
 * While the socket is not delivering fresh ticks, this polls the REST layer
 * (same engine cache the websocket streams from) and feeds the live store.
 * Data may be a few seconds old — real prices, never simulated.
 */
import { useLiveStore, hydrateLocalLastKnown } from '@/stores/live-store'

let started = false
let cycle = 0

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

async function tick(): Promise<void> {
  const st = useLiveStore.getState()
  const socketDelivering = st.connection === 'CONNECTED' && Date.now() - st.lastTickAt < 20000
  if (socketDelivering) return // socket is healthy — REST fallback not needed

  // 1) quotes for everything the user is watching (or the core set)
  const syms = st.subscribedSymbols.size > 0 ? Array.from(st.subscribedSymbols).slice(0, 60) : []
  const q = await fetchJson<{ ticks: any[] }>(`/api/market/quotes${syms.length ? `?symbols=${encodeURIComponent(syms.join(','))}` : ''}`)
  if (q?.ticks?.length) useLiveStore.getState().applyTicks(q.ticks)

  // 2) indices every cycle (small payload)
  const idx = await fetchJson<{ indices: any[] }>('/api/market/indices')
  if (idx?.indices?.length) useLiveStore.getState().applyIndices(idx.indices)

  // 3) heavier payloads every 3rd cycle (~15s)
  if (cycle % 3 === 0) {
    const gl = await fetchJson<any>('/api/market/gainers-losers')
    if (gl) useLiveStore.getState().applyGainersLosers(gl)
  }

  // 4) market status / engine quality
  const s = await fetchJson<{ market: { open: boolean; phase: string; istTime: string }; engine: { quality?: string } | null }>('/api/market/status')
  if (s?.market) {
    useLiveStore.getState().applyMarketStatus({
      marketOpen: s.market.open,
      phase: (s.market.phase ?? 'CLOSED') as 'PRE_OPEN' | 'OPEN' | 'CLOSED',
      data: (s.engine?.quality as any) ?? 'STALE',
      serverTime: Date.now(),
      istTime: s.market.istTime,
    })
  }
}

/** Idempotent — call once at app bootstrap alongside ensureSocket(). */
export function ensureRestFallback(): void {
  if (started) return
  started = true
  // layer 4 — browser localStorage: the user's last known real prices, shown
  // instantly on repeat visits even before the first network round-trip
  hydrateLocalLastKnown()
  setTimeout(tick, 1200) // first fill fast, before the socket handshake finishes
  setInterval(() => {
    cycle++
    tick()
  }, 5000)
}
