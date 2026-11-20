'use client'

/** Portfolio — holdings (live P&L), allocation donut, equity curve, ledger, realized/unrealized. */
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { api } from '@/lib/api'
import { useLiveStore } from '@/stores/live-store'
import { subscribeSymbols } from '@/lib/socket'
import { AnimatedNumber, PnlText, PriceCell, SkeletonBox, DonutChart, EmptyState, Sparkline } from '../atoms'
import { formatINR, formatCompactINR, prettySymbol, formatDateTimeIST } from '@/lib/format'
import { goStock, navigate } from '@/lib/hash-router'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Wallet, PieChart, LineChart as LineChartIcon, ScrollText } from 'lucide-react'

const SLICE_COLORS = ['#10b981', '#0ea5e9', '#f59e0b', '#14b8a6', '#ef4444', '#84cc16', '#22d3ee', '#fbbf24', '#06b6d4', '#f87171', '#2dd4bf', '#4ade80']

export function PortfolioView() {
  const [ledgerPage, setLedgerPage] = useState(1)
  const liveQuotes = useLiveStore(s => s.quotes)
  const connection = useLiveStore(s => s.connection)
  const liveTotals = useLiveStore(s => s.portfolioTotals)

  const { data: portfolio } = useQuery({ queryKey: ['portfolio'], queryFn: () => api<any>('/api/portfolio'), refetchInterval: 30000 })
  const { data: holdingsData, isLoading } = useQuery({ queryKey: ['holdings'], queryFn: () => api<any>('/api/portfolio/holdings'), refetchInterval: 60000 })
  const { data: snapshots } = useQuery({ queryKey: ['snapshots', 90], queryFn: () => api<any>('/api/portfolio/snapshots?days=90'), refetchInterval: 60000 })
  const { data: ledger } = useQuery({
    queryKey: ['ledger', ledgerPage],
    queryFn: () => api<any>(`/api/portfolio/ledger?pageSize=40&page=${ledgerPage}`),
  })

  const baseHoldings = holdingsData?.holdings ?? []
  useEffect(() => {
    if (baseHoldings.length > 0) subscribeSymbols(baseHoldings.map((h: any) => h.symbol))
  }, [baseHoldings])

  // live-merge quotes into holdings
  const holdings = useMemo(
    () =>
      baseHoldings.map((h: any) => {
        const live = liveQuotes[h.symbol]
        if (!live) return h
        const ltp = live.ltp
        const value = ltp * h.quantity
        const invested = h.avgPrice * h.quantity
        return { ...h, ltp, currentValue: value, pnl: value - invested, pnlPct: invested > 0 ? ((value - invested) / invested) * 100 : 0, dayPnl: live.prevClose ? (ltp - live.prevClose) * h.quantity : null, changePct: live.changePct }
      }),
    [baseHoldings, liveQuotes]
  )

  const totals = liveTotals ?? portfolio?.valuation ?? null
  const invested = holdings.reduce((s: number, h: any) => s + h.invested, 0)
  const current = holdings.reduce((s: number, h: any) => s + h.currentValue, 0)
  const unrealized = current - invested
  const realized = Number(portfolio?.portfolio?.realizedPnl ?? 0)

  // allocation slices: by sector when available, else per stock
  const slices = useMemo(() => {
    const bySector = new Map<string, number>()
    for (const h of holdings) {
      const key = h.sector ?? prettySymbol(h.symbol)
      bySector.set(key, (bySector.get(key) ?? 0) + h.currentValue)
    }
    return Array.from(bySector.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([label, value], i) => ({ label, value, color: SLICE_COLORS[i % SLICE_COLORS.length] }))
  }, [holdings])

  const spark = (snapshots?.snapshots ?? []).map((s: any) => s.totalValue)

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">Portfolio</h1>
          <p className="text-xs text-muted-foreground">Live valuation · allocation · equity curve · full audit ledger</p>
        </div>
        {totals && (
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total value</p>
            <p className="font-[family-name:var(--font-display)] text-2xl font-bold"><AnimatedNumber value={Number(totals.totalValue)} format="inr" /></p>
            <PnlText value={Number(totals.totalPnl)} className="text-xs" />
          </div>
        )}
      </div>

      {/* summary cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Available cash', value: Number(portfolio?.portfolio?.cash ?? 0), isMoney: true },
          { label: 'Invested', value: invested, isMoney: true },
          { label: 'Unrealized P&L', value: unrealized, isMoney: true, pnl: true },
          { label: 'Realized P&L', value: realized, isMoney: true, pnl: true },
        ].map(card => (
          <motion.div key={card.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass glass-hover rounded-2xl p-4">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{card.label}</p>
            <div className={`mt-1.5 font-[family-name:var(--font-display)] text-lg font-bold sm:text-xl ${card.pnl ? (card.value > 0 ? 'text-up' : card.value < 0 ? 'text-down' : '') : ''}`}>
              <AnimatedNumber value={card.value} format={card.isMoney ? 'inr' : 'raw'} />
            </div>
          </motion.div>
        ))}
      </div>

      <Tabs defaultValue="holdings" className="w-full">
        <TabsList className="flex-wrap bg-muted">
          <TabsTrigger value="holdings" className="text-xs data-[state=active]:bg-primary/15"><Wallet className="mr-1.5 h-3.5 w-3.5" /> Holdings</TabsTrigger>
          <TabsTrigger value="allocation" className="text-xs data-[state=active]:bg-primary/15"><PieChart className="mr-1.5 h-3.5 w-3.5" /> Allocation</TabsTrigger>
          <TabsTrigger value="equity" className="text-xs data-[state=active]:bg-primary/15"><LineChartIcon className="mr-1.5 h-3.5 w-3.5" /> Equity curve</TabsTrigger>
          <TabsTrigger value="ledger" className="text-xs data-[state=active]:bg-primary/15"><ScrollText className="mr-1.5 h-3.5 w-3.5" /> Ledger</TabsTrigger>
        </TabsList>

        {/* Holdings */}
        <TabsContent value="holdings" className="mt-4">
          {isLoading ? (
            <div className="space-y-2">{[1, 2, 3].map(i => <SkeletonBox key={i} className="h-12 w-full" />)}</div>
          ) : holdings.length === 0 ? (
            <EmptyState icon="box" title="No holdings yet" body="Buy your first stock — search anything with ⌘K." action={<Button size="sm" className="gradient-primary text-foreground" onClick={() => goStock('RELIANCE.NS')}>Start trading</Button>} />
          ) : (
            <div className="glass overflow-x-auto rounded-2xl">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2.5 text-left font-semibold">Symbol</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Avg</th>
                    <th className="px-3 py-2.5 text-right font-semibold">LTP</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Value</th>
                    <th className="px-3 py-2.5 text-right font-semibold">P&L</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Day P&L</th>
                    <th className="px-4 py-2.5 text-right font-semibold">P&L %</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((h: any) => (
                    <tr key={h.symbol} onClick={() => goStock(h.symbol)} className="cursor-pointer border-b border-white/[0.04] transition-colors last:border-0 hover:bg-muted/60">
                      <td className="px-4 py-3">
                        <p className="font-semibold hover:text-primary">{prettySymbol(h.symbol)}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{h.name}</p>
                      </td>
                      <td className="num px-3 py-3 text-right">{h.quantity}</td>
                      <td className="num px-3 py-3 text-right text-muted-foreground">{Number(h.avgPrice ?? 0).toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-semibold"><PriceCell value={h.ltp} format={h.symbol.endsWith('.NS') || h.symbol.endsWith('.BO') ? 'inr' : 'usd'} /></td>
                      <td className="num px-3 py-3 text-right">{formatCompactINR(h.currentValue)}</td>
                      <td className="px-3 py-3 text-right"><PnlText value={h.pnl} /></td>
                      <td className="px-3 py-3 text-right">{h.dayPnl != null ? <PnlText value={h.dayPnl} /> : <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-4 py-3 text-right"><PnlText value={h.pnlPct} format="pct" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* Allocation */}
        <TabsContent value="allocation" className="mt-4">
          {slices.length === 0 ? (
            <EmptyState icon="box" title="Nothing allocated yet" body="Your allocation donut draws itself once you hold positions." />
          ) : (
            <div className="glass flex flex-col items-center gap-6 rounded-2xl p-6 sm:flex-row sm:items-center">
              <div className="relative shrink-0">
                <DonutChart slices={slices} size={220} />
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Invested</p>
                  <p className="num font-[family-name:var(--font-display)] text-lg font-bold">{formatCompactINR(current)}</p>
                </div>
              </div>
              <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {slices.map(s => (
                  <div key={s.label} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                      <span className="truncate">{s.label}</span>
                    </span>
                    <span className="num shrink-0 text-muted-foreground">{((s.value / current) * 100).toFixed(1)}% · {formatCompactINR(s.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        {/* Equity curve */}
        <TabsContent value="equity" className="mt-4">
          <div className="glass rounded-2xl p-6">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Portfolio value — 90 days</h3>
              <span className="text-[10px] text-muted-foreground">snapshotted every 5 min during market hours (real computed values)</span>
            </div>
            <div className="overflow-x-auto">
              <Sparkline data={spark.length > 1 ? spark : [Number(totals?.totalValue ?? 1000000), Number(totals?.totalValue ?? 1000000)]} width={Math.max(600, spark.length * 6)} height={200} className="min-w-full" />
            </div>
            {spark.length < 3 && <p className="mt-3 text-center text-xs text-muted-foreground">Curve builds up as 5-minute snapshots accumulate during market hours — nothing is fabricated.</p>}
          </div>
        </TabsContent>

        {/* Ledger */}
        <TabsContent value="ledger" className="mt-4">
          <div className="glass overflow-hidden rounded-2xl">
            {(ledger?.entries ?? []).length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No ledger entries yet.</p>
            ) : (
              (ledger?.entries ?? []).map((e: any) => (
                <div key={e.id} className="flex items-center justify-between gap-3 border-b border-white/[0.04] px-4 py-2.5 text-xs last:border-0">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{e.description || e.type.replace('_', ' ')}</p>
                    <p className="text-[10px] text-muted-foreground">{formatDateTimeIST(e.createdAt)} · {e.referenceType}{e.referenceId ? ` · ${e.referenceId.slice(-6)}` : ''}</p>
                  </div>
                  <span className={`num shrink-0 font-semibold ${e.type === 'CASH_CREDIT' || e.type === 'HOLDING_BUY' ? 'text-up' : e.type === 'CHARGE' ? 'text-amber-300' : 'text-down'}`}>
                    {e.type === 'CASH_CREDIT' || e.type === 'HOLDING_BUY' ? '+' : e.type === 'CHARGE' ? '−' : '−'}₹{formatINR(e.amount)}
                  </span>
                </div>
              ))
            )}
            {(ledger?.total ?? 0) > (ledger?.entries?.length ?? 0) && (
              <div className="border-t border-border p-2 text-center">
                <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
                  <Button variant="ghost" size="sm" disabled={ledgerPage <= 1} onClick={() => setLedgerPage(p => p - 1)}>← Prev</Button>
                  <span>page {ledgerPage} of {Math.ceil((ledger?.total ?? 0) / 40)}</span>
                  <Button variant="ghost" size="sm" disabled={ledgerPage >= Math.ceil((ledger?.total ?? 0) / 40)} onClick={() => setLedgerPage(p => p + 1)}>Next →</Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
