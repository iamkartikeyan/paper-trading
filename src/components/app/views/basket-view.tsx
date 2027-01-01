'use client'

/**
 * Basket Orders — build multi-stock baskets, see live margin & charge
 * estimates, save them and fire every leg as real engine orders in one click.
 */
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { api, genIdempotencyKey } from '@/lib/api'
import { subscribeSymbols, unsubscribeSymbols } from '@/lib/socket'
import { useLiveStore } from '@/stores/live-store'
import { PriceCell, EmptyState } from '../atoms'
import { prettySymbol, formatINR } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Boxes, Plus, Trash2, Loader2, Rocket, Save, FolderOpen, Layers3 } from 'lucide-react'
import { CompanyLogo } from '../company-logo'

interface BasketLeg { symbol: string; name: string; side: 'BUY' | 'SELL'; qty: number }

interface SavedBasket { id: string; name: string; legs: BasketLeg[]; createdAt: number }

const BASKET_KEY = 'ts-baskets-v1'

function loadBaskets(): SavedBasket[] {
  if (typeof window === 'undefined') return []
  try {
    return (JSON.parse(window.localStorage.getItem(BASKET_KEY) ?? '[]') as SavedBasket[]) ?? []
  } catch { return [] }
}

function saveBaskets(b: SavedBasket[]) {
  window.localStorage.setItem(BASKET_KEY, JSON.stringify(b))
}

export function BasketView() {
  const qc = useQueryClient()
  const [legs, setLegs] = useState<BasketLeg[]>([])
  const [addOpen, setAddOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<Array<{ symbol: string; ok: boolean; msg: string }> | null>(null)
  const [saved, setSaved] = useState<SavedBasket[]>(() => loadBaskets())
  const [saveName, setSaveName] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)

  const { data: portfolio } = useQuery({ queryKey: ['portfolio'], queryFn: () => api<any>('/api/portfolio'), refetchInterval: 30000 })
  const cash = Number(portfolio?.portfolio?.cash ?? 0)

  const symbols = legs.map(l => l.symbol)
  const symbolsKey = Array.from(new Set(symbols)).join(',')
  const quotes = useLiveStore(s => s.quotes)

  useEffect(() => {
    if (!symbolsKey) return
    const syms = symbolsKey.split(',')
    subscribeSymbols(syms)
    return () => unsubscribeSymbols(syms)
  }, [symbolsKey])

  const { data: quoteRes } = useQuery({
    queryKey: ['basket-quotes', symbolsKey],
    queryFn: async () => {
      const syms = symbolsKey.split(',').filter(Boolean)
      const res = await Promise.all(syms.map(s => api<{ quote: any }>(`/api/market/quote/${encodeURIComponent(s)}`).catch(() => null)))
      const map: Record<string, any> = {}
      syms.forEach((s, i) => { if (res[i]?.quote) map[s] = res[i].quote })
      return map
    },
    enabled: symbols.length > 0,
    refetchInterval: 10000,
  })
  const priceOf = (s: string) => quotes[s]?.ltp ?? quoteRes?.[s]?.ltp ?? null

  const estimate = useMemo(() => {
    const priceOfLocal = (s: string) => quotes[s]?.ltp ?? quoteRes?.[s]?.ltp ?? null
    let value = 0
    let charges = 0
    for (const l of legs) {
      const p = priceOfLocal(l.symbol)
      if (!p) continue
      const v = p * l.qty
      value += l.side === 'BUY' ? v : 0
      const brokerage = Math.max(v * 0.001, 5)
      const stt = l.side === 'SELL' ? v * 0.001 : 0
      const txn = v * 0.0000297
      const sebi = v * 0.000001
      const gst = (brokerage + txn + sebi) * 0.18
      const stamp = l.side === 'BUY' ? v * 0.00015 : 0
      charges += brokerage + stt + txn + sebi + gst + stamp
    }
    return { buyValue: value, charges, margin: value + charges }
  }, [legs, quoteRes, quotes])

  const fire = async () => {
    setBusy(true)
    setResults(null)
    const out: Array<{ symbol: string; ok: boolean; msg: string }> = []
    for (const l of legs) {
      try {
        const res = await api<{ order: any }>('/api/orders', {
          method: 'POST',
          idempotencyKey: genIdempotencyKey(),
          body: JSON.stringify({ symbol: l.symbol, side: l.side, type: 'MARKET', quantity: l.qty }),
        })
        out.push({ symbol: l.symbol, ok: res.order.status !== 'REJECTED', msg: `${res.order.status}${res.order.avgFillPrice ? ` @ ₹${res.order.avgFillPrice}` : ''}` })
      } catch (e) {
        out.push({ symbol: l.symbol, ok: false, msg: (e as Error).message })
      }
    }
    setResults(out)
    setBusy(false)
    const okCount = out.filter(r => r.ok).length
    if (okCount === out.length) toast.success(`Basket executed — all ${out.length} legs placed`)
    else if (okCount > 0) toast.warning(`Basket partially executed — ${okCount}/${out.length} legs filled`)
    else toast.error('Basket failed — check charges & available margin')
    setTimeout(() => window.dispatchEvent(new Event('tradesim:refresh-portfolio')), 600)
    qc.invalidateQueries({ queryKey: ['holdings'] })
    qc.invalidateQueries({ queryKey: ['portfolio'] })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
            <Boxes className="h-6 w-6 text-[#007556] dark:text-primary" /> Basket Orders
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Club multiple stocks into one basket, estimate margin, and fire in one click</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="border-border" onClick={() => setSaveOpen(true)} disabled={legs.length === 0}>
            <Save className="mr-1.5 h-4 w-4" /> Save
          </Button>
          <Button className="gradient-primary font-bold" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Add stock
          </Button>
        </div>
      </div>

      {/* legs */}
      {legs.length === 0 ? (
        <EmptyState
          icon="box"
          title="Your basket is empty"
          body="Add 2+ stocks with quantities and sides — e.g. BUY 10 RELIANCE + BUY 5 TCS + SELL 20 ITC — then execute the whole basket at real-time prices."
          action={<Button className="gradient-primary font-bold" onClick={() => setAddOpen(true)}>Add your first stock</Button>}
        />
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="nice-scroll overflow-x-auto">
            <table className="w-full min-w-[540px] text-sm">
              <thead className="bg-muted/50">
                <tr className="border-b border-border text-left text-xs font-semibold text-muted-foreground">
                  <th className="py-2.5 pl-4 pr-2">Stock</th>
                  <th className="px-2 py-2.5 text-right">LTP</th>
                  <th className="px-2 py-2.5 text-right">Side</th>
                  <th className="px-2 py-2.5 text-right">Qty</th>
                  <th className="px-2 py-2.5 text-right">Value</th>
                  <th className="py-2.5 pr-4 text-right"></th>
                </tr>
              </thead>
              <tbody>
                {legs.map((l, i) => {
                  const p = priceOf(l.symbol)
                  return (
                    <tr key={`${l.symbol}-${i}`} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pl-4 pr-2">
                        <div className="flex items-center gap-2.5">
                          <CompanyLogo symbol={l.symbol} name={l.name} size={28} />
                          <div className="min-w-0">
                            <p className="font-semibold">{prettySymbol(l.symbol)}</p>
                            <p className="truncate text-xs text-muted-foreground">{l.name}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right"><PriceCell value={p} /></td>
                      <td className="px-2 py-2.5 text-right">
                        <span className={cn('rounded px-2 py-0.5 text-xs font-bold', l.side === 'BUY' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>
                          {l.side}
                        </span>
                      </td>
                      <td className="num px-2 py-2.5 text-right">{l.qty}</td>
                      <td className="num px-2 py-2.5 text-right">{p ? `₹${formatINR(p * l.qty)}` : '—'}</td>
                      <td className="py-2.5 pr-4 text-right">
                        <button onClick={() => setLegs(ls => ls.filter((_, j) => j !== i))} className="rounded-md p-1.5 text-muted-foreground hover:bg-down/10 hover:text-down" aria-label="remove">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
              <span className="text-muted-foreground">Buy value <b className="num text-foreground">₹{formatINR(estimate.buyValue)}</b></span>
              <span className="text-muted-foreground">Est. charges <b className="num text-foreground">₹{estimate.charges.toFixed(2)}</b></span>
              <span className="text-muted-foreground">Margin needed <b className="num text-foreground">₹{formatINR(estimate.margin)}</b></span>
              <span className={cn('text-muted-foreground', estimate.margin > cash && 'font-semibold text-down')}>Available <b className="num">₹{formatINR(cash)}</b></span>
            </div>
            <Button onClick={fire} disabled={busy || estimate.margin > cash} className="gradient-primary px-5 font-bold">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Rocket className="mr-1.5 h-4 w-4" />} Execute basket ({legs.length} legs)
            </Button>
          </div>
          <AnimatePresence>
            {results && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-border">
                <div className="space-y-1.5 px-4 py-3">
                  {results.map((r, i) => (
                    <div key={i} className={cn('flex items-center justify-between rounded-lg px-3 py-1.5 text-xs', r.ok ? 'bg-up/10 text-up' : 'bg-down/10 text-down')}>
                      <span className="font-semibold">{prettySymbol(r.symbol)}</span>
                      <span className="num">{r.msg}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* saved baskets */}
      {saved.length > 0 && (
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
            <FolderOpen className="h-4 w-4 text-[#007556] dark:text-primary" /> Saved baskets
          </h3>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {saved.map(b => (
              <div key={b.id} className="glass glass-hover rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <p className="font-bold">{b.name}</p>
                  <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">{b.legs.length} legs</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {b.legs.map((l, i) => (
                    <span key={i} className={cn('rounded px-2 py-0.5 text-xs font-bold', l.side === 'BUY' ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>
                      {l.side} {l.qty} {prettySymbol(l.symbol)}
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="outline" className="h-8 flex-1 border-border text-xs" onClick={() => { setLegs(b.legs); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Load</Button>
                  <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" onClick={() => { const next = saved.filter(x => x.id !== b.id); setSaved(next); saveBaskets(next) }}>Delete</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <AddLegDialog open={addOpen} onClose={() => setAddOpen(false)} onAdd={(leg) => setLegs(ls => [...ls, leg])} />

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Save basket</DialogTitle>
            <DialogDescription className="text-xs">Baskets persist on this device and load in one click.</DialogDescription>
          </DialogHeader>
          <Input autoFocus value={saveName} onChange={e => setSaveName(e.target.value)} placeholder="e.g. Banking breakout" className="border-border bg-muted" />
          <DialogFooter>
            <Button
              className="gradient-primary w-full font-bold"
              onClick={() => {
                if (!saveName.trim()) { toast.error('Give the basket a name'); return }
                const b: SavedBasket = { id: `bk-${Date.now()}`, name: saveName.trim(), legs, createdAt: Date.now() }
                const next = [b, ...saved]; setSaved(next); saveBaskets(next)
                setSaveName(''); setSaveOpen(false)
                toast.success('Basket saved')
              }}
            >
              <Layers3 className="mr-1.5 h-4 w-4" /> Save basket
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function AddLegDialog({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (leg: BasketLeg) => void }) {
  const [q, setQ] = useState('')
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY')
  const [qty, setQty] = useState(10)
  const { data: search } = useQuery({
    queryKey: ['basket-search', q],
    queryFn: () => api<{ results: Array<{ symbol: string; name: string; exchange: string }> }>(`/api/market/search?q=${encodeURIComponent(q)}`),
    enabled: open && q.length >= 1,
  })
  const [selected, setSelected] = useState<{ symbol: string; name: string } | null>(null)

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) { onClose(); setSelected(null); setQ('') } }}>
      <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-md">
        <DialogHeader><DialogTitle>Add stock to basket</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input autoFocus value={selected ? selected.name : q} onChange={e => { setQ(e.target.value); setSelected(null) }} placeholder="Search — RELIANCE, TCS, HDFC…" className="border-border bg-muted" />
          {!selected && search?.results && (
            <div className="nice-scroll max-h-44 space-y-1 overflow-y-auto">
              {search.results.map(r => (
                <button key={r.symbol} onClick={() => { setSelected({ symbol: r.symbol, name: r.name }); setQ('') }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-muted/70">
                  <CompanyLogo symbol={r.symbol} name={r.name} size={24} />
                  <div><p className="text-sm font-semibold">{prettySymbol(r.symbol)}</p><p className="truncate text-xs text-muted-foreground">{r.name}</p></div>
                </button>
              ))}
            </div>
          )}
          {selected && (
            <>
              <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/50 px-3 py-2.5">
                <CompanyLogo symbol={selected.symbol} name={selected.name} size={32} />
                <div><p className="font-bold">{prettySymbol(selected.symbol)}</p><p className="text-xs text-muted-foreground">{selected.name}</p></div>
              </div>
              <div className="relative grid grid-cols-2 rounded-xl border border-border bg-muted/70 p-1">
                {(['BUY', 'SELL'] as const).map(s => (
                  <button
                    key={s}
                    onClick={() => setSide(s)}
                    className={cn(
                      'relative z-10 rounded-lg py-2 text-sm font-bold transition-colors',
                      side === s ? (s === 'BUY' ? 'text-[#042016]' : 'text-white') : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {side === s && <span className={cn('absolute inset-0 -z-10 rounded-lg shadow-sm', s === 'BUY' ? 'bg-primary' : 'bg-rose-600')} />}
                    {s}
                  </button>
                ))}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Quantity</Label>
                <Input type="number" min={1} value={qty} onChange={e => setQty(Math.max(1, Number(e.target.value) || 1))} className="num border-border bg-muted" />
              </div>
              <Button className="gradient-primary w-full font-bold" onClick={() => { onAdd({ symbol: selected.symbol, name: selected.name, side, qty }); setSelected(null); setQ(''); onClose() }}>
                Add to basket
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
