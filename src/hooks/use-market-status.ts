'use client'

/** Live market-status poll hook — REST fallback that also powers the badge
 * when the socket is disconnected (TanStack Query does the polling). */
import { useQuery } from '@tanstack/react-query'

export interface MarketStatusRest {
  market: { open: boolean; phase: string; istTime: string; istDate: string }
  engine: null | {
    quality: string
    lastTickAt: number
    tickCount: number
    wsClients: number
    activeSymbols: number
    provider: string
    uptimeSec: number
  }
}

export function useMarketStatusRest(refreshMs = 30000) {
  return useQuery<MarketStatusRest>({
    queryKey: ['market-status'],
    queryFn: async () => {
      const res = await fetch('/api/market/status')
      if (!res.ok) throw new Error('status unavailable')
      return res.json()
    },
    refetchInterval: refreshMs,
    staleTime: 10000,
  })
}
