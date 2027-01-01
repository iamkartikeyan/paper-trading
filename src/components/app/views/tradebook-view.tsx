'use client'

/** Tradebook — every executed fill with price, qty, time, charges breakdown. */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SkeletonBox, EmptyState } from '../atoms'
import { CompanyLogo } from '../company-logo'
import { formatINR, formatDateTimeIST, prettySymbol, pnlColor } from '@/lib/format'
import { goStock } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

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
          <p className="text-xs text-muted-foreground">Every executed fill with price, quantity, and full tax & brokerage breakdown</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {trades.length > 0 && (
            <div className="flex gap-3 rounded-xl border border-border bg-muted/60 px-3.5 py-2 text-xs">
              <div>
                <p className="text-muted-foreground">Realized P&L</p>
                <p className={cn('num font-semibold', pnlColor(totalRealized))}>
                  {totalRealized > 0 ? '▲ ' : totalRealized < 0 ? '▼ ' : ''}₹{formatINR(totalRealized)}
                </p>
              </div>
              <div className="border-l border-border pl-3">
                <p className="text-muted-foreground">Total charges</p>
                <p className="num font-semibold">₹{formatINR(totalCharges)}</p>
              </div>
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
        <EmptyState
          icon="box"
          title="No trades yet"
          body="Filled orders land here with full charge line items — brokerage, STT, GST and stamp duty."
          action={<Button size="sm" className="gradient-primary" onClick={() => goStock('RELIANCE.NS')}>Place your first trade</Button>}
        />
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="hidden grid-cols-[1.2fr_0.55fr_1fr_0.75fr_1fr_0.95fr_1.2fr] gap-2 border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-semibold text-muted-foreground md:grid">
            <span>Executed (IST)</span><span>Side</span><span>Symbol</span><span>Qty</span><span>Price</span><span>Charges</span><span className="text-right">Realized P&L</span>
          </div>
          {trades.map(t => {
            const bd = (() => { try { return JSON.parse(t.chargesBreakdown || '{}') } catch { return {} } })()
            const expanded = expandCharges === t.id
            const rpnl = Number(t.realizedPnl)
            return (
              <div key={t.id} className="border-b border-border/60 last:border-0">
                <button
                  onClick={() => setExpandCharges(expanded ? null : t.id)}
                  className="grid w-full grid-cols-[1fr_auto_auto] items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/50 md:grid-cols-[1.2fr_0.55fr_1fr_0.75fr_1fr_0.95fr_1.2fr]"
                >
                  <div className="min-w-0">
                    <span className="num block text-xs text-muted-foreground">{formatDateTimeIST(t.executedAt)}</span>
                    <span className="mt-0.5 block text-xs font-semibold md:hidden">
                      <span className={cn('mr-1.5 font-bold', t.side === 'BUY' ? 'text-up' : 'text-down')}>{t.side}</span>
                      {prettySymbol(t.symbol)} · {t.quantity} @ ₹{formatINR(t.price)}
                    </span>
                  </div>
                  <span className={cn('hidden text-xs font-bold md:block', t.side === 'BUY' ? 'text-up' : 'text-down')}>{t.side}</span>
                  <div className="hidden min-w-0 items-center gap-2 md:flex">
                    <CompanyLogo symbol={t.symbol} name={prettySymbol(t.symbol)} size={24} />
                    <span className="truncate text-sm font-semibold">{prettySymbol(t.symbol)}</span>
                  </div>
                  <span className="num hidden text-xs md:block">{t.quantity}</span>
                  <span className="num hidden text-xs md:block">₹{formatINR(t.price)}</span>
                  <span className="num hidden text-xs text-muted-foreground md:block">₹{formatINR(t.charges)}</span>
                  <span className={cn('num flex items-center justify-end gap-1.5 text-xs font-semibold', t.side === 'SELL' ? pnlColor(rpnl) : 'text-muted-foreground')}>
                    <span>
                      {t.side === 'SELL'
                        ? `${rpnl > 0 ? '▲ ' : rpnl < 0 ? '▼ ' : ''}₹${formatINR(t.realizedPnl)}`
                        : '—'}
                    </span>
                    <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                  </span>
                </button>
                {expanded && (
                  <div className="grid grid-cols-3 gap-x-6 gap-y-2 border-t border-border bg-muted/45 px-4 py-3 text-xs sm:grid-cols-6">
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
