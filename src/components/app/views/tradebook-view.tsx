'use client'

/** Tradebook — every executed fill with price, qty, time, charges breakdown. */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { StatusChip, SkeletonBox, EmptyState } from '../atoms'
import { formatINR, formatDateTimeIST, prettySymbol, pnlColor } from '@/lib/format'
import { goStock } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { BookOpen } from 'lucide-react'

interface TradeRow {
  id: string
  orderId: string
  symbol: string
  side: 'BUY' | 'SELL'
  quantity: number
  price: string
  charges: string
  chargesBreakdown: string
  realizedPnl: string
  executedAt: string
}

export function TradebookView() {
  const [sideFilter, setSideFilter] = useState('ALL')
  const [expandCharges, setExpandCharges] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['trades', sideFilter],
    queryFn: () => api<{ trades: TradeRow[]; total: number }>(`/api/trades?pageSize=200${sideFilter !== 'ALL' ? `&side=${sideFilter}` : ''}`),
    refetchInterval: 20000,
  })

  const trades = useMemo(() => data?.trades ?? [], [data])
  const totalRealized = useMemo(() => trades.filter(t => t.side === 'SELL').reduce((s, t) => s + Number(t.realizedPnl), 0), [trades])
  const totalCharges = useMemo(() => trades.reduce((s, t) => s + Number(t.charges), 0), [trades])

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">Tradebook</h1>
          <p className="text-xs text-muted-foreground">Every executed fill — one row per fill chunk, with the exact charge breakdown</p>
        </div>
        <div className="flex items-center gap-2">
          {trades.length > 0 && (
            <div className="hidden gap-3 rounded-xl border border-border bg-muted/60 px-4 py-2 text-xs sm:flex">
              <div><p className="text-muted-foreground">Realized P&L</p><p className={`num font-semibold ${pnlColor(totalRealized)}`}>₹{formatINR(totalRealized)}</p></div>
              <div className="border-l border-border pl-3"><p className="text-muted-foreground">Total charges</p><p className="num font-semibold">₹{formatINR(totalCharges)}</p></div>
            </div>
          )}
          <Select value={sideFilter} onValueChange={setSideFilter}>
            <SelectTrigger className="h-9 w-[120px] border-border bg-muted text-xs"><SelectValue /></SelectTrigger>
            <SelectContent className="border-border bg-popover">
              {['ALL', 'BUY', 'SELL'].map(s => <SelectItem key={s} value={s}>{s === 'ALL' ? 'All fills' : s}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3, 4, 5].map(i => <SkeletonBox key={i} className="h-11 w-full" />)}</div>
      ) : trades.length === 0 ? (
        <EmptyState icon="box" title="No trades yet" body="Filled orders land here with full charge line items — brokerage, STT, GST and more." action={<Button size="sm" className="gradient-primary text-foreground" onClick={() => goStock('RELIANCE.NS')}>Place your first trade</Button>} />
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="hidden grid-cols-[1.2fr_0.6fr_0.8fr_0.8fr_1.1fr_1fr_1.3fr] gap-2 border-b border-border px-4 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <span>Executed (IST)</span><span>Side</span><span>Symbol</span><span>Qty</span><span>Price</span><span>Charges</span><span>Realized P&L</span>
          </div>
          {trades.map(t => {
            const bd = (() => { try { return JSON.parse(t.chargesBreakdown || '{}') } catch { return {} } })()
            return (
              <div key={t.id} className="border-b border-white/[0.04] last:border-0">
                <button onClick={() => setExpandCharges(expandCharges === t.id ? null : t.id)} className="grid w-full grid-cols-[1fr_auto_auto_auto] items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/60 md:grid-cols-[1.2fr_0.6fr_0.8fr_0.8fr_1.1fr_1fr_1.3fr]">
                  <span className="num text-xs text-muted-foreground">{formatDateTimeIST(t.executedAt)}</span>
                  <span className={`text-xs font-bold ${t.side === 'BUY' ? 'text-up' : 'text-down'}`}>{t.side}</span>
                  <span className="text-sm font-semibold">{prettySymbol(t.symbol)}</span>
                  <span className="num hidden text-xs md:block">{t.quantity}</span>
                  <span className="num hidden text-xs md:block">₹{formatINR(t.price)}</span>
                  <span className="num hidden text-xs text-muted-foreground md:block">₹{formatINR(t.charges)}</span>
                  <span className={`num hidden text-right text-xs font-semibold md:block ${pnlColor(Number(t.realizedPnl))}`}>
                    {t.side === 'SELL' ? `₹${formatINR(t.realizedPnl)}` : '—'}
                  </span>
                </button>
                {expandCharges === t.id && (
                  <div className="grid grid-cols-3 gap-x-6 gap-y-1.5 border-t border-border bg-black/25 px-4 py-3 text-[11px] sm:grid-cols-6">
                    <ChargeItem label="Brokerage" value={bd.brokerage} />
                    <ChargeItem label="STT" value={bd.stt} />
                    <ChargeItem label="Exch txn" value={bd.txn} />
                    <ChargeItem label="SEBI" value={bd.sebi} />
                    <ChargeItem label="GST 18%" value={bd.gst} />
                    <ChargeItem label="Stamp duty" value={bd.stamp} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function ChargeItem({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <p className="num font-medium">₹{formatINR(value ?? '0')}</p>
    </div>
  )
}
