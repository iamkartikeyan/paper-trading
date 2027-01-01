'use client'

/** Alerts — price alerts with live trigger notifications. */
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { SkeletonBox, EmptyState } from '../atoms'
import { formatINR, prettySymbol, formatDateTimeIST } from '@/lib/format'
import { goStock } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'
import { Bell, Plus, Trash2, BellRing, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

export function AlertsView() {
  const qc = useQueryClient()
  const [symbol, setSymbol] = useState('')
  const [condition, setCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE')
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)
  const [searchQ, setSearchQ] = useState('')

  const alertTriggers = useLiveStore(s => s.alertTriggers)

  const { data, isLoading } = useQuery({
    queryKey: ['alerts'],
    queryFn: () => api<any>('/api/alerts'),
    refetchInterval: 30000,
  })

  const { data: searchRes } = useQuery({
    queryKey: ['alert-search', searchQ],
    queryFn: () => api<any>(`/api/market/search?q=${encodeURIComponent(searchQ)}`),
    enabled: searchQ.trim().length >= 1,
    staleTime: 30000,
  })

  const alerts = data?.alerts ?? []
  const activeSymbols = alerts.filter((a: any) => !a.isTriggered).map((a: any) => a.symbol)
  useEffect(() => {
    if (activeSymbols.length > 0) subscribeSymbols(activeSymbols)
     
  }, [activeSymbols.join(',')])

  const create = async () => {
    if (!symbol || !price) return
    setBusy(true)
    try {
      await api('/api/alerts', { method: 'POST', body: JSON.stringify({ symbol, condition, price: Number(price) }) })
      qc.invalidateQueries({ queryKey: ['alerts'] })
      toast.success(`Alert set — ${prettySymbol(symbol)} ${condition === 'ABOVE' ? 'above' : 'below'} ₹${formatINR(price)}`)
      setSymbol('')
      setPrice('')
      setSearchQ('')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">Price alerts</h1>
        <p className="text-xs text-muted-foreground">The engine watches every live tick — you get an in-app ping (and an email) the moment a price crosses</p>
      </div>

      {/* create */}
      <div className="glass rounded-2xl p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_0.8fr_0.9fr_auto]">
          <div className="space-y-1.5">
            <Label className="text-xs">Symbol</Label>
            <div className="relative">
              {!symbol ? (
                <>
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="e.g. RELIANCE.NS" className="border-border bg-muted pl-9" />
                </>
              ) : (
                <div className="flex h-10 items-center justify-between rounded-lg border border-border bg-muted px-3">
                  <span className="text-sm font-semibold">{prettySymbol(symbol)}</span>
                  <button onClick={() => { setSymbol(''); setSearchQ('') }} className="text-xs text-muted-foreground hover:text-foreground">change</button>
                </div>
              )}
              {searchQ && !symbol && (searchRes?.results ?? []).length > 0 && (
                <div className="absolute z-10 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl">
                  {searchRes.results.slice(0, 6).map((r: any) => (
                    <button key={r.symbol} onClick={() => { setSymbol(r.symbol); setSearchQ('') }} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted/70">
                      <span className="font-semibold">{prettySymbol(r.symbol)}</span>
                      <span className="truncate text-[11px] text-muted-foreground">{r.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Condition</Label>
            <Select value={condition} onValueChange={v => setCondition(v as 'ABOVE' | 'BELOW')}>
              <SelectTrigger className="h-10 w-full border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
              <SelectContent className="border-border bg-popover">
                <SelectItem value="ABOVE">Crosses above</SelectItem>
                <SelectItem value="BELOW">Falls below</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Price (₹)</Label>
            <Input type="number" min="0.05" step="0.05" value={price} onChange={e => setPrice(e.target.value)} className="num h-10 border-border bg-muted" placeholder="2900" />
          </div>
          <div className="flex items-end">
            <Button onClick={create} disabled={busy || !symbol || !price} className="gradient-primary h-10 text-foreground">
              <Plus className="mr-1 h-4 w-4" /> Set alert
            </Button>
          </div>
        </div>
      </div>

      {/* live triggers */}
      {alertTriggers.length > 0 && (
        <div className="space-y-1.5">
          {alertTriggers.slice(0, 3).map(a => (
            <div key={a.id} className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-400/25 dark:text-amber-200">
              <BellRing className="h-4 w-4 shrink-0" />
              <span className="font-medium">{prettySymbol(a.symbol)}</span> {a.condition === 'ABOVE' ? 'crossed above' : 'fell below'} ₹{a.price} — live at ₹{Number(a.ltp).toFixed(2)}
            </div>
          ))}
        </div>
      )}

      {/* list */}
      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3].map(i => <SkeletonBox key={i} className="h-12 w-full" />)}</div>
      ) : alerts.length === 0 ? (
        <EmptyState icon="bell" title="No alerts yet" body='Set one like "alert me when RELIANCE crosses ₹2900" — the engine checks every live tick.' />
      ) : (
        <div className="glass divide-y divide-white/[0.04] overflow-hidden rounded-2xl">
          {alerts.map((a: any) => (
            <div key={a.id} className={cn('flex items-center justify-between gap-3 px-4 py-3', a.isTriggered ? 'opacity-55' : '')}>
              <button onClick={() => goStock(a.symbol)} className="flex min-w-0 items-center gap-3 text-left">
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', a.isTriggered ? 'bg-muted/70' : 'bg-primary/10')}>
                  {a.isTriggered ? <BellRing className="h-4 w-4 text-muted-foreground" /> : <Bell className="h-4 w-4 text-primary" />}
                </span>
                <div>
                  <p className="text-sm font-semibold">{prettySymbol(a.symbol)} <span className="text-muted-foreground">{a.condition === 'ABOVE' ? '≥' : '≤'}</span> <span className="num">₹{formatINR(a.price)}</span></p>
                  <p className="text-[11px] text-muted-foreground">
                    {a.isTriggered ? `triggered ${formatDateTimeIST(a.triggeredAt)} at ₹${formatINR(a.ltpAtTrigger)}` : 'watching every live tick'}
                  </p>
                </div>
              </button>
              <button
                onClick={async () => { await api(`/api/alerts/${a.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['alerts'] }) }}
                className="rounded-md p-1.5 text-muted-foreground transition hover:bg-down/15 hover:text-down"
                aria-label="delete alert"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
