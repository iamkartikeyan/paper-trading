'use client'

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { prettySymbol } from '@/lib/format'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { Star } from 'lucide-react'

interface WatchlistData {
  watchlists: Array<{
    id: string
    name: string
    items: Array<{ symbol: string }>
  }>
}

/**
 * Shared watchlist star toggle for chart toolbars (CandleChart & IndexAreaChart).
 * Keeps cache synchronized with /api/watchlists across every page.
 */
export function WatchlistStarButton({
  symbol,
  label,
  showLabel = false,
  className,
}: {
  symbol: string
  label?: string
  showLabel?: boolean
  className?: string
}) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)

  const { data } = useQuery<WatchlistData>({
    queryKey: ['watchlists'],
    queryFn: () => api('/api/watchlists'),
    staleTime: 30_000,
    retry: false,
  })

  const owner = useMemo(() => {
    return (data?.watchlists ?? []).find(w => w.items?.some(i => i.symbol === symbol)) ?? null
  }, [data, symbol])

  const inWatchlist = !!owner
  const displayName = label ?? prettySymbol(symbol)

  const toggle = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (owner) {
        await api(`/api/watchlists/${owner.id}/items/${encodeURIComponent(symbol)}`, {
          method: 'DELETE',
        })
        toast.success(`Removed ${displayName} from ${owner.name}`)
      } else {
        let targetId = data?.watchlists?.[0]?.id
        let targetName = data?.watchlists?.[0]?.name ?? 'Watchlist'

        if (!targetId) {
          const created = await api<{ watchlist?: { id: string; name: string } }>('/api/watchlists', {
            method: 'POST',
            body: JSON.stringify({ name: 'Watchlist' }),
          })
          targetId = created.watchlist?.id
          targetName = created.watchlist?.name ?? 'Watchlist'
        }

        if (!targetId) {
          throw new Error('Could not find or create watchlist')
        }

        await api(`/api/watchlists/${targetId}/items`, {
          method: 'POST',
          body: JSON.stringify({ symbol }),
        })
        toast.success(`Added ${displayName} to ${targetName}`)
      }
      await qc.invalidateQueries({ queryKey: ['watchlists'] })
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (msg.toLowerCase().includes('auth') || msg.includes('401') || msg.toLowerCase().includes('unauthorized')) {
        toast.error('Please sign in to save instruments to your watchlist')
      } else {
        toast.error(msg || 'Could not update watchlist')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={inWatchlist}
      aria-label={inWatchlist ? `Remove ${displayName} from watchlist` : `Add ${displayName} to watchlist`}
      title={inWatchlist ? 'In watchlist (click to remove)' : 'Add to watchlist'}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60',
        inWatchlist
          ? 'border-amber-500/50 bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-300'
          : 'border-border bg-card text-foreground hover:bg-muted',
        className
      )}
    >
      <Star
        className={cn(
          'h-3.5 w-3.5 shrink-0 transition-transform',
          inWatchlist ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400' : 'text-muted-foreground'
        )}
      />
      {showLabel && <span>{inWatchlist ? 'Watchlisted' : 'Watchlist'}</span>}
    </button>
  )
}
