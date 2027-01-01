'use client'

import { openQuickOrder } from '@/lib/quick-order'
import { prettySymbol } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Compact Zerodha-Kite-style Buy (B) / Sell (S) quick-order buttons for
 * Watchlist rows, Positions, Markets movers/screener, and Command Palette.
 */
export function QuickTradeButtons({
  symbol,
  compact = false,
  hoverOnly = false,
  className,
}: {
  symbol: string
  compact?: boolean
  hoverOnly?: boolean
  className?: string
}) {
  if (symbol.startsWith('^')) return null
  const labelSym = prettySymbol(symbol)
  const pillCls = compact
    ? 'flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-extrabold'
    : 'rounded-md px-2.5 py-1 text-xs font-bold'

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-1',
        hoverOnly && 'opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
        className
      )}
    >
      <button
        type="button"
        onClick={e => {
          e.stopPropagation()
          openQuickOrder(symbol, 'BUY')
        }}
        title={`Buy ${labelSym}`}
        aria-label={`Buy ${labelSym}`}
        className={cn(pillCls, 'bg-primary text-[#042016] shadow-xs transition-colors hover:bg-[#00B386]')}
      >
        {compact ? 'B' : 'Buy'}
      </button>
      <button
        type="button"
        onClick={e => {
          e.stopPropagation()
          openQuickOrder(symbol, 'SELL')
        }}
        title={`Sell ${labelSym}`}
        aria-label={`Sell ${labelSym}`}
        className={cn(pillCls, 'bg-rose-600 text-white shadow-xs transition-colors hover:bg-rose-700')}
      >
        {compact ? 'S' : 'Sell'}
      </button>
    </div>
  )
}
