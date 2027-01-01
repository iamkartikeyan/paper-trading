'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { OrderPanel } from './order-panel'
import { CompanyLogo } from './company-logo'
import { PriceCell, ChangePill } from './atoms'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { navigate } from '@/lib/hash-router'
import { prettySymbol } from '@/lib/format'
import { COMPANY_MAP } from '@shared/instruments-data'
import type { QuickOrderDetail, QuickOrderSide } from '@/lib/quick-order'
import { Search, ArrowUpRight, Loader2 } from 'lucide-react'

const POPULAR_STOCKS = [
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries' },
  { symbol: 'TCS.NS', name: 'Tata Consultancy Services' },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank' },
  { symbol: 'INFY.NS', name: 'Infosys' },
  { symbol: 'ICICIBANK.NS', name: 'ICICI Bank' },
  { symbol: 'SBIN.NS', name: 'State Bank of India' },
]

export function QuickOrderDialog() {
  const [open, setOpen] = useState(false)
  const [symbol, setSymbol] = useState<string>('RELIANCE.NS')
  const [requestedSide, setRequestedSide] = useState<{ side: QuickOrderSide; seq: number } | null>(null)
  const [picking, setPicking] = useState(false)
  const [searchQ, setSearchQ] = useState('')

  const liveTick = useLiveStore(s => (symbol ? s.quotes[symbol] ?? null : null))

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<QuickOrderDetail>).detail ?? {}
      const nextSym = detail.symbol
      const nextSide = detail.side ?? 'BUY'
      if (nextSym) {
        setSymbol(nextSym)
        setPicking(false)
      } else {
        setPicking(true)
      }
      setSearchQ('')
      setRequestedSide(prev => ({ side: nextSide, seq: (prev?.seq ?? 0) + 1 }))
      setOpen(true)
    }
    window.addEventListener('tradesim:open-order', handler)
    return () => window.removeEventListener('tradesim:open-order', handler)
  }, [])

  useEffect(() => {
    if (open && symbol) subscribeSymbols([symbol])
  }, [open, symbol])

  const { data: quoteRes } = useQuery({
    queryKey: ['quote', symbol],
    queryFn: () => api<{ quote: any }>(`/api/market/quote/${encodeURIComponent(symbol)}`),
    enabled: open && !!symbol && !picking,
    refetchInterval: open ? 10000 : false,
  })

  const { data: searchRes, isFetching: searching } = useQuery({
    queryKey: ['quick-order-search', searchQ],
    queryFn: () => api<{ results: Array<{ symbol: string; name: string; exchange: string; type: string }> }>(`/api/market/search?q=${encodeURIComponent(searchQ)}`),
    enabled: open && picking && searchQ.trim().length >= 1,
    staleTime: 30_000,
  })

  const q = liveTick ?? quoteRes?.quote ?? null
  const company = COMPANY_MAP.get(symbol)
  const displayName = company?.name ?? q?.name ?? prettySymbol(symbol)
  const isINR = symbol.endsWith('.NS') || symbol.endsWith('.BO')

  const selectStock = (sym: string) => {
    setSymbol(sym)
    setPicking(false)
    setSearchQ('')
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-border bg-popover/98 p-0 backdrop-blur-xl sm:max-w-md">
        <DialogHeader className="border-b border-border px-4 py-3.5">
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2.5 text-base font-bold">
              {picking ? (
                <span>Place Order — Select Stock</span>
              ) : (
                <>
                  <CompanyLogo symbol={symbol} name={displayName} size={28} />
                  <div className="min-w-0 text-left">
                    <span className="block truncate leading-tight">{prettySymbol(symbol)}</span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">{displayName}</span>
                  </div>
                </>
              )}
            </DialogTitle>
            {!picking && (
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="shrink-0 rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              >
                Change
              </button>
            )}
          </div>
          {!picking && q && (
            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-baseline gap-2">
                <PriceCell value={q.ltp} format={isINR ? 'inr' : 'usd'} className="text-base font-bold" />
                <ChangePill change={q.change} changePct={q.changePct} currency={isINR ? 'INR' : 'USD'} />
              </div>
              <button
                type="button"
                onClick={() => { setOpen(false); navigate(`/stock/${encodeURIComponent(symbol)}`) }}
                className="inline-flex items-center gap-1 font-semibold text-[#007556] hover:underline dark:text-primary"
              >
                Full chart <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </DialogHeader>

        {picking ? (
          <div className="space-y-3 p-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={searchQ}
                onChange={e => setSearchQ(e.target.value)}
                placeholder="Search stocks to Buy/Sell — RELIANCE, TCS, INFY…"
                className="border-border bg-muted pl-9"
              />
              {searching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
            </div>

            {searchQ.trim().length >= 1 ? (
              <div className="nice-scroll max-h-72 space-y-1 overflow-y-auto">
                {(searchRes?.results ?? [])
                  .filter(r => !r.symbol.startsWith('^'))
                  .slice(0, 10)
                  .map(r => (
                    <button
                      key={r.symbol}
                      type="button"
                      onClick={() => selectStock(r.symbol)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CompanyLogo symbol={r.symbol} name={r.name} size={26} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{prettySymbol(r.symbol)}</p>
                          <p className="truncate text-xs text-muted-foreground">{r.name}</p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded border border-border bg-muted/70 px-1.5 py-0.5 text-xs text-muted-foreground">{r.exchange}</span>
                    </button>
                  ))}
                {!searching && (searchRes?.results ?? []).length === 0 && (
                  <p className="py-6 text-center text-xs text-muted-foreground">No tradable stocks matched “{searchQ}”</p>
                )}
              </div>
            ) : (
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground">Popular stocks</p>
                <div className="grid grid-cols-2 gap-2">
                  {POPULAR_STOCKS.map(p => (
                    <button
                      key={p.symbol}
                      type="button"
                      onClick={() => selectStock(p.symbol)}
                      className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-left transition-colors hover:bg-muted"
                    >
                      <CompanyLogo symbol={p.symbol} name={p.name} size={24} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{prettySymbol(p.symbol)}</p>
                        <p className="truncate text-xs text-muted-foreground">{p.name}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-3">
            <OrderPanel key={symbol} symbol={symbol} requestedSide={requestedSide} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
