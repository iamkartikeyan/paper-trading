'use client'

import { useEffect, useState } from 'react'
import { navigate } from '@/lib/hash-router'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { useQuery } from '@tanstack/react-query'
import { prettySymbol } from '@/lib/format'
import { openQuickOrder } from '@/lib/quick-order'
import { Search, TrendingUp, Shield } from 'lucide-react'
import { NAV_GROUPS } from './nav-config'

interface SearchHit {
  symbol: string
  name: string
  exchange: string
  type: string
}

const NAV_ACTIONS = NAV_GROUPS.flatMap(g => g.items.map(i => ({ label: `Go to ${i.label}`, icon: i.icon, to: i.to })))

/** ⌘K command palette — search any stock instantly + quick navigation. */
export function CommandPalette({ isAdmin }: { isAdmin?: boolean }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(v => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const handler = () => setOpen(true)
    window.addEventListener('open-command-palette', handler)
    return () => window.removeEventListener('open-command-palette', handler)
  }, [])

  const { data: results, isFetching } = useQuery<SearchHit[]>({
    queryKey: ['palette-search', q],
    enabled: open && q.trim().length >= 1,
    queryFn: async () => {
      const res = await fetch(`/api/market/search?q=${encodeURIComponent(q)}`)
      if (!res.ok) return []
      const d = await res.json()
      return d.results ?? []
    },
    staleTime: 30000,
  })

  const nav = (to: string) => {
    setOpen(false)
    setQ('')
    navigate(to)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="top-[20%] translate-y-0 gap-0 overflow-hidden border-border bg-popover/97 p-0 backdrop-blur-xl sm:max-w-lg">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:text-muted-foreground">
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <CommandInput
              value={q}
              onValueChange={setQ}
              placeholder="Search stocks (e.g. RELIANCE, INFY, AAPL) or jump to…"
              className="flex h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden rounded border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] text-muted-foreground sm:block">ESC</kbd>
          </div>
          <CommandList className="nice-scroll max-h-[360px] overflow-y-auto p-1.5">
            {q.trim().length >= 1 && (results?.length ?? 0) === 0 && !isFetching && <CommandEmpty className="py-6 text-sm text-muted-foreground">No matches for “{q}”</CommandEmpty>}
            {q.trim().length >= 1 && (results?.length ?? 0) > 0 && (
              <CommandGroup heading="Stocks — real market data">
                {results!.slice(0, 8).map(hit => (
                  <CommandItem
                    key={hit.symbol}
                    value={`stock-${hit.symbol}`}
                    onSelect={() => nav(`/stock/${encodeURIComponent(hit.symbol)}`)}
                    className="gap-2.5 rounded-lg px-2.5 py-2 text-sm aria-selected:bg-muted/70"
                  >
                    <TrendingUp className="h-4 w-4 shrink-0 text-up" />
                    <span className="font-semibold">{prettySymbol(hit.symbol)}</span>
                    <span className="truncate text-muted-foreground">{hit.name}</span>
                    <div className="ml-auto flex shrink-0 items-center gap-1.5">
                      {!hit.symbol.startsWith('^') && (
                        <>
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); setOpen(false); setQ(''); openQuickOrder(hit.symbol, 'BUY') }}
                            className="flex h-6 w-6 items-center justify-center rounded bg-primary text-[11px] font-extrabold text-[#042016] hover:bg-[#00B386]"
                            title={`Buy ${prettySymbol(hit.symbol)}`}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); setOpen(false); setQ(''); openQuickOrder(hit.symbol, 'SELL') }}
                            className="flex h-6 w-6 items-center justify-center rounded bg-rose-600 text-[11px] font-extrabold text-white hover:bg-rose-700"
                            title={`Sell ${prettySymbol(hit.symbol)}`}
                          >
                            S
                          </button>
                        </>
                      )}
                      <span className="rounded border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">{hit.exchange}</span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandSeparator />
            <CommandGroup heading="Navigate">
              {NAV_ACTIONS.map(action => (
                <CommandItem
                  key={action.to}
                  value={`nav-${action.label}`}
                  onSelect={() => nav(action.to)}
                  className="gap-2.5 rounded-lg px-2.5 py-2 text-sm aria-selected:bg-muted/70"
                >
                  <action.icon className="h-4 w-4 shrink-0 text-primary" />
                  {action.label}
                </CommandItem>
              ))}
              {isAdmin && (
                <CommandItem value="nav-admin" onSelect={() => nav('/admin')} className="gap-2.5 rounded-lg px-2.5 py-2 text-sm aria-selected:bg-muted/70">
                  <Shield className="h-4 w-4 shrink-0 text-amber-400" />
                  Go to Admin
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
