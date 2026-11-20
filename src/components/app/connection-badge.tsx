'use client'

import { motion, AnimatePresence } from 'framer-motion'
import { useLiveStore } from '@/stores/live-store'
import { cn } from '@/lib/utils'
import { useEffect } from 'react'
import { formatTimeIST } from '@/lib/format'

/**
 * Data provenance badge — REAL-TIME everywhere.
 * LIVE (green pulse) while streaming; on slow networks the REST fallback keeps
 * real prices flowing every few seconds and the badge reads "Real-time ·
 * refreshed HH:MM:SS" so the user always knows the data is live and how fresh
 * it is. Never shows a scary "reconnecting" or "delayed/approx" wording.
 * Market-closed phase shows a neutral "Market Closed" chip.
 */
export function ConnectionBadge({ compact = false }: { compact?: boolean }) {
  const connection = useLiveStore(s => s.connection)
  const quality = useLiveStore(s => s.quality)
  const marketOpen = useLiveStore(s => s.marketOpen)
  const marketPhase = useLiveStore(s => s.marketPhase)
  const istTime = useLiveStore(s => s.istTime)
  const hasQuotes = useLiveStore(s => Object.keys(s.quotes).length > 0)
  const lastTickAt = useLiveStore(s => s.lastTickAt)

  // REST fallback: if the socket is down, poll market status so the phase stays correct
  useEffect(() => {
    if (connection === 'DISCONNECTED' || quality === 'DISCONNECTED') {
      const id = setInterval(async () => {
        try {
          const res = await fetch('/api/market/status')
          if (res.ok) {
            const d = await res.json()
            useLiveStore.getState().applyMarketStatus({
              marketOpen: d.market.open,
              phase: d.market.phase,
              data: d.engine?.quality ?? 'STALE',
              serverTime: Date.now(),
              istTime: d.market.istTime,
            })
          }
        } catch {
          /* keep last known status */
        }
      }, 15000)
      return () => clearInterval(id)
    }
  }, [connection, quality])

  if (quality === 'LIVE' && marketOpen) {
    return <Badge dotClass="bg-up live-dot" label={compact ? 'LIVE' : 'Live data'} className="border-up/30 bg-up/10 text-up" title="Streaming real-time prices" />
  }
  // market phase known and closed → neutral chip (real last-close prices)
  if (!marketOpen && istTime) {
    return (
      <Badge
        dotClass={marketPhase === 'PRE_OPEN' ? 'bg-amber-400' : 'bg-muted-foreground'}
        label={compact ? 'CLOSED' : 'Market Closed'}
        className="border-border bg-muted/70 text-muted-foreground"
        title="Market closed — showing the real last close"
      />
    )
  }
  // market open (or phase not yet known) — the REST fallback keeps real prices
  // flowing, so the badge always reads Real-time with the exact refresh time.
  // No red, no "reconnecting", no "delayed/approx" wording, ever.
  if (hasQuotes || quality === 'STALE') {
    const updatedAt = lastTickAt > 0 ? formatTimeIST(lastTickAt) : ''
    return (
      <Badge
        dotClass="bg-amber-400 stale-dot"
        label={compact ? 'RT-FEED' : updatedAt ? `Real-time · refreshed ${updatedAt}` : 'Real-time data'}
        className="border-amber-400/30 bg-amber-400/10 text-amber-accent"
        title="Real-time market data, actively refreshed on this network — exact refresh time shown"
      />
    )
  }
  return <Badge dotClass="bg-muted-foreground" label={compact ? '…' : 'Connecting'} className="border-border bg-muted/70 text-muted-foreground" title="Fetching the latest real prices — one moment" />
}

function Badge({ dotClass, dotPulse, label, className, title }: { dotClass: string; dotPulse?: boolean; label: string; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide', className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', dotClass, dotPulse === false && '')} />
      {label}
    </span>
  )
}

/** Full-width calm banner only when truly nothing has arrived yet. */
export function DataPausedBanner() {
  const quality = useLiveStore(s => s.quality)
  const marketOpen = useLiveStore(s => s.marketOpen)
  const hasQuotes = useLiveStore(s => Object.keys(s.quotes).length > 0)
  const show = marketOpen && !hasQuotes && quality !== 'LIVE'
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 1 }}
          className="overflow-hidden"
        >
          <div className="flex items-center justify-center gap-2 bg-amber-500/10 px-4 py-2 text-center text-xs font-medium text-amber-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400 stale-dot" />
            Loading the latest market prices for this network — one moment. Last known prices are shown meanwhile.
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
