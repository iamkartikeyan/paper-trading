'use client'

/** Orders — filterable list, live status updates, cancel with confirmation, fill history modal, plus the Smart Orders book. */
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { listOrchestrations, cancelOrchestration, removeOrchestration, ensureOrchestrator, type Orchestration } from '@/lib/order-orchestrator'
import { StatusChip, SkeletonBox, EmptyState } from '../atoms'
import { CompanyLogo } from '../company-logo'
import { formatINR, formatDateTimeIST, prettySymbol } from '@/lib/format'
import { goStock } from '@/lib/hash-router'
import { openQuickOrder } from '@/lib/quick-order'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { X, ArrowRightLeft, ChevronRight, Sparkles, Trash2, Plus } from 'lucide-react'

interface OrderRow {
  id: string
  symbol: string
  side: 'BUY' | 'SELL'
  type: string
  quantity: number
  filledQuantity: number
  price: string | null
  triggerPrice: string | null
  status: string
  avgFillPrice: string | null
  totalCharges: string
  rejectReason: string | null
  createdAt: string
  trades?: Array<{ id: string; quantity: number; price: string; charges: string; executedAt: string; chargesBreakdown?: string }>
}

const CANCELLABLE = ['PENDING', 'QUEUED', 'OPEN', 'PARTIALLY_FILLED']

export function OrdersView() {
  const qc = useQueryClient()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [sideFilter, setSideFilter] = useState('ALL')
  const [typeFilter, setTypeFilter] = useState('ALL')
  const [cancelTarget, setCancelTarget] = useState<OrderRow | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [smart, setSmart] = useState<Orchestration[]>([])
  const orderUpdates = useLiveStore(s => s.orderUpdates)

  useEffect(() => {
    ensureOrchestrator()
    const refresh = () => setSmart(listOrchestrations())
    refresh()
    window.addEventListener('orchestration-update', refresh)
    return () => window.removeEventListener('orchestration-update', refresh)
  }, [])
  const activeSmart = smart.filter(o => !['COMPLETED', 'CANCELLED', 'FAILED'].includes(o.status))

  const { data, isLoading } = useQuery({
    queryKey: ['orders', statusFilter, sideFilter, typeFilter],
    queryFn: () =>
      api<{ orders: OrderRow[]; total: number }>(
        `/api/orders?pageSize=100${statusFilter !== 'ALL' ? `&status=${statusFilter}` : ''}${sideFilter !== 'ALL' ? `&side=${sideFilter}` : ''}${typeFilter !== 'ALL' ? `&type=${typeFilter}` : ''}`
      ),
    refetchInterval: 20000,
  })

  const orders = useMemo(() => {
    const base = data?.orders ?? []
    if (orderUpdates.length === 0) return base
    return base.map(o => {
      const upd = orderUpdates.find(u => u.id === o.id)
      return upd ? { ...o, status: upd.status, filledQuantity: upd.filledQuantity, avgFillPrice: upd.avgFillPrice ?? o.avgFillPrice, totalCharges: upd.totalCharges ?? o.totalCharges } : o
    })
  }, [data, orderUpdates])

  const detail = orders.find(o => o.id === detailId) ?? null

  const cancel = async () => {
    if (!cancelTarget) return
    try {
      await api(`/api/orders/${cancelTarget.id}/cancel`, { method: 'POST' })
      qc.invalidateQueries({ queryKey: ['orders'] })
      toast.success('Order cancelled')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCancelTarget(null)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">Orders</h1>
          <p className="text-xs text-muted-foreground">Live order book — open orders update automatically as ticks arrive</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full min-w-[120px] border-border bg-muted text-xs sm:w-[135px]"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              {['ALL', 'OPEN', 'PARTIALLY_FILLED', 'FILLED', 'QUEUED', 'CANCELLED', 'REJECTED', 'EXPIRED'].map(s => (
                <SelectItem key={s} value={s}>{s === 'ALL' ? 'All statuses' : s.replace('_', ' ')}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sideFilter} onValueChange={setSideFilter}>
            <SelectTrigger className="h-9 w-full min-w-[100px] border-border bg-muted text-xs sm:w-[115px]"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              {['ALL', 'BUY', 'SELL'].map(s => (
                <SelectItem key={s} value={s}>{s === 'ALL' ? 'Both sides' : s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="h-9 w-full min-w-[110px] border-border bg-muted text-xs sm:w-[120px]"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              {['ALL', 'MARKET', 'LIMIT', 'SL', 'SL_M'].map(s => (
                <SelectItem key={s} value={s}>{s === 'ALL' ? 'All types' : s === 'SL_M' ? 'SL-M' : s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => openQuickOrder(undefined, 'BUY')} className="gradient-primary h-9 gap-1 px-3.5 text-xs font-bold">
            <Plus className="h-3.5 w-3.5" /> New order
          </Button>
        </div>
      </div>

      {/* ---- Smart Orders book ---- */}
      {smart.length > 0 && (
        <div className="glass rounded-2xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <p className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-[#007556] dark:text-primary" /> Smart Orders (GTT · Iceberg · Bracket · Cover)
            </p>
            <span className="text-xs text-muted-foreground">
              <b className="num text-[#007556] dark:text-primary">{activeSmart.length}</b> active / {smart.length} total
            </span>
          </div>
          <div className="nice-scroll max-h-72 overflow-auto">
            {smart.map(o => (
              <div key={o.id} className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 last:border-0">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CompanyLogo symbol={o.symbol} name={prettySymbol(o.symbol)} size={28} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      <span
                        className={cn(
                          'mr-1.5 rounded px-1.5 py-0.5 text-xs font-bold',
                          o.kind === 'GTT'
                            ? 'bg-sky-500/15 text-sky-800 dark:text-sky-300'
                            : o.kind === 'ICEBERG'
                              ? 'bg-primary/15 text-[#007556] dark:text-primary'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        )}
                      >
                        {o.kind}
                      </span>
                      {o.side} {o.quantity} {prettySymbol(o.symbol)}
                      {o.trigger != null && <span className="num ml-1.5 text-xs text-muted-foreground">trigger ₹{formatINR(o.trigger)}</span>}
                      {o.targetPrice != null && <span className="num ml-1.5 text-xs text-up">T ₹{formatINR(o.targetPrice)}</span>}
                      {o.stopPrice != null && <span className="num ml-1.5 text-xs text-down">SL ₹{formatINR(o.stopPrice)}</span>}
                      {o.sliceQty != null && <span className="ml-1.5 text-xs text-muted-foreground">slices of {o.sliceQty} · {o.slicesDone ?? 0} done</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {o.note ?? ''} {o.avgEntry ? `· entry ₹${formatINR(o.avgEntry)}` : ''} {o.exitPrice ? `· exit ₹${formatINR(o.exitPrice)}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <SmartStatusChip status={o.status} />
                  {!['COMPLETED', 'CANCELLED', 'FAILED'].includes(o.status) && (
                    <button
                      onClick={() => { cancelOrchestration(o.id); toast.info(`${o.kind} cancelled — linked engine orders withdrawn`) }}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-down/15 hover:text-down"
                      aria-label="cancel smart order"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {['COMPLETED', 'CANCELLED', 'FAILED'].includes(o.status) && (
                    <button onClick={() => removeOrchestration(o.id)} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" aria-label="dismiss">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3, 4, 5, 6].map(i => <SkeletonBox key={i} className="h-12 w-full" />)}</div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon="chart"
          title="No orders here"
          body="Place your first paper trade — open any stock and hit BUY or SELL."
          action={<Button size="sm" className="gradient-primary" onClick={() => goStock('RELIANCE.NS')}>Explore RELIANCE</Button>}
        />
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="hidden grid-cols-[1.2fr_0.55fr_1fr_0.85fr_0.85fr_0.85fr_1fr_1fr] gap-2 border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-semibold text-muted-foreground md:grid">
            <span>Time (IST)</span><span>Side</span><span>Symbol</span><span>Type / Qty</span><span>Price</span><span>Filled</span><span>Avg fill</span><span className="text-right">Status</span>
          </div>
          <AnimatePresence initial={false}>
            {orders.map(o => (
              <motion.div
                key={o.id}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="group grid cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-2 border-b border-border/60 px-4 py-3 transition-colors last:border-0 hover:bg-muted/50 md:grid-cols-[1.2fr_0.55fr_1fr_0.85fr_0.85fr_0.85fr_1fr_1fr]"
                onClick={() => setDetailId(o.id)}
              >
                <div className="min-w-0">
                  <span className="num block text-xs text-muted-foreground">{formatDateTimeIST(o.createdAt)}</span>
                  <span className="mt-0.5 block text-xs font-semibold text-foreground md:hidden">
                    <span className={cn('mr-1.5 font-bold', o.side === 'BUY' ? 'text-up' : 'text-down')}>{o.side}</span>
                    {prettySymbol(o.symbol)} · {o.quantity}
                  </span>
                </div>
                <span className={cn('hidden text-xs font-bold md:block', o.side === 'BUY' ? 'text-up' : 'text-down')}>{o.side}</span>
                <div className="hidden min-w-0 items-center gap-2 md:flex">
                  <CompanyLogo symbol={o.symbol} name={prettySymbol(o.symbol)} size={24} />
                  <span className="truncate text-sm font-semibold">{prettySymbol(o.symbol)}</span>
                </div>
                <span className="hidden text-xs text-muted-foreground md:block">{o.type === 'SL_M' ? 'SL-M' : o.type} · {o.quantity}</span>
                <span className="num hidden text-xs md:block">{o.price ? `₹${formatINR(o.price)}` : o.type === 'MARKET' ? 'MKT' : '—'}</span>
                <span className="num hidden text-xs md:block">
                  {o.filledQuantity}/{o.quantity}
                  {o.triggerPrice && <span className="block text-xs text-muted-foreground">trig ₹{formatINR(o.triggerPrice)}</span>}
                </span>
                <span className="num hidden text-xs md:block">{o.avgFillPrice ? `₹${formatINR(o.avgFillPrice)}` : '—'}</span>
                <div className="flex items-center justify-end gap-1.5">
                  <StatusChip status={o.status} />
                  {CANCELLABLE.includes(o.status) && (
                    <button
                      onClick={e => { e.stopPropagation(); setCancelTarget(o) }}
                      className="rounded-md p-1 text-muted-foreground opacity-100 transition hover:bg-down/15 hover:text-down sm:opacity-0 sm:group-hover:opacity-100"
                      aria-label="cancel order"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* cancel confirm */}
      <Dialog open={!!cancelTarget} onOpenChange={o => !o && setCancelTarget(null)}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Cancel this order?</DialogTitle>
            <DialogDescription>
              {cancelTarget && (
                <span className="num">
                  {cancelTarget.side} {cancelTarget.quantity} {prettySymbol(cancelTarget.symbol)} · {cancelTarget.type === 'SL_M' ? 'SL-M' : cancelTarget.type}
                  {cancelTarget.price ? ` @ ₹${formatINR(cancelTarget.price)}` : ''} — {cancelTarget.filledQuantity} filled so far (filled parts stay yours).
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCancelTarget(null)} className="border-border">Keep order</Button>
            <Button onClick={cancel} className="bg-rose-600 text-white hover:bg-rose-700">Cancel order</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* detail modal with fill history */}
      <Dialog open={!!detail} onOpenChange={o => !o && setDetailId(null)}>
        <DialogContent className="border-border bg-popover/97 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-[family-name:var(--font-display)]">
              <ArrowRightLeft className="h-4 w-4 text-[#007556] dark:text-primary" />
              {detail && <>{detail.side} {detail.quantity} {prettySymbol(detail.symbol)} <StatusChip status={detail.status} /></>}
            </DialogTitle>
            <DialogDescription className="num text-xs">
              {detail && <>Placed {formatDateTimeIST(detail.createdAt)} · {detail.type === 'SL_M' ? 'SL-M' : detail.type}{detail.price ? ` · limit ₹${formatINR(detail.price)}` : ''}{detail.triggerPrice ? ` · trigger ₹${formatINR(detail.triggerPrice)}` : ''}</>}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/50 p-3 text-center text-xs">
                <div><p className="text-muted-foreground">Filled</p><p className="num mt-1 font-semibold">{detail.filledQuantity}/{detail.quantity}</p></div>
                <div><p className="text-muted-foreground">Avg fill</p><p className="num mt-1 font-semibold">{detail.avgFillPrice ? `₹${formatINR(detail.avgFillPrice)}` : '—'}</p></div>
                <div><p className="text-muted-foreground">Charges</p><p className="num mt-1 font-semibold">₹{formatINR(detail.totalCharges)}</p></div>
              </div>
              {detail.rejectReason && <p className="rounded-lg border border-down/25 bg-down/10 p-2.5 text-xs text-down">{detail.rejectReason}</p>}
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground">Fill history {detail.trades ? `(${detail.trades.length})` : ''}</p>
                <div className="nice-scroll max-h-56 space-y-1.5 overflow-y-auto">
                  {(detail.trades ?? []).map(t => (
                    <div key={t.id} className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                      <span className="num">{t.quantity} @ ₹{formatINR(t.price)}</span>
                      <span className="num text-muted-foreground">charges ₹{formatINR(t.charges)} · {formatDateTimeIST(t.executedAt)}</span>
                    </div>
                  ))}
                  {(detail.trades ?? []).length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">No fills yet — the matching engine checks every live tick.</p>}
                </div>
              </div>
              <Button variant="outline" className="w-full border-border text-xs" onClick={() => { setDetailId(null); goStock(detail.symbol) }}>
                Open {prettySymbol(detail.symbol)} chart <ChevronRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function SmartStatusChip({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    ARMED: { label: 'Armed', cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-300' },
    PENDING_ENTRY: { label: 'Working', cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300' },
    ENTRY_FILLED: { label: 'Entry filled', cls: 'bg-up/15 text-up' },
    OCO_ACTIVE: { label: 'Legs live', cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300' },
    RUNNING: { label: 'Slicing', cls: 'bg-primary/15 text-[#007556] dark:text-primary' },
    COMPLETED: { label: 'Done', cls: 'bg-up/15 text-up' },
    CANCELLED: { label: 'Cancelled', cls: 'bg-muted text-muted-foreground' },
    FAILED: { label: 'Failed', cls: 'bg-down/15 text-down' },
  }
  const cfg = map[status] ?? { label: status, cls: 'bg-muted text-muted-foreground' }
  return <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', cfg.cls)}>{cfg.label}</span>
}
