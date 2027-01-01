'use client'

import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { PriceCell, ChangePill } from './atoms'
import { prettySymbol } from '@/lib/format'
import { cn } from '@/lib/utils'
import { goStock } from '@/lib/hash-router'
import { INDEX_META } from '@shared/universe'

interface IndexQuote {
  symbol: string
  label: string
  short: string
  ltp: number
  change: number
  changePct: number
}

/** Market overview strip: NIFTY 50 · SENSEX · BANK NIFTY with live flash ticks. */
export function MarketStrip() {
  const liveIndices = useLiveStore(s => s.indices)
  const connection = useLiveStore(s => s.connection)

  // REST bootstrap (also fallback when socket down)
  const { data: rest } = useQuery<IndexQuote[]>({
    queryKey: ['indices'],
    queryFn: async () => {
      const res = await fetch('/api/market/indices')
      if (!res.ok) throw new Error('unavailable')
      const d = await res.json()
      return d.indices.map((i: any) => ({ ...i, label: i.label ?? INDEX_META[i.symbol]?.label ?? i.symbol, short: INDEX_META[i.symbol]?.short ?? i.symbol }))
    },
    refetchInterval: connection === 'CONNECTED' ? false : 15000,
    staleTime: 10000,
    retry: 1,
  })

  useEffect(() => {
    if (connection === 'CONNECTED') {
      // indices are broadcast to all clients (no explicit subscription needed),
      // but subscribe anyway so symbol rooms exist for the strip symbols
      subscribeSymbols(['^NSEI', '^BSESN', '^NSEBANK'])
    }
  }, [connection])

  const merged: IndexQuote[] = ['^NSEI', '^BSESN', '^NSEBANK'].map(symbol => {
    const live = liveIndices.find(i => i.symbol === symbol)
    if (live) return { symbol, ltp: live.ltp, change: live.change, changePct: live.changePct, label: INDEX_META[symbol]?.label ?? symbol, short: INDEX_META[symbol]?.short ?? symbol }
    const r = rest?.find(i => i.symbol === symbol)
    return r ?? { symbol, ltp: NaN, change: NaN, changePct: NaN, label: INDEX_META[symbol]?.label ?? symbol, short: INDEX_META[symbol]?.short ?? symbol }
  })

  return (
    <div className="grid grid-cols-3 divide-x divide-border overflow-hidden rounded-xl glass" role="status" aria-label="market indices">
      {merged.map(idx => (
        <button
          key={idx.symbol}
          type="button"
          onClick={() => goStock(idx.symbol)}
          className="flex min-w-0 items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 sm:px-4"
        >
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold tracking-wide text-muted-foreground">{idx.label}</div>
            <div className="text-sm font-semibold sm:text-base">
              {Number.isNaN(idx.ltp) ? (
                <span className="inline-block h-5 w-20 shimmer rounded" />
              ) : (
                <PriceCell value={idx.ltp} format="inr" className="font-semibold" />
              )}
            </div>
          </div>
          <div className="text-right">
            {Number.isNaN(idx.changePct) ? <span className="inline-block h-3.5 w-14 shimmer rounded" /> : <ChangePill change={idx.change} changePct={idx.changePct} className="block" />}
          </div>
        </button>
      ))}
    </div>
  )
}
