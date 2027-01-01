'use client'

/** Watchlists — multiple lists, live ticking table, drag-and-drop reorder, add/remove. */
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Reorder, motion } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { PriceCell, ChangePill, StatusChip, SkeletonBox, EmptyState } from '../atoms'
import { prettySymbol, formatQty, formatSymbolMoney } from '@/lib/format'
import { goStock } from '@/lib/hash-router'
import { CompanyLogo } from '../company-logo'
import { QuickTradeButtons } from '../quick-trade-buttons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { toast } from 'sonner'
import { Plus, X, GripVertical, Search, ListPlus, Pencil, Trash2, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface WLItem {
  symbol: string
  position: number
  name: string
  ltp: number | null
  change: number | null
  changePct: number | null
  dayHigh: number | null
  dayLow: number | null
  volume: number | null
  live: boolean
}
interface WL {
  id: string
  name: string
  items: WLItem[]
}

export function WatchlistView() {
  const qc = useQueryClient()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [newListName, setNewListName] = useState('')
  const [searchQ, setSearchQ] = useState('')
  const [order, setOrder] = useState<string[] | null>(null)

  const liveQuotes = useLiveStore(s => s.quotes)
  const connection = useLiveStore(s => s.connection)

  const { data, isLoading } = useQuery({
    queryKey: ['watchlists'],
    queryFn: () => api<{ watchlists: WL[] }>('/api/watchlists'),
    refetchInterval: connection === 'CONNECTED' ? false : 20000,
  })

  const watchlists = data?.watchlists ?? []
  const active = watchlists.find(w => w.id === activeId) ?? watchlists[0] ?? null

  useEffect(() => {
    if (watchlists.length > 0 && !active) {
      const id = setTimeout(() => setActiveId(watchlists[0].id), 0)
      return () => clearTimeout(id)
    }
  }, [watchlists, active])

  // subscribe to all visible symbols
  useEffect(() => {
    const symbols = watchlists.flatMap(w => w.items.map(i => i.symbol))
    if (symbols.length > 0) subscribeSymbols(Array.from(new Set(symbols)).slice(0, 80))
  }, [watchlists])

  // search results for the add dialog
  const { data: searchRes, isFetching: searching } = useQuery({
    queryKey: ['search', searchQ],
    queryFn: () => api<any>(`/api/market/search?q=${encodeURIComponent(searchQ)}`),
    enabled: addOpen && searchQ.trim().length >= 1,
    staleTime: 30000,
  })

  const items = useMemo(() => {
    if (!active) return []
    const symbols = order ?? active.items.map(i => i.symbol)
    return symbols
      .map(sym => {
        const base = active.items.find(i => i.symbol === sym)
        if (!base) return null
        const live = liveQuotes[sym]
        return live ? { ...base, ltp: live.ltp, change: live.change, changePct: live.changePct, dayHigh: live.dayHigh, dayLow: live.dayLow, volume: live.volume, live: true } : base
      })
      .filter(Boolean) as WLItem[]
  }, [active, order, liveQuotes])

  const persistOrder = async (symbols: string[]) => {
    setOrder(symbols)
    try {
      await api(`/api/watchlists/${active!.id}/items`, { method: 'PATCH', body: JSON.stringify({ symbols }) })
      toast.success('Order saved')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const removeSymbol = async (symbol: string) => {
    if (!active) return
    try {
      await api(`/api/watchlists/${active.id}/items/${encodeURIComponent(symbol)}`, { method: 'DELETE' })
      setOrder(null)
      qc.invalidateQueries({ queryKey: ['watchlists'] })
      toast.success(`${prettySymbol(symbol)} removed`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const addSymbol = async (symbol: string, name: string) => {
    if (!active) return
    try {
      await api(`/api/watchlists/${active.id}/items`, { method: 'POST', body: JSON.stringify({ symbol }) })
      setOrder(null)
      qc.invalidateQueries({ queryKey: ['watchlists'] })
      toast.success(`${prettySymbol(symbol)} added to ${active.name}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">Watchlists</h1>
          <p className="text-xs text-muted-foreground">Live ticking prices · drag rows to reorder · click a symbol to trade</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="border-white/12 bg-muted/60" onClick={() => { setNewListName(''); setCreateOpen(true) }}>
            <ListPlus className="mr-1.5 h-3.5 w-3.5" /> New list
          </Button>
          <Button size="sm" className="gradient-primary text-foreground" onClick={() => { setAddOpen(true); setSearchQ('') }} disabled={!active}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add symbol
          </Button>
        </div>
      </div>

      {/* list tabs */}
      {watchlists.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {watchlists.map(w => (
            <button
              key={w.id}
              onClick={() => { setActiveId(w.id); setOrder(null) }}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                active?.id === w.id ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border bg-muted/60 text-muted-foreground hover:text-foreground'
              )}
            >
              {w.name} <span className="opacity-60">({w.items.length})</span>
            </button>
          ))}
        </div>
      )}

      {/* table */}
      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3, 4, 5].map(i => <SkeletonBox key={i} className="h-11 w-full" />)}</div>
      ) : !active || active.items.length === 0 ? (
        <EmptyState
          icon="search"
          title="Nothing on your watchlist yet"
          body="Add NSE/BSE/US symbols and watch their live prices tick in real time."
          action={<Button size="sm" className="gradient-primary text-foreground" onClick={() => setAddOpen(true)}>Add your first symbol</Button>}
        />
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          {/* header */}
          <div className="hidden grid-cols-[28px_1.3fr_1fr_0.9fr_1fr_1fr_0.9fr_76px_28px] gap-2 border-b border-border px-4 py-2.5 text-xs font-semibold text-muted-foreground md:grid">
            <span />
            <span>Symbol</span>
            <span className="text-right">LTP</span>
            <span className="text-right">Change</span>
            <span className="text-right">Day high</span>
            <span className="text-right">Day low</span>
            <span className="text-right">Volume</span>
            <span className="text-right">Trade</span>
            <span />
          </div>
          <Reorder.Group axis="y" values={items.map(i => i.symbol)} onReorder={persistOrder} className="divide-y divide-border/60">
            {items.map(item => (
              <Reorder.Item
                key={item.symbol}
                value={item.symbol}
                className="group grid cursor-grab grid-cols-[24px_1.3fr_auto_auto_auto_24px] items-center gap-2 px-3 py-2.5 transition-colors hover:bg-muted/60 active:cursor-grabbing md:grid-cols-[28px_1.3fr_1fr_0.9fr_1fr_1fr_0.9fr_76px_28px] md:px-4"
                whileDrag={{ scale: 1.01, boxShadow: '0 12px 30px rgba(0,0,0,0.5)', background: 'rgba(0,208,156,0.08)', zIndex: 5 }}
              >
                <GripVertical className="h-4 w-4 text-muted-foreground opacity-30 transition-opacity group-hover:opacity-80" />
                <button onClick={() => goStock(item.symbol)} className="flex min-w-0 items-center gap-2.5 text-left">
                  <CompanyLogo symbol={item.symbol} name={item.name} size={30} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold hover:text-foreground">{prettySymbol(item.symbol)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.name}</span>
                  </span>
                </button>
                <div className="text-right text-sm font-semibold">
                  {item.ltp == null ? <SkeletonBox className="ml-auto h-5 w-16" /> : <PriceCell value={item.ltp} format={item.symbol.endsWith('.NS') || item.symbol.endsWith('.BO') ? 'inr' : 'usd'} />}
                </div>
                <div className="text-right">
                  <ChangePill change={item.change} changePct={item.changePct} currency={item.symbol.endsWith('.NS') || item.symbol.endsWith('.BO') ? 'INR' : 'USD'} />
                </div>
                <span className="num hidden text-right text-xs text-muted-foreground md:block">{item.dayHigh != null ? formatSymbolMoney(item.symbol, item.dayHigh) : '—'}</span>
                <span className="num hidden text-right text-xs text-muted-foreground md:block">{item.dayLow != null ? formatSymbolMoney(item.symbol, item.dayLow) : '—'}</span>
                <span className="num hidden text-right text-xs text-muted-foreground md:block">{item.volume != null ? formatQty(item.volume) : '—'}</span>
                <QuickTradeButtons symbol={item.symbol} compact className="justify-end" />
                <button onClick={() => removeSymbol(item.symbol)} className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground opacity-100 transition hover:bg-down/15 hover:text-down sm:opacity-0 sm:group-hover:opacity-100" aria-label={`remove ${item.symbol}`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </Reorder.Item>
            ))}
          </Reorder.Group>
        </div>
      )}

      {/* add-symbol dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add symbol to {active?.name ?? 'watchlist'}</DialogTitle>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Search real stocks — RELIANCE, TCS, AAPL…" className="border-border bg-muted pl-9" />
            {searching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
          </div>
          <div className="nice-scroll max-h-72 space-y-1 overflow-y-auto">
            {(searchRes?.results ?? []).map((r: any) => (
              <button
                key={r.symbol}
                onClick={() => { addSymbol(r.symbol, r.name); setAddOpen(false) }}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-muted/70"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CompanyLogo symbol={r.symbol} name={r.name} size={26} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{prettySymbol(r.symbol)}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{r.name}</p>
                  </div>
                </div>
                <span className="shrink-0 rounded border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">{r.exchange}</span>
              </button>
            ))}
            {searchQ && !searching && (searchRes?.results ?? []).length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No real matches for “{searchQ}”</p>}
          </div>
        </DialogContent>
      </Dialog>

      {/* create / rename dialogs */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-xs">
          <DialogHeader><DialogTitle>New watchlist</DialogTitle></DialogHeader>
          <Input autoFocus value={newListName} onChange={e => setNewListName(e.target.value)} placeholder="e.g. Bank stocks" className="border-border bg-muted" />
          <DialogFooter>
            <Button
              onClick={async () => {
                try {
                  const res = await api<{ watchlist: any }>('/api/watchlists', { method: 'POST', body: JSON.stringify({ name: newListName }) })
                  qc.invalidateQueries({ queryKey: ['watchlists'] })
                  setActiveId(res.watchlist.id)
                  setCreateOpen(false)
                  toast.success('Watchlist created')
                } catch (e) { toast.error((e as Error).message) }
              }}
              disabled={newListName.trim().length < 1}
              className="gradient-primary text-foreground"
            >
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-xs">
          <DialogHeader><DialogTitle>Rename watchlist</DialogTitle></DialogHeader>
          <Input value={newListName} onChange={e => setNewListName(e.target.value)} className="border-border bg-muted" />
        </DialogContent>
      </Dialog>

      {/* manage list actions */}
      {active && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <button onClick={() => { setNewListName(active.name); setRenameOpen(true) }} className="flex items-center gap-1 hover:text-foreground">
            <Pencil className="h-3 w-3" /> Rename
          </button>
          <span>·</span>
          <button
            onClick={async () => {
              if (watchlists.length <= 1) { toast.error('You need at least one watchlist'); return }
              try {
                await api(`/api/watchlists/${active.id}`, { method: 'DELETE' })
                setActiveId(null)
                setOrder(null)
                qc.invalidateQueries({ queryKey: ['watchlists'] })
                toast.success('Watchlist deleted')
              } catch (e) { toast.error((e as Error).message) }
            }}
            className="flex items-center gap-1 hover:text-down"
          >
            <Trash2 className="h-3 w-3" /> Delete list
          </button>
        </div>
      )}
    </div>
  )
}
