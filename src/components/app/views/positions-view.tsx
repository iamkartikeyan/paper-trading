'use client'

/** Positions — open holdings with live P&L, sized like a real positions screen. */
import { useQuery } from '@tanstack/react-query'
import { navigate } from '@/lib/hash-router'
import { subscribeSymbols } from '@/lib/socket'
import { useLiveStore } from '@/stores/live-store'
import { PriceCell, ChangePill, PnlText, EmptyState, SkeletonBox } from '../atoms'
import { prettySymbol, formatINR } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Layers } from 'lucide-react'

export function PositionsView() {
  const { data, isLoading } = useQuery({
    queryKey: ['holdings-positions'],
    queryFn: async () => {
      const res = await fetch('/api/portfolio/holdings')
      if (!res.ok) throw new Error('holdings failed')
      return res.json()
    },
    refetchInterval: 15000,
  })
  const quotes = useLiveStore(s => s.quotes)
  const holdings = data?.holdings ?? []
  const symbols = holdings.map((h: any) => h.symbol)
  if (symbols.length > 0) subscribeSymbols(symbols)

  const totals = holdings.reduce(
    (acc: any, h: any) => {
      const live = quotes[h.symbol]
      const ltp = live?.ltp ?? h.ltp
      acc.invested += h.invested
      acc.current += ltp * h.quantity
      return acc
    },
    { invested: 0, current: 0 },
  )

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">Positions</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Open stock positions marked to the live market</p>
      </div>

      {holdings.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Invested</p>
            <p className="num mt-1 text-xl font-extrabold">₹{formatINR(totals.invested)}</p>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Current value</p>
            <p className="num mt-1 text-xl font-extrabold">₹{formatINR(totals.current)}</p>
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Unrealized P&L</p>
            <PnlText value={totals.current - totals.invested} className="mt-1 block text-xl font-extrabold" />
          </CardContent></Card>
        </div>
      )}

      <div className="glass overflow-hidden rounded-2xl">
        <div className="nice-scroll overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/60">
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2.5 pl-4 pr-2 font-semibold">Symbol</th>
                <th className="px-2 py-2.5 text-right font-semibold">Qty</th>
                <th className="px-2 py-2.5 text-right font-semibold">Avg cost</th>
                <th className="px-2 py-2.5 text-right font-semibold">LTP</th>
                <th className="px-2 py-2.5 text-right font-semibold">Change</th>
                <th className="px-2 py-2.5 text-right font-semibold">Value</th>
                <th className="px-2 py-2.5 pr-4 text-right font-semibold">P&L</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h: any) => {
                const live = quotes[h.symbol]
                const ltp = live?.ltp ?? h.ltp
                const value = ltp * h.quantity
                return (
                  <tr key={h.symbol} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(h.symbol)}`)}>
                    <td className="py-2.5 pl-4 pr-2">
                      <p className="font-bold">{prettySymbol(h.symbol)}</p>
                      <p className="text-[11px] text-muted-foreground">{h.name}</p>
                    </td>
                    <td className="num px-2 py-2.5 text-right">{h.quantity}</td>
                    <td className="num px-2 py-2.5 text-right">₹{formatINR(h.avgPrice)}</td>
                    <td className="px-2 py-2.5 text-right"><PriceCell value={ltp} className="font-semibold" /></td>
                    <td className="px-2 py-2.5 text-right"><ChangePill change={live?.change ?? null} changePct={live?.changePct ?? h.changePct} /></td>
                    <td className="num px-2 py-2.5 text-right">₹{formatINR(value)}</td>
                    <td className="px-2 py-2.5 text-right">
                      <PnlText value={value - h.invested} />
                      <span className="num block text-[10px] text-muted-foreground">{h.pnlPct >= 0 ? '+' : ''}{Number(h.pnlPct ?? 0).toFixed(2)}%</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {isLoading && <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <SkeletonBox key={i} className="h-12" />)}</div>}
        {!isLoading && holdings.length === 0 && (
          <div className="p-6">
            <EmptyState
              icon="box"
              title="No open positions"
              body="When you buy stocks, your live positions with day P&L appear here."
              action={<Button className="gradient-primary font-bold text-white" onClick={() => navigate('/markets')}>Explore markets</Button>}
            />
          </div>
        )}
      </div>

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Layers className="h-3.5 w-3.5" /> Long-only portfolios in v1 — short selling lands with F&O margining.
      </p>
    </div>
  )
}
