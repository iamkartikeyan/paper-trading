'use client'

/**
 * Order panel — BUY/SELL animated toggle, product (INTRADAY / DELIVERY),
 * every real order variety: MARKET, LIMIT, SL, SL-M, AMO (auto when market
 * closed), ICEBERG, BRACKET (entry + target + SL), COVER (entry + SL) and GTT.
 * Live charge estimates, confirmation modal, idempotent submit. Advanced
 * varieties run through the order orchestrator on real engine orders.
 */
import { useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { api, genIdempotencyKey } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { addOrchestration, ensureOrchestrator } from '@/lib/order-orchestrator'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { formatINR, formatSymbolMoney, prettySymbol } from '@/lib/format'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { Loader2, Minus, Plus, Info, CheckCircle2, Snowflake, Braces, ShieldCheck, AlarmClock } from 'lucide-react'

type Side = 'BUY' | 'SELL'
type OrderType = 'MARKET' | 'LIMIT' | 'SL' | 'SL_M' | 'ICEBERG' | 'BRACKET' | 'COVER' | 'GTT'
type Product = 'INTRADAY' | 'DELIVERY'

const TYPE_OPTIONS: Array<{ value: OrderType; label: string; icon?: React.ElementType }> = [
  { value: 'MARKET', label: 'Market' },
  { value: 'LIMIT', label: 'Limit' },
  { value: 'SL', label: 'Stop-Loss (SL)' },
  { value: 'SL_M', label: 'SL-M (market)' },
  { value: 'ICEBERG', label: 'Iceberg', icon: Snowflake },
  { value: 'BRACKET', label: 'Bracket (BO)', icon: Braces },
  { value: 'COVER', label: 'Cover (CO)', icon: ShieldCheck },
  { value: 'GTT', label: 'GTT', icon: AlarmClock },
]

export function OrderPanel({ symbol, requestedSide }: { symbol: string; requestedSide?: { side: Side; seq: number } | null }) {
  const tick = useLiveStore(s => s.quotes[symbol] ?? null)
  const [side, setSide] = useState<Side>(requestedSide?.side ?? 'BUY')

  useEffect(() => {
    if (requestedSide) {
      Promise.resolve().then(() => setSide(requestedSide.side))
    }
  }, [requestedSide])
  const [type, setType] = useState<OrderType>('MARKET')
  const [product, setProduct] = useState<Product>('DELIVERY')
  const [qty, setQty] = useState(1)
  const [limitPrice, setLimitPrice] = useState('')
  const [triggerPrice, setTriggerPrice] = useState('')
  const [sliceQty, setSliceQty] = useState('')
  const [targetPct, setTargetPct] = useState('1')
  const [stopPct, setStopPct] = useState('0.5')
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [placed, setPlaced] = useState<{ status: string; filledQty: number; avg?: string; note?: string } | null>(null)

  const { data: holdingsData } = useQuery({
    queryKey: ['holdings'],
    queryFn: () => api<any>('/api/portfolio/holdings'),
  })
  const holding = (holdingsData?.holdings ?? []).find((h: any) => h.symbol === symbol)

  const { data: portfolio } = useQuery({
    queryKey: ['portfolio'],
    queryFn: () => api<any>('/api/portfolio'),
    refetchInterval: 30000,
  })

  const marketOpen = useLiveStore(s => s.marketOpen)
  const isAmo = !marketOpen && type !== 'GTT'

  // prefill prices with live LTP when switching types
  useEffect(() => {
    if (!tick) return
    if ((type === 'LIMIT' || type === 'SL' || type === 'ICEBERG' || type === 'BRACKET' || type === 'COVER') && !limitPrice) setLimitPrice(Number(tick.ltp).toFixed(2))
    if ((type === 'SL' || type === 'SL_M' || type === 'GTT') && !triggerPrice) {
      // GTT prefills away from LTP in the profitable direction for the side:
      // BUY = catch a dip below, SELL = catch a spike above. SL types above.
      if (type === 'GTT') setTriggerPrice((Number(tick.ltp) * (side === 'BUY' ? 0.985 : 1.015)).toFixed(2))
      else setTriggerPrice((Number(tick.ltp) * 1.01).toFixed(2))
    }
    if ((type === 'ICEBERG') && !sliceQty) setSliceQty(String(Math.max(1, Math.floor(qty / 4))))
  }, [type, tick?.symbol])  

  const referencePrice = useMemo(() => {
    if (limitPrice && type !== 'MARKET' && type !== 'SL_M' && type !== 'GTT') return Number(limitPrice)
    if (type === 'GTT' && triggerPrice) return Number(triggerPrice)
    return tick?.ltp ?? null
  }, [type, limitPrice, triggerPrice, tick])

  const targetPrice = useMemo(() => {
    if (!referencePrice || (type !== 'BRACKET')) return null
    return Math.round(referencePrice * (1 + (side === 'BUY' ? 1 : -1) * (Number(targetPct) || 0) / 100) * 20) / 20
  }, [type, referencePrice, targetPct, side])

  const stopPrice = useMemo(() => {
    if (!referencePrice || (type !== 'BRACKET' && type !== 'COVER')) return null
    return Math.round(referencePrice * (1 - (side === 'BUY' ? 1 : -1) * (Number(stopPct) || 0) / 100) * 20) / 20
  }, [type, referencePrice, stopPct, side])

  const estimate = useMemo(() => {
    if (!referencePrice || qty < 1) return null
    const value = qty * referencePrice
    const brokerageRate = product === 'INTRADAY' ? 0.0003 : 0.001
    const brokerage = Math.max(value * brokerageRate, 5)
    const stt = side === 'SELL' ? value * 0.001 : 0
    const txn = value * 0.0000297
    const sebi = value * 0.000001
    const gst = (brokerage + txn + sebi) * 0.18
    const stamp = side === 'BUY' ? value * 0.00015 : 0
    const totalCharges = brokerage + stt + txn + sebi + gst + stamp
    return {
      value, brokerage, stt, txn, sebi, gst, stamp, totalCharges,
      total: side === 'BUY' ? value + totalCharges : value - totalCharges,
    }
  }, [referencePrice, qty, side, product])

  const advanced = type === 'ICEBERG' || type === 'BRACKET' || type === 'COVER' || type === 'GTT'

  const valid = qty >= 1 && (
    type === 'MARKET' || type === 'SL_M' ||
    (type === 'LIMIT' && Number(limitPrice) > 0) ||
    (type === 'SL' && Number(limitPrice) > 0 && Number(triggerPrice) > 0) ||
    (type === 'ICEBERG' && Number(sliceQty) >= 1) ||
    (type === 'BRACKET' && Number(targetPct) > 0 && Number(stopPct) > 0) ||
    (type === 'COVER' && Number(stopPct) > 0) ||
    (type === 'GTT' && Number(triggerPrice) > 0)
  )

  const submit = async () => {
    setBusy(true)
    try {
      if (advanced) {
        ensureOrchestrator()
        const o = addOrchestration({
          kind: type === 'ICEBERG' ? 'ICEBERG' : type === 'BRACKET' ? 'BRACKET' : type === 'COVER' ? 'COVER' : 'GTT',
          symbol,
          side,
          quantity: qty,
          entryType: type === 'GTT' ? 'MARKET' : 'LIMIT',
          entryLimit: type !== 'GTT' ? Number(limitPrice) : undefined,
          trigger: type === 'GTT' ? Number(triggerPrice) : undefined,
          gttLimit: null,
          targetPrice,
          stopPrice,
          sliceQty: type === 'ICEBERG' ? Number(sliceQty) : undefined,
          note: isAmo ? 'AMO — queued for next session open' : undefined,
        })
        setPlaced({ status: 'ORCHESTRATED', filledQty: 0, note: `${type} order is now active — tracked in Orders → Smart Orders` })
        toast.success(`${type} order armed for ${prettySymbol(symbol)}`, {
          description:
            type === 'GTT' ? `Fires automatically when LTP crosses ₹${triggerPrice}`
            : type === 'ICEBERG' ? `${qty} shares in slices of ${sliceQty} — live in Smart Orders`
            : type === 'BRACKET' ? `Entry + target ₹${targetPrice} + SL ₹${stopPrice} — legs auto-managed`
            : `Entry + SL ₹${stopPrice} — protected automatically`,
        })
        window.setTimeout(() => window.dispatchEvent(new Event('tradesim:refresh-portfolio')), 400)
        return
      }

      const res = await api<{ order: any; trades: any[]; warning?: string }>('/api/orders', {
        method: 'POST',
        idempotencyKey: genIdempotencyKey(),
        body: JSON.stringify({
          symbol,
          side,
          type,
          quantity: qty,
          price: type === 'LIMIT' || type === 'SL' ? Number(limitPrice) : undefined,
          triggerPrice: type === 'SL' || type === 'SL_M' ? Number(triggerPrice) : undefined,
        }),
      })
      const order = res.order
      setPlaced({ status: order.status, filledQty: order.filledQuantity, avg: order.avgFillPrice?.toString() })
      if (order.status === 'FILLED') {
        toast.success(`${side} ${order.filledQuantity} ${prettySymbol(symbol)} filled @ ₹${order.avgFillPrice}`)
      } else if (order.status === 'QUEUED') {
        toast.info(isAmo ? 'AMO registered — order queued for the next session open' : 'Market closed — order queued for the next session open', { description: 'It will execute on the first live tick.' })
      } else if (order.status === 'OPEN') {
        toast.info(`${type} order is open — you'll get a live update the moment it fills`)
      } else if (order.status === 'REJECTED') {
        toast.error(order.rejectReason ?? 'Order rejected')
      }
      if (res.warning) toast.warning(res.warning)
      setTimeout(() => window.dispatchEvent(new Event('tradesim:refresh-portfolio')), 400)
    } catch (err) {
      toast.error((err as Error).message)
      setConfirmOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="glass rounded-2xl p-4">
      {/* Buy / Sell toggle */}
      <div className="relative grid grid-cols-2 rounded-xl border border-border bg-muted/70 p-1" role="tablist" aria-label="order side">
        {(['BUY', 'SELL'] as Side[]).map(s => (
          <button
            key={s}
            role="tab"
            aria-selected={side === s}
            onClick={() => setSide(s)}
            className={cn(
              'relative z-10 py-2 text-sm font-bold transition-colors',
              side === s
                ? s === 'BUY'
                  ? 'text-[#042016]'
                  : 'text-white'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {s}
            {side === s && (
              <motion.span
                layoutId="side-pill"
                className={cn('absolute inset-0 -z-10 rounded-lg shadow-sm', s === 'BUY' ? 'bg-primary' : 'bg-rose-600')}
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              />
            )}
          </button>
        ))}
      </div>

      {/* Product selector */}
      <div className="mt-3 flex items-center gap-1.5">
        {(['DELIVERY', 'INTRADAY'] as Product[]).map(p => (
          <button
            key={p}
            onClick={() => setProduct(p)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              product === p
                ? 'bg-primary/15 text-[#007556] ring-1 ring-primary/40 dark:text-primary'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {p === 'INTRADAY' ? 'Intraday · MIS' : 'Delivery · CNC'}
          </button>
        ))}
        {isAmo && (
          <span className="ml-auto rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300" title="After Market Order — queued now, executes at the next session open">
            AMO
          </span>
        )}
      </div>

      {/* Type + qty */}
      <div className="mt-4 space-y-3.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <Label className="text-xs">Order type</Label>
            <Select value={type} onValueChange={v => setType(v as OrderType)}>
              <SelectTrigger className="h-10 w-full border-border bg-muted text-sm"><SelectValue /></SelectTrigger>
              <SelectContent className="border-border bg-popover">
                {TYPE_OPTIONS.map(t => (
                  <SelectItem key={t.value} value={t.value} className="text-sm">
                    <span className="flex items-center gap-2">{t.icon && <t.icon className="h-3.5 w-3.5 text-primary" />}{t.label}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{type === 'ICEBERG' ? 'Total quantity' : 'Quantity'}</Label>
            <div className="flex h-10 items-center rounded-lg border border-border bg-muted">
              <button onClick={() => setQty(q => Math.max(1, q - 1))} className="flex h-full w-9 items-center justify-center text-muted-foreground hover:text-foreground" aria-label="decrease quantity"><Minus className="h-3.5 w-3.5" /></button>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={e => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                className="num h-full flex-1 bg-transparent text-center text-sm outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                aria-label="quantity"
              />
              <button onClick={() => setQty(q => q + 1)} className="flex h-full w-9 items-center justify-center text-muted-foreground hover:text-foreground" aria-label="increase quantity"><Plus className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </div>

        {(type === 'LIMIT' || type === 'SL' || type === 'ICEBERG' || type === 'BRACKET' || type === 'COVER') && (
          <div className="space-y-1.5">
            <Label className="text-xs">Limit price (₹){type === 'ICEBERG' && ' · per slice'}</Label>
            <Input type="number" min="0.05" step="0.05" value={limitPrice} onChange={e => setLimitPrice(e.target.value)} className="num h-10 border-border bg-muted" placeholder={tick ? Number(tick.ltp).toFixed(2) : ''} />
          </div>
        )}
        {(type === 'SL' || type === 'SL_M' || type === 'GTT') && (
          <div className="space-y-1.5">
            <Label className="text-xs">{type === 'GTT' ? 'Trigger price (₹)' : 'Trigger price (₹)'}</Label>
            <Input type="number" min="0.05" step="0.05" value={triggerPrice} onChange={e => setTriggerPrice(e.target.value)} className="num h-10 border-border bg-muted" />
            <p className="text-xs leading-relaxed text-muted-foreground">
              {type === 'GTT'
                ? `GTT stays armed 24×7 — the moment the real-time LTP ${side === 'BUY' ? 'drops to' : 'rises to'} the trigger, a ${side} order fires automatically.`
                : type === 'SL' ? 'When LTP crosses the trigger, this becomes a limit order.' : 'When LTP crosses the trigger, it executes at market.'}
            </p>
          </div>
        )}

        {type === 'ICEBERG' && (
          <div className="space-y-1.5">
            <Label className="text-xs">Slice quantity (shown to the book per slice)</Label>
            <Input type="number" min="1" value={sliceQty} onChange={e => setSliceQty(e.target.value)} className="num h-10 border-border bg-muted" placeholder="e.g. 25" />
            <p className="text-xs text-muted-foreground">{qty} shares → {Math.ceil(qty / Math.max(1, Number(sliceQty) || 1))} live slices; the next slice fires as soon as the previous fills.</p>
          </div>
        )}

        {(type === 'BRACKET' || type === 'COVER') && (
          <div className="grid grid-cols-2 gap-2.5">
            {type === 'BRACKET' && (
              <div className="space-y-1.5">
                <Label className="text-xs">Target profit (%)</Label>
                <Input type="number" min="0.1" step="0.1" value={targetPct} onChange={e => setTargetPct(e.target.value)} className="num h-10 border-border bg-muted" />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">Stop-loss (%)</Label>
              <Input type="number" min="0.1" step="0.1" value={stopPct} onChange={e => setStopPct(e.target.value)} className="num h-10 border-border bg-muted" />
            </div>
            {targetPrice && <p className="text-xs text-muted-foreground">Target ₹{targetPrice.toFixed(2)}</p>}
            {stopPrice && <p className={cn('text-xs', targetPrice ? 'text-right' : '')}>SL-M ₹{stopPrice.toFixed(2)}</p>}
          </div>
        )}

        {/* context */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/50 p-3 text-xs">
          <div>
            <p className="text-muted-foreground">Available cash</p>
            <p className="num mt-0.5 font-semibold">₹{formatINR(Number(portfolio?.portfolio?.cash ?? 0))}</p>
          </div>
          <div className="text-right">
            <p className="text-muted-foreground">You hold</p>
            <p className="num mt-0.5 font-semibold">{holding ? `${holding.quantity} @ ₹${Number(holding.avgPrice ?? 0).toFixed(2)}` : '0'}</p>
          </div>
        </div>

        {/* estimate */}
        {estimate && type !== 'GTT' && (
          <div className="space-y-1.5 rounded-xl border border-border bg-muted/50 p-3 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Order value</span><span className="num">{formatSymbolMoney(symbol, estimate.value)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Brokerage ({product === 'INTRADAY' ? '0.03%' : '0.1%'}, min ₹5)</span><span className="num">₹{estimate.brokerage.toFixed(2)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">STT</span><span className="num">₹{estimate.stt.toFixed(2)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Txn + SEBI + GST</span><span className="num">₹{(estimate.txn + estimate.sebi + estimate.gst).toFixed(2)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Stamp duty</span><span className="num">₹{estimate.stamp.toFixed(2)}</span></div>
            <div className="mt-1 flex justify-between border-t border-border pt-1.5 font-semibold">
              <span>{side === 'BUY' ? 'Total cost' : 'Net proceeds'}</span>
              <span className="num">{formatSymbolMoney(symbol, estimate.total)}</span>
            </div>
          </div>
        )}

        {!marketOpen && type !== 'GTT' && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/5 dark:text-amber-200/90">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Market is closed — this {advanced ? type : ''} order registers as AMO and starts with the first live tick of the next session.
          </div>
        )}

        <motion.button
          whileTap={{ scale: 0.98 }}
          disabled={!valid || busy || (!tick && type !== 'GTT')}
          onClick={() => { setPlaced(null); setConfirmOpen(true) }}
          className={cn(
            'flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold shadow-sm transition disabled:opacity-50',
            side === 'BUY'
              ? 'bg-primary text-[#042016] hover:bg-[#00B386]'
              : 'bg-rose-600 text-white hover:bg-rose-700'
          )}
        >
          {side} {prettySymbol(symbol)}
          <span className="font-medium opacity-85">· {isAmo ? 'AMO' : type}</span>
        </motion.button>
      </div>

      {/* confirmation modal */}
      <Dialog open={confirmOpen} onOpenChange={open => { setConfirmOpen(open); if (!open) setPlaced(null) }}>
        <DialogContent className="border-border bg-popover/97 backdrop-blur-xl sm:max-w-sm">
          <AnimatePresence mode="wait">
          {!placed ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-[family-name:var(--font-display)]">Confirm {side} order</DialogTitle>
                <DialogDescription className="text-xs">Paper trade — virtual money only. Executed at real live prices.</DialogDescription>
              </DialogHeader>
              <div className="space-y-2 rounded-xl border border-border bg-muted/60 p-3.5 text-sm">
                <Row label="Symbol" value={prettySymbol(symbol)} />
                <Row label="Side" value={side} tone={side === 'BUY' ? 'up' : 'down'} />
                <Row label="Product" value={product === 'INTRADAY' ? 'INTRADAY (MIS)' : 'DELIVERY (CNC)'} />
                <Row label="Type" value={isAmo ? `${type} · AMO` : type} />
                <Row label="Quantity" value={type === 'ICEBERG' ? `${qty} (slices of ${sliceQty})` : String(qty)} />
                {referencePrice && <Row label="Ref. price" value={formatSymbolMoney(symbol, referencePrice)} />}
                {type === 'BRACKET' && targetPrice && <Row label="Target" value={`₹${targetPrice.toFixed(2)}`} tone="up" />}
                {stopPrice && <Row label="Stop-loss" value={`₹${stopPrice.toFixed(2)}`} tone="down" />}
                {estimate && <Row label="Est. charges" value={`₹${estimate.totalCharges.toFixed(2)}`} />}
                {estimate && <Row label={side === 'BUY' ? 'Est. total cost' : 'Est. net proceeds'} value={formatSymbolMoney(symbol, estimate.total)} bold />}
              </div>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setConfirmOpen(false)} className="border-border bg-transparent">Cancel</Button>
                <Button
                  onClick={submit}
                  disabled={busy}
                  className={cn(
                    side === 'BUY'
                      ? 'bg-primary text-[#042016] hover:bg-[#00B386]'
                      : 'bg-rose-600 text-white hover:bg-rose-700'
                  )}
                >
                  {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                  Confirm {side}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }}>
                <CheckCircle2 className={`h-12 w-12 ${placed.status === 'REJECTED' ? 'text-down' : 'text-up'}`} />
              </motion.div>
              <div>
                <p className="font-[family-name:var(--font-display)] text-lg font-semibold">
                  {placed.status === 'REJECTED' ? 'Order rejected'
                    : placed.status === 'FILLED' ? 'Order filled!'
                    : placed.status === 'QUEUED' ? 'Order queued'
                    : placed.status === 'ORCHESTRATED' ? `${type} order armed`
                    : 'Order placed'}
                </p>
                {placed.status === 'FILLED' && <p className="mt-1 text-sm text-muted-foreground">{placed.filledQty} shares @ ₹{placed.avg}</p>}
                {placed.status === 'ORCHESTRATED' && <p className="mt-1 text-sm text-muted-foreground">Tracked live in Orders → Smart Orders.</p>}
                {placed.status === 'QUEUED' && <p className="mt-1 text-sm text-muted-foreground">Executes on the first live tick of the next session.</p>}
              </div>
              <Button onClick={() => setConfirmOpen(false)} className="gradient-primary w-full text-foreground">Done</Button>
            </div>
          )}
          </AnimatePresence>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Row({ label, value, tone, bold }: { label: string; value: string; tone?: 'up' | 'down'; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`num text-sm ${bold ? 'font-bold' : 'font-medium'} ${tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : ''}`}>{value}</span>
    </div>
  )
}
