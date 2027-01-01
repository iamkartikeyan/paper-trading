'use client'

/** Positions — open holdings with live P&L, sized like a real positions screen. */
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { navigate } from '@/lib/hash-router'
import { subscribeSymbols, unsubscribeSymbols } from '@/lib/socket'
import { useLiveStore } from '@/stores/live-store'
import { PriceCell, ChangePill, PnlText, EmptyState, SkeletonBox } from '../atoms'
import { CompanyLogo } from '../company-logo'
import { QuickTradeButtons } from '../quick-trade-buttons'
import { openQuickOrder } from '@/lib/quick-order'
import { prettySymbol, formatINR } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { Layers, Plus } from 'lucide-react'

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
  const symbolsKey = holdings.map((h: any) => h.symbol).join(',')

  useEffect(() => {
    if (!symbolsKey) return
    const syms = symbolsKey.split(',')
    subscribeSymbols(syms)
    return () => unsubscribeSymbols(syms)
  }, [symbolsKey])

  const totals = holdings.reduce(
    (acc: { invested: number; current: number }, h: any) => {
      const live = quotes[h.symbol]
      const ltp = live?.ltp ?? h.ltp
      acc.invested += h.invested
      acc.current += ltp * h.quantity
      return acc
    },
    { invested: 0, current: 0 }
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">Positions</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Open stock positions marked to the live market</p>
        </div>
        <Button size="sm" onClick={() => openQuickOrder(undefined, 'BUY')} className="gradient-primary h-9 gap-1 px-3.5 text-xs font-bold">
          <Plus className="h-3.5 w-3.5" /> New order
        </Button>
      </div>

      {holdings.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card className="gap-0 py-0">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Invested</p>
              <p className="num mt-1 text-xl font-extrabold">₹{formatINR(totals.invested)}</p>
            </CardContent>
          </Card>
          <Card className="gap-0 py-0">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Current value</p>
              <p className="num mt-1 text-xl font-extrabold">₹{formatINR(totals.current)}</p>
            </CardContent>
          </Card>
          <Card className="gap-0 py-0">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Unrealized P&L</p>
              <PnlText value={totals.current - totals.invested} className="mt-1 block text-xl font-extrabold" />
            </CardContent>
          </Card>
        </div>
      )}

      <div className="glass overflow-hidden rounded-2xl">
        <div className="nice-scroll overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/60">
              <tr className="border-b border-border text-left text-xs font-semibold text-muted-foreground">
                <th className="py-2.5 pl-4 pr-2">Symbol</th>
                <th className="px-2 py-2.5 text-right">Qty</th>
                <th className="px-2 py-2.5 text-right">Avg cost</th>
                <th className="px-2 py-2.5 text-right">LTP</th>
                <th className="px-2 py-2.5 text-right">Day change</th>
                <th className="px-2 py-2.5 text-right">Value</th>
                <th className="px-2 py-2.5 text-right">P&L</th>
                <th className="px-2 py-2.5 pr-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h: any) => {
                const live = quotes[h.symbol]
                const ltp = live?.ltp ?? h.ltp
                const value = ltp * h.quantity
                const pnl = value - h.invested
                const pnlPct = h.invested > 0 ? (pnl / h.invested) * 100 : 0
                const flat = Math.abs(pnlPct) < 0.005
                const up = pnlPct > 0.005
                return (
                  <tr key={h.symbol} className="row-hover cursor-pointer border-b border-border/60 last:border-0" onClick={() => navigate(`/stock/${encodeURIComponent(h.symbol)}`)}>
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-2.5">
                        <CompanyLogo symbol={h.symbol} name={h.name} size={28} />
                        <div className="min-w-0">
                          <p className="font-bold">{prettySymbol(h.symbol)}</p>
                          <p className="truncate text-xs text-muted-foreground">{h.name}</p>
                        </div>
                      </div>
                    </td>
                    <td className="num px-2 py-2.5 text-right">{h.quantity}</td>
                    <td className="num px-2 py-2.5 text-right">₹{formatINR(h.avgPrice)}</td>
                    <td className="px-2 py-2.5 text-right"><PriceCell value={ltp} className="font-semibold" /></td>
                    <td className="px-2 py-2.5 text-right"><ChangePill change={live?.change ?? null} changePct={live?.changePct ?? h.changePct} /></td>
                    <td className="num px-2 py-2.5 text-right">₹{formatINR(value)}</td>
                    <td className="px-2 py-2.5 text-right">
                      <PnlText value={pnl} />
                      <span className={cn('num block text-xs font-semibold', flat ? 'text-muted-foreground' : up ? 'text-up' : 'text-down')}>
                        {flat ? '0.00%' : `${up ? '▲ +' : '▼ '}${pnlPct.toFixed(2)}%`}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <QuickTradeButtons symbol={h.symbol} compact className="justify-end" />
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
              action={<Button className="gradient-primary font-bold" onClick={() => navigate('/markets')}>Explore markets</Button>}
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
